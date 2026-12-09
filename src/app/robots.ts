import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // Profile pages are reachable by link but must stay out of search engines;
    // settings is a personal page; certificates follow the profile's
    // visibility. None belongs in a crawler's index.
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/u/", "/settings", "/certificate/"] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
