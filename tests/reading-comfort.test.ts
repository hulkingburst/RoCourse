// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));

import { ReadingComfortCard } from "@/components/settings/reading-comfort-card";
import {
  DEFAULT_READING_COMFORT,
  READING_COLUMN_WIDTH_ATTR,
  READING_COMFORT_BOOT_SCRIPT,
  READING_COMFORT_STORAGE_KEY,
  READING_TEXT_SIZE_ATTR,
  parseReadingComfort,
} from "@/lib/reading-comfort";
import {
  getReadingComfortSnapshot,
  setReadingColumnWidth,
  setReadingTextSize,
} from "@/lib/reading-comfort-store";

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8").replace(
    /\r\n/g,
    "\n"
  );
}

function clearReadingAttrs(): void {
  document.documentElement.removeAttribute(READING_TEXT_SIZE_ATTR);
  document.documentElement.removeAttribute(READING_COLUMN_WIDTH_ATTR);
}

describe("Reading comfort store", () => {
  beforeEach(() => {
    localStorage.clear();
    clearReadingAttrs();
  });

  it("defaults to today's look when nothing is saved", () => {
    expect(DEFAULT_READING_COMFORT).toEqual({
      textSize: "default",
      columnWidth: "wide",
    });
    expect(parseReadingComfort(null)).toEqual(DEFAULT_READING_COMFORT);
    expect(parseReadingComfort("not json")).toEqual(DEFAULT_READING_COMFORT);
    expect(
      parseReadingComfort(
        JSON.stringify({ textSize: "huge", columnWidth: "tiny" })
      )
    ).toEqual(DEFAULT_READING_COMFORT);
    expect(getReadingComfortSnapshot()).toEqual(DEFAULT_READING_COMFORT);

    const css = readRepoFile("src/app/globals.css");
    expect(css).toMatch(/--reading-text-scale:\s*1\s*;/);
    expect(css).toMatch(/--reading-column-width:\s*none\s*;/);
  });

  it("reads and saves a saved choice on the device", () => {
    localStorage.setItem(
      READING_COMFORT_STORAGE_KEY,
      JSON.stringify({ textSize: "large", columnWidth: "narrow" })
    );
    expect(getReadingComfortSnapshot()).toEqual({
      textSize: "large",
      columnWidth: "narrow",
    });

    // A partial or unexpected field falls back on its own, keeping the valid one.
    expect(
      parseReadingComfort(
        JSON.stringify({ textSize: "small", columnWidth: "bogus" })
      )
    ).toEqual({ textSize: "small", columnWidth: "wide" });

    setReadingTextSize("small");
    setReadingColumnWidth("narrow");
    expect(
      JSON.parse(localStorage.getItem(READING_COMFORT_STORAGE_KEY) ?? "null")
    ).toEqual({ textSize: "small", columnWidth: "narrow" });
    expect(document.documentElement.getAttribute(READING_TEXT_SIZE_ATTR)).toBe(
      "small"
    );
    expect(
      document.documentElement.getAttribute(READING_COLUMN_WIDTH_ATTR)
    ).toBe("narrow");

    // Reload: the boot script restores the stored choice before first paint.
    clearReadingAttrs();
    new Function(READING_COMFORT_BOOT_SCRIPT)();
    expect(document.documentElement.getAttribute(READING_TEXT_SIZE_ATTR)).toBe(
      "small"
    );
    expect(
      document.documentElement.getAttribute(READING_COLUMN_WIDTH_ATTR)
    ).toBe("narrow");
  });

  it("uses today's look in the boot script when nothing is stored", () => {
    new Function(READING_COMFORT_BOOT_SCRIPT)();
    expect(document.documentElement.getAttribute(READING_TEXT_SIZE_ATTR)).toBe(
      "default"
    );
    expect(
      document.documentElement.getAttribute(READING_COLUMN_WIDTH_ATTR)
    ).toBe("wide");
  });
});

describe("ReadingComfortCard", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    clearReadingAttrs();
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
    clearReadingAttrs();
    vi.restoreAllMocks();
  });

  async function render(): Promise<void> {
    await act(async () => {
      root.render(React.createElement(ReadingComfortCard));
    });
  }

  function button(label: string): HTMLButtonElement {
    const found = Array.from(container.querySelectorAll("button")).find(
      (item) => item.textContent === label
    );
    if (!found) throw new Error(`button not found: ${label}`);
    return found;
  }

  it("shows both choices and saves a pick for reload", async () => {
    await render();

    expect(container.textContent).toContain("settings.readingComfortTitle");
    expect(container.textContent).toContain("settings.readingComfortHint");
    expect(button("settings.readingTextSizeDefault").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(button("settings.readingColumnWidthWide").getAttribute("aria-pressed")).toBe(
      "true"
    );

    await act(async () => {
      button("settings.readingTextSizeLarge").click();
    });
    expect(
      JSON.parse(localStorage.getItem(READING_COMFORT_STORAGE_KEY) ?? "null")
    ).toEqual({ textSize: "large", columnWidth: "wide" });
    expect(document.documentElement.getAttribute(READING_TEXT_SIZE_ATTR)).toBe(
      "large"
    );
    expect(button("settings.readingTextSizeLarge").getAttribute("aria-pressed")).toBe(
      "true"
    );

    await act(async () => {
      button("settings.readingColumnWidthNarrow").click();
    });
    expect(
      JSON.parse(localStorage.getItem(READING_COMFORT_STORAGE_KEY) ?? "null")
    ).toEqual({ textSize: "large", columnWidth: "narrow" });
    expect(
      document.documentElement.getAttribute(READING_COLUMN_WIDTH_ATTR)
    ).toBe("narrow");

    // Simulate a reload: boot script applies saved attributes before paint and
    // the remounted card shows the saved choices.
    await act(async () => {
      root.unmount();
    });
    clearReadingAttrs();
    new Function(READING_COMFORT_BOOT_SCRIPT)();
    expect(document.documentElement.getAttribute(READING_TEXT_SIZE_ATTR)).toBe(
      "large"
    );
    expect(
      document.documentElement.getAttribute(READING_COLUMN_WIDTH_ATTR)
    ).toBe("narrow");
    root = createRoot(container);
    await render();
    expect(button("settings.readingTextSizeLarge").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(button("settings.readingColumnWidthNarrow").getAttribute("aria-pressed")).toBe(
      "true"
    );
  });
});

describe("Reading comfort wiring and copy", () => {
  it("has English and Spanish strings for the card and choices", () => {
    const expectedKeys = [
      "readingComfortTitle",
      "readingComfortHint",
      "readingTextSizeLabel",
      "readingTextSizeSmall",
      "readingTextSizeDefault",
      "readingTextSizeLarge",
      "readingColumnWidthLabel",
      "readingColumnWidthWide",
      "readingColumnWidthNarrow",
    ] as const;

    const expectedCopy = {
      en: {
        readingComfortTitle: "Reading comfort",
        readingTextSizeLabel: "Text size",
        readingTextSizeSmall: "Small",
        readingTextSizeDefault: "Default",
        readingTextSizeLarge: "Large",
        readingColumnWidthLabel: "Column width",
        readingColumnWidthWide: "Wide",
        readingColumnWidthNarrow: "Narrow",
      },
      es: {
        readingComfortTitle: "Comodidad de lectura",
        readingTextSizeLabel: "Tamaño del texto",
        readingTextSizeSmall: "Pequeño",
        readingTextSizeDefault: "Predeterminado",
        readingTextSizeLarge: "Grande",
        readingColumnWidthLabel: "Ancho de columna",
        readingColumnWidthWide: "Ancho",
        readingColumnWidthNarrow: "Estrecho",
      },
    } as const;

    for (const locale of ["en", "es"] as const) {
      const messages = JSON.parse(
        readRepoFile(`src/i18n/messages/${locale}.json`)
      ) as { settings: Record<string, string> };
      for (const key of expectedKeys) {
        expect(typeof messages.settings[key], `${locale}.${key}`).toBe("string");
        expect(messages.settings[key].length, `${locale}.${key}`).toBeGreaterThan(0);
      }
      for (const [key, value] of Object.entries(expectedCopy[locale])) {
        expect(messages.settings[key], `${locale}.${key}`).toBe(value);
      }
    }

    const settings = readRepoFile("src/components/settings/settings-client.tsx");
    expect(settings).toContain("<ReadingComfortCard />");
    expect(settings).toContain("@/components/settings/reading-comfort-card");

    const card = readRepoFile(
      "src/components/settings/reading-comfort-card.tsx"
    );
    expect(card).not.toMatch(/gradient/i);
  });

  it("applies through CSS variables only to lesson prose, activities and code", () => {
    const css = readRepoFile("src/app/globals.css");
    expect(css).toContain('html[data-reading-text-size="small"]');
    expect(css).toContain('html[data-reading-text-size="large"]');
    expect(css).toContain('html[data-reading-column-width="narrow"]');
    expect(css).toMatch(/--reading-text-scale:\s*0\.9\s*;/);
    expect(css).toMatch(/--reading-text-scale:\s*1\.125\s*;/);
    expect(css).toMatch(/--reading-column-width:\s*36rem\s*;/);
    expect(css).toContain(".lesson-prose");
    expect(css).toContain(".lesson-prose .text-\\[13\\.5px\\]");
    expect(css).toContain(".lesson-prose .codeblock");

    for (const file of [
      "src/app/[locale]/(main)/lessons/[slug]/page.tsx",
      "src/app/[locale]/(main)/review/[slug]/page.tsx",
    ]) {
      expect(readRepoFile(file), file).toContain("lesson-prose");
    }

    const layout = readRepoFile("src/app/[locale]/layout.tsx");
    expect(layout).toContain("READING_COMFORT_BOOT_SCRIPT");
    expect(layout).toContain("<ReadingComfortProvider>");
    expect(layout).toContain("dangerouslySetInnerHTML");
  });
});
