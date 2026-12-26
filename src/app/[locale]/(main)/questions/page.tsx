import type { Metadata } from "next";
import { getCourseStructure } from "@/lib/lessons";
import { listQuestions, type QuestionListItem } from "@/lib/questions";
import { QuestionsClient } from "@/components/questions/questions-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Questions — Get Help Learning Luau & Roblox",
  description:
    "Ask questions about Luau, Roblox Studio, activities, and your final project. The RoCourse community is here to help.",
  alternates: { canonical: "/questions" },
};

export default async function QuestionsPage() {
  const lessons = getCourseStructure()
    .flatMap((section) => section.lessons)
    .map((lesson) => ({ slug: lesson.slug, title: lesson.title }));

  let questions: QuestionListItem[] = [];
  let unavailable = false;
  try {
    questions = await listQuestions({ limit: 100 });
  } catch (error) {
    // A database outage (for example a provider quota) must not turn the page
    // into a 500. The client shows a "temporarily disabled" notice instead of
    // pretending there are no questions.
    console.error("Failed to load questions", error);
    unavailable = true;
  }

  return (
    <QuestionsClient
      initialQuestions={questions}
      lessons={lessons}
      unavailable={unavailable}
    />
  );
}
