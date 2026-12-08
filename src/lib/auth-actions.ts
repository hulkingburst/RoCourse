"use server";

import { headers } from "next/headers";
import { hash } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  isRateLimited,
  pruneAttempts,
  recordAttempt,
  SIGNUP_MAX_ATTEMPTS,
  trustedIp,
} from "@/lib/auth-limiter";
import { generateUniqueHandle } from "@/lib/users";
import { prohibitedNameReason } from "@/lib/profanity";
import { moderatePublicText } from "@/lib/moderation";
import { TERMS_VERSION } from "@/lib/legal-version";

export interface CreateAccountResult {
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Requires at least one number (\p{N}), punctuation (\p{P}), or symbol (\p{S}),
// so a password can't be letters alone.
const PASSWORD_STRENGTH_RE = /[\p{N}\p{P}\p{S}]/u;

/**
 * Creates a new account. Password is hashed server-side; the caller then signs
 * the user in with the credentials provider.
 */
export async function createAccount(
  _prevState: CreateAccountResult,
  formData: FormData
): Promise<CreateAccountResult> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const agree = formData.get("agree");

  // Rate-limit sign-ups per IP before doing any bcrypt work, so the endpoint
  // can't be used to exhaust CPU with cost-12 hashes or to spam accounts.
  const headerList = await headers();
  const key = `signup:${trustedIp(headerList)}`;
  if (await isRateLimited(key, SIGNUP_MAX_ATTEMPTS)) {
    return { error: "Too many sign-up attempts. Please try again later." };
  }
  await recordAttempt(key);
  await pruneAttempts();

  if (!name || !email || !password) {
    return { error: "All fields are required." };
  }
  if (name.length > 40) {
    return { error: "Name must be 40 characters or fewer." };
  }
  const nameReason = prohibitedNameReason(name);
  if (nameReason === "email") {
    return { error: "That name looks like an email address. Please choose another." };
  }
  if (nameReason === "site") {
    return { error: "That name looks like a website. Please choose another." };
  }
  if (nameReason === "badword") {
    return { error: "That name isn't allowed. Please choose another." };
  }
  if (await moderatePublicText(name)) {
    return { error: "That name isn't allowed. Please choose another." };
  }
  if (!EMAIL_RE.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }
  if (!PASSWORD_STRENGTH_RE.test(password)) {
    return { error: "Password must include a number or a symbol." };
  }
  if (password !== confirm) {
    return { error: "Passwords do not match." };
  }
  if (!agree) {
    return {
      error:
        "You must be at least 13 years old and agree to the Terms of Service and Privacy Policy to create an account."
    };
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return {
      error:
        "Could not create an account with those details. If you already have an account, sign in instead.",
    };
  }

  const passwordHash = await hash(password, 12);

  // Handle generation races under concurrency (two users, same name, same
  // handle). Retry on unique-constraint collisions and surface friendly
  // errors instead of a bare 500.
  for (let attempt = 0; attempt < 3; attempt++) {
    const handle = await generateUniqueHandle(name);
    try {
      await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          handle,
          termsAcceptedAt: new Date(),
          termsVersion: TERMS_VERSION,
        },
      });
      return {};
    } catch (err) {
      const isDuplicate =
        err instanceof Error &&
        "code" in err &&
        (err as { code?: string }).code === "P2002";
      if (!isDuplicate) {
        return { error: "Something went wrong creating your account. Please try again." };
      }
      // If the email collided, the existence check above lost a race.
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return {
          error:
            "Could not create an account with those details. If you already have an account, sign in instead.",
        };
      }
      // Otherwise the handle collided; loop and regenerate it.
    }
  }
  return { error: "Could not create an account. Please try again." };
}
