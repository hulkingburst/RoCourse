/**
 * Prose extraction for lesson search.
 *
 * Turns a lesson's MDX body into plain sentences that include inline code.
 * Fenced code blocks, JSX component tags and their props, expressions and
 * headings are left out: code samples are not prose, headings are indexed
 * separately, and props often hold starter code, answers or hidden checks.
 * Text inside step wrappers and callouts is kept because learners read it, and
 * inline code (`task.wait(1)`) stays inside the sentence that mentions it.
 */

const SENTINEL = "\u0000";

const ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "etc",
  "vs",
  "approx",
  "fig",
  "dr",
  "mr",
  "mrs",
  "ms",
  "st",
]);

/** Index of the next run of exactly `length` backticks, or -1. */
function findBacktickRun(text: string, from: number, length: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] !== "`") continue;
    let run = 1;
    while (text[i + run] === "`") run += 1;
    if (run === length) return i;
    i += run - 1;
  }
  return -1;
}

/** Removes fenced code blocks (``` / ~~~) line by line. */
function stripFencedCode(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;

  for (const line of lines) {
    if (fence) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      out.push("");
      continue;
    }
    const open = /^\s*(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1][0], length: open[1].length };
      out.push("");
      continue;
    }
    out.push(line);
  }

  return out.join("\n");
}

/**
 * Index just past the `>` that closes a JSX/HTML tag starting at `start`.
 * Quotes and `{...}` attribute expressions are tracked so `>` inside a prop
 * value (for example `explanation="the > 0 check"`) does not end the tag.
 */
function tagEnd(source: string, start: number): number {
  let quote: string | null = null;
  let braces = 0;
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\" && quote !== "`") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      braces += 1;
    } else if (ch === "}") {
      if (braces > 0) braces -= 1;
    } else if (ch === ">" && braces === 0) {
      return i + 1;
    }
  }
  return -1;
}

/** Index just past the matching `}` for an MDX `{...}` expression, or -1. */
function expressionEnd(source: string, start: number): number {
  let quote: string | null = null;
  let depth = 1;
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\" && quote !== "`") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Drops JSX tags, HTML comments and MDX expressions while keeping the text
 * between them. Inline code spans are copied verbatim so symbols inside them
 * (`<file>`, `{`, `#`) are never mistaken for MDX syntax.
 */
function stripMdxSyntax(source: string): string {
  const out: string[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    if (ch === "`") {
      let run = 1;
      while (source[i + run] === "`") run += 1;
      const close = findBacktickRun(source, i + run, run);
      if (close !== -1) {
        out.push(source.slice(i, close + run));
        i = close + run;
      } else {
        out.push(source.slice(i, i + run));
        i += run;
      }
      continue;
    }

    if (ch === "<") {
      if (source.startsWith("<!--", i)) {
        const end = source.indexOf("-->", i + 4);
        if (end !== -1) {
          out.push("\n");
          i = end + 3;
          continue;
        }
      }
      const next = source[i + 1] ?? "";
      if (next === "/" || /[A-Za-z]/.test(next)) {
        const end = tagEnd(source, i);
        if (end !== -1) {
          out.push("\n");
          i = end;
          continue;
        }
      }
      out.push(ch);
      i += 1;
      continue;
    }

    if (ch === "{") {
      const end = expressionEnd(source, i);
      if (end !== -1) {
        out.push(" ");
        i = end;
        continue;
      }
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

/**
 * Splits cleaned MDX text into prose blocks. Headings, rules and table
 * separators are skipped; list items, blockquotes and table rows become their
 * own blocks so each one can be split into sentences on its own.
 */
function proseBlocks(source: string): string[] {
  const blocks: string[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push(paragraph.join(" "));
      paragraph = [];
    }
  };

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      flush();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flush();
      continue;
    }
    const list = /^([-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (list) {
      flush();
      blocks.push(list[2]);
      continue;
    }
    if (line.startsWith(">")) {
      flush();
      const quoted = line.replace(/^>\s?/, "").trim();
      if (quoted) blocks.push(quoted);
      continue;
    }
    if (line.startsWith("|")) {
      flush();
      if (/^\|?[\s:|-]+\|?$/.test(line)) continue;
      const cells = line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean);
      if (cells.length > 0) blocks.push(cells.join(" — "));
      continue;
    }
    paragraph.push(line);
  }

  flush();
  return blocks;
}

/**
 * Replaces inline code with sentinel tokens, strips markdown formatting and
 * decodes entities. The tokens protect code punctuation (`task.wait(1)`) from
 * the sentence splitter and emphasis cleanup.
 */
function cleanupInline(block: string, tokens: string[]): string {
  let text = "";
  let i = 0;

  while (i < block.length) {
    if (block[i] === "`") {
      let run = 1;
      while (block[i + run] === "`") run += 1;
      const close = findBacktickRun(block, i + run, run);
      if (close !== -1) {
        let code = block.slice(i + run, close);
        if (
          code.length >= 2 &&
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1);
        }
        tokens.push(code.trim());
        text += `${SENTINEL}${tokens.length - 1}${SENTINEL}`;
        i = close + run;
        continue;
      }
      text += block.slice(i, i + run);
      i += run;
      continue;
    }
    text += block[i];
    i += 1;
  }

  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w_])_([^_\s][^_]*?)_(?!\w)/g, "$1$2")
    .replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g, "$1")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits one cleaned block into sentences, keeping code tokens intact. */
function splitSentences(block: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < block.length; i += 1) {
    const ch = block[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;

    const mark = i;
    let end = i + 1;
    while (end < block.length && /[.!?]/.test(block[end])) end += 1;
    while (end < block.length && /["'”’)\]]/.test(block[end])) end += 1;

    // A boundary needs whitespace or the end of the block, so decimals and
    // dotted names such as 3.14 or init.lua stay in one piece.
    if (end < block.length && !/\s/.test(block[end])) {
      i = end - 1;
      continue;
    }

    if (ch === ".") {
      const before = block.slice(start, mark);
      const word = /([A-Za-z.]+)$/.exec(before)?.[1]?.toLowerCase() ?? "";
      if (ABBREVIATIONS.has(word) || /^[a-z]$/.test(word)) {
        i = end - 1;
        continue;
      }
    }

    const sentence = block.slice(start, end).trim();
    if (sentence) sentences.push(sentence);
    start = end;
    while (start < block.length && /\s/.test(block[start])) start += 1;
    i = start - 1;
  }

  const tail = block.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

/** Puts inline code back where its sentinel token stood. */
function restoreTokens(text: string, tokens: string[]): string {
  return text.replace(
    new RegExp(`${SENTINEL}(\\d+)${SENTINEL}`, "g"),
    (_match, index: string) => tokens[Number(index)] ?? ""
  );
}

/**
 * Returns the searchable sentences of one lesson body in reading order.
 * Keeps prose and inline code; drops fenced code, headings and component props.
 */
export function extractProseSentences(content: string): string[] {
  if (!content.trim()) return [];

  const stripped = stripMdxSyntax(stripFencedCode(content));
  const sentences: string[] = [];
  const seen = new Set<string>();

  for (const block of proseBlocks(stripped)) {
    const tokens: string[] = [];
    // A numbered paragraph such as "**2. Allocation churn.**" arrives here as
    // "2. Allocation churn." — drop the leading number so it adds no fragment.
    const cleaned = cleanupInline(block, tokens).replace(/^\d+\.\s+/, "");
    if (!cleaned) continue;

    for (const raw of splitSentences(cleaned)) {
      const sentence = restoreTokens(raw, tokens)
        .replace(/\s+/g, " ")
        .replace(/^[—–-]\s*/, "")
        .replace(/\s+([,.;:!?])/g, "$1")
        .trim();
      if (sentence.length < 2 || !/[A-Za-z0-9]/.test(sentence)) continue;
      if (seen.has(sentence)) continue;
      seen.add(sentence);
      sentences.push(sentence);
    }
  }

  return sentences;
}
