import { describe, expect, it } from "vitest";
import { isStepSolved } from "@/components/lessons/stepper-solved";

describe("isStepSolved", () => {
  it("counts a finished lesson as solved when it is not replaying", () => {
    expect(isStepSolved(true, false, {}, 0)).toBe(true);
  });

  it("ignores the finished lesson while replaying", () => {
    expect(isStepSolved(true, true, {}, 0)).toBe(false);
  });

  it("still counts a step solved in the replay itself", () => {
    expect(isStepSolved(true, true, { 0: true }, 0)).toBe(true);
    expect(isStepSolved(true, true, { 1: true }, 0)).toBe(false);
  });
});
