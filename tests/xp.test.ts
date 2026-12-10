import { describe, expect, it } from "vitest";
import {
  levelFromXp,
  levelProgress,
  MAX_WEEKLY_XP,
  MAX_WEEKLY_XP_ENTRIES,
  sanitizeWeeklyXp,
  xpForLevel,
} from "@/lib/xp";

/** Monday keys in order, starting at 2026-01-05. */
function mondayKeys(count: number): string[] {
  const keys: string[] = [];
  const monday = new Date(Date.UTC(2026, 0, 5));
  for (let i = 0; i < count; i++) {
    const date = new Date(monday);
    date.setUTCDate(date.getUTCDate() + i * 7);
    keys.push(date.toISOString().slice(0, 10));
  }
  return keys;
}

describe("xpForLevel", () => {
  it("starts at zero and grows linearly", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(xpForLevel(4)).toBe(600);
  });

  it("clamps levels below one", () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(-3)).toBe(0);
  });
});

describe("levelFromXp", () => {
  it("stays on level 1 until the first threshold", () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(99)).toBe(1);
  });

  it("moves to the next level exactly at its threshold", () => {
    expect(levelFromXp(100)).toBe(2);
    expect(levelFromXp(299)).toBe(2);
    expect(levelFromXp(300)).toBe(3);
  });

  it("treats negative XP as level 1", () => {
    expect(levelFromXp(-10)).toBe(1);
  });
});

describe("levelProgress", () => {
  it("reports the fraction of the current level", () => {
    expect(levelProgress(150)).toEqual({
      level: 2,
      xpIntoLevel: 50,
      xpForNextLevel: 200,
      progress: 0.25,
    });
  });

  it("is empty at the start of a level", () => {
    expect(levelProgress(0)).toEqual({
      level: 1,
      xpIntoLevel: 0,
      xpForNextLevel: 100,
      progress: 0,
    });
  });
});

describe("sanitizeWeeklyXp", () => {
  it("drops invalid keys and non-positive counts", () => {
    const clean = sanitizeWeeklyXp({
      "2026-08-10": 50,
      "2026-08-11": 50, // Tuesday
      "2026-08-17": -5,
      bad: 10,
    });
    expect(clean).toEqual({ "2026-08-10": 50 });
  });

  it("caps one week at MAX_WEEKLY_XP", () => {
    const clean = sanitizeWeeklyXp({ "2026-08-10": MAX_WEEKLY_XP + 1000 });
    expect(clean["2026-08-10"]).toBe(MAX_WEEKLY_XP);
  });

  it("keeps only the newest weeks", () => {
    const keys = mondayKeys(MAX_WEEKLY_XP_ENTRIES + 4);
    const value = Object.fromEntries(keys.map((key, index) => [key, index + 1]));
    const clean = sanitizeWeeklyXp(value);
    const kept = Object.keys(clean);

    expect(kept).toHaveLength(MAX_WEEKLY_XP_ENTRIES);
    expect(clean[keys[0]]).toBeUndefined();
    expect(clean[keys[keys.length - 1]]).toBe(keys.length);
  });
});
