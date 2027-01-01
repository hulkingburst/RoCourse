import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Analytics } from "@vercel/analytics/react";
import { CloudflareAnalytics } from "@/components/analytics/cloudflare-analytics";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { ReadingComfortProvider } from "@/components/providers/reading-comfort-provider";
import { READING_COMFORT_BOOT_SCRIPT } from "@/lib/reading-comfort";
import { AuthProvider } from "@/components/providers/auth-provider";
import { SyncHost } from "@/components/auth/sync-host";
import { SITE_URL, SITE_NAME } from "@/lib/site";
import { routing } from "@/i18n/routing";
import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "common" });
  const title = t("metadataTitle");
  const description = t("metadataDescription");
  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: title,
      template: t("metadataTitleTemplate"),
    },
    description,
    // Descriptive only: nothing here should suggest an official or endorsed
    // Roblox product. The footer carries the non-affiliation disclaimer.
    keywords: [
      "Luau",
      "Lua",
      "Roblox game development",
      "learn to code",
      "game development",
      "free course",
      "independent course",
    ],
    // Explicit favicon: src/app/icon.png is the current brand mark. Browsers
    // cache /icon.png, so after a logo change a refresh-plus-hard-reload
    // (or a fresh cache) may be needed once — nothing else serves an icon.
    icons: {
      icon: "/icon.png",
    },
    openGraph: {
      type: "website",
      url: SITE_URL,
      siteName: SITE_NAME,
      title,
      description,
      locale: locale === "es" ? "es_ES" : "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable} h-full`}
    >
      <head>
        {/* Applies the saved reading comfort choice before first paint so a
            lesson never flashes at the wrong size or column width on reload. */}
        <script dangerouslySetInnerHTML={{ __html: READING_COMFORT_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <NextIntlClientProvider locale={locale} messages={undefined}>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <ReadingComfortProvider>
              <AuthProvider>
                {children}
                <SyncHost />
              </AuthProvider>
            </ReadingComfortProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
        {process.env.NEXT_PUBLIC_ANALYTICS === "cloudflare" ? (
          <CloudflareAnalytics />
        ) : (
          <Analytics />
        )}
      </body>
    </html>
  );
}
