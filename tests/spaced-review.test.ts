// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LessonRecord } from "@/lib/progress-store";
import {
  advanceReviewSchedule,
  buildSpacedReviewOverview,
  getSpacedReviewState,
  normalizeReviewSchedule,
  SPACED_REVIEW_INTERVALS_DAYS,
} from "@/lib/spaced-review";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import { useProgressStore } from "@/lib/progress-store";
import { getSnapshot, mergeSnapshots } from "@/lib/sync";
import {
  applyImportedProgress,
  buildProgressExport,
  parseProgressImport,
} from "@/lib/export";

function record(overrides: Partial<LessonRecord> = {}): LessonRecord {
  return {
    completedAt: "2026-12-01T12:00:00.000Z",
    reviewStage: 0,
    reviewDueAt: "2026-12-02T12:00:00.000Z",
    lastReviewedAt: null,
    lastVisitedAt: "2026-12-01T12:00:00.000Z",
    quizCorrect: 0,
    quizAttempted: 0,
    challengesSolved: 0,
    challengesAttempted: 0,
    activitiesSolved: 0,
    activitiesAttempted: 0,
    firstTrySolvedSteps: [],
    skippedSteps: [],
    skipped: false,
    ...overrides,
  };
}

describe("spaced review scheduling", () => {
  it("uses 1, 7 and 30 day intervals", () => {
    expect(SPACED_REVIEW_INTERVALS_DAYS).toEqual([1, 7, 30]);

    expect(normalizeReviewSchedule("2026-12-01T12:00:00.000Z")).toEqual({
      reviewStage: 0,
      reviewDueAt: "2026-12-02T12:00:00.000Z",
      lastReviewedAt: null,
    });
  });

  it("classifies a review as upcoming before its due time and due at it", () => {
    expect(
      getSpacedReviewState(
        record(),
        new Date("2026-12-02T11:59:59.999Z")
      )
    ).toMatchObject({
      stage: 0,
      dueAt: "2026-12-02T12:00:00.000Z",
      status: "upcoming",
      intervalDays: 1,
    });

    expect(
      getSpacedReviewState(
        record(),
        new Date("2026-12-02T12:00:00.000Z")
      )
    ).toMatchObject({
      stage: 0,
      status: "due",
      intervalDays: 1,
    });
  });

  it("advances from 1 day to 7 days to 30 days, then finishes", () => {
    let current = record();

    const first = advanceReviewSchedule(
      current,
      new Date("2026-12-02T12:00:00.000Z")
    );
    expect(first).toEqual({
      reviewStage: 1,
      reviewDueAt: "2026-12-09T12:00:00.000Z",
      lastReviewedAt: "2026-12-02T12:00:00.000Z",
    });
    current = { ...current, ...first! };

    const second = advanceReviewSchedule(
      current,
      new Date("2026-12-09T12:00:00.000Z")
    );
    expect(second).toEqual({
      reviewStage: 2,
      reviewDueAt: "2027-01-08T12:00:00.000Z",
      lastReviewedAt: "2026-12-09T12:00:00.000Z",
    });
    current = { ...current, ...second! };

    const third = advanceReviewSchedule(
      current,
      new Date("2027-01-08T12:00:00.000Z")
    );
    expect(third).toEqual({
      reviewStage: 3,
      reviewDueAt: null,
      lastReviewedAt: "2027-01-08T12:00:00.000Z",
    });
    current = { ...current, ...third! };

    expect(
      getSpacedReviewState(current, new Date("2027-02-01T12:00:00.000Z"))
    ).toMatchObject({
      stage: 3,
      dueAt: null,
      status: "done",
      intervalDays: null,
    });
    expect(
      advanceReviewSchedule(current, new Date("2027-02-01T12:00:00.000Z"))
    ).toBeNull();
  });

  it("ignores incomplete, skipped and skipped-step records", () => {
    expect(getSpacedReviewState(record({ completedAt: null }))).toBeNull();
    expect(getSpacedReviewState(record({ skipped: true }))).toBeNull();
    expect(getSpacedReviewState(record({ skippedSteps: [1] }))).toBeNull();
    expect(advanceReviewSchedule(record({ completedAt: null }))).toBeNull();
    expect(advanceReviewSchedule(record({ skipped: true }))).toBeNull();
  });

  it("normalizes old records and junk fields", () => {
    expect(
      normalizeReviewSchedule("2026-12-01T12:00:00.000Z", {})
    ).toEqual({
      reviewStage: 0,
      reviewDueAt: "2026-12-02T12:00:00.000Z",
      lastReviewedAt: null,
    });

    expect(
      normalizeReviewSchedule("2026-12-01T12:00:00.000Z", {
        reviewStage: 1,
        reviewDueAt: "not a date",
        lastReviewedAt: "2026-12-02T12:00:00.000Z",
      })
    ).toEqual({
      reviewStage: 1,
      reviewDueAt: "2026-12-09T12:00:00.000Z",
      lastReviewedAt: "2026-12-02T12:00:00.000Z",
    });

    expect(
      normalizeReviewSchedule("2026-12-01T12:00:00.000Z", {
        reviewStage: 99,
        reviewDueAt: "2027-01-08T12:00:00.000Z",
      })
    ).toEqual({
      reviewStage: 3,
      reviewDueAt: null,
      lastReviewedAt: null,
    });

    expect(
      normalizeReviewSchedule(null, {
        reviewStage: 2,
        reviewDueAt: "2027-01-08T12:00:00.000Z",
      })
    ).toEqual({
      reviewStage: 0,
      reviewDueAt: null,
      lastReviewedAt: null,
    });
  });

  it("groups due, upcoming and all reviews in course order", () => {
    const lessons = {
      a: record(),
      b: record({
        completedAt: "2026-12-15T12:00:00.000Z",
        reviewDueAt: "2026-12-16T12:00:00.000Z",
      }),
      c: record({
        completedAt: "2026-12-18T00:00:00.000Z",
        reviewDueAt: "2026-12-19T00:00:00.000Z",
      }),
      d: record({
        completedAt: "2026-11-01T12:00:00.000Z",
        reviewStage: 3,
        reviewDueAt: null,
        lastReviewedAt: "2026-12-01T12:00:00.000Z",
      }),
      skipped: record({ skipped: true }),
    };
    const titles = {
      a: "A",
      b: "B",
      c: "C",
      d: "D",
      skipped: "Skipped",
      missing: "Missing",
    };

    const overview = buildSpacedReviewOverview(
      lessons,
      titles,
      new Date("2026-12-18T12:00:00.000Z")
    );

    expect(overview.due.map((item) => item.slug)).toEqual(["a", "b"]);
    expect(overview.upcoming.map((item) => item.slug)).toEqual(["c"]);
    expect(overview.all.map((item) => item.slug)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(overview.all.find((item) => item.slug === "d")?.status).toBe(
      "done"
    );
  });
});

describe("spaced review sync and export state", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useProgressStore.getState().resetProgress();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the most advanced review schedule when syncing snapshots", () => {
    const older = sanitizeSnapshot({
      lessons: {
        scripts: record({
          reviewStage: 2,
          reviewDueAt: "2027-01-08T12:00:00.000Z",
          lastReviewedAt: "2026-12-09T12:00:00.000Z",
        }),
      },
    });
    const newer = sanitizeSnapshot({
      lessons: {
        scripts: record(),
      },
    });

    const merged = mergeSnapshots(newer, older);

    expect(merged.lessons.scripts.reviewStage).toBe(2);
    expect(merged.lessons.scripts.reviewDueAt).toBe(
      "2027-01-08T12:00:00.000Z"
    );
    expect(merged.lessons.scripts.lastReviewedAt).toBe(
      "2026-12-09T12:00:00.000Z"
    );
  });

  it("survives the progress export and import round trip", () => {
    vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
    useProgressStore.getState().markLessonComplete("scripts");

    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    useProgressStore.getState().markLessonReviewed("scripts");

    vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
    useProgressStore.getState().markLessonReviewed("scripts");

    const exported = buildProgressExport();
    expect(exported.progress.lessons.scripts).toMatchObject({
      completedAt: "2026-12-01T12:00:00.000Z",
      reviewStage: 2,
      reviewDueAt: "2027-01-08T12:00:00.000Z",
      lastReviewedAt: "2026-12-09T12:00:00.000Z",
    });

    const parsed = parseProgressImport(JSON.stringify(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons.scripts).toEqual(
      exported.progress.lessons.scripts
    );

    useProgressStore.getState().resetProgress();
    applyImportedProgress(parsed.progress);
    expect(useProgressStore.getState().lessons.scripts).toEqual(
      exported.progress.lessons.scripts
    );
    expect(getSnapshot().lessons.scripts.reviewStage).toBe(2);
  });

  it("adds a first 1-day review when importing an old completed record", () => {
    const parsed = parseProgressImport(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: "2026-12-17T00:00:00.000Z",
        progress: {
          lessons: {
            scripts: {
              completedAt: "2026-11-01T12:00:00.000Z",
              lastVisitedAt: "2026-11-01T12:00:00.000Z",
              quizCorrect: 0,
              quizAttempted: 0,
              challengesSolved: 0,
              challengesAttempted: 0,
              activitiesSolved: 0,
              activitiesAttempted: 0,
              firstTrySolvedSteps: [],
              skippedSteps: [],
              skipped: false,
            },
          },
        },
        completions: [],
      })
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons.scripts).toMatchObject({
      completedAt: "2026-11-01T12:00:00.000Z",
      reviewStage: 0,
      reviewDueAt: "2026-11-02T12:00:00.000Z",
      lastReviewedAt: null,
    });
  });

  it("survives sanitization for the server's cloud store", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: record({
          reviewStage: 1,
          reviewDueAt: "2026-12-09T12:00:00.000Z",
          lastReviewedAt: "2026-12-02T12:00:00.000Z",
        }),
      },
    });

    expect(clean.lessons.scripts).toMatchObject({
      reviewStage: 1,
      reviewDueAt: "2026-12-09T12:00:00.000Z",
      lastReviewedAt: "2026-12-02T12:00:00.000Z",
    });
  });
});
