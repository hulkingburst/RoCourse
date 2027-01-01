"use client";

import * as React from "react";

import {
  applyReadingComfort,
  getReadingComfortSnapshot,
  useReadingComfort,
} from "@/lib/reading-comfort-store";

/**
 * Keeps the reading comfort attributes on <html> in step with the saved
 * choice. First paint is already handled by the inline boot script. On mount
 * the saved client snapshot is applied instead of the server-render default,
 * and cross-tab storage changes keep the attributes in step.
 */
export function ReadingComfortProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const state = useReadingComfort();

  React.useLayoutEffect(() => {
    applyReadingComfort(getReadingComfortSnapshot());
  }, [state]);

  return <>{children}</>;
}
