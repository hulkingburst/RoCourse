import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  clearAttempts,
  clientIp,
  isRateLimited,
  limiterIdentity,
  LOGIN_MAX_FAILURES,
  pruneAttempts,
  recordAttempt,
} from "@/lib/auth-limiter";

/**
 * Precomputed cost-12 bcrypt hash used to equalize response timing for unknown
 * emails. Without this, a missing account returns instantly while an existing
 * one waits ~300ms for the compare — a usable email-enumeration oracle.
 */
const DUMMY_HASH =
  "$2b$12$4ZfVaQj0KDbj2o2Cw1GPZOB9JD3SVEEeA0kegsd9fqdfVrC4KhWFC";

/**
 * Auth.js (next-auth v5) configuration.
 *
 * Credentials-only, JWT sessions — no OAuth, no adapter tables. Sign-in
 * records and sessions live in the DB; everything else is JWT.
 */
export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 }, // 30 days
  // Required for credentials sign-in on hosted platforms (Vercel). We only use
  // our own host and credentials (no OAuth redirect flows), so this is safe.
  trustHost: true,
  pages: {
    signIn: "/",
  },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const email = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!email || !password) return null;

        const normalized = email.trim().toLowerCase();
        // The key is a pseudonym: neither the email nor the IP is stored in
        // the attempt table (see src/lib/auth-limiter.ts).
        const key = `login:${limiterIdentity("login", normalized, clientIp(request))}`;

        // Brute-force / credential-stuffing protection (per account + IP).
        if (await isRateLimited(key, LOGIN_MAX_FAILURES)) return null;

        const user = await prisma.user.findUnique({ where: { email: normalized } });

        if (!user) {
          // Equalize timing so the endpoint can't enumerate registered emails.
          await compare(password, DUMMY_HASH);
          await recordAttempt(key);
          await pruneAttempts();
          return null;
        }

        const valid = await compare(password, user.passwordHash);
        if (!valid) {
          await recordAttempt(key);
          await pruneAttempts();
          return null;
        }

        await clearAttempts(key);
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          handle: user.handle,
          avatar: user.avatar,
          title: user.title,
          status: user.status,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) token.id = user.id;
      if (user && user.handle !== undefined) token.handle = user.handle;
      if (user && user.avatar !== undefined) token.avatar = user.avatar;
      if (user && user.title !== undefined) token.title = user.title;
      if (user && user.status !== undefined) token.status = user.status;

      // unstable_update() re-runs this callback with trigger "update" and the
      // payload under `session`. Copy updated profile fields from there so an
      // updated choice shows immediately without a fresh sign-in.
      if (trigger === "update") {
        const updatedUser = (session as { user?: Record<string, unknown> } | undefined)?.user;
        if (updatedUser && "avatar" in updatedUser) {
          token.avatar = (updatedUser.avatar as string | null) ?? null;
        }
        if (updatedUser && "title" in updatedUser) {
          token.title = (updatedUser.title as string | null) ?? null;
        }
        if (updatedUser && "status" in updatedUser) {
          token.status = (updatedUser.status as string | null) ?? null;
        }
      }

      // A JWT can outlive the account it names: deletion removes the row, but
      // the cookie would otherwise stay valid for its full 30 days. One cheap
      // lookup on every use rejects a deleted account and, for sessions created
      // before handles existed, back-fills the handle at the same time.
      if (token.id) {
        const existing = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { id: true, handle: true },
        });
        if (!existing) return null;
        if (!token.handle && existing.handle) token.handle = existing.handle;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.id && session.user) {
        session.user.id = token.id as string;
        if (typeof token.handle === "string") {
          session.user.handle = token.handle;
        }
        if (typeof token.avatar === "string") {
          session.user.avatar = token.avatar;
        } else if (token.avatar === null) {
          session.user.avatar = null;
        }
        if (typeof token.title === "string") {
          session.user.title = token.title;
        } else if (token.title === null) {
          session.user.title = null;
        }
        if (typeof token.status === "string") {
          session.user.status = token.status;
        } else if (token.status === null) {
          session.user.status = null;
        }
      }
      return session;
    },
  },
});
