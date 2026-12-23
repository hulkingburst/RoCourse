"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  dismissHolidayBanner,
  useHolidayTheme,
} from "@/lib/holiday-theme-store";

/**
 * Seasonal banner shown at the top of the main column while the holiday theme
 * is on and the learner has not dismissed it. The whole message links to the
 * Holiday theme setting; the close button hides it for good. Both the banner
 * and the trim use the same soft red/green and red/white gradient stripes as
 * the primary accents, with a single candy-cane trim along the top edge.
 */
export function HolidayBanner() {
  const t = useTranslations("holiday");
  const { enabled, bannerDismissed } = useHolidayTheme();

  if (!enabled || bannerDismissed) return null;

  return (
    <div
      className="holiday-banner relative isolate w-full text-white"
      role="region"
      aria-label={t("bannerLabel")}
    >
      <span
        aria-hidden="true"
        className="holiday-candy absolute inset-x-0 top-0 h-1.5"
      />
      <div className="relative flex items-center gap-2 bg-primary px-3 py-2.5 sm:px-4">
        <Link
          href="/settings#holiday-theme"
          className="min-w-0 flex-1 rounded-sm text-center text-[13px] font-semibold leading-snug underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-sm"
        >
          {t("bannerMessage")}
        </Link>
        <button
          type="button"
          onClick={dismissHolidayBanner}
          aria-label={t("dismissBanner")}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-black/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
