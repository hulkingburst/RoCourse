import { createHash } from "node:crypto";

/**
 * Static narration audio helpers shared by the author-time generator
 * (`scripts/generate-audio.mjs`) and the tests. Browser code never imports
 * this module: it reads the prebuilt manifest instead (`narration-manifest.ts`).
 *
 * Narration audio is generated once on the author's machine with Kokoro-82M
 * (Apache 2.0, CPU only) and shipped under `public/audio/<slug>/` as mono Opus
 * files. No speech service is called at build time or at runtime.
 */

/** One fixed Kokoro voice per language. */
export const NARRATION_VOICES = {
  en: "am_michael",
  es: "em_alex",
} as const;

export type NarrationLanguage = keyof typeof NARRATION_VOICES;

/** Lessons are authored in English for every locale, so English is the default. */
export const DEFAULT_NARRATION_LANGUAGE: NarrationLanguage = "en";

/** Model name shown in docs and the manifest. */
export const NARRATION_MODEL = "Kokoro-82M";

/** Length of the content hash used in file names (hex characters). */
export const NARRATION_HASH_LENGTH = 16;

/** Container/codec extension for the generated files. */
export const NARRATION_AUDIO_EXT = "opus";

/** Opus bitrate for the mono narration files (kept under Vercel Hobby's 100 MB). */
export const NARRATION_AUDIO_BITRATE = "24k";

const SAFE_SLUG_RE = /^[a-z0-9-]+$/i;
const HASH_RE = /^[0-9a-f]+$/;

export function isNarrationLanguage(value: string): value is NarrationLanguage {
  return Object.prototype.hasOwnProperty.call(NARRATION_VOICES, value);
}

/** Voice id for a narration language (`en` -> `am_michael`, `es` -> `em_alex`). */
export function narrationVoice(
  language: NarrationLanguage = DEFAULT_NARRATION_LANGUAGE
): string {
  return NARRATION_VOICES[language];
}

/** Language code passed to kokoro-onnx for a narration language. */
export function kokoroLangCode(
  language: NarrationLanguage = DEFAULT_NARRATION_LANGUAGE
): string {
  return language === "es" ? "es" : "en-us";
}

/**
 * Content hash for one narration section: SHA-256 of the voice id, a newline,
 * and the final spoken text (the narration after `toNarrationText` and the
 * per-language pronunciation overrides in `narration-pronounce.ts`),
 * truncated to 16 hex characters. The same spoken text and voice always give
 * the same hash; editing either, or an override that applies to the text,
 * changes it.
 */
export function narrationTextHash(text: string, voice: string): string {
  return createHash("sha256")
    .update(`${voice}\n${text}`)
    .digest("hex")
    .slice(0, NARRATION_HASH_LENGTH);
}

/** Human-readable section name for a zero-based lesson step index. */
export function narrationSectionName(section: number): string {
  if (!Number.isInteger(section) || section < 0) {
    throw new RangeError(`Invalid narration section index: ${section}`);
  }
  return `step-${section + 1}`;
}

/** Path relative to `public/`: `audio/<slug>/<section>-<hash>.opus`. */
export function narrationAudioFile(slug: string, section: number, hash: string): string {
  if (!SAFE_SLUG_RE.test(slug)) {
    throw new Error(`Invalid lesson slug for narration: ${slug}`);
  }
  if (!HASH_RE.test(hash)) {
    throw new Error(`Invalid narration hash: ${hash}`);
  }
  return `audio/${slug}/${narrationSectionName(section)}-${hash}.${NARRATION_AUDIO_EXT}`;
}

/** Public URL the browser requests for a narrated section. */
export function narrationAudioUrl(slug: string, section: number, hash: string): string {
  return `/${narrationAudioFile(slug, section, hash)}`;
}
