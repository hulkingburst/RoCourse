// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real English strings so the tests read the copy a learner sees.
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
  useLesson: () => ({ slug: "loops", title: "Loops" }),
}));

vi.mock("@/components/lessons/read-aloud", () => ({
  extractProseText: () => "",
  ReadAloudButton: () => null,
  cancelSpeech: () => {},
}));

import { LessonStepper } from "@/components/lessons/lesson-stepper";
import {
  parseStepParam,
  resolveStepLink,
} from "@/lib/lesson-step-link";
import { useProgressStore, type LessonRecord } from "@/lib/progress-store";

function lessonRecord(): LessonRecord {
  return {
    completedAt: "2027-01-01T00:00:00.000Z",
    reviewStage: 0,
    reviewDueAt: null,
    lastReviewedAt: null,
    lastVisitedAt: "2027-01-01T00:00:00.000Z",
    quizCorrect: 0,
    quizAttempted: 0,
    challengesSolved: 0,
    challengesAttempted: 0,
    activitiesSolved: 1,
    activitiesAttempted: 1,
    firstTrySolvedSteps: ["2"],
    skippedSteps: [],
    skipped: false,
  };
}

describe("parseStepParam", () => {
  it("reads a 1-based step number into a 0-based index", () => {
    expect(parseStepParam("1", 4)).toBe(0);
    expect(parseStepParam("3", 4)).toBe(2);
    expect(parseStepParam("4", 4)).toBe(3);
    expect(parseStepParam(" 2 ", 4)).toBe(1);
  });

  it("rejects missing, malformed and out-of-range values", () => {
    expect(parseStepParam(null, 4)).toBeNull();
    expect(parseStepParam(undefined, 4)).toBeNull();
    expect(parseStepParam("", 4)).toBeNull();
    expect(parseStepParam("0", 4)).toBeNull();
    expect(parseStepParam("-1", 4)).toBeNull();
    expect(parseStepParam("5", 4)).toBeNull();
    expect(parseStepParam("2.5", 4)).toBeNull();
    expect(parseStepParam("2a", 4)).toBeNull();
    expect(parseStepParam("1e2", 4)).toBeNull();
    expect(parseStepParam("abc", 4)).toBeNull();
    expect(parseStepParam("1", 0)).toBeNull();
  });
});

describe("resolveStepLink", () => {
  const metas = [
    { hasActivity: false },
    { hasActivity: false },
    { hasActivity: true },
    { hasActivity: false },
  ];

  it("opens any step of a completed lesson", () => {
    expect(resolveStepLink(3, metas, true)).toEqual({ step: 3, blocked: false });
    expect(resolveStepLink(2, metas, true)).toEqual({ step: 2, blocked: false });
  });

  it("allows steps up to and including the first gated step", () => {
    expect(resolveStepLink(0, metas, false)).toEqual({ step: 0, blocked: false });
    expect(resolveStepLink(1, metas, false)).toEqual({ step: 1, blocked: false });
    expect(resolveStepLink(2, metas, false)).toEqual({ step: 2, blocked: false });
  });

  it("falls back to the first gated step for a later step", () => {
    expect(resolveStepLink(3, metas, false)).toEqual({ step: 2, blocked: true });
  });

  it("does not gate a lesson with no activity steps", () => {
    const prose = [{ hasActivity: false }, { hasActivity: false }];
    expect(resolveStepLink(1, prose, false)).toEqual({ step: 1, blocked: false });
  });
});

describe("shared lesson step links", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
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
    window.history.replaceState({}, "", "/lessons/loops");
    useProgressStore.setState({
      hydrated: true,
      lessons: {},
      bookmarks: [],
      recentlyViewed: [],
      lastLesson: null,
      finishedPath: null,
      missedSteps: {},
      notes: {},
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

  async function renderLesson(): Promise<void> {
    const props = {
      title: "Loops",
      description: "",
      stepMetas: [
        { hasActivity: false },
        { hasActivity: false },
        { hasActivity: true },
        { hasActivity: false },
      ],
      activitySteps: [2],
      startsOpen: true,
      prevSlug: null,
      prevTitle: null,
      nextSlug: "next",
      nextTitle: "Next",
      children: [0, 1, 2, 3].map((index) =>
        React.createElement("div", { key: index }, `Step content ${index}`)
      ),
    };
    await act(async () => {
      root.render(React.createElement(LessonStepper, props));
    });
  }

  function visibleStep(): string | null {
    const steps = Array.from(
      container.querySelectorAll<HTMLElement>("[data-step-index]")
    ).filter((step) => !step.hidden);
    expect(steps).toHaveLength(1);
    return steps[0].getAttribute("data-step-index");
  }

  function statusLines(): string[] {
    return Array.from(container.querySelectorAll('[role="status"]')).map(
      (node) => node.textContent?.trim() ?? ""
    );
  }

  it("opens the step named in the link on load", async () => {
    window.history.replaceState({}, "", "/lessons/loops?step=2");
    await renderLesson();

    expect(visibleStep()).toBe("1");
    expect(container.textContent).toContain("Step 2 of 4");
    expect(
      statusLines().some((line) => line.startsWith("Solve step"))
    ).toBe(false);
  });

  it("opens the first gated step and explains why for an unreached step", async () => {
    window.history.replaceState({}, "", "/lessons/loops?step=4");
    await renderLesson();

    expect(visibleStep()).toBe("2");
    expect(container.textContent).toContain("Step 3 of 4");
    expect(statusLines()).toContain(
      "Solve step 3 first — later steps unlock after it."
    );
  });

  it("hides the gate notice on the completion screen", async () => {
    window.history.replaceState({}, "", "/lessons/loops?step=4");
    await renderLesson();
    expect(statusLines()).toContain(
      "Solve step 3 first — later steps unlock after it."
    );

    await act(async () => {
      useProgressStore.setState({ lessons: { loops: lessonRecord() } });
    });

    const buttonWithText = (text: string): HTMLButtonElement => {
      const button = Array.from(container.querySelectorAll("button")).find(
        (item) => item.textContent?.trim() === text
      );
      expect(button, `button ${text}`).toBeDefined();
      return button as HTMLButtonElement;
    };

    await act(async () => {
      buttonWithText("Continue").click();
    });
    await act(async () => {
      buttonWithText("Finish lesson").click();
    });

    expect(container.textContent).toContain("Lesson complete!");
    expect(
      statusLines().some((line) => line.startsWith("Solve step"))
    ).toBe(false);
  });

  it("opens any linked step of a completed lesson without a notice", async () => {
    window.history.replaceState({}, "", "/lessons/loops?step=4");
    useProgressStore.setState({ lessons: { loops: lessonRecord() } });
    await renderLesson();

    expect(visibleStep()).toBe("3");
    expect(container.textContent).toContain("Step 4 of 4");
    expect(
      statusLines().some((line) => line.startsWith("Solve step"))
    ).toBe(false);
  });

  it("ignores an invalid step value and opens the first step", async () => {
    window.history.replaceState({}, "", "/lessons/loops?step=abc");
    await renderLesson();

    expect(visibleStep()).toBe("0");
    expect(
      statusLines().some((line) => line.startsWith("Solve step"))
    ).toBe(false);
  });

  it("copies the full current URL with the visible step number", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    window.history.replaceState({}, "", "/es/lessons/loops?step=3");
    await renderLesson();

    const copy = container.querySelector(
      'button[aria-label="Copy link to this step"]'
    ) as HTMLButtonElement;
    expect(copy).not.toBeNull();

    await act(async () => {
      copy.click();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith(
      "http://localhost:3000/es/lessons/loops?step=3"
    );
    expect(
      container.querySelector('button[aria-label="Link copied"]')
    ).not.toBeNull();
  });
});
