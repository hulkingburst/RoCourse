"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { matchLuauError } from "@/lib/luau-errors";

/**
 * Shows a short plain-English cause and the next check under a raw Luau error,
 * with a link to the lesson that teaches the fix. Renders nothing when the
 * message does not match the small table, so unknown errors only show their raw
 * text. The raw error stays visible in the caller.
 */
export function LuauErrorHelp({
  message,
}: {
  message: string | null | undefined;
}) {
  const t = useTranslations("errorHelp");
  const match = matchLuauError(message);
  if (!match) return null;

  return (
    <div
      data-narration-skip
      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed"
    >
      <p className="text-foreground/90">
        <span className="font-semibold">{t("whatItMeans")}</span>{" "}
        {t(`${match.id}.cause`)}
      </p>
      <p className="mt-1 text-foreground/75">
        <span className="font-semibold">{t("nextCheck")}</span>{" "}
        {t(`${match.id}.next`)}
      </p>
      <Link
        href={`/lessons/${match.lessonSlug}`}
        className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        {t(`${match.id}.lesson`)}
        <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
