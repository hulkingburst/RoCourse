/**
 * Whether the visible step counts as solved for the activity bridge.
 *
 * A stored lesson completion counts only when the learner is not replaying it.
 * During a replay the completion from the first run must be ignored, or every
 * activity mounts disabled and the replay cannot be answered.
 */
export function isStepSolved(
  complete: boolean,
  replaying: boolean,
  solvedSteps: Record<number, boolean>,
  active: number
): boolean {
  return (!replaying && complete) || Boolean(solvedSteps[active]);
}
