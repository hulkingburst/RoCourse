// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));

import { FeedbackBanner } from "@/components/layout/feedback-banner";
import {
  FEEDBACK_BANNER_ENDS_AT,
  FEEDBACK_BANNER_STORAGE_KEY,
  isFeedbackBannerActive,
} from "@/lib/feedback-banner";

const BEFORE_END = new Date("2027-01-02T12:00:00Z");
const AT_END = new Date(FEEDBACK_BANNER_ENDS_AT);

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8").replace(
    /\r\n/g,
    "\n"
  );
}

describe("Feedback banner window", () => {
  it("ends at 2027-01-02 19:05 America/New_York (00:05 UTC on Jan 3)", () => {
    expect(FEEDBACK_BANNER_ENDS_AT).toBe(Date.parse("2027-01-03T00:05:00Z"));
    expect(isFeedbackBannerActive(FEEDBACK_BANNER_ENDS_AT - 1)).toBe(true);
    expect(isFeedbackBannerActive(FEEDBACK_BANNER_ENDS_AT)).toBe(false);
    expect(
      isFeedbackBannerActive(FEEDBACK_BANNER_ENDS_AT + 24 * 60 * 60 * 1000)
    ).toBe(false);
  });

  it("has English and Spanish copy in both message catalogs", () => {
    for (const [locale, expected] of [
      ["en", { title: "Feedback is back up", dismiss: "Dismiss feedback banner" }],
      [
        "es",
        {
          title: "Los comentarios funcionan de nuevo",
          dismiss: "Cerrar aviso de comentarios",
        },
      ],
    ] as const) {
      const messages = JSON.parse(
        readRepoFile(`src/i18n/messages/${locale}.json`)
      ) as { feedbackBanner?: Record<string, string> };
      expect(messages.feedbackBanner?.title).toBe(expected.title);
      expect(messages.feedbackBanner?.dismiss).toBe(expected.dismiss);
      expect(messages.feedbackBanner?.description.length).toBeGreaterThan(10);
    }
  });

  it("mounts at the top of the shell and on the handoff page", () => {
    const shell = readRepoFile("src/components/layout/app-shell.tsx");
    const banner = shell.indexOf("<FeedbackBanner />");
    expect(banner).toBeGreaterThan(-1);
    expect(banner).toBeLessThan(shell.indexOf("<SiteHeader"));
    expect(banner).toBeLessThan(shell.indexOf("<main"));

    const handoff = readRepoFile(
      "src/app/[locale]/handoff/page.tsx"
    );
    expect(handoff).toContain("<FeedbackBanner />");
  });
});

describe("FeedbackBanner component", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(BEFORE_END);
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function render(): Promise<void> {
    await act(async () => {
      root.render(React.createElement(FeedbackBanner));
    });
  }

  function closeButton(): HTMLButtonElement | null {
    return container.querySelector("button");
  }

  it("shows the banner before the end time and dismisses it for good", async () => {
    await render();

    expect(container.textContent).toContain("feedbackBanner.title");
    expect(container.textContent).toContain("feedbackBanner.description");
    const button = closeButton();
    expect(button).not.toBeNull();
    expect(button!.getAttribute("aria-label")).toBe("feedbackBanner.dismiss");

    await act(async () => {
      button!.click();
    });

    expect(localStorage.getItem(FEEDBACK_BANNER_STORAGE_KEY)).toBe("1");
    expect(closeButton()).toBeNull();

    // Reloading the page keeps the banner dismissed.
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await render();
    expect(container.textContent).toBe("");
  });

  it("does not show when this browser already dismissed it", async () => {
    localStorage.setItem(FEEDBACK_BANNER_STORAGE_KEY, "1");
    await render();
    expect(container.textContent).toBe("");
  });

  it("does not show at or after the end time", async () => {
    vi.setSystemTime(AT_END);
    await render();
    expect(container.textContent).toBe("");
  });

  it("hides itself at the end time while the page stays open", async () => {
    vi.setSystemTime(new Date(FEEDBACK_BANNER_ENDS_AT - 10_000));
    await render();
    expect(container.textContent).toContain("feedbackBanner.title");

    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });

    expect(container.textContent).toBe("");
    expect(localStorage.getItem(FEEDBACK_BANNER_STORAGE_KEY)).toBeNull();
  });

  it("never comes back on a later visit", async () => {
    vi.setSystemTime(new Date(FEEDBACK_BANNER_ENDS_AT + 86_400_000));
    await render();
    expect(container.textContent).toBe("");
    expect(closeButton()).toBeNull();
  });
});

describe("New Year holiday theme is removed", () => {
  it("has no fireworks dependency or holiday modules left", () => {
    const pkg = JSON.parse(readRepoFile("package.json")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.["@fireworks-js/react"]).toBeUndefined();
    expect(pkg.devDependencies?.["@fireworks-js/react"]).toBeUndefined();
    for (const file of [
      "src/components/layout/new-year-fireworks.tsx",
      "src/components/providers/holiday-theme-provider.tsx",
      "src/components/settings/holiday-theme-toggle.tsx",
      "src/lib/holiday-theme.ts",
      "src/lib/holiday-theme-store.ts",
    ]) {
      expect(existsSync(path.join(process.cwd(), file)), file).toBe(false);
    }
  });

  it("leaves the layout, styles and settings on the normal site look", () => {
    const layout = readRepoFile("src/app/[locale]/layout.tsx");
    expect(layout).not.toMatch(/holiday|NewYearFireworks|fireworks/i);

    const css = readRepoFile("src/app/globals.css");
    expect(css).not.toContain(".ny-fireworks");
    expect(css).not.toContain("html.holiday");
    expect(css).not.toMatch(/fireworks/i);

    const settings = readRepoFile(
      "src/components/settings/settings-client.tsx"
    );
    expect(settings).not.toMatch(/HolidayThemeToggle|holiday/i);

    for (const locale of ["en", "es"]) {
      const messages = JSON.parse(
        readRepoFile(`src/i18n/messages/${locale}.json`)
      ) as { settings: Record<string, string> };
      expect(messages.settings.holidayTitle).toBeUndefined();
      expect(messages.settings.holidayHint).toBeUndefined();
      expect(messages.settings.holidayToggleLabel).toBeUndefined();
      expect(messages.settings.holidayOn).toBeUndefined();
      expect(messages.settings.holidayOff).toBeUndefined();
    }
  });
});
