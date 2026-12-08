import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // Profile pages are private by default and noindex when public; settings is
    // a personal page; certificates are private by default too. None belongs in
    // a crawler's index.
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/u/", "/settings", "/certificate/"] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
