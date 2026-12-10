import { describe, expect, it } from "vitest";
import { lessonMedal } from "@/lib/medal";

describe("lessonMedal", () => {
  it("gives gold when every activity was solved first try", () => {
    expect(lessonMedal(["0", "2", "3"], [0, 2, 3])).toEqual({
      medal: "gold",
      correct: 3,
      total: 3,
    });
  });

  it("gives silver at 60 percent of the activities", () => {
    expect(lessonMedal(["0", "2"], [0, 2, 3]).medal).toBe("silver");
    expect(lessonMedal(["0", "1", "2"], [0, 1, 2, 3, 4]).medal).toBe("silver");
  });

  it("gives bronze for any first try below the silver line", () => {
    expect(lessonMedal(["2"], [0, 2, 3])).toEqual({
      medal: "bronze",
      correct: 1,
      total: 3,
    });
  });

  it("ignores first-try indices with no matching activity", () => {
    expect(lessonMedal(["1", "4", "5"], [0, 2, 3])).toEqual({
      medal: null,
      correct: 0,
      total: 3,
    });
  });

  it("counts only the indices that still name an activity", () => {
    expect(lessonMedal(["0", "5"], [0, 2, 3])).toEqual({
      medal: "bronze",
      correct: 1,
      total: 3,
    });
  });

  it("ignores values that are not whole numbers", () => {
    expect(lessonMedal(["abc", "1.5"], [0, 1, 2]).medal).toBeNull();
  });

  it("has no medal when the lesson has no graded activities", () => {
    expect(lessonMedal(["0"], [])).toEqual({
      medal: null,
      correct: 0,
      total: 0,
    });
  });
});
