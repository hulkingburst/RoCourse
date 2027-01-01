"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { ArrowLeft, ArrowRight, Bookmark, Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { StepperContext } from "@/components/activities/activity-context";
import { useLesson } from "@/components/lessons/lesson-context";
import {
  hasPassedLesson,
  isBookmarked,
  isLessonComplete,
  useProgressStore,
} from "@/lib/progress-store";
import { LockedLesson } from "@/components/lessons/locked-lesson";
import { StepCompletion } from "@/components/lessons/step-completion";
import { LessonMedalBadge } from "@/components/lessons/lesson-medal";
import { extractProseText, ReadAloudButton, cancelSpeech } from "@/components/lessons/read-aloud";
import { isStepSolved } from "@/components/lessons/stepper-solved";
import { showSkipStep } from "@/components/lessons/stepper-skip";
import { StepNote } from "@/components/lessons/step-note";
import { copyText } from "@/lib/clipboard";
import { parseStepParam, resolveStepLink } from "@/lib/lesson-step-link";

interface StepMeta {
  hasActivity: boolean;
}
interface LessonStepperProps {
  title: string;
  description: string;
  stepMetas: StepMeta[];
  activitySteps: number[];
  /**
   * True when this lesson may be opened with no progress: the first lesson of
   * the course, or the opening lesson of an optional section.
   */
  startsOpen: boolean;
  prevSlug: string | null;
  prevTitle: string | null;
  nextSlug: string | null;
  nextTitle: string | null;
  children: React.ReactNode;
}

/**
 * Renders a lesson one step at a time. Every step stays mounted (hidden) so
 * activity state survives moving back and forth. A step containing an activity
 * must be solved before "Continue" unlocks; the final step hands off to the
 * completion screen, which marks the lesson complete.
 */
export function LessonStepper({
  title,
  description,
  stepMetas,
  activitySteps,
  startsOpen,
  prevSlug,
  prevTitle,
  nextSlug,
  nextTitle,
  children,
}: LessonStepperProps) {
  const { slug } = useLesson();
  const t = useTranslations("lesson");
  const router = useRouter();
  const lessons = useProgressStore((state) => state.lessons);
  const bookmarks = useProgressStore((state) => state.bookmarks);
  const recordView = useProgressStore((state) => state.recordView);
  const recordActivityResult = useProgressStore((state) => state.recordActivityResult);
  const updateMissedStep = useProgressStore((state) => state.updateMissedStep);
  const skipStep = useProgressStore((state) => state.skipStep);
  const clearSkippedStep = useProgressStore((state) => state.clearSkippedStep);
  const skipLesson = useProgressStore((state) => state.skipLesson);
  const markLessonComplete = useProgressStore((state) => state.markLessonComplete);
  const toggleBookmark = useProgressStore((state) => state.toggleBookmark);
  const finishedPath = useProgressStore((state) => state.finishedPath);
  const hydrated = useProgressStore((state) => state.hydrated);

  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [active, setActive] = React.useState(0);
  const [maxActive, setMaxActive] = React.useState(0);
  const [solvedSteps, setSolvedSteps] = React.useState<Record<number, boolean>>({});
  const [replaying, setReplaying] = React.useState(false);
  const [confirmingSkip, setConfirmingSkip] = React.useState(false);
  const [phase, setPhase] = React.useState<"steps" | "done">("steps");
  const [linkGateStep, setLinkGateStep] = React.useState<number | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const stepLinkApplied = React.useRef(false);
  const topRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const continueRef = React.useRef<HTMLButtonElement>(null);
  const pendingContinueFocus = React.useRef(false);
  const [continueFocusTick, setContinueFocusTick] = React.useState(0);

  React.useEffect(() => {
    recordView(slug);
  }, [slug, recordView]);

  const complete = isLessonComplete(lessons, slug);
  const skippedSteps = lessons[slug]?.skippedSteps ?? [];
  // A skipped lesson opens the next one (access only; it earns nothing).
  const prevPassed = prevSlug ? hasPassedLesson(lessons, prevSlug) : true;
  const locked = mounted && !complete && !startsOpen && !prevPassed;

  const total = stepMetas.length;
  const lessonRecord = lessons[slug];
  // Any recorded answer means leaving now keeps something behind, so the
  // confirm runs once. A skipped step counts: it is saved state too.
  const hasSavedAnswers =
    (lessonRecord?.activitiesAttempted ?? 0) > 0 ||
    (lessonRecord?.quizAttempted ?? 0) > 0 ||
    (lessonRecord?.challengesAttempted ?? 0) > 0 ||
    skippedSteps.length > 0;
  const currentMeta = stepMetas[active] ?? { hasActivity: false };
  // While replaying, the lesson's stored completion must not count as solved:
  // it would mount the activities disabled.
  const stepSolved = isStepSolved(complete, replaying, solvedSteps, active);
  const canContinue = !currentMeta.hasActivity || stepSolved;
  const isLast = active === total - 1;
  // On the last step Skip would record the step and go nowhere, so it is gone.
  const canSkipStep = showSkipStep(currentMeta.hasActivity, stepSolved, isLast);

  /** Opens the step named by `?step=N`, subject to the lesson gate. */
  const applySharedStep = React.useCallback(
    (search: string) => {
      const requested = parseStepParam(
        new URLSearchParams(search).get("step"),
        total
      );
      if (requested === null) return;
      const resolved = resolveStepLink(requested, stepMetas, complete);
      if (resolved.blocked) setLinkGateStep(resolved.step);
      if (resolved.step !== 0) {
        setActive(resolved.step);
        setMaxActive((current) => Math.max(current, resolved.step));
      }
    },
    [complete, stepMetas, total]
  );

  // A shared `?step=N` link opens that step on load, but only when the lesson
  // gate allows it. The check runs once after hydration so stored completion
  // is known; a later step in an unfinished lesson falls back to the first
  // step the learner must solve and explains why.
  React.useEffect(() => {
    if (!mounted || !hydrated || stepLinkApplied.current) return;
    stepLinkApplied.current = true;
    applySharedStep(window.location.search);
  }, [mounted, hydrated, applySharedStep]);

  React.useEffect(() => {
    if (!copiedLink) return;
    const timer = window.setTimeout(() => setCopiedLink(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedLink]);

  const requestContinueFocus = React.useCallback(() => {
    pendingContinueFocus.current = true;
    setContinueFocusTick((tick) => tick + 1);
  }, []);

  // The Continue button unlocks in the same update as the correct result, so
  // the focus request runs after the render where the button is enabled.
  React.useEffect(() => {
    if (!pendingContinueFocus.current || continueFocusTick === 0) return;
    const button = continueRef.current;
    if (!button || button.disabled) return;
    pendingContinueFocus.current = false;
    button.focus();
  }, [continueFocusTick, canContinue]);

  const onResult = React.useCallback(
    (stepIndex: number, correct: boolean, firstTry?: boolean) => {
      // The activity has already selected and graded the answer. A storage or
      // subscriber failure in this fan-out must not escape the click handler
      // and blank the lesson, so log it and still unlock the solved step.
      try {
        recordActivityResult(slug, correct, correct && firstTry ? String(stepIndex) : null);
        // Keep the review ledger in sync: a wrong answer queues this step,
        // a correct answer resolves it. A correct answer also clears a skip:
        // the step is now answered, not merely passed over.
        updateMissedStep(slug, stepIndex, correct);
        if (correct) clearSkippedStep(slug, stepIndex);
      } catch (error) {
        console.error("[lesson] failed to save the activity result", error);
      }
      if (correct) {
        setSolvedSteps((current) => ({ ...current, [stepIndex]: true }));
      }
    },
    [slug, recordActivityResult, updateMissedStep, clearSkippedStep]
  );

  const goTo = (index: number) => {
    if (index < 0 || index >= total) return;
    setLinkGateStep(null);
    setActive(index);
    setMaxActive((current) => Math.max(current, index));
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Each step is read independently — advancing to a new step stops any
  // narration still playing from the previous one.
  React.useEffect(() => {
    cancelSpeech();
  }, [active, phase]);

  const next = () => {
    if (isLast) {
      // A skipped step is not an answer: the lesson cannot finish while any
      // remain. Send the learner back to the first one instead.
      if (skippedSteps.length > 0) {
        goTo(skippedSteps[0]);
        return;
      }
      // Same rule as activity results: a failed progress write must not stop
      // the learner from reaching the completion screen.
      try {
        markLessonComplete(slug);
      } catch (error) {
        console.error("[lesson] failed to mark the lesson complete", error);
      }
      setReplaying(false);
      setPhase("done");
    } else {
      goTo(active + 1);
    }
  };

  const back = () => goTo(active - 1);

  /**
   * Leaves the lesson unfinished. The skip is saved apart from completion, so
   * the lesson counts for nothing until every step is answered. The next
   * lesson opens; on the last lesson the course list does.
   */
  const skipLessonAndLeave = () => {
    try {
      skipLesson(slug);
    } catch (error) {
      console.error("[lesson] failed to record the lesson skip", error);
    }
    setConfirmingSkip(false);
    window.scrollTo({ top: 0, left: 0 });
    router.push(nextSlug ? `/lessons/${nextSlug}` : "/lessons");
  };

  const requestSkipLesson = () => {
    if (hasSavedAnswers) {
      setConfirmingSkip(true);
      return;
    }
    skipLessonAndLeave();
  };

  /**
   * Passes over an unanswered activity. The step is recorded as skipped (so it
   * stays distinguishable from an answer) and the next step opens. A completed
   * lesson, such as a replay, records nothing: its earned completion stands.
   */
  const skip = () => {
    if (!complete && currentMeta.hasActivity && !stepSolved) {
      skipStep(slug, active);
    }
    if (!isLast) goTo(active + 1);
  };

  const replay = React.useCallback(() => {
    setLinkGateStep(null);
    setActive(0);
    setMaxActive(0);
    setSolvedSteps({});
    setReplaying(true);
    setPhase("steps");
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  /**
   * When the learner switches their final-project build (finishedPath goes
   * from a value back to null), restart the lesson from the choose step so the
   * new build is tackled fresh.
   */
  const prevFinishedPath = React.useRef(finishedPath);
  React.useEffect(() => {
    const prev = prevFinishedPath.current;
    prevFinishedPath.current = finishedPath;
    if (prev != null && finishedPath == null) {
      replay();
    }
  }, [finishedPath, replay]);

  // Each step gets its own bridge. Hidden steps stay mounted, and Variant
  // content can mount later, so sharing the active step's solved flag would
  // initialize other activities as Correct and disabled.
  const stepContexts = React.useMemo<
    React.ComponentProps<typeof StepperContext.Provider>["value"][]
  >(
    () =>
      Array.from({ length: total }, (_, index) => ({
        activeIndex: index,
        solved: isStepSolved(complete, replaying, solvedSteps, index),
        onResult: (correct: boolean, firstTry?: boolean) =>
          onResult(index, correct, firstTry),
        focusContinue: requestContinueFocus,
      })),
    [total, complete, replaying, solvedSteps, onResult, requestContinueFocus]
  );

  /** Copies the full lesson URL with the visible step number. */
  const copyStepLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", String(active + 1));
    url.hash = "";
    const ok = await copyText(url.toString());
    if (ok) setCopiedLink(true);
  };

  if (locked) {
    return <LockedLesson prevSlug={prevSlug} prevTitle={prevTitle} title={title} />;
  }

  const bookmarked = isBookmarked(bookmarks, slug);

  return (
    <div>
      <div ref={topRef} className="scroll-mt-24">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            {description && (
              <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            )}
            {!complete && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {confirmingSkip ? (
                  <>
                    <span>{t("skipLessonConfirm")}</span>
                    <button
                      type="button"
                      onClick={skipLessonAndLeave}
                      className="rounded font-medium underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("skipLesson")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingSkip(false)}
                      className="rounded transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("skipLessonStay")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={requestSkipLesson}
                    className="rounded font-medium underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {t("skipLesson")}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LessonMedalBadge slug={slug} activitySteps={activitySteps} className="h-5 w-5" />
            {mounted && (
              <>
                <button
                  type="button"
                  onClick={copyStepLink}
                  aria-label={t(copiedLink ? "stepLinkCopied" : "copyStepLink")}
                  title={t(copiedLink ? "stepLinkCopied" : "copyStepLink")}
                  className="shrink-0 rounded-lg border p-2 text-muted-foreground transition-all duration-200 motion-reduce:transition-none active:scale-90 hover:scale-105 hover:bg-accent"
                >
                  {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleBookmark(slug)}
                  aria-label={bookmarked ? t("removeBookmark") : t("bookmarkLesson")}
                  className={cn(
                    "shrink-0 rounded-lg border p-2 transition-all duration-200 motion-reduce:transition-none active:scale-90 hover:scale-105",
                    bookmarked
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent"
                  )}
                >
                  <Bookmark className={cn("h-4 w-4", bookmarked && "fill-current")} />
                </button>
              </>
            )}
          </div>
        </div>

        {phase === "steps" && (
          <ReadAloudButton
            key={`${slug}:${active}`}
            slug={slug}
            step={active}
            className="mb-5"
            getText={() =>
              extractProseText(
                (contentRef.current?.querySelector(`[data-step-index="${active}"]`) as
                  | HTMLElement
                  | null) ?? null
              )
            }
          />
        )}

        {total > 1 && (
          <div className="mb-2 flex items-center gap-1.5">
            {stepMetas.map((meta, index) => {
              const stepDone = meta.hasActivity
                ? Boolean(solvedSteps[index]) || complete
                : index < active || complete;
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => index <= maxActive && goTo(index)}
                  disabled={index > maxActive}
                  aria-label={t("goToStep", { step: index + 1 })}
                  className={cn(
                    "h-1.5 flex-1 rounded-full transition-all duration-300 motion-reduce:transition-none",
                    stepDone
                      ? "bg-success"
                      : index <= active
                        ? "bg-primary"
                        : "bg-muted",
                    index <= maxActive
                      ? "cursor-pointer hover:scale-y-125 hover:opacity-80"
                      : "cursor-not-allowed opacity-40"
                  )}
                />
              );
            })}
          </div>
        )}
        {phase === "steps" && linkGateStep !== null && (
          <p role="status" className="mb-2 text-xs font-medium text-muted-foreground">
            {t("stepLinkGate", { step: linkGateStep + 1 })}
          </p>
        )}
        <div className="mb-5 text-xs font-medium text-muted-foreground">
          {t("stepOf", { current: active + 1, total })}
          {currentMeta.hasActivity && !stepSolved && (
            <span className="ml-2">• {t("activityHint")}</span>
          )}
          {skippedSteps.length > 0 && !complete && (
            <span className="ml-2">• {t("skippedRemaining")}</span>
          )}
        </div>

        {complete && (
          <div className="mb-4 rounded-lg border border-success/30 bg-success/10 px-4 py-2 text-sm text-success">
            {t("alreadyCompleted")}
          </div>
        )}

        {phase === "done" ? (
          <StepCompletion
            slug={slug}
            title={title}
            nextSlug={nextSlug}
            nextTitle={nextTitle}
            onReplay={replay}
          />
        ) : (
          <>
            <div ref={contentRef} className="min-h-[220px]">
              {React.Children.toArray(children).map((child, index) => (
                <div key={index} data-step-index={index} hidden={index !== active}>
                  <StepperContext.Provider value={stepContexts[index]}>
                    {child}
                  </StepperContext.Provider>
                </div>
              ))}
            </div>

            <StepNote key={`${slug}:${active}`} slug={slug} step={active} />

            {/* Marked keep-clear so the floating actions step aside while this
                row is in the corner they occupy — on a phone the Continue
                button and the Feedback pill want the same pixels. */}
            <div
              data-keep-clear
              className="mt-8 flex items-center justify-between gap-3 border-t pt-5"
            >
              <button
                type="button"
                onClick={back}
                disabled={active === 0}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                {t("back")}
              </button>
              {canSkipStep && (
                <button
                  type="button"
                  onClick={skip}
                  className="rounded-lg px-2 py-2 text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  {t("skipStep")}
                </button>
              )}
              <button
                ref={continueRef}
                type="button"
                onClick={next}
                disabled={!canContinue}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-sm font-semibold transition-opacity",
                  canContinue
                    ? "bg-primary text-primary-foreground hover:opacity-90"
                    : "cursor-not-allowed bg-muted text-muted-foreground"
                )}
              >
                {isLast ? t("finishLesson") : t("continue")}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
