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
 * One grouped read for the notification bell: the resolved count it shows,
 * and whether the learner still has an open ticket the feedback sweep could
 * close. Accounts with no tickets pay one query instead of a separate count
 * plus a sweep `findMany` on every fresh isolate.
 */
export async function getFeedbackBadgeStats(
  userId: string
): Promise<FeedbackBadgeStats> {
  const rows = await prisma.feedbackTicket.groupBy({
    by: ["state"],
    where: { userId },
    _count: { _all: true },
  });
  const stats: FeedbackBadgeStats = { resolved: 0, pending: 0 };
  for (const row of rows) {
    if (row.state === "closed") stats.resolved += row._count._all;
    else if (row.state === "open") stats.pending += row._count._all;
  }
  return stats;
}
