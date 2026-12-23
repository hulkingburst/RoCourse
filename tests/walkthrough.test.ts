// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string) => key, {
      rich: (key: string) => key,
    }),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  Link: "a",
}));

import { Walkthrough, type WalkthroughStep } from "@/components/lessons/walkthrough";
import { mdxComponents } from "@/content/mdx-components";
import { readLesson } from "@/lib/lesson-content";
import { extractProseText } from "@/lib/narration-extract";
import { splitLessonSource } from "@/lib/steps";

const LESSON_SLUG = "studio-window";

/** Reads one JSX prop written as an expression, e.g. steps={[...]}. */
function extractExpression(block: string, prop: string): string | null {
  const at = block.indexOf(`${prop}={`);
  if (at === -1) return null;
  let i = at + prop.length + 2;
  const start = i;
  let depth = 1;
  let quote: string | null = null;
  for (; i < block.length && depth > 0; i += 1) {
    const ch = block[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
  }
  return depth === 0 ? block.slice(start, i - 1) : null;
}

function walkthroughSource(): { block: string; steps: WalkthroughStep[] } {
  const lesson = readLesson(LESSON_SLUG);
  expect(lesson, `${LESSON_SLUG} should exist`).not.toBeNull();
  const content = lesson!.content;
  const start = content.indexOf("<Walkthrough");
  expect(start, "studio-window should embed a Walkthrough").toBeGreaterThan(-1);
  const end = content.indexOf("\n/>", start);
  expect(end, "the Walkthrough block should close").toBeGreaterThan(start);
  const block = content.slice(start, end + 3);
  const expr = extractExpression(block, "steps");
  expect(expr, "Walkthrough should pass a steps array").not.toBeNull();
  const steps = new Function(`return (${expr})`)() as WalkthroughStep[];
  return { block, steps };
}

/** Width and height from a WebP RIFF header (VP8, VP8L or VP8X). */
function webpSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
  expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
  const chunk = bytes.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X") {
    return {
      width: 1 + bytes.readUIntLE(24, 3),
      height: 1 + bytes.readUIntLE(27, 3),
    };
  }
  if (chunk === "VP8 ") {
    expect(bytes[23]).toBe(0x9d);
    expect(bytes[24]).toBe(0x01);
    expect(bytes[25]).toBe(0x2a);
    return {
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    expect(bytes[20]).toBe(0x2f);
    const bits = bytes.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  throw new Error(`unsupported WebP chunk ${chunk}`);
}

const TONES = ["orange", "green", "yellow", "red", "blue"];

describe("Studio walkthrough content", () => {
  it("registers the Walkthrough component in the MDX map", () => {
    expect(mdxComponents.Walkthrough).toBe(Walkthrough);
  });

  it("reads as three steps: default layout, Window menu, final layout", () => {
    const { block, steps } = walkthroughSource();

    expect(block).toContain('title="A tour of the Studio window"');
    expect(steps).toHaveLength(3);
    expect(steps.map((step) => step.title)).toEqual([
      "The default Studio layout",
      "Turn Output on from the Window menu",
      "The tidier final layout",
    ]);
    expect(steps.map((step) => step.image)).toEqual([
      "/img/walkthroughs/studio/default-layout.webp",
      "/img/walkthroughs/studio/window-menu-output.webp",
      "/img/walkthroughs/studio/final-layout.webp",
    ]);

    for (const step of steps) {
      expect(step.width).toBe(1440);
      expect(Number.isInteger(step.height)).toBe(true);
      expect(step.alt.length, `alt text for ${step.title}`).toBeGreaterThan(40);
      expect(step.caption.length, `caption for ${step.title}`).toBeGreaterThan(40);
      expect(step.zones?.length ?? 0).toBeGreaterThan(0);
      for (const zone of step.zones ?? []) {
        expect(zone.label.trim().length).toBeGreaterThan(0);
        expect(TONES).toContain(zone.tone);
      }
    }

    // Step 1 is the default layout (Terrain Editor and Toolbox, no Output
    // window); step 3 is the tidier final layout with Output on the left.
    expect(steps[0].alt).toContain("Terrain Editor and Toolbox");
    expect(steps[0].caption).toContain("Terrain Editor and Toolbox on the left");
    expect(steps[0].caption).toMatch(/Output is not showing yet/);
    expect(steps[2].alt).toContain("Output on the left");
    expect(steps[2].caption).toMatch(/Output sits on the left/);
  });

  it("labels the zones of each layout and the Window menu steps", () => {
    const { steps } = walkthroughSource();

    expect(steps[0].zones?.map((zone) => zone.label)).toEqual([
      "Terrain Editor",
      "Toolbox",
      "Ribbon",
      "Home Tab Buttons",
      "Main Viewport",
      "Explorer",
      "Properties",
      "Command Bar",
    ]);
    expect(steps[0].zones?.map((zone) => zone.tone)).toEqual([
      "orange",
      "orange",
      "green",
      "yellow",
      "red",
      "orange",
      "orange",
      "blue",
    ]);

    const menuZones = steps[1].zones?.map((zone) => zone.label) ?? [];
    expect(menuZones).toHaveLength(2);
    expect(menuZones[0]).toMatch(/\b1\b.*Window menu/);
    expect(menuZones[1]).toMatch(/\b2\b.*Output/);

    expect(steps[2].zones?.map((zone) => zone.label)).toEqual([
      "Output",
      "Ribbon",
      "Home Tab Buttons",
      "Main Viewport",
      "Explorer",
      "Properties",
      "Command Bar",
    ]);
    expect(steps[2].zones?.map((zone) => zone.tone)).toEqual([
      "orange",
      "green",
      "yellow",
      "red",
      "orange",
      "orange",
      "blue",
    ]);
  });

  it("ships optimized static WebP assets at the listed dimensions", () => {
    const { steps } = walkthroughSource();
    const root = path.join(process.cwd(), "public");

    for (const step of steps) {
      const file = path.join(root, step.image);
      expect(step.image.startsWith("/img/walkthroughs/studio/")).toBe(true);
      expect(step.image.endsWith(".webp")).toBe(true);
      const bytes = readFileSync(file);
      expect(webpSize(bytes)).toEqual({ width: step.width, height: step.height });
      expect(statSync(file).size, `${step.image} should be under 150 KB`).toBeLessThan(
        150 * 1024
      );
    }
  });

  it("keeps studio-window's step count and graded steps unchanged", () => {
    const lesson = readLesson(LESSON_SLUG)!;
    const split = splitLessonSource(lesson.content);
    expect(split).toHaveLength(5);
    expect(lesson.meta.activityCount).toBe(3);
    expect(lesson.meta.activitySteps).toEqual([1, 2, 3]);

    const arrangeIndex = split.findIndex((step) =>
      step.source.includes("The windows are yours to arrange")
    );
    expect(arrangeIndex).toBe(3);
    expect(split[arrangeIndex].source).toContain("<Walkthrough");
    expect(split[arrangeIndex].source).toContain("<Mcq");
  });

  it("keeps walkthrough captions out of lesson narration", () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div><p>Lesson prose stays.</p>' +
      '<section data-narration-skip><h3>Visual title</h3><p>Visual caption.</p></section>' +
      "<p>More prose.</p></div>";
    const prose = extractProseText(host.firstElementChild as HTMLElement);
    expect(prose).toContain("Lesson prose stays.");
    expect(prose).toContain("More prose.");
    expect(prose).not.toContain("Visual title");
    expect(prose).not.toContain("Visual caption");
  });
});

describe("Walkthrough component", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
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
  });

  async function render(steps: WalkthroughStep[]): Promise<void> {
    await act(async () => {
      root.render(
        React.createElement(Walkthrough, {
          title: "A tour of the Studio window",
          intro: "Three views of the Studio window.",
          steps,
        })
      );
    });
  }

  it("renders the steps in order with alt text, captions and zone labels", async () => {
    const { steps } = walkthroughSource();
    await render(steps);

    const section = container.querySelector("section");
    expect(section).not.toBeNull();
    expect(section!.hasAttribute("data-narration-skip")).toBe(true);
    expect(section!.getAttribute("aria-label")).toBe("A tour of the Studio window");
    expect(section!.textContent).toContain("Three views of the Studio window.");

    const items = Array.from(container.querySelectorAll("ol > li"));
    expect(items).toHaveLength(3);

    for (const [index, step] of steps.entries()) {
      const item = items[index];
      expect(item.textContent).toContain(step.title);
      expect(item.textContent).toContain(step.caption);
      const img = item.querySelector("figure img") as HTMLImageElement;
      expect(img).not.toBeNull();
      expect(img.getAttribute("src")).toBe(step.image);
      expect(img.getAttribute("alt")).toBe(step.alt);
      expect(img.getAttribute("width")).toBe(String(step.width));
      expect(img.getAttribute("height")).toBe(String(step.height));
      expect(img.getAttribute("loading")).toBe("lazy");
      const chips = Array.from(
        item.querySelectorAll('ul[aria-label="Coloured zones in this screenshot"] li')
      );
      expect(chips.map((chip) => chip.textContent?.trim())).toEqual(
        (step.zones ?? []).map((zone) => zone.label)
      );
    }
  });

  it("opens an enlarged view on click and closes it with Escape", async () => {
    const { steps } = walkthroughSource();
    await render(steps);

    const enlarge = container.querySelector(
      'button[aria-label="Enlarge screenshot: Turn Output on from the Window menu"]'
    ) as HTMLButtonElement;
    expect(enlarge).not.toBeNull();

    await act(async () => {
      enlarge.click();
    });

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog, "the enlarged view should open").not.toBeNull();
    const large = dialog!.querySelector("img") as HTMLImageElement;
    expect(large.getAttribute("src")).toBe(steps[1].image);
    expect(large.getAttribute("alt")).toBe(steps[1].alt);

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
