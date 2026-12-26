import type { Metadata } from "next";
import { routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/site";

export type SeoLocale = (typeof routing.locales)[number];

function resolveLocale(locale: string): SeoLocale {
  return (routing.locales as readonly string[]).includes(locale)
    ? (locale as SeoLocale)
    : routing.defaultLocale;
}

/**
 * Public path of a route in a locale: `/lessons` for English, `/es/lessons`
 * for Spanish, `/` for the English home page and `/es` for the Spanish one.
 */
export function localizedPath(pathname: string, locale: string): string {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const suffix = path === "/" ? "" : path;
  const resolved = resolveLocale(locale);
  if (resolved === routing.defaultLocale) return suffix || "/";
  return `/${resolved}${suffix}`;
}

/**
 * Absolute canonical URL of a route in a locale (`https://rocourse.dev` for
 * the English home page, `https://rocourse.dev/es` for the Spanish one).
 */
export function localizedUrl(pathname: string, locale: string): string {
  const path = localizedPath(pathname, locale);
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/**
 * hreflang map for one route: every locale URL plus `x-default`, which points
 * at the default locale (English).
 */
export function languageAlternates(pathname: string): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const locale of routing.locales) {
    languages[locale] = localizedUrl(pathname, locale);
  }
  languages["x-default"] = localizedUrl(pathname, routing.defaultLocale);
  return languages;
}

/**
 * Canonical and hreflang alternates for one page's metadata. The canonical is
 * always the page's own locale URL, so a Spanish page canonicalizes to
 * `/es/...` and never collapses into the English page.
 */
export function pageAlternates(
  pathname: string,
  locale: string
): NonNullable<Metadata["alternates"]> {
  return {
    canonical: localizedPath(pathname, locale),
    languages: languageAlternates(pathname),
  };
}
