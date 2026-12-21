/**
 * Per-lesson narration memory (client-only).
 *
 * The player stores the step and playback time where the learner left off, plus
 * the chosen speed, under a localStorage key per lesson. Position is kept out
 * of the synced progress snapshot on purpose: it is device-local UI state, not
 * learning progress, so progress export/import and cloud sync are untouched.
 */

export const NARRATION_SPEEDS = [1, 1.25, 1.5] as const;
export type NarrationSpeed = (typeof NARRATION_SPEEDS)[number];
export const DEFAULT_NARRATION_SPEED: NarrationSpeed = 1;

export interface NarrationPosition {
  /** Zero-based lesson step the position belongs to. */
  step: number;
  /** Seconds into that step's audio. */
  time: number;
  speed: NarrationSpeed;
}

export const NARRATION_POSITION_KEY_PREFIX = "rocourse:narration:v1:";

export function isNarrationSpeed(value: unknown): value is NarrationSpeed {
  return (
    typeof value === "number" && (NARRATION_SPEEDS as readonly number[]).includes(value)
  );
}

export function narrationPositionKey(slug: string): string {
  return `${NARRATION_POSITION_KEY_PREFIX}${slug}`;
}

/** Parses a stored JSON record; anything malformed is ignored (null). */
export function parseNarrationPosition(raw: string | null | undefined): NarrationPosition | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const { step, time, speed } = record;
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0) return null;
    if (typeof time !== "number" || !Number.isFinite(time) || time < 0) return null;
    if (!isNarrationSpeed(speed)) return null;
    return { step, time, speed };
  } catch {
    return null;
  }
}

export function readNarrationPosition(slug: string): NarrationPosition | null {
  if (typeof window === "undefined") return null;
  try {
    return parseNarrationPosition(window.localStorage.getItem(narrationPositionKey(slug)));
  } catch {
    return null;
  }
}

export function writeNarrationPosition(slug: string, position: NarrationPosition): void {
  if (typeof window === "undefined") return;
  try {
    const clean: NarrationPosition = {
      step: Math.max(0, Math.trunc(position.step)),
      time: Math.max(0, Number.isFinite(position.time) ? position.time : 0),
      speed: isNarrationSpeed(position.speed) ? position.speed : DEFAULT_NARRATION_SPEED,
    };
    window.localStorage.setItem(narrationPositionKey(slug), JSON.stringify(clean));
  } catch {
    // Storage unavailable (private mode, quota): narration still plays.
  }
}
