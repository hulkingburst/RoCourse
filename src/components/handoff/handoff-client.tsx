"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import {
  HANDOFF_TOKEN_RE,
  buildHandoffPayloadFromStorage,
  buildHandoffUrl,
  isHandoffPath,
  mergeAccountWithHandoff,
  mergeHandoffSnapshots,
  safeHandoffDestination,
  snapshotHasProgress,
  validateHandoffPayload,
  type HandoffGuest,
  type HandoffPayload,
} from "@/lib/handoff";
import { useGuestStore } from "@/lib/guest-store";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import { LEGACY_SITE_HOST, SITE_URL } from "@/lib/site";
import {
  applySnapshot,
  getCompletions,
  getSnapshot,
  pullCloud,
  pushCloud,
  waitForHydration,
} from "@/lib/sync";

/**
 * The progress-handoff page, served on both origins:
 *
 * - On the retired Vercel origin (ro-course.vercel.app) it reads the local
 *   progress keys and posts them SAME-ORIGIN to `/api/handoff`. That route
 *   runs on the old host and can read the old host's NextAuth session cookie
 *   server-side, binding the account id to the single-use token when the
 *   learner is signed in. The page then navigates to the canonical site's
 *   `/handoff?token=...&to=<same path>`. Local data is never cleared. A
 *   cross-origin fallback to the canonical API covers a half-deployed old host.
 * - On the canonical site it claims the single-use token, merges the payload
 *   into localStorage without lowering or deleting anything, merges against
 *   the account when the learner is signed in (account stays the source of
 *   truth), and continues to the original path. If the token was bound to an
 *   account, the claim response also carries a fresh session cookie for this
 *   origin, so the learner is signed in here and SyncHost pulls cloud progress.
 * - If creating or claiming fails, the page shows an explanation and a
 *   "Go to lessons" link instead of silently dumping the learner on an empty
 *   page. Old-host localStorage is left untouched.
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

async function postCreate(
  url: string,
  payload: HandoffPayload,
  credentials: RequestCredentials
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials,
    cache: "no-store",
  });
}

/**
 * Creates a handoff token. Always posts at least an empty progress object so a
 * signed-in learner with empty localStorage still gets a token (the old host's
 * server route reads the session and binds the account; the new page then
 * signs them in and pulls cloud progress). Returns null when there is nothing
 * to carry and nobody signed in.
 */
async function createHandoffToken(
  payload: HandoffPayload | null,
  origin: string
): Promise<string | null> {
  const body: HandoffPayload = payload ?? { progress: sanitizeSnapshot({}) };
  let response: Response | null = null;
  try {
    // Primary path: the old host's own API reads its HttpOnly session cookie.
    response = await postCreate("/api/handoff", body, "same-origin");
  } catch {
    response = null;
  }
  if (!response || !response.ok) {
    // Fallback: canonical API with CORS (no credentials needed; guest data).
    response = await postCreate(`${origin}/api/handoff`, body, "omit");
  }
  if (!response.ok) throw new Error("handoff create failed");
  const parsed = (await response.json()) as { token?: unknown; empty?: unknown };
  if (parsed.token === null && parsed.empty === true) return null;
  if (typeof parsed.token !== "string" || !HANDOFF_TOKEN_RE.test(parsed.token)) {
    throw new Error("handoff token missing");
  }
  return parsed.token;
}

function applyGuestIdentity(guest: HandoffGuest): void {
  const current = useGuestStore.getState();
  if (current.guestId === guest.guestId) {
    const token = current.token ?? guest.token;
    if (token !== current.token) {
      useGuestStore.setState({ token });
    }
    if (!current.name && guest.name) {
      current.setName(guest.name);
    }
    return;
  }
  // Never overwrite an identity the learner already used on the new site.
  if (current.name || current.token) return;
  useGuestStore.setState({ guestId: guest.guestId, token: guest.token });
  if (guest.name) useGuestStore.getState().setName(guest.name);
}

type Phase = "working" | "sender-error" | "receiver-error";

export function HandoffClient() {
  const t = useTranslations("handoff");
  const { status } = useSession();
  const [phase, setPhase] = React.useState<Phase>("working");
  const [mode, setMode] = React.useState<"sender" | "receiver" | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const lastRunRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const legacy = isLegacyHost(window.location.hostname);
    if (!legacy && status === "loading") return;
    const key = `${legacy ? "sender" : "receiver"}:${attempt}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;

    const origin = newSiteOrigin();
    const destination = legacyDestination();
    setPhase("working");

    if (legacy) {
      setMode("sender");
      void (async () => {
        try {
          const payload = buildHandoffPayloadFromStorage(readStorage);
          const token = await createHandoffToken(payload, origin);
          if (!token) {
            // Nothing stored and no old-host session: normal navigation.
            window.location.replace(`${origin}${destination}`);
            return;
          }
          window.location.replace(buildHandoffUrl(origin, token, destination));
        } catch {
          setPhase("sender-error");
        }
      })();
      return;
    }

    setMode("receiver");
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const token = params.get("token");
        if (!token || !HANDOFF_TOKEN_RE.test(token)) {
          throw new Error("handoff token missing");
        }
        const response = await fetch("/api/handoff/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("handoff claim failed");
        const body = (await response.json()) as {
          payload?: unknown;
          signedIn?: unknown;
        };
        const checked = validateHandoffPayload(body.payload);
        if (!checked.ok) throw new Error("handoff payload invalid");
        const incoming = checked.payload;
        const sessionTransferred = body.signedIn === true;

        await waitForHydration();
        const existing = sanitizeSnapshot(getSnapshot());
        const incomingHasProgress = incoming.progress
          ? snapshotHasProgress(incoming.progress)
          : false;
        const mergedLocal =
          incomingHasProgress && incoming.progress
            ? mergeHandoffSnapshots(existing, incoming.progress)
            : existing;

        let next: ReturnType<typeof sanitizeSnapshot> | null = null;
        if (sessionTransferred || status === "authenticated") {
          // Signed in on this origin (just transferred, or already signed in):
          // pull cloud, merge without loss, write the union back, then apply.
          const cloud = await pullCloud();
          if (cloud) {
            const cloudSnapshot = cloud.progress
              ? sanitizeSnapshot(cloud.progress)
              : sanitizeSnapshot({});
            if (snapshotHasProgress(cloudSnapshot)) {
              next = mergeAccountWithHandoff(cloudSnapshot, mergedLocal);
            } else if (snapshotHasProgress(mergedLocal)) {
              next = mergedLocal;
            }
            if (next) {
              // A push failure must not lose the local result; SyncHost retries
              // after the full navigation once the session is active.
              await pushCloud(next, getCompletions(next), true);
              applySnapshot(next, next.lastUpdated);
            }
          } else if (snapshotHasProgress(mergedLocal)) {
            // Cloud pull failed after a successful session transfer: keep the
            // merged local data; the destination page retries the cloud pull.
            next = mergedLocal;
            applySnapshot(next, next.lastUpdated);
          }
        } else if (snapshotHasProgress(mergedLocal)) {
          next = mergedLocal;
          applySnapshot(next, next.lastUpdated);
        }

        if (next) {
          const stored = sanitizeSnapshot(getSnapshot());
          if (!snapshotHasProgress(stored)) {
            throw new Error("handoff apply failed");
          }
        }
        if (incoming.guest) applyGuestIdentity(incoming.guest);
        window.location.replace(`${origin}${destination}`);
      } catch {
        setPhase("receiver-error");
      }
    })();
  }, [attempt, status]);

  if (phase === "sender-error" || phase === "receiver-error") {
    return (
      <main className="flex min-h-[60vh] items-center justify-center px-4 py-16">
        <div
          role="alert"
          className="flex w-full max-w-md flex-col items-start gap-3 rounded-xl border border-border bg-card p-6 text-left shadow-sm"
        >
          <h1 className="text-base font-semibold">{t("errorTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("errorBody")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {phase === "sender-error" ? (
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
              >
                {t("retry")}
              </button>
            ) : null}
            <a
              href={`${newSiteOrigin()}/lessons`}
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t("goToLessons")}
            </a>
          </div>
        </div>
      </main>
    );
  }

  const message =
    mode === "sender"
      ? t("sending")
      : mode === "receiver"
        ? t("saving")
        : t("moving");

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
