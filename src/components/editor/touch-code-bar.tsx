"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  applyInsert,
  applyNewline,
  applyTabIndent,
  type InsertResult,
} from "@/lib/tab-indent";
import { cn } from "@/lib/utils";

/** The narrow breakpoint used everywhere else in the layout. */
const NARROW = "(max-width: 767px)";
const COARSE = "(pointer: coarse)";

/**
 * Every symbol the bar inserts. The glyph is the visible label; `after` wraps
 * the selection when there is one, so `{` on selected text gives `{text}`.
 */
const SYMBOLS: readonly {
  label:
    | "openBrace"
    | "closeBrace"
    | "openBracket"
    | "closeBracket"
    | "openParen"
    | "closeParen"
    | "doubleQuote"
    | "singleQuote"
    | "equals"
    | "comma"
    | "period"
    | "colon";
  glyph: string;
  after?: string;
}[] = [
  { label: "openBrace", glyph: "{", after: "}" },
  { label: "closeBrace", glyph: "}" },
  { label: "openBracket", glyph: "[", after: "]" },
  { label: "closeBracket", glyph: "]" },
  { label: "openParen", glyph: "(", after: ")" },
  { label: "closeParen", glyph: ")" },
  { label: "doubleQuote", glyph: '"', after: '"' },
  { label: "singleQuote", glyph: "'", after: "'" },
  { label: "equals", glyph: "=" },
  { label: "comma", glyph: "," },
  { label: "period", glyph: "." },
  { label: "colon", glyph: ":" },
];

type Tone = "theme" | "dark";

const TONES: Record<Tone, { bar: string; key: string }> = {
  theme: {
    bar: "border-border bg-muted/50",
    key: "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-border",
  },
  dark: {
    bar: "border-white/10 bg-white/[0.04]",
    key: "text-zinc-400 hover:bg-white/10 hover:text-zinc-100 active:bg-white/15",
  },
};

/**
 * True on a touch screen (coarse pointer) or in a narrow window. A touch laptop
 * keeps the bar at any width, because its on-screen keyboard still has no Tab.
 * Starts false so the server and the first client paint agree, then updates.
 */
function useShowCodeBar(): boolean {
  const [show, setShow] = React.useState(false);

  React.useEffect(() => {
    const coarse = window.matchMedia(COARSE);
    const narrow = window.matchMedia(NARROW);
    const update = () => setShow(coarse.matches || narrow.matches);
    update();
    coarse.addEventListener("change", update);
    narrow.addEventListener("change", update);
    return () => {
      coarse.removeEventListener("change", update);
      narrow.removeEventListener("change", update);
    };
  }, []);

  return show;
}

/**
 * Touch keyboard aid shown above a code editor: indent, outdent, brackets,
 * quotes, common symbols and a newline. The phone keyboard has no Tab key, and
 * its symbol layer hides the brackets learners need most.
 *
 * The bar edits the textarea's selection through the same helpers the Tab key
 * uses, then hands the new text to the controlled editor. Pointer presses never
 * move focus, and the caret is put back after React re-renders, so the keyboard
 * stays open and typing continues where it left off. Tab and Ctrl+Enter inside
 * the editor are untouched.
 */
export function TouchCodeBar({
  textareaRef,
  onChange,
  tone = "theme",
  disabled = false,
}: {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  tone?: Tone;
  /** The editor is locked, so every key would be a silent no-op. */
  disabled?: boolean;
}) {
  const t = useTranslations("codeBar");
  const visible = useShowCodeBar();

  const edit = React.useCallback(
    (result: InsertResult | null) => {
      const element = textareaRef.current;
      if (!element || !result) return;
      onChange(result.value);
      element.focus({ preventScroll: true });
      const { start, end } = result;
      // React owns the value, so the caret can only be restored after it has
      // re-rendered the textarea with the new text.
      requestAnimationFrame(() => {
        element.setSelectionRange(start, end);
      });
    },
    [onChange, textareaRef]
  );

  const read = () => {
    const element = textareaRef.current;
    if (!element || element.disabled || element.readOnly) return null;
    return {
      value: element.value,
      start: element.selectionStart,
      end: element.selectionEnd,
    };
  };

  if (!visible || disabled) return null;

  const insert = (before: string, after = "") => {
    const found = read();
    if (!found) return;
    edit(
      applyInsert(found.value, found.start, found.end, before, after)
    );
  };

  const indent = (outdent: boolean) => {
    const found = read();
    if (!found) return;
    edit(applyTabIndent(found.value, found.start, found.end, outdent));
  };

  const newline = () => {
    const found = read();
    if (!found) return;
    edit(applyNewline(found.value, found.start, found.end));
  };

  const keyClass = cn(
    "shrink-0 rounded px-2 py-1 font-mono text-xs leading-none transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
    "motion-reduce:transition-none",
    TONES[tone].key
  );

  // The press is claimed on pointerdown so the button never takes focus from
  // the editor; the click still fires and inserts the character.
  const keepFocus = (event: React.PointerEvent<HTMLButtonElement>) =>
    event.preventDefault();

  return (
    <div
      role="toolbar"
      aria-label={t("label")}
      data-narration-skip
      className={cn(
        "mt-3 mb-2 flex items-center gap-0.5 overflow-x-auto rounded-md border px-1 py-1 overscroll-x-contain",
        TONES[tone].bar
      )}
    >
      <button
        type="button"
        onPointerDown={keepFocus}
        onClick={() => indent(false)}
        aria-label={t("indent")}
        className={keyClass}
      >
        Tab
      </button>
      <button
        type="button"
        onPointerDown={keepFocus}
        onClick={() => indent(true)}
        aria-label={t("outdent")}
        className={keyClass}
      >
        ⇧Tab
      </button>
      {SYMBOLS.map((key) => (
        <button
          key={key.label}
          type="button"
          onPointerDown={keepFocus}
          onClick={() => insert(key.glyph, key.after ?? "")}
          aria-label={t(key.label)}
          className={keyClass}
        >
          {key.glyph}
        </button>
      ))}
      <button
        type="button"
        onPointerDown={keepFocus}
        onClick={newline}
        aria-label={t("newline")}
        className={keyClass}
      >
        ↵
      </button>
    </div>
  );
}
