import { prisma } from "@/lib/prisma";

/** Cooldown between username changes: at most one every 7 days. */
export const NAME_CHANGE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_NAME_LENGTH = 40;

export interface UsernameChangeInfo {
  name: string;
  canChange: boolean;
  nextChangeAt: string | null;
  /** Curated avatar seed, or null when no profile picture is set. */
  avatar: string | null;
  /** True when the learner has hidden themselves from the weekly leaderboard. */
  hideFromLeaderboard: boolean;
  /** True when the /u/<handle> page is visible to anyone with the link
   * (public is the default; the learner can make it private in Settings). */
  publicProfile: boolean;
}

/** Whether the learner's /u/<handle> page is visible to other people. */
export async function isPublicProfileVisible(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicProfile: true },
  });
  return user?.publicProfile ?? false;
}

/** Whether a username change is allowed given the user's last change date. */
export function canChangeUsername(nameChangedAt: Date | null): {
  canChange: boolean;
  nextChangeAt: string | null;
} {
  if (!nameChangedAt) {
    return { canChange: true, nextChangeAt: null };
  }
  const nextAllowed = nameChangedAt.getTime() + NAME_CHANGE_INTERVAL_MS;
  if (Date.now() >= nextAllowed) {
    return { canChange: true, nextChangeAt: null };
  }
  return { canChange: false, nextChangeAt: new Date(nextAllowed).toISOString() };
}

/** Account state for the settings page. Returns null for unknown users. */
export async function getUsernameChangeInfo(
  userId: string
): Promise<UsernameChangeInfo | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      nameChangedAt: true,
      avatar: true,
      hideFromLeaderboard: true,
      publicProfile: true,
    },
  });
  if (!user) return null;
  const { canChange, nextChangeAt } = canChangeUsername(user.nameChangedAt);
  return {
    name: user.name,
    canChange,
    nextChangeAt,
    avatar: user.avatar,
    hideFromLeaderboard: user.hideFromLeaderboard,
    publicProfile: user.publicProfile,
  };
}