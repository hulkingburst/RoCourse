# Nightly QA pass (local only)

Goal: prove the whole course is completable end to end against a local site and
a fresh local PostgreSQL database. The pass is **report-only** and **never touches
production** (no production Neon, no production accounts, leaderboard, or external
QA data).

## What is installed on this computer

- Portable PostgreSQL 17 binaries: `C:\dev\rocourse-qa\pgsql\bin`
- Local cluster: `C:\dev\rocourse-qa\pgdata`, listening on `127.0.0.1:55432`
- Logs: `C:\dev\rocourse-qa\logs` (`postgres.log`, `dev.log`, `reset.log`)
- QA database: `rocourse_qa` (trust auth, user `postgres`), size after a fresh
  reset is about **8.4 MB** (8614 kB after migrations; 8710 kB after the fresh
  account is created through app sign-up).

The QA environment lives in repo-root `.env.qa` (gitignored by `.env*`):

```
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/rocourse_qa
DATABASE_URL_UNPOOLED=postgresql://postgres@127.0.0.1:55432/rocourse_qa
AUTH_SECRET=<random local secret>
AUTH_TRUST_HOST=true
```

`scripts/qa/start-dev.mjs` loads `.env.qa` and blanks the production-only keys
(`VERCEL_OIDC_TOKEN`, `BLOB_READ_WRITE_TOKEN`, `ELEVENLABS_API_KEY`) before Next
loads env, and refuses a non-local `DATABASE_URL`.

## Nightly commands

Run all commands from the repo root (`C:\dev\rocourse`).

1. Nightly QA run script (always does steps 1-4 below, then stops on any
   failure):

   ```
   node scripts/qa/nightly.mjs
   ```

   The script runs these steps in order and exits 1 on the first failure, so
   the course pass never starts on a half-reset database or account:

   1. **Local-only guard.** Loads `.env.qa` (and checks the shell
      `DATABASE_URL`, if set) and refuses to run unless the URL is
      `postgresql://postgres@127.0.0.1:55432/rocourse_qa`. Any other host,
      port, database name or hosted URL (Neon/Vercel) is rejected.
   2. **Fresh local database.** `scripts/qa/manage-db.mjs reset` starts the
      local cluster if needed, drops/recreates `rocourse_qa` with `--force`,
      applies all 30 Prisma migrations and prints the size. `reset` has the
      same local-only guard and does not seed an account.
   3. **Restart the dev server on localhost:3217.** Stops the old process on
      port 3217, starts `scripts/qa/start-dev.mjs 3217` in the background
      (log `C:\dev\rocourse-qa\logs\dev.log`) and waits for
      `http://localhost:3217/lessons` to answer 200. Use `-H localhost` (not
      `127.0.0.1`): on Next 16.4.5 with next-intl `localePrefix: as-needed`,
      binding `127.0.0.1` makes English rewrites look cross-origin and causes
      a 307 self-loop.
   4. **Fresh QA account through the app sign-up path.**
      `scripts/qa/fresh-account.mjs` deletes `qa-nightly@local.test` and every
      row tied to it (progress profile, lessons, XP and review fields,
      completions, section completions, weekly XP, notifications/badges,
      questions/answers, follows, feedback, poll votes), then creates a
      brand-new account with the same credentials
      (`qa-nightly@local.test` / `QaNightly-2026!`) by calling the app's normal
      `createAccount` server action on `http://localhost:3217`, signs in with
      the password through `/api/auth/callback/credentials`, and checks the
      session. It proves the account starts at zero: 0 completed lessons, 0
      XP, no reviews, no badges, no certificate, 0 progress/completion/XP/
      notification rows in local Postgres. It prints the exact counts. Any
      mismatch stops the run (exit 1) and must be fixed before the pass. The
      app's sign-up action runs its normal public-text moderation check on the
      display name "QA Nightly"; no credentials, progress or production data
      leave the machine.
   5. **Offline preflight + driver files.** Runs
      `verify-solutions.mjs` and `verify-writecode.mjs`, then copies
      `solutions.js` and `browser-pass.js` to `public/qa-tmp/` for the browser.

   If the cluster or binaries are missing: install the EDB PostgreSQL 17 zip
   under `C:\dev\rocourse-qa\pgsql` (extract so `pgsql\bin` exists), then run
   `node scripts/qa/manage-db.mjs init` and rerun `node scripts/qa/nightly.mjs`.

   The preflight runs every QA reference solution and every checked WriteCode
   answer against the lesson's real hidden Luau checks with
   `public/luau/luau.js`. `public/qa-tmp` is temporary and must be deleted
   after the pass.

2. Freebuff browser: open an incognito tab at `http://localhost:3217/lessons`.
   Clear `localStorage` and `sessionStorage`, then inject the driver with
   `preview_debug evaluate`:

   ```js
   (async () => {
     const s = await (await fetch('/qa-tmp/solutions.js', { cache: 'no-store' })).text();
     (0, eval)(s);
     const b = await (await fetch('/qa-tmp/browser-pass.js', { cache: 'no-store' })).text();
     (0, eval)(b);
     return await __qa.init();
   })()
   ```

   `init()` clears local/session storage, reads all 117 lessons in course order
   from `/lessons`, and checks that the second lesson is locked on a fresh
   profile. It returns the lesson count, first/last lesson, and `precheck`.
   Current course totals (content snapshot, Update 14 Final Project Overhaul):
   **117 lessons, 810 minutes, 11 sections** (Luau Basics has 21 lessons; Leveling Up
   has 11). A full pass expects **11 SectionCompletion rows**, one per section.

3. Start the background pass (the evaluate bridge has a 10s limit, so do not
   await the whole pass in one evaluate):

   ```js
   __qa.start()
   ```

   Poll with `__qa.status()` every few seconds until `running` is false. If a
   lesson fails, `failures` gives the lesson slug and reason and the pass stops.
   The driver runs each lesson in a same-origin iframe, reads activity answers
   from the lesson's own React props (`Mcq`, `FillBlank`, `PredictOutput`,
   `FixBug`, `ArrangeCode`, `WriteCode`), uses `scripts/qa/solutions.js` for
   `RunCode` and the two checkpoints, clicks Continue/Finish, and verifies the
   saved `luau-learn:progress:v1` record (`completedAt`, not skipped, activity
   count). The next lesson must load unlocked; the second lesson lock is checked
   during `init()`.

   Note: if the preview tab is backgrounded, Chrome clamps `setTimeout` to ~1s.
   The driver uses non-clamped `MessageChannel` yields for polling, so keep
   using it as-is.

4. Finish: verify persistence, sign in the local QA account, and check end pages
   in the background:

   ```js
   __qa.startFinish()
   ```

   Poll `__qa.status()` until `finishing` is false and `end` is present (or
   `finishError` is set).    `finish()` reloads `/profile` from localStorage to
   prove persistence, signs in `qa-nightly@local.test` (local DB only, created
   through the app sign-up path by `fresh-account.mjs`), waits for the login sync push,
   and checks `/profile` (117 of 117 lessons), `/certificate` (QA Nightly
   certificate), and `/leaderboard` (QA Nightly row) plus the leaderboard API.
   The local account credential is local-only: `qa-nightly@local.test` /
   `QaNightly-2026!`.

5. Collect the report:

   ```js
   __qa.report()
   ```

   Save the JSON if wanted (for example copy it to
   `C:\dev\rocourse-qa\last-report.json`). Also check the dev server log for
   500s and the browser console/network logs for external calls.

6. Clean up the temporary injection files:

   ```
   rm -rf public/qa-tmp
   ```

   Do not kill the local Postgres or dev server unless you want to stop them
   (`node scripts/qa/manage-db.mjs stop`); the next night's `reset` and server
   start are idempotent.

## First pass results (115 lessons, local-only)

- Fresh DB size: **8646 kB (~8.4 MB)** after reset + QA account seed; about
  **8918 kB (~8.7 MB)** after the full pass and account sync.
- Pass: **115/115 lessons, 0 failures** in the browser driver. The first 105
  lessons took ~312 s; the confirmed final-project bug below blocked the
  remaining 10, so the QA driver used a workaround for final-project steps 5
  and 6 and finished the remaining lessons in ~36 s. Total lesson time was
  ~348 s (~5.8 min), plus ~6 s for the end-page checks.
- Workarounds used: `final-project` steps 5 and 6 (`pre-solved Variant activity
  with unsolved stepper`). This is a real site bug, reported in Notion; the
  driver calls the stepper `onResult(true, true)` only so the pass can continue.
  It does not fix the site.
- Progress/end pages: localStorage 115/115, `finishedPath=tycoon`, XP 7640;
  reloaded `/profile` showed `Overall progress 115/115`; local sign-in
  `qa-nightly@local.test` worked; signed-in `/profile` showed 115/115;
  `/certificate` showed `QA Nightly` and `Your certificate`; `/leaderboard` and
  `/api/leaderboard` returned the QA Nightly row. Local Postgres had 1
  ProgressProfile, 1 CourseCompletion, 11 SectionCompletion and 1 WeeklyXp row
  (weekly XP capped at 5000).
- Findings added to Notion (Type `Bug`): (1) final-project Variant activities
  mount as Correct and block Continue (severity 9;
  `src/components/lessons/lesson-stepper.tsx:236-239,377-383`,
  `content/lessons/final-project.mdx:341,469`, activities initialize from
  `alreadySolved || stepSolved`, e.g. `fill-blank.tsx:56`,
  `write-code.tsx:87`); (2) the refactoring instruction names `damage` while the
  starter and hidden checks use `dmg` (severity 4;
  `content/lessons/refactoring.mdx:287,288,302-307`).
- Dev log: no 500/404/TypeError/ECONNREFUSED/ENOTFOUND entries during the pass;
  local-only, no production calls.
- `finish()` note: signed-out `/profile` shows the sign-in prompt, so the guest
  check looks for the sidebar `Overall progress 115/115`; it then signs in and
  checks the signed-in profile, certificate and leaderboard.

## Second pass results (2026-12-17, commit 0f62bd6)

- Fresh DB size: **8646 kB (~8.4 MB)** after reset + QA account seed; about
  **8990 kB (~8.8 MB)** after the full pass and review checks.
- Pass: **115/115 lessons, 0 failures, 0 workarounds** in ~296 s (~4.9 min)
  for the lessons, plus ~6 s for end checks. 678 steps, 420 activities (Mcq
  160, FillBlank 94, FixBug 29, WriteCode 91, PredictOutput 5, ArrangeCode 29,
  RunCode 9, Checkpoint 2, ChooseBuild 1).
- Both earlier findings are fixed: the final-project Variant/stepper bug no
  longer blocks Continue (0 workarounds), and the refactoring instruction now
  says to keep `dmg`.
- End pages: guest profile 115/115, local sign-in, signed-in profile 115/115,
  `/certificate` QA Nightly, `/leaderboard` and API QA Nightly row. Local
  Postgres: 1 ProgressProfile, 1 CourseCompletion, 11 SectionCompletion, 1
  WeeklyXp row.
- New spaced review feature checked: `/review` loads and shows Due now /
  Upcoming / All reviews; a due lesson shows **Mark reviewed**; marking it
  advances stage 0 -> 1 with the next review 7 days later and keeps
  `completedAt` and XP unchanged; stage 2 shows the 30-day review and stage 3
  shows Done (3 of 3); export includes `reviewStage`, `reviewDueAt` and
  `lastReviewedAt`; import preserves them; cloud sync stored the review fields
  in local Postgres; `/review/welcome` re-rendered a missed activity, accepted
  the answer, cleared `missedSteps` and left XP unchanged.
- No new bugs found; no new Notion rows added. Dev log: no 500/404/TypeError/
  ECONNREFUSED/ENOTFOUND entries.
- QA driver fix: `init()` no longer overwrites `__qa.report` with `null`, so
  `__qa.report()` works after `init()`.

## Update 12 Typed Luau check (2026-12-18, commit 40d3bf9)

- Course totals from `src/generated/content-snapshot.json`: **116 lessons**,
  **654 minutes**, **11 sections** (Luau Basics: 21 lessons, +1 for
  `typed-luau` at order 5 after `types`). Full pass still expects **11
  SectionCompletion rows** (section count unchanged).
- QA solutions: added `typed-luau` `safeDouble` RunCode reference answer to
  `scripts/qa/solutions.js` and `verify-solutions.mjs`; the browser driver
  reads `typed-luau` from `/lessons` in course order and uses the lesson's own
  `addCoins` WriteCode answer (hidden checks 5/5) and the new `safeDouble`
  RunCode solution (9/9).
- Browser driver no longer hardcodes 115: `finish()` builds the profile check
  from the lesson total read from `/lessons` (116/116).
- Preflight: **12/12** QA solutions pass their hidden checks (including
  `typed-luau (runCode) 9/9`); **16/16** checked WriteCode activities pass
  (including `typed-luau.mdx 5/5`).
- Full local pass after `node scripts/qa/nightly.mjs`: **116/116 lessons, 0
  failures, 0 workarounds** in ~316 s (~5.3 min) plus ~6 s end checks; 684
  steps, 425 activities (Mcq 162, FillBlank 95, FixBug 29, WriteCode 92,
  PredictOutput 5, ArrangeCode 29, RunCode 10, Checkpoint 2, ChooseBuild 1).
  `typed-luau` passed with all 5 activities (Mcq, FillBlank, WriteCode, Mcq,
  RunCode), 5 first-try steps and 5 activities solved. End pages: guest and
  signed-in profile 116/116 (Luau Basics 21/21), certificate QA Nightly,
  leaderboard and API QA Nightly row. Local Postgres: 1 ProgressProfile, 1
  CourseCompletion, **11 SectionCompletion**, 1 WeeklyXp. Dev log clean.

## Fresh-account reset test (2026-12-18)

- Guard test: with `QA_DATABASE_URL` set to a non-local host, a wrong port
  (5432) or a wrong database (`postgres`), `manage-db.mjs reset` refused to run
  and exited 1 before touching the database.
- Standalone `fresh-account.mjs` on the populated database deleted the old
  `qa-nightly@local.test` account and all its rows: 1 user, 1 ProgressProfile,
  1 CourseCompletion, 11 SectionCompletion, 1 WeeklyXp, 9 Notification rows
  (and 7 AuthAttempt retry rows), then created a brand-new account through the
  app sign-up action, signed in with the password, and verified the zero
  state.
- Full `node scripts/qa/nightly.mjs` run: local guard OK; fresh `rocourse_qa`
  with all 30 migrations (8614 kB, 8710 kB after the new account); dev server
  restarted on localhost:3217; new account id created via app sign-up with
  handle `qa-nightly`; password sign-in OK; zero state before the pass:
  completed lessons **0**, XP **0**, reviews **0**, badges **0**, certificates
  **0**; DB counts for the account: ProgressProfile 0, CourseCompletion 0,
  SectionCompletion 0, WeeklyXp 0, WeeklyFirst 0, Notification 0, Question 0,
  QuestionAnswer 0, Follow 0, FeedbackTicket 0, PollVote 0, User 1. Preflight
  11/11 solutions and 15/15 WriteCode answers; browser driver files copied to
  `public/qa-tmp`.

## Report-only rule

During the pass, do **not** edit production source, lesson content, or fix bugs.
Record each bug in the Notion findings table:

- Page: **RoCourse Planner**
- Table block: `431e890d-cd36-8038-b620-ddbc90962b4c`
- Columns: `Issue | Type | Severity 1-10 | Description`
- Type: `Bug`
- Each row: title, severity, cause with `file:line` or page, and the smallest fix.
- Read existing rows first and skip anything already there. No dates in rows.

## Daily chat notes (compact)

```
Nightly:  node scripts/qa/nightly.mjs   (guard + fresh DB + dev restart + fresh account via app sign-up + zero-state proof + preflight + temp copy)
Failures: stop; never run the pass on a half-reset account
Browser: incognito http://localhost:3217/lessons -> clear storage -> evaluate solutions.js + browser-pass.js -> await __qa.init()
Run: __qa.start(); poll __qa.status(); then __qa.startFinish(); poll until end; __qa.report()
Cleanup: rm -rf public/qa-tmp
Report: Notion table 431e890d-cd36-8038-b620-ddbc90962b4c, Type Bug, no duplicates, no dates
```

## Files

- `scripts/qa/nightly.mjs`: nightly QA run script (local guard, fresh DB, dev server restart, fresh account via app sign-up, zero-state proof, preflight, driver files).
- `scripts/qa/local-guard.mjs`: local-only DB URL guard (`127.0.0.1:55432`, `rocourse_qa` only).
- `scripts/qa/fresh-account.mjs`: deletes the QA account and its rows, recreates it through the app sign-up action, signs in, proves zero state.
- `scripts/qa/manage-db.mjs`: local Postgres lifecycle (`init|start|stop|reset|size|status`).
- `scripts/qa/start-dev.mjs`: local env guard + `next dev -H localhost -p 3217`.
- `scripts/qa/solutions.js`: QA-only reference code for RunCode and checkpoints.
- `scripts/qa/verify-solutions.mjs`: offline hidden-check verification for `solutions.js`.
- `scripts/qa/verify-writecode.mjs`: offline hidden-check verification for the 15 checked WriteCode answers.
- `scripts/qa/browser-pass.js`: browser iframe driver (`window.__qa`).
- `.env.qa`: local-only QA env (gitignored).
