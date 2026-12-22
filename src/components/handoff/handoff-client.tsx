"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import {
  HANDOFF_TOKEN_RE,
  buildHandoffPayloadFromStorage,
  buildHandoffUrl,
  isHandoffPath,
  mergeAccountWithHandoff,
  mergeHandoffSnapshots,
  safeHandoffDestination,
  validateHandoffPayload,
  type HandoffGuest,
} from "@/lib/handoff";
import { useGuestStore } from "@/lib/guest-store";
import { useProgressStore } from "@/lib/progress-store";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import {
  LEGACY_SITE_HOST,
  SITE_URL,
} from "@/lib/site";
import {
  applySnapshot,
  getCompletions,
  getSnapshot,
  hasAnyProgress,
  pullCloud,
  pushCloud,
  waitForHydration,
} from "@/lib/sync";

/**
 * The progress-handoff page, served on both origins:
 *
 * - On the retired Vercel origin (ro-course.vercel.app) it reads the local
 *   progress keys, posts them to the canonical site's `/api/handoff`, and then
 *   navigates to the canonical site's `/handoff?token=...&to=<same path>`.
 *   Local data is never cleared. On any failure it sends the learner to
 *   https://rocourse.dev/lessons.
 * - On the canonical site it claims the single-use token, merges the payload
 *   into localStorage without lowering or deleting anything, merges against
 *   the account when the learner is signed in (account stays the source of
 *   truth), removes the token from the URL, and continues to the original path.
 */

function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/** The canonical site's origin, except local development keeps the current origin. */
function newSiteOrigin(): string {
  return isLocalHost(window.location.hostname) ? window.location.origin : SITE_URL;
}

function isLegacyHost(hostname: string): boolean {
  return hostname.toLowerCase() === LEGACY_SITE_HOST;
}

/** The old URL the learner opened, preserved for the new site. */
function legacyDestination(): string {
  const pathname = window.location.pathname;
  if (isHandoffPath(pathname)) {
    const to = new URLSearchParams(window.location.search).get("to");
    return safeHandoffDestination(to ?? "/lessons");
  }
  return safeHandoffDestination(`${pathname}${window.location.search}`);
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function runSender(): Promise<void> {
  const origin = newSiteOrigin();
  const destination = legacyDestination();
  const payload = buildHandoffPayloadFromStorage(readStorage);
  // Nothing to carry: go straight to the same page on the new site.
  if (!payload) {
    window.location.replace(`${origin}${destination}`);
    return;
  }
  try {
    const response = await fetch(`${origin}/api/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("handoff create failed");
    const body = (await response.json()) as { token?: unknown };
    if (typeof body.token !== "string" || !HANDOFF_TOKEN_RE.test(body.token)) {
      throw new Error("handoff token missing");
    }
    window.location.replace(buildHandoffUrl(origin, body.token, destination));
  } catch {
    // Do not redirect to the original page and do not wipe the old data:
    // send the learner to the normal lessons page on the new site.
    window.location.replace(`${origin}/lessons`);
  }
}

function applyGuestIdentity(guest: HandoffGuest): void {
  const current = useGuestStore.getState();
  if (current.guestId === guest.guestId) {
    const token = current.token ?? guest.token;
    const name = current.name || guest.name;
    if (token !== current.token || name !== current.name) {
      useGuestStore.setState({ token, name });
    }
    return;
  }
  // Never overwrite an identity the learner already used on the new site.
  if (current.name || current.token) return;
  useGuestStore.setState({
    guestId: guest.guestId,
    token: guest.token,
    name: guest.name,
  });
}

async function runReceiver(authenticated: boolean): Promise<void> {
  const origin = newSiteOrigin();
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  const destination = safeHandoffDestination(params.get("to"));
  if (!token || !HANDOFF_TOKEN_RE.test(token)) {
    window.location.replace(`${origin}/lessons`);
    return;
  }

  try {
    const response = await fetch("/api/handoff/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("handoff claim failed");
    const body = (await response.json()) as { payload?: unknown };
    const checked = validateHandoffPayload(body.payload);
    if (!checked.ok) throw new Error("handoff payload invalid");
    const incoming = checked.payload;

    await waitForHydration();

    if (incoming.progress) {
      const existing = sanitizeSnapshot(getSnapshot());
      const mergedLocal = mergeHandoffSnapshots(existing, incoming.progress);

      if (authenticated) {
        // Server account data stays the source of truth: merge cloud + local
        // with the cloud copy winning ties, then write the union back.
        const cloud = await pullCloud();
        if (!cloud) throw new Error("handoff cloud unavailable");
        const cloudSnapshot = cloud.progress
          ? sanitizeSnapshot(cloud.progress)
          : sanitizeSnapshot({});
        const final = hasAnyProgress(cloudSnapshot)
          ? mergeAccountWithHandoff(cloudSnapshot, mergedLocal)
          : mergedLocal;
        const pushed = await pushCloud(final, getCompletions(final), true);
        if (pushed.status === "error") throw new Error("handoff push failed");
        applySnapshot(final, final.lastUpdated);
      } else {
        applySnapshot(mergedLocal, mergedLocal.lastUpdated);
      }
    }

    if (incoming.guest) applyGuestIdentity(incoming.guest);

    window.location.replace(`${origin}${destination}`);
  } catch {
    window.location.replace(`${origin}/lessons`);
  }
}

export function HandoffClient() {
  const { status } = useSession();
  const startedRef = React.useRef(false);
  const [message, setMessage] = React.useState("Moving your progress…");

  React.useEffect(() => {
    const legacy = isLegacyHost(window.location.hostname);
    if (!legacy && status === "loading") return;
    if (startedRef.current) return;
    startedRef.current = true;

    if (legacy) {
      setMessage("Sending your progress to RoCourse…");
      void runSender();
    } else {
      setMessage("Saving your progress…");
      void runReceiver(status === "authenticated");
    }
  }, [status]);

  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 py-16">
      <div
        role="status"
        aria-live="polite"
        className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center shadow-sm"
      >
        <span
          aria-hidden
          className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground"
        />
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    </main>
  );
}
