"use client";

import { useTranslations } from "next-intl";
import { XLogo } from "@/components/icons/x-logo";
import { CONTACT_X_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

export function FollowUsButton({
  className,
  variant = "inline",
}: {
  className?: string;
  variant?: "inline" | "floating";
}) {
  const t = useTranslations("footer");

  return (
    <a
      href={CONTACT_X_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={variant === "floating" ? t("followAria") : undefined}
      className={cn(
        variant === "floating"
          ? "flex h-11 w-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-all duration-200 hover:scale-[1.04] hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-ring/50 active:scale-95 sm:w-auto sm:px-4"
          : "flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
        className
      )}
    >
      <XLogo className={variant === "floating" ? "h-4 w-4" : "h-3 w-3"} />
      <span className={variant === "floating" ? "hidden sm:inline" : undefined}>
        {t("follow")}
      </span>
    </a>
  );
}
