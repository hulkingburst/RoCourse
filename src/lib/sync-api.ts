import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { boundCompletedAt, getVerifiedCompletions } from "@/lib/completions";
import { getCourseStructure } from "@/lib/lessons";
import {
  collectCompletedSections,
  type CompletedSection,
} from "@/lib/section-completion";
import { getFeedbackResolvedCount } from "@/lib/feedback-resolved";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import { getWeeklyFirstCount } from "@/lib/weekly-first";
import { MAX_WEEKLY_XP_ENTRIES, sanitizeWeeklyXp } from "@/lib/xp";
import type {
  CloudState,
  ProgressSnapshot,
  SyncPayload,
} from "@/lib/sync-types";

/** Days of weekly rows to keep per user (mirrors MAX_WEEKLY_XP_ENTRIES). */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Reads a user's cloud state: progress blob, completions, and account info. */
export async function getCloudState(userId: string): Promise<CloudState> {
  const [profile, completions, user] = await Promise.all([
    prisma.progressProfile.findUnique({ where: { userId } }),
    prisma.courseCompletion.findMany({
      where: { userId },
      orderBy: { completedAt: "asc" },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true, createdAt: true },
    }),
  ]);

  return {
    hasProgress: profile !== null,
    progress: profile ? (profile.data as unknown as ProgressSnapshot) : null,
    lastUpdated: profile ? profile.updatedAt.toISOString() : null,
    completions: completions.map((completion) => ({
      courseId: completion.courseId,
      title: completion.title,
      completedAt: completion.completedAt.toISOString(),
    })),
    weeklyFirsts: await getWeeklyFirstCount(userId),
    feedbackResolved: await getFeedbackResolvedCount(userId),
    account: user
      ? {
          name: user.name,
          email: user.email,
          createdAt: user.createdAt.toISOString(),
        }
      : null,
  };
}

/**
 * Stores a progress blob and re-derives the user's completion records from it.
 * The blob is sanitized server-side before being persisted: every field is
 * type-checked and bounded (lesson records, counters, day keys, weekly XP, and
 * a lifetime-XP cap), so a malformed or inflated payload can never poison a
 * stored profile or inflate a public one.
 *
 * Completions are never taken from the payload. The client-supplied
 * `completions` field is ignored entirely: the only thing that can create a
 * `CourseCompletion` is the capstone evidence inside the sanitized blob
 * (`getVerifiedCompletions`), so a request cannot mint a certificate for a
 * course the learner did not finish and a stored record always matches the
 * progress it came from.
 *
 * A stored completion is never deleted by a partial push and never moved
 * earlier. Deleting on a push that lacked the capstone let a second device with
 * less progress erase an earned certificate (the login path pushes whichever
 * side it picked), and switching the final-project path dropped the previous
 * course's row. Rows are write-once evidence: new evidence adds a row, later
 * evidence can move a date forward, and only an explicit progress reset removes
 * it (see the wipe branch below).
 *
 * Section certificates are recorded the same way, next to the course rows, so
 * adding a lesson to a finished section can no longer revoke them.
 */
export async function saveCloudState(
  userId: string,
  payload: SyncPayload
): Promise<void> {
  const clean = sanitizeSnapshot(payload.progress);
  await prisma.progressProfile.upsert({
    where: { userId },
    create: { userId, data: clean as unknown as Prisma.InputJsonValue },
    update: { data: clean as unknown as Prisma.InputJsonValue },
  });

  // A reset is the one thing that removes stored certificates: `resetProgress`
  // clears the lesson map, so the sanitized snapshot has no lesson records at
  // all, and the privacy policy says a reset removes synced progress and
  // completed courses. Every other write keeps at least one lesson record, so
  // an empty snapshot cannot come from a learner who is still making progress.
  // Without this branch the rows survived the wipe and the public profile kept
  // listing certificates the learner had just cleared.
  if (!hasLessonProgress(clean)) {
    await prisma.courseCompletion.deleteMany({ where: { userId } });
    await prisma.sectionCompletion.deleteMany({ where: { userId } });
  }

  await saveCourseCompletions(userId, getVerifiedCompletions(clean));
  await saveSectionCompletions(
    userId,
    collectCompletedSections(
      getCourseStructure().map((section) => ({
        id: section.id,
        title: section.title,
        slugs: section.lessons.map((lesson) => lesson.slug),
      })),
      clean.lessons ?? null
    )
  );

  await saveWeeklyXpRows(userId, clean);
}

/**
 * Writes the course certificates the blob provides evidence for. An existing
 * row is kept: its date only moves later when a genuinely later completion is
 * seen, and a course the learner finished under an earlier final-project path
 * stays (so its shared link keeps working).
 */
async function saveCourseCompletions(
  userId: string,
  completions: ReturnType<typeof getVerifiedCompletions>
): Promise<void> {
  if (completions.length === 0) return;

  const existing = await prisma.courseCompletion.findMany({
    where: { userId },
    select: { courseId: true, completedAt: true },
  });
  const byCourse = new Map(existing.map((row) => [row.courseId, row]));

  for (const completion of completions) {
    const completedAt = new Date(completion.completedAt);
    const row = byCourse.get(completion.courseId);
    if (!row) {
      await prisma.courseCompletion.create({
        data: {
          userId,
          courseId: completion.courseId,
          title: completion.title,
          completedAt,
        },
      });
      continue;
    }
    if (completedAt.getTime() > row.completedAt.getTime()) {
      await prisma.courseCompletion.update({
        where: { userId_courseId: { userId, courseId: completion.courseId } },
        data: { title: completion.title, completedAt },
      });
    }
  }
}

/**
 * Records a durable section certificate for every section the blob proves the
 * learner finished. Idempotent: a missing row is created, an existing row is
 * never downgraded, and its date only moves later when a genuinely later
 * completion is seen. The claimed date is bounded like the course date, so a
 * future timestamp stores as now.
 */
async function saveSectionCompletions(
  userId: string,
  sections: CompletedSection[]
): Promise<void> {
  if (sections.length === 0) return;

  const existing = await prisma.sectionCompletion.findMany({
    where: { userId },
    select: { sectionId: true, completedAt: true },
  });
  const bySection = new Map(existing.map((row) => [row.sectionId, row]));

  for (const section of sections) {
    const completedAt = new Date(boundCompletedAt(section.completedAt));
    const row = bySection.get(section.sectionId);
    if (!row) {
      await prisma.sectionCompletion.upsert({
        where: {
          userId_sectionId: { userId, sectionId: section.sectionId },
        },
        create: { userId, sectionId: section.sectionId, completedAt },
        // A concurrent push may have created the row between the read and the
        // write; an empty update keeps the existing (never downgraded) record.
        update: {},
      });
      continue;
    }
    if (completedAt.getTime() > row.completedAt.getTime()) {
      await prisma.sectionCompletion.update({
        where: { userId_sectionId: { userId, sectionId: section.sectionId } },
        data: { completedAt },
      });
    }
  }
}

/**
 * Keeps the user's weekly XP leaderboard rows in sync with the progress blob.
 * Values are clamped (see sanitizeWeeklyXp) and only ever raised, never
 * lowered, so a stale device pushing an older weekly total can't erase XP that
 * was already recorded. Display names are refreshed whenever they differ.
 *
 * Incoming weeks are unioned with what is already stored: a device that only
 * knows about the current week (a fresh sign-in, a second device, a cleared
 * browser) must never delete rows another device earned. The table stays
 * bounded by the retention window alone — rows older than the weeks the
 * leaderboard still reads are dropped — so nothing that is still being
 * displayed can be pruned by the shape of the latest payload.
 */
async function saveWeeklyXpRows(
  userId: string,
  progress: ProgressSnapshot
): Promise<void> {
  const weeklyXp = sanitizeWeeklyXp(progress?.weeklyXp);
  const weeks = Object.keys(weeklyXp);
  if (weeks.length === 0) {
    // An empty bucket from a client that still reports lesson progress is a
    // stale one — its weekly totals were lost, not deliberately cleared — and
    // deleting on its word would drop the learner off the board and throw away
    // rows another device earned. The rows are left untouched; the progress
    // itself is stored either way.
    if (hasLessonProgress(progress)) return;
    // Nothing claimed and no lessons to speak of: this is the genuine wipe
    // (`resetProgress` empties `lessons` too), so drop the rows. That is what
    // still bounds the table when a learner clears their progress.
    await prisma.weeklyXp.deleteMany({ where: { userId } });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, hideFromLeaderboard: true },
  });
  if (!user) return;

  // One read for every week instead of one per week. A snapshot carries several
  // buckets, and the per-week `findUnique` made a single progress push several
  // round trips deep before the first write.
  const existingRows = await prisma.weeklyXp.findMany({
    where: { userId, week: { in: weeks } },
    select: { id: true, week: true, xp: true, name: true, hidden: true },
  });
  const existingByWeek = new Map(existingRows.map((row) => [row.week, row]));

  for (const week of weeks) {
    const xp = weeklyXp[week];
    const existing = existingByWeek.get(week);
    // `hidden` mirrors the leaderboard opt-out, so a row written while the
    // learner was hidden is corrected the moment they show themselves again.
    if (existing) {
      if (
        existing.name !== user.name ||
        existing.hidden !== user.hideFromLeaderboard ||
        xp > existing.xp
      ) {
        await prisma.weeklyXp.update({
          where: { id: existing.id },
          data: {
            xp: Math.max(existing.xp, xp),
            name: user.name,
            hidden: user.hideFromLeaderboard,
          },
        });
      }
    } else {
      await prisma.weeklyXp.create({
        data: {
          userId,
          name: user.name,
          week,
          xp,
          hidden: user.hideFromLeaderboard,
        },
      });
    }
  }

  // Prune by the retention window only. Every week older than the window is no
  // longer read by the leaderboard, so its row is stale; weeks inside the
  // window are kept even when the payload doesn't mention them, because
  // another device may be the one that earned them.
  const oldestAllowed = new Date(Date.now() - MAX_WEEKLY_XP_ENTRIES * WEEK_MS);
  const oldestAllowedKey = oldestAllowed.toISOString().slice(0, 10);
  await prisma.weeklyXp.deleteMany({
    where: { userId, week: { lt: oldestAllowedKey } },
  });
}

/**
 * True when a snapshot still carries lesson records. A learner who reset their
 * progress has none, because `resetProgress` clears the map — which is how an
 * intentional wipe is told apart from a stale client that merely lost its
 * weekly XP totals.
 */
function hasLessonProgress(progress: ProgressSnapshot): boolean {
  const lessons = progress?.lessons;
  return !!lessons && Object.keys(lessons).length > 0;
}

/** Milliseconds of the last stored cloud update (0 when the account is fresh). */
export async function getCloudUpdatedAt(userId: string): Promise<number> {
  const profile = await prisma.progressProfile.findUnique({
    where: { userId },
    select: { updatedAt: true },
  });
  return profile ? profile.updatedAt.getTime() : 0;
}
