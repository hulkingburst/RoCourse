/**
 * Retracted notifications: announcements that went out and now have to be
 * unsent, everywhere.
 *
 * A notification is a broadcast, so "remove it" can never mean deleting one
 * row. Every bell that received it holds its own copy — a guest's lives in
 * localStorage, a signed-in learner's in localStorage plus the server backup —
 * and a copy already seeded would come straight back on the next visit. This
 * list is the one place that says "this id was sent, and it should not have
 * been": the client store drops every id here on hydrate and records it as
 * deleted (so no seed, server merge, or badge can re-add it), the notifications
 * API deletes the same keys from the backup for *every* account, and the
 * poll/update registers stop authoring it.
 *
 * Retraction is permanent, not a hide — an id listed here can never be sent
 * again, exactly like a notification a learner deleted by hand. To re-announce
 * the same thing, author it with a fresh id.
 *
 * Unsending is the loud option: it reaches people who already read the entry,
 * and their bell loses something they saw. Reach for it when the notification
 * is wrong, stale, or pointing at something that no longer exists — and check
 * whether the underlying thing (an update, a poll) needs retiring too.
 */
export const RETRACTED_NOTIFICATION_IDS: readonly string[] = [
  // 2026-10-01: the first feature poll asked what to build next, but most of
  // its options — dark mode among them — had already shipped, so the question
  // had stopped meaning anything. The poll itself was withdrawn from
  // `src/lib/polls.ts` in the same change; this unsends the bell entry every
  // learner had already been handed.
  "poll:2026-09-27-next-feature",

  // 2026-12-01: the bell was reset to a clean slate at the owner's request —
  // every notification then in it was months old. The five site updates that
  // used to be authored in `src/lib/updates.ts` are unsent individually as
  // well, so a browser that already has one drops it on the next load even
  // before the cutoff sweep runs.
  "update:2026-09-16-profile-pictures",
  "update:2026-09-07-follows-friends-board",
  "update:2026-09-06-certificates-share-resources",
  "update:2026-09-05-typed-feedback",
  "update:2026-09-03-notifications",
];

/**
 * The bell's clean-slate cutoff. Everything created before this instant was
 * removed on 2026-12-01: the owner asked for all existing notifications to be
 * deleted, and they were old enough that keeping any of them would have meant
 * guessing. This is a permanent cutover, not a rolling retention window —
 * notifications created after it behave normally — and it is enforced in all
 * four places a copy can live: the client store on hydrate, the notifications
 * read, the backup push, and a one-time all-accounts database delete.
 *
 * It deliberately equals the new site poll's `createdAt`: the poll is the
 * first thing the fresh bell is meant to show.
 */
export const NOTIFICATION_CUTOFF_AT = "2026-12-01T22:40:00.000Z";

const CUTOFF_MS = Date.parse(NOTIFICATION_CUTOFF_AT);

/**
 * True when a notification predates the reset and must not be shown or stored.
 * An unparseable timestamp is left alone rather than treated as ancient, so a
 * malformed input cannot delete anything by accident.
 */
export function isNotificationBeforeCutoff(createdAt: string | Date): boolean {
  const at =
    createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
  return Number.isFinite(at) && at < CUTOFF_MS;
}

const RETRACTED = new Set(RETRACTED_NOTIFICATION_IDS);

/** True when a notification id was sent and later withdrawn — never store it. */
export function isRetractedNotification(id: string): boolean {
  return RETRACTED.has(id);
}
