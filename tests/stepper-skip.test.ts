import { describe, expect, it } from "vitest";
import { showSkipStep } from "@/components/lessons/stepper-skip";

describe("showSkipStep", () => {
  it("shows on an unsolved activity step", () => {
    expect(showSkipStep(true, false, false)).toBe(true);
  });

  it("hides on the last step, where it would do nothing", () => {
    expect(showSkipStep(true, false, true)).toBe(false);
  });

  it("hides once the step is solved or has no activity", () => {
    expect(showSkipStep(true, true, false)).toBe(false);
    expect(showSkipStep(false, false, false)).toBe(false);
  });
});
