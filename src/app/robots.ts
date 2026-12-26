import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // Profile pages and the leaderboard are reachable by link but must stay out
    // of search engines; settings is a personal page; certificates follow the
    // profile's visibility. None belongs in a crawler's index. Each path is
    // listed for both locales because English lives at the root and Spanish
    // under /es. API routes are not pages.
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/u/",
          "/es/u/",
          "/settings",
          "/es/settings",
          "/certificate",
          "/es/certificate",
          "/certificate/",
          "/es/certificate/",
          "/leaderboard",
          "/es/leaderboard",
          "/profile",
          "/es/profile",
          "/submit",
          "/es/submit",
          "/search",
          "/es/search",
          "/handoff",
          "/es/handoff",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
