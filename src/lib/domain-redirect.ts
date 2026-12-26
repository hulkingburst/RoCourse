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
 *   - Crawlers, link-preview bots and other non-browser clients always 301 to
 *     the canonical site even when they accept HTML: they never run the
 *     handoff page, and a 200 noindex page would hide the move from them.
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
  userAgent?: string | null;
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

/**
 * User agents that must be redirected, never shown the handoff page. Search
 * crawlers and link-preview bots do not run the page's JavaScript and would
 * index (or unfurl) the noindex handoff page instead of following a redirect;
 * CLI clients do not render HTML either. A missing or empty user agent is
 * treated the same way, so anything non-browser gets the canonical 301.
 */
const NON_BROWSER_UA =
  /bot|crawler|spider|slurp|archiver|inspectiontool|externalhit|embedly|preview|whatsapp|mediapartners|lighthouse|curl\/|wget\/|python|go-http-client|httpclient|axios\/|node-fetch|undici|postman/i;

function isNonBrowser(userAgent: string | null | undefined): boolean {
  const value = userAgent?.trim();
  return !value || NON_BROWSER_UA.test(value);
}

function isDocumentRequest(info: DomainRequestInfo): boolean {
  const method = (info.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  if (!(info.accept ?? "").toLowerCase().includes("text/html")) return false;
  return !isNonBrowser(info.userAgent);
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
