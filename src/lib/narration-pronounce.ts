import type { NarrationLanguage } from "@/lib/narration-audio";

/**
 * Per-language pronunciation overrides for lesson narration.
 *
 * Applied to the narration text after `toNarrationText` and before the audio
 * generator hashes and phonemizes it (and before the browser SpeechSynthesis
 * fallback speaks it). The spoken text is the hash input, so editing an entry
 * changes only the clips that contain the affected term; unchanged text keeps
 * the same file name.
 *
 * Keys are words as they appear in the narration text; values are respellings
 * that the Kokoro voice (espeak-ng phonemizer) reads correctly. Each language
 * has its own table: "Roblox" is "Row-blox" (long o) in English but "Ro-blox"
 * in Spanish, and "Rojo" needs no Spanish entry because Spanish already reads
 * it "ro-ho".
 */

export const NARRATION_PRONUNCIATIONS: Readonly<
  Record<NarrationLanguage, Readonly<Record<string, string>>>
> = {
  en: {
    // Product and tool names.
    Roblox: "Row-blox",
    Robux: "Row-bux",
    Rojo: "Roh-ho",
    Wally: "Wall-ee",
    // Roblox GUI classes. `toNarrationText` turns standalone "ScreenGui" into
    // "Screen Gui", but a dotted name such as `player.PlayerGui` stays whole,
    // so the full identifier is matched too. Plain "Gui" reads "gooey".
    Gui: "gee-you-eye",
    PlayerGui: "Player gee-you-eye",
    ScreenGui: "Screen gee-you-eye",
    StarterGui: "Starter gee-you-eye",
    BillboardGui: "Billboard gee-you-eye",
    SurfaceGui: "Surface gee-you-eye",
    // DataStore method names. Plain "Async" reads "uh-SINK"; it needs a long
    // a. Dotted `store:GetAsync` keeps the compound together.
    Async: "A-sink",
    GetAsync: "Get A-sink",
    SetAsync: "Set A-sink",
    UpdateAsync: "Update A-sink",
    // Acronyms the voice reads as words.
    OOP: "oh-oh-pee",
    JSON: "jay-son",
    CLI: "see-ell-eye",
    FOV: "ef-oh-vee",
    UX: "you-ex",
    // Lua library names.
    ipairs: "ee-pairs",
    tonumber: "toe-number",
    tostring: "toe-string",
    typeof: "type-of",
    // Literal sample strings from the string-patterns lesson.
    abc123xyz: "A-B-C one-two-three X-Y-Z",
    abcdef123: "A-B-C-D-E-F one-two-three",
    // Heteronyms: only the phrases whose plain reading is wrong for the
    // sentence. Matching is single-pass and longest key first, so phrase keys
    // win over the bare word. "liv"/"livs" force the short i of "live" and
    // "lives" when they mean reside or be located; the long-i senses (updates
    // live, live game, live-only, broken-live, a game counter such as
    // "Lives: 3") are not listed and keep the plain reading.
    "things live": "things liv",
    "live in": "liv in",
    "scripts live": "scripts liv",
    "must live": "must liv",
    "live on": "liv on",
    "level live": "level liv",
    "live under": "liv under",
    "that live": "that liv",
    "script live": "script liv",
    "live for": "liv for",
    "to live by": "to liv by",
    "rules live": "rules liv",
    "rule live": "rule liv",
    "lives in": "livs in",
    "lives on": "livs on",
    "lives at": "livs at",
    "lives entirely": "livs entirely",
    "lives and": "livs and",
    "meaning lives": "meaning livs",
    "upgrade lives": "upgrade livs",
    "particle lives": "particle livs",
    "polish lives": "polish livs",
    "script lives": "script livs",
    "bug lives": "bug livs",
    "data lives": "data livs",
    // "use" as a verb has a z sound ("yooz", "yoozes"); the noun keeps the s
    // sound ("yooce") in the listed phrases. "get used to" is "yoost".
    "real use": "real yooce",
    "every use": "every yooce",
    "last use": "last yooce",
    "common use": "common yooce",
    "legitimate use": "legitimate yooce",
    "before use": "before yooce",
    "get used to": "get yoost to",
    Use: "Yooz",
    use: "yooz",
    uses: "yoozes",
    // "close" as a verb or button name has a z sound ("cloze"); "close" meaning
    // near keeps the s sound ("klohss").
    "gets close": "gets klohss",
    "how close": "how klohss",
    "close enough": "klohss enough",
    Close: "Cloze",
    close: "cloze",
    // Past-tense "read" (red) in these two phrases.
    "error read like": "error red like",
    "Roblox read once": "Row-blox red once",
    // Verb "present" and the two verb uses of "record" the default gets
    // wrong; "records" is always the verb in the lessons.
    "present themselves": "prih-zent themselves",
    "record keys": "rih-cord keys",
    "Record the result": "Rih-cord the result",
    records: "rih-cords",
  },
  es: {
    // Product names: Spanish reads a short first o and stresses the last
    // syllable by default. "Rojo" is already correct in Spanish.
    Roblox: "Ro-blox",
    Robux: "Ro-bux",
    Wally: "Ual-ee",
    // Spelled-out forms from `toNarrationText` (G-U-I, U-I) and raw Gui names.
    Gui: "ge-u-i",
    PlayerGui: "Player ge-u-i",
    ScreenGui: "Screen ge-u-i",
    StarterGui: "Starter ge-u-i",
    "gee-you-eye": "ge-u-i",
    "you-eye": "u-i",
    // DataStore method names.
    Async: "A-sink",
    GetAsync: "Get A-sink",
    SetAsync: "Set A-sink",
    UpdateAsync: "Update A-sink",
    // Acronyms.
    OOP: "oh-oh-pee",
    JSON: "yeison",
    CLI: "ce-ele-i",
    FOV: "efe-o-uve",
    UX: "u-equis",
    UTC: "u-te-ce",
    OS: "o-ese",
    IP: "i-pe",
    // Raw and spelled-out Roblox types that `toNarrationText` rewrites.
    CFrame: "se-frame",
    "C-frame": "se-frame",
    Vector3: "Vector tres",
    Vector2: "Vector dos",
    "Vector three": "Vector tres",
    Color3: "Color tres",
    "Color three": "Color tres",
    UDim2: "U-Dim dos",
    "you-dim two": "U-Dim dos",
  },
};

interface CompiledPronunciation {
  pattern: RegExp | null;
  table: Readonly<Record<string, string>>;
}

const COMPILED: Partial<Record<NarrationLanguage, CompiledPronunciation>> = {};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compiledFor(language: NarrationLanguage): CompiledPronunciation {
  const cached = COMPILED[language];
  if (cached) return cached;
  const table = NARRATION_PRONUNCIATIONS[language] ?? {};
  // Longest key first so "PlayerGui" wins over "Gui", and "gee-you-eye" over
  // "you-eye". Boundaries are ASCII letters and digits, so punctuation and a
  // possessive "'s" stay attached to the replaced word.
  const keys = Object.keys(table).sort((a, b) => b.length - a.length);
  const compiled: CompiledPronunciation = {
    table,
    pattern:
      keys.length === 0
        ? null
        : new RegExp(
            `(^|[^A-Za-z0-9])(${keys.map(escapeRegExp).join("|")})('s)?(?=$|[^A-Za-z0-9])`,
            "g"
          ),
  };
  COMPILED[language] = compiled;
  return compiled;
}

/** Number of pronunciation overrides for one language (shown by the generator). */
export function narrationPronunciationCount(
  language: NarrationLanguage = "en"
): number {
  return Object.keys(NARRATION_PRONUNCIATIONS[language] ?? {}).length;
}

/**
 * Replaces overridden words in narration text with the respelling the voice
 * should speak. Whole-word matches only; case-sensitive; possessive "'s" is
 * kept. Text without an overridden term is returned unchanged.
 */
export function applyNarrationPronunciation(
  text: string,
  language: NarrationLanguage = "en"
): string {
  if (!text) return text;
  const { pattern, table } = compiledFor(language);
  if (!pattern) return text;
  return text.replace(
    pattern,
    (_match, lead: string, term: string, possessive: string | undefined) =>
      `${lead}${table[term] ?? term}${possessive ?? ""}`
  );
}
