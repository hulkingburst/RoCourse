import * as React from "react";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { getCourseStructure } from "@/lib/lessons";
import { pageAlternates } from "@/lib/seo";
import { listQuestions, type QuestionListItem } from "@/lib/questions";
import { QuestionsClient } from "@/components/questions/questions-client";

export const dynamic = "force-dynamic";

/**
 * How long the list may be served from cache. Crawlers used to hit three
 * queries per request on this page; the list is public and changes only when
 * someone asks or answers, so a brief shared cache is enough. A learner who
 * posts a new question is pushed to its own (uncached) detail page, so they
 * still see it immediately.
 */
const LIST_REVALIDATE_SECONDS = 120;

const cachedListQuestions = unstable_cache(
  () => listQuestions({ limit: 100 }),
  ["questions-list"],
  { revalidate: LIST_REVALIDATE_SECONDS }
);

// Metadata and the page render in the same request; this keeps the list read
// to one cache lookup instead of two.
const loadQuestions = React.cache(async () => {
  try {
    return { questions: await cachedListQuestions(), unavailable: false as const };
  } catch (error) {
    // A database outage (for example a provider quota) must not turn the page
    // into a 500. The client shows a "temporarily disabled" notice instead of
    // pretending there are no questions.
    console.error("Failed to load questions", error);
    return { questions: [] as QuestionListItem[], unavailable: true as const };
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const { unavailable } = await loadQuestions();
  return {
    title: "Questions — Get Help Learning Luau & Roblox",
    description:
      "Ask questions about Luau, Roblox Studio, activities, and your final project. The RoCourse community is here to help.",
    alternates: pageAlternates("/questions", locale),
    // While the list cannot be read, the page only shows a "temporarily
    // disabled" notice: keep it out of the index instead of letting crawlers
    // store it as a thin 200 page.
    ...(unavailable ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function QuestionsPage() {
  const lessons = getCourseStructure()
    .flatMap((section) => section.lessons)
    .map((lesson) => ({ slug: lesson.slug, title: lesson.title }));
  const { questions, unavailable } = await loadQuestions();

  return (
    <QuestionsClient
      initialQuestions={questions}
      lessons={lessons}
      unavailable={unavailable}
    />
  );
}
