"use client";

import * as React from "react";
import {
  Fireworks,
  type FireworksHandlers,
  type FireworksOptions,
} from "@fireworks-js/react";

import { useHolidayTheme } from "@/lib/holiday-theme-store";

/**
 * Tuned to match the requested shadcn.io fireworks look as closely as
 * fireworks-js 2.10.8 allows.
 *
 * - Sparse show (about one burst every 2 to 3 seconds): fireworks-js has no
 *   `frequency` prop. A rocket launches when the library's tick passes a
 *   random value between `delay.min` and `delay.max`, and the tick grows by
 *   `intensity * PI` per second, so the mean gap is
 *   ((delay.min + delay.max) / 2) / (intensity * PI) seconds. Here that is
 *   107.5 / (12 * PI) = 2.85 seconds (range 2.4 to 3.3 seconds).
 * - Strong light look: the canvas draws with `lighter` (additive) blending,
 *   high lightness (`brightness` 72 to 94) and a slow alpha decay (`decay`
 *   0.008 to 0.016). The library has no glow radius or bloom option.
 * - No trails: `explosion` 1 and `traceLength` 1 keep no movement history and
 *   canvas `opacity` 1 clears the canvas every frame, so nothing persists
 *   between frames. The library always strokes a line from its stored point
 *   to the head, so `patchFireworksCanvas` replaces that stroke with a round
 *   dot at the head (same color, width and alpha, plus a soft halo). Sparks
 *   and rockets show only as small glowing dots with no tail.
 * - 100 sparks per burst (`particles` 100).
 * - Sparks spread, slow and droop (`friction` 0.94, `gravity` 1.25).
 * - Bursts open in the upper part of the screen up to about 63% down: the
 *   library aims rockets between `boundaries.y` and half of
 *   `boundaries.height`, and the component sets that box after mount and on
 *   resize (height 1.26 x viewport height).
 * - Colors: fireworks-js takes one `hue` range (HSL, full saturation), not a
 *   palette, and has no seed. The range 215 to 335 gives blue, violet and soft
 *   pink; gold and a fixed seed are not available.
 */
const FIREWORKS_OPTIONS: FireworksOptions = {
  autoresize: false,
  hue: { min: 215, max: 335 },
  rocketsPoint: { min: 20, max: 80 },
  opacity: 1,
  acceleration: 1.04,
  friction: 0.94,
  gravity: 1.25,
  particles: 100,
  explosion: 1,
  intensity: 12,
  delay: { min: 90, max: 125 },
  traceLength: 1,
  traceSpeed: 10,
  brightness: { min: 72, max: 94 },
  decay: { min: 0.008, max: 0.016 },
  flickering: 40,
  lineStyle: "round",
  lineWidth: {
    explosion: { min: 1.2, max: 2.4 },
    trace: { min: 1, max: 1.6 },
  },
  mouse: { click: false, move: false, max: 1 },
  sound: { enabled: false },
};

// The library opens each burst between boundaries.y and half of
// boundaries.height, so twice 0.63 keeps the show in the top 63% of the
// viewport.
const BURST_HEIGHT_SCALE = 1.26;
const VIEWPORT_SIDE_MARGIN = 0.08;
const VIEWPORT_TOP_MARGIN = 0.06;

const patchedCanvases = new WeakSet<HTMLCanvasElement>();

/**
 * fireworks-js always strokes a line from its oldest stored point to the
 * head, so its sparks and rockets leave short tails even with `explosion` and
 * `traceLength` at 1 (0 breaks its draw code). With the canvas clearing every
 * frame (`opacity: 1`), this replaces each stroke with a round dot at the
 * head: same width, color, alpha and `lighter` blending, plus a soft halo, so
 * sparks and rockets show as glowing dots with no tail.
 */
export function patchFireworksCanvas(canvas: HTMLCanvasElement): void {
  if (patchedCanvases.has(canvas)) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  patchedCanvases.add(canvas);

  let headX = Number.NaN;
  let headY = Number.NaN;
  const originalStroke = ctx.stroke.bind(ctx);

  ctx.lineTo = ((x: number, y: number) => {
    headX = x;
    headY = y;
  }) as CanvasRenderingContext2D["lineTo"];

  ctx.stroke = ((path?: Path2D) => {
    if (!Number.isFinite(headX) || !Number.isFinite(headY)) {
      if (path) originalStroke(path);
      else originalStroke();
      return;
    }
    const x = headX;
    const y = headY;
    headX = Number.NaN;
    headY = Number.NaN;
    const radius = Math.max(ctx.lineWidth, 1) / 2;
    const color = ctx.strokeStyle;
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.arc(x, y, radius * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }) as CanvasRenderingContext2D["stroke"];
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);

  React.useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return reduced;
}

/**
 * New Year fireworks in the site background, drawn by fireworks-js on a
 * canvas. A fixed layer behind the page content that never takes clicks or
 * affects layout. `globals.css` hides the layer unless `html.holiday` is set
 * (the saved setting is on) and under `prefers-reduced-motion: reduce` and
 * print; the canvas is only mounted while the setting is on and motion is
 * allowed, so nothing runs while it is off.
 */
export function NewYearFireworks() {
  const { enabled } = useHolidayTheme();
  const reducedMotion = usePrefersReducedMotion();
  const fireworksRef = React.useRef<FireworksHandlers | null>(null);
  const layerRef = React.useRef<HTMLDivElement | null>(null);
  const active = enabled && !reducedMotion;

  React.useEffect(() => {
    if (!active) return;
    const applyViewport = () => {
      const canvas = layerRef.current?.querySelector("canvas");
      if (canvas) patchFireworksCanvas(canvas);
      const api = fireworksRef.current;
      if (!api) return;
      const width =
        document.documentElement.clientWidth || window.innerWidth;
      const height =
        document.documentElement.clientHeight || window.innerHeight;
      api.updateSize({ width, height });
      api.updateBoundaries({
        x: Math.round(width * VIEWPORT_SIDE_MARGIN),
        y: Math.round(height * VIEWPORT_TOP_MARGIN),
        width,
        height: Math.round(height * BURST_HEIGHT_SCALE),
        debug: false,
      });
    };

    applyViewport();
    let timer: number | undefined;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(applyViewport, 150);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearTimeout(timer);
    };
  }, [active]);

  return (
    <div ref={layerRef} className="ny-fireworks" aria-hidden="true">
      {active ? (
        <Fireworks
          ref={fireworksRef}
          className="h-full w-full"
          options={FIREWORKS_OPTIONS}
        />
      ) : null}
    </div>
  );
}
