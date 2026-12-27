import { prisma } from "@/lib/prisma";

/**
 * Number of feedback tickets a user has submitted that were later resolved —
 * the GitHub issue was closed, whether or not the owner left a closing
 * comment. Server-sourced badge input for `successful-feedback`.
 */
export async function getFeedbackResolvedCount(userId: string): Promise<number> {
  return prisma.feedbackTicket.count({ where: { userId, state: "closed" } });
}

export interface FeedbackBadgeStats {
  /** Closed tickets: badge input for `successful-feedback`. */
  resolved: number;
  /** Open tickets: only these can become resolved, so only they need a sync. */
  pending: number;
}

/**
 * One read for the notification bell: the resolved count it shows, and whether
 * the learner still has an open ticket the feedback sweep could close.
 * Accounts with no tickets pay one query instead of a separate count plus a
 * sweep `findMany` on every fresh isolate.
 *
 * States are counted in JS rather than with `groupBy` so the read works
 * identically through Prisma and through the raw neon SQL layer used on
 * Cloudflare (which has no `groupBy`), the same pattern as `getTallies` in
 * `src/lib/poll-votes.ts`. A learner has very few tickets.
 */
export async function getFeedbackBadgeStats(
  userId: string
): Promise<FeedbackBadgeStats> {
  const rows = await prisma.feedbackTicket.findMany({
    where: { userId },
    select: { state: true },
  });
  const stats: FeedbackBadgeStats = { resolved: 0, pending: 0 };
  for (const row of rows) {
    if (row.state === "closed") stats.resolved += 1;
    else if (row.state === "open") stats.pending += 1;
  }
  return stats;
}
