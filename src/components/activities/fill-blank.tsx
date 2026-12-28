"use client";

import * as React from "react";
import { Type } from "lucide-react";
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
  answerPreview,
  joinGapAnswers,
  splitPromptGaps,
  type AnswerSpec,
} from "@/components/activities/grading";
import { cn } from "@/lib/utils";

interface FillBlankProps {
  /** The sentence with one or more `____` gaps; each gap gets its own input. */
  prompt: string;
  answer: AnswerSpec;
  placeholder?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * Fill in the blank. Every `____` in `prompt` renders as an inline text input so
 * the learner fills each gap in the sentence itself. The inputs are joined with
 * the same ` / ` separator the content uses in its accepted answer, so one
 * grader handles a single gap and several gaps alike.
 */
export function FillBlank({
  prompt,
  answer,
  placeholder = "Type here…",
  explanation,
  label,
  alreadySolved = false,
}: FillBlankProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("fillBlankLabel");
  const resolvedPlaceholder =
    placeholder === "Type here…" ? t("fillBlankPlaceholder") : placeholder;
  const parts = splitPromptGaps(prompt);
  const [values, setValues] = React.useState<string[]>(() =>
    parts.slice(1).map(() => "")
  );
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );
  const inputRef = React.useRef<HTMLInputElement>(null);
  const a11y = useActivityA11y(status, explanation);

  const value = joinGapAnswers(values);

  const check = () => {
    const correct = isAnswerCorrect(value, answer);
    const firstTry = status === "idle";
    setStatus(correct ? "correct" : "wrong");
    reportResult(correct, firstTry);
  };

  const reset = () => {
    setValues(parts.slice(1).map(() => ""));
    setStatus("idle");
  };

  const correct = status === "correct";
  const acceptedFirst = answerPreview(answer);

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={Type}
      status={correct ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <p className="font-medium leading-relaxed">
        {parts.map((part, index) => (
          <React.Fragment key={index}>
            {part}
            {index < parts.length - 1 && (
              <input
                ref={index === 0 ? inputRef : undefined}
                value={values[index] ?? ""}
                disabled={correct}
                aria-invalid={a11y.invalid || undefined}
                aria-describedby={a11y.invalid ? a11y.errorId : undefined}
                onChange={(event) => {
                  const next = [...values];
                  next[index] = event.target.value;
                  setValues(next);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") check();
                }}
                placeholder={resolvedPlaceholder}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label={resolvedPlaceholder}
                className={cn(
                  "mx-1 inline-block w-32 rounded-md border-b-2 bg-transparent px-1.5 py-0.5 text-center font-mono text-[15px] outline-none transition-colors placeholder:text-muted-foreground/50 disabled:opacity-60",
                  correct
                    ? "border-success text-success"
                    : "border-primary/60 focus:border-primary"
                )}
              />
            )}
          </React.Fragment>
        ))}
      </p>
      <ActionButtons
        onCheck={check}
        canCheck={
          !correct && values.length > 0 && values.every((item) => item.trim().length > 0)
        }
        onReset={status === "wrong" ? reset : undefined}
        checkLabel={t("check")}
      />
      <Feedback
        status={status}
        explanation={explanation}
        correctAnswer={!correct ? acceptedFirst : undefined}
      />
    </ActivityCard>
  );
}

markActivity(FillBlank);
