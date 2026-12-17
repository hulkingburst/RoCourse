// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string) => key, {
      rich: (key: string) => key,
    }),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  Link: "a",
}));

vi.mock("@/components/lessons/lesson-context", () => ({
  useLesson: () => ({ slug: "final-project", title: "The final project" }),
}));

vi.mock("@/components/lessons/read-aloud", () => ({
  extractProseText: () => "",
  ReadAloudButton: () => null,
  cancelSpeech: () => {},
}));

import { LessonStepper } from "@/components/lessons/lesson-stepper";
import { ChooseBuild } from "@/components/activities/choose-build";
import { Variant } from "@/components/activities/variant";
import { FillBlank } from "@/components/activities/fill-blank";
import { WriteCode } from "@/components/activities/write-code";
import { isLessonComplete, useProgressStore } from "@/lib/progress-store";

interface BuildCase {
  path: "tycoon" | "collector";
  buildNameKey: string;
  fillAnswer: string;
  fillPrompt: string;
  codeAnswer: string;
  codeInstruction: string;
}

const BUILDS: BuildCase[] = [
  {
    path: "tycoon",
    buildNameKey: "buildTycoonName",
    fillAnswer: "ReplicatedStorage",
    fillPrompt: "The RemoteEvents live in a folder named ____.",
    codeAnswer: "return GameMath",
    codeInstruction: "Finish the GameMath module.",
  },
  {
    path: "collector",
    buildNameKey: "buildCollectorName",
    fillAnswer: "Pickups",
    fillPrompt: "The coin pickups live in a folder named ____.",
    codeAnswer: "return GameConfig",
    codeInstruction: "Finish the GameConfig module.",
  },
];

function chooseButton(container: HTMLElement, build: BuildCase): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button[aria-pressed]")).find(
    (item) => item.textContent?.includes(build.buildNameKey)
  );
  expect(button, `build button ${build.buildNameKey}`).toBeDefined();
  return button as HTMLButtonElement;
}

function navButton(container: HTMLElement): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((item) =>
    ["continue", "finishLesson"].includes(item.textContent?.trim() ?? "")
  );
  expect(button, "Continue/Finish button").toBeDefined();
  return button as HTMLButtonElement;
}

function buttonWithText(scope: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find(
    (item) => item.textContent?.trim() === text
  );
  expect(button, `button ${text}`).toBeDefined();
  return button as HTMLButtonElement;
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

describe("LessonStepper per-step context", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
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

  async function click(element: HTMLElement): Promise<void> {
    await act(async () => {
      element.click();
    });
  }

  async function renderLesson(): Promise<void> {
    const steps = [
      React.createElement(ChooseBuild),
      React.createElement(
        React.Fragment,
        null,
        ...BUILDS.map((build) =>
          React.createElement(Variant, {
            key: `${build.path}-fill`,
            name: build.path,
            children: React.createElement(FillBlank, {
              prompt: build.fillPrompt,
              answer: build.fillAnswer,
            }),
          })
        )
      ),
      React.createElement(
        React.Fragment,
        null,
        ...BUILDS.map((build) =>
          React.createElement(Variant, {
            key: `${build.path}-code`,
            name: build.path,
            children: React.createElement(WriteCode, {
              instruction: build.codeInstruction,
              answer: [build.codeAnswer],
            }),
          })
        )
      ),
    ];

    await act(async () => {
      root.render(
        React.createElement(LessonStepper, {
          title: "The final project",
          description: "",
          stepMetas: steps.map(() => ({ hasActivity: true })),
          activitySteps: [1, 2],
          startsOpen: true,
          prevSlug: null,
          prevTitle: null,
          nextSlug: "next",
          nextTitle: "Next",
          children: steps,
        })
      );
    });
  }

  it.each(BUILDS)(
    "mounts $path Variant activities unsolved and completes both graded steps",
    async (build) => {
      await renderLesson();

      await click(chooseButton(container, build));

      const fillStep = container.querySelector('[data-step-index="1"]') as HTMLElement;
      const codeStep = container.querySelector('[data-step-index="2"]') as HTMLElement;
      const input = fillStep.querySelector("input") as HTMLInputElement;
      const textarea = codeStep.querySelector("textarea") as HTMLTextAreaElement;

      // ChooseBuild solved step 0. The Variant activities in later steps must
      // mount idle and enabled, ready for the learner to answer.
      expect(input).not.toBeNull();
      expect(input.disabled).toBe(false);
      expect(textarea).not.toBeNull();
      expect(textarea.disabled).toBe(false);
      expect(fillStep.textContent).not.toContain("correct");
      expect(codeStep.textContent).not.toContain("correct");
      expect(navButton(container).disabled).toBe(false);

      await click(navButton(container));
      expect(fillStep.hidden).toBe(false);

      await act(async () => {
        setControlValue(input, build.fillAnswer);
      });
      await click(buttonWithText(fillStep, "check"));

      expect(input.disabled).toBe(true);
      expect(navButton(container).disabled).toBe(false);

      await click(navButton(container));
      expect(codeStep.hidden).toBe(false);

      await act(async () => {
        setControlValue(textarea, build.codeAnswer);
      });
      await click(buttonWithText(codeStep, "checkAnswer"));

      expect(textarea.disabled).toBe(true);
      expect(navButton(container).disabled).toBe(false);
      expect(navButton(container).textContent).toContain("finishLesson");

      await click(navButton(container));

      const record = useProgressStore.getState().lessons["final-project"];
      expect(isLessonComplete(useProgressStore.getState().lessons, "final-project")).toBe(
        true
      );
      expect(record.activitiesSolved).toBe(3);
      expect(record.firstTrySolvedSteps).toEqual(["1", "2"]);
    }
  );
});
