import { describe, expect, it } from "vitest";
import {
  buildHandoffPayloadFromStorage,
  mergeAccountWithHandoff,
  mergeHandoffSnapshots,
  PROGRESS_STORAGE_KEY,
  snapshotHasProgress,
} from "@/lib/handoff";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import type { ProgressSnapshot } from "@/lib/sync-types";

const oldHostProgress = sanitizeSnapshot({
  lessons: {
    welcome: {
      completedAt: "2026-12-01T10:00:00.000Z",
      lastVisitedAt: "2026-12-01T10:00:00.000Z",
    },
  },
  bookmarks: ["welcome"],
  lastLesson: "welcome",
  xp: 30,
  lastUpdated: "2026-12-01T10:00:00.000Z",
} as unknown as Partial<ProgressSnapshot>);

const newSiteProgress = sanitizeSnapshot({
  lessons: {
    scripts: {
      completedAt: "2026-12-10T10:00:00.000Z",
      lastVisitedAt: "2026-12-10T10:00:00.000Z",
    },
  },
  bookmarks: ["scripts"],
  lastLesson: "scripts",
  xp: 60,
  lastUpdated: "2026-12-10T10:00:00.000Z",
} as unknown as Partial<ProgressSnapshot>);

describe("guest handoff merge never leaves less than the old host", () => {
  it("keeps every old-host field when the new site is empty", () => {
    const merged = mergeHandoffSnapshots(sanitizeSnapshot({}), oldHostProgress);
    expect(merged).toEqual(oldHostProgress);
    expect(snapshotHasProgress(merged)).toBe(true);
  });

  it("handles an empty object (not just a sanitized snapshot) on the new side", () => {
    const merged = mergeHandoffSnapshots({}, oldHostProgress);
    expect(merged).toEqual(oldHostProgress);
  });

  it("keeps every new-site field when the old host is empty", () => {
    const merged = mergeHandoffSnapshots(newSiteProgress, sanitizeSnapshot({}));
    expect(merged).toEqual(newSiteProgress);
  });

  it("keeps both sides when both have progress", () => {
    const merged = mergeHandoffSnapshots(newSiteProgress, oldHostProgress);
    expect(Object.keys(merged.lessons).sort()).toEqual(["scripts", "welcome"]);
    expect(merged.bookmarks).toEqual(["scripts", "welcome"]);
    expect(merged.xp).toBe(60);
    expect(snapshotHasProgress(merged)).toBe(true);
  });

  it("never lowers counters or drops lessons when the old side is thinner", () => {
    const merged = mergeHandoffSnapshots(newSiteProgress, {
      xp: 10,
      streak: 1,
      lessons: {
        scripts: {
          completedAt: "2026-12-01T00:00:00.000Z",
          lastVisitedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    } as unknown as Partial<ProgressSnapshot>);
    expect(merged.xp).toBe(60);
    expect(merged.streak).toBeGreaterThanOrEqual(0);
    expect(merged.lessons.scripts.completedAt).toBe(
      newSiteProgress.lessons.scripts?.completedAt
    );
  });

  it("signed-in merge keeps cloud progress and also keeps old local-only progress", () => {
    const cloud = sanitizeSnapshot({
      ...oldHostProgress,
      lessons: {
        ...oldHostProgress.lessons,
        cloudLesson: {
          completedAt: "2026-12-15T10:00:00.000Z",
          lastVisitedAt: "2026-12-15T10:00:00.000Z",
        },
      },
      xp: 100,
    } as unknown as Partial<ProgressSnapshot>);
    const merged = mergeAccountWithHandoff(cloud, newSiteProgress);
    expect(Object.keys(merged.lessons).sort()).toEqual([
      "cloudLesson",
      "scripts",
      "welcome",
    ]);
    expect(merged.xp).toBe(100);
  });
});

describe("buildHandoffPayloadFromStorage", () => {
  it("returns null when storage has no progress or guest identity", () => {
    expect(buildHandoffPayloadFromStorage(() => null)).toBeNull();
    const empty = JSON.stringify({ state: sanitizeSnapshot({}), version: 1 });
    expect(
      buildHandoffPayloadFromStorage((key) =>
        key === PROGRESS_STORAGE_KEY ? empty : null
      )
    ).toBeNull();
  });

  it("keeps old progress from a zustand-persisted blob", () => {
    const raw = JSON.stringify({ state: oldHostProgress, version: 1 });
    const payload = buildHandoffPayloadFromStorage((key) =>
      key === PROGRESS_STORAGE_KEY ? raw : null
    );
    expect(payload?.progress).toEqual(oldHostProgress);
  });
});
