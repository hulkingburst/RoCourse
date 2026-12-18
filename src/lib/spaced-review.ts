import type { LessonRecord } from "@/lib/progress-store";

/**
 * Spaced-review schedule for completed lessons.
 *
 * A completed lesson is reviewed after 1 day. Each finished review schedules
 * the next one after 7 days, then 30 days. After the 30-day review the lesson
 * is done and leaves the due/upcoming queues. The schedule never changes
 * completion, certificates, XP, streaks, skipped state or counters.
 */
export const SPACED_REVIEW_INTERVALS_DAYS = [1, 7, 30] as const;
export const SPACED_REVIEW_STAGES = SPACED_REVIEW_INTERVALS_DAYS.length;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReviewScheduleFields {
  /** Number of finished reviews: 0..3. Three means the schedule is done. */
  reviewStage: number;
  /** ISO timestamp of the next review, or null when done or incomplete. */
  reviewDueAt: string | null;
  /** ISO timestamp of the last finished review, or null. */
  lastReviewedAt: string | null;
}

export interface ReviewedRecordInput {
  completedAt?: string | null;
  skipped?: boolean;
  skippedSteps?: number[];
  reviewStage?: unknown;
  reviewDueAt?: unknown;
  lastReviewedAt?: unknown;
}

export function clearedReviewSchedule(): ReviewScheduleFields {
  return { reviewStage: 0, reviewDueAt: null, lastReviewedAt: null };
}

export function initialReviewSchedule(completedAt: string): ReviewScheduleFields {
  return {
    reviewStage: 0,
    reviewDueAt: addDaysIso(completedAt, SPACED_REVIEW_INTERVALS_DAYS[0]),
    lastReviewedAt: null,
  };
}

function parseIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

function addDaysIso(base: string, days: number): string {
  return new Date(Date.parse(base) + days * DAY_MS).toISOString();
}

function addDays(now: Date, days: number): string {
  return new Date(now.getTime() + days * DAY_MS).toISOString();
}

/**
 * Returns safe review fields for a record. Old completed records with no
 * schedule fields get the first 1-day review due from their completion date.
 */
export function normalizeReviewSchedule(
  completedAt: string | null | undefined,
  raw: Pick<
    ReviewedRecordInput,
    "reviewStage" | "reviewDueAt" | "lastReviewedAt"
  > = {}
): ReviewScheduleFields {
  const completed = parseIso(completedAt);
  if (!completed) return clearedReviewSchedule();

  const rawStage = raw.reviewStage;
  const stage =
    typeof rawStage === "number" && Number.isFinite(rawStage) && rawStage >= 0
      ? Math.min(Math.floor(rawStage), SPACED_REVIEW_STAGES)
      : 0;
  const lastReviewedAt = stage > 0 ? parseIso(raw.lastReviewedAt) : null;
  const dueInput = parseIso(raw.reviewDueAt);

  if (stage >= SPACED_REVIEW_STAGES) {
    return {
      reviewStage: SPACED_REVIEW_STAGES,
      reviewDueAt: null,
      lastReviewedAt,
    };
  }
  if (stage === 0) {
    return {
      reviewStage: 0,
      reviewDueAt: addDaysIso(completed, SPACED_REVIEW_INTERVALS_DAYS[0]),
      lastReviewedAt: null,
    };
  }
  return {
    reviewStage: stage,
    reviewDueAt:
      dueInput ??
      addDaysIso(
        lastReviewedAt ?? completed,
        SPACED_REVIEW_INTERVALS_DAYS[stage]
      ),
    lastReviewedAt,
  };
}

function isEligible(record: ReviewedRecordInput | undefined): boolean {
  return (
    !!record &&
    parseIso(record.completedAt) != null &&
    record.skipped !== true &&
    (record.skippedSteps?.length ?? 0) === 0
  );
}

/**
 * Advances a completed lesson to its next review interval. Returns null when
 * the lesson is not complete or all three reviews are already done.
 */
export function advanceReviewSchedule(
  record: ReviewedRecordInput,
  reviewedAt: Date = new Date()
): ReviewScheduleFields | null {
  if (!isEligible(record)) return null;
  const current = normalizeReviewSchedule(record.completedAt, record);
  if (current.reviewStage >= SPACED_REVIEW_STAGES) return null;

  const nextStage = current.reviewStage + 1;
  const reviewedIso = reviewedAt.toISOString();
  if (nextStage >= SPACED_REVIEW_STAGES) {
    return {
      reviewStage: SPACED_REVIEW_STAGES,
      reviewDueAt: null,
      lastReviewedAt: reviewedIso,
    };
  }
  return {
    reviewStage: nextStage,
    reviewDueAt: addDays(reviewedAt, SPACED_REVIEW_INTERVALS_DAYS[nextStage]),
    lastReviewedAt: reviewedIso,
  };
}

export type SpacedReviewStatus = "due" | "upcoming" | "done";

export interface SpacedReviewState {
  stage: number;
  dueAt: string | null;
  lastReviewedAt: string | null;
  status: SpacedReviewStatus;
  intervalDays: number | null;
}

export function getSpacedReviewState(
  record: LessonRecord | ReviewedRecordInput | undefined,
  now: Date | number = new Date()
): SpacedReviewState | null {
  if (!record || !isEligible(record)) return null;
  const schedule = normalizeReviewSchedule(record.completedAt, record);
  if (schedule.reviewStage >= SPACED_REVIEW_STAGES) {
    return {
      stage: SPACED_REVIEW_STAGES,
      dueAt: null,
      lastReviewedAt: schedule.lastReviewedAt,
      status: "done",
      intervalDays: null,
    };
  }

  const dueAt = schedule.reviewDueAt;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const dueMs = dueAt ? Date.parse(dueAt) : Number.NaN;
  return {
    stage: schedule.reviewStage,
    dueAt,
    lastReviewedAt: schedule.lastReviewedAt,
    status: Number.isFinite(dueMs) && dueMs <= nowMs ? "due" : "upcoming",
    intervalDays: SPACED_REVIEW_INTERVALS_DAYS[schedule.reviewStage] ?? null,
  };
}

export interface SpacedReviewItem extends SpacedReviewState {
  slug: string;
  title: string;
}

export interface SpacedReviewOverview {
  due: SpacedReviewItem[];
  upcoming: SpacedReviewItem[];
  all: SpacedReviewItem[];
}

/**
 * Groups completed lessons for the review dashboard. Known lesson titles set
 * the course order and leave out slugs that no longer exist.
 */
export function buildSpacedReviewOverview(
  lessons: Record<string, LessonRecord>,
  lessonTitles: Record<string, string>,
  now: Date | number = new Date()
): SpacedReviewOverview {
  const due: SpacedReviewItem[] = [];
  const upcoming: SpacedReviewItem[] = [];
  const done: SpacedReviewItem[] = [];

  for (const [slug, title] of Object.entries(lessonTitles)) {
    const state = getSpacedReviewState(lessons[slug], now);
    if (!state) continue;
    const item = { slug, title, ...state };
    if (item.status === "due") due.push(item);
    else if (item.status === "upcoming") upcoming.push(item);
    else done.push(item);
  }

  const byDue = (a: SpacedReviewItem, b: SpacedReviewItem) =>
    (Date.parse(a.dueAt ?? "") || 0) - (Date.parse(b.dueAt ?? "") || 0);
  due.sort(byDue);
  upcoming.sort(byDue);

  return { due, upcoming, all: [...due, ...upcoming, ...done] };
}
