import { describe, expect, it } from "vitest";
import {
  GUEST_STORAGE_KEY,
  HANDOFF_TOKEN_RE,
  MAX_HANDOFF_BYTES,
  PROGRESS_STORAGE_KEY,
  buildHandoffPayloadFromStorage,
  buildHandoffUrl,
  createHandoffToken,
  isAllowedHandoffOrigin,
  isHandoffPath,
  parseGuestStorage,
  parseProgressStorage,
  parseStoredHandoffPayload,
  safeHandoffDestination,
  validateHandoffPayload,
  mergeAccountWithHandoff,
  mergeHandoffSnapshots,
} from "@/lib/handoff";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import type { ProgressSnapshot } from "@/lib/sync-types";

function lesson(overrides: Record<string, unknown> = {}) {
  return {
    completedAt: null,
    reviewStage: 0,
    reviewDueAt: null,
    lastReviewedAt: null,
    lastVisitedAt: "2026-12-01T00:00:00.000Z",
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

function emptySnapshot(): ProgressSnapshot {
  return sanitizeSnapshot({});
}

function snapshot(overrides: Partial<ProgressSnapshot> = {}): ProgressSnapshot {
  return sanitizeSnapshot(overrides);
}

describe("handoff payload validation", () => {
  it("accepts a valid progress snapshot and guest identity", () => {
    const valid = {
      progress: snapshot({
        lessons: {
          scripts: lesson({
            completedAt: "2026-12-01T12:00:00.000Z",
            lastVisitedAt: "2026-12-02T12:00:00.000Z",
            quizAttempted: 2,
            quizCorrect: 2,
          }),
        },
        bookmarks: ["scripts"],
        xp: 120,
        lastUpdated: "2026-12-02T12:00:00.000Z",
      }),
      guest: {
        guestId: "guest-12345678",
        token: "signed-token",
        name: "Learner",
      },
    };
    const checked = validateHandoffPayload(valid);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.payload.progress?.xp).toBe(120);
      expect(checked.payload.guest?.name).toBe("Learner");
    }
  });

  it("accepts guest-only payloads and rejects an empty payload", () => {
    expect(
      validateHandoffPayload({
        guest: { guestId: "guest-12345678", token: null, name: "A" },
      }).ok
    ).toBe(true);
    expect(validateHandoffPayload({}).ok).toBe(false);
  });

  it("rejects non-objects, arrays and unknown top-level fields", () => {
    expect(validateHandoffPayload(null).ok).toBe(false);
    expect(validateHandoffPayload([]).ok).toBe(false);
    expect(validateHandoffPayload("progress").ok).toBe(false);
    expect(
      validateHandoffPayload({
        progress: emptySnapshot(),
        notifications: [],
      }).ok
    ).toBe(false);
  });

  it("rejects progress with unknown keys or wrong types", () => {
    const bad: unknown[] = [
      { progress: { ...emptySnapshot(), evil: true } },
      { progress: { ...emptySnapshot(), xp: -1 } },
      { progress: { ...emptySnapshot(), xp: "120" } },
      { progress: { ...emptySnapshot(), streak: Number.NaN } },
      { progress: { ...emptySnapshot(), bookmarks: [1, 2] } },
      { progress: { ...emptySnapshot(), lessons: [] } },
      { progress: { ...emptySnapshot(), lessons: { scripts: [] } } },
      {
        progress: {
          ...emptySnapshot(),
          lessons: { scripts: { ...lesson(), unknownField: 1 } },
        },
      },
      {
        progress: {
          ...emptySnapshot(),
          lessons: { scripts: lesson({ skippedSteps: [-1] }) },
        },
      },
      {
        progress: {
          ...emptySnapshot(),
          lessons: { scripts: lesson({ completedAt: "not a date" }) },
        },
      },
      {
        progress: {
          ...emptySnapshot(),
          lessons: { scripts: lesson({ reviewStage: 99 }) },
        },
      },
      { progress: { ...emptySnapshot(), weeklyXp: { "2026-12-02": 5 } } },
      { progress: { ...emptySnapshot(), activityDays: { yesterday: 1 } } },
      { progress: { ...emptySnapshot(), lastDailyChallengeDate: "12/01/2026" } },
      { progress: { ...emptySnapshot(), missedSteps: { scripts: [1.5] } } },
      { progress: { ...emptySnapshot(), lastUpdated: "yesterday" } },
      { progress: { ...emptySnapshot(), xp: 500_001 } },
      { progress: { ...emptySnapshot(), finishedPath: "obby" } },
    ];
    for (const payload of bad) {
      expect(validateHandoffPayload(payload).ok).toBe(false);
    }
  });

  it("rejects prototype-polluting lesson slugs", () => {
    const payload = JSON.parse(
      `{"progress":{"lessons":{"__proto__":${JSON.stringify(lesson())}}}}`
    );
    expect(validateHandoffPayload(payload).ok).toBe(false);
  });

  it("rejects invalid guest identities", () => {
    for (const guest of [
      { guestId: "short", token: null, name: "A" },
      { guestId: "guest-12345678", token: 5, name: "A" },
      { guestId: "guest-12345678", token: null, name: "x".repeat(25) },
      { guestId: "guest-12345678", token: null, name: "A", extra: 1 },
      { guestId: "guest-12345678" as string, token: "x".repeat(5000), name: "A" },
    ]) {
      expect(validateHandoffPayload({ guest }).ok).toBe(false);
    }
  });

  it("cleans and moderates guest names", () => {
    const cleaned = validateHandoffPayload({
      guest: { guestId: "guest-12345678", token: "tok", name: " \u0000 Sam \u001F " },
    });
    expect(cleaned.ok).toBe(true);
    if (cleaned.ok) expect(cleaned.payload.guest?.name).toBe("Sam");

    for (const bad of ["sam@example.com", "www.evil.example", "bob the ass"]) {
      const checked = validateHandoffPayload({
        guest: { guestId: "guest-12345678", token: "tok", name: bad },
      });
      expect(checked.ok).toBe(true);
      if (checked.ok) expect(checked.payload.guest?.name).toBe("");
    }
  });

  it("parses a stored payload from either an object or a JSON string", () => {
    const payload = { progress: snapshot({ xp: 40 }) };
    expect(parseStoredHandoffPayload(payload).ok).toBe(true);
    expect(parseStoredHandoffPayload(JSON.stringify(payload)).ok).toBe(true);
    expect(parseStoredHandoffPayload("not json").ok).toBe(false);
    expect(parseStoredHandoffPayload({ progress: { xp: -2 } }).ok).toBe(false);
  });

  it("keeps the size cap reasonable", () => {
    expect(MAX_HANDOFF_BYTES).toBe(100 * 1024);
  });
});

describe("handoff localStorage parsing", () => {
  it("reads a zustand-persisted progress blob and keeps only schema fields", () => {
    const raw = JSON.stringify({
      state: {
        lessons: { scripts: { ...lesson({ completedAt: "2026-12-01T12:00:00.000Z" }), junk: 1 } },
        bookmarks: ["scripts"],
        xp: 30,
        unknownTop: "drop me",
      },
      version: 0,
    });
    const parsed = parseProgressStorage(raw);
    expect(parsed?.xp).toBe(30);
    expect(parsed?.bookmarks).toEqual(["scripts"]);
    expect(parsed && "unknownTop" in parsed).toBe(false);
    expect(parsed?.lessons?.scripts && "junk" in parsed.lessons.scripts).toBe(false);
    expect(parseProgressStorage("not json")).toBeNull();
  });

  it("reads a persisted guest identity", () => {
    const raw = JSON.stringify({
      state: { guestId: "guest-12345678", token: "tok", name: "Sam" },
      version: 0,
    });
    expect(parseGuestStorage(raw)).toEqual({
      guestId: "guest-12345678",
      token: "tok",
      name: "Sam",
    });
    expect(parseGuestStorage(JSON.stringify({ state: { guestId: "bad" } }))).toBeNull();
  });

  it("builds a payload from old-origin storage and returns null when nothing is stored", () => {
    const items = new Map<string, string>([
      [
        PROGRESS_STORAGE_KEY,
        JSON.stringify({
          state: {
            lessons: {
              scripts: lesson({ completedAt: "2026-12-01T12:00:00.000Z" }),
            },
            xp: 30,
            lastUpdated: "2026-12-01T12:00:00.000Z",
          },
          version: 0,
        }),
      ],
      [
        GUEST_STORAGE_KEY,
        JSON.stringify({
          state: { guestId: "guest-12345678", token: "tok", name: "Sam" },
          version: 0,
        }),
      ],
    ]);
    const payload = buildHandoffPayloadFromStorage((key) => items.get(key) ?? null);
    expect(payload?.progress?.lessons.scripts.completedAt).toBe(
      "2026-12-01T12:00:00.000Z"
    );
    expect(payload?.guest?.guestId).toBe("guest-12345678");
    expect(validateHandoffPayload(payload).ok).toBe(true);

    expect(buildHandoffPayloadFromStorage(() => null)).toBeNull();
    expect(
      buildHandoffPayloadFromStorage(() =>
        JSON.stringify({ state: { lessons: {}, bookmarks: [] }, version: 0 })
      )
    ).toBeNull();
  });
});

describe("handoff merge rules", () => {
  it("keeps a newer existing snapshot when the incoming copy is older and thinner", () => {
    const existing = snapshot({
      lessons: {
        scripts: lesson({
          completedAt: "2026-12-10T12:00:00.000Z",
          lastVisitedAt: "2026-12-10T12:00:00.000Z",
          quizAttempted: 4,
          quizCorrect: 4,
        }),
        loops: lesson({ completedAt: "2026-12-11T12:00:00.000Z" }),
      },
      bookmarks: ["scripts", "loops"],
      xp: 300,
      streak: 5,
      longestStreak: 9,
      activityDays: { "2026-12-10": 3 },
      weeklyXp: { "2026-12-07": 120 },
      lastUpdated: "2026-12-11T12:00:00.000Z",
    });
    const incoming = snapshot({
      lessons: {
        scripts: lesson({
          completedAt: null,
          lastVisitedAt: "2026-11-01T12:00:00.000Z",
          quizAttempted: 1,
          quizCorrect: 1,
        }),
      },
      bookmarks: ["variables"],
      xp: 40,
      streak: 1,
      activityDays: { "2026-11-01": 1 },
      weeklyXp: { "2026-12-07": 10 },
      lastUpdated: "2026-11-01T12:00:00.000Z",
    });

    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(merged.lessons.scripts.completedAt).toBe("2026-12-10T12:00:00.000Z");
    expect(merged.lessons.scripts.quizCorrect).toBe(4);
    expect(merged.lessons.loops.completedAt).toBe("2026-12-11T12:00:00.000Z");
    expect(merged.xp).toBe(300);
    expect(merged.streak).toBe(5);
    expect(merged.longestStreak).toBe(9);
    expect(merged.bookmarks).toEqual(["scripts", "loops", "variables"]);
    expect(merged.activityDays).toEqual({ "2026-12-10": 3, "2026-11-01": 1 });
    expect(merged.weeklyXp).toEqual({ "2026-12-07": 120 });
    expect(merged.lastUpdated).toBe("2026-12-11T12:00:00.000Z");
  });

  it("keeps existing progress when the incoming snapshot is empty", () => {
    const existing = snapshot({
      lessons: { scripts: lesson({ completedAt: "2026-12-01T12:00:00.000Z" }) },
      bookmarks: ["scripts"],
      xp: 30,
      lastUpdated: "2026-12-01T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(existing, emptySnapshot());
    expect(merged).toEqual(existing);
  });

  it("adopts the incoming snapshot when the new site has no progress yet", () => {
    const incoming = snapshot({
      lessons: { scripts: lesson({ completedAt: "2026-12-01T12:00:00.000Z" }) },
      bookmarks: ["scripts"],
      xp: 30,
      streak: 2,
      lastUpdated: "2026-12-01T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(emptySnapshot(), incoming);
    expect(merged).toEqual(incoming);
  });

  it("merges a newer incoming snapshot without deleting existing-only progress", () => {
    const existing = snapshot({
      lessons: { scripts: lesson({ completedAt: "2026-12-01T12:00:00.000Z" }) },
      bookmarks: ["scripts"],
      missedSteps: { scripts: [1, 2] },
      activityDays: { "2026-12-01": 1 },
      weeklyXp: { "2026-11-30": 30 },
      lastLesson: "scripts",
      lastUpdated: "2026-12-01T12:00:00.000Z",
    });
    const incoming = snapshot({
      lessons: {
        scripts: lesson({ completedAt: "2026-12-01T12:00:00.000Z", reviewStage: 0 }),
        loops: lesson({ completedAt: "2026-12-05T12:00:00.000Z" }),
      },
      bookmarks: ["loops"],
      xp: 90,
      streak: 3,
      longestStreak: 3,
      activityDays: { "2026-12-05": 2 },
      weeklyXp: { "2026-11-30": 40, "2026-12-07": 30 },
      missedSteps: { loops: [0] },
      lastLesson: "loops",
      lastUpdated: "2026-12-05T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(Object.keys(merged.lessons).sort()).toEqual(["loops", "scripts"]);
    expect(merged.lessons.scripts.completedAt).toBe("2026-12-01T12:00:00.000Z");
    expect(merged.bookmarks).toEqual(["scripts", "loops"]);
    expect(merged.missedSteps).toEqual({ scripts: [1, 2], loops: [0] });
    expect(merged.activityDays).toEqual({ "2026-12-01": 1, "2026-12-05": 2 });
    expect(merged.weeklyXp).toEqual({ "2026-11-30": 40, "2026-12-07": 30 });
    expect(merged.xp).toBe(90);
    expect(merged.streak).toBe(3);
    expect(merged.lastLesson).toBe("scripts");
    expect(merged.lastUpdated).toBe("2026-12-05T12:00:00.000Z");
  });

  it("keeps the lesson record with more done on the same slug, even if older", () => {
    const existing = snapshot({
      lessons: {
        scripts: lesson({
          completedAt: "2026-12-05T12:00:00.000Z",
          lastVisitedAt: "2026-12-05T12:00:00.000Z",
        }),
      },
      lastUpdated: "2026-12-05T12:00:00.000Z",
    });
    const incoming = snapshot({
      lessons: {
        scripts: lesson({
          lastVisitedAt: "2026-12-20T12:00:00.000Z",
          quizAttempted: 3,
          quizCorrect: 3,
        }),
      },
      xp: 15,
      lastUpdated: "2026-12-20T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(merged.lessons.scripts.completedAt).toBe("2026-12-05T12:00:00.000Z");
  });

  it("picks the newer lesson record when both have the same amount done", () => {
    const existing = snapshot({
      lessons: {
        scripts: lesson({
          lastVisitedAt: "2026-12-01T12:00:00.000Z",
          quizAttempted: 1,
          quizCorrect: 1,
        }),
      },
      lastUpdated: "2026-12-01T12:00:00.000Z",
    });
    const incoming = snapshot({
      lessons: {
        scripts: lesson({
          lastVisitedAt: "2026-12-10T12:00:00.000Z",
          quizAttempted: 1,
          quizCorrect: 1,
        }),
      },
      lastUpdated: "2026-12-10T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(merged.lessons.scripts.lastVisitedAt).toBe("2026-12-10T12:00:00.000Z");
  });

  it("keeps existing on a complete tie", () => {
    const existing = snapshot({
      lessons: {
        scripts: lesson({
          lastVisitedAt: "2026-12-01T12:00:00.000Z",
          quizAttempted: 1,
          quizCorrect: 1,
        }),
      },
    });
    const incoming = snapshot({
      lessons: {
        scripts: lesson({
          lastVisitedAt: "2026-12-01T12:00:00.000Z",
          quizAttempted: 1,
          quizCorrect: 1,
          reviewDueAt: null,
        }),
      },
    });
    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(merged.lessons.scripts).toEqual(existing.lessons.scripts);
  });

  it("does not lower counters, drill high score, weekly XP, or activity days", () => {
    const existing = snapshot({
      quickQuizzesCompleted: 5,
      dailyChallengesCompleted: 3,
      drillsPlayed: 4,
      drillHighScore: 9,
      xp: 500,
      longestStreak: 8,
      activityDays: { "2026-12-01": 4 },
      weeklyXp: { "2026-11-30": 200 },
      lastUpdated: "2026-12-01T12:00:00.000Z",
    });
    const incoming = snapshot({
      quickQuizzesCompleted: 2,
      dailyChallengesCompleted: 9,
      drillsPlayed: 1,
      drillHighScore: 12,
      xp: 100,
      longestStreak: 3,
      activityDays: { "2026-12-01": 2, "2026-12-02": 1 },
      weeklyXp: { "2026-11-30": 50, "2026-12-07": 75 },
      lastUpdated: "2026-12-02T12:00:00.000Z",
    });
    const merged = mergeHandoffSnapshots(existing, incoming);
    expect(merged.quickQuizzesCompleted).toBe(5);
    expect(merged.dailyChallengesCompleted).toBe(9);
    expect(merged.drillsPlayed).toBe(4);
    expect(merged.drillHighScore).toBe(12);
    expect(merged.xp).toBe(500);
    expect(merged.longestStreak).toBe(8);
    expect(merged.activityDays).toEqual({ "2026-12-01": 4, "2026-12-02": 1 });
    expect(merged.weeklyXp).toEqual({ "2026-11-30": 200, "2026-12-07": 75 });
  });
});

describe("signed-in account merge (cloud stays the source of truth)", () => {
  const cloud = snapshot({
    lessons: {
      scripts: lesson({
        completedAt: "2026-12-02T12:00:00.000Z",
        lastVisitedAt: "2026-12-02T12:00:00.000Z",
        quizAttempted: 2,
        quizCorrect: 2,
      }),
    },
    bookmarks: ["scripts"],
    lastLesson: "scripts",
    streak: 6,
    lastStreakDate: "2026-12-02",
    lastDailyChallengeDate: "2026-12-02",
    xp: 150,
    activityDays: { "2026-12-02": 2 },
    weeklyXp: { "2026-11-30": 80 },
    lastUpdated: "2026-12-02T12:00:00.000Z",
  });

  it("keeps cloud streak, last-lesson pointer and lesson ties", () => {
    const local = snapshot({
      lessons: {
        scripts: lesson({
          completedAt: "2026-12-02T12:00:00.000Z",
          lastVisitedAt: "2026-12-02T12:00:00.000Z",
          quizAttempted: 2,
          quizCorrect: 1,
        }),
      },
      lastLesson: "loops",
      streak: 20,
      lastStreakDate: "2026-12-10",
      lastDailyChallengeDate: "2026-12-10",
      xp: 50,
      lastUpdated: "2026-12-10T12:00:00.000Z",
    });
    const merged = mergeAccountWithHandoff(cloud, local);
    expect(merged.streak).toBe(6);
    expect(merged.lastStreakDate).toBe("2026-12-02");
    expect(merged.lastDailyChallengeDate).toBe("2026-12-02");
    expect(merged.lastLesson).toBe("scripts");
    expect(merged.lessons.scripts).toEqual(cloud.lessons.scripts);
    expect(merged.xp).toBe(150);
  });

  it("merges local-only lessons, bookmarks, activity and XP peaks without losing anything", () => {
    const local = snapshot({
      lessons: {
        scripts: lesson({
          completedAt: "2026-12-02T12:00:00.000Z",
          lastVisitedAt: "2026-12-02T12:00:00.000Z",
          quizAttempted: 2,
          quizCorrect: 2,
        }),
        loops: lesson({ completedAt: "2026-12-08T12:00:00.000Z" }),
      },
      bookmarks: ["loops"],
      finishedPath: "collector",
      streak: 1,
      longestStreak: 12,
      xp: 400,
      activityDays: { "2026-12-02": 1, "2026-12-08": 3 },
      weeklyXp: { "2026-11-30": 20, "2026-12-07": 90 },
      missedSteps: { loops: [1] },
      lastUpdated: "2026-12-08T12:00:00.000Z",
    });
    const merged = mergeAccountWithHandoff(cloud, local);
    expect(Object.keys(merged.lessons).sort()).toEqual(["loops", "scripts"]);
    expect(merged.lessons.loops.completedAt).toBe("2026-12-08T12:00:00.000Z");
    expect(merged.bookmarks).toEqual(["scripts", "loops"]);
    expect(merged.finishedPath).toBe("collector");
    expect(merged.longestStreak).toBe(12);
    expect(merged.xp).toBe(400);
    expect(merged.activityDays).toEqual({ "2026-12-02": 2, "2026-12-08": 3 });
    expect(merged.weeklyXp).toEqual({ "2026-11-30": 80, "2026-12-07": 90 });
    expect(merged.missedSteps).toEqual({ loops: [1] });
    expect(merged.lastUpdated).toBe("2026-12-08T12:00:00.000Z");
  });

  it("keeps a local-only lesson when the cloud has progress but not that lesson", () => {
    const local = snapshot({
      lessons: { variables: lesson({ completedAt: "2026-12-09T12:00:00.000Z" }) },
      lastUpdated: "2026-12-09T12:00:00.000Z",
    });
    const merged = mergeAccountWithHandoff(cloud, local);
    expect(merged.lessons.variables.completedAt).toBe("2026-12-09T12:00:00.000Z");
    expect(merged.lessons.scripts.completedAt).toBe("2026-12-02T12:00:00.000Z");
  });
});

describe("handoff URL and origin helpers", () => {
  it("creates random 64-hex single-use tokens", () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const token = createHandoffToken();
      expect(token).toMatch(HANDOFF_TOKEN_RE);
      tokens.add(token);
    }
    expect(tokens.size).toBe(50);
  });

  it("only allows relative same-site destinations", () => {
    expect(safeHandoffDestination("/lessons/loops?step=2")).toBe("/lessons/loops?step=2");
    expect(safeHandoffDestination("/")).toBe("/");
    for (const bad of [
      undefined,
      null,
      "",
      "https://evil.example/x",
      "//evil.example/x",
      "/\\evil.example",
      "/handoff?token=abc",
      "/es/handoff",
      "/es/handoff?token=abc",
      "/en/handoff",
      "/es/handoff/",
      "/en/handoff/",
      "/api/sync",
      "javascript:alert(1)",
      "/lessons\nx",
    ]) {
      expect(safeHandoffDestination(bad)).toBe("/lessons");
    }
    expect(safeHandoffDestination("/es/lessons")).toBe("/es/lessons");
    expect(safeHandoffDestination("/en/lessons")).toBe("/en/lessons");
  });

  it("recognizes the handoff route with or without an /en or /es prefix", () => {
    for (const path of [
      "/handoff",
      "/handoff/",
      "/es/handoff",
      "/es/handoff/",
      "/en/handoff",
      "/en/handoff/",
    ]) {
      expect(isHandoffPath(path)).toBe(true);
    }
    for (const path of ["/es/lessons", "/en/lessons", "/handoffs", "/es/handoffs", "/handoff/x"]) {
      expect(isHandoffPath(path)).toBe(false);
    }
  });

  it("builds the new-site handoff URL with encoded token and destination", () => {
    const url = buildHandoffUrl(
      "https://rocourse.dev/",
      "a".repeat(64),
      "/lessons/loops?step=2"
    );
    expect(url).toBe(
      `https://rocourse.dev/handoff?token=${"a".repeat(64)}&to=%2Flessons%2Floops%3Fstep%3D2`
    );
  });

  it("allows legacy, canonical and same-host origins but rejects unrelated sites", () => {
    expect(
      isAllowedHandoffOrigin("https://ro-course.vercel.app", "https://rocourse.dev/api/handoff")
    ).toBe(true);
    expect(
      isAllowedHandoffOrigin("https://rocourse.dev", "https://rocourse.dev/api/handoff")
    ).toBe(true);
    expect(
      isAllowedHandoffOrigin("http://localhost:3111", "http://localhost:3111/api/handoff")
    ).toBe(true);
    expect(
      isAllowedHandoffOrigin("https://evil.example", "https://rocourse.dev/api/handoff")
    ).toBe(false);
    expect(isAllowedHandoffOrigin(null, "https://rocourse.dev/api/handoff")).toBe(true);
  });
});
