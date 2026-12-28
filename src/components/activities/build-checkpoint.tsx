"use client";

import * as React from "react";
import { CheckCircle2, Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  markActivity,
  useActivityResult,
  useStepper,
} from "@/components/activities/activity-context";
import {
  ActivityCard,
  ActionButtons,
  Feedback,
  useActivityA11y,
} from "@/components/activities/activity-shell";
import type { ActivityStatus } from "@/components/activities/activity-shell";
import { runLuau } from "@/lib/luau-runtime";
import {
  buildChecksScript,
  parseCheckResult,
  stripResultMarker,
} from "@/lib/luau-checks";
import { TouchCodeBar } from "@/components/editor/touch-code-bar";
import { useTabIndent } from "@/lib/tab-indent";
import { cn } from "@/lib/utils";

/** One visible piece of the milestone the learner has to assemble. */
export interface CheckpointPiece {
  name: string;
  detail: string;
}

interface BuildCheckpointProps {
  instruction: string;
  /** The pieces the build must contain, shown as a checklist. */
  pieces: CheckpointPiece[];
  /** Heading for the piece checklist. Defaults to the shared build heading. */
  piecesLabel?: string;
  /** Editable starting scaffold shown in the editor. */
  starterCode?: string;
  /**
   * Hidden Luau checks appended after the learner's code and run in the same
   * sandbox as the other graded activities. Every check must pass; there is no
   * accepted-answer fallback, so the checks cannot be switched off. `checkSetup`
   * optionally runs before the learner's code.
   */
  checks: string;
  checkSetup?: string;
  /** A spoiler-free nudge shown after two wrong attempts. */
  hint?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * A mid-course build milestone. The learner edits a scaffold to assemble a
 * whole working flow (here, the shop purchase flow) and hidden `check()`
 * assertions verify each piece — the catalog, the wallet check, the deduction,
 * and the result sent back to the player.
 */
export function BuildCheckpoint({
  instruction,
  pieces,
  piecesLabel,
  starterCode = "",
  checks,
  checkSetup,
  hint,
  explanation,
  label,
  alreadySolved = false,
}: BuildCheckpointProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("buildCheckpointLabel");
  const [value, setValue] = React.useState(starterCode);
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );
  const [wrongAttempts, setWrongAttempts] = React.useState(0);
  const [checking, setChecking] = React.useState(false);
  const [output, setOutput] = React.useState<string | null>(null);
  const [resultCounts, setResultCounts] = React.useState<{
    passed: number;
    total: number;
  } | null>(null);
  const indentOnTab = useTabIndent(setValue);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const check = async () => {
    if (checking) return;
    const firstTry = status === "idle";
    setChecking(true);
    setOutput(null);
    setResultCounts(null);
    const result = await runLuau(
      buildChecksScript(value, checks, checkSetup ?? "")
    );
    setChecking(false);

    // The sandbox failing to start means the learner's code never ran. Show
    // the runner problem and do not grade the attempt.
    if (result.engineFailure) {
      setOutput(result.error);
      return;
    }

    const parsed = parseCheckResult(result.output);
    const isCorrect =
      !result.error &&
      parsed !== null &&
      parsed.total > 0 &&
      parsed.passed === parsed.total;
    setResultCounts(parsed && !isCorrect ? parsed : null);
    setOutput(
      isCorrect
        ? null
        : result.error ?? (stripResultMarker(result.output) || null)
    );
    setStatus(isCorrect ? "correct" : "wrong");
    if (!isCorrect) setWrongAttempts((count) => count + 1);
    reportResult(isCorrect, firstTry);
  };

  const reset = () => {
    setValue(starterCode);
    setStatus("idle");
    setWrongAttempts(0);
    setOutput(null);
    setResultCounts(null);
  };

  const correct = status === "correct";
  const checksSummary = resultCounts
    ? t("checksPassed", { passed: resultCounts.passed, total: resultCounts.total })
    : null;
  const visibleFeedback =
    wrongAttempts >= 2 ? [hint, explanation].filter(Boolean).join(" ") : "";
  const a11yReason =
    status === "correct"
      ? explanation
      : status === "wrong"
        ? [visibleFeedback, checksSummary].filter(Boolean).join(" ") || null
        : null;
  const a11y = useActivityA11y(status, a11yReason);

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={Flag}
      status={correct ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <p className="font-medium">{instruction}</p>

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {piecesLabel ?? t("buildCheckpointPieces")}
        </p>
        <ol className="mt-2 grid gap-2 sm:grid-cols-2">
          {pieces.map((piece, index) => (
            <li
              key={piece.name}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2.5",
                correct
                  ? "border-success/40 bg-success/10"
                  : "border-border bg-muted/20"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-xs font-bold",
                  correct
                    ? "bg-success/15 text-success"
                    : "bg-primary/10 text-primary"
                )}
              >
                {correct ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  index + 1
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{piece.name}</span>
                <span className="block text-[13px] leading-relaxed text-muted-foreground">
                  {piece.detail}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <TouchCodeBar
        textareaRef={textareaRef}
        onChange={setValue}
        tone="dark"
        disabled={correct}
      />
      <textarea
        ref={textareaRef}
        value={value}
        disabled={correct}
        aria-invalid={a11y.invalid || undefined}
        aria-describedby={a11y.invalid ? a11y.errorId : undefined}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          indentOnTab(event);
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") check();
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={16}
        aria-label={resolvedLabel}
        className="mt-4 w-full resize-y rounded-lg border border-white/10 bg-[#0d1117] p-4 font-mono text-[13.5px] leading-relaxed text-zinc-200 outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
      />
      <ActionButtons
        onCheck={check}
        canCheck={!correct && !checking && value.trim().length > 0}
        checkLabel={checking ? t("running") : t("runChecks")}
        onReset={
          !checking && (status === "wrong" || value !== starterCode)
            ? reset
            : undefined
        }
      />
      {resultCounts && checksSummary && (
        <p className="mt-3 text-sm font-medium text-destructive">{checksSummary}</p>
      )}
      {output !== null && !correct && (
        <pre className="mt-4 max-h-64 overflow-auto rounded-lg bg-[#0d1117] p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-red-300">
          {output}
        </pre>
      )}
      <Feedback
        status={status}
        explanation={explanation}
        hint={hint}
        wrongAttempts={wrongAttempts}
      />
    </ActivityCard>
  );
}

markActivity(BuildCheckpoint);
