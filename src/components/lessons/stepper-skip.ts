/**
 * Whether the Skip step button shows for the visible step.
 *
 * Only an unanswered activity can be passed over, so the button needs an
 * activity step that is not solved yet. It is hidden on the last step: there
 * `skip` would record the step and go nowhere, and the lesson can only finish
 * from Continue.
 */
export function showSkipStep(
  hasActivity: boolean,
  solved: boolean,
  isLast: boolean
): boolean {
  return hasActivity && !solved && !isLast;
}
