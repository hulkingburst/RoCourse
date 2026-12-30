/**
 * Plain-English help for the Luau runtime errors the lesson runners and the
 * playground show. The table is deliberately small and exact: a wrong hint is
 * worse than none, so a message that does not clearly match one of these six
 * shapes returns null and shows nothing extra. Copy for each case lives in the
 * i18n messages under `errorHelp`, in both locales.
 */

export type LuauErrorId =
  | "indexNil"
  | "callNil"
  | "unknownGlobal"
  | "stringArithmetic"
  | "compareTypes"
  | "argumentCount";

export interface LuauErrorRule {
  id: LuauErrorId;
  pattern: RegExp;
  /** Existing lesson slug that teaches the fix. */
  lessonSlug: string;
}

/**
 * Message shapes the sandbox (Luau compiled to WASM, chunk name `@lesson`)
 * produces today. The chunk name becomes a `lesson:<line>:` prefix, so patterns
 * match the message text only and never depend on line numbers.
 * - `lesson:2: attempt to index nil with 'Health'`
 * - `lesson:2: attempt to call a nil value`
 * - `lesson:1: attempt to perform arithmetic (add) on string and number`
 * - `lesson:1: attempt to compare string < number`
 * - `lesson:1: missing argument #1 to 'abs' (number expected)`
 * The sandbox reads an undefined global as nil (so it surfaces as one of the
 * index/call shapes above); the `Unknown global` row covers the Roblox message.
 */
export const LUAU_ERROR_RULES: readonly LuauErrorRule[] = [
  {
    id: "unknownGlobal",
    pattern: /\bunknown global\b/i,
    lessonSlug: "variables",
  },
  {
    id: "indexNil",
    pattern: /\battempt to index (?:a )?nil\b/i,
    lessonSlug: "common-errors",
  },
  {
    id: "callNil",
    pattern: /\battempt to call (?:a )?nil\b/i,
    lessonSlug: "functions",
  },
  {
    id: "stringArithmetic",
    pattern: /\battempt to perform arithmetic\b[^\n]*\bstring\b/i,
    lessonSlug: "common-errors",
  },
  {
    id: "compareTypes",
    pattern: /\battempt to compare\b/i,
    lessonSlug: "types",
  },
  {
    id: "argumentCount",
    pattern: /\bmissing argument #\d+\b/i,
    lessonSlug: "functions",
  },
];

export interface LuauErrorMatch {
  id: LuauErrorId;
  lessonSlug: string;
}

/** Returns the matching case for a raw error message, or null for no match. */
export function matchLuauError(
  message: string | null | undefined
): LuauErrorMatch | null {
  if (typeof message !== "string" || message.length === 0) return null;
  for (const rule of LUAU_ERROR_RULES) {
    if (rule.pattern.test(message)) {
      return { id: rule.id, lessonSlug: rule.lessonSlug };
    }
  }
  return null;
}
