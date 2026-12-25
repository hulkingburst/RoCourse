// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: "a",
}));

import { HolidayBanner } from "@/components/layout/holiday-banner";
import { HolidayThemeProvider } from "@/components/providers/holiday-theme-provider";
import { HolidayThemeToggle } from "@/components/settings/holiday-theme-toggle";
import { getHolidayThemeSnapshot } from "@/lib/holiday-theme-store";
import {
  DEFAULT_HOLIDAY_THEME,
  HOLIDAY_BANNER_DISMISSED_CLASS,
  HOLIDAY_THEME_BOOT_SCRIPT,
  HOLIDAY_THEME_CLASS,
  HOLIDAY_THEME_STORAGE_KEY,
  parseHolidayTheme,
} from "@/lib/holiday-theme";

const PROGRESS_KEY = "luau-learn:progress:v1";
const GUEST_KEY = "luau-learn:guest:v1";

function readMessages(locale: "en" | "es"): {
  holiday: Record<string, string>;
  settings: Record<string, string>;
} {
  const file = path.join(process.cwd(), "src/i18n/messages", `${locale}.json`);
  return JSON.parse(readFileSync(file, "utf8"));
}

function readGlobalsCss(): string {
  return readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8").replace(
    /\r\n/g,
    "\n"
  );
}

function storedState(): { enabled: boolean; bannerDismissed: boolean } | null {
  const raw = localStorage.getItem(HOLIDAY_THEME_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as { enabled: boolean; bannerDismissed: boolean }) : null;
}

describe("Holiday theme content and baseline", () => {
  it("defaults to on while leaving the blue default theme unchanged", () => {
    expect(DEFAULT_HOLIDAY_THEME).toEqual({
      enabled: true,
      bannerDismissed: false,
    });
    expect(parseHolidayTheme(null)).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(parseHolidayTheme("not json")).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(parseHolidayTheme("{}")).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(
      parseHolidayTheme('{"enabled":false,"bannerDismissed":true}')
    ).toEqual({ enabled: false, bannerDismissed: true });

    const css = readGlobalsCss();
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(rootBlock).toContain("--primary: #014ef8;");
    expect(rootBlock).toContain("--ring: #014ef8;");
    const darkBlock = /\n\.dark\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(darkBlock).toContain("--primary: #014ef8;");
    expect(darkBlock).toContain("--ring: #014ef8;");

    // Every holiday override and stripe rule is scoped to the holiday class,
    // so removing it restores the blue theme with no leftover rules.
    expect(css).toContain("html.holiday {");
    expect(css).toContain("html.holiday.dark {");
    expect(css).toContain("html.holiday .bg-primary {");
    // Dark mode has its own lighter stripe rule and keeps the soft blend.
    expect(css).toContain("html.holiday.dark .bg-primary {");
    expect(css).toMatch(
      /135deg in oklab,\s*#dc2626 0px,\s*#15803d 8px,\s*#dc2626 16px/
    );
    expect(css).not.toMatch(/^\.bg-primary\s*\{/m);
    expect(css).toContain(".holiday-banner {\n  display: none;\n}");
    expect(css).toContain(
      "html.holiday:not(.holiday-banner-dismissed) .holiday-banner {"
    );
    // Stripes blend smoothly between the same colours on the same 16px
    // rhythm instead of using hard flat colour bands.
    expect(css).toContain("repeating-linear-gradient(");
    expect(css).toMatch(/#b91c1c 0px,\s*#166534 8px,\s*#b91c1c 16px/);
    expect(css).toMatch(/#b91c1c 0px,\s*#ffffff 8px,\s*#b91c1c 16px/);
    expect(css).not.toMatch(/#b91c1c 0 8px/);
    expect(css).not.toMatch(/#166534 8px 16px/);
    expect(css).not.toMatch(/#ffffff 8px 16px/);
  });

  it("ships the expected English and Spanish copy", () => {
    const en = readMessages("en");
    const es = readMessages("es");

    expect(en.holiday.bannerMessage).toBe(
      "RoCourse has a holiday theme for the season! You can turn it off in Settings > Holiday theme."
    );
    expect(en.settings.holidayTitle).toBe("Holiday theme");
    expect(en.settings.holidayToggleLabel).toBe("Holiday theme");
    expect(es.holiday.bannerMessage).toContain("Tema navideño");
    expect(es.settings.holidayTitle).toBe("Tema navideño");
    expect(es.settings.holidayToggleLabel).toBe("Tema navideño");
  });

  it("places the Holiday theme setting between Appearance and Language", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/components/settings/settings-client.tsx"),
      "utf8"
    );
    const holiday = source.indexOf("<HolidayThemeToggle />");
    expect(holiday).toBeGreaterThan(-1);
    expect(holiday).toBeGreaterThan(source.indexOf('{t("appearanceTitle")}'));
    expect(holiday).toBeLessThan(source.indexOf('{lang("label")}'));
  });

  it("applies the saved choice before paint with the boot script", () => {
    expect(HOLIDAY_THEME_BOOT_SCRIPT).toContain(HOLIDAY_THEME_STORAGE_KEY);

    const root = document.documentElement;
    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: false, bannerDismissed: false })
    );
    root.classList.add(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);
    expect(root.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)).toBe(false);

    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: true, bannerDismissed: true })
    );
    root.classList.remove(HOLIDAY_THEME_CLASS, HOLIDAY_BANNER_DISMISSED_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(true);
    expect(root.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)).toBe(true);

    localStorage.removeItem(HOLIDAY_THEME_STORAGE_KEY);
    root.classList.remove(HOLIDAY_THEME_CLASS, HOLIDAY_BANNER_DISMISSED_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(true);
    expect(root.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)).toBe(false);
  });
});

describe("Holiday theme toggle and banner", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    localStorage.clear();
    document.documentElement.classList.remove(
      HOLIDAY_THEME_CLASS,
      HOLIDAY_BANNER_DISMISSED_CLASS
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = "";
    localStorage.clear();
    document.documentElement.classList.remove(
      HOLIDAY_THEME_CLASS,
      HOLIDAY_BANNER_DISMISSED_CLASS
    );
  });

  function tree(): React.ReactNode {
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(HolidayBanner),
      React.createElement(HolidayThemeToggle)
    );
  }

  async function render(node: React.ReactNode = tree()): Promise<void> {
    await act(async () => {
      root.render(
        React.createElement(HolidayThemeProvider, null, node)
      );
    });
  }

  async function click(element: HTMLElement): Promise<void> {
    await act(async () => {
      element.click();
    });
  }

  function switchButton(): HTMLButtonElement {
    const button = container.querySelector('button[role="switch"]');
    expect(button, "holiday theme switch").not.toBeNull();
    return button as HTMLButtonElement;
  }

  function banner(): HTMLElement | null {
    return container.querySelector(".holiday-banner");
  }

  function dismissButton(): HTMLButtonElement {
    const button = container.querySelector('button[aria-label="dismissBanner"]');
    expect(button, "banner close button").not.toBeNull();
    return button as HTMLButtonElement;
  }

  it("shows the stripes, banner and switch by default, with the banner linking to the setting", async () => {
    await render();

    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      true
    );
    expect(
      document.documentElement.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)
    ).toBe(false);

    const link = banner()!.querySelector("a") as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.getAttribute("href")).toBe("/settings#holiday-theme");
    expect(link.textContent).toContain("bannerMessage");
    expect(dismissButton().getAttribute("aria-label")).toBe("dismissBanner");

    // The banner has one candy-cane trim on top and no bottom trim line.
    const bannerSource = readFileSync(
      path.join(process.cwd(), "src/components/layout/holiday-banner.tsx"),
      "utf8"
    );
    expect(bannerSource.match(/holiday-candy/g)).toHaveLength(1);
    expect(bannerSource).not.toContain("bottom-0");
    expect(banner()).not.toBeNull();
    expect(banner()!.querySelector(".holiday-candy")).not.toBeNull();

    const card = container.querySelector("#holiday-theme");
    expect(card).not.toBeNull();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(switchButton().getAttribute("aria-labelledby")).toBe(
      "holiday-theme-label"
    );
    expect(container.textContent).toContain("holidayTitle");
    expect(container.textContent).toContain("holidayOn");
    expect(container.querySelector(".bg-primary")).not.toBeNull();
  });

  it("turns the theme off and on in one click without touching saved progress", async () => {
    localStorage.setItem(PROGRESS_KEY, '{"state":{"xp":42}}');
    localStorage.setItem(GUEST_KEY, '{"state":{"name":"Ada"}}');

    await render();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(banner()).not.toBeNull();

    await click(switchButton());

    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      false
    );
    expect(banner()).toBeNull();
    expect(storedState()).toEqual({ enabled: false, bannerDismissed: false });
    expect(container.textContent).toContain("holidayOff");
    expect(localStorage.getItem(PROGRESS_KEY)).toBe('{"state":{"xp":42}}');
    expect(localStorage.getItem(GUEST_KEY)).toBe('{"state":{"name":"Ada"}}');

    // The choice survives a reload (fresh provider reading localStorage).
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await render();
    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(banner()).toBeNull();
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      false
    );

    await click(switchButton());

    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      true
    );
    expect(banner()).not.toBeNull();
    expect(storedState()).toEqual({ enabled: true, bannerDismissed: false });
  });

  it("keeps the saved off state and dismissed banner through hydration", async () => {
    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: false, bannerDismissed: true })
    );
    const html = document.documentElement;
    html.classList.remove(HOLIDAY_THEME_CLASS, HOLIDAY_BANNER_DISMISSED_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(html.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);
    expect(html.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)).toBe(true);

    const element = React.createElement(
      HolidayThemeProvider,
      null,
      React.createElement(HolidayBanner),
      React.createElement(HolidayThemeToggle)
    );
    // The server markup renders with the holiday default, as on a real load.
    const hydrationContainer = document.createElement("div");
    hydrationContainer.innerHTML = renderToString(element);
    document.body.appendChild(hydrationContainer);

    const toggle = vi.spyOn(DOMTokenList.prototype, "toggle");
    let hydrationRoot: Root | undefined;
    try {
      await act(async () => {
        hydrationRoot = hydrateRoot(hydrationContainer, element);
      });

      // Hydration must never turn the holiday class on or un-dismiss the
      // banner; doing so would overwrite the boot script's saved state and
      // flash the default theme back before the store catches up.
      expect(toggle.mock.calls).not.toContainEqual([HOLIDAY_THEME_CLASS, true]);
      expect(toggle.mock.calls).not.toContainEqual([
        HOLIDAY_BANNER_DISMISSED_CLASS,
        false,
      ]);
      expect(html.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);
      expect(html.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)).toBe(true);
      expect(hydrationContainer.querySelector(".holiday-banner")).toBeNull();
      const hydrationSwitch = hydrationContainer.querySelector(
        'button[role="switch"]'
      );
      expect(hydrationSwitch).not.toBeNull();
      expect(hydrationSwitch?.getAttribute("aria-checked")).toBe("false");
    } finally {
      if (hydrationRoot) {
        await act(async () => {
          hydrationRoot?.unmount();
        });
      }
      hydrationContainer.remove();
      toggle.mockRestore();
    }
  });

  it("closes the banner and keeps it closed across reloads and theme toggles", async () => {
    await render();
    expect(banner()).not.toBeNull();

    await click(dismissButton());

    expect(banner()).toBeNull();
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      true
    );
    expect(
      document.documentElement.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)
    ).toBe(true);
    expect(storedState()).toEqual({ enabled: true, bannerDismissed: true });

    // A reload keeps it closed while the theme stays on.
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await render();
    expect(banner()).toBeNull();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");

    // Turning the theme off and on does not bring the dismissed banner back.
    await click(switchButton());
    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(banner()).toBeNull();
    await click(switchButton());
    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(banner()).toBeNull();
    expect(storedState()).toEqual({ enabled: true, bannerDismissed: true });
    expect(
      document.documentElement.classList.contains(HOLIDAY_BANNER_DISMISSED_CLASS)
    ).toBe(true);
  });

  it("keeps the toggle change in memory when storage writes are blocked", async () => {
    await render();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(banner()).not.toBeNull();

    // Storage writes fail (private mode or full quota); reads still work and
    // return the old stored value.
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      });
    try {
      await click(switchButton());

      expect(switchButton().getAttribute("aria-checked")).toBe("false");
      expect(
        document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)
      ).toBe(false);
      expect(banner()).toBeNull();
      expect(storedState()).toBeNull();

      // Reading the snapshot again must not reset to the old stored value.
      expect(getHolidayThemeSnapshot()).toEqual({
        enabled: false,
        bannerDismissed: false,
      });
      expect(getHolidayThemeSnapshot()).toEqual({
        enabled: false,
        bannerDismissed: false,
      });

      // Turning it back on in memory also holds.
      await click(switchButton());
      expect(switchButton().getAttribute("aria-checked")).toBe("true");
      expect(
        document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)
      ).toBe(true);
      expect(banner()).not.toBeNull();
      expect(getHolidayThemeSnapshot()).toEqual({
        enabled: true,
        bannerDismissed: false,
      });
    } finally {
      setItem.mockRestore();
    }
  });
});
