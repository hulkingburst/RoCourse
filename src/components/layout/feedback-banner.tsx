"use client";

import * as React from "react";
import { Megaphone, X } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  FEEDBACK_BANNER_ENDS_AT,
  FEEDBACK_BANNER_STORAGE_KEY,
  isFeedbackBannerActive,
} from "@/lib/feedback-banner";

const CHANGE_EVENT = "rocourse:feedback-banner-changed";

// The banner is visible only inside its hardcoded window and until this browser
// dismisses it. The server snapshot is always hidden, so pre-rendered pages
// never carry the banner after the window closes; after hydration the client
// snapshot decides whether to show it. The timer hides the banner on the page
// at the exact end time without a reload. After the window closes the snapshot
// is always hidden.
function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === FEEDBACK_BANNER_STORAGE_KEY) {
      onChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  const remaining = FEEDBACK_BANNER_ENDS_AT - Date.now();
  const timer =
    remaining > 0 ? window.setTimeout(onChange, remaining) : null;
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
    if (timer !== null) window.clearTimeout(timer);
  };
}

function getSnapshot(): boolean {
  if (!isFeedbackBannerActive()) return false;
  try {
    return (
      window.localStorage.getItem(FEEDBACK_BANNER_STORAGE_KEY) !== "1"
    );
  } catch {
    // Storage is blocked, so a dismissal cannot be saved. Do not show a banner
    // that would come back on every page.
    return false;
  }
}

function getServerSnapshot(): boolean {
  return false;
}

function dismiss() {
  try {
    window.localStorage.setItem(FEEDBACK_BANNER_STORAGE_KEY, "1");
  } catch {
    // Nothing to persist; the event below still hides it for this page.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * A slim, dismissible strip at the top of the site. It shows for signed-in and
 * signed-out visitors, in both locales, and disappears on its own when the
 * hardcoded window ends.
 */
export function FeedbackBanner() {
  const t = useTranslations("feedbackBanner");
  const visible = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  if (!visible) return null;

  return (
    <div className="border-b bg-primary/5">
      <div className="mx-auto flex max-w-3xl items-start gap-3 px-4 py-2.5 sm:items-center sm:px-6">
        <Megaphone className="mt-0.5 hidden h-4 w-4 shrink-0 text-primary sm:mt-0 sm:block" />
        <p className="min-w-0 flex-1 text-sm leading-snug">
          <span className="font-semibold">{t("title")}</span>{" "}
          <span className="text-muted-foreground">{t("description")}</span>
        </p>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("dismiss")}
          className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
