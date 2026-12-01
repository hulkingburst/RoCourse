"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  isNotificationBeforeCutoff,
  isRetractedNotification,
} from "@/lib/notification-retractions";
import type { AppNotification, NotificationType } from "@/lib/notification-types";

const nowIso = () => new Date().toISOString();
const IS_PRODUCTION = process.env.NODE_ENV === "production";

interface NotificationsState {
  /** hydration flag: prevents SSR/client mismatch on first render */
  hydrated: boolean;
  /** Display list, newest first. */
  notifications: AppNotification[];
  /** Set of update ids already surfaced (dedup site updates across sessions). */
  seenUpdateIds: string[];
  /** Set of poll ids already surfaced (dedup feature polls across sessions). */
  seenPollIds: string[];
  /** Set of badge ids whose "earned" notification already fired. */
  earnedBadgeKeys: string[];
  /** Ids that have been pushed to the server backup (idempotency guard). */
  backedUpIds: string[];
  /** Notification ids the user deleted — never re-added by any source. */
  deletedIds: string[];
  /**
   * Badge ids earned during this session, awaiting their celebration popup.
   * Session-scoped only: never persisted (celebration is a one-shot moment, and
   * reload/sync must not replay it). Consumed FIFO by the toast component.
   */
  celebrations: string[];
  /** ISO timestamp of the last local change. */
  lastUpdated: string | null;

  setHydrated: (value: boolean) => void;
  /** Idempotently adds a notification (no-op if `id` already present). */
  addNotification: (
    id: string,
    type: NotificationType,
    title: string,
    opts?: { body?: string | null; link?: string | null }
  ) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  /** Seeds site-update notifications for unseen update entries and records them
   * as seen so they only surface once. */
  seedUpdates: (
    updates: {
      id: string;
      title: string;
      body?: string | null;
      link?: string | null;
      createdAt: string;
    }[]
  ) => void;
  /**
   * Seeds poll notifications for unseen polls and records them as seen so they
   * only surface once. The stored `title` is the poll id: the bell resolves
   * the question and options through the i18n catalog, so the synced data stays
   * locale-independent.
   */
  seedPolls: (polls: { id: string; createdAt: string }[]) => void;
  /** Fires a badge notification if it hasn't been fired before. */
  awardBadge: (
    badgeId: string,
    title: string,
    opts?: { body?: string | null; link?: string | null }
  ) => void;
  /** Merges server (DB backup / feedback) notifications in, dedup by id. */
  mergeServer: (server: AppNotification[]) => void;
  /** Marks ids as backed up so we never re-push them. */
  markBackedUp: (ids: string[]) => void;
  /** Removes a notification (and suppresses it being re-added by any source). */
  removeNotification: (id: string) => void;
  /**
   * Unsends the given notification ids: drops any copy already in the bell and
   * records them as deleted, so nothing can put them back. See
   * `src/lib/notification-retractions.ts` for which ids belong here and why.
   */
  retractNotifications: (ids: readonly string[]) => void;
  /**
   * Drops every notification older than the 2026-12-01 cutoff and records its
   * id as deleted, so a seed, badge award or server merge cannot bring it back.
   * The learner's earned-badge keys and seen lists are left intact.
   */
  purgeBeforeCutoff: () => void;
  /** Queues a badge id for the celebration popup (deduped, FIFO). */
  enqueueCelebration: (badgeId: string) => void;
  /** Dequeues a badge id once its celebration has been shown. */
  removeCelebration: (badgeId: string) => void;
  clearAll: () => void;
}

function upsert(list: AppNotification[], item: AppNotification): AppNotification[] {
  // A retracted id is unsent for good — no seed adds it, ever.
  if (isRetractedNotification(item.id)) return list;
  if (list.some((n) => n.id === item.id)) return list;
  return [item, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function sameItem(a: AppNotification, b: AppNotification): boolean {
  return (
    a.type === b.type &&
    a.title === b.title &&
    a.body === b.body &&
    a.link === b.link &&
    a.createdAt === b.createdAt &&
    a.read === b.read
  );
}

/**
 * The one removal transition shared by retractions and the 2026-12-01 reset:
 * drop the given ids from the bell, record them as permanently deleted (so no
 * seed, badge award or server merge can bring them back), and forget their
 * backup markers so a later push cannot recreate the server row.
 *
 * Returns null when there is nothing to change — an id already missing and
 * already recorded as deleted — so callers can leave the store untouched.
 */
function forgetNotifications(
  state: NotificationsState,
  ids: ReadonlySet<string>
): Partial<NotificationsState> | null {
  const notifications = state.notifications.filter((n) => !ids.has(n.id));
  const newlyDeleted = [...ids].filter((id) => !state.deletedIds.includes(id));
  if (
    notifications.length === state.notifications.length &&
    newlyDeleted.length === 0
  ) {
    return null;
  }
  return {
    notifications,
    deletedIds: Array.from(new Set([...state.deletedIds, ...ids])),
    backedUpIds: state.backedUpIds.filter((id) => !ids.has(id)),
    lastUpdated: nowIso(),
  };
}

/**
 * Merges a server-side notification in. Unlike `upsert`, a server notification
 * REPLACES a local one with the same id — the DB backup is authoritative, and
 * a row can be transitioned server-side (e.g. a `feedback_received` becoming
 * `feedback_closed`) without a new id. Returns the same array reference when
 * nothing changed so callers can skip the update.
 */
function replaceIncoming(
  list: AppNotification[],
  item: AppNotification
): AppNotification[] {
  // The server backup is authoritative for everything except a retraction: an
  // unsent id must not be resurrected by a copy that hasn't been purged yet.
  if (isRetractedNotification(item.id)) return list;
  const index = list.findIndex((n) => n.id === item.id);
  if (index === -1) {
    return [item, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  if (sameItem(list[index], item)) return list;
  const next = [...list];
  next[index] = item;
  return next.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const useNotificationsStore = create<NotificationsState>()(
  persist(
    (set) => ({
      hydrated: false,
      notifications: [],
      seenUpdateIds: [],
      seenPollIds: [],
      earnedBadgeKeys: [],
      backedUpIds: [],
      deletedIds: [],
      celebrations: [],
      lastUpdated: null,

      setHydrated: (value) => set({ hydrated: value }),

      addNotification: (id, type, title, opts) =>
        set((state) => {
          if (state.deletedIds.includes(id)) return state;
          return {
            notifications: upsert(state.notifications, {
              id,
              type,
              title,
              body: opts?.body ?? null,
              link: opts?.link ?? null,
              createdAt: nowIso(),
              read: false,
            }),
            lastUpdated: nowIso(),
          };
        }),

      markRead: (id) =>
        set((state) => ({
          notifications: state.notifications.map((n) =>
            n.id === id && !n.read ? { ...n, read: true } : n
          ),
          lastUpdated: nowIso(),
        })),

      markAllRead: () =>
        set((state) => ({
          notifications: state.notifications.map((n) =>
            n.read ? n : { ...n, read: true }
          ),
          lastUpdated: nowIso(),
        })),

      seedUpdates: (updates) =>
        set((state) => {
          const owned: AppNotification[] = [];
          const previousSeen = new Set(state.seenUpdateIds);
          const deleted = new Set(state.deletedIds);
          for (const update of updates) {
            if (previousSeen.has(update.id)) continue;
            const id = `update:${update.id}`;
            if (deleted.has(id)) continue;
            owned.push({
              id: `update:${update.id}`,
              type: "update",
              title: update.title,
              body: update.body ?? null,
              link: update.link ?? null,
              createdAt: update.createdAt,
              read: false,
            });
          }
          const notifications = owned.reduce(upsert, state.notifications);
          const seenUpdateIds = [
            ...state.seenUpdateIds,
            ...updates.map((u) => u.id),
          ];
          return {
            notifications,
            seenUpdateIds,
            lastUpdated: owned.length > 0 ? nowIso() : state.lastUpdated,
          };
        }),

      seedPolls: (polls) =>
        set((state) => {
          const previousSeen = new Set(state.seenPollIds);
          const deleted = new Set(state.deletedIds);
          const owned: AppNotification[] = [];
          for (const poll of polls) {
            if (previousSeen.has(poll.id)) continue;
            const id = `poll:${poll.id}`;
            if (deleted.has(id)) continue;
            owned.push({
              id,
              type: "poll",
              // The poll id, not the question — localized by the bell UI.
              title: poll.id,
              body: null,
              link: null,
              createdAt: poll.createdAt,
              read: false,
            });
          }
          const notifications = owned.reduce(upsert, state.notifications);
          const seenPollIds = [...state.seenPollIds, ...polls.map((p) => p.id)];
          return {
            notifications,
            seenPollIds,
            lastUpdated: owned.length > 0 ? nowIso() : state.lastUpdated,
          };
        }),

      awardBadge: (badgeId, title, opts) =>
        set((state) => {
          const key = `badge:${badgeId}`;
          if (state.earnedBadgeKeys.includes(badgeId)) return state;
          if (state.deletedIds.includes(key)) {
            // Still record it as awarded so a deleted badge isn't revisited.
            return { earnedBadgeKeys: [...state.earnedBadgeKeys, badgeId] };
          }
          return {
            earnedBadgeKeys: [...state.earnedBadgeKeys, badgeId],
            notifications: upsert(state.notifications, {
              id: key,
              type: "badge",
              title,
              body: opts?.body ?? null,
              link: opts?.link ?? null,
              createdAt: nowIso(),
              read: false,
            }),
            lastUpdated: nowIso(),
          };
        }),

      mergeServer: (server) =>
        set((state) => {
          const deleted = new Set(state.deletedIds);
          const incoming = server.filter(
            (n) => !deleted.has(n.id) && !isNotificationBeforeCutoff(n.createdAt)
          );
          if (incoming.length === 0) return state;
          const notifications = incoming.reduce(replaceIncoming, state.notifications);
          if (notifications === state.notifications) {
            return state;
          }
          // Server-created notifications (e.g. feedback resolutions) are
          // already persisted, so don't round-trip them back on the next push.
          const backedUpIds = Array.from(
            new Set([...state.backedUpIds, ...incoming.map((n) => n.id)])
          );
          return { notifications, backedUpIds, lastUpdated: nowIso() };
        }),

      markBackedUp: (ids) =>
        set((state) => ({
          backedUpIds: Array.from(new Set([...state.backedUpIds, ...ids])),
        })),

      removeNotification: (id) =>
        set((state) => {
          const exists = state.notifications.some((n) => n.id === id);
          if (!exists && state.deletedIds.includes(id)) return state;
          return {
            notifications: state.notifications.filter((n) => n.id !== id),
            // Kept a set, not a log: the poll retire sweep names ids the user
            // may have dismissed by hand already, and re-appending those would
            // grow localStorage for no behavioural gain.
            deletedIds: state.deletedIds.includes(id)
              ? state.deletedIds
              : [...state.deletedIds, id],
            // Pop it from the backup tracker so a later re-push can't resurrect
            // it; the server row is removed by the caller via the API.
            backedUpIds: state.backedUpIds.filter((backedId) => backedId !== id),
            lastUpdated: nowIso(),
          };
        }),

      retractNotifications: (ids) =>
        set((state) => forgetNotifications(state, new Set(ids)) ?? state),

      purgeBeforeCutoff: () =>
        set((state) => {
          const removed = state.notifications.filter((n) => {
            // Dev poll fixtures exist only to exercise voting; keep them
            // usable after the reset instead of purging the smoke tests.
            const keepDevPoll =
              !IS_PRODUCTION && n.id.startsWith("poll:dev-");
            return isNotificationBeforeCutoff(n.createdAt) && !keepDevPoll;
          });
          if (removed.length === 0) return state;
          return (
            forgetNotifications(
              state,
              new Set(removed.map((notification) => notification.id))
            ) ?? state
          );
        }),

      enqueueCelebration: (badgeId) =>
        set((state) => {
          if (state.celebrations.includes(badgeId)) return state;
          return { celebrations: [...state.celebrations, badgeId] };
        }),

      removeCelebration: (badgeId) =>
        set((state) => ({
          celebrations: state.celebrations.filter((id) => id !== badgeId),
        })),

      clearAll: () =>
        set({
          notifications: [],
          seenUpdateIds: [],
          seenPollIds: [],
          earnedBadgeKeys: [],
          backedUpIds: [],
          deletedIds: [],
          celebrations: [],
          lastUpdated: null,
        }),
    }),
    {
      name: "luau-learn:notifications:v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        notifications: state.notifications,
        seenUpdateIds: state.seenUpdateIds,
        seenPollIds: state.seenPollIds,
        earnedBadgeKeys: state.earnedBadgeKeys,
        backedUpIds: state.backedUpIds,
        deletedIds: state.deletedIds,
        lastUpdated: state.lastUpdated,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
    }
  )
);

/** Number of unread notifications. */
export function unreadCount(state: Pick<NotificationsState, "notifications">): number {
  return state.notifications.filter((n) => !n.read).length;
}
