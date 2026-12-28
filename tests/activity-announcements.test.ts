// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runLuauMock } = vi.hoisted(() => ({ runLuauMock: vi.fn() }));

vi.mock("@/lib/luau-runtime", () => ({
  runLuau: runLuauMock,
}));

// Real English strings let the tests read the exact result and reason a
// screen reader would announce.
vi.mock("next-intl", async () => {
  const messages = (await import("@/i18n/messages/en.json")).default as Record<
    string,
    unknown
  >;
  const lookup = (namespace: string | undefined, key: string): string => {
    let value: unknown = messages;
    const parts = [...(namespace ? namespace.split(".") : []), ...key.split(".")];
    for (const part of parts) {
      if (value && typeof value === "object" && part in value) {
        value = (value as Record<string, unknown>)[part];
      } else {
        return `${namespace ? `${namespace}.` : ""}${key}`;
      }
    }
    return typeof value === "string"
      ? value
      : `${namespace ? `${namespace}.` : ""}${key}`;
  };
  const translate = (namespace?: string) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => {
        const template = lookup(namespace, key);
        if (!values) return template;
        return template.replace(/\{(\w+)\}/g, (match, name: string) =>
          name in values ? String(values[name]) : match
        );
      },
      { rich: (key: string) => lookup(namespace, key) }
    );
  return { useTranslations: (namespace?: string) => translate(namespace) };
});

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  Link: "a",
}));

vi.mock("@/components/lessons/lesson-context", () => ({
  useLesson: () => ({ slug: "activity-a11y", title: "Activity accessibility" }),
}));

vi.mock("@/components/lessons/read-aloud", () => ({
  extractProseText: () => "",
  ReadAloudButton: () => null,
  cancelSpeech: () => {},
}));

import { StepperContext } from "@/components/activities/activity-context";
import { Mcq } from "@/components/activities/mcq";
import { FillBlank } from "@/components/activities/fill-blank";
import { WriteCode } from "@/components/activities/write-code";
import { FixBug } from "@/components/activities/fix-bug";
import { ArrangeCode } from "@/components/activities/arrange-code";
import { PredictOutput } from "@/components/activities/predict-output";
import { RunCode } from "@/components/activities/run-code";
import { BuildCheckpoint } from "@/components/activities/build-checkpoint";
import { SaveCheckpoint } from "@/components/activities/save-checkpoint";
import { LessonStepper } from "@/components/lessons/lesson-stepper";
import { RESULT_MARKER } from "@/lib/luau-checks";
import { useProgressStore } from "@/lib/progress-store";

let container: HTMLDivElement;
let root: Root;
let reducedMotion = false;

function installMatchMedia(): void {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

/** A stand-in stepper: one context bridge and a real Continue button. */
function Harness({
  children,
  onResult,
}: {
  children: React.ReactNode;
  onResult?: (correct: boolean, firstTry?: boolean) => void;
}) {
  const continueRef = React.useRef<HTMLButtonElement>(null);
  const value = React.useMemo(
    () => ({
      activeIndex: 0,
      solved: false,
      onResult: (correct: boolean, firstTry?: boolean) =>
        onResult?.(correct, firstTry),
      focusContinue: () => continueRef.current?.focus(),
    }),
    [onResult]
  );
  return React.createElement(
    StepperContext.Provider,
    { value },
    children,
    React.createElement("button", { ref: continueRef, type: "button" }, "Continue")
  );
}

async function mount(element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

async function mountActivity(
  element: React.ReactElement,
  onResult: (correct: boolean, firstTry?: boolean) => void = vi.fn()
): Promise<{
  continueButton: HTMLButtonElement;
  onResult: ReturnType<typeof vi.fn>;
}> {
  await mount(React.createElement(Harness, { onResult, children: element }));
  return {
    continueButton: buttonWithText(container, "Continue"),
    onResult: onResult as ReturnType<typeof vi.fn>,
  };
}

function buttonWithText(scope: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find(
    (item) => item.textContent?.trim() === text
  );
  expect(button, `button ${text}`).toBeDefined();
  return button as HTMLButtonElement;
}

function buttonContaining(scope: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find((item) =>
    item.textContent?.includes(text)
  );
  expect(button, `button containing ${text}`).toBeDefined();
  return button as HTMLButtonElement;
}

function liveRegion(scope: ParentNode = container): HTMLElement {
  const regions = Array.from(
    scope.querySelectorAll<HTMLElement>('[role="status"][aria-live="polite"]')
  );
  expect(regions.length, "exactly one polite live region").toBe(1);
  expect(regions[0].getAttribute("aria-atomic")).toBe("true");
  return regions[0];
}

function expectWrongField(
  field: Element,
  region: HTMLElement,
  reason: string
): void {
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const describedBy = field.getAttribute("aria-describedby");
  expect(describedBy, "aria-describedby points at the live region").toBeTruthy();
  expect(region.id).toBeTruthy();
  expect(describedBy).toBe(region.id);
  expect(document.getElementById(describedBy!)).toBe(region);
  expect(region.textContent).toContain("Not quite.");
  expect(region.textContent).toContain(reason);
}

function expectCorrectRegion(region: HTMLElement, reason: string): void {
  expect(region.textContent).toBe(`Correct. ${reason}`);
}

function setControlValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  expect(setter, "native value setter").toBeTypeOf("function");
  setter!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
  });
}

/**
 * Sends one keyboard event and lets async graders (the Luau runner) settle
 * inside the same act(...) so focus and live-region assertions see the result.
 */
async function pressKey(
  element: HTMLElement,
  init: KeyboardEventInit
): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function finishButton(scope: ParentNode = container): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find((item) => {
    const text = item.textContent?.trim();
    return text === "Continue" || text === "Finish lesson";
  });
  expect(button, "Continue/Finish button").toBeDefined();
  return button as HTMLButtonElement;
}

async function mountLesson(child: React.ReactElement): Promise<void> {
  await mount(
    React.createElement(LessonStepper, {
      title: "Activity accessibility",
      description: "",
      stepMetas: [{ hasActivity: true }],
      activitySteps: [0],
      startsOpen: true,
      prevSlug: null,
      prevTitle: null,
      nextSlug: "next",
      nextTitle: "Next",
      children: [child],
    })
  );
}

const PASS_RUN = {
  output: `8\n${RESULT_MARKER} 2/2`,
  error: null,
  timedOut: false,
  elapsedMs: 3,
};

describe("activity result announcements", () => {
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    reducedMotion = false;
    installMatchMedia();
    Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
    localStorage.clear();
    useProgressStore.setState({
      hydrated: true,
      lessons: {},
      bookmarks: [],
      recentlyViewed: [],
      lastLesson: null,
      finishedPath: null,
      missedSteps: {},
      xp: 0,
      weeklyXp: {},
      streak: 0,
      longestStreak: 0,
      lastStreakDate: null,
      activityDays: {},
      lastUpdated: null,
      resetRequested: false,
    });
    runLuauMock.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("Mcq: announces the result and reason, links the wrong option, and moves focus on success", async () => {
    const explanation = "Because it runs.";
    const { continueButton, onResult } = await mountActivity(
      React.createElement(Mcq, {
        question: "Pick one.",
        options: ["Right", "Wrong"],
        answer: 0,
        explanation,
      })
    );
    const region = liveRegion();
    expect(region.textContent).toBe("");
    const wrongOption = buttonContaining(container, "Wrong");
    const rightOption = buttonContaining(container, "Right");
    // Native buttons: Enter/Space activate them in a browser.
    expect(wrongOption.tagName).toBe("BUTTON");

    wrongOption.focus();
    await click(wrongOption);
    expect(region.textContent).toBe(`Not quite. ${explanation}`);
    expectWrongField(wrongOption, region, explanation);
    expect(rightOption.getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(wrongOption);
    expect(onResult).toHaveBeenCalledWith(false, true);

    rightOption.focus();
    await click(rightOption);
    expectCorrectRegion(region, explanation);
    expect(rightOption.getAttribute("aria-invalid")).toBeNull();
    expect(rightOption.getAttribute("aria-describedby")).toBeNull();
    expect(container.querySelector('[aria-invalid="true"]')).toBeNull();
    expect(document.activeElement).toBe(continueButton);
    expect(onResult).toHaveBeenLastCalledWith(true, false);
  });

  it("FillBlank: Enter submits, failure keeps focus in the input, success moves focus", async () => {
    const explanation = "Yes is right.";
    const { continueButton, onResult } = await mountActivity(
      React.createElement(FillBlank, {
        prompt: "Type ____ here.",
        answer: "yes",
        explanation,
      })
    );
    const region = liveRegion();
    const input = container.querySelector("input") as HTMLInputElement;

    input.focus();
    await act(async () => setControlValue(input, "no"));
    await pressKey(input, { key: "Enter" });
    expect(region.textContent).toBe(`Not quite. ${explanation}`);
    expectWrongField(input, region, explanation);
    expect(document.activeElement).toBe(input);
    expect(onResult).toHaveBeenNthCalledWith(1, false, true);

    await act(async () => setControlValue(input, "yes"));
    input.focus();
    await pressKey(input, { key: "Enter" });
    expectCorrectRegion(region, explanation);
    expect(input.disabled).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
    expect(onResult).toHaveBeenLastCalledWith(true, false);
  });

  it("PredictOutput: Enter announces the reason and links the free-text answer", async () => {
    const explanation = "Six times seven.";
    const { continueButton } = await mountActivity(
      React.createElement(PredictOutput, {
        answer: "42",
        explanation,
        children: React.createElement("pre", null, "print(6 * 7)"),
      })
    );
    const region = liveRegion();
    const input = container.querySelector("input") as HTMLInputElement;

    input.focus();
    await act(async () => setControlValue(input, "41"));
    await pressKey(input, { key: "Enter" });
    expect(region.textContent).toBe(`Not quite. ${explanation}`);
    expectWrongField(input, region, explanation);
    expect(document.activeElement).toBe(input);

    await act(async () => setControlValue(input, "42"));
    input.focus();
    await pressKey(input, { key: "Enter" });
    expectCorrectRegion(region, explanation);
    expect(input.disabled).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
  });

  it("WriteCode: Ctrl/Cmd+Enter announces, keeps focus in the editor, reveals the reason after two wrong tries, and moves focus on success", async () => {
    const explanation = "Returns one.";
    const { continueButton, onResult } = await mountActivity(
      React.createElement(WriteCode, {
        instruction: "Return one.",
        answer: "return 1",
        explanation,
      })
    );
    const region = liveRegion();
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.focus();
    await act(async () => setControlValue(textarea, "return 2"));
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expect(region.textContent).toBe("Not quite. Try again.");
    expectWrongField(textarea, region, "Try again.");
    expect(document.activeElement).toBe(textarea);

    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expect(region.textContent).not.toBe("Not quite. Try again.");
    expectWrongField(textarea, region, explanation);
    expect(document.activeElement).toBe(textarea);
    expect(onResult).toHaveBeenNthCalledWith(1, false, true);
    expect(onResult).toHaveBeenNthCalledWith(2, false, false);

    await act(async () => setControlValue(textarea, "return 1"));
    textarea.focus();
    await pressKey(textarea, { key: "Enter", metaKey: true });
    expectCorrectRegion(region, explanation);
    expect(textarea.disabled).toBe(true);
    expect(textarea.getAttribute("aria-invalid")).toBeNull();
    expect(textarea.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
  });

  it("FixBug type mode: Ctrl+Enter announces, keeps focus in the editor, and moves focus on success", async () => {
    const explanation = "Fixes the value.";
    const { continueButton } = await mountActivity(
      React.createElement(FixBug, {
        fix: "return 1",
        explanation,
        children: React.createElement("pre", null, "return 2"),
      })
    );
    const region = liveRegion();
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.focus();
    await act(async () => setControlValue(textarea, "return 2"));
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expect(region.textContent).toBe("Not quite. Try again.");
    expectWrongField(textarea, region, "Try again.");
    expect(document.activeElement).toBe(textarea);

    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expectWrongField(textarea, region, explanation);
    expect(document.activeElement).toBe(textarea);

    await act(async () => setControlValue(textarea, "return 1"));
    textarea.focus();
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expectCorrectRegion(region, explanation);
    expect(textarea.disabled).toBe(true);
    expect(textarea.getAttribute("aria-invalid")).toBeNull();
    expect(textarea.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
  });

  it("ArrangeCode: button tokens submit an order, failure links the list, success moves focus", async () => {
    const explanation = "First, then second.";
    const { continueButton } = await mountActivity(
      React.createElement(ArrangeCode, {
        lines: ["first line", "second line"],
        explanation,
      })
    );
    const region = liveRegion();
    const orderList = container.querySelector("ol") as HTMLOListElement;
    expect(orderList).not.toBeNull();
    expect(orderList.getAttribute("aria-invalid")).toBeNull();

    await click(buttonWithText(container, "second line"));
    await click(buttonWithText(container, "first line"));
    const checkButton = buttonWithText(container, "Check order");
    checkButton.focus();
    await click(checkButton);

    expect(region.textContent).toBe(`Not quite. ${explanation}`);
    expectWrongField(orderList, region, explanation);
    expect(document.activeElement).toBe(checkButton);

    await click(buttonWithText(container, "Reset"));
    await click(buttonWithText(container, "first line"));
    await click(buttonWithText(container, "second line"));
    const checkAgain = buttonWithText(container, "Check order");
    checkAgain.focus();
    await click(checkAgain);

    expectCorrectRegion(region, explanation);
    expect(orderList.getAttribute("aria-invalid")).toBeNull();
    expect(orderList.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
  });

  it("RunCode: Ctrl+Enter announces checks and reason, keeps focus in the editor on failure, and moves focus on success", async () => {
    runLuauMock
      .mockResolvedValueOnce({
        output: `FAIL: double(4) should be 8\n${RESULT_MARKER} 1/2`,
        error: null,
        timedOut: false,
        elapsedMs: 3,
      })
      .mockResolvedValueOnce(PASS_RUN);
    const explanation = "It returns eight.";
    const { continueButton } = await mountActivity(
      React.createElement(RunCode, {
        instruction: "Double the number.",
        starterCode: "print(1)",
        checks: "check(true)",
        explanation,
      })
    );
    const region = liveRegion();
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.focus();
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expect(region.textContent).toBe(
      `Not quite. ${explanation} 1/2 checks passed — keep going.`
    );
    expectWrongField(textarea, region, explanation);
    expect(document.activeElement).toBe(textarea);
    expect(runLuauMock).toHaveBeenCalledTimes(1);

    await act(async () => setControlValue(textarea, "print(8)"));
    textarea.focus();
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expectCorrectRegion(region, explanation);
    expect(textarea.disabled).toBe(true);
    expect(textarea.getAttribute("aria-invalid")).toBeNull();
    expect(textarea.getAttribute("aria-describedby")).toBeNull();
    expect(document.activeElement).toBe(continueButton);
    expect(runLuauMock).toHaveBeenCalledTimes(2);
  });

  it.each<[string, typeof BuildCheckpoint]>([
    ["BuildCheckpoint", BuildCheckpoint],
    ["SaveCheckpoint", SaveCheckpoint],
  ])(
    "%s: Ctrl+Enter announces checks and reason, keeps focus in the editor on failure, and moves focus on success",
    async (_name, Checkpoint) => {
      const failRun = {
        output: `FAIL: catalog missing\n${RESULT_MARKER} 0/1`,
        error: null,
        timedOut: false,
        elapsedMs: 3,
      };
      runLuauMock
        .mockResolvedValueOnce(failRun)
        .mockResolvedValueOnce(failRun)
        .mockResolvedValueOnce(PASS_RUN);
      const explanation = "Build works.";
      const { continueButton } = await mountActivity(
        React.createElement(Checkpoint, {
          instruction: "Build the flow.",
          pieces: [{ name: "Catalog", detail: "Lists the items." }],
          checks: "check(true)",
          explanation,
        })
      );
      const region = liveRegion();
      const textarea = container.querySelector("textarea") as HTMLTextAreaElement;

      textarea.focus();
      await act(async () => setControlValue(textarea, "bad"));
      await pressKey(textarea, { key: "Enter", ctrlKey: true });
      expect(region.textContent).toBe(
        "Not quite. 0/1 checks passed — keep going."
      );
      expectWrongField(textarea, region, "0/1 checks passed — keep going.");
      expect(document.activeElement).toBe(textarea);

      await pressKey(textarea, { key: "Enter", ctrlKey: true });
      expect(region.textContent).toContain("Not quite.");
      expect(region.textContent).toContain(explanation);
      expect(region.textContent).toContain("0/1 checks passed — keep going.");
      expectWrongField(textarea, region, explanation);
      expect(document.activeElement).toBe(textarea);

      await act(async () => setControlValue(textarea, "good"));
      textarea.focus();
      await pressKey(textarea, { key: "Enter", ctrlKey: true });
      expectCorrectRegion(region, explanation);
      expect(textarea.disabled).toBe(true);
      expect(textarea.getAttribute("aria-invalid")).toBeNull();
      expect(textarea.getAttribute("aria-describedby")).toBeNull();
      expect(document.activeElement).toBe(continueButton);
      expect(runLuauMock).toHaveBeenCalledTimes(3);
    }
  );
});

describe("LessonStepper focus handoff", () => {
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    reducedMotion = false;
    installMatchMedia();
    Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
    localStorage.clear();
    useProgressStore.setState({
      hydrated: true,
      lessons: {},
      bookmarks: [],
      recentlyViewed: [],
      lastLesson: null,
      finishedPath: null,
      missedSteps: {},
      xp: 0,
      weeklyXp: {},
      streak: 0,
      longestStreak: 0,
      lastStreakDate: null,
      activityDays: {},
      lastUpdated: null,
      resetRequested: false,
    });
    runLuauMock.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("keeps focus in the editor on failure and moves it to the Finish button on success", async () => {
    const explanation = "Brings one back.";
    await mountLesson(
      React.createElement(WriteCode, {
        instruction: "Return one.",
        answer: "return 1",
        explanation,
      })
    );
    const step = container.querySelector('[data-step-index="0"]') as HTMLElement;
    const region = liveRegion(step);
    const textarea = step.querySelector("textarea") as HTMLTextAreaElement;
    const finish = finishButton();
    expect(finish.disabled).toBe(true);

    textarea.focus();
    await act(async () => setControlValue(textarea, "return 2"));
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expect(region.textContent).toBe("Not quite. Try again.");
    expectWrongField(textarea, region, "Try again.");
    expect(document.activeElement).toBe(textarea);
    expect(finish.disabled).toBe(true);

    await act(async () => setControlValue(textarea, "return 1"));
    textarea.focus();
    await pressKey(textarea, { key: "Enter", ctrlKey: true });
    expectCorrectRegion(region, explanation);
    expect(finish.disabled).toBe(false);
    expect(document.activeElement).toBe(finish);
  });

  it("keeps the live result and focus move working under prefers-reduced-motion", async () => {
    reducedMotion = true;
    installMatchMedia();
    expect(window.matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(true);

    const explanation = "Because it runs.";
    await mountLesson(
      React.createElement(Mcq, {
        question: "Pick one.",
        options: ["Right", "Wrong"],
        answer: 0,
        explanation,
      })
    );
    const step = container.querySelector('[data-step-index="0"]') as HTMLElement;
    const region = liveRegion(step);
    const finish = finishButton();
    expect(finish.disabled).toBe(true);
    expect(
      container.querySelectorAll('[role="status"][aria-live="polite"]')
    ).toHaveLength(1);

    const wrongOption = buttonContaining(step, "Wrong");
    const rightOption = buttonContaining(step, "Right");
    expect(wrongOption.className).toContain("motion-reduce:transition-none");

    wrongOption.focus();
    await click(wrongOption);
    expect(region.textContent).toBe(`Not quite. ${explanation}`);
    expectWrongField(wrongOption, region, explanation);
    expect(document.activeElement).toBe(wrongOption);
    expect(finish.disabled).toBe(true);

    rightOption.focus();
    await click(rightOption);
    expectCorrectRegion(region, explanation);
    expect(finish.disabled).toBe(false);
    expect(document.activeElement).toBe(finish);
  });
});
