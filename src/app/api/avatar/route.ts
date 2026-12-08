import { isValidAvatar } from "@/lib/avatar";

/**
 * Same-origin proxy for the site's curated avatars.
 *
 * Every profile view used to load its picture straight from api.dicebear.com,
 * which handed the viewer's IP address to a third party. The browser now asks
 * this route instead: it validates the requested option against the same
 * curated list the rest of the app uses, fetches the artwork server-side, and
 * serves it with a long-lived cache header. Nothing about the viewer is sent
 * upstream — the request is the same static image for everyone.
 */

const DICEBEAR_VERSION = "10.x";
const UPSTREAM_TIMEOUT_MS = 8_000;

// Mirrors NEUTRAL_STYLES in src/lib/avatar.ts. Duplicated on purpose so this
// route never accepts a style the app itself would not store.
const NEUTRAL_STYLES = new Set([
  "avataaars-neutral",
  "adventurer-neutral",
  "lorelei-neutral",
  "bottts-neutral",
  "big-ears-neutral",
  "croodles-neutral",
  "notionists-neutral",
  "pixel-art-neutral",
]);

/** Same seed range as SEED_COUNT (avatar_01..avatar_24) in avatar.ts. */
const SEED_RE = /^avatar_(0[1-9]|1[0-9]|2[0-4])$/;

function textResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const style = params.get("style") ?? "";
  const seed = params.get("seed") ?? "";

  // Only the exact curated combinations are proxied. Anything else is a 404
  // with no upstream call, so the route cannot be used as an open image proxy.
  if (!NEUTRAL_STYLES.has(style) || !SEED_RE.test(seed)) {
    return textResponse("Not found", 404);
  }
  if (!isValidAvatar(`${style}:${seed}`)) {
    return textResponse("Not found", 404);
  }

  const upstreamUrl = `https://api.dicebear.com/${DICEBEAR_VERSION}/${style}/svg?seed=${encodeURIComponent(seed)}`;

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      // Plain fetch only: no Node-only APIs and no framework cache binding, so
      // the route behaves the same on the Node and Cloudflare builds. Repeat
      // views are served from the browser/CDN cache below.
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return textResponse("Avatar unavailable", 502);
  }

  if (!upstream.ok) {
    return textResponse("Avatar unavailable", 502);
  }

  const svg = await upstream.text().catch(() => null);
  if (svg === null) {
    return textResponse("Avatar unavailable", 502);
  }

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
