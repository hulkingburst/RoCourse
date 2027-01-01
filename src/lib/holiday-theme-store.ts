"use client";

import * as React from "react";
import {
  DEFAULT_HOLIDAY_THEME,
  HOLIDAY_THEME_CLASS,
  HOLIDAY_THEME_STORAGE_KEY,
  parseHolidayTheme,
  type HolidayThemeState,
} from "@/lib/holiday-theme";

/**
 * Client store for the holiday event visuals setting. The stored raw string is
 * cached so `getSnapshot` returns a stable object between writes, which
 * `useSyncExternalStore` requires.
 */
let cachedRaw: string | null | undefined = undefined;
let cachedState: HolidayThemeState = DEFAULT_HOLIDAY_THEME;
const listeners = new Set<() => void>();
let storageListenerAttached = false;

function readRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(HOLIDAY_THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getClientSnapshot(): HolidayThemeState {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedState = parseHolidayTheme(raw);
  }
  return cachedState;
}

/**
 * Returns the saved state from localStorage right now. The provider uses it on
 * mount so the layout effect applies the same class the boot script set, not
 * the server-render default.
 */
export function getHolidayThemeSnapshot(): HolidayThemeState {
  return getClientSnapshot();
}

function getServerSnapshot(): HolidayThemeState {
  return DEFAULT_HOLIDAY_THEME;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function handleStorage(event: StorageEvent): void {
  if (event.key === null || event.key === HOLIDAY_THEME_STORAGE_KEY) {
    emit();
  }
}

export function subscribeHolidayTheme(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageListenerAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    storageListenerAttached = true;
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Mirrors the state onto <html> so the CSS responds immediately. */
export function applyHolidayThemeClasses(state: HolidayThemeState): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle(HOLIDAY_THEME_CLASS, state.enabled);
}

function writeHolidayTheme(next: HolidayThemeState): void {
  const state: HolidayThemeState = {
    enabled: next.enabled,
  };
  const raw = JSON.stringify(state);
  cachedRaw = raw;
  cachedState = state;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(HOLIDAY_THEME_STORAGE_KEY, raw);
    } catch {
      // Storage can be blocked (private mode or full quota). The in-memory
      // state still updates for this page, and the next visit falls back to
      // the default. Re-read the stored value so the cache key matches what
      // is actually stored; otherwise the next snapshot read sees a mismatch
      // and resets the state to the old stored value.
      cachedRaw = readRaw();
    }
    applyHolidayThemeClasses(state);
  }
  emit();
}

export function setHolidayThemeEnabled(enabled: boolean): void {
  writeHolidayTheme({ enabled });
}

/**
 * Subscribes a component to the holiday visuals setting. During SSR and the
 * hydration pass the server snapshot (the holiday default) is used, so the
 * markup matches the boot script's default; after hydration the stored choice
 * wins.
 */
export function useHolidayTheme(): HolidayThemeState {
  return React.useSyncExternalStore(
    subscribeHolidayTheme,
    getHolidayThemeSnapshot,
    getServerSnapshot
  );
}
