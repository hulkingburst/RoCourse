import {
  deleteNotificationsBeforeCutoff,
  syncFeedbackResolutions,
  unsendNotifications,
} from "@/lib/notifications-api";
import { RETRACTED_NOTIFICATION_IDS } from "@/lib/notification-retractions";

/**
 * The background work behind the notification bell.
 *
 * The side effects used to run inside `GET /api/notifications`, which the bell
 * polls: retraction deletes (a shared-token write across every account) and the
 * signed-in user's feedback resolution sync (GitHub API calls). Running those
 * per poll meant a client polling once a minute multiplied both by sixty, for
 * changes that at most happen a few times a day.
 *
 * The Cloudflare build emits no cron handler, so the sweeps are throttled here
 * and scheduled from a read instead of being awaited by it. They must not run
 * on every page-load read either: the bell GET is polled by every signed-in
 * visitor and `/api/polls` is fetched once per page load for every visitor.
 * So the global cleanup (cutoff delete, retraction delete) is scheduled only
 * from the poll route while a poll is live, and the feedback sync is scheduled
 * from the bell GET only when that read sees an open ticket for the learner.
 * The read paths already filter retracted ids and rows before the cutoff, so
 * correctness never depends on a sweep having run. Each sweep is idempotent,
 * so an instance that misses its turn (or two instances sweeping at once)
 * cannot corrupt anything — the next due request picks the work up.
 */

/** How often each sweep may run. */
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

/** Cap on the per-user throttle map so a long-lived instance stays bounded. */
const MAX_TRACKED_USERS = 500;

let retractionRunAt = 0;
let retractionRunning = false;
const feedbackRunAt = new Map<string, number>();
/** One reset deletion per server instance; a failure retries on the next read. */
let cutoffSwept = false;
let cutoffPromise: Promise<void> | null = null;

/**
 * Deletes every notification row from before the 2026-12-01 reset. This is a
 * one-time cutover, not a recurring sweep, so it runs at most once per server
 * instance; the read path filters the same rows in the meantime, which is what
 * makes the bell clean even before this lands. A failed attempt is retried on
 * the next read rather than being remembered as done.
 */
export function scheduleNotificationCutoffSweep(): Promise<void> {
  if (cutoffSwept) return Promise.resolve();
  if (cutoffPromise) return cutoffPromise;
  const run = deleteNotificationsBeforeCutoff()
    .then(() => {
      cutoffSwept = true;
    })
    .catch(() => undefined)
    .finally(() => {
      cutoffPromise = null;
    });
  cutoffPromise = run;
  return run;
}

/**
 * Deletes retracted notification ids from every account's backup. Keyed
 * across accounts, so one run serves every learner; throttled per instance
 * and scheduled only while a poll is live. Never rejects.
 */
export function scheduleNotificationRetractions(
  now: number = Date.now()
): Promise<void> {
  if (
    retractionRunning ||
    RETRACTED_NOTIFICATION_IDS.length === 0 ||
    now - retractionRunAt < SWEEP_INTERVAL_MS
  ) {
    return Promise.resolve();
  }
  retractionRunAt = now;
  retractionRunning = true;
  return unsendNotifications(RETRACTED_NOTIFICATION_IDS)
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      retractionRunning = false;
    });
}

/**
 * Checks this learner's open feedback tickets against GitHub. Only scheduled
 * when the bell read saw an open ticket (the only kind that can resolve), so
 * accounts with no tickets, and accounts whose tickets are all closed, do no
 * sweep query at all. Throttled per user and instance; never rejects.
 */
export function scheduleFeedbackSync(
  userId: string,
  now: number = Date.now()
): void {
  const lastForUser = feedbackRunAt.get(userId) ?? 0;
  if (now - lastForUser < SWEEP_INTERVAL_MS) return;
  if (feedbackRunAt.size >= MAX_TRACKED_USERS) feedbackRunAt.clear();
  feedbackRunAt.set(userId, now);
  void syncFeedbackResolutions(userId).catch(() => null);
}
