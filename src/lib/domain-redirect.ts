import {
  HANDOFF_PATH,
  LEGACY_SITE_HOST,
  SITE_URL,
} from "@/lib/site";

/**
 * Domain-level routing rules, kept pure so the proxy and the tests share one
 * source of truth:
 *
 * - Canonical host (`rocourse.dev`) over plain HTTP 301s to HTTPS.
 * - `www.rocourse.dev` 301s to `https://rocourse.dev` with the same path and
 *   query.
 * - The retired Vercel host (`ro-course.vercel.app`) is redirect-only:
 *   - Non-document requests (API calls, crawlers, assets) all 301 to the
 *     canonical site with the same path and query.
 *   - Browser page navigations serve the small handoff page on the legacy
 *     origin, because only that origin can read its localStorage. The page
 *     sends the progress to the new site and then navigates to the canonical
 *     site with the same path and query.
 *   - `/handoff` itself is always served (never 301'd).
 *   - `POST /api/handoff` is served on the legacy origin too, so the handoff
 *     page can post same-origin and the route can read the old host's NextAuth
 *     session cookie server-side to bind the account to the one-time token.
 *     `/api/handoff/claim` stays canonical-only (301).
 */

export interface DomainRequestInfo {
  host: string;
  pathname: string;
  search: string;
  /** Request scheme, e.g. `https:` or `http:` (no trailing colon also accepted). */
  protocol: string;
  method?: string;
  accept?: string | null;
}

export type DomainAction =
  | { type: "redirect"; status: 301; location: string }
  | { type: "handoff"; destination: string }
  | { type: "pass" };

export interface DomainConfig {
  siteUrl: string;
  legacyHost: string;
  handoffPath: string;
}

export const DEFAULT_DOMAIN_CONFIG: DomainConfig = {
  siteUrl: SITE_URL,
  legacyHost: LEGACY_SITE_HOST,
  handoffPath: HANDOFF_PATH,
};

function bareHost(host: string): string {
  return host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

function bareProtocol(protocol: string): string {
  const value = protocol.trim().toLowerCase();
  return value.endsWith(":") ? value.slice(0, -1) : value;
}

function isDocumentRequest(info: DomainRequestInfo): boolean {
  const method = (info.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  return (info.accept ?? "").toLowerCase().includes("text/html");
}

/**
 * Returns the action for a request based only on its host, path, query and
 * scheme. Unrelated hosts (localhost, workers.dev, preview deployments) pass
 * through untouched.
 */
export function domainAction(
  info: DomainRequestInfo,
  config: DomainConfig = DEFAULT_DOMAIN_CONFIG
): DomainAction {
  const site = new URL(config.siteUrl);
  const siteHost = bareHost(site.host);
  const siteOrigin = `${site.protocol}//${site.host}`;
  const host = bareHost(info.host);
  const protocol = bareProtocol(info.protocol);
  const pathAndQuery = `${info.pathname}${info.search}`;

  if (host === siteHost) {
    // Force HTTPS only when the canonical site itself is HTTPS, so a local
    // preview configured as http://localhost is not redirected to a dead TLS.
    if (site.protocol === "https:" && protocol === "http") {
      return {
        type: "redirect",
        status: 301,
        location: `https://${site.host}${pathAndQuery}`,
      };
    }
    return { type: "pass" };
  }

  if (site.protocol === "https:" && host === `www.${siteHost}`) {
    return { type: "redirect", status: 301, location: `${siteOrigin}${pathAndQuery}` };
  }

  if (host === bareHost(config.legacyHost)) {
    if (info.pathname === "/api/handoff") {
      return { type: "pass" };
    }
    if (
      info.pathname === config.handoffPath ||
      info.pathname === `${config.handoffPath}/`
    ) {
      return { type: "handoff", destination: "/lessons" };
    }
    if (isDocumentRequest(info)) {
      return { type: "handoff", destination: pathAndQuery };
    }
    return {
      type: "redirect",
      status: 301,
      location: `${siteOrigin}${pathAndQuery}`,
    };
  }

  return { type: "pass" };
}

/**
 * The canonical redirect map for the legacy host, independent of request
 * method: every path except the handoff route and the handoff create endpoint
 * maps to the same path and query on the canonical site with a 301. Those two
 * paths return null (they are served, not redirected).
 */
export function legacyRedirectMap(
  pathname: string,
  search = "",
  config: DomainConfig = DEFAULT_DOMAIN_CONFIG
): string | null {
  if (
    pathname === config.handoffPath ||
    pathname === `${config.handoffPath}/` ||
    pathname === "/api/handoff"
  ) {
    return null;
  }
  const site = new URL(config.siteUrl);
  return `${site.protocol}//${site.host}${pathname}${search}`;
}
