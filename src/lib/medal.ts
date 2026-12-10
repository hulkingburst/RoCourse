export type LessonMedal = "gold" | "silver" | "bronze";

export interface MedalResult {
  medal: LessonMedal | null;
  correct: number;
  total: number;
}

/**
 * A lesson's medal reflects how many of its graded activity steps were solved
 * on the first attempt: all of them is gold, most is silver, any is bronze.
 *
 * `firstTrySteps` holds step indices, so an index is counted only when it still
 * names an activity in `activitySteps`. A lesson that lost activities (for
 * example when duplicate exercises were merged away) would otherwise count
 * answers that no longer exist, and the medal could never be earned honestly.
 */
export function lessonMedal(
  firstTrySteps: readonly string[],
  activitySteps: readonly number[]
): MedalResult {
  const wanted = new Set(activitySteps);
  const correctFirstTry = firstTrySteps.filter((step) => {
    const index = Number(step);
    return Number.isInteger(index) && wanted.has(index);
  }).length;
  const totalActivities = activitySteps.length;

  if (totalActivities <= 0 || correctFirstTry <= 0) {
    return { medal: null, correct: correctFirstTry, total: totalActivities };
  }
  if (correctFirstTry >= totalActivities) {
    return { medal: "gold", correct: correctFirstTry, total: totalActivities };
  }
  if (correctFirstTry >= Math.ceil(totalActivities * 0.6)) {
    return { medal: "silver", correct: correctFirstTry, total: totalActivities };
  }
  return { medal: "bronze", correct: correctFirstTry, total: totalActivities };
}
