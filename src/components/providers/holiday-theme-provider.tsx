"use client";

import * as React from "react";

import {
  applyHolidayThemeClasses,
  getHolidayThemeSnapshot,
  useHolidayTheme,
} from "@/lib/holiday-theme-store";

/**
 * Keeps the `holiday` class on <html> in step with the saved choice. First
 * paint is already handled by the inline boot script. On mount the saved
 * client snapshot is applied instead of the hook's server-render default, so
 * the boot script's class is never overwritten (a learner who turned the
 * visuals off must not see fireworks flash back during hydration). After that,
 * toggles and cross-tab storage changes keep the class in step.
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
