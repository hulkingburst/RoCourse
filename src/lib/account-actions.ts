"use server";

import { revalidateTag } from "next/cache";
import { auth, unstable_update } from "@/lib/auth";
import { MAX_NAME_LENGTH, NAME_CHANGE_INTERVAL_MS } from "@/lib/account";
import { cleanStatus, STATUS_MAX_LENGTH } from "@/lib/status";
import { isValidAvatar } from "@/lib/avatar";
import { isValidTitle } from "@/lib/titles";
import { getUnlockedTitleIds } from "@/lib/title-data";
import { prisma } from "@/lib/prisma";
import {
  renameUserWithLeaderboardName,
  setUserLeaderboardHidden,
} from "@/lib/db/atomic-writes";
import { prohibitedNameReason } from "@/lib/profanity";
import { moderatePublicText } from "@/lib/moderation";

export interface ChangeUsernameResult {
  /** i18n key suffix under the `settings` namespace when the change fails. */
  error?:
    | "unauthorized"
    | "required"
    | "tooLong"
    | "badWord"
    | "email"
    | "site"
    | "same"
    | "cooldown";
  /** ISO timestamp of when the next change is allowed, set with "cooldown". */
  nextChangeAt?: string;
}

/**
 * Changes the signed-in user's username. Mirrors the sign-up name validation
 * (trimmed, ≤40 chars, profanity-checked) and enforces a rolling 7-day
 * cooldown recorded on the user row. The denormalized weekly leaderboard name
 * is kept in sync, and the session token is re-signed so the new name shows
 * immediately without a fresh sign-in.
 */
export async function changeUsername(
  formData: FormData
): Promise<ChangeUsernameResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { error: "required" };
  }
  if (name.length > MAX_NAME_LENGTH) {
    return { error: "tooLong" };
  }
  const nameReason = prohibitedNameReason(name);
  if (nameReason) {
    return { error: nameReason === "badword" ? "badWord" : nameReason };
  }
  if (await moderatePublicText(name)) {
    return { error: "badWord" };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, nameChangedAt: true },
  });
  if (!user) {
    return { error: "unauthorized" };
  }
  if (user.name === name) {
    return { error: "same" };
  }

  if (user.nameChangedAt) {
    const nextAllowed = user.nameChangedAt.getTime() + NAME_CHANGE_INTERVAL_MS;
    if (Date.now() < nextAllowed) {
      return {
        error: "cooldown",
        nextChangeAt: new Date(nextAllowed).toISOString(),
      };
    }
  }

  // One statement, so the user row and the denormalized leaderboard names can
  // never disagree (see src/lib/db/atomic-writes.ts).
  await renameUserWithLeaderboardName(userId, name);

  await unstable_update({ user: { name } });

  return {};
}

export interface SetAvatarResult {
  /** i18n key suffix under the `settings` namespace when the change fails. */
  error?: "unauthorized" | "invalid";
  /** The stored seed (or null when removed) on success. */
  avatar?: string | null;
}

/**
 * Sets or removes the signed-in user's profile picture. Only curated seeds
 * from the allowed list are ever stored — anything else is rejected outright,
 * so the DB can never hold a user-supplied image URL or style. The session
 * token is re-signed so the new picture shows immediately.
 */
export async function setAvatar(
  seed: string | null | undefined
): Promise<SetAvatarResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const next = seed ? (isValidAvatar(seed) ? seed : null) : null;
  if (seed && !next) {
    return { error: "invalid" };
  }

  const result = await prisma.user.updateMany({
    where: { id: userId },
    data: { avatar: next },
  });
  if (result.count === 0) {
    return { error: "unauthorized" };
  }

  await unstable_update({ user: { avatar: next } });

  return { avatar: next };
}

export interface SetTitleResult {
  /** i18n key suffix under the `settings` namespace when the change fails. */
  error?: "unauthorized" | "invalid" | "locked";
  /** The stored title id (or null when removed) on success. */
  title?: string | null;
}

/**
 * Sets or removes the signed-in user's developer title. Only stable ids from
 * the title catalogue are ever stored, and a title can only ever be chosen if
 * the server-side eligibility check says it was earned — the client can never
 * grant itself a title. The session token is re-signed so the new title shows
 * immediately.
 */
export async function setTitle(
  titleId: string | null | undefined
): Promise<SetTitleResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const next = titleId ? (isValidTitle(titleId) ? titleId : null) : null;
  if (titleId && !next) {
    return { error: "invalid" };
  }

  if (next) {
    const unlocked = await getUnlockedTitleIds(userId);
    if (!unlocked.includes(next)) {
      return { error: "locked" };
    }
  }

  const result = await prisma.user.updateMany({
    where: { id: userId },
    data: { title: next },
  });
  if (result.count === 0) {
    return { error: "unauthorized" };
  }

  await unstable_update({ user: { title: next } });

  return { title: next };
}

export interface SetStatusResult {
  /** i18n key suffix under the `profile` namespace when the change fails. */
  error?: "unauthorized" | "tooLong" | "badWord" | "email" | "site";
  /** The stored plain-text status (or null when cleared) on success. */
  status?: string | null;
}

/**
 * Sets or clears the signed-in user's profile status. The value is treated as
 * untrusted plain text: control characters are stripped, surrounding
 * whitespace is trimmed, the length is enforced, and the same moderation gate
 * used for names (profanity / embedded emails / promotion links) is applied —
 * all server-side before anything is stored. Empty or whitespace-only input
 * clears the status. Auth is scoped to the session's own user id, so no one
 * can edit another user's status. The session token is re-signed so the new
 * status shows immediately.
 */
export async function setStatus(
  raw: string | null | undefined
): Promise<SetStatusResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const cleaned = cleanStatus(raw ?? "");
  if (cleaned.length > STATUS_MAX_LENGTH) {
    return { error: "tooLong" };
  }
  if (cleaned.length > 0) {
    const reason = prohibitedNameReason(cleaned);
    if (reason) {
      return { error: reason === "badword" ? "badWord" : reason };
    }
    if (await moderatePublicText(cleaned)) {
      return { error: "badWord" };
    }
  }
  const next = cleaned.length > 0 ? cleaned : null;

  const result = await prisma.user.updateMany({
    where: { id: userId },
    data: { status: next },
  });
  if (result.count === 0) {
    return { error: "unauthorized" };
  }

  await unstable_update({ user: { status: next } });

  return { status: next };
}

export interface SetLeaderboardHiddenResult {
  /** i18n key suffix under the `settings` namespace when the change fails. */
  error?: "unauthorized";
  hidden?: boolean;
}

/**
 * Shows or hides the signed-in learner on the weekly leaderboard. Participation
 * is opt-in, so the column starts true (hidden) and this action stores false
 * when the learner turns it on. The setting lives on the user and is mirrored
 * onto their weekly rows: the shared board filters on that plain column because
 * the Workers data layer cannot filter on a relation, so both have to be
 * written. Hidden learners are also skipped by the weekly-first settlement (see
 * src/lib/weekly-first.ts). The cached board is expired immediately, so a
 * change takes effect on the next request instead of up to a minute later.
 */
export async function setLeaderboardHidden(
  hidden: boolean
): Promise<SetLeaderboardHiddenResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const next = hidden === true;
  // One statement for the user and their weekly rows (see atomic-writes.ts): a
  // half-applied pair would leave the page and the board disagreeing. Rows
  // created later by a sync read the flag straight from the user.
  const saved = await setUserLeaderboardHidden(userId, next);
  if (!saved) {
    return { error: "unauthorized" };
  }

  try {
    // The shared board is cached for a minute; expire it now so a learner who
    // just opted out is gone on the next request, not in a stale copy.
    revalidateTag("leaderboard", { expire: 0 });
  } catch (error) {
    // The choice is stored either way; a failed purge only means the board
    // keeps its cached copy until it refreshes on its own.
    console.error("Failed to revalidate the leaderboard cache", error);
  }

  return { hidden: next };
}

export interface SetPublicProfileResult {
  /** i18n key suffix under the `settings` namespace when the change fails. */
  error?: "unauthorized";
  publicProfile?: boolean;
}

/**
 * Makes the signed-in learner's /u/<handle> page visible to everyone, or
 * private again. The profile is private on every new account (the column
 * defaults to false), so this is a deliberate opt-in and never an automatic
 * publication. The route is dynamic and reads the column on every request, so
 * the change takes effect immediately without a cache purge.
 */
export async function setPublicProfile(
  visible: boolean
): Promise<SetPublicProfileResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }

  const next = visible === true;
  const result = await prisma.user.updateMany({
    where: { id: userId },
    data: { publicProfile: next },
  });
  if (result.count === 0) {
    return { error: "unauthorized" };
  }

  return { publicProfile: next };
}

export interface DeleteAccountResult {
  /** i18n key suffix under the `settings` namespace when deletion fails. */
  error?: "unauthorized" | "confirm";
  deleted?: boolean;
}

/**
 * Permanently deletes the signed-in learner's account and every row that
 * belongs to it. The database relations all cascade from `User` (progress,
 * completions, weekly rows, questions and answers, notifications, feedback
 * tickets and follows), so one delete is enough — and the Neon data layer has
 * no interactive transaction, so this stays a single statement. The typed
 * confirmation is checked server-side as well as in the UI, so the action
 * cannot be triggered by a stray request.
 *
 * The session cookie is cleared by the client after this resolves; a JWT for a
 * deleted user would otherwise remain valid until it expired.
 */
export async function deleteAccount(
  confirmation: string
): Promise<DeleteAccountResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "unauthorized" };
  }
  if (String(confirmation ?? "").trim().toUpperCase() !== "DELETE") {
    return { error: "confirm" };
  }

  // Poll votes are keyed by "user:<id>" rather than a foreign key (guests vote
  // too), so they do not cascade. Remove them first: a failure here leaves the
  // account intact instead of orphaning data behind a deleted account.
  await prisma.pollVote.deleteMany({ where: { voterKey: `user:${userId}` } });

  const result = await prisma.user.deleteMany({ where: { id: userId } });
  if (result.count === 0) {
    return { error: "unauthorized" };
  }

  try {
    // The board is cached for a minute; a deleted learner's rows are gone from
    // the database, so expire the copy rather than leave a ghost for a minute.
    revalidateTag("leaderboard", { expire: 0 });
  } catch (error) {
    console.error("Failed to revalidate the leaderboard cache", error);
  }

  return { deleted: true };
}