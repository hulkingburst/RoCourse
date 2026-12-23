"use client";

import * as React from "react";
import { Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Colours of the zone borders drawn on the walkthrough screenshots. A zone's
 * legend dot repeats the border colour around that area in the image.
 */
const ZONE_TONES = {
  orange: "#F0862A",
  green: "#3FAE57",
  yellow: "#E9C531",
  red: "#E8453C",
  blue: "#4088D8",
} as const;

export type WalkthroughTone = keyof typeof ZONE_TONES;

export interface WalkthroughZone {
  /** Readable name of the Studio area, e.g. "Output". */
  label: string;
  /** Border colour used for this area in the screenshot. */
  tone?: WalkthroughTone;
}

export interface WalkthroughStep {
  /** Public path of the annotated screenshot, e.g. "/img/walkthroughs/studio/default-layout.webp". */
  image: string;
  /** Intrinsic pixel width, used to reserve space so the page does not shift. */
  width: number;
  /** Intrinsic pixel height, used to reserve space so the page does not shift. */
  height: number;
  /** Plain-language description of the screenshot for screen readers. */
  alt: string;
  /** Short step title, shown beside the step number. */
  title: string;
  /** One or two plain sentences under the image. */
  caption: string;
  /** Labelled zones drawn in the screenshot, in reading order. */
  zones?: WalkthroughZone[];
}

export interface WalkthroughProps {
  /** Optional heading above the steps. */
  title?: string;
  /** Optional one-line introduction under the heading. */
  intro?: string;
  /** Ordered steps: one annotated screenshot each. */
  steps: WalkthroughStep[];
  /** Extra classes from the caller. */
  className?: string;
}

/**
 * Ordered screenshot walkthrough for lessons.
 *
 * Each step shows one Roblox Studio screenshot with coloured zones drawn
 * around the Studio areas and a readable label on every zone. The caption
 * names the zones in plain words and the legend dots repeat the border
 * colours, so the names stay readable when the picture is small on a phone.
 * A screenshot can be enlarged in a dialog; Escape or the close button brings
 * the lesson back. Nothing autoplays or cycles.
 *
 * Screenshots are pre-annotated static WebP files under
 * `public/img/walkthroughs/`; the MDX passes each file's exact width and
 * height, so the reserved box never shifts while the page loads. The whole
 * subtree opts out of lesson narration (`data-narration-skip`): the
 * pre-generated audio reads the lesson prose, and the visual captions stay
 * alongside the original text as the accessible source.
 */
export function Walkthrough({ title, intro, steps, className }: WalkthroughProps) {
  const [enlarged, setEnlarged] = React.useState<number | null>(null);
  const activeStep = enlarged !== null ? steps[enlarged] ?? null : null;

  return (
    <section
      data-narration-skip
      aria-label={title ?? "Screenshot walkthrough"}
      className={cn(
        "not-prose my-6 rounded-xl border bg-card p-4 shadow-sm sm:p-5",
        className
      )}
    >
      {title && <h3 className="text-base font-semibold tracking-tight">{title}</h3>}
      {intro && (
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{intro}</p>
      )}

      <ol className="mt-4 space-y-5">
        {steps.map((step, index) => (
          <li key={step.image} className="border-t pt-5 first:border-t-0 first:pt-0">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
              >
                {index + 1}
              </span>
              <h4 className="text-sm font-semibold leading-snug">{step.title}</h4>
            </div>

            <figure className="mt-3">
              <button
                type="button"
                onClick={() => setEnlarged(index)}
                aria-label={`Enlarge screenshot: ${step.title}`}
                className="group relative block w-full cursor-zoom-in overflow-hidden rounded-lg border bg-black text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={step.image}
                  alt={step.alt}
                  width={step.width}
                  height={step.height}
                  loading="lazy"
                  decoding="async"
                  className="block h-auto w-full"
                />
                <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  Enlarge
                </span>
              </button>
              <figcaption className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {step.caption}
              </figcaption>
            </figure>

            {step.zones && step.zones.length > 0 && (
              <ul
                aria-label="Coloured zones in this screenshot"
                className="mt-3 flex flex-wrap gap-1.5"
              >
                {step.zones.map((zone) => (
                  <li
                    key={zone.label}
                    className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-xs text-foreground/80"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: ZONE_TONES[zone.tone ?? "orange"] }}
                    />
                    {zone.label}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <Dialog
        open={enlarged !== null}
        onOpenChange={(open) => {
          if (!open) setEnlarged(null);
        }}
      >
        <DialogContent className="w-[min(96vw,1200px)] max-w-[min(96vw,1200px)] bg-card p-2 [&>button]:bg-card [&>button]:p-1 [&>button]:opacity-100 sm:p-3">
          {activeStep && (
            <>
              <DialogTitle className="sr-only">{activeStep.title}</DialogTitle>
              <DialogDescription className="sr-only">
                {activeStep.caption}
              </DialogDescription>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeStep.image}
                alt={activeStep.alt}
                width={activeStep.width}
                height={activeStep.height}
                className="block h-auto max-h-[85vh] w-full rounded-md object-contain"
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
