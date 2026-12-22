import { encode } from "next-auth/jwt";

/**
 * Session transfer for the domain switch.
 *
 * The old host's NextAuth session cookie belongs to the old host, so a
 * signed-in learner arrives on rocourse.dev signed out. The old host's
 * `/api/handoff` route reads its own session server-side and binds the user id
 * to the single-use handoff token (never taken from the client body). When the
 * new site claims that token it mints a normal NextAuth JWT session cookie for
 * the same account on rocourse.dev, using the same secret, cookie name and
 * token fields the credentials sign-in produces.
 */
export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

export interface SessionUserRecord {
  id: string;
  email: string;
  name: string;
  handle?: string | null;
  avatar?: string | null;
  title?: string | null;
  status?: string | null;
}

/** True when the request reached us over HTTPS (proxy header first). */
export function isSecureRequest(request: Request): boolean {
  const forwarded = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded === "https") return true;
  if (forwarded === "http") return false;
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

/** NextAuth's session cookie name for this request's scheme. */
export function sessionCookieName(request: Request): string {
  return isSecureRequest(request)
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";
}

/**
 * Builds the Set-Cookie value for a fresh session on this origin, matching
 * NextAuth's JWT session shape (id + profile fields used by the callbacks in
 * src/lib/auth.ts) and cookie flags.
 */
export async function createSessionCookie(
  request: Request,
  user: SessionUserRecord
): Promise<string> {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is required to create a session cookie");
  }
  const name = sessionCookieName(request);
  const value = await encode({
    token: {
      id: user.id,
      sub: user.id,
      name: user.name,
      email: user.email,
      picture: null,
      handle: user.handle ?? null,
      avatar: user.avatar ?? null,
      title: user.title ?? null,
      status: user.status ?? null,
    },
    secret,
    salt: name,
    maxAge: SESSION_MAX_AGE_S,
  });
  const secure = name.startsWith("__Secure-");
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_S}${
    secure ? "; Secure" : ""
  }`;
}
