import { prisma } from "@/lib/prisma";
import { countLessons } from "@/lib/lessons";
import { extractBadgeStats, type BadgeStats } from "@/lib/badges";
import { getWeeklyFirstCount } from "@/lib/weekly-first";
import { getFeedbackResolvedCount } from "@/lib/feedback-resolved";
import { MAX_LIFETIME_XP } from "@/lib/xp";
import { moderateName } from "@/lib/profanity";

/** Public stats that are safe to show about any user, derived from the JSON
 * progress blob. Never includes email or any identifying detail. */
export interface PublicStats {
  hasProgress: boolean;
  lessonsCompleted: number;
  streak: number;
  longestStreak: number;
  dailyChallengesCompleted: number;
  quickQuizzesCompleted: number;
  drillsPlayed: number;
  drillHighScore: number;
  finishedPath: "tycoon" | "collector" | null;
  activityDays: Record<string, number>;
  /** Lifetime total XP, source of the learner's level. */
  xp: number;
}

export interface PublicCompletion {
  courseId: string;
  title: string;
  completedAt: string;
}

/** Full public view of one user, served from a public route. */
export interface PublicProfile {
  /** True when the learner has made the page visible to anyone. */
  isPublic: boolean;
  handle: string;
  name: string;
  /** Curated avatar seed, or null when no profile picture is set. */
  avatar: string | null;
  /** Stable developer-title id, or null when none is set. */
  title: string | null;
  /** Short plain-text status, or null when none is set. */
  status: string | null;
  createdAt: string;
  totalLessons: number;
  stats: PublicStats;
  badgeStats: BadgeStats;
  completions: PublicCompletion[];
  followerCount: number;
  followingCount: number;
}

function clampInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

function extractActivityDays(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && typeof count === "number") {
      out[key] = count;
    }
  }
  return out;
}

/** Reads the opaque ProgressProfile.data JSON and extracts public-safe stats. */
export function extractPublicStats(data: unknown): PublicStats {
  if (typeof data !== "object" || data === null) {
    return {
      hasProgress: false,
      lessonsCompleted: 0,
      streak: 0,
      longestStreak: 0,
      dailyChallengesCompleted: 0,
      quickQuizzesCompleted: 0,
      drillsPlayed: 0,
      drillHighScore: 0,
      finishedPath: null,
      activityDays: {},
      xp: 0,
    };
  }
  const record = data as Record<string, unknown>;

  const lessons =
    typeof record.lessons === "object" && record.lessons !== null
      ? (record.lessons as Record<string, unknown>)
      : {};
  let lessonsCompleted = 0;
  for (const lesson of Object.values(lessons)) {
    if (typeof lesson === "object" && lesson !== null) {
      const lessonRecord = lesson as Record<string, unknown>;
      if (typeof lessonRecord.completedAt === "string" && lessonRecord.completedAt) {
        lessonsCompleted += 1;
      }
    }
  }

  const finishedPath =
    record.finishedPath === "tycoon" || record.finishedPath === "collector"
      ? record.finishedPath
      : null;

  return {
    hasProgress: lessonsCompleted > 0 || record.lastUpdated != null,
    lessonsCompleted,
    streak: clampInt(record.streak),
    longestStreak: clampInt(record.longestStreak),
    dailyChallengesCompleted: clampInt(record.dailyChallengesCompleted),
    quickQuizzesCompleted: clampInt(record.quickQuizzesCompleted),
    drillsPlayed: clampInt(record.drillsPlayed),
    drillHighScore: clampInt(record.drillHighScore),
    finishedPath,
    activityDays: extractActivityDays(record.activityDays),
    xp: Math.min(MAX_LIFETIME_XP, clampInt(record.xp)),
  };
}

/** Converts a display name into a URL-safe handle base. */
export function slugifyHandle(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "learner";
}

/** Returns a unique handle derived from a name, appending a short suffix on
 * collisions. */
export async function generateUniqueHandle(name: string): Promise<string> {
  const base = slugifyHandle(name);
  const available = async (handle: string) =>
    (await prisma.user.findUnique({ where: { handle } })) === null;

  if (await available(base)) return base;

  for (let attempt = 1; attempt < 100; attempt++) {
    const suffix = `${attempt.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const handle = `${base}-${suffix}`;
    if (await available(handle)) return handle;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Back-fills a handle for users created before handles existed. Idempotent. */
export async function ensureHandle(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, handle: true },
  });
  if (!user) return null;
  if (user.handle) return user.handle;

  const handle = await generateUniqueHandle(user.name);
  await prisma.user.update({ where: { id: userId }, data: { handle } });
  return handle;
}

/**
 * Public profile for the /u/[handle] route. Returns null when the handle is
 * unknown OR when the learner has not made their profile public. A signed-in
 * owner may always preview their own page (`viewerId`), which keeps the
 * account-menu link useful while the page stays invisible to everyone else.
 */
export type ProfileVisibility = "public" | "private" | "missing";

/** Whether a handle resolves to a public profile, a private one, or nobody.
 * Used only to choose the right page (and metadata) for a non-owner visitor, so
 * a private profile can say so plainly instead of returning a bare 404 from
 * every leaderboard, question or certificate link. */
export async function getProfileVisibility(
  handle: string
): Promise<ProfileVisibility> {
  const user = await prisma.user.findUnique({
    where: { handle },
    select: { publicProfile: true },
  });
  if (!user) return "missing";
  return user.publicProfile ? "public" : "private";
}

export async function getPublicProfile(
  handle: string,
  viewerId?: string | null
): Promise<PublicProfile | null> {
  const user = await prisma.user.findUnique({
    where: { handle },
    select: {
      id: true,
      handle: true,
      publicProfile: true,
      name: true,
      avatar: true,
      title: true,
      status: true,
      createdAt: true,
      progress: { select: { data: true } },
      completions: {
        orderBy: { completedAt: "asc" },
        select: { courseId: true, title: true, completedAt: true },
      },
      _count: { select: { followers: true, following: true } },
    },
  });
  if (!user) return null;
  // Private by default: only the owner can open the page until the setting is
  // turned on. Handles are guessable, so this is the gate, not the URL.
  if (!user.publicProfile && user.id !== viewerId) return null;

  const totalLessons = countLessons();

  const badgeStats = extractBadgeStats(user.progress?.data, totalLessons);
  // Weekly-first placement is global leaderboard data, not in the progress
  // blob — fetch it directly so the public profile shows the real count.
  badgeStats.weeklyFirsts = await getWeeklyFirstCount(user.id);
  // Same deal for resolved feedback tickets.
  badgeStats.feedbackResolved = await getFeedbackResolvedCount(user.id);

  return {
    isPublic: user.publicProfile,
    handle: user.handle ?? handle,
    name: moderateName(user.name),
    avatar: user.avatar,
    title: user.title ?? null,
    status: user.status ?? null,
    createdAt: user.createdAt.toISOString(),
    totalLessons,
    stats: extractPublicStats(user.progress?.data),
    badgeStats,
    completions: user.completions.map((completion) => ({
      courseId: completion.courseId,
      title: completion.title,
      completedAt: completion.completedAt.toISOString(),
    })),
    followerCount: user._count.followers,
    followingCount: user._count.following,
  };
}
