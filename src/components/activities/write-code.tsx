"use client";

import * as React from "react";
import { Code2 } from "lucide-react";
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
import {
  isAnswerCorrect,
  generateHint,
  answerPreview,
  type AnswerSpec,
} from "@/components/activities/grading";
import { LuauErrorHelp } from "@/components/lessons/luau-error-help";
import { runLuau } from "@/lib/luau-runtime";
import {
  buildChecksScript,
  parseCheckResult,
  stripResultMarker,
} from "@/lib/luau-checks";
import { TouchCodeBar } from "@/components/editor/touch-code-bar";
import { useTabIndent } from "@/lib/tab-indent";

interface WriteCodeProps {
  instruction: string;
  answer: AnswerSpec;
  /** Read-only context shown above the editor (e.g. the rest of the script). */
  starterCode?: string;
  /**
   * When true, a leading `local` keyword is required. Use when the exercise
   * specifically asks for a declaration (otherwise local is treated as optional).
   */
  requireLocal?: boolean;
  /**
   * Luau code appended after the learner's answer and run as a hidden test
   * harness. When provided, grading runs the answer in the WASM sandbox and all
   * `check()` calls must pass — instead of the tolerant string comparison.
   * `__log` holds every line the answer printed.
   *
   * Example:
   *   check(__log[1] == "Hello", "your code should print Hello")
   */
  checks?: string;
  /**
   * Luau code that runs before the answer when `checks` grade it. Use it when
   * the visible starter code uses Roblox objects the sandbox does not have.
   */
  checkSetup?: string;
  /**
   * A nudge shown after two wrong attempts, before the answer reveal. Activities
   * graded by `checks` get no generated hint, so they can pass one here.
   */
  hint?: string;
  placeholder?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * Write one line (or a short snippet) in a small code editor. The student types
 * only the missing section; grading is a tolerant comparison against accepted
 * answers so equivalent spacing and case are fine.
 */
export function WriteCode({
  instruction,
  answer,
  starterCode,
  requireLocal = false,
  checks,
  checkSetup,
  hint: hintProp,
  placeholder = "local …",
  explanation,
  label,
  alreadySolved = false,
}: WriteCodeProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("writeCodeLabel");
  const [value, setValue] = React.useState("");
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );
  const [wrongAttempts, setWrongAttempts] = React.useState(0);
  const [checking, setChecking] = React.useState(false);
  const [hiddenOutput, setHiddenOutput] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const indentOnTab = useTabIndent(setValue);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const check = async () => {
    if (checking) return;
    let correct: boolean;
    const firstTry = status === "idle";

    if (checks) {
      setChecking(true);
      const result = await runLuau(
        buildChecksScript(value, checks, checkSetup ?? "")
      );
      setChecking(false);

      // The sandbox failing to start is not a wrong answer — the learner's
      // code never ran. Grade the typed snippet the tolerant way the
      // non-runtime exercises are graded instead, so a correct answer still
      // unlocks the step (and an engine failure is never held against them).
      if (result.engineFailure) {
        const accepted = isAnswerCorrect(value, answer, {
          strictLocal: requireLocal,
        });
        if (accepted) {
          setStatus("correct");
          setHiddenOutput(null);
          setErrorMessage(null);
          reportResult(true, firstTry);
        } else {
          setHiddenOutput(result.error ?? null);
          setErrorMessage(result.error ?? null);
        }
        return;
      }

      const parsed = parseCheckResult(result.output);
      correct = !result.error && parsed !== null && parsed.total > 0 &&
        parsed.passed === parsed.total;
      setHiddenOutput(result.error ?? (stripResultMarker(result.output) || null));
      setErrorMessage(result.error ?? null);
    } else {
      correct = isAnswerCorrect(value, answer, { strictLocal: requireLocal });
    }

    setStatus(correct ? "correct" : "wrong");
    if (!correct) setWrongAttempts((count) => count + 1);
    reportResult(correct, firstTry);
  };

  const reset = () => {
    setValue("");
    setStatus("idle");
    setWrongAttempts(0);
    setHiddenOutput(null);
    setErrorMessage(null);
  };

  const correct = status === "correct";
  const acceptedFirst = answerPreview(answer);
  // A run-graded exercise has no single-line answer to diagnose, so it uses the
  // hint its lesson provides instead of the generated one.
  const generatedHint =
    status === "wrong" && !checks
      ? generateHint(value, answer, { strictLocal: requireLocal }, t)
      : undefined;
  const visibleHint = generatedHint ?? hintProp;
  const a11yReason =
    status === "correct"
      ? explanation
      : status === "wrong" && wrongAttempts >= 2
        ? [visibleHint, explanation].filter(Boolean).join(" ")
        : null;
  const a11y = useActivityA11y(status, a11yReason);

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={Code2}
      status={correct ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <p className="font-medium">{instruction}</p>
      {starterCode && (
        <pre className="mt-4 overflow-x-auto rounded-lg bg-[#0d1117] p-4 font-mono text-[13.5px] leading-relaxed text-zinc-200">
          <code>{starterCode}</code>
        </pre>
      )}
      <TouchCodeBar
        textareaRef={textareaRef}
        onChange={setValue}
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
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={2}
        aria-label={placeholder}
        className="mt-4 w-full resize-y rounded-lg border border-input bg-transparent p-3 font-mono text-[14px] leading-relaxed outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
      />
      <ActionButtons
        onCheck={check}
        canCheck={!correct && !checking && value.trim().length > 0}
        checkLabel={checks ? t("runChecks") : t("checkAnswer")}
        onReset={status === "wrong" ? reset : undefined}
      />
      {checks && hiddenOutput !== null && (
        <>
          <pre className="mt-4 max-h-48 overflow-auto rounded-lg bg-[#0d1117] p-3 font-mono text-[13px] leading-relaxed text-zinc-300">
            {hiddenOutput}
          </pre>
          {errorMessage && (
            <div className="mt-3">
              <LuauErrorHelp message={errorMessage} />
            </div>
          )}
        </>
      )}
      <Feedback
        status={status}
        explanation={explanation}
        correctAnswer={!correct && !checks ? acceptedFirst : undefined}
        hint={generatedHint ?? hintProp}
        wrongAttempts={wrongAttempts}
      />
    </ActivityCard>
  );
}

markActivity(WriteCode);
