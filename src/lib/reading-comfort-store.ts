"use client";

import * as React from "react";
import {
  DEFAULT_READING_COMFORT,
  READING_COLUMN_WIDTH_ATTR,
  READING_COMFORT_STORAGE_KEY,
  READING_TEXT_SIZE_ATTR,
  parseReadingComfort,
  type ReadingColumnWidth,
  type ReadingComfortState,
  type ReadingTextSize,
} from "@/lib/reading-comfort";

/**
 * Client store for the reading comfort preference. The stored raw string is
 * cached so `getSnapshot` returns a stable object between writes, which
 * `useSyncExternalStore` requires.
 */
let cachedRaw: string | null | undefined = undefined;
let cachedState: ReadingComfortState = DEFAULT_READING_COMFORT;
const listeners = new Set<() => void>();
let storageListenerAttached = false;

function readRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(READING_COMFORT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getClientSnapshot(): ReadingComfortState {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedState = parseReadingComfort(raw);
  }
  return cachedState;
}

/**
 * Returns the saved state from localStorage right now. The provider uses it on
 * mount so the layout effect applies the same attributes the boot script set,
 * not the server-render default.
 */
export function getReadingComfortSnapshot(): ReadingComfortState {
  return getClientSnapshot();
}

function getServerSnapshot(): ReadingComfortState {
  return DEFAULT_READING_COMFORT;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function handleStorage(event: StorageEvent): void {
  if (event.key === null || event.key === READING_COMFORT_STORAGE_KEY) {
    emit();
  }
}

export function subscribeReadingComfort(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageListenerAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    storageListenerAttached = true;
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Mirrors the state onto <html> so the CSS variables respond immediately. */
export function applyReadingComfort(state: ReadingComfortState): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute(READING_TEXT_SIZE_ATTR, state.textSize);
  root.setAttribute(READING_COLUMN_WIDTH_ATTR, state.columnWidth);
}

function writeReadingComfort(next: ReadingComfortState): void {
  const state: ReadingComfortState = {
    textSize: next.textSize,
    columnWidth: next.columnWidth,
  };
  const raw = JSON.stringify(state);
  cachedRaw = raw;
  cachedState = state;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(READING_COMFORT_STORAGE_KEY, raw);
    } catch {
      // Storage can be blocked (private mode or full quota). The in-memory
      // state still updates for this page, and the next visit falls back to
      // the default. Re-read the stored value so the cache key matches what
      // is actually stored; otherwise the next snapshot read sees a mismatch
      // and resets the state to the old stored value.
      cachedRaw = readRaw();
    }
    applyReadingComfort(state);
  }
  emit();
}

export function setReadingTextSize(textSize: ReadingTextSize): void {
  writeReadingComfort({ ...getClientSnapshot(), textSize });
}

export function setReadingColumnWidth(columnWidth: ReadingColumnWidth): void {
  writeReadingComfort({ ...getClientSnapshot(), columnWidth });
}

/**
 * Subscribes a component to the reading comfort preference. During SSR and
 * the hydration pass the server snapshot (today's look) is used, so the
 * markup matches the boot script's default; after hydration the stored choice
 * wins.
 */
export function useReadingComfort(): ReadingComfortState {
  return React.useSyncExternalStore(
    subscribeReadingComfort,
    getReadingComfortSnapshot,
    getServerSnapshot
  );
}
