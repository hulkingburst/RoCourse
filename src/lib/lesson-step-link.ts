/**
 * Shared lesson-step links.
 *
 * A lesson URL accepts `?step=N` (1-based, the same number the stepper shows
 * as "Step N of M"). Parsing and gate resolution are pure so the stepper and
 * its tests share one rule set.
 */

export interface StepLinkMeta {
  hasActivity: boolean;
}

/**
 * Turns the `?step=` query value into a 0-based step index, or null when the
 * value is missing, not a whole number, or out of range for the lesson.
 */
export function parseStepParam(
  value: string | null | undefined,
  total: number
): number | null {
  if (typeof value !== "string" || total < 1) return null;
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const stepNumber = Number(trimmed);
  if (!Number.isSafeInteger(stepNumber)) return null;
  if (stepNumber < 1 || stepNumber > total) return null;
  return stepNumber - 1;
}

export interface ResolvedStepLink {
  /** 0-based step index to open. */
  step: number;
  /** True when the gate moved the link to an earlier step. */
  blocked: boolean;
}

/**
 * Applies the lesson gate to a requested step. A completed lesson opens any
 * step. In an unfinished lesson the learner can reach the steps up to and
 * including the first step with an activity; a link to a later step opens that
 * first gated step instead and asks the stepper to show why.
 */
export function resolveStepLink(
  requested: number,
  stepMetas: readonly StepLinkMeta[],
  complete: boolean
): ResolvedStepLink {
  if (complete) return { step: requested, blocked: false };
  const firstGate = stepMetas.findIndex((meta) => meta.hasActivity);
  if (firstGate === -1 || requested <= firstGate) {
    return { step: requested, blocked: false };
  }
  return { step: firstGate, blocked: true };
}
