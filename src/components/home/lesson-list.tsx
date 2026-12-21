"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Bookmark, CheckCircle2, Circle, Clock, LockKeyhole } from "lucide-react";
import type { CourseSection } from "@/lib/types";
import {
  isBookmarked,
  isLessonComplete,
  isLessonLocked,
  useProgressStore,
} from "@/lib/progress-store";
import { optionalStartSlugs } from "@/lib/course-access";
import {
  DEFAULT_LESSON_FILTERS,
  countLessonsInSections,
  filterCourseSections,
  filtersWithKnownProgress,
  hasActiveLessonFilters,
  resetLessonFilters,
  serializeLessonFilters,
  type LessonFilters,
} from "@/lib/lesson-filters";
import { DifficultyBadge } from "@/components/lessons/difficulty-badge";
import { LessonMedalBadge } from "@/components/lessons/lesson-medal";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function LessonList({
  sections,
  initialFilters = DEFAULT_LESSON_FILTERS,
}: {
  sections: CourseSection[];
  initialFilters?: LessonFilters;
}) {
  const t = useTranslations("course");
  const tf = useTranslations("lessons");
  const td = useTranslations("difficulty");
  const router = useRouter();
  const pathname = usePathname();
  const hydrated = useProgressStore((state) => state.hydrated);
  const lessonsRecord = useProgressStore((state) => state.lessons);
  const bookmarks = useProgressStore((state) => state.bookmarks);

  const [filters, setFilters] = React.useState<LessonFilters>(initialFilters);
  // The server passes the filters parsed from the URL; keep local state in
  // step with navigation (filter changes, Back/Forward, shared links).
  React.useEffect(() => {
    setFilters(initialFilters);
  }, [initialFilters]);

  // Progress lives in localStorage, so the status filter can only run after
  // hydration. `progressReady` flips after mount, so the first client render
  // always matches the server HTML.
  const [progressReady, setProgressReady] = React.useState(false);
  React.useEffect(() => {
    setProgressReady(true);
  }, []);
  const progressKnown = hydrated && progressReady;

  const allLessons = sections.flatMap((section) => section.lessons);
  const fullSectionsById = new Map(sections.map((section) => [section.id, section]));
  const totalLessons = allLessons.length;
  const slugIndex = new Map(allLessons.map((lesson, index) => [lesson.slug, index]));
  // Optional sections open on their first lesson, so they stay reachable with
  // no progress at all.
  const openSlugs = optionalStartSlugs(sections);
  const isLocked = (slug: string) => {
    const index = slugIndex.get(slug);
    return index === undefined
      ? false
      : isLessonLocked(lessonsRecord, allLessons, index, openSlugs);
  };

  const visibleFilters = filtersWithKnownProgress(filters, progressKnown);
  const filteredSections = filterCourseSections(sections, visibleFilters, lessonsRecord);
  const shownLessons = countLessonsInSections(filteredSections);
  const filtersActive = hasActiveLessonFilters(filters);

  const applyFilters = (next: LessonFilters) => {
    setFilters(next);
    const query = serializeLessonFilters(next);
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const resetAllFilters = () => applyFilters(resetLessonFilters());

  const sectionOptions: { value: string; label: string }[] = [
    { value: "", label: tf("filters.allSections") },
    ...sections.map((section) => ({ value: section.id, label: section.title })),
  ];
  const difficultyOptions: { value: LessonFilters["difficulty"]; label: string }[] = [
    { value: "", label: tf("filters.allDifficulties") },
    ...(["beginner", "intermediate", "advanced"] as const).map((difficulty) => ({
      value: difficulty,
      label: td(difficulty),
    })),
  ];
  const lengthOptions: { value: LessonFilters["length"]; label: string }[] = [
    { value: "", label: tf("filters.allLengths") },
    { value: "short", label: tf("filters.lengthShort") },
    { value: "medium", label: tf("filters.lengthMedium") },
    { value: "long", label: tf("filters.lengthLong") },
  ];
  const statusOptions: { value: LessonFilters["status"]; label: string }[] = [
    { value: "", label: tf("filters.allStatuses") },
    { value: "not-started", label: tf("filters.statusNotStarted") },
    { value: "in-progress", label: tf("filters.statusInProgress") },
    { value: "done", label: tf("filters.statusDone") },
  ];

  return (
    <div className="space-y-8">
      <div
        role="group"
        aria-label={tf("filters.label")}
        className="rounded-xl border bg-card p-4 shadow-sm"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FilterSelect
            id="lesson-filter-section"
            label={tf("filters.section")}
            value={filters.section}
            options={sectionOptions}
            onChange={(section) => applyFilters({ ...filters, section })}
          />
          <FilterSelect
            id="lesson-filter-difficulty"
            label={tf("filters.difficulty")}
            value={filters.difficulty}
            options={difficultyOptions}
            onChange={(difficulty) => applyFilters({ ...filters, difficulty })}
          />
          <FilterSelect
            id="lesson-filter-length"
            label={tf("filters.length")}
            value={filters.length}
            options={lengthOptions}
            onChange={(length) => applyFilters({ ...filters, length })}
          />
          <FilterSelect
            id="lesson-filter-status"
            label={tf("filters.status")}
            value={filters.status}
            options={statusOptions}
            onChange={(status) => applyFilters({ ...filters, status })}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {tf("filters.results", { shown: shownLessons, total: totalLessons })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetAllFilters}
            disabled={!filtersActive}
          >
            {tf("filters.reset")}
          </Button>
        </div>
      </div>

      {filteredSections.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="font-medium">{tf("filters.noResultsTitle")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {tf("filters.noResultsBody")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={resetAllFilters}
          >
            {tf("filters.reset")}
          </Button>
        </div>
      ) : (
        <div className="space-y-12">
          {filteredSections.map((section, sectionIndex) => {
            const fullSection = fullSectionsById.get(section.id) ?? section;
            const sectionCompleted = fullSection.lessons.filter((lesson) =>
              isLessonComplete(lessonsRecord, lesson.slug)
            ).length;
            // Everything from the first optional section onward sits past the end
            // of the main path, so the divider marks where the required course
            // stops and the extras begin.
            const opensOptionalBlock =
              section.optional === true &&
              filteredSections[sectionIndex - 1]?.optional !== true;
            return (
              <React.Fragment key={section.id}>
                {opensOptionalBlock && (
                  <div>
                    <div className="flex items-center gap-4">
                      <span aria-hidden className="h-px flex-1 bg-border" />
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("optionalTitle")}
                      </span>
                      <span aria-hidden className="h-px flex-1 bg-border" />
                    </div>
                    <p className="mt-3 text-center text-sm text-muted-foreground">
                      {t("optionalBody")}
                    </p>
                  </div>
                )}

                <section id={section.id} className="scroll-mt-20">
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
                    <h2 className="flex items-center gap-2 text-xl font-bold">
                      {section.title}
                      {section.optional && (
                        <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                          {t("optionalBadge")}
                        </span>
                      )}
                    </h2>
                    <span className="font-mono text-xs text-muted-foreground">
                      {hydrated
                        ? `${sectionCompleted}/${fullSection.lessons.length}`
                        : t("lessonsCount", { count: fullSection.lessons.length })}
                    </span>
                  </div>
                  <p className="mb-4 text-sm text-muted-foreground">{section.description}</p>

                  <div className="space-y-2">
                    {section.lessons.map((lesson) => {
                      const complete = isLessonComplete(lessonsRecord, lesson.slug);
                      const locked = isLocked(lesson.slug);
                      const bookmarked = isBookmarked(bookmarks, lesson.slug);
                      return (
                        <Link
                          key={lesson.slug}
                          href={`/lessons/${lesson.slug}`}
                          aria-disabled={locked && !complete}
                          className={cn(
                            "group flex items-center gap-3 rounded-xl border bg-card p-4 transition-all duration-200 motion-reduce:transition-none hover:-translate-y-0.5 hover:shadow-md",
                            locked && !complete
                              ? "opacity-70 hover:border-muted hover:bg-card"
                              : "hover:border-primary/40 hover:bg-accent/40"
                          )}
                        >
                          {complete ? (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
                          ) : locked ? (
                            <LockKeyhole className="h-5 w-5 shrink-0 text-muted-foreground/50" />
                          ) : (
                            <Circle className="h-5 w-5 shrink-0 text-muted-foreground/30" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium group-hover:text-primary">
                                {lesson.title}
                              </span>
                              {bookmarked && (
                                <Bookmark className="h-3.5 w-3.5 fill-primary text-primary" />
                              )}
                              <LessonMedalBadge
                                slug={lesson.slug}
                                activitySteps={lesson.activitySteps}
                              />
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">
                              {lesson.description}
                            </p>
                          </div>
                          <div className="hidden shrink-0 flex-col items-end gap-1.5 sm:flex">
                            <div className="flex items-center gap-2">
                              <DifficultyBadge difficulty={lesson.difficulty} />
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Clock className="h-3 w-3" />
                                {lesson.estimatedMinutes}m
                              </span>
                            </div>
                            {locked && !complete && (
                              <span className="text-[11px] text-muted-foreground">
                                {t("locked")}
                              </span>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  <Progress
                    value={
                      fullSection.lessons.length === 0
                        ? 0
                        : Math.round((sectionCompleted / fullSection.lessons.length) * 100)
                    }
                    className="mt-4"
                  />
                </section>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FilterSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
