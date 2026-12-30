// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  sectionCompletionFindMany: vi.fn(),
  sectionCompletionFindUnique: vi.fn(),
  courseCompletionFindUnique: vi.fn(),
  weeklyFirstCount: vi.fn(),
  feedbackResolvedCount: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    sectionCompletion: {
      findMany: mocks.sectionCompletionFindMany,
      findUnique: mocks.sectionCompletionFindUnique,
    },
    courseCompletion: { findUnique: mocks.courseCompletionFindUnique },
  },
}));

vi.mock("@/lib/lessons", () => ({
  countLessons: () => 3,
  getAllLessonMetas: () => [{ slug: "a" }, { slug: "b" }, { slug: "new" }],
  getCourseStructure: () => [
    {
      id: "gameplay",
      title: "Game Systems",
      description: "",
      order: 4,
      lessons: [{ slug: "a" }, { slug: "b" }, { slug: "new" }],
    },
  ],
}));

vi.mock("@/lib/weekly-first", () => ({
  getWeeklyFirstCount: mocks.weeklyFirstCount,
}));

vi.mock("@/lib/feedback-resolved", () => ({
  getFeedbackResolvedCount: mocks.feedbackResolvedCount,
}));

// Real English strings so the note box renders the copy a learner sees.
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
  useLesson: () => ({ slug: "notes-lesson", title: "Notes lesson" }),
}));

vi.mock("@/components/lessons/read-aloud", () => ({
  extractProseText: () => "",
  ReadAloudButton: () => null,
  cancelSpeech: () => {},
}));

import { StepNote } from "@/components/lessons/step-note";
import { LessonStepper } from "@/components/lessons/lesson-stepper";
import { getShareableCertificate } from "@/lib/certificates";
import { getPublicProfile, extractPublicStats } from "@/lib/users";
import { extractBadgeStats } from "@/lib/badges";
import {
  applyImportedProgress,
  buildProgressExport,
  parseProgressImport,
} from "@/lib/export";
import {
  buildHandoffPayloadFromStorage,
  mergeHandoffSnapshots,
  parseProgressStorage,
  PROGRESS_STORAGE_KEY,
  snapshotHasProgress,
  validateHandoffPayload,
} from "@/lib/handoff";
import {
  cleanNoteText,
  MAX_NOTE_LENGTH,
  MAX_NOTES_PER_LESSON,
  sanitizeNotes,
} from "@/lib/notes";
import { useProgressStore } from "@/lib/progress-store";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import {
  applySnapshot,
  getSnapshot,
  hasAnyProgress,
  mergeSnapshots,
} from "@/lib/sync";
import type { ProgressSnapshot } from "@/lib/sync-types";

const store = () => useProgressStore.getState();
const PRIVATE_TEXT = "my private note about step one";

function lessonRecord() {
  return {
    completedAt: "2026-12-01T10:00:00.000Z",
    reviewStage: 0,
    reviewDueAt: "2026-12-02T10:00:00.000Z",
    lastReviewedAt: null,
    lastVisitedAt: "2026-12-01T10:00:00.000Z",
    quizCorrect: 0,
    quizAttempted: 0,
    challengesSolved: 0,
    challengesAttempted: 0,
    activitiesSolved: 0,
    activitiesAttempted: 0,
    firstTrySolvedSteps: [],
    skippedSteps: [],
    skipped: false,
  };
}

beforeEach(() => {
  localStorage.clear();
  store().resetProgress();
  useProgressStore.setState({ resetRequested: false, hydrated: true });
  vi.clearAllMocks();
  mocks.weeklyFirstCount.mockResolvedValue(0);
  mocks.feedbackResolvedCount.mockResolvedValue(0);
  mocks.sectionCompletionFindMany.mockResolvedValue([]);
});

describe("note text cleaning", () => {
  it("normalises newlines, strips control and invisible characters, trims and bounds", () => {
    expect(cleanNoteText("  first\r\nsecond\re\u0007third\u202E  ")).toBe(
      "first\nsecond\nethird"
    );
    expect(cleanNoteText("x".repeat(MAX_NOTE_LENGTH + 50))).toHaveLength(
      MAX_NOTE_LENGTH
    );
    expect(cleanNoteText("   ")).toBe("");
    expect(cleanNoteText(42)).toBe("");
  });
});

describe("sanitizeNotes", () => {
  it("keeps valid notes and drops junk keys, steps and empty text", () => {
    const clean = sanitizeNotes({
      scripts: {
        "0": "  keep me  ",
        "1": "   ",
        "2": 99,
        "-1": "bad step",
        "1.5": "bad step",
        "3x": "bad step",
        "4": "x".repeat(MAX_NOTE_LENGTH + 20),
      },
      "bad slug!": { "0": "nope" },
      loops: "not an object",
      tables: ["not", "an", "object"],
    });

    expect(clean).toEqual({
      scripts: {
        "0": "keep me",
        "4": "x".repeat(MAX_NOTE_LENGTH),
      },
    });
  });

  it("returns an empty map for missing or malformed values", () => {
    expect(sanitizeNotes(undefined)).toEqual({});
    expect(sanitizeNotes(null)).toEqual({});
    expect(sanitizeNotes("note")).toEqual({});
    expect(sanitizeNotes([])).toEqual({});
  });

  it("caps notes per lesson and never accepts prototype keys", () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < MAX_NOTES_PER_LESSON + 5; i++) many[String(i)] = `n${i}`;
    const capped = sanitizeNotes({ scripts: many });
    expect(Object.keys(capped.scripts)).toHaveLength(MAX_NOTES_PER_LESSON);

    const proto = sanitizeNotes(
      JSON.parse('{"__proto__":{"0":"poison"},"scripts":{"0":"safe"}}')
    );
    expect(proto).toEqual({ scripts: { "0": "safe" } });
    expect(({} as Record<string, unknown>).poison).toBeUndefined();
  });

  it("sanitizeSnapshot defaults old snapshots to no notes and keeps new ones", () => {
    const old = sanitizeSnapshot({
      lessons: { scripts: lessonRecord() },
      xp: 30,
    } as unknown as Partial<ProgressSnapshot>);
    expect(old.notes).toEqual({});

    const fresh = sanitizeSnapshot({
      notes: { scripts: { "2": "  remember the pair  " } },
    });
    expect(fresh.notes).toEqual({ scripts: { "2": "remember the pair" } });
  });
});

describe("step note progress action", () => {
  it("saves a cleaned note without changing lessons, XP, streak or completion", () => {
    store().setStepNote("scripts", 1, "  remember this \u0007 ");

    expect(store().notes).toEqual({ scripts: { "1": "remember this" } });
    expect(store().lessons.scripts).toBeUndefined();
    expect(store().xp).toBe(0);
    expect(store().streak).toBe(0);
    expect(store().lastUpdated).not.toBeNull();
  });

  it("bounds long notes and replaces an existing note on the same step", () => {
    store().setStepNote("scripts", 0, "first");
    store().setStepNote("scripts", 0, "second");
    store().setStepNote("scripts", 1, "y".repeat(MAX_NOTE_LENGTH + 100));

    expect(store().notes.scripts["0"]).toBe("second");
    expect(store().notes.scripts["1"]).toHaveLength(MAX_NOTE_LENGTH);
  });

  it("removes a note when the text is empty and clears all notes on reset", () => {
    store().setStepNote("scripts", 1, "keep");
    store().setStepNote("scripts", 2, "also keep");
    store().setStepNote("scripts", 1, "   ");
    expect(store().notes).toEqual({ scripts: { "2": "also keep" } });
    store().setStepNote("scripts", 2, "");
    expect(store().notes).toEqual({});

    store().setStepNote("scripts", 0, "one more");
    store().resetProgress();
    expect(store().notes).toEqual({});
  });

  it("writes notes into persisted local progress and survives a restore without notes", () => {
    store().setStepNote("scripts", 3, "persisted");
    const raw = localStorage.getItem("luau-learn:progress:v1");
    expect(raw).toContain("persisted");
    expect(JSON.parse(raw!).state.notes).toEqual({
      scripts: { "3": "persisted" },
    });

    const old = sanitizeSnapshot({}) as ProgressSnapshot;
    expect(old.notes).toEqual({});
    // An old restore call with no notes field keeps the notes already saved.
    store().restoreProgress({
      ...old,
      lessons: {},
      notes: undefined,
    } as unknown as ProgressSnapshot);
    expect(store().notes).toEqual({ scripts: { "3": "persisted" } });
  });
});

describe("notes in progress export and import", () => {
  it("round-trips notes through the export file", () => {
    store().setStepNote("scripts", 2, PRIVATE_TEXT);
    const exported = buildProgressExport();
    expect(exported.progress.notes).toEqual({
      scripts: { "2": PRIVATE_TEXT },
    });

    const raw = JSON.stringify(exported);
    const parsed = parseProgressImport(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.notes).toEqual({ scripts: { "2": PRIVATE_TEXT } });

    store().resetProgress();
    applyImportedProgress(parsed.progress);
    expect(store().notes).toEqual({ scripts: { "2": PRIVATE_TEXT } });
  });

  it("imports an old export with no notes cleanly", () => {
    const parsed = parseProgressImport(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: "2026-12-17T00:00:00.000Z",
        progress: {
          lessons: { scripts: lessonRecord() },
          xp: 30,
          bookmarks: ["scripts"],
        },
        completions: [],
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.notes).toEqual({});
    expect(parsed.progress.lessons.scripts.completedAt).toBe(
      "2026-12-01T10:00:00.000Z"
    );
    expect(parsed.progress.xp).toBe(30);
  });

  it("cleans and bounds notes on import", () => {
    const parsed = parseProgressImport(
      JSON.stringify({
        progress: {
          notes: {
            scripts: {
              "0": `  ${"z".repeat(MAX_NOTE_LENGTH + 30)}  `,
              "1": "\u0000\u0001",
              "bad": "dropped",
            },
            "__proto__": { "0": "dropped" },
          },
        },
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.notes).toEqual({
      scripts: { "0": "z".repeat(MAX_NOTE_LENGTH) },
    });
  });
});

describe("notes in sync and old snapshots", () => {
  it("includes notes in the synced snapshot and counts a note as progress", () => {
    const empty = sanitizeSnapshot({});
    applySnapshot(empty);
    expect(hasAnyProgress(getSnapshot())).toBe(false);

    store().setStepNote("scripts", 1, PRIVATE_TEXT);
    expect(getSnapshot().notes).toEqual({ scripts: { "1": PRIVATE_TEXT } });
    expect(hasAnyProgress(getSnapshot())).toBe(true);
  });

  it("merges notes from both sides, with the newer cloud note winning on a clash", () => {
    const cloud = sanitizeSnapshot({
      notes: { scripts: { "0": "cloud" }, loops: { "1": "cloud only" } },
    });
    const local = sanitizeSnapshot({
      notes: { scripts: { "0": "local", "2": "local only" } },
    });
    const merged = mergeSnapshots(cloud, local);
    expect(merged.notes).toEqual({
      scripts: { "0": "cloud", "2": "local only" },
      loops: { "1": "cloud only" },
    });
  });

  it("syncs old snapshots that have no notes without failing", () => {
    const oldCloud = sanitizeSnapshot({
      lessons: { scripts: lessonRecord() },
      xp: 30,
      lastUpdated: "2026-12-01T10:00:00.000Z",
    } as unknown as Partial<ProgressSnapshot>);
    const oldLocal = sanitizeSnapshot({
      bookmarks: ["scripts"],
    } as unknown as Partial<ProgressSnapshot>);
    expect(oldCloud.notes).toEqual({});
    expect(oldLocal.notes).toEqual({});

    const merged = mergeSnapshots(oldCloud, oldLocal);
    expect(merged.notes).toEqual({});
    expect(merged.xp).toBe(30);
    expect(merged.bookmarks).toEqual(["scripts"]);
    expect(merged.lessons.scripts.completedAt).toBe(
      "2026-12-01T10:00:00.000Z"
    );
    expect(hasAnyProgress(oldCloud)).toBe(true);
  });

  it("carries notes through the legacy handoff validators and merges", () => {
    const valid = validateHandoffPayload({
      progress: { notes: { scripts: { "0": "  hello  " } } },
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.payload.progress?.notes).toEqual({
      scripts: { "0": "hello" },
    });
    expect(snapshotHasProgress({ notes: { scripts: { "0": "hello" } } })).toBe(
      true
    );

    expect(
      validateHandoffPayload({
        progress: { notes: { scripts: { "0": 42 } } },
      }).ok
    ).toBe(false);
    expect(
      validateHandoffPayload({
        progress: { notes: { scripts: { "0": "x".repeat(5000) } } },
      }).ok
    ).toBe(false);
    expect(
      validateHandoffPayload({
        progress: { notes: { "__proto__": { "0": "x" } } },
      }).ok
    ).toBe(false);

    const old = validateHandoffPayload({
      progress: { lessons: { scripts: lessonRecord() }, xp: 30 },
    });
    expect(old.ok).toBe(true);

    const merged = mergeHandoffSnapshots(
      sanitizeSnapshot({ notes: { scripts: { "0": "existing" } } }),
      sanitizeSnapshot({ notes: { scripts: { "1": "incoming" } } })
    );
    expect(merged.notes).toEqual({
      scripts: { "0": "existing", "1": "incoming" },
    });

    const stored = parseProgressStorage(
      JSON.stringify({
        state: { notes: { scripts: { "0": "from storage" } }, xp: 5 },
        version: 1,
      })
    );
    expect(stored?.notes).toEqual({ scripts: { "0": "from storage" } });
    const carried = buildHandoffPayloadFromStorage((key) =>
      key === PROGRESS_STORAGE_KEY
        ? JSON.stringify({
            state: { notes: { scripts: { "0": "from storage" } } },
            version: 1,
          })
        : null
    );
    expect(carried?.progress?.notes).toEqual({
      scripts: { "0": "from storage" },
    });
  });
});

describe("notes stay private", () => {
  function userWithNotes(id = "u1") {
    return {
      id,
      handle: "learner",
      publicProfile: true,
      name: "Learner",
      avatar: null,
      title: null,
      status: null,
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
      progress: {
        data: {
          lessons: {
            a: lessonRecord(),
            b: lessonRecord(),
          },
          xp: 60,
          notes: { a: { "0": PRIVATE_TEXT }, b: { "1": PRIVATE_TEXT } },
        },
      },
      completions: [],
      _count: { followers: 0, following: 0 },
    };
  }

  it("public stats, badge stats and the public profile never expose notes", async () => {
    const raw = userWithNotes().progress.data;
    expect(
      JSON.stringify(extractPublicStats(raw)),
      "public stats"
    ).not.toContain(PRIVATE_TEXT);
    expect(
      JSON.stringify(
        extractBadgeStats(raw, 3, new Set(["a", "b", "new"]))
      ),
      "badge stats"
    ).not.toContain(PRIVATE_TEXT);

    mocks.userFindUnique.mockResolvedValue(userWithNotes());
    mocks.sectionCompletionFindMany.mockResolvedValue([
      { sectionId: "gameplay", completedAt: new Date("2026-12-09T12:00:00.000Z") },
    ]);
    const profile = await getPublicProfile("learner");
    expect(profile, "profile").not.toBeNull();
    expect(profile!.stats.lessonsCompleted).toBe(2);
    expect(JSON.stringify(profile)).not.toContain(PRIVATE_TEXT);
    expect(
      Object.keys(profile as unknown as Record<string, unknown>)
    ).not.toContain("notes");
  });

  it("a shared certificate response never exposes notes", async () => {
    mocks.userFindUnique.mockResolvedValue(userWithNotes("u1"));
    mocks.sectionCompletionFindUnique.mockResolvedValue({
      completedAt: new Date("2026-12-09T12:00:00.000Z"),
    });
    const certificate = await getShareableCertificate(
      "learner",
      "section-gameplay"
    );
    expect(certificate, "certificate").not.toBeNull();
    expect(JSON.stringify(certificate)).not.toContain(PRIVATE_TEXT);
    expect(Object.keys(certificate!)).toEqual([
      "handle",
      "name",
      "scope",
      "title",
      "completedAt",
    ]);
  });
});

describe("step note box", () => {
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

  function setTextarea(element: HTMLTextAreaElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    expect(setter).toBeTypeOf("function");
    setter!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function buttonWithText(scope: ParentNode, text: string): HTMLButtonElement {
    const button = Array.from(scope.querySelectorAll("button")).find(
      (item) => item.textContent?.trim() === text
    );
    expect(button, `button ${text}`).toBeDefined();
    return button as HTMLButtonElement;
  }

  it("saves a note, shows it again on return, and clears it", async () => {
    await act(async () => {
      root.render(React.createElement(StepNote, { slug: "scripts", step: 1 }));
    });
    const label = container.querySelector("label") as HTMLLabelElement;
    expect(label.textContent).toBe("Private note for this step");
    expect(label.htmlFor).toBe("step-note-scripts-1");
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea.getAttribute("maxlength")).toBe(String(MAX_NOTE_LENGTH));
    expect(textarea.value).toBe("");
    expect(buttonWithText(container, "Save note").disabled).toBe(true);

    await act(async () => {
      setTextarea(textarea, PRIVATE_TEXT);
    });
    await act(async () => {
      buttonWithText(container, "Save note").click();
    });
    expect(store().notes).toEqual({ scripts: { "1": PRIVATE_TEXT } });
    expect(container.textContent).toContain("Note saved.");

    // Returning to the step mounts the box again and shows the saved note.
    await act(async () => {
      root.render(React.createElement("div", null));
    });
    await act(async () => {
      root.render(React.createElement(StepNote, { slug: "scripts", step: 1 }));
    });
    const again = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(again.value).toBe(PRIVATE_TEXT);

    await act(async () => {
      buttonWithText(container, "Clear note").click();
    });
    expect(store().notes).toEqual({});
    const cleared = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(cleared.value).toBe("");
  });

  it("shows the note box on the active step and restores its note after moving away and back", async () => {
    const steps = [
      React.createElement("p", { key: "first" }, "First step prose"),
      React.createElement("p", { key: "second" }, "Second step prose"),
    ];
    await act(async () => {
      root.render(
        React.createElement(LessonStepper, {
          title: "Notes lesson",
          description: "",
          stepMetas: steps.map(() => ({ hasActivity: false })),
          activitySteps: [],
          startsOpen: true,
          prevSlug: null,
          prevTitle: null,
          nextSlug: "next",
          nextTitle: "Next",
          children: steps,
        })
      );
    });

    const firstBox = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(firstBox).not.toBeNull();
    expect(firstBox.id).toBe("step-note-notes-lesson-0");

    await act(async () => {
      setTextarea(firstBox, "note on step one");
    });
    await act(async () => {
      buttonWithText(container, "Save note").click();
    });
    expect(store().notes["notes-lesson"]).toEqual({
      "0": "note on step one",
    });

    await act(async () => {
      buttonWithText(container, "Continue").click();
    });
    const secondBox = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(secondBox.id).toBe("step-note-notes-lesson-1");
    expect(secondBox.value).toBe("");

    await act(async () => {
      buttonWithText(container, "Back").click();
    });
    const returned = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(returned.id).toBe("step-note-notes-lesson-0");
    expect(returned.value).toBe("note on step one");
  });
});
