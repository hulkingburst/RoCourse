"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Pause, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toNarrationText } from "@/lib/narration";
import { applyNarrationPronunciation } from "@/lib/narration-pronounce";
import { extractProseText } from "@/lib/narration-extract";
import {
  narrationAudioForSection,
  type NarrationAudioManifest,
} from "@/lib/narration-manifest";
import {
  DEFAULT_NARRATION_SPEED,
  readNarrationPosition,
  writeNarrationPosition,
} from "@/lib/narration-position";
import audioManifest from "@/generated/audio-manifest.json";

/**
 * Lesson narration — a plain speaker button.
 *
 * Every lesson step plays a pre-generated Opus file from `public/audio/`
 * (Kokoro-82M, generated offline at author time; the manifest maps each lesson
 * step to its content-addressed file) and never calls a speech service.
 *
 * Press the speaker button to start the step's narration from the saved
 * position (or from the start). While it plays, a pause button appears right
 * beside it; pressing pause stops playback, saves the position, removes the
 * pause button and leaves the speaker button alone again. The position is
 * remembered per lesson in localStorage. Nothing autoplays.
 *
 * If the audio file is missing (not generated, deleted, or fails to load in
 * time), the same narration text is spoken with the browser's SpeechSynthesis
 * API. If that is unavailable too, the control hides itself cleanly instead of
 * showing a dead button or a spinner that never ends.
 */

export { extractProseText };

const NARRATION_AUDIO = audioManifest as NarrationAudioManifest;
/** Lesson prose is authored in English for every locale. */
const SPEECH_LANG = "en-US";
/** A missing file must fall back quickly — never a spinner that hangs. */
const AUDIO_LOAD_TIMEOUT_MS = 8000;
const SAVE_INTERVAL_MS = 1000;

function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function audioSupported(): boolean {
  return typeof window !== "undefined" && typeof window.Audio === "function";
}

function pickVoice(lang: string, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const target = lang.toLowerCase();
  const prefix = target.split("-")[0];
  return (
    voices.find((voice) => voice.lang.toLowerCase() === target) ??
    voices.find((voice) => voice.lang.toLowerCase().startsWith(`${prefix}-`)) ??
    voices.find((voice) => voice.lang.toLowerCase().split("-")[0] === prefix) ??
    null
  );
}

type NarrationStatus = "idle" | "loading" | "playing";

interface ActivePlayback {
  audio: HTMLAudioElement | null;
  utterance: SpeechSynthesisUtterance | null;
  timeoutId: number | null;
  onStop: (() => void) | null;
}

/** The narration currently playing, if any. */
let playback: ActivePlayback | null = null;
const cancelListeners = new Set<() => void>();

function disconnectAudio(audio: HTMLAudioElement): void {
  audio.onloadedmetadata = null;
  audio.ontimeupdate = null;
  audio.onended = null;
  audio.onerror = null;
  audio.pause();
  audio.removeAttribute("src");
  try {
    audio.load();
  } catch {
    // Nothing to release.
  }
}

/**
 * Stops any currently playing narration, static audio or browser voice (safe
 * when idle). Pause, step changes and leaving the lesson call this so audio
 * never outlives its lesson step; the active session saves its position
 * through its onStop hook before the audio is released.
 */
export function cancelSpeech(): void {
  const current = playback;
  playback = null;
  if (current) {
    if (current.timeoutId !== null) window.clearTimeout(current.timeoutId);
    try {
      current.onStop?.();
    } catch {
      // Saving position is best-effort.
    }
    if (current.audio) disconnectAudio(current.audio);
    if (current.utterance) {
      current.utterance.onend = null;
      current.utterance.onerror = null;
    }
  }
  if (speechSupported()) window.speechSynthesis.cancel();
  if (current) for (const listener of cancelListeners) listener();
}

export function ReadAloudButton({
  slug,
  step,
  getText,
  className,
}: {
  /** Lesson slug — keys the remembered position and the audio manifest. */
  slug: string;
  /** Zero-based lesson step currently shown. */
  step: number;
  /** Returns the visible prose to speak when the button is pressed. */
  getText: () => string;
  className?: string;
}) {
  const t = useTranslations("lesson");
  const [status, setStatus] = React.useState<NarrationStatus>("idle");
  const [hidden, setHidden] = React.useState(false);

  const lastSaveRef = React.useRef(0);
  const voicesRef = React.useRef<SpeechSynthesisVoice[]>([]);
  const slugRef = React.useRef(slug);
  const stepRef = React.useRef(step);
  const getTextRef = React.useRef(getText);

  React.useEffect(() => {
    slugRef.current = slug;
    stepRef.current = step;
    getTextRef.current = getText;
  }, [slug, step, getText]);

  // Rendered only after hydration so SSR (null) and the first client render
  // agree; the control then appears a tick later.
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Keep a live voice list for the browser-voice fallback — Chrome populates
  // voices asynchronously, so the list can be empty on the very first call.
  React.useEffect(() => {
    if (!speechSupported()) return;
    const synth = window.speechSynthesis;
    const refresh = () => {
      voicesRef.current = synth.getVoices();
    };
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => {
      synth.removeEventListener("voiceschanged", refresh);
    };
  }, []);

  // Leaving the lesson ends narration; the active session saves its position
  // through its onStop hook.
  React.useEffect(() => {
    return () => {
      cancelSpeech();
    };
  }, []);

  // A stop from anywhere (pause, a step change, leaving) puts the control
  // back to its idle state.
  React.useEffect(() => {
    const onCancel = () => {
      setStatus("idle");
    };
    cancelListeners.add(onCancel);
    return () => {
      cancelListeners.delete(onCancel);
    };
  }, []);

  const beginBrowserSpeech = React.useCallback((prose: string): boolean => {
    if (!speechSupported()) return false;
    // Same pipeline as the offline files: narration text, then the English
    // pronunciation overrides (lesson prose is authored in English).
    const narration = applyNarrationPronunciation(toNarrationText(prose), "en");
    if (!narration) return false;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(narration);
    utterance.lang = SPEECH_LANG;
    const voices = voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices();
    const voice = pickVoice(SPEECH_LANG, voices);
    if (voice) utterance.voice = voice;
    const session: ActivePlayback = {
      audio: null,
      utterance,
      timeoutId: null,
      onStop: null,
    };
    playback = session;
    const finish = () => {
      if (playback !== session) return;
      playback = null;
      setStatus("idle");
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    synth.speak(utterance);
    setStatus("playing");
    return true;
  }, []);

  const startPlayback = React.useCallback(() => {
    const prose = getTextRef.current().trim();
    if (!prose) return;

    // Starting narration ends anything already playing.
    cancelSpeech();
    const sectionSlug = slugRef.current;
    const sectionStep = stepRef.current;
    const saved = readNarrationPosition(sectionSlug);
    const resumeTime =
      saved && saved.step === sectionStep && saved.time > 0.5 ? saved.time : 0;
    const audioUrl = narrationAudioForSection(NARRATION_AUDIO, sectionSlug, sectionStep);

    const fallbackToBrowser = (reason?: unknown): boolean => {
      if (reason) console.warn("[narration] offline audio unavailable, using browser voice", reason);
      if (beginBrowserSpeech(prose)) return true;
      // No audio file and no browser voice: hide the control cleanly.
      setStatus("idle");
      setHidden(true);
      return false;
    };

    if (!audioUrl || !audioSupported()) {
      fallbackToBrowser();
      return;
    }

    const audio = new Audio();
    audio.preload = "auto";
    audio.src = audioUrl;

    const session: ActivePlayback = {
      audio,
      utterance: null,
      timeoutId: null,
      onStop: () => {
        const time = audio.currentTime;
        if (Number.isFinite(time) && time > 0.5) {
          writeNarrationPosition(sectionSlug, {
            step: sectionStep,
            time,
            speed: DEFAULT_NARRATION_SPEED,
          });
        }
      },
    };
    playback = session;
    setStatus("loading");

    let failed = false;
    let started = false;
    const fail = (reason: unknown) => {
      if (failed || playback !== session) return;
      failed = true;
      if (session.timeoutId !== null) {
        window.clearTimeout(session.timeoutId);
        session.timeoutId = null;
      }
      playback = null;
      disconnectAudio(audio);
      fallbackToBrowser(reason);
    };

    audio.onloadedmetadata = () => {
      if (playback !== session || resumeTime <= 0) return;
      const total = Number.isFinite(audio.duration) ? audio.duration : 0;
      // A saved time past the end of this file starts the step from the top.
      if (total === 0 || resumeTime < total - 0.5) {
        try {
          audio.currentTime = resumeTime;
        } catch {
          // Seeking before the media is ready is ignored; play from the start.
        }
      }
    };
    audio.ontimeupdate = () => {
      if (playback !== session) return;
      const time = audio.currentTime || 0;
      const now = Date.now();
      if (time > 0.5 && now - lastSaveRef.current >= SAVE_INTERVAL_MS) {
        lastSaveRef.current = now;
        writeNarrationPosition(sectionSlug, {
          step: sectionStep,
          time,
          speed: DEFAULT_NARRATION_SPEED,
        });
      }
    };
    audio.onended = () => {
      if (playback !== session) return;
      playback = null;
      session.timeoutId = null;
      writeNarrationPosition(sectionSlug, {
        step: sectionStep,
        time: 0,
        speed: DEFAULT_NARRATION_SPEED,
      });
      setStatus("idle");
    };
    audio.onerror = () => fail(new Error("audio failed to load"));

    // A load or start that never finishes must not leave a permanent spinner.
    session.timeoutId = window.setTimeout(() => {
      if (playback !== session || started) return;
      fail(new Error("audio playback timed out"));
    }, AUDIO_LOAD_TIMEOUT_MS);

    // Started synchronously inside the click, so browsers count it as a user
    // gesture. Nothing autoplays on page load or step change.
    const playPromise = audio.play();
    if (playPromise) {
      playPromise
        .then(() => {
          if (playback !== session) return;
          started = true;
          if (session.timeoutId !== null) {
            window.clearTimeout(session.timeoutId);
            session.timeoutId = null;
          }
          setStatus("playing");
        })
        .catch((error) => fail(error));
    }
  }, [beginBrowserSpeech]);

  /**
   * Stops playback and saves where it stopped (cancelSpeech runs the active
   * session's onStop hook). The pause button disappears; the speaker button
   * starts again from the saved position.
   */
  const pausePlayback = React.useCallback(() => {
    cancelSpeech();
    setStatus("idle");
  }, []);

  const onSpeaker = () => {
    if (status === "idle") {
      startPlayback();
    } else {
      pausePlayback();
    }
  };

  if (!mounted || hidden) return null;

  const audioUrl = narrationAudioForSection(NARRATION_AUDIO, slug, step);
  if (!audioUrl && !speechSupported()) return null;

  const active = status === "loading" || status === "playing";
  const buttonClass =
    "inline-flex shrink-0 items-center justify-center rounded-lg border p-2 transition-all duration-200 motion-reduce:transition-none active:scale-90 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const idleStyle = "text-muted-foreground hover:bg-accent hover:text-foreground";
  const activeStyle = "border-primary/40 bg-primary/10 text-primary";

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={onSpeaker}
        aria-label={t("listen")}
        title={t("listen")}
        aria-pressed={active}
        className={cn(buttonClass, active ? activeStyle : idleStyle)}
      >
        <Volume2 className="h-4 w-4" />
      </button>
      {active && (
        <button
          type="button"
          onClick={pausePlayback}
          aria-label={t("pauseNarration")}
          title={t("pauseNarration")}
          className={cn(buttonClass, idleStyle)}
        >
          <Pause className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
