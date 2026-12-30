/**
 * Private lesson-step notes.
 *
 * A note belongs to one step of one lesson: `notes[slug][step] = text`. Notes
 * ride along with the learner's saved progress (local storage, cloud sync, and
 * the progress export/import file) and are never read by public profiles, the
 * leaderboard, or certificates.
 */

/** Longest note kept, in characters. */
export const MAX_NOTE_LENGTH = 500;
/** Largest raw note accepted by the handoff validator before cleaning. */
export const MAX_NOTE_RAW_LENGTH = 2000;
/** Most lessons that may carry notes in one snapshot. */
export const MAX_NOTE_LESSONS = 300;
/** Most notes one lesson may carry. */
export const MAX_NOTES_PER_LESSON = 50;
/** Notes kept across the whole snapshot (bounds the export and sync size). */
export const MAX_TOTAL_NOTES = 200;
/** Step indices at or above this are not real steps. */
export const MAX_NOTE_STEP = 1000;

/** Lesson slug → step index (as a decimal string) → note text. */
export type StepNoteMap = Record<string, Record<string, string>>;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SAFE_SLUG_RE = /^[a-z0-9-]+$/i;
// Control characters (except newline and tab) plus invisible formatting
// characters that could hide or reorder text.
const INVISIBLE_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/**
 * Cleans one note: normalises line endings, removes control and invisible
 * characters, trims the ends, and bounds the length. Returns "" for anything
 * that is not a non-empty string after cleaning.
 */
export function cleanNoteText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE_RE, "")
    .trim()
    .slice(0, MAX_NOTE_LENGTH)
    .trim();
}

/**
 * Coerces untrusted notes (local storage, cloud data, an import file) into a
 * safe map: valid lesson slugs and step keys only, cleaned text, empty notes
 * dropped, and bounded per lesson and in total. Old snapshots with no notes
 * sanitize to an empty map.
 */
export function sanitizeNotes(value: unknown): StepNoteMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: StepNoteMap = {};
  const slugs = Object.keys(value)
    .filter(
      (slug) =>
        typeof slug === "string" &&
        slug.length > 0 &&
        slug.length <= 200 &&
        SAFE_SLUG_RE.test(slug) &&
        !FORBIDDEN_KEYS.has(slug)
    )
    .sort()
    .slice(0, MAX_NOTE_LESSONS);
  let total = 0;
  for (const slug of slugs) {
    if (total >= MAX_TOTAL_NOTES) break;
    const raw = (value as Record<string, unknown>)[slug];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const steps: Record<string, string> = {};
    let count = 0;
    for (const [step, text] of Object.entries(raw)) {
      if (count >= MAX_NOTES_PER_LESSON || total >= MAX_TOTAL_NOTES) break;
      if (!/^\d+$/.test(step)) continue;
      const index = Number(step);
      if (!Number.isInteger(index) || index < 0 || index >= MAX_NOTE_STEP) {
        continue;
      }
      if (String(index) !== step) continue;
      const clean = cleanNoteText(text);
      if (!clean) continue;
      steps[step] = clean;
      count += 1;
      total += 1;
    }
    if (count > 0) out[slug] = steps;
  }
  return out;
}
