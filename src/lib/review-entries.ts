export interface MissedReviewEntry {
  slug: string;
  title: string;
  count: number;
}

/**
 * Builds the missed-activity list for /review. Slugs that are not in the course
 * are skipped, so a stale or tampered progress entry cannot link to a 404.
 */
export function knownMissedEntries(
  missedSteps: Record<string, number[]>,
  lessonTitles: Record<string, string>
): MissedReviewEntry[] {
  return Object.entries(missedSteps)
    .filter(
      ([slug, steps]) =>
        steps.length > 0 &&
        Object.prototype.hasOwnProperty.call(lessonTitles, slug)
    )
    .map(([slug, steps]) => ({
      slug,
      title: lessonTitles[slug],
      count: steps.length,
    }))
    .sort((a, b) => b.count - a.count);
}
