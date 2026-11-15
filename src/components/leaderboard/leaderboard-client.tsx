"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  EyeOff,
  Loader2,
  Pencil,
  Zap,
} from "lucide-react";
import type { LeaderboardRow } from "@/app/api/leaderboard/route";
import { Link } from "@/i18n/navigation";
import { useGuestStore } from "@/lib/guest-store";
import { requestGuestIdentity } from "@/lib/guest-identity-client";
import { GUEST_TOKEN_HEADER } from "@/lib/guest-protocol";
import { useProgressStore } from "@/lib/progress-store";
import { weekKey } from "@/lib/xp";
import { prohibitedNameReason } from "@/lib/profanity";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const RANK_COLORS = [
  "text-yellow-600 bg-yellow-500/10 ring-yellow-500/30",
  "text-slate-400 bg-slate-400/10 ring-slate-400/30",
  "text-amber-700 bg-amber-500/10 ring-amber-500/30",
];

function shiftWeek(week: string, offset: number): string {
  const [y, m, d] = week.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + offset * 7);
  return weekKey(date);
}

export function LeaderboardClient() {
  const t = useTranslations("leaderboard");
  const { status } = useSession();
  const guestName = useGuestStore((state) => state.name);
  const setName = useGuestStore((state) => state.setName);
  const myWeeklyXp = useProgressStore((state) => state.weeklyXp[weekKey(new Date())] ?? 0);

  const currentWeek = React.useMemo(() => weekKey(new Date()), []);
  const [week, setWeek] = React.useState(currentWeek);
  const [view, setView] = React.useState<"everyone" | "friends">("everyone");
  // The friends board needs an account; drop back to the public board the
  // moment the viewer signs out (render-time adjustment, so no 401 lingering
  // from a stale "friends" view queued for fetch).
  const [prevAuthStatus, setPrevAuthStatus] = React.useState(status);
  if (prevAuthStatus !== status) {
    setPrevAuthStatus(status);
    if (status === "unauthenticated") setView("everyone");
  }
  const [data, setData] = React.useState<{
    week: string;
    rows: LeaderboardRow[];
  } | null>(null);
  const [error, setError] = React.useState(false);
  // The signed-in viewer's own opt-out, so the missing "you" row is explained.
  const [viewerOptedOut, setViewerOptedOut] = React.useState(false);
  // The server could not read the board at all (database over quota or down).
  // A separate state from `error` because there is nothing to retry into and
  // the honest message is "temporarily disabled", not "couldn't load".
  const [unavailable, setUnavailable] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const [nameInput, setNameInput] = React.useState(guestName);
  const [editing, setEditing] = React.useState(!guestName);
  const [nameError, setNameError] = React.useState(false);
  // One token refresh per mount at most, so a server that keeps answering
  // "stale" can never turn into a refresh loop.
  const healed = React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;
    // The guest identity is read from the store instead of subscribed to: it is
    // needed once per request, and a token the server refreshes for us comes
    // back through the retry below. Sending it while signed in is harmless —
    // the server marks a guest row only for a caller with no session.
    const { guestId, token } = useGuestStore.getState();
    const params = new URLSearchParams({ week, view });
    if (guestId) params.set("guestId", guestId);
    fetch(`/api/leaderboard?${params.toString()}`, {
      cache: "no-store",
      headers: token ? { [GUEST_TOKEN_HEADER]: token } : undefined,
    })
      .then(async (response) => {
        if (response.status === 503) {
          const body = (await response.json().catch(() => null)) as {
            unavailable?: boolean;
          } | null;
          if (body?.unavailable) return { unavailable: true as const };
        }
        if (!response.ok) throw new Error("Leaderboard request failed");
        return (await response.json()) as {
          rows: LeaderboardRow[];
          guestTokenStale?: boolean;
          viewerOptedOut?: boolean;
        };
      })
      .then(
        async (next) => {
          if (cancelled) return;
          if ("unavailable" in next) {
            setData(null);
            setError(false);
            setUnavailable(true);
            return;
          }
          setData({ week, rows: next.rows });
          setViewerOptedOut(next.viewerOptedOut === true);
          setError(false);
          // The server did not recognise the token we presented, which is what
          // an aged-out one looks like. Ask for a fresh one — only its owner can
          // have an id re-signed — and re-fetch so this learner's own row is
          // still marked. Skipped when there is no name or no XP this week:
          // without either there is no row of ours on the board to mark.
          if (!next.guestTokenStale || healed.current) return;
          const { name } = useGuestStore.getState();
          const weeklyXp = useProgressStore.getState().weeklyXp[currentWeek] ?? 0;
          if (!name || weeklyXp <= 0) return;
          healed.current = true;
          const fresh = await requestGuestIdentity(guestId, token);
          if (fresh && !cancelled) setRetry((count) => count + 1);
        }
      )
      .catch(() => {
        if (cancelled) return;
        setData(null);
        setError(true);
        setUnavailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [week, view, retry, currentWeek]);

  const loading = !error && !unavailable && (data === null || data.week !== week);
  const rows = data?.week === week ? data.rows : [];

  // The server decides the marker (it knows the session and can verify a guest
  // token), so the highlight needs no id comparison here. The session still has
  // to have resolved first, exactly as before: while it is loading, neither
  // viewer kind was marked.
  const isMe = (row: LeaderboardRow) => status !== "loading" && row.you;

  const saveName = () => {
    const name = nameInput.trim();
    if (!name) return;
    if (prohibitedNameReason(name)) {
      setNameError(true);
      return;
    }
    setNameError(false);
    setName(name);
    setEditing(false);
  };

  const weekLabel = (() => {
    const [y, m, d] = week.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  })();

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("thisWeek")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {status === "authenticated" && (
              <div
                role="tablist"
                aria-label={t("title")}
                className="flex items-center gap-1 rounded-full border bg-muted/40 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === "everyone"}
                  onClick={() => setView("everyone")}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    view === "everyone"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t("everyone")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === "friends"}
                  onClick={() => setView("friends")}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    view === "friends"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t("friends")}
                </button>
              </div>
            )}
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setWeek(shiftWeek(week, -1))}
                aria-label={t("prevWeek")}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="w-32 text-center text-sm font-medium sm:w-40">
                {weekLabel}
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setWeek(shiftWeek(week, 1))}
                disabled={week === currentWeek}
                aria-label={t("nextWeek")}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {myWeeklyXp > 0 && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Zap className="h-3.5 w-3.5 text-amber-500" />
            {t("yourXp", { xp: myWeeklyXp })}
          </p>
        )}

        {status === "authenticated" && viewerOptedOut && (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <EyeOff className="h-3.5 w-3.5" />
            {t("optedOut")}
            <Link
              href="/settings"
              className="font-medium text-primary hover:underline"
            >
              {t("optedOutLink")}
            </Link>
          </p>
        )}

        {view === "friends" && (
          <p className="mt-2 text-xs text-muted-foreground">{t("friendsHint")}</p>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("loading")}
          </div>
        ) : unavailable ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <Badge variant="muted">{t("temporarilyDisabled")}</Badge>
            <p className="text-sm text-muted-foreground">{t("unavailableHint")}</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-muted-foreground">{t("error")}</p>
            <Button variant="outline" size="sm" onClick={() => setRetry((r) => r + 1)}>
              {t("retry")}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {view === "friends" ? t("friendsEmpty") : t("empty")}
          </p>
        ) : (
          <ol className="mt-4 space-y-2">
            {rows.map((row, index) => (
              <li
                key={row.id}
                className={cn(
                  "flex items-center gap-3 rounded-lg border px-3 py-2.5",
                  isMe(row) && "border-primary/50 bg-accent/60"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-1",
                    index < 3
                      ? RANK_COLORS[index]
                      : "text-muted-foreground ring-transparent"
                  )}
                >
                  {index < 3 ? (
                    <Crown className="h-4 w-4" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">
                  {row.handle ? (
                    <Link
                      href={`/u/${row.handle}`}
                      className="hover:underline"
                    >
                      {row.name}
                    </Link>
                  ) : (
                    row.name
                  )}
                </span>
                {isMe(row) && (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                    {t("you")}
                  </span>
                )}
                <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  {row.xp}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {status === "unauthenticated" && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">{t("guestNameLabel")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("guestNameHint")}</p>
          {editing ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Input
                value={nameInput}
                onChange={(event) => {
                  setNameInput(event.target.value);
                  setNameError(false);
                }}
                placeholder={t("guestNamePlaceholder")}
                maxLength={24}
                className="max-w-xs"
              />
              <Button onClick={saveName} disabled={!nameInput.trim()}>
                {t("saveName")}
              </Button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span>
                {t("playingAs")} <span className="font-semibold">{guestName}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNameInput(guestName);
                  setEditing(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                {t("editName")}
              </Button>
            </div>
          )}
          {nameError && (
            <p className="mt-2 text-sm text-destructive">{t("guestNameBanned")}</p>
          )}
        </section>
      )}
    </div>
  );
}
