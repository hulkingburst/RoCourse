"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { BookOpen } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  setReadingColumnWidth,
  setReadingTextSize,
  useReadingComfort,
} from "@/lib/reading-comfort-store";
import type {
  ReadingColumnWidth,
  ReadingTextSize,
} from "@/lib/reading-comfort";

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const labelId = React.useId();
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
      <span id={labelId} className="text-sm font-medium">
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        className="inline-flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border border-input bg-muted/30 p-1"
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                "rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:px-3 sm:text-sm",
                selected
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Settings > Reading comfort card: text size and lesson column width, stored
 * on this device so the choice survives a reload without touching progress.
 */
export function ReadingComfortCard() {
  const t = useTranslations("settings");
  const { textSize, columnWidth } = useReadingComfort();

  const textSizeOptions: readonly { value: ReadingTextSize; label: string }[] = [
    { value: "small", label: t("readingTextSizeSmall") },
    { value: "default", label: t("readingTextSizeDefault") },
    { value: "large", label: t("readingTextSizeLarge") },
  ];
  const columnWidthOptions: readonly { value: ReadingColumnWidth; label: string }[] = [
    { value: "wide", label: t("readingColumnWidthWide") },
    { value: "narrow", label: t("readingColumnWidthNarrow") },
  ];

  return (
    <Card id="reading-comfort" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" />
          {t("readingComfortTitle")}
        </CardTitle>
        <CardDescription>{t("readingComfortHint")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ChoiceGroup
          label={t("readingTextSizeLabel")}
          value={textSize}
          options={textSizeOptions}
          onChange={setReadingTextSize}
        />
        <ChoiceGroup
          label={t("readingColumnWidthLabel")}
          value={columnWidth}
          options={columnWidthOptions}
          onChange={setReadingColumnWidth}
        />
      </CardContent>
    </Card>
  );
}
