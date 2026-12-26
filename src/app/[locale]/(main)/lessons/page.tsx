import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getCourseStructure } from "@/lib/lessons";
import { pageAlternates } from "@/lib/seo";
import { LessonList } from "@/components/home/lesson-list";
import { parseLessonFilters } from "@/lib/lesson-filters";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: "Luau Lessons & Roblox Scripting Tutorials",
    description:
      "Free Luau lessons and Roblox scripting tutorials, from your first script to publishing a complete game.",
    alternates: pageAlternates("/lessons", locale),
  };
}

// Filters live in the query string, so the page renders per request with the
// filters already applied in the server HTML.
export const dynamic = "force-dynamic";

export default async function LessonsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("lessons");
  const sections = getCourseStructure();
  const initialFilters = parseLessonFilters(await searchParams);

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="mt-2 text-muted-foreground">{t("description")}</p>
      <div className="mt-10">
        <LessonList sections={sections} initialFilters={initialFilters} />
      </div>
    </div>
  );
}
