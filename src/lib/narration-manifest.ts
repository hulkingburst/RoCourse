/**
 * Shape and lookup for the prebuilt narration audio manifest
 * (`src/generated/audio-manifest.json`).
 *
 * The manifest maps a lesson slug to an array indexed by lesson step: each
 * entry is either the public URL of the generated Opus file or `null` when no
 * audio exists for that section (missing files fall back to the browser voice
 * in the player). The generator rewrites it on every run.
 */

export type NarrationAudioManifest = Record<string, Array<string | null>>;

/** URL of the generated audio for one lesson step, or null when none exists. */
export function narrationAudioForSection(
  manifest: NarrationAudioManifest,
  slug: string,
  section: number
): string | null {
  if (!Number.isInteger(section) || section < 0) return null;
  const entries = manifest[slug];
  const source = entries?.[section];
  return typeof source === "string" && source.length > 0 ? source : null;
}
