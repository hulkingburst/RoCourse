"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { useProgressStore } from "@/lib/progress-store";
import { MAX_NOTE_LENGTH, cleanNoteText } from "@/lib/notes";

/**
 * Private note box for the active lesson step. The saved note is read from the
 * progress store, so it appears again when the learner returns to the step.
 * Saving stores the note with progress; it never leaves the learner's own data.
 */
export function StepNote({ slug, step }: { slug: string; step: number }) {
  const t = useTranslations("lesson");
  const saved = useProgressStore(
    (state) => state.notes?.[slug]?.[String(step)] ?? ""
  );
  const setStepNote = useProgressStore((state) => state.setStepNote);
  const [draft, setDraft] = React.useState<string | null>(null);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const value = draft ?? saved;
  const cleaned = cleanNoteText(value);
  const hasChanges = cleaned !== saved;
  const inputId = `step-note-${slug}-${step}`;
  const hintId = `${inputId}-hint`;

  const commit = (announce: boolean) => {
    if (!hasChanges) return;
    setStepNote(slug, step, cleaned);
    setDraft(null);
    setSavedNotice(announce);
  };

  const clear = () => {
    setStepNote(slug, step, "");
    setDraft(null);
    setSavedNotice(false);
  };

  return (
    <div className="mt-6 rounded-lg border border-border bg-card p-4">
      <label
        htmlFor={inputId}
        className="text-sm font-medium text-foreground"
      >
        {t("noteTitle")}
      </label>
      <textarea
        id={inputId}
        value={value}
        maxLength={MAX_NOTE_LENGTH}
        rows={3}
        placeholder={t("notePlaceholder")}
        aria-describedby={hintId}
        onChange={(event) => {
          setDraft(event.target.value);
          setSavedNotice(false);
        }}
        onBlur={() => commit(true)}
        className="mt-2 w-full resize-y rounded-lg border border-input bg-transparent p-3 text-sm leading-relaxed outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p id={hintId} className="text-xs text-muted-foreground">
          {t("noteHint")}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">
            {value.length}/{MAX_NOTE_LENGTH}
          </span>
          {(saved || value.trim().length > 0) && (
            <button
              type="button"
              onClick={clear}
              className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("noteClear")}
            </button>
          )}
          <button
            type="button"
            onClick={() => commit(true)}
            disabled={!hasChanges}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("noteSave")}
          </button>
        </div>
      </div>
      {savedNotice && !hasChanges && (
        <p role="status" aria-live="polite" className="mt-1 text-xs text-success">
          {t("noteSaved")}
        </p>
      )}
    </div>
  );
}
