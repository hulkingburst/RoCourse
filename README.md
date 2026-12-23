# RoCourse

[CHANGELOG](./CHANGELOG.md)

![RoCourse](public/RoCourseREADME.png)

**Learn Luau by building real Roblox games — one tiny step at a time.**

RoCourse is a free, interactive course that treats you like a builder, not a
spectator. No copy-paste tutorials, no walls of theory. You assemble real game
code yourself, one short step at a time, and the course only moves forward when
you actually solve each activity.

**Free forever. No paywall, no sign-up wall, no tricks.** All lessons, every
activity type, and the full Luau playground work without an account. Accounts
are optional and exist purely to sync your progress across devices.

> Built with AI, reviewed by a human. The course is developed with AI
> assistance to stay free and source-available — and every lesson, activity,
> and feature is then reviewed and managed by a human before it ships.

## Why you'll actually finish

- **Micro-lessons, not lectures.** Every lesson is a chain of tiny steps: a
  concept, a tiny example, one activity. You're never more than a minute from
  the next win.
- **Solved-activity gating.** Lessons lock in order — the next step unlocks only
  when you've solved the current one. A step you cannot solve can be skipped to
  keep moving, but the lesson stays incomplete until you come back and answer
  it. A whole lesson can be skipped from its header too: the next lesson opens,
  but the skipped lesson stays incomplete and cannot count toward a section or
  course certificate until you answer every step and finish it. Past the final
  project, the optional sections (Anti-Cheat & Safety, Advanced Studio) are the
  exception: their first lesson is open from day one, so you can start there
  without working through the course first.
- **Autosaved progress.** Everything saves as you go, and it syncs to the cloud
  the moment you sign in.

## What's inside

- **117 lessons across two complete games** — a Coin Tycoon and a collection
  game — covering real Roblox Studio workflows and Luau fundamentals, plus
  optional extra sections: an Anti-Cheat & Safety practice track and an
  Advanced Studio section on ViewportFrames rendering and plugin development.
- **Ten activity types** that make you write, predict, fix, and arrange real
  code: multiple choice, fill-in-the-blank, write-the-code, predict-the-output,
  fix-the-bug, arrange-the-code, run-the-code, choose-your-build, build-checkpoint, and save-checkpoint.
- **A live Luau playground** running in your browser, so you can experiment
  anywhere in the course.
- **Daily challenges and a final certificate** to keep your streak alive and
  celebrate the finish line.
- **A 60-second drill** — a timed sprint through harder Luau questions, with
  your best score saved to your profile.
- **XP and levels** — lessons, quizzes, daily challenges, and drills all earn
  XP, and a weekly leaderboard ranks the top earners (guests included).
- **A Luau reference and a weekly XP leaderboard** — look anything up, or see
  who earned the most XP this week. Every account has a profile page that is
  public by default and reachable by link (never your email); you can make it
  private in Settings.
- **Inline glossary popovers** — hover any key term in a lesson (part,
  workspace, tween, event, …) for a one-line definition and a link to the
  lesson that teaches it.
- **Annotated Studio walkthroughs** — coloured zones drawn over real Roblox
  Studio screenshots label each area of the Studio window. Click a screenshot
  to enlarge it, and every step carries a plain-language caption, alt text and
  a colour-keyed list of the zones. The first tour is in `studio-window`: the
  default layout, turning Output on from the Window menu, and the tidier final
  layout.
- **Listen to every lesson** — a small speaker button on each lesson reads the
  step's prose aloud: press it to start, a pause button appears beside it while
  it plays, and it remembers your place per lesson. The voice is generated offline with
  Kokoro-82M (Apache 2.0) and shipped as static Opus files under `public/audio/`
  — no account, no API key, no quota, and no speech service. Only the lesson's
  prose is read: no navigation, no controls, and no code read out character by
  character, with acronyms like GUI spoken naturally and pauses at every
  heading and list item. If an audio file is missing, the control falls back to
  the browser's built-in voice, and hides itself cleanly if that is unavailable.
- **Progress backup** — export your progress to a download any time, and import
  a backup to restore it on any device. Guest progress lives on your device;
  signing in syncs it to the cloud.
- **Optional cloud sync** so your progress follows you across devices.
- **A notifications bell** — new site updates, badges you earn, and replies to
  your feedback all land in one place, so you never miss what changed.
- **Feature and site polls** — vote on what should be built next, or rate how
  the site is doing. Polls arrive in the bell, tally live, and no account is
  needed to cast a ballot. Each poll closes after a set number of days, shows
  its final results to everyone, files the outcome as an issue in the feedback
  repo, and retires its bell entry after a per-poll results window (one day by
  default; the current site-UI poll keeps results up for two days), so the bell
  only shows what's still open.
- **Typed feedback** — flag a bug, request a feature, or suggest an improvement
  straight to the course author. Signed in? A notification lands in your bell
  the moment the author replies.
- **English and Spanish.** Every screen is localized — the interface, all
  guides, the FAQ, and the full interactive content (every quiz question,
  daily challenge, and reference entry). English lives at the root URL;
  Spanish is served at `/es`.

## How the course works

- Lessons are a chain of short **steps** — a concept, a tiny example, often one
  activity. You never face a wall of text.
- Every step's activity must be **solved** before the next unlocks, or skipped
  to move on. A lesson is complete only when no skipped step remains. **Skip
  lesson** at the top of a lesson opens the next one without completing it, so a
  skipped lesson counts toward no certificate until it is finished. Progress is
  saved as you go, so you always pick up where you left off.
- Lessons are organized into **sections** that build on each other, from your
  first script all the way to publishing a finished game.
- You can **experiment freely** in the built-in Luau playground at any point in
  the course, or look up any concept in the Luau reference.

## Lesson narration audio

Lesson narration is pre-generated once on the author's machine and committed as
static files. The site never synthesizes speech at build time or at runtime and
never calls a speech API.

- **Where the files live:** `public/audio/<slug>/step-<n>-<hash>.opus` — one
  mono Opus file (24 kbps, 48 kHz) per lesson step, served from the same origin.
  The whole course is 695 files, 70.43 MB (73,847,601 bytes), which fits Vercel
  Hobby's 100 MB static upload limit.
- **File names:** `<hash>` is the first 16 hex characters of the SHA-256 of
  `voice + "\n" + spoken text`, where the spoken text is the narration after
  `toNarrationText` and the pronunciation overrides below. The same spoken text
  and voice always give the same file name, so an unchanged step is never
  regenerated; an edited step, or an override that applies to it, gets a new
  file and the old one is deleted as an orphan.
- **Pronunciation:** `src/lib/narration-pronounce.ts` holds a per-language
  override table (`en`, `es`) applied to the narration text before it is hashed
  and phonemized, and before the browser voice fallback speaks it. Each entry
  replaces a word with a respelling the voice reads correctly, for example
  English `Roblox` → `Row-blox` (long o), `Robux` → `Row-bux`, `Rojo` →
  `Roh-ho`, `Gui` → `gee-you-eye`, `Async` → `A-sink`, `JSON` → `jay-son`,
  `OOP` → `oh-oh-pee`, `typeof` → `type-of`, plus context phrases for
  heteronyms such as `things live` → `things liv`, `lives in` → `livs in`,
  `use` → `yooz` (verb) with noun phrases kept as `yooce`, and `close` →
  `cloze` (verb) with "near" kept as `klohss`. The Spanish table is separate
  (`Roblox` → `Ro-blox`; `Rojo` needs no entry because Spanish already reads it
  "ro-ho"). There are 71 English and 30 Spanish overrides. Because the overrides
  are part of the hashed spoken text, editing one entry regenerates only the
  clips that contain the term; every other clip keeps its file.
- **Manifest:** `src/generated/audio-manifest.json` maps each lesson slug to its
  step files. A `null` entry (or a file deleted from disk) makes the player fall
  back to the browser's SpeechSynthesis voice, and the control hides itself if
  that is unavailable too.
- **Voices:** English `am_michael`, Spanish `em_alex`, set in
  `src/lib/narration-audio.ts` (one fixed voice per language). Lessons are
  authored in English for every locale, so the default generator run uses
  `--lang en`.
- **Credit:** the footer shows "Narration voice: Kokoro-82M (Apache 2.0)" in
  English and Spanish. Kokoro-82M is Apache 2.0 (commercial use allowed, no
  credit required; the credit is included anyway).

### Regenerate the audio

The generator runs on the CPU only, in one process, at below-normal priority,
and renders in small chunks with a short pause so the PC stays usable. It is an
author-time tool only.

1. One-time setup (outside the repo):

   ```bash
   python -m venv ~/.cache/rocourse-kokoro/venv
   ~/.cache/rocourse-kokoro/venv/Scripts/python -m pip install kokoro-onnx
   # macOS/Linux: ~/.cache/rocourse-kokoro/venv/bin/python
   ```

   `ffmpeg` with `libopus` must be on `PATH`. The Kokoro-82M model and voice
   pack (~340 MB) download on the first run to `~/.cache/rocourse-kokoro`
   (override with `KOKORO_MODEL_DIR`; override the Python interpreter with
   `KOKORO_PYTHON`).

2. Start the dev server so the generator can read every lesson's rendered
   steps with the app's own `extractProseText`. The generator reads
   `http://localhost:3217` by default (the port the QA/dev scripts use, e.g.
   `npx next dev -H localhost -p 3217`); if your server runs on another port
   (plain `npm run dev` uses 3000), pass `--url http://localhost:<port>`.

3. Generate:

   ```bash
   npm run audio:generate                          # whole course
   npm run audio:generate -- --lesson welcome      # one lesson
   npm run audio:generate -- --lang es             # Spanish voice (em_alex)
   ```

   Only missing or changed sections are rendered; orphans are deleted, the
   manifest is rewritten, and the run logs progress plus the total
   `public/audio` size. The dev server reads lesson files fresh, so after you
   edit a lesson just run the generator again: only the edited step gets a new
   file and the old file is removed.

   Pronunciation overrides live in `src/lib/narration-pronounce.ts`: edit the
   `en` or `es` table and run the generator again; only steps whose spoken text
   changed get a new file. Bitrate and sample rate are not part of the file
   name, so after changing `OPUS_BITRATE` in `scripts/kokoro_generate.py` (and
   `NARRATION_AUDIO_BITRATE` in `src/lib/narration-audio.ts`) delete
   `public/audio` first so every file is rendered again at the new bitrate.

## Walkthrough screenshots

Lessons can show an ordered screenshot walkthrough with the `<Walkthrough>` MDX
component (`src/components/lessons/walkthrough.tsx`, registered in
`src/content/mdx-components.tsx`). Each step is one pre-annotated screenshot
with coloured zones and readable labels, a caption, alt text, and the zones
listed in reading order.

- **Where the files live:** `public/img/walkthroughs/<topic>/` — static WebP
  images, 1440 px wide master, under 150 KB each. Nothing is drawn at runtime
  and no third-party tool is involved.
- **Reserve the space:** pass each file's exact `width` and `height` in the
  step, so the image box keeps its size while the page loads and nothing shifts.
- **Write real alt text:** name the zones the screenshot shows. The caption
  lists them in plain words too, because the labels inside a screenshot get
  small on a phone.
- **Keep the prose as the source:** the whole walkthrough carries
  `data-narration-skip`, so its visual captions stay out of the pre-generated
  lesson narration and the original lesson text still carries the meaning.
- **One screenshot per step:** click or tap to enlarge, Escape or the close
  button closes it. No autoplay and no carousel.

## For learners

- **Everyone starts free.** The whole course is playable with no account, and
  your progress is saved locally on your device.
- **Sign in to sync.** Create a free account to carry your progress across
  devices. Accounts appear on the weekly leaderboard by default and can hide
  themselves in Settings.
- **Private when you want it.** A profile page is public by default and
  reachable by anyone with the link, never shows your email, and is not indexed
  by search engines. One switch in Settings makes it private.
- **Be seen.** Finish the course, then submit your game to the learner
  showcase — every submission is reviewed by a person before it appears.
- **Get help.** A community library of Roblox/Luau assets on the resources page
  is hand-vetted and added to only after a human review.

## New to Luau or Roblox?

If you're brand new, start at the very beginning — the first section assumes
nothing and walks you through opening Roblox Studio and writing your very first
script. No prior coding experience needed.

## License

RoCourse is source-available under the
[PolyForm Strict License 1.0.0](./LICENSE).

Plainly: the source is fully public on GitHub, and you're welcome to read it,
run it, and learn from it for any noncommercial purpose. What the license
protects is the work itself — you may **not** redistribute the code or build
derivative versions of it (including the course content) as your own, and
commercial use requires permission. It's open eyes, not open season.

The licence covers the source code and course content. Your use of the hosted
site is governed separately by the [Terms of Service](/terms), and the
third-party notices for bundled dependencies are in [NOTICE](./NOTICE).

RoCourse is an independent educational project. It is not affiliated with,
endorsed by, or sponsored by Roblox Corporation. Roblox, Roblox Studio and Luau
are properties of Roblox Corporation; Luau is used under its MIT licence.
