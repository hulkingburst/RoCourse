import { NextRequest, NextResponse } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { domainAction } from "@/lib/domain-redirect";

// next-intl resolves the request locale and either rewrites it into the
// `[locale]` segment or redirects (e.g. missing locale prefix).
const intlMiddleware = createIntlMiddleware(routing);

function requestProtocol(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim().toLowerCase();
    if (first === "http" || first === "https") return `${first}:`;
  }
  return request.nextUrl.protocol;
}

export function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const host = request.headers.get("host") ?? url.host;

  // Domain rules first: HTTPS/www normalization for the canonical site, and
  // the redirect-only / handoff behaviour of the retired Vercel host.
  const action = domainAction({
    host,
    pathname: url.pathname,
    search: url.search,
    protocol: requestProtocol(request),
    method: request.method,
    accept: request.headers.get("accept"),
    userAgent: request.headers.get("user-agent"),
  });

  if (action.type === "redirect") {
    return NextResponse.redirect(action.location, 301);
  }

  if (action.type === "handoff") {
    // Serve the tiny handoff page on the legacy origin at the URL the learner
    // opened (the page reads window.location for the destination), because a
    // 301 to the new origin could not read the old origin's localStorage.
    const rewriteUrl = url.clone();
    const destination = action.destination;
    const wantsSpanish =
      destination === "/es" ||
      destination.startsWith("/es/") ||
      destination.startsWith("/es?");
    rewriteUrl.pathname = wantsSpanish ? "/es/handoff" : "/en/handoff";
    rewriteUrl.search = "";
    const response = NextResponse.rewrite(rewriteUrl);
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  // Everything below keeps the previous next-intl behaviour, now that the
  // matcher also lets API and dotted paths through so the domain rules above
  // can see every path on every host.
  if (
    url.pathname.startsWith("/api/") ||
    /\.[^/]+$/.test(url.pathname) ||
    request.headers.get("next-router-prefetch") ||
    request.headers.get("purpose") === "prefetch"
  ) {
    return NextResponse.next();
  }

  return intlMiddleware(request) ?? NextResponse.next();
}

export const config = {
  matcher: [
    {
      /*
       * Match every path except Next's static file buckets, which must be
       * served verbatim (also on the legacy origin so its handoff page can load
       * its JS chunks). API routes and dotted public files are included here
       * and passed through to the intl middleware skip in `proxy` for the
       * canonical host, while the legacy host can 301 them.
       */
      source: "/((?!_next/static|_next/image|_vercel).*)",
    },
  ],
};
