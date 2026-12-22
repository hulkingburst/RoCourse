/**
 * Canonical site configuration. Every canonical link, `og:url`, sitemap entry,
 * robots directive, legacy-domain redirect and handoff target reads from here,
 * so moving the site to another origin is a one-value change:
 * `NEXT_PUBLIC_SITE_URL` (build-time) or `DEFAULT_SITE_URL` below.
 */
export const DEFAULT_SITE_URL = "https://rocourse.dev";

/**
 * The pre-cutover Vercel production host. It is now redirect-only: HTML page
 * requests serve the progress-handoff page on that origin (only that origin can
 * read its localStorage), then send the learner to the canonical site; every
 * other request 301s to the same path and query on the canonical site.
 */
export const LEGACY_SITE_HOST = "ro-course.vercel.app";
export const LEGACY_SITE_ORIGIN = `https://${LEGACY_SITE_HOST}`;

/** The route that reads a legacy origin's localStorage and lands it on the new site. */
export const HANDOFF_PATH = "/handoff";

function normalizeSiteUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the canonical site origin from an env value. A stale value that
 * still points at the retired Vercel host is ignored, so an old dashboard
 * variable can never bring `ro-course.vercel.app` back as canonical.
 */
export function resolveSiteUrl(envValue: string | null | undefined): string {
  const normalized = normalizeSiteUrl(envValue);
  if (!normalized) return DEFAULT_SITE_URL;
  if (new URL(normalized).host.toLowerCase() === LEGACY_SITE_HOST) {
    return DEFAULT_SITE_URL;
  }
  return normalized;
}

export const SITE_URL = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
/** Host (and optional port) of the canonical origin, e.g. `rocourse.dev`. */
export const SITE_HOST = new URL(SITE_URL).host;

export const SITE_NAME = "RoCourse";

export const CONTACT_EMAIL = "rocoursebusiness@gmail.com";

export const CONTACT_X_URL = "https://x.com/Hulkingburst_";
export const CONTACT_X_HANDLE = "@Hulkingburst_";
