/**
 * Reading comfort controls (text size and column width) for lessons.
 *
 * A device-level preference stored in localStorage so it works for guests and
 * signed-in learners alike and never touches progress, account rows, the
 * leaderboard or certificates. With no saved value the defaults match today's
 * lesson look exactly.
 */

export const READING_COMFORT_STORAGE_KEY = "rocourse:reading-comfort:v1";
export const READING_TEXT_SIZE_ATTR = "data-reading-text-size";
export const READING_COLUMN_WIDTH_ATTR = "data-reading-column-width";

export const READING_TEXT_SIZES = ["small", "default", "large"] as const;
export type ReadingTextSize = (typeof READING_TEXT_SIZES)[number];

export const READING_COLUMN_WIDTHS = ["wide", "narrow"] as const;
export type ReadingColumnWidth = (typeof READING_COLUMN_WIDTHS)[number];

export interface ReadingComfortState {
  textSize: ReadingTextSize;
  columnWidth: ReadingColumnWidth;
}

export const DEFAULT_READING_COMFORT: ReadingComfortState = {
  textSize: "default",
  columnWidth: "wide",
};

export function isReadingTextSize(value: unknown): value is ReadingTextSize {
  return (
    typeof value === "string" &&
    (READING_TEXT_SIZES as readonly string[]).includes(value)
  );
}

export function isReadingColumnWidth(value: unknown): value is ReadingColumnWidth {
  return (
    typeof value === "string" &&
    (READING_COLUMN_WIDTHS as readonly string[]).includes(value)
  );
}

/**
 * Reads a stored value defensively. A missing, corrupt or unexpected value
 * falls back to the default for that field (today's look), so an old or
 * partially written payload can never break a lesson.
 */
export function parseReadingComfort(raw: string | null): ReadingComfortState {
  const fallback = { ...DEFAULT_READING_COMFORT };
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return fallback;
    }
    const record = parsed as Record<string, unknown>;
    return {
      textSize: isReadingTextSize(record.textSize)
        ? record.textSize
        : fallback.textSize,
      columnWidth: isReadingColumnWidth(record.columnWidth)
        ? record.columnWidth
        : fallback.columnWidth,
    };
  } catch {
    return fallback;
  }
}

/**
 * Runs in the root layout's <head> before first paint. It mirrors the stored
 * choice onto <html> immediately so a lesson never flashes in the wrong size
 * or width on reload. The CSS variables stay at their defaults for anyone who
 * has not chosen.
 */
export const READING_COMFORT_BOOT_SCRIPT = `(function(){try{var root=document.documentElement;var state={textSize:"default",columnWidth:"wide"};var raw=localStorage.getItem(${JSON.stringify(
  READING_COMFORT_STORAGE_KEY
)});if(raw){var value=JSON.parse(raw);if(value&&typeof value==="object"&&!Array.isArray(value)){if(${JSON.stringify(
  READING_TEXT_SIZES
)}.indexOf(value.textSize)!==-1)state.textSize=value.textSize;if(${JSON.stringify(
  READING_COLUMN_WIDTHS
)}.indexOf(value.columnWidth)!==-1)state.columnWidth=value.columnWidth;}}root.setAttribute(${JSON.stringify(
  READING_TEXT_SIZE_ATTR
)},state.textSize);root.setAttribute(${JSON.stringify(
  READING_COLUMN_WIDTH_ATTR
)},state.columnWidth);}catch(error){}})();`;
