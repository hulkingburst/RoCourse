"use client";

import * as React from "react";

/**
 * Stepper activity bridge.
 *
 * Every activity component calls `onResult(correct)` when the learner submits
 * a graded attempt. The stepper records the attempt in the progress store and
 * unlocks "Continue" once the current step's activities are all solved.
 */
export interface StepperContextValue {
  /** Index of the step this provider belongs to. */
  activeIndex: number;
  /** True when the step this provider belongs to has been solved. */
  solved: boolean;
  /** Report a graded attempt from the step this provider belongs to. */
  onResult: (correct: boolean, firstTry?: boolean) => void;
  /**
   * Move focus to the step's Continue/Finish button after a correct answer.
   * Absent where there is no Continue button, such as the review lesson.
   */
  focusContinue?: () => void;
}

export const StepperContext = React.createContext<StepperContextValue>({
  activeIndex: 0,
  solved: false,
  onResult: () => {},
});

export function useStepper(): StepperContextValue {
  return React.useContext(StepperContext);
}

/**
 * Reports a graded result and, on a correct answer, asks the stepper to move
 * focus to its Continue/Finish button. Every graded activity uses this so a
 * keyboard user lands on the next action; a wrong answer moves no focus and
 * leaves the learner in the field or editor.
 */
export function useActivityResult(): (correct: boolean, firstTry?: boolean) => void {
  const { onResult, focusContinue } = useStepper();
  return React.useCallback(
    (correct: boolean, firstTry?: boolean) => {
      onResult(correct, firstTry);
      if (correct) focusContinue?.();
    },
    [onResult, focusContinue]
  );
}

/**
 * Marks a component as an interactive activity so the step splitter can flag
 * steps that must be solved before the learner may continue.
 */
export const ACTIVITY_MARKER = Symbol.for("luau-learn.activity");

export function markActivity<T>(component: T): T {
  (component as unknown as Record<PropertyKey, unknown>)[ACTIVITY_MARKER] = true;
  return component;
}

