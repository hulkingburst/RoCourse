import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCourseStructure } from "@/lib/lessons";
import { getQuestionDetail } from "@/lib/questions";
import { QuestionDetailView } from "@/components/questions/question-detail";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

/**
 * A failed read (database over quota or unreachable) is reported separately
 * from a missing question, so the page can show a "temporarily disabled"
 * notice instead of a 500 or a false 404.
 */
async function loadQuestion(id: string) {
  try {
    return { question: await getQuestionDetail(id), unavailable: false as const };
  } catch (error) {
    console.error("Failed to load question", error);
    return { question: null, unavailable: true as const };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { question, unavailable } = await loadQuestion(id);
  if (unavailable) {
    const t = await getTranslations("questions");
    return { title: t("title") };
  }
  if (!question) {
    return { title: "Question not found" };
  }
  return {
    title: `${question.title} — RoCourse Questions`,
    description: `${question.body.slice(0, 150)}…`,
  };
}

export default async function QuestionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { question, unavailable } = await loadQuestion(id);
  if (unavailable) {
    const t = await getTranslations("questions");
    return (
      <div className="mx-auto max-w-3xl px-6 py-10">
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center">
          <Badge variant="muted">{t("temporarilyDisabled")}</Badge>
          <p className="text-sm text-muted-foreground">{t("unavailableHint")}</p>
        </div>
      </div>
    );
  }
  if (!question) notFound();
  const lessonTitle = question.lessonSlug
    ? getCourseStructure()
        .flatMap((section) => section.lessons)
        .find((lesson) => lesson.slug === question.lessonSlug)?.title
    : undefined;

  return <QuestionDetailView initialQuestion={question} lessonTitle={lessonTitle} />;
}
