"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

/**
 * Lesson-level error boundary. A broken activity must never replace the whole
 * site with the global error page: the main layout (navigation, sidebar,
 * footer) stays, and only the lesson content is replaced by this message.
 */
export default function LessonError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("lessonError");

  React.useEffect(() => {
    console.error("[lesson] crashed while rendering the lesson", error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent">
        <TriangleAlert className="h-6 w-6 text-primary" />
      </div>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">{t("title")}</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">{t("body")}</p>
      {error.digest ? (
        <p className="mt-3 font-mono text-xs text-muted-foreground">
          {t("errorId", { digest: error.digest })}
        </p>
      ) : null}
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Button onClick={() => reset()}>
          <RotateCcw className="h-4 w-4" />
          {t("reload")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/lessons">{t("backToLessons")}</Link>
        </Button>
      </div>
    </div>
  );
}
