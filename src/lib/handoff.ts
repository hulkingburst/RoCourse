import type { FinishedPath, LessonRecord } from "@/lib/progress-store";
import { prohibitedNameReason } from "@/lib/profanity";
import {
  MAX_NOTE_LESSONS,
  MAX_NOTE_RAW_LENGTH,
  MAX_NOTE_STEP,
  MAX_NOTES_PER_LESSON,
} from "@/lib/notes";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import type { ProgressSnapshot } from "@/lib/sync-types";
import { MAX_LIFETIME_XP, isValidWeekKey } from "@/lib/xp";
import {
  HANDOFF_PATH,
  LEGACY_SITE_ORIGIN,
  SITE_URL,
} from "@/lib/site";

/**
 * Progress handoff from the retired Vercel origin (ro-course.vercel.app) to the
 * canonical site (rocourse.dev).
 *
 * Browsers cannot read one origin's localStorage from another origin, so the
 * old origin sends a strictly validated snapshot to the new site's API, the
 * server keeps it under a random single-use token in the `ProgressHandoff`
 * table, and the new site claims the token once, merges the snapshot safely
 * into its own localStorage, and deletes the token. This module is pure and
 * shared by the browser and the API routes so both sides enforce the same
 * schema and merge rules.
 */

export const PROGRESS_STORAGE_KEY = "luau-learn:progress:v1";
export const GUEST_STORAGE_KEY = "luau-learn:guest:v1";

/** How long a stored handoff token stays claimable. */
export const HANDOFF_TTL_MS = 10 * 60 * 1000;
/** Upper bound on a handoff request body. Progress is small; more is abuse. */
export const MAX_HANDOFF_BYTES = 100 * 1024;
/** Random token format: 32 random bytes as lowercase hex. */
export const HANDOFF_TOKEN_RE = /^[0-9a-f]{64}$/;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const GUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface HandoffGuest {
  guestId: string;
  token: string | null;
  name: string;
}

export interface HandoffPayload {
  progress?: ProgressSnapshot;
  guest?: HandoffGuest;
}

export type HandoffValidation =
  | { ok: true; payload: HandoffPayload }
  | { ok: false; reason: string };

const PROGRESS_KEYS = [
  "lessons",
  "bookmarks",
  "recentlyViewed",
  "lastLesson",
  "finishedPath",
  "quickQuizzesCompleted",
  "dailyChallengesCompleted",
  "drillsPlayed",
  "drillHighScore",
  "lastDailyChallengeDate",
  "activityDays",
  "streak",
  "longestStreak",
  "lastStreakDate",
  "xp",
  "weeklyXp",
  "missedSteps",
  "notes",
  "lastUpdated",
] as const;

const LESSON_KEYS = [
  "completedAt",
  "reviewStage",
  "reviewDueAt",
  "lastReviewedAt",
  "lastVisitedAt",
  "quizCorrect",
  "quizAttempted",
  "challengesSolved",
  "challengesAttempted",
  "activitiesSolved",
  "activitiesAttempted",
  "firstTrySolvedSteps",
  "skippedSteps",
  "skipped",
] as const;

const MAX_LESSONS = 1000;
const MAX_SLUG_LENGTH = 200;
const MAX_COUNT = 10_000_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSafeKey(key: string, maxLength = MAX_SLUG_LENGTH): boolean {
  return (
    typeof key === "string" &&
    key.length > 0 &&
    key.length <= maxLength &&
    !FORBIDDEN_KEYS.has(key)
  );
}

function isDateString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    !Number.isNaN(Date.parse(value))
  );
}

function isCount(value: unknown, max = MAX_COUNT): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
  );
}

function isStringArray(value: unknown, maxItems: number, maxLength = 200): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => typeof item === "string" && item.length <= maxLength)
  );
}

function isStepArray(value: unknown, maxItems: number, maxStep: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every(
      (step) =>
        typeof step === "number" &&
        Number.isInteger(step) &&
        step >= 0 &&
        step < maxStep
    )
  );
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[]
): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key));
}

function validateLessonRecord(raw: unknown): LessonRecord | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, LESSON_KEYS)) return null;
  const { completedAt, reviewDueAt, lastReviewedAt, lastVisitedAt } = raw;
  if (completedAt !== undefined && completedAt !== null && !isDateString(completedAt)) {
    return null;
  }
  if (reviewDueAt !== undefined && reviewDueAt !== null && !isDateString(reviewDueAt)) {
    return null;
  }
  if (lastReviewedAt !== undefined && lastReviewedAt !== null && !isDateString(lastReviewedAt)) {
    return null;
  }
  if (lastVisitedAt !== undefined && !isDateString(lastVisitedAt)) return null;
  if (
    raw.reviewStage !== undefined &&
    (typeof raw.reviewStage !== "number" ||
      !Number.isInteger(raw.reviewStage) ||
      raw.reviewStage < 0 ||
      raw.reviewStage > 3)
  ) {
    return null;
  }
  for (const key of [
    "quizCorrect",
    "quizAttempted",
    "challengesSolved",
    "challengesAttempted",
    "activitiesSolved",
    "activitiesAttempted",
  ] as const) {
    if (raw[key] !== undefined && !isCount(raw[key])) return null;
  }
  if (
    raw.firstTrySolvedSteps !== undefined &&
    !isStringArray(raw.firstTrySolvedSteps, 1000, 32)
  ) {
    return null;
  }
  if (
    raw.skippedSteps !== undefined &&
    !isStepArray(raw.skippedSteps, 1000, 1000)
  ) {
    return null;
  }
  if (raw.skipped !== undefined && typeof raw.skipped !== "boolean") {
    return null;
  }
  return raw as unknown as LessonRecord;
}

function validateProgress(
  raw: unknown
): { ok: true; progress: ProgressSnapshot } | { ok: false } {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, PROGRESS_KEYS)) return { ok: false };

  if (raw.lessons !== undefined) {
    if (!isPlainObject(raw.lessons)) return { ok: false };
    const entries = Object.entries(raw.lessons);
    if (entries.length > MAX_LESSONS) return { ok: false };
    for (const [slug, record] of entries) {
      if (!isSafeKey(slug)) return { ok: false };
      if (!validateLessonRecord(record)) return { ok: false };
    }
  }
  if (raw.bookmarks !== undefined && !isStringArray(raw.bookmarks, 1000)) {
    return { ok: false };
  }
  if (raw.recentlyViewed !== undefined && !isStringArray(raw.recentlyViewed, 1000)) {
    return { ok: false };
  }
  if (
    raw.lastLesson !== undefined &&
    raw.lastLesson !== null &&
    (typeof raw.lastLesson !== "string" ||
      !isSafeKey(raw.lastLesson, MAX_SLUG_LENGTH))
  ) {
    return { ok: false };
  }
  if (
    raw.finishedPath !== undefined &&
    raw.finishedPath !== null &&
    raw.finishedPath !== "tycoon" &&
    raw.finishedPath !== "collector"
  ) {
    return { ok: false };
  }
  for (const key of [
    "quickQuizzesCompleted",
    "dailyChallengesCompleted",
    "drillsPlayed",
    "drillHighScore",
    "streak",
    "longestStreak",
  ] as const) {
    if (raw[key] !== undefined && !isCount(raw[key])) return { ok: false };
  }
  if (raw.xp !== undefined && !isCount(raw.xp, MAX_LIFETIME_XP)) {
    return { ok: false };
  }
  for (const key of ["lastDailyChallengeDate", "lastStreakDate"] as const) {
    const value = raw[key];
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== "string" || !DAY_KEY_RE.test(value))
    ) {
      return { ok: false };
    }
  }
  if (raw.activityDays !== undefined) {
    if (!isPlainObject(raw.activityDays)) return { ok: false };
    const entries = Object.entries(raw.activityDays);
    if (entries.length > 2000) return { ok: false };
    for (const [day, count] of entries) {
      if (!DAY_KEY_RE.test(day) || !isCount(count, 100_000)) return { ok: false };
    }
  }
  if (raw.weeklyXp !== undefined) {
    if (!isPlainObject(raw.weeklyXp)) return { ok: false };
    const entries = Object.entries(raw.weeklyXp);
    if (entries.length > 500) return { ok: false };
    for (const [week, xp] of entries) {
      if (!isValidWeekKey(week) || !isCount(xp, MAX_LIFETIME_XP)) return { ok: false };
    }
  }
  if (raw.missedSteps !== undefined) {
    if (!isPlainObject(raw.missedSteps)) return { ok: false };
    const entries = Object.entries(raw.missedSteps);
    if (entries.length > 500) return { ok: false };
    for (const [slug, steps] of entries) {
      if (!isSafeKey(slug) || !isStepArray(steps, 50, 50)) return { ok: false };
    }
  }
  if (raw.notes !== undefined && !isValidNotes(raw.notes)) return { ok: false };
  if (
    raw.lastUpdated !== undefined &&
    raw.lastUpdated !== null &&
    !isDateString(raw.lastUpdated)
  ) {
    return { ok: false };
  }

  return { ok: true, progress: sanitizeSnapshot(raw as Partial<ProgressSnapshot>) };
}

/** Shape check for private step notes; the sanitizer cleans the text. */
function isValidNotes(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > MAX_NOTE_LESSONS) return false;
  for (const [slug, steps] of entries) {
    if (!isSafeKey(slug) || !isPlainObject(steps)) return false;
    const stepEntries = Object.entries(steps);
    if (stepEntries.length > MAX_NOTES_PER_LESSON) return false;
    for (const [step, text] of stepEntries) {
      if (!/^\d+$/.test(step)) return false;
      const index = Number(step);
      if (!Number.isInteger(index) || index < 0 || index >= MAX_NOTE_STEP) {
        return false;
      }
      if (String(index) !== step) return false;
      if (typeof text !== "string" || text.length > MAX_NOTE_RAW_LENGTH) {
        return false;
      }
    }
  }
  return true;
}

function validateGuest(
  raw: unknown
): { ok: true; guest: HandoffGuest } | { ok: false } {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ["guestId", "token", "name"])) {
    return { ok: false };
  }
  if (typeof raw.guestId !== "string" || !GUEST_ID_RE.test(raw.guestId)) {
    return { ok: false };
  }
  if (
    raw.token !== undefined &&
    raw.token !== null &&
    (typeof raw.token !== "string" || raw.token.length > 4096)
  ) {
    return { ok: false };
  }
  if (
    raw.name !== undefined &&
    (typeof raw.name !== "string" || raw.name.length > 24)
  ) {
    return { ok: false };
  }
  const cleaned = ((raw.name as string | undefined) ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 24);
  return {
    ok: true,
    guest: {
      guestId: raw.guestId,
      token: (raw.token as string | null | undefined) ?? null,
      name: prohibitedNameReason(cleaned) ? "" : cleaned,
    },
  };
}

/**
 * Strict validator for an incoming handoff payload. Only `progress` and
 * `guest` are allowed at the top level, the progress object must match the
 * existing ProgressSnapshot schema (unknown keys and wrong types reject the
 * whole payload), and the guest identity must match the guest-store schema.
 */
export function validateHandoffPayload(input: unknown): HandoffValidation {
  if (!isPlainObject(input)) return { ok: false, reason: "not-object" };
  const keys = Object.keys(input);
  if (keys.length === 0) return { ok: false, reason: "empty" };
  if (keys.some((key) => key !== "progress" && key !== "guest")) {
    return { ok: false, reason: "unknown-field" };
  }

  const payload: HandoffPayload = {};
  if ("progress" in input) {
    const checked = validateProgress(input.progress);
    if (!checked.ok) return { ok: false, reason: "invalid-progress" };
    payload.progress = checked.progress;
  }
  if ("guest" in input) {
    const checked = validateGuest(input.guest);
    if (!checked.ok) return { ok: false, reason: "invalid-guest" };
    payload.guest = checked.guest;
  }
  return { ok: true, payload };
}

/** Parses the JSON stored in the new table (object or string, depending on driver). */
export function parseStoredHandoffPayload(value: unknown): HandoffValidation {
  let candidate: unknown = value;
  if (typeof value === "string") {
    try {
      candidate = JSON.parse(value);
    } catch {
      return { ok: false, reason: "not-json" };
    }
  }
  return validateHandoffPayload(candidate);
}

/** A fresh random single-use token (32 bytes, lowercase hex). */
export function createHandoffToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Reads a zustand-persisted progress blob (`{state, version}`), or a bare
 * snapshot, and keeps only the fields the ProgressSnapshot schema knows.
 */
export function parseProgressStorage(raw: string | null | undefined): Partial<ProgressSnapshot> | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  const state = isPlainObject(parsed.state) ? parsed.state : parsed;
  const picked: Record<string, unknown> = {};
  for (const key of PROGRESS_KEYS) {
    if (!(key in state)) continue;
    if (key === "lessons" && isPlainObject(state.lessons)) {
      const lessons: Record<string, unknown> = {};
      for (const [slug, record] of Object.entries(state.lessons)) {
        if (!isSafeKey(slug) || !isPlainObject(record)) continue;
        const clean: Record<string, unknown> = {};
        for (const lessonKey of LESSON_KEYS) {
          if (lessonKey in record) clean[lessonKey] = record[lessonKey];
        }
        lessons[slug] = clean;
      }
      picked.lessons = lessons;
    } else {
      picked[key] = state[key];
    }
  }
  return picked as Partial<ProgressSnapshot>;
}

/** Reads the zustand-persisted guest identity from localStorage. */
export function parseGuestStorage(raw: string | null | undefined): HandoffGuest | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  const state = isPlainObject(parsed.state) ? parsed.state : parsed;
  const candidate: Record<string, unknown> = {};
  for (const key of ["guestId", "token", "name"] as const) {
    if (key in state) candidate[key] = state[key];
  }
  const checked = validateGuest(candidate);
  return checked.ok ? checked.guest : null;
}

/** True when a snapshot carries any learner progress at all. */
export function snapshotHasProgress(snapshot: Partial<ProgressSnapshot>): boolean {
  const clean = sanitizeSnapshot(snapshot);
  return (
    clean.lastUpdated != null ||
    Object.keys(clean.lessons).length > 0 ||
    clean.bookmarks.length > 0 ||
    clean.recentlyViewed.length > 0 ||
    clean.lastLesson != null ||
    clean.finishedPath != null ||
    clean.quickQuizzesCompleted > 0 ||
    clean.dailyChallengesCompleted > 0 ||
    clean.drillsPlayed > 0 ||
    clean.drillHighScore > 0 ||
    Object.keys(clean.activityDays).length > 0 ||
    clean.streak > 0 ||
    clean.longestStreak > 0 ||
    clean.xp > 0 ||
    Object.keys(clean.weeklyXp).length > 0 ||
    Object.keys(clean.missedSteps).length > 0 ||
    Object.keys(clean.notes).length > 0
  );
}

/**
 * Builds the payload the legacy page sends from localStorage. Returns null when
 * there is nothing to carry. Local data is parsed and repaired with the same
 * sanitizer the site uses, then validated; unknown keys are never sent.
 */
export function buildHandoffPayloadFromStorage(
  getItem: (key: string) => string | null
): HandoffPayload | null {
  let progress: ProgressSnapshot | null = null;
  const rawProgress = getItem(PROGRESS_STORAGE_KEY);
  if (rawProgress) {
    const parsed = parseProgressStorage(rawProgress);
    if (parsed) {
      const checked = validateHandoffPayload({ progress: parsed });
      progress = checked.ok
        ? checked.payload.progress ?? null
        : sanitizeSnapshot(parsed);
    }
  }

  const guest = parseGuestStorage(getItem(GUEST_STORAGE_KEY));
  const payload: HandoffPayload = {};
  if (progress && snapshotHasProgress(progress)) payload.progress = progress;
  if (guest && (guest.name || guest.token)) payload.guest = guest;
  return payload.progress || payload.guest ? payload : null;
}

function timestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function laterTimestamp(
  a: string | null | undefined,
  b: string | null | undefined
): string | null {
  const ta = timestamp(a);
  const tb = timestamp(b);
  if (ta === 0 && tb === 0) return a ?? b ?? null;
  return tb > ta ? b ?? null : a ?? null;
}

function laterDay(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

function unionStrings(first: string[], second: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of [...first, ...second]) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function maxNumberMap(
  first: Record<string, number>,
  second: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = { ...first };
  for (const [key, value] of Object.entries(second)) {
    out[key] = Math.max(out[key] ?? 0, value);
  }
  return out;
}

function unionStepMaps(
  first: Record<string, number[]>,
  second: Record<string, number[]>
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const map of [first, second]) {
    for (const [slug, steps] of Object.entries(map)) {
      const merged = new Set(out[slug] ?? []);
      for (const step of steps) merged.add(step);
      out[slug] = [...merged].sort((a, b) => a - b);
    }
  }
  return out;
}

function unionNotes(
  existing: Record<string, Record<string, string>> | undefined,
  incoming: Record<string, Record<string, string>> | undefined
): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const map of [incoming, existing]) {
    if (!map) continue;
    for (const [slug, steps] of Object.entries(map)) {
      out[slug] = { ...(out[slug] ?? {}), ...steps };
    }
  }
  return out;
}

/**
 * How much a lesson record has done. Completion dominates, then review stage,
 * then every attempt/solve counter and first-try medal. Used to pick the more
 * complete record when two snapshots describe the same lesson.
 */
function lessonScore(record: LessonRecord): number {
  const complete =
    record.completedAt != null &&
    !record.skipped &&
    (record.skippedSteps?.length ?? 0) === 0;
  return (
    (complete ? 1_000_000 : record.completedAt ? 500_000 : 0) +
    (record.reviewStage ?? 0) * 10_000 +
    (record.quizAttempted ?? 0) +
    (record.challengesAttempted ?? 0) +
    (record.activitiesAttempted ?? 0) +
    (record.firstTrySolvedSteps?.length ?? 0) * 10 +
    (record.quizCorrect ?? 0) +
    (record.challengesSolved ?? 0) +
    (record.activitiesSolved ?? 0)
  );
}

/**
 * Picks the record that has more done; on an equal amount done, the newer
 * record wins, and a tie keeps the existing side (the new site's own data, or
 * the account's cloud copy for a signed-in learner).
 */
function chooseLessonRecord(
  existing: LessonRecord,
  incoming: LessonRecord
): LessonRecord {
  const existingScore = lessonScore(existing);
  const incomingScore = lessonScore(incoming);
  if (incomingScore > existingScore) return incoming;
  if (incomingScore < existingScore) return existing;
  return timestamp(incoming.lastVisitedAt) > timestamp(existing.lastVisitedAt)
    ? incoming
    : existing;
}

function mergeLessonMaps(
  existing: Record<string, LessonRecord>,
  incoming: Record<string, LessonRecord>
): Record<string, LessonRecord> {
  const out: Record<string, LessonRecord> = { ...existing };
  for (const [slug, record] of Object.entries(incoming)) {
    const current = out[slug];
    out[slug] = current ? chooseLessonRecord(current, record) : record;
  }
  return out;
}

interface MergeOptions {
  /**
   * Signed-in account merge: the server account copy is the source of truth for
   * the current streak/date pointers, while every cumulative value and every
   * local-only lesson/bookmark/activity still merges in without loss.
   */
  accountAuthoritative: boolean;
}

function mergeSnapshots(
  existingInput: Partial<ProgressSnapshot>,
  incomingInput: Partial<ProgressSnapshot>,
  options: MergeOptions
): ProgressSnapshot {
  const existing = sanitizeSnapshot(existingInput);
  const incoming = sanitizeSnapshot(incomingInput);
  const cloud = options.accountAuthoritative;
  return {
    lessons: mergeLessonMaps(existing.lessons, incoming.lessons),
    bookmarks: unionStrings(existing.bookmarks, incoming.bookmarks),
    recentlyViewed: unionStrings(existing.recentlyViewed, incoming.recentlyViewed).slice(0, 20),
    lastLesson: existing.lastLesson ?? incoming.lastLesson,
    finishedPath: existing.finishedPath ?? incoming.finishedPath,
    quickQuizzesCompleted: Math.max(
      existing.quickQuizzesCompleted,
      incoming.quickQuizzesCompleted
    ),
    dailyChallengesCompleted: Math.max(
      existing.dailyChallengesCompleted,
      incoming.dailyChallengesCompleted
    ),
    drillsPlayed: Math.max(existing.drillsPlayed, incoming.drillsPlayed),
    drillHighScore: Math.max(existing.drillHighScore, incoming.drillHighScore),
    lastDailyChallengeDate: cloud
      ? existing.lastDailyChallengeDate ?? incoming.lastDailyChallengeDate
      : laterDay(existing.lastDailyChallengeDate, incoming.lastDailyChallengeDate),
    activityDays: maxNumberMap(existing.activityDays, incoming.activityDays),
    streak: cloud
      ? existing.streak
      : Math.max(existing.streak, incoming.streak),
    longestStreak: Math.max(existing.longestStreak, incoming.longestStreak),
    lastStreakDate: cloud
      ? existing.lastStreakDate ?? incoming.lastStreakDate
      : laterDay(existing.lastStreakDate, incoming.lastStreakDate),
    xp: Math.max(existing.xp, incoming.xp),
    weeklyXp: maxNumberMap(existing.weeklyXp, incoming.weeklyXp),
    missedSteps: unionStepMaps(existing.missedSteps, incoming.missedSteps),
    // Notes union across both sides; the existing (current/account) side wins
    // when both hold a note for the same step.
    notes: unionNotes(existing.notes, incoming.notes),
    lastUpdated: laterTimestamp(existing.lastUpdated, incoming.lastUpdated),
  };
}

/**
 * Guest / local merge between what the new origin already has and what the old
 * origin sent. Nothing is lowered or dropped: counters and XP take the max,
 * bookmarks and activity union, per-week XP takes each week's peak, and for a
 * lesson found on both sides the record with more done (or newer, on a tie)
 * wins. Existing progress is never overwritten by an older or thinner copy.
 */
export function mergeHandoffSnapshots(
  existing: Partial<ProgressSnapshot>,
  incoming: Partial<ProgressSnapshot>
): ProgressSnapshot {
  return mergeSnapshots(existing, incoming, { accountAuthoritative: false });
}

/**
 * Signed-in merge: the account's cloud snapshot stays the source of truth for
 * current streak/date pointers and wins lesson ties, while everything the old
 * device had that the account lacks (lessons, bookmarks, activity days, XP
 * peaks, review ledgers) is merged in without losing either side.
 */
export function mergeAccountWithHandoff(
  cloud: Partial<ProgressSnapshot>,
  incoming: Partial<ProgressSnapshot>
): ProgressSnapshot {
  return mergeSnapshots(cloud, incoming, { accountAuthoritative: true });
}

/**
 * Restricts a handoff destination to a path on this site. Anything absolute,
 * protocol-relative, backslashed, an API route or the handoff route itself
 * falls back to `/lessons`.
 */
export function safeHandoffDestination(raw: string | null | undefined): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2000) {
    return "/lessons";
  }
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return "/lessons";
  }
  try {
    const url = new URL(trimmed, "https://rocourse.dev");
    if (url.origin !== "https://rocourse.dev") return "/lessons";
    if (isHandoffPath(url.pathname) || url.pathname.startsWith("/api/")) {
      return "/lessons";
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return "/lessons";
  }
}

/** Builds the new-site handoff URL that carries the token and destination. */
export function buildHandoffUrl(
  siteUrl: string,
  token: string,
  destination: string | null | undefined
): string {
  const origin = siteUrl.replace(/\/+$/, "");
  const safeDestination = safeHandoffDestination(destination);
  return `${origin}${HANDOFF_PATH}?token=${encodeURIComponent(token)}&to=${encodeURIComponent(safeDestination)}`;
}

/**
 * Whether a path is the handoff route (with or without a trailing slash),
 * optionally prefixed with a locale such as `/en` or `/es`.
 */
export function isHandoffPath(pathname: string): boolean {
  const path = pathname.replace(/^\/(?:en|es)(?=\/handoff(?:\/|$))/, "");
  return path === HANDOFF_PATH || path === `${HANDOFF_PATH}/`;
}

/**
 * True when a handoff-create request comes from an origin allowed to send
 * progress: the retired Vercel origin, the canonical site, or the host the
 * request arrived on (previews/local). A request with no Origin header (a
 * non-browser caller) is allowed here because creating a handoff needs no
 * cookies; it only stores data under a random token and is rate-limited.
 */
export function isAllowedHandoffOrigin(
  origin: string | null,
  requestUrl: string
): boolean {
  if (!origin) return true;
  let normalized: string;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    normalized = url.origin;
  } catch {
    return false;
  }
  if (normalized === LEGACY_SITE_ORIGIN) return true;
  try {
    if (normalized === new URL(SITE_URL).origin) return true;
  } catch {
    // fall through
  }
  try {
    return normalized === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}

/** Type guard for a stored FinishedPath value (re-exported for tests). */
export function isFinishedPath(value: unknown): value is FinishedPath {
  return value === "tycoon" || value === "collector";
}
