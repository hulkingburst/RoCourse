/**
 * Managed site-update announcements. These are authored here (in code) and
 * broadcast to every signed-in learner — and to guests via the local store — as
 * "update" notifications. Add a new entry at the TOP with a fresh `id` and a
 * fixed `createdAt` timestamp; learners who haven't seen it yet will get a
 * one-time notification. The visible title and body are localized through
 * `notifications.updates.<id>` in `src/i18n/messages/*.json`, with the strings
 * here as the English fallback.
 */
export interface SiteUpdate {
  id: string;
  title: string;
  body?: string | null;
  link?: string | null;
  createdAt: string; // fixed ISO timestamp — controls ordering and dedup.
}

export const SITE_UPDATES: SiteUpdate[] = [
  {
    id: "better-narration",
    title: "Better Narration is Here!",
    body: "Lessons now have a better voice. If a word sounds wrong or anything else is off, tell us with the feedback button.",
    link: "/lessons/welcome",
    createdAt: "2026-12-21T21:35:00.000Z",
  },
  // Cleared 2026-12-01: the five September announcements that used to live here
  // were months old and the owner asked for a clean bell. Their ids are in
  // `RETRACTED_NOTIFICATION_IDS`, so any copy already seeded is unsent for
  // good, and the notification cutoff removes the rest. New updates go at the
  // top with a fresh id.
];
