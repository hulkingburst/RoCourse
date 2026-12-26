import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { trustedIp } from "@/lib/auth-limiter";
import { isRateLimited, recordRateLimit } from "@/lib/rate-limit";
import { POLLS, isPollRetired } from "@/lib/polls";
import {
  castVote,
  cleanGuestId,
  getTallies,
  resolveVoterKey,
} from "@/lib/poll-votes";
import {
  getResultsUrls,
  pruneRetiredPollNotifications,
  reportClosedPolls,
} from "@/lib/poll-results";
import type { PollTalliesResponse } from "@/lib/polls";
import {
  scheduleNotificationCutoffSweep,
  scheduleNotificationRetractions,
} from "@/lib/notification-sweeps";
import { PRIVATE_JSON_HEADERS } from "@/lib/private-json";
import { isSameOriginRequest } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The close sweep files a GitHub issue from this route the first time anyone
// reads a poll after it ends; the read itself never waits on more than that.
export const maxDuration = 15;

// Anyone can vote — the course has no sign-up wall — so this is the abuse
// surface. Generous enough for a learner changing their mind a few times,
// tight enough to stop automated stuffing.
const LIMIT_PER_IP = 30;
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
const limitKey = (ip: string) => `poll-vote:${ip}`;

/**
 * How often a read may run the poll-close housekeeping.
 *
 * This GET happens once per page load for every visitor, and the housekeeping
 * was two database calls each time: a poll-result sweep and a `deleteMany` that
 * retires closed polls' bell entries (a write, even when it deletes nothing).
 * Both are idempotent and only matter when a poll's window ends, so running
 * them at most once per five minutes per instance loses nothing a learner can
 * see — the tally's own `closed`/`retired` flags are computed from the poll
 * definitions, not from this sweep. They only run while a poll is visible at
 * all (see the gate in `GET`).
 */
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
let lastSweepAt = 0;

/** Tally for every poll, including which option the caller picked. */
export async function GET(request: Request) {
  const now = Date.now();
  // A retired poll has fully closed: no tally is served and no UI can open it.
  // Its id is still sent so a client that already holds the bell entry can
  // drop it; nothing else about the poll leaves the server after this point.
  const visiblePolls = POLLS.filter((poll) => !isPollRetired(poll, now));
  const retiredPollIds = POLLS.filter((poll) => isPollRetired(poll, now)).map(
    (poll) => poll.id
  );

  // With no live poll there is nothing to tally, close or vote on: this GET is
  // only a page-load ping then (the layout calls it once per visitor). Answer
  // from the authored poll list and skip auth, the close sweep and every
  // database call, so each worker isolate no longer repeats deleteMany and
  // findMany work for a poll list that is entirely retired. The response shape
  // is the same as the all-retired answer the tally path produced.
  if (visiblePolls.length === 0) {
    const empty: PollTalliesResponse = { polls: [], retiredPollIds };
    return NextResponse.json(empty, { headers: PRIVATE_JSON_HEADERS });
  }

  // A session is optional here: the auth failure path must not reject guests,
  // so the session is resolved defensively rather than short-circuiting. A
  // guest passes their anonymous id so their own vote is highlighted; a
  // signed-in learner's session takes precedence over it.
  const session = await auth().catch(() => null);
  const guestId = cleanGuestId(new URL(request.url).searchParams.get("guestId"));
  const voterKey = resolveVoterKey(session?.user?.id, guestId);

  // Polls end on a clock and nothing here runs on one, so the poll read is
  // where a close gets noticed: the first read after a poll's window ends files
  // its results issue and retires the notification backup. Both steps are
  // idempotent, and throttling them still notices a close within minutes.
  // Neither is allowed to fail the read the learner actually asked for.
  if (now - lastSweepAt >= SWEEP_INTERVAL_MS) {
    lastSweepAt = now;
    // This GET runs on every page load (while a poll is live), including for
    // guests, so it is the widest net for the one-time notification reset and
    // the retraction unsend. Awaited because a serverless isolate may be
    // frozen as soon as the response goes out.
    await scheduleNotificationCutoffSweep();
    await scheduleNotificationRetractions();
    await reportClosedPolls(now);
    await pruneRetiredPollNotifications(POLLS, now).catch(() => null);
  }

  const resultsUrls = await getResultsUrls(
    visiblePolls.map((poll) => poll.id)
  );
  const polls = await getTallies(visiblePolls, voterKey, now, resultsUrls);
  const body: PollTalliesResponse = { polls, retiredPollIds };
  // The tally carries the caller's own vote, so it is personalized.
  return NextResponse.json(body, { headers: PRIVATE_JSON_HEADERS });
}

/** Cast (or change) a vote. Returns the refreshed tally. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const ip = trustedIp(request.headers);
  if (await isRateLimited(limitKey(ip), LIMIT_PER_IP, LIMIT_WINDOW_MS)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const record = body as { pollId?: unknown; optionId?: unknown; guestId?: unknown };
  if (typeof record.pollId !== "string" || typeof record.optionId !== "string") {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const session = await auth().catch(() => null);
  const voterKey = resolveVoterKey(session?.user?.id, cleanGuestId(record.guestId));
  if (!voterKey) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const result = await castVote(record.pollId, record.optionId, voterKey);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // Only a vote that was actually written counts against the limit, so a
  // rejected payload can't burn a learner's quota.
  await recordRateLimit(limitKey(ip));
  return NextResponse.json({ ok: true, tally: result.tally });
}
