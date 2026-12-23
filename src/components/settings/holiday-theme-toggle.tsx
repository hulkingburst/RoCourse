"use client";

import { Gift } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  setHolidayThemeEnabled,
  useHolidayTheme,
} from "@/lib/holiday-theme-store";
import { cn } from "@/lib/utils";

/**
 * "Holiday theme" setting: a one-click switch for the seasonal red/green
 * accent and banner. The card id is the banner's link target.
 */
export function HolidayThemeToggle() {
  const t = useTranslations("settings");
  const { enabled } = useHolidayTheme();

  return (
    <Card id="holiday-theme" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-primary" />
          {t("holidayTitle")}
        </CardTitle>
        <CardDescription>{t("holidayHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="h-7 w-12 shrink-0 rounded-md border border-border bg-primary"
          />
          <div className="min-w-0">
            <span id="holiday-theme-label" className="block text-sm font-medium">
              {t("holidayToggleLabel")}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {enabled ? t("holidayOn") : t("holidayOff")}
            </span>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby="holiday-theme-label"
          onClick={() => setHolidayThemeEnabled(!enabled)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            enabled ? "border-transparent bg-primary" : "border-input bg-muted"
          )}
        >
          <span
            className={cn(
              "block h-5 w-5 rounded-full bg-white shadow-sm transition-transform",
              enabled ? "translate-x-5" : "translate-x-0.5"
            )}
          />
        </button>
      </CardContent>
    </Card>
  );
}
