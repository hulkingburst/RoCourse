"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { dayKey, recordActivity } from "@/lib/streak";
import {
  advanceReviewSchedule,
  clearedReviewSchedule,
  initialReviewSchedule,
  normalizeReviewSchedule,
} from "@/lib/spaced-review";
import { cleanNoteText } from "@/lib/notes";
import type { ProgressSnapshot } from "@/lib/sync-types";
import {
  MAX_WEEKLY_XP_ENTRIES,
  weekKey,
  XP_ACTIVITY_FIRST_TRY,
  XP_CHALLENGE,
  XP_DAILY_CHALLENGE,
  XP_DRILL,
  XP_LESSON,
  XP_QUICK_QUIZ,
  XP_QUIZ_CORRECT,
} from "@/lib/xp";

/**
 * Per-lesson progress record.
 *
 * This store is the single source of truth for learner progress. It currently
 * persists to localStorage. When accounts land, swap the persistence layer for
 * a server-backed one (the shape of `lessons`, `bookmarks`, and `recentlyViewed`
 * is deliberately kept server-friendly so a future API can serialize it as-is).
 */
export interface LessonRecord {
  completedAt: string | null;
  /** Number of finished spaced reviews: 0..3. */
  reviewStage: number;
  /** ISO timestamp of the next spaced review, or null when none is due. */
  reviewDueAt: string | null;
  /** ISO timestamp of the last finished spaced review, or null. */
  lastReviewedAt: string | null;
  lastVisitedAt: string;
  quizCorrect: number;
  quizAttempted: number;
  challengesSolved: number;
  challengesAttempted: number;
  activitiesSolved: number;
  activitiesAttempted: number;
  /** Step indices whose question was solved on the first pick (medal basis). */
  firstTrySolvedSteps: string[];
  /**
   * Step indices the learner skipped instead of answering. A skipped step is
   * not solved: while this list is not empty the lesson cannot complete and
   * cannot earn a section or course certificate.
   */
  skippedSteps: number[];
  /**
   * True when the learner chose Skip lesson and left before finishing. A
   * skipped lesson is never complete: it earns no XP and cannot count toward
   * a section or course certificate. Finishing every step later clears it.
   */
  skipped: boolean;
}

/** Which final-project game the learner chose to build as their capstone. */
export type FinishedPath = "tycoon" | "collector";

const nowIso = () => new Date().toISOString();

interface ProgressState {
  /** hydrated flag: prevents SSR/client mismatch on first render */
  hydrated: boolean;
  lessons: Record<string, LessonRecord>;
  bookmarks: string[];
  recentlyViewed: string[];
  lastLesson: string | null;
  /** The learner's chosen final-project path, null until they pick one. */
  finishedPath: FinishedPath | null;
  /** Lifetime count of completed quick quizzes. */
  quickQuizzesCompleted: number;
  /** Lifetime count of completed daily challenges. */
  dailyChallengesCompleted: number;
  /** Lifetime count of finished 60-second drills. */
  drillsPlayed: number;
  /** Best number of correct answers in a single 60-second drill. */
  drillHighScore: number;
  /** Local day (YYYY-MM-DD) of the most recently completed daily challenge. */
  lastDailyChallengeDate: string | null;
  /** Local day (YYYY-MM-DD) → qualifying-action count (activity calendar). */
  activityDays: Record<string, number>;
  /**
   * ISO timestamp of the last local mutation. Drives cloud conflict
   * resolution: whichever side (device or cloud) is newest wins.
   */
  lastUpdated: string | null;
  streak: number;
  longestStreak: number;
  lastStreakDate: string | null;
  /** Lifetime total XP, source of the learner's level. */
  xp: number;
  /** Local Monday-week key (YYYY-MM-DD) → XP gained that week. */
  weeklyXp: Record<string, number>;
  /**
   * Lesson slug → step indices (within that lesson's `<Step>` list) answered
   * incorrectly and not yet solved again. Drives the review surface; resolved
   * automatically when the learner answers the step correctly. Never affects
   * lesson completion, counters, XP, or streaks.
   */
  missedSteps: Record<string, number[]>;
  /** Private per-step notes: lesson slug → step index → text. */
  notes: Record<string, Record<string, string>>;
  /**
   * True after `resetProgress` until the wipe has reached the cloud. The sync
   * host turns it into an explicit reset flag, so the server deletes stored
   * certificates only for a deliberate wipe. Never persisted.
   */
  resetRequested: boolean;

  setHydrated: (value: boolean) => void;
  recordQuickQuizCompleted: () => void;
  recordDailyChallengeCompleted: () => void;
  /** Records a finished drill with its correct-answer count. */
  recordDrillCompleted: (correct: number) => void;
  markLessonComplete: (slug: string) => void;
  /** Marks the next spaced review of a completed lesson as done. */
  markLessonReviewed: (slug: string) => void;
  toggleLessonComplete: (slug: string) => void;
  recordView: (slug: string) => void;
  toggleBookmark: (slug: string) => void;
  recordQuizResult: (slug: string, correct: boolean) => void;
  recordChallengeResult: (slug: string, solved: boolean) => void;
  recordActivityResult: (
    slug: string,
    correct: boolean,
    firstTryStep?: string | null
  ) => void;
  setFinishedPath: (path: FinishedPath | null) => void;
  /**
   * Records a single stepper-graded step attempt for the review ledger.
   * `correct=true` removes the step (it has been solved again); `correct=false`
   * adds it. Pure bookkeeping with no XP, counter, completion, or streak side
   * effects.
   */
  updateMissedStep: (slug: string, step: number, correct: boolean) => void;
  /**
   * Saves a private note for one lesson step. The text is cleaned and bounded;
   * an empty note removes the saved note for that step.
   */
  setStepNote: (slug: string, step: number, text: string) => void;
  /** Records a step the learner skipped instead of answering. */
  skipStep: (slug: string, step: number) => void;
  /** Clears a skip once that step has been answered. */
  clearSkippedStep: (slug: string, step: number) => void;
  /** Records that the learner left this lesson unfinished (Skip lesson). */
  skipLesson: (slug: string) => void;
  restoreProgress: (snapshot: ProgressSnapshot) => void;
  resetProgress: () => void;
}

function ensureRecord(lessons: ProgressState["lessons"], slug: string): LessonRecord {
  return (
    lessons[slug] ?? {
      completedAt: null,
      reviewStage: 0,
      reviewDueAt: null,
      lastReviewedAt: null,
      lastVisitedAt: new Date().toISOString(),
      quizCorrect: 0,
      quizAttempted: 0,
      challengesSolved: 0,
      challengesAttempted: 0,
      activitiesSolved: 0,
      activitiesAttempted: 0,
      firstTrySolvedSteps: [],
      skippedSteps: [],
      skipped: false,
    }
  );
}

/**
 * Returns the xp/weeklyXp fields after adding `amount` to the learner's
 * totals. Negative amounts (e.g. un-completing a lesson) are clamped at zero,
 * and only the newest weeks are kept so the blob stays small.
 */
function xpPatch(
  state: ProgressState,
  amount: number
): { xp: number; weeklyXp: Record<string, number> } {
  const week = weekKey(new Date());
  const weeklyXp = {
    ...state.weeklyXp,
    [week]: Math.max(0, (state.weeklyXp[week] ?? 0) + amount),
  };
  const keys = Object.keys(weeklyXp).sort();
  if (keys.length > MAX_WEEKLY_XP_ENTRIES) {
    for (const key of keys.slice(0, keys.length - MAX_WEEKLY_XP_ENTRIES)) {
      delete weeklyXp[key];
    }
  }
  return { xp: Math.max(0, state.xp + amount), weeklyXp };
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set) => ({
      hydrated: false,
      lessons: {},
      bookmarks: [],
      recentlyViewed: [],
      lastLesson: null,
      finishedPath: null,
      quickQuizzesCompleted: 0,
      dailyChallengesCompleted: 0,
      drillsPlayed: 0,
      drillHighScore: 0,
      lastDailyChallengeDate: null,
      activityDays: {},
      lastUpdated: null,
      streak: 0,
      longestStreak: 0,
      lastStreakDate: null,
      xp: 0,
      weeklyXp: {},
      missedSteps: {},
      notes: {},
      resetRequested: false,

      setHydrated: (value) => set({ hydrated: value }),

      recordQuickQuizCompleted: () =>
        set((state) => ({
          quickQuizzesCompleted: state.quickQuizzesCompleted + 1,
          ...recordActivity(state),
          ...xpPatch(state, XP_QUICK_QUIZ),
          lastUpdated: nowIso(),
        })),

      recordDailyChallengeCompleted: () =>
        set((state) => {
          const today = dayKey(new Date());
          if (state.lastDailyChallengeDate === today) return state;
          return {
            dailyChallengesCompleted: state.dailyChallengesCompleted + 1,
            lastDailyChallengeDate: today,
            ...recordActivity(state),
            ...xpPatch(state, XP_DAILY_CHALLENGE),
            lastUpdated: nowIso(),
          };
        }),

      recordDrillCompleted: (correct) =>
        set((state) => ({
          drillsPlayed: state.drillsPlayed + 1,
          drillHighScore: Math.max(state.drillHighScore, correct),
          ...recordActivity(state),
          ...xpPatch(state, XP_DRILL),
          lastUpdated: nowIso(),
        })),

      markLessonComplete: (slug) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          // A skipped step is not an answer. The lesson stays incomplete until
          // the learner returns and solves every step they skipped.
          if ((existing.skippedSteps ?? []).length > 0) return state;
          const completing = existing.completedAt == null;
          const now = nowIso();
          const completedAt = existing.completedAt ?? now;
          const review = completing
            ? initialReviewSchedule(completedAt)
            : normalizeReviewSchedule(completedAt, existing);
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                completedAt,
                ...review,
                // Answering every step clears an earlier lesson skip.
                skipped: false,
              },
            },
            ...(completing ? recordActivity(state) : {}),
            ...(completing ? xpPatch(state, XP_LESSON) : {}),
            lastUpdated: now,
          };
        }),

      markLessonReviewed: (slug) =>
        set((state) => {
          const existing = state.lessons[slug];
          if (!existing) return state;
          const review = advanceReviewSchedule(existing, new Date());
          if (!review) return state;
          return {
            lessons: {
              ...state.lessons,
              [slug]: { ...existing, ...review },
            },
            lastUpdated: nowIso(),
          };
        }),

      toggleLessonComplete: (slug) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          const completing = existing.completedAt == null;
          const completedAt = completing ? nowIso() : null;
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                completedAt,
                ...(completedAt
                  ? initialReviewSchedule(completedAt)
                  : clearedReviewSchedule()),
              },
            },
            ...(completing ? recordActivity(state) : {}),
            ...xpPatch(state, completing ? XP_LESSON : -XP_LESSON),
            lastUpdated: nowIso(),
          };
        }),

      skipLesson: (slug) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          // An earned completion is never removed by a skip, and a replay only
          // moves on. Skipping records the gap without XP or a completion date.
          if (existing.completedAt != null || existing.skipped) return state;
          return {
            lessons: {
              ...state.lessons,
              [slug]: { ...existing, skipped: true },
            },
            lastUpdated: nowIso(),
          };
        }),

      recordView: (slug) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          return {
            lessons: {
              ...state.lessons,
              [slug]: { ...existing, lastVisitedAt: new Date().toISOString() },
            },
            recentlyViewed: [
              slug,
              ...state.recentlyViewed.filter((s) => s !== slug),
            ].slice(0, 20),
            lastLesson: slug,
            lastUpdated: nowIso(),
          };
        }),

      toggleBookmark: (slug) =>
        set((state) => ({
          bookmarks: state.bookmarks.includes(slug)
            ? state.bookmarks.filter((s) => s !== slug)
            : [...state.bookmarks, slug],
          lastUpdated: nowIso(),
        })),

      recordQuizResult: (slug, correct) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                quizAttempted: existing.quizAttempted + 1,
                quizCorrect: existing.quizCorrect + (correct ? 1 : 0),
              },
            },
            ...(correct ? xpPatch(state, XP_QUIZ_CORRECT) : {}),
            lastUpdated: nowIso(),
          };
        }),

      recordChallengeResult: (slug, solved) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                challengesAttempted: existing.challengesAttempted + 1,
                challengesSolved: existing.challengesSolved + (solved ? 1 : 0),
              },
            },
            ...(solved ? xpPatch(state, XP_CHALLENGE) : {}),
            lastUpdated: nowIso(),
          };
        }),

      recordActivityResult: (slug, correct, firstTryStep) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          const solvedSteps = existing.firstTrySolvedSteps ?? [];
          const firstTrySolvedSteps =
            correct && firstTryStep && !solvedSteps.includes(firstTryStep)
              ? [...solvedSteps, firstTryStep]
              : solvedSteps;
          const newFirstTry = firstTrySolvedSteps.length > solvedSteps.length;
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                activitiesAttempted: existing.activitiesAttempted + 1,
                activitiesSolved: existing.activitiesSolved + (correct ? 1 : 0),
                firstTrySolvedSteps,
              },
            },
            ...(newFirstTry ? xpPatch(state, XP_ACTIVITY_FIRST_TRY) : {}),
            lastUpdated: nowIso(),
          };
        }),

      setFinishedPath: (finishedPath) => set({ finishedPath, lastUpdated: nowIso() }),

      updateMissedStep: (slug, step, correct) =>
        set((state) => {
          const current = state.missedSteps[slug] ?? [];
          if (correct) {
            const next = current.filter((n) => n !== step);
            const missedSteps = { ...state.missedSteps };
            if (next.length > 0) missedSteps[slug] = next;
            else delete missedSteps[slug];
            return { missedSteps, lastUpdated: nowIso() };
          }
          if (current.includes(step)) return state;
          const missedSteps = {
            ...state.missedSteps,
            [slug]: [...current, step].sort((a, b) => a - b),
          };
          return { missedSteps, lastUpdated: nowIso() };
        }),

      skipStep: (slug, step) =>
        set((state) => {
          const existing = ensureRecord(state.lessons, slug);
          const current = existing.skippedSteps ?? [];
          if (current.includes(step)) return state;
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...existing,
                skippedSteps: [...current, step].sort((a, b) => a - b),
              },
            },
            lastUpdated: nowIso(),
          };
        }),

      clearSkippedStep: (slug, step) =>
        set((state) => {
          const record = state.lessons[slug];
          const current = record?.skippedSteps ?? [];
          if (!record || !current.includes(step)) return state;
          return {
            lessons: {
              ...state.lessons,
              [slug]: {
                ...record,
                skippedSteps: current.filter((n) => n !== step),
              },
            },
            lastUpdated: nowIso(),
          };
        }),

      setStepNote: (slug, step, text) =>
        set((state) => {
          if (!slug || !Number.isInteger(step) || step < 0) return state;
          const clean = cleanNoteText(text);
          const key = String(step);
          const current = state.notes?.[slug] ?? {};
          if (!clean) {
            if (!(key in current)) return state;
            const remaining = { ...current };
            delete remaining[key];
            const notes = { ...state.notes };
            if (Object.keys(remaining).length > 0) notes[slug] = remaining;
            else delete notes[slug];
            return { notes, lastUpdated: nowIso() };
          }
          if (current[key] === clean) return state;
          return {
            notes: { ...state.notes, [slug]: { ...current, [key]: clean } },
            lastUpdated: nowIso(),
          };
        }),

      restoreProgress: (snapshot) =>
        set((state) => ({
          ...snapshot,
          quickQuizzesCompleted: snapshot.quickQuizzesCompleted ?? state.quickQuizzesCompleted,
          dailyChallengesCompleted:
            snapshot.dailyChallengesCompleted ?? state.dailyChallengesCompleted,
          drillsPlayed: snapshot.drillsPlayed ?? state.drillsPlayed,
          drillHighScore: snapshot.drillHighScore ?? state.drillHighScore,
          lastDailyChallengeDate:
            snapshot.lastDailyChallengeDate ?? state.lastDailyChallengeDate,
          activityDays: snapshot.activityDays ?? state.activityDays,
          streak: snapshot.streak ?? state.streak,
          longestStreak: snapshot.longestStreak ?? state.longestStreak,
          lastStreakDate: snapshot.lastStreakDate ?? state.lastStreakDate,
          xp: snapshot.xp ?? state.xp,
          weeklyXp: snapshot.weeklyXp ?? state.weeklyXp,
          notes: snapshot.notes ?? state.notes,
        })),

      resetProgress: () =>
        set({
          lessons: {},
          bookmarks: [],
          recentlyViewed: [],
          lastLesson: null,
          finishedPath: null,
          quickQuizzesCompleted: 0,
          dailyChallengesCompleted: 0,
          drillsPlayed: 0,
          drillHighScore: 0,
          lastDailyChallengeDate: null,
          activityDays: {},
          lastUpdated: null,
          streak: 0,
          longestStreak: 0,
          lastStreakDate: null,
          xp: 0,
          weeklyXp: {},
          missedSteps: {},
          notes: {},
          resetRequested: true,
        }),
    }),
    {
      name: "luau-learn:progress:v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        lessons: state.lessons,
        bookmarks: state.bookmarks,
        recentlyViewed: state.recentlyViewed,
        lastLesson: state.lastLesson,
        finishedPath: state.finishedPath,
        quickQuizzesCompleted: state.quickQuizzesCompleted,
        dailyChallengesCompleted: state.dailyChallengesCompleted,
        drillsPlayed: state.drillsPlayed,
        drillHighScore: state.drillHighScore,
        lastDailyChallengeDate: state.lastDailyChallengeDate,
        activityDays: state.activityDays,
        lastUpdated: state.lastUpdated,
        streak: state.streak,
        longestStreak: state.longestStreak,
        lastStreakDate: state.lastStreakDate,
        xp: state.xp,
        weeklyXp: state.weeklyXp,
        missedSteps: state.missedSteps,
        notes: state.notes,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
    }
  )
);

export function isLessonComplete(
  lessons: Record<string, LessonRecord>,
  slug: string
): boolean {
  const record = lessons[slug];
  return (
    record?.completedAt != null &&
    !record.skipped &&
    (record.skippedSteps?.length ?? 0) === 0
  );
}

/**
 * True when the next lesson may open: this one is complete, or the learner
 * skipped it. A skip passes the gate only. It adds no completion, XP, activity
 * day or certificate progress.
 */
export function hasPassedLesson(
  lessons: Record<string, LessonRecord>,
  slug: string
): boolean {
  return isLessonComplete(lessons, slug) || lessons[slug]?.skipped === true;
}

/**
 * A lesson is locked unless it is the first lesson in the course, the opening
 * lesson of an optional section (`openSlugs`), or the previous lesson in
 * reading order has been completed.
 */
export function isLessonLocked(
  lessons: Record<string, LessonRecord>,
  orderedLessons: { slug: string }[],
  index: number,
  openSlugs?: ReadonlySet<string>
): boolean {
  if (index <= 0) return false;
  const current = orderedLessons[index];
  if (current && openSlugs?.has(current.slug)) return false;
  const prev = orderedLessons[index - 1];
  if (!prev) return false;
  return !hasPassedLesson(lessons, prev.slug);
}

export function isBookmarked(bookmarks: string[], slug: string): boolean {
  return bookmarks.includes(slug);
}
