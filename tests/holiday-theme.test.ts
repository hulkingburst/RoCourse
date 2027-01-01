// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

const fireworksMock = vi.hoisted(() => ({
  calls: [] as Array<{ className?: string; options?: Record<string, unknown> }>,
}));

vi.mock("@fireworks-js/react", async () => {
  const React = await import("react");
  const Fireworks = React.forwardRef<
    unknown,
    { className?: string; options?: Record<string, unknown> }
  >(function MockFireworks(props, _ref) {
    void _ref;
    fireworksMock.calls.push({ className: props.className, options: props.options });
    return React.createElement("div", {
      "data-testid": "fireworks-canvas",
      className: props.className,
    });
  });
  Fireworks.displayName = "MockFireworks";
  return { Fireworks, default: Fireworks };
});

import {
  NewYearFireworks,
  patchFireworksCanvas,
} from "@/components/layout/new-year-fireworks";
import { HolidayThemeProvider } from "@/components/providers/holiday-theme-provider";
import { HolidayThemeToggle } from "@/components/settings/holiday-theme-toggle";
import { getHolidayThemeSnapshot } from "@/lib/holiday-theme-store";
import {
  DEFAULT_HOLIDAY_THEME,
  HOLIDAY_THEME_BOOT_SCRIPT,
  HOLIDAY_THEME_CLASS,
  HOLIDAY_THEME_STORAGE_KEY,
  parseHolidayTheme,
} from "@/lib/holiday-theme";

const PROGRESS_KEY = "luau-learn:progress:v1";
const GUEST_KEY = "luau-learn:guest:v1";

function readMessages(locale: "en" | "es"): {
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

function storedState(): { enabled: boolean } | null {
  const raw = localStorage.getItem(HOLIDAY_THEME_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as { enabled: boolean }) : null;
}

interface TunedFireworksOptions {
  particles: number;
  autoresize: boolean;
  hue: { min: number; max: number };
  mouse: { click: boolean; move: boolean; max: number };
  sound: { enabled: boolean };
  explosion: number;
  traceSpeed: number;
  lineWidth: {
    explosion: { min: number; max: number };
    trace: { min: number; max: number };
  };
  brightness: { min: number; max: number };
  decay: { min: number; max: number };
  gravity: number;
  friction: number;
  opacity: number;
  delay: { min: number; max: number };
  intensity: number;
  traceLength: number;
}

describe("Holiday event visuals content and baseline", () => {
  it("defaults to on while leaving the normal blue theme unchanged", () => {
    expect(DEFAULT_HOLIDAY_THEME).toEqual({ enabled: true });
    expect(parseHolidayTheme(null)).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(parseHolidayTheme("not json")).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(parseHolidayTheme("{}")).toEqual(DEFAULT_HOLIDAY_THEME);
    expect(parseHolidayTheme('{"enabled":false}')).toEqual({ enabled: false });
    // Old Christmas theme values still turn the visuals off, and the removed
    // banner flag is ignored.
    expect(
      parseHolidayTheme('{"enabled":false,"bannerDismissed":true}')
    ).toEqual({ enabled: false });
    expect(
      parseHolidayTheme('{"enabled":true,"bannerDismissed":true}')
    ).toEqual({ enabled: true });

    const css = readGlobalsCss();
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(rootBlock).toContain("--primary: #014ef8;");
    expect(rootBlock).toContain("--ring: #014ef8;");
    const darkBlock = /\n\.dark\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(darkBlock).toContain("--primary: #014ef8;");
    expect(darkBlock).toContain("--ring: #014ef8;");

    // No leftover Christmas rules: the holiday class only shows the fireworks
    // layer, and the old stripes, banner and candy-cane rules are gone.
    expect(css).not.toContain("html.holiday .bg-primary");
    expect(css).not.toContain("html.holiday.dark");
    expect(css).not.toContain(".holiday-banner");
    expect(css).not.toContain(".holiday-candy");
    expect(css).not.toMatch(/^\s*\.bg-primary\s*\{/m);

    // The fireworks layer is fixed, behind content, and never takes clicks.
    const layer = /\.ny-fireworks\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(layer).toContain("display: none;");
    expect(layer).toContain("position: fixed;");
    expect(layer).toContain("inset: 0;");
    expect(layer).toContain("z-index: -10;");
    expect(layer).toContain("overflow: hidden;");
    expect(layer).toContain("pointer-events: none;");
    expect(css).toContain("html.holiday .ny-fireworks {\n  display: block;\n}");

    // The old hand-made CSS fireworks, keyframes and halo rules are gone.
    expect(css).not.toContain("@keyframes ny-");
    expect(css).not.toContain(".ny-burst");
    expect(css).not.toContain(".ny-core");
    expect(css).not.toContain(".ny-ray");
    expect(css).not.toContain(".ny-spark");

    // The library wrapper and its canvas fill the fixed layer.
    const layerChild =
      /\.ny-fireworks > div\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(layerChild).toContain("width: 100%;");
    expect(layerChild).toContain("height: 100%;");
    const layerCanvas =
      /\.ny-fireworks canvas\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(layerCanvas).toContain("display: block;");
    expect(layerCanvas).toContain("width: 100%;");
    expect(layerCanvas).toContain("height: 100%;");

    // Reduced motion hides the animation completely.
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}\n?$/.exec(
      css
    )?.[1] ?? "";
    expect(reduced).toContain(".ny-fireworks");
    expect(reduced).toMatch(/\.ny-fireworks\s*\{\s*display: none !important;\s*\}/);

    // Printing hides the layer too.
    const printBlock = /@media print\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(printBlock).toContain(".ny-fireworks");
  });

  it("ships the expected English and Spanish copy", () => {
    const en = readMessages("en");
    const es = readMessages("es");

    expect(en.settings.holidayTitle).toBe("Holiday effects");
    expect(en.settings.holidayToggleLabel).toBe("Holiday effects");
    expect(en.settings.holidayHint).toContain("New Year fireworks");
    expect(en.settings.holidayOn).toBe("On");
    expect(en.settings.holidayOff).toBe("Off");
    expect(es.settings.holidayTitle).toBe("Efectos navideños");
    expect(es.settings.holidayToggleLabel).toBe("Efectos navideños");
    expect(es.settings.holidayHint).toContain("fuegos artificiales");
    expect(es.settings.holidayOn).toBe("Activado");
    expect(es.settings.holidayOff).toBe("Desactivado");
  });

  it("places the Holiday effects setting between Appearance and Language", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/components/settings/settings-client.tsx"),
      "utf8"
    );
    const holiday = source.indexOf("<HolidayThemeToggle />");
    expect(holiday).toBeGreaterThan(-1);
    expect(holiday).toBeGreaterThan(source.indexOf('{t("appearanceTitle")}'));
    expect(holiday).toBeLessThan(source.indexOf('{lang("label")}'));
  });

  it("mounts the fireworks, provider and boot script in the locale layout", () => {
    const layout = readFileSync(
      path.join(process.cwd(), "src/app/[locale]/layout.tsx"),
      "utf8"
    );
    expect(layout).toContain("HOLIDAY_THEME_BOOT_SCRIPT");
    expect(layout).toContain("<NewYearFireworks />");
    expect(layout).toContain("<HolidayThemeProvider>");
    expect(layout).toContain("</HolidayThemeProvider>");
  });

  it("applies the saved choice before paint with the boot script", () => {
    expect(HOLIDAY_THEME_BOOT_SCRIPT).toContain(HOLIDAY_THEME_STORAGE_KEY);

    const root = document.documentElement;
    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: false })
    );
    root.classList.add(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);

    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: false, bannerDismissed: true })
    );
    root.classList.add(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);

    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: true })
    );
    root.classList.remove(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(true);

    localStorage.removeItem(HOLIDAY_THEME_STORAGE_KEY);
    root.classList.remove(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(root.classList.contains(HOLIDAY_THEME_CLASS)).toBe(true);
  });
});

describe("Holiday effects toggle and fireworks", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    fireworksMock.calls.length = 0;
    localStorage.clear();
    document.documentElement.classList.remove(HOLIDAY_THEME_CLASS);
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
    document.documentElement.classList.remove(HOLIDAY_THEME_CLASS);
    vi.restoreAllMocks();
  });

  function tree(): React.ReactNode {
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(NewYearFireworks),
      React.createElement(HolidayThemeToggle)
    );
  }

  async function render(node: React.ReactNode = tree()): Promise<void> {
    await act(async () => {
      root.render(React.createElement(HolidayThemeProvider, null, node));
    });
  }

  async function click(element: HTMLElement): Promise<void> {
    await act(async () => {
      element.click();
    });
  }

  function switchButton(): HTMLButtonElement {
    const button = container.querySelector('button[role="switch"]');
    expect(button, "holiday effects switch").not.toBeNull();
    return button as HTMLButtonElement;
  }

  it("renders the fireworks layer behind content with sparse bursts", async () => {
    await render();

    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      true
    );
    const layer = container.querySelector(".ny-fireworks") as HTMLElement;
    expect(layer).not.toBeNull();
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.className).toContain("ny-fireworks");

    // The old hand-made burst markup is gone; the library canvas is the only
    // fireworks system in the layer.
    expect(container.querySelector(".ny-burst")).toBeNull();
    expect(container.querySelector(".ny-core")).toBeNull();
    expect(container.querySelector(".ny-ray")).toBeNull();
    expect(container.querySelector(".ny-spark")).toBeNull();

    const canvasStub = container.querySelector(
      '[data-testid="fireworks-canvas"]'
    ) as HTMLElement | null;
    expect(canvasStub).not.toBeNull();
    expect(canvasStub!.className).toContain("h-full");
    expect(canvasStub!.className).toContain("w-full");

    // Options mirror the wanted look: sparse show, 100 sparks, bright glowing
    // trails, slowing and drooping sparks, and no pointer or sound input.
    expect(fireworksMock.calls.length).toBeGreaterThan(0);
    const options = fireworksMock.calls[fireworksMock.calls.length - 1]
      .options as unknown as TunedFireworksOptions;
    expect(options.particles).toBe(100);
    expect(options.autoresize).toBe(false);
    expect(options.mouse).toEqual({ click: false, move: false, max: 1 });
    expect(options.sound).toEqual({ enabled: false });
    // No trails: no stored history on sparks or rockets and the canvas clears
    // every frame instead of leaving a fading streak.
    expect(options.explosion).toBe(1);
    expect(options.traceLength).toBe(1);
    expect(options.opacity).toBe(1);
    expect(options.traceSpeed).toBeGreaterThan(0);
    expect(options.lineWidth.explosion.max).toBeGreaterThan(
      options.lineWidth.explosion.min
    );
    expect(options.lineWidth.trace.max).toBeGreaterThan(
      options.lineWidth.trace.min
    );
    expect(options.brightness.max).toBeGreaterThan(options.brightness.min);
    expect(options.decay.min).toBeGreaterThan(0);
    expect(options.gravity).toBeGreaterThan(0);
    expect(options.friction).toBeGreaterThan(0);
    expect(options.friction).toBeLessThan(1);
    expect(options.hue.min).toBeGreaterThanOrEqual(200);
    expect(options.hue.max).toBeLessThanOrEqual(340);

    // Mean gap between rockets: ((delay.min + delay.max) / 2) / (intensity * PI)
    // should be about 2 to 3 seconds (about 0.3 bursts per second).
    const meanGapSeconds =
      (options.delay.min + options.delay.max) /
      2 /
      (options.intensity * Math.PI);
    expect(meanGapSeconds).toBeGreaterThanOrEqual(2);
    expect(meanGapSeconds).toBeLessThanOrEqual(3.2);

    const card = container.querySelector("#holiday-theme");
    expect(card).not.toBeNull();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(switchButton().getAttribute("aria-labelledby")).toBe(
      "holiday-theme-label"
    );
    expect(container.textContent).toContain("holidayTitle");
    expect(container.textContent).toContain("holidayOn");
  });

  it("does not mount fireworks when reduced motion is requested", async () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      await render();
      expect(container.querySelector(".ny-fireworks")).not.toBeNull();
      expect(
        container.querySelector('[data-testid="fireworks-canvas"]')
      ).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  it("turns the visuals off and on in one click without touching saved progress", async () => {
    localStorage.setItem(PROGRESS_KEY, '{"state":{"xp":42}}');
    localStorage.setItem(GUEST_KEY, '{"state":{"name":"Ada"}}');

    await render();
    expect(switchButton().getAttribute("aria-checked")).toBe("true");

    await click(switchButton());

    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      false
    );
    expect(storedState()).toEqual({ enabled: false });
    expect(
      container.querySelector('[data-testid="fireworks-canvas"]')
    ).toBeNull();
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
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      false
    );
    expect(
      container.querySelector('[data-testid="fireworks-canvas"]')
    ).toBeNull();

    await click(switchButton());

    expect(switchButton().getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      true
    );
    expect(
      container.querySelector('[data-testid="fireworks-canvas"]')
    ).not.toBeNull();
    expect(storedState()).toEqual({ enabled: true });
  });

  it("keeps the saved off state through hydration", async () => {
    localStorage.setItem(
      HOLIDAY_THEME_STORAGE_KEY,
      JSON.stringify({ enabled: false })
    );
    const html = document.documentElement;
    html.classList.add(HOLIDAY_THEME_CLASS);
    new Function(HOLIDAY_THEME_BOOT_SCRIPT)();
    expect(html.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);

    await render();
    expect(html.classList.contains(HOLIDAY_THEME_CLASS)).toBe(false);
    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(
      container.querySelector('[data-testid="fireworks-canvas"]')
    ).toBeNull();
  });

  it("keeps the change in memory when storage writes fail", async () => {
    await render();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    await click(switchButton());

    expect(switchButton().getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.classList.contains(HOLIDAY_THEME_CLASS)).toBe(
      false
    );
    expect(getHolidayThemeSnapshot().enabled).toBe(false);
  });
});

describe("Fireworks dot rendering", () => {
  it("draws a round glowing dot at the spark head instead of a trail line", () => {
    const lineToSpy = vi.fn();
    const strokeSpy = vi.fn();
    const ctx = {
      lineWidth: 2,
      strokeStyle: "hsla(280, 100%, 80%, 0.9)",
      fillStyle: "",
      globalAlpha: 1,
      globalCompositeOperation: "lighter",
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: lineToSpy,
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: strokeSpy,
    };
    const canvas = {
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;

    patchFireworksCanvas(canvas);

    // Replay the way fireworks-js draws a spark or rocket: begin at the old
    // trail point, line to the head, then stroke.
    ctx.beginPath();
    ctx.moveTo(1, 1);
    ctx.lineTo(40, 20);
    ctx.strokeStyle = "hsla(280, 100%, 80%, 0.9)";
    ctx.stroke();

    expect(lineToSpy).not.toHaveBeenCalled();
    expect(strokeSpy).not.toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    // Soft halo, then the same-width core dot, both at the head point.
    expect(ctx.arc).toHaveBeenNthCalledWith(1, 40, 20, 2.4, 0, Math.PI * 2);
    expect(ctx.arc).toHaveBeenNthCalledWith(2, 40, 20, 1, 0, Math.PI * 2);
    expect(ctx.fillStyle).toBe("hsla(280, 100%, 80%, 0.9)");
    expect(ctx.globalAlpha).toBe(1);
  });
});
