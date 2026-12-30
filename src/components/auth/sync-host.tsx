"use client";

import { useSession } from "next-auth/react";
import * as React from "react";

import { useProgressStore } from "@/lib/progress-store";
import {
  applySnapshot,
  cloudIsNewer,
  getCompletions,
  getSnapshot,
  hasAnyProgress,
  mergeSnapshots,
  pullCloud,
  pushCloud,
  waitForHydration,
} from "@/lib/sync";
import type { ProgressSnapshot } from "@/lib/sync-types";
import { AuthDialog } from "@/components/auth/auth-dialog";

/**
 * Owns the lifecycle of cloud sync: pull on sign-in, debounced push on every
 * local change, and a full flush before sign-out. When both the device and the
 * cloud changed, the newer (cloud) snapshot is merged in automatically instead
 * of asking the user to pick one.
 */
export function SyncHost() {
  const { status } = useSession();
  const resolvedRef = React.useRef(false);

  const resolveOnLogin = async () => {
    await waitForHydration();
    const cloud = await pullCloud();
    if (!cloud) return;

    const local = getSnapshot();
    const cloudSnapshot = cloud.progress ?? emptySnapshot();
    const localHasProgress = hasAnyProgress(local);

    // Fresh device (or empty account): pull the cloud state down.
    if (!localHasProgress) {
      applySnapshot(cloudSnapshot, cloud.lastUpdated);
      return;
    }

    // Empty account, progress on this device: push it.
    if (!hasAnyProgress(cloudSnapshot)) {
      await pushCloud(local, getCompletions(local));
      return;
    }

    // Both sides have progress. Always merge — the login path used to push the
    // local store wholesale whenever the cloud was not clearly newer, so a
    // second device with less progress could erase the cloud's lessons and
    // certificates. The newer side wins for counters, and every entry that
    // exists on either side is kept.
    const cloudNewer = cloudIsNewer(cloud, local);
    const merged = cloudNewer
      ? mergeSnapshots(cloudSnapshot, local)
      : mergeSnapshots(local, cloudSnapshot);
    applySnapshot(
      merged,
      laterTimestamp(cloud.lastUpdated, local.lastUpdated)
    );
    // Write the union back so the cloud holds it even when the merged snapshot
    // is byte-identical to the local one (no store change to trigger a push).
    await pushCloud(merged, getCompletions(merged), true);
  };

  // Resolve state on sign-in / sign-out.
  React.useEffect(() => {
    if (status === "loading") return;

    if (status === "authenticated") {
      if (resolvedRef.current) return;
      resolvedRef.current = true;
      void resolveOnLogin();
    } else {
      resolvedRef.current = false;
    }
  }, [status]);

  // Debounced push on local changes while signed in.
  const lastPushRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (status !== "authenticated") return;
    const { subscribe } = useProgressStore;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = subscribe((state, prev) => {
      if (state.lastUpdated === prev.lastUpdated) return;
      if (lastPushRef.current === state.lastUpdated) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        lastPushRef.current = state.lastUpdated;
        const snapshot = getSnapshot();
        // `resetProgress` clears `lastUpdated` as well, so a wipe would lose the
        // newer-cloud check against the very state it must erase and never
        // reach the server. It is an explicit user choice, so push it as one
        // and say so with the reset flag; the server deletes the learner's
        // certificate rows only when that flag is present. Once the wipe has
        // landed the flag is cleared, so later pushes do not claim a reset.
        const reset = state.resetRequested === true;
        void pushCloud(snapshot, getCompletions(snapshot), reset, reset).then(
          (result) => {
            if (reset && result.status === "ok") {
              useProgressStore.setState({ resetRequested: false });
            }
          }
        );
      }, 1500);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [status]);

  return <AuthDialog />;
}

/** The later of two snapshot timestamps, ignoring unparseable values. */
function laterTimestamp(a: string | null, b: string | null): string | null {
  const timeA = a ? Date.parse(a) : Number.NaN;
  const timeB = b ? Date.parse(b) : Number.NaN;
  if (!Number.isFinite(timeA)) return b;
  if (!Number.isFinite(timeB)) return a;
  return timeA >= timeB ? a : b;
}

function emptySnapshot(): ProgressSnapshot {
  return {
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
    streak: 0,
    longestStreak: 0,
    lastStreakDate: null,
    xp: 0,
    weeklyXp: {},
    missedSteps: {},
    notes: {},
    lastUpdated: null,
  };
}
