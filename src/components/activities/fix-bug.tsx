"use client";

import * as React from "react";
import { Bug } from "lucide-react";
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
  isAnswerMatch,
  generateHint,
  answerPreview,
  type AnswerSpec,
} from "@/components/activities/grading";
import { Mcq } from "@/components/activities/mcq";
import { TouchCodeBar } from "@/components/editor/touch-code-bar";
import { useTabIndent } from "@/lib/tab-indent";

interface FixBugProps {
  /** The buggy code. Rendered above the editor/options. */
  children: React.ReactNode;
  question?: string;
  /** MCQ mode: the wrong-pick options. */
  options?: string[];
  /** MCQ mode: index of the correct option. */
  answer?: number;
  /**
   * Type mode: the accepted fixed version(s). When provided, the learner types
   * the fix instead of picking an option.
   */
  fix?: AnswerSpec;
  /** Type mode: the prompt shown above the editor. */
  instruction?: string;
  /**
   * Type mode: when true, a leading `local` keyword is required. Use for bugs
   * where the missing local IS the bug (otherwise local is treated as optional).
   */
  requireLocal?: boolean;
  placeholder?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * Find the bug. Shows broken code and either asks the learner to pick what's
 * wrong (MCQ) or, when `fix` is provided, to type the corrected line(s).
 */
export function FixBug({
  children,
  question = "What's the bug?",
  options,
  answer,
  fix,
  instruction = "Type the fixed line.",
  requireLocal = false,
  placeholder = "local …",
  explanation,
  label,
  alreadySolved = false,
}: FixBugProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("fixBugLabel");
  const resolvedQuestion = question === "What's the bug?" ? t("whatsTheBug") : question;
  const resolvedInstruction =
    instruction === "Type the fixed line." ? t("typeFixedLine") : instruction;
  const [value, setValue] = React.useState("");
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );
  const [wrongAttempts, setWrongAttempts] = React.useState(0);
  const indentOnTab = useTabIndent(setValue);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const isTypeMode = fix !== undefined;

  const check = () => {
    const correct = isAnswerMatch(value, fix!, { strictLocal: requireLocal });
    const firstTry = status === "idle";
    setStatus(correct ? "correct" : "wrong");
    if (!correct) setWrongAttempts((count) => count + 1);
    reportResult(correct, firstTry);
  };

  const reset = () => {
    setValue("");
    setStatus("idle");
    setWrongAttempts(0);
  };

  const correct = status === "correct";
  const acceptedFirst = answerPreview(fix ?? "");
  const hint =
    status === "wrong" && isTypeMode
      ? generateHint(value, fix!, { strictLocal: requireLocal }, t)
      : undefined;
  const a11yReason =
    status === "correct"
      ? explanation
      : status === "wrong" && wrongAttempts >= 2
        ? [hint, explanation].filter(Boolean).join(" ")
        : null;
  const a11y = useActivityA11y(status, a11yReason);

  if (!isTypeMode) {
    return (
      <div className="space-y-4">
        <div className="overflow-hidden rounded-lg bg-[#0d1117]/60 p-1">{children}</div>
        <Mcq
          question={resolvedQuestion}
          options={options ?? []}
          answer={answer ?? 0}
          explanation={explanation}
          label={resolvedLabel}
          alreadySolved={alreadySolved}
        />
      </div>
    );
  }

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={Bug}
      status={correct ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <div className="overflow-hidden rounded-lg bg-[#0d1117]/60 p-1">{children}</div>
      <p className="mt-4 font-medium">{resolvedInstruction}</p>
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
        aria-label={resolvedInstruction}
        className="mt-3 w-full resize-y rounded-lg border border-input bg-transparent p-3 font-mono text-[14px] leading-relaxed outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
      />
      <ActionButtons
        onCheck={check}
        canCheck={!correct && value.trim().length > 0}
        onReset={status === "wrong" ? reset : undefined}
        checkLabel={t("checkFix")}
      />
      <Feedback
        status={status}
        explanation={explanation}
        correctAnswer={!correct ? acceptedFirst : undefined}
        hint={hint}
        wrongAttempts={wrongAttempts}
      />
    </ActivityCard>
  );
}

markActivity(FixBug);
