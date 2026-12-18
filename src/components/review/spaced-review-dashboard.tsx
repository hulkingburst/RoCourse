"use client";

import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ArrowRight, CalendarDays } from "lucide-react";
import { useProgressStore } from "@/lib/progress-store";
import {
  buildSpacedReviewOverview,
  SPACED_REVIEW_STAGES,
  type SpacedReviewItem,
  type SpacedReviewStatus,
} from "@/lib/spaced-review";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Spaced-review dashboard: completed lessons grouped into due, upcoming and
 * all reviews. Marking a review done only advances the schedule; it never
 * changes completion, certificates, XP, streaks or counters.
 */
export function SpacedReviewDashboard({
  lessonTitles,
}: {
  lessonTitles: Record<string, string>;
}) {
  const t = useTranslations("review");
  const format = useFormatter();
  const lessons = useProgressStore((state) => state.lessons);
  const markLessonReviewed = useProgressStore(
    (state) => state.markLessonReviewed
  );
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const overview = React.useMemo(() => {
    if (!mounted) return null;
    return buildSpacedReviewOverview(lessons, lessonTitles, new Date());
  }, [mounted, lessons, lessonTitles]);

  const statusLabel = (status: SpacedReviewStatus) =>
    status === "due"
      ? t("statusDue")
      : status === "upcoming"
        ? t("statusUpcoming")
        : t("statusDone");

  const renderRow = (sectionKey: string) => (item: SpacedReviewItem) => (
    <li key={`${sectionKey}-${item.slug}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/lessons/${item.slug}`}
              className="font-medium underline-offset-4 hover:text-primary hover:underline"
            >
              {item.title}
            </Link>
            <Badge
              variant={
                item.status === "due"
                  ? "default"
                  : item.status === "done"
                    ? "success"
                    : "outline"
              }
            >
              {statusLabel(item.status)}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {item.status === "done"
              ? t("reviewsDone", {
                  done: SPACED_REVIEW_STAGES,
                  total: SPACED_REVIEW_STAGES,
                })
              : `${t("stageLabel", { days: item.intervalDays ?? 0 })} · ${t(
                  "dueOn",
                  {
                    date: format.dateTime(new Date(item.dueAt!), {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }),
                  }
                )}`}
          </p>
        </div>
        {item.status === "due" && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/lessons/${item.slug}`}>
                {t("openLesson")}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
            <Button
              size="sm"
              onClick={() => markLessonReviewed(item.slug)}
            >
              {t("markReviewed")}
            </Button>
          </div>
        )}
      </div>
    </li>
  );

  const sections = overview
    ? [
        {
          key: "due",
          title: t("dueTitle"),
          body: t("dueBody"),
          empty: t("dueEmpty"),
          items: overview.due,
        },
        {
          key: "upcoming",
          title: t("upcomingTitle"),
          body: t("upcomingBody"),
          empty: t("upcomingEmpty"),
          items: overview.upcoming,
        },
        {
          key: "all",
          title: t("allTitle"),
          body: t("allBody"),
          empty: t("allEmpty"),
          items: overview.all,
        },
      ]
    : [];

  return (
    <section className="space-y-5" aria-labelledby="spaced-review-title">
      <div>
        <h2
          id="spaced-review-title"
          className="flex items-center gap-2 text-xl font-bold tracking-tight"
        >
          <CalendarDays className="h-5 w-5 text-primary" />
          {t("spacedTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("spacedSubtitle")}
        </p>
      </div>

      {!overview ? (
        <div className="h-48 animate-pulse rounded-xl bg-muted/50" />
      ) : (
        <div className="space-y-8">
          {sections.map((section) => (
            <section
              key={section.key}
              aria-labelledby={`review-${section.key}-title`}
            >
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <h3
                    id={`review-${section.key}-title`}
                    className="text-base font-semibold"
                  >
                    {section.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {section.body}
                  </p>
                </div>
                <Badge variant="muted" className="shrink-0 font-mono">
                  {section.items.length}
                </Badge>
              </div>
              {section.items.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground">
                  {section.empty}
                </p>
              ) : (
                <ul className="space-y-2">
                  {section.items.map(renderRow(section.key))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
