"use client";

import * as React from "react";

import {
  applyHolidayThemeClasses,
  getHolidayThemeSnapshot,
  useHolidayTheme,
} from "@/lib/holiday-theme-store";

/**
 * Keeps the <html> classes in step with the holiday theme store for the whole
 * app. The first paint is already handled by the inline boot script. On mount
 * the saved client snapshot is applied instead of the hook's server-render
 * default, so the boot script's classes are never overwritten (a learner who
 * turned the theme off or dismissed the banner must not see them flash back
 * during hydration). After that, toggles and cross-tab storage changes keep
 * the classes in step.
 */
export function HolidayThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const state = useHolidayTheme();

  React.useLayoutEffect(() => {
    applyHolidayThemeClasses(getHolidayThemeSnapshot());
  }, [state]);

  return <>{children}</>;
}
