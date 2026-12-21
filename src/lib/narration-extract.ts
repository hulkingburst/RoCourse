import { isSpeakableCode } from "@/lib/narration";

/**
 * Prose extraction for lesson narration.
 *
 * Walks a rendered lesson step and returns its spoken prose — explanations,
 * headings and list items — while skipping code blocks, buttons and other
 * interactive widgets. Glossary-term words (dotted-underline terms with hover
 * popovers) ARE read, as plain words; only the popover definitions are
 * skipped. Line breaks are kept so `toNarrationText` can punctuate each
 * paragraph, heading and list item as its own sentence, and headings are
 * marked with "#" (never spoken) so they never gain a question mark.
 *
 * Shared by the lesson player (browser DOM) and the author-time audio
 * generator (server-rendered HTML parsed with jsdom), so the text that is
 * spoken in the browser and the text used to pre-generate audio come from one
 * function and cannot drift apart. Kept free of JSX and React so plain Node can
 * import it.
 */

/** Block elements that end a line (their children get a newline after). */
const BLOCK_TAGS = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "DIV",
  "SECTION",
  "TR",
  "TH",
  "TD",
]);

/** Subtrees that should never be read (code blocks, chrome, interactive controls). */
const SKIP_TAGS = new Set([
  "PRE",
  "SCRIPT",
  "STYLE",
  "BUTTON",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "AUDIO",
  "VIDEO",
  "CANVAS",
  "SVG",
  "NAV",
]);

/** Headings, so the narration pass can tell them from prose. */
const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);

/**
 * Marker that opts a subtree out of narration. Used for controls and labels
 * that live inside lesson content (an activity's title bar and status badge),
 * which would otherwise be read as if they were prose.
 */
const NARRATION_SKIP_ATTRIBUTE = "data-narration-skip";

/** DOM node types, as numbers so jsdom and browsers need no shared globals. */
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export function extractProseText(root: HTMLElement | null): string {
  if (!root) return "";
  const parts: string[] = [];

  const push = (text: string) => {
    parts.push(text);
  };
  const breakLine = () => {
    if (parts.length > 0 && parts[parts.length - 1] !== "\n") parts.push("\n");
  };

  /** Raw concatenated text of a subtree (no element filtering). */
  const rawText = (rootNode: Node): string => {
    if (rootNode.nodeType === TEXT_NODE) return (rootNode.nodeValue ?? "").trim();
    if (rootNode.nodeType !== ELEMENT_NODE) return "";
    return Array.from((rootNode as HTMLElement).childNodes).map(rawText).join(" ");
  };

  /**
   * Pushes inline (non-block) text of a subtree to `parts`, respecting the
   * same skip rules as the main walk: quiet for whole code blocks and activity
   * controls, spoken for glossary-term words, silent for heading "#" glyph
   * links. Inline code is spoken only when it reads as a term ("LocalPlayer");
   * real snippets stay silent for the learner to read.
   */
  const pushInline = (rootNode: Node): void => {
    const walk = (node: Node): void => {
      if (node.nodeType === TEXT_NODE) {
        const t = (node.nodeValue ?? "").trim();
        if (t) push(t);
        return;
      }
      if (node.nodeType !== ELEMENT_NODE) return;
      const element = node as HTMLElement;
      const tag = element.tagName;
      // Chrome that lives inside lesson markup opts out of narration.
      if (element.hasAttribute(NARRATION_SKIP_ATTRIBUTE)) return;
      if (tag === "CODE") {
        if (!element.closest("pre") && isSpeakableCode(element.textContent)) {
          for (const child of Array.from(element.childNodes)) walk(child);
        }
        return;
      }
      if (SKIP_TAGS.has(tag)) {
        // Glossary-term triggers are buttons, but they hold a readable word —
        // descend into their children rather than re-processing the button.
        if (tag === "BUTTON" && element.hasAttribute("data-glossary-term")) {
          for (const child of Array.from(element.childNodes)) walk(child);
        }
        return;
      }
      if (tag === "A" && rawText(element).trim() === "#") return;
      for (const child of Array.from(element.childNodes)) walk(child);
    };
    walk(rootNode);
  };

  const visit = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      const t = (node.nodeValue ?? "").trim();
      if (t) push(t);
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const element = node as HTMLElement;
    const tag = element.tagName;
    // Chrome that lives inside lesson markup opts out of narration.
    if (element.hasAttribute(NARRATION_SKIP_ATTRIBUTE)) return;
    if (tag === "CODE") {
      if (!element.closest("pre") && isSpeakableCode(element.textContent)) {
        pushInline(element);
      }
      return;
    }
    if (SKIP_TAGS.has(tag)) {
      // Glossary-term triggers are buttons, but they hold a readable word —
      // they're the dotted-underline term itself (the popover is separate).
      if (tag === "BUTTON" && element.hasAttribute("data-glossary-term")) {
        pushInline(element);
      }
      return;
    }
    // Skip headings' hidden "#" anchor glyphs (the "link to heading" marker).
    if (tag === "A" && rawText(element).trim() === "#") return;
    // Headings keep a marker so the narration pass treats them as headings.
    if (HEADING_TAGS.has(tag)) {
      const before = parts.length;
      pushInline(element);
      if (parts.length > before) {
        parts.splice(before, 0, "#");
        breakLine();
      }
      return;
    }
    // Treat each list item as its own sentence: text is read in place, then a
    // period is tacked on so the narrative pauses at every bullet.
    if (tag === "LI") {
      const before = parts.length;
      pushInline(element);
      if (parts.length > before) {
        const lastIndex = parts.length - 1;
        const last = parts[lastIndex].replace(/[,;:]+$/, "");
        parts[lastIndex] = last;
        if (!/[.!?]$/.test(last)) push(".");
      }
      breakLine();
      return;
    }
    for (const child of Array.from(element.childNodes)) visit(child);
    if (BLOCK_TAGS.has(tag)) breakLine();
  };

  visit(root);
  return parts
    .join(" ")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]+\./g, ".")
    .trim();
}
