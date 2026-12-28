"use client";

import * as React from "react";
import { CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
  markActivity,
  useActivityResult,
  useStepper,
} from "@/components/activities/activity-context";
import {
  ActivityCard,
  Feedback,
  useActivityA11y,
} from "@/components/activities/activity-shell";
import type { ActivityStatus } from "@/components/activities/activity-shell";

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];

interface McqProps {
  question: string;
  options: string[];
  answer: number;
  explanation?: string;
  label?: string;
  /** Callers that already know they are solved (e.g. returning to a finished step). */
  alreadySolved?: boolean;
}

/**
 * Multiple-choice grading engine with retry-until-correct. A wrong pick shows
 * feedback and allows another attempt; a correct pick locks the question and
 * reports the result up to the stepper.
 */
export function Mcq({
  question,
  options,
  answer,
  explanation,
  label,
  alreadySolved = false,
}: McqProps) {
  const t = useTranslations("activity");
  const { solved: stepSolved } = useStepper();
  const reportResult = useActivityResult();
  const resolvedLabel = label ?? t("quickCheck");
  const [selected, setSelected] = React.useState<number | null>(null);
  const [status, setStatus] = React.useState<ActivityStatus>(() =>
    alreadySolved || stepSolved ? "correct" : "idle"
  );

  const isCorrect = status === "correct";
  const a11y = useActivityA11y(status, explanation);

  // Normalise defensively so a malformed prop or a stale payload can never
  // throw while the activity renders or is clicked. Options are expected to
  // be plain strings, but an older or broken payload may not be.
  const safeOptions = React.useMemo(
    () =>
      (Array.isArray(options) ? options : []).map((option) =>
        option == null ? "" : typeof option === "string" ? option : String(option)
      ),
    [options]
  );
  const answerIndex =
    Number.isInteger(answer) && answer >= 0 && answer < safeOptions.length ? answer : -1;

  const pick = (index: number) => {
    if (isCorrect) return;
    // A question with no valid answer cannot be graded. Stay inert instead
    // of throwing; a broken question must not crash the whole lesson.
    if (answerIndex < 0) return;
    if (selected === index && status === "wrong") return;
    const firstTry = status === "idle";
    setSelected(index);
    if (index === answerIndex) {
      setStatus("correct");
      reportResult(true, firstTry);
    } else {
      setStatus("wrong");
      reportResult(false, firstTry);
    }
  };

  return (
    <ActivityCard
      label={resolvedLabel}
      icon={HelpCircle}
      status={isCorrect ? "correct" : status}
      announcement={a11y.announcement}
      statusId={a11y.errorId}
    >
      <p className="font-medium">{question}</p>
      {/* Keep-clear: on a phone the floating GitHub/Feedback group can sit
          over the last option, so it steps aside while this grid is in its
          band. */}
      <div data-keep-clear className="mt-4 grid gap-2">
        {safeOptions.map((option, index) => {
          const isAnswer = index === answerIndex;
          const isSelected = index === selected;
          const showState = status !== "idle";
          const wrongPick = status === "wrong" && isSelected && !isAnswer;
          return (
            <button
              key={index}
              type="button"
              onClick={() => pick(index)}
              disabled={isCorrect}
              aria-invalid={wrongPick || undefined}
              aria-describedby={wrongPick ? a11y.errorId : undefined}
              className={cn(
                "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-all duration-150 motion-reduce:transition-none active:scale-[0.99]",
                !showState && "cursor-pointer hover:border-primary/50 hover:bg-accent",
                showState && isAnswer && "border-success/60 bg-success/10",
                showState && isSelected && !isAnswer && "border-destructive/60 bg-destructive/10",
                showState && !isSelected && !isAnswer && "opacity-50"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-semibold",
                  showState && isAnswer && "border-success/60 text-success",
                  showState && isSelected && !isAnswer && "border-destructive/60 text-destructive"
                )}
              >
                {/* Icon, cross and letter all stay mounted; only their
                    visibility changes. A browser translating the page wraps
                    text nodes in its own <font> element, and swapping the
                    letter out for an icon then makes React remove a node it
                    no longer owns — which throws and takes the lesson down.
                    Keeping the children fixed removes that DOM change. */}
                <CheckCircle2
                  className={cn(
                    "h-3.5 w-3.5 -translate-y-px",
                    !(showState && isAnswer) && "hidden"
                  )}
                />
                <XCircle
                  className={cn(
                    "h-3.5 w-3.5 -translate-y-px",
                    !(showState && isSelected && !isAnswer) && "hidden"
                  )}
                />
                <span className={cn(showState && (isAnswer || isSelected) && "hidden")}>
                  {OPTION_LETTERS[index] ?? String(index + 1)}
                </span>
              </span>
              <span>{option}</span>
            </button>
          );
        })}
      </div>
      <Feedback
        status={status}
        explanation={explanation}
        correctAnswer={isCorrect ? undefined : safeOptions[answerIndex]}
      />
    </ActivityCard>
  );
}

markActivity(Mcq);
