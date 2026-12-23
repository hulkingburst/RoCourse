"use client";

import * as React from "react";

import {
  applyHolidayThemeClasses,
  useHolidayTheme,
} from "@/lib/holiday-theme-store";

/**
 * Keeps the <html> classes in step with the holiday theme store for the whole
 * app. The first paint is already handled by the inline boot script; this
 * covers hydration, toggles and cross-tab storage changes.
 */
export function HolidayThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const state = useHolidayTheme();

  React.useLayoutEffect(() => {
    applyHolidayThemeClasses(state);
  }, [state]);

  return <>{children}</>;
}
