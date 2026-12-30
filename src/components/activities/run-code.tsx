"use client";

import * as React from "react";
import { Play } from "lucide-react";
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
import { LuauErrorHelp } from "@/components/lessons/luau-error-help";
import { runLuau, type LuauRunResult } from "@/lib/luau-runtime";
import {
  buildChecksScript,
  parseCheckResult,
  stripResultMarker,
} from "@/lib/luau-checks";
import { TouchCodeBar } from "@/components/editor/touch-code-bar";
import { useTabIndent } from "@/lib/tab-indent";

interface RunCodeProps {
  instruction: string;
  /** Code the learner starts with and can edit before running. */
  starterCode?: string;
  /**
   * Luau code appended after the learner's code, run as a hidden test harness.
   * Each test calls `check(condition, message)`. The learner's code runs first,
   * so it can define functions the checks call. `__log` holds every line the
   * learner printed (via `print`), handy for output assertions.
   *
   * Example checks:
   *   check(double(4) == 8, "double(4) should be 8")
   *   check(__log[1] == "Hello", "your code should print Hello")
   */
  checks: string;
  /**
   * Optional Luau setup code placed before the learner's code, e.g. stand-in
   * globals or counters used by the hidden checks. It is not shown to the
   * learner.
   */
  checkSetup?: string;
  /** A spoiler-free nudge shown dimmed under the instruction. */
  hint?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * "Write real Luau and it actually runs" — the learner edits a script which is
 * executed in the in-browser Luau WASM sandbox against hidden `check()` calls.
 * All checks must pass to unlock the step. This is the one activity that
 * exercises the true runtime rather than string comparison.
 */
export function RunCode({
  instruction,
  starterCode = "",
  checks,
  checkSetup,
  hint,
  explanation,
  label,
  alreadySolved = false,
}: RunCodeProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("runCodeLabel");
  const [value, setValue] = React.useState(starterCode);
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );
  const [running, setRunning] = React.useState(false);
  const [output, setOutput] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [resultCounts, setResultCounts] = React.useState<{
    passed: number;
    total: number;
  } | null>(null);
  const indentOnTab = useTabIndent(setValue);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const run = async () => {
    if (running) return;
    const firstTry = status === "idle";
    setRunning(true);
    setStatus("idle");
    setResultCounts(null);
    const result = await runLuau(buildChecksScript(value, checks, checkSetup));
    setRunning(false);
    setErrorMessage(result.error);

    // The sandbox failing to start means the code never ran — show that as a
    // runner problem, not as a wrong answer, so it does not queue the step for
    // review or count against the learner.
    if (result.engineFailure) {
      setOutput(displayOutput(result));
      setResultCounts(null);
      return;
    }

    const parsed = parseCheckResult(result.output);
    const correct =
      !result.error && parsed !== null && parsed.total > 0 &&
      parsed.passed === parsed.total;

    setOutput(displayOutput(result));
    setResultCounts(correct || result.error ? null : parsed);
    setStatus(correct ? "correct" : "wrong");
    reportResult(correct, firstTry);
  };

  const reset = () => {
    setValue(starterCode);
    setOutput(null);
    setErrorMessage(null);
    setResultCounts(null);
    setStatus("idle");
  };

  const correct = status === "correct";
  const checksSummary = resultCounts
    ? t("checksPassed", { passed: resultCounts.passed, total: resultCounts.total })
    : null;
  const a11yReason =
    status === "correct"
      ? explanation
      : status === "wrong"
        ? [explanation, checksSummary].filter(Boolean).join(" ") || null
        : null;
  const a11y = useActivityA11y(status, a11yReason);

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={Play}
      status={correct ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <p className="font-medium">{instruction}</p>
      {hint && (
        <p className="mt-2 text-sm text-muted-foreground">Hint: {hint}</p>
      )}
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
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") run();
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={7}
        aria-label={resolvedLabel}
        className="mt-4 w-full resize-y rounded-lg border border-white/10 bg-[#0d1117] p-4 font-mono text-[13.5px] leading-relaxed text-zinc-200 outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
      />
      <ActionButtons
        onCheck={run}
        canCheck={!running && !correct && value.trim().length > 0}
        onReset={!running && (output !== null || status === "wrong") ? reset : undefined}
        checkLabel={running ? t("running") : t("run")}
      />
      {resultCounts && !correct && checksSummary && (
        <p className="mt-3 text-sm font-medium text-destructive">{checksSummary}</p>
      )}
      {output !== null && (
        <div
          className={`mt-4 rounded-lg bg-[#0d1117] p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap ${
            correct ? "text-zinc-200" : "text-red-300"
          }`}
        >
          {output || "(no output)"}
        </div>
      )}
      {errorMessage && (
        <div className="mt-3">
          <LuauErrorHelp message={errorMessage} />
        </div>
      )}
      <Feedback
        status={status}
        explanation={explanation}
      />
    </ActivityCard>
  );
}

markActivity(RunCode);

function displayOutput(result: LuauRunResult): string {
  if (result.error) return result.error;
  return stripResultMarker(result.output);
}
