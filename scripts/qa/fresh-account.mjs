#!/usr/bin/env node
/**
 * Resets the local-only QA account for the nightly pass.
 *
 * 1. Refuses to run unless the database URL is the local QA database
 *    (127.0.0.1:55432, database rocourse_qa).
 * 2. Deletes qa-nightly@local.test and every row tied to it: progress profile
 *    (lessons, XP and review fields), completions, section completions, XP
 *    rows, notifications/badges, questions, follows, feedback, poll votes.
 * 3. Creates a brand-new account with the same credentials through the app's
 *    normal sign-up action on http://localhost:3217 (the same createAccount
 *    server action the sign-up dialog calls).
 * 4. Signs in with the email and password through the app's credentials
 *    endpoint and checks the session.
 * 5. Proves the account starts at zero: 0 completed lessons, 0 XP, no
 *    reviews, no badges, no certificate. Any mismatch throws and exits 1, so
 *    the nightly pass never runs on a half-reset account.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { ROOT, loadLocalQaEnv } from "./local-guard.mjs";

const BASE = process.env.QA_BASE_URL || "http://localhost:3217";
export const QA_ACCOUNT = {
  email: "qa-nightly@local.test",
  name: "QA Nightly",
  password: "QaNightly-2026!",
};

const fail = (message) => {
  throw new Error(`[qa-fresh] ${message}`);
};

function check(condition, message) {
  if (!condition) fail(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getText(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function ensureAppUp() {
  let lastError = "";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const res = await getText(`${BASE}/`, { cache: "no-store", timeoutMs: 8000 });
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(1000);
  }
  fail(`dev server is not answering on ${BASE} (${lastError}). Start it with: node scripts/qa/start-dev.mjs 3217`);
}

function findCreateAccountActionId() {
  const candidates = [
    path.join(ROOT, ".next", "dev", "server", "app", "[locale]", "(main)", "page", "server-reference-manifest.json"),
    path.join(ROOT, ".next", "dev", "server", "server-reference-manifest.json"),
    path.join(ROOT, ".next", "server", "server-reference-manifest.json"),
  ];
  const walk = (dir, out) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (entry.name === "server-reference-manifest.json") out.push(full);
    }
  };
  walk(path.join(ROOT, ".next", "dev", "server"), candidates);

  const matches = [];
  for (const file of [...new Set(candidates)]) {
    if (!fs.existsSync(file)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const [id, entry] of Object.entries(manifest.node || {})) {
        if (
          entry.filename === "src/lib/auth-actions.ts" &&
          entry.exportedName === "createAccount"
        ) {
          matches.push({ id, file, mtime: fs.statSync(file).mtimeMs });
        }
      }
    } catch {
      // ignore unreadable manifest files
    }
  }
  if (matches.length === 0) {
    fail(
      "could not find the createAccount server action in the dev server manifest. Restart the dev server and try again."
    );
  }
  matches.sort((a, b) => b.mtime - a.mtime);
  return matches[0];
}

async function signUpThroughApp() {
  const action = findCreateAccountActionId();
  // This is the same payload shape the sign-up dialog sends when it calls
  // createAccount({}, formData): root args array [{}, FormData], FormData
  // entries prefixed _1_, and the root field "0" last.
  const fd = new FormData();
  fd.set("_1_name", QA_ACCOUNT.name);
  fd.set("_1_email", QA_ACCOUNT.email);
  fd.set("_1_password", QA_ACCOUNT.password);
  fd.set("_1_confirm", QA_ACCOUNT.password);
  fd.set("_1_agree", "on");
  fd.set("0", '[{}, "$K1"]');
  const res = await getText(`${BASE}/`, {
    method: "POST",
    headers: {
      "Next-Action": action.id,
      Accept: "text/x-component",
      Origin: BASE,
      Referer: `${BASE}/`,
    },
    body: fd,
    timeoutMs: 30000,
  });
  const body = await res.text();
  check(
    res.status === 200,
    `app sign-up failed: HTTP ${res.status} ${body.slice(0, 200)}`
  );
  check(
    (res.headers.get("content-type") || "").startsWith("text/x-component"),
    `app sign-up returned unexpected content: ${body.slice(0, 200)}`
  );
  const errorMatch = body.match(/\{"error":"([^"]+)"\}/);
  if (errorMatch) fail(`app sign-up rejected the account: ${errorMatch[1]}`);
  check(
    !/"error"\s*:/.test(body),
    `app sign-up returned an error: ${body.replace(/\s+/g, " ").slice(0, 300)}`
  );
  return action.file;
}

function cookiesFromResponse(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return raw.map((value) => value.split(";")[0]).filter(Boolean);
}

async function signInWithPassword() {
  const csrfRes = await getText(`${BASE}/api/auth/csrf`, { cache: "no-store" });
  check(csrfRes.ok, `could not get CSRF token: HTTP ${csrfRes.status}`);
  const cookies = cookiesFromResponse(csrfRes);
  const { csrfToken } = await csrfRes.json();
  check(!!csrfToken, "CSRF token missing");
  const loginRes = await getText(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookies.join("; "),
    },
    body: new URLSearchParams({
      csrfToken,
      email: QA_ACCOUNT.email,
      password: QA_ACCOUNT.password,
      callbackUrl: `${BASE}/`,
      redirect: "false",
    }),
  });
  check(
    loginRes.status === 302 || loginRes.status === 200,
    `sign-in failed: HTTP ${loginRes.status}`
  );
  const nextCookies = [...cookies, ...cookiesFromResponse(loginRes)];
  const hasSession = nextCookies.some((c) => c.startsWith("authjs.session-token="));
  check(hasSession, "sign-in did not set a session cookie");
  const sessionRes = await getText(`${BASE}/api/auth/session`, {
    headers: { Cookie: nextCookies.join("; ") },
    cache: "no-store",
  });
  check(sessionRes.ok, `session check failed: HTTP ${sessionRes.status}`);
  const session = await sessionRes.json();
  check(
    session && session.user && session.user.email === QA_ACCOUNT.email,
    `session does not belong to ${QA_ACCOUNT.email}: ${JSON.stringify(session)}`
  );
  return { cookie: nextCookies.join("; "), session };
}

async function main() {
  const { url } = loadLocalQaEnv();
  console.log(`[qa-fresh] guard OK: local QA database ${url}`);
  await ensureAppUp();

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const existing = await client.query(
      'SELECT id, email, name, handle FROM "User" WHERE email = $1',
      [QA_ACCOUNT.email]
    );
    const deleted = {
      users: 0,
      progressProfiles: 0,
      courseCompletions: 0,
      sectionCompletions: 0,
      weeklyXp: 0,
      weeklyFirsts: 0,
      notifications: 0,
      questions: 0,
      questionAnswers: 0,
      follows: 0,
      feedbackTickets: 0,
      pollVotes: 0,
      authAttempts: 0,
    };
    if (existing.rowCount > 0) {
      const userId = existing.rows[0].id;
      console.log(
        `[qa-fresh] deleting existing QA account ${QA_ACCOUNT.email} (id=${userId}, handle=${existing.rows[0].handle ?? "null"}) and all its rows`
      );
      await client.query("BEGIN");
      try {
        const q = (sql, params) => client.query(sql, params);
        const count = (r) => r.rowCount ?? 0;
        deleted.questionAnswers += count(
          await q(
            'DELETE FROM "QuestionAnswer" WHERE "authorId" = $1 OR "questionId" IN (SELECT id FROM "Question" WHERE "authorId" = $1)',
            [userId]
          )
        );
        deleted.questions += count(
          await q('DELETE FROM "Question" WHERE "authorId" = $1', [userId])
        );
        deleted.follows += count(
          await q('DELETE FROM "Follow" WHERE "followerId" = $1 OR "followedId" = $1', [userId])
        );
        deleted.feedbackTickets += count(
          await q('DELETE FROM "FeedbackTicket" WHERE "userId" = $1', [userId])
        );
        deleted.notifications += count(
          await q('DELETE FROM "Notification" WHERE "userId" = $1', [userId])
        );
        deleted.weeklyFirsts += count(
          await q('DELETE FROM "WeeklyFirst" WHERE "userId" = $1', [userId])
        );
        deleted.weeklyXp += count(
          await q('DELETE FROM "WeeklyXp" WHERE "userId" = $1', [userId])
        );
        deleted.sectionCompletions += count(
          await q('DELETE FROM "SectionCompletion" WHERE "userId" = $1', [userId])
        );
        deleted.courseCompletions += count(
          await q('DELETE FROM "CourseCompletion" WHERE "userId" = $1', [userId])
        );
        deleted.progressProfiles += count(
          await q('DELETE FROM "ProgressProfile" WHERE "userId" = $1', [userId])
        );
        deleted.pollVotes += count(
          await q('DELETE FROM "PollVote" WHERE "voterKey" = $1', [`user:${userId}`])
        );
        const userDelete = await q('DELETE FROM "User" WHERE id = $1', [userId]);
        deleted.users += count(userDelete);
        deleted.authAttempts += count(await q('DELETE FROM "AuthAttempt"'));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      console.log(
        `[qa-fresh] deleted rows: ${JSON.stringify(deleted)}`
      );
      check(deleted.users === 1, "existing QA user was not deleted");
    } else {
      console.log(`[qa-fresh] no existing account ${QA_ACCOUNT.email} to delete`);
      const attempts = await client.query('DELETE FROM "AuthAttempt"');
      deleted.authAttempts = attempts.rowCount ?? 0;
    }

    const gone = await client.query('SELECT id FROM "User" WHERE email = $1', [
      QA_ACCOUNT.email,
    ]);
    check(gone.rowCount === 0, "QA account still exists after deletion");

    // Create the account through the app's normal sign-up action.
    const manifestFile = await signUpThroughApp();
    console.log(
      `[qa-fresh] created ${QA_ACCOUNT.email} through app sign-up (action manifest ${path.relative(ROOT, manifestFile)})`
    );

    const created = await client.query(
      `SELECT id, email, name, handle, "termsAcceptedAt", "createdAt"
         FROM "User" WHERE email = $1`,
      [QA_ACCOUNT.email]
    );
    check(created.rowCount === 1, "new QA account was not created in the database");
    const user = created.rows[0];
    check(user.name === QA_ACCOUNT.name, `unexpected account name: ${user.name}`);
    check(!!user.termsAcceptedAt, "terms acceptance was not recorded");
    check(!!user.handle, "new account has no handle");
    console.log(
      `[qa-fresh] new account id=${user.id} handle=${user.handle} createdAt=${user.createdAt.toISOString()}`
    );

    // Sign in with the password and verify the session + empty cloud state.
    const { cookie, session } = await signInWithPassword();
    check(session.user.id === user.id, "session user id does not match the new account");
    console.log(
      `[qa-fresh] sign-in OK (email=${session.user.email}, name=${session.user.name}, handle=${session.user.handle ?? "null"})`
    );

    const syncRes = await getText(`${BASE}/api/sync`, {
      headers: { Cookie: cookie },
      cache: "no-store",
    });
    check(syncRes.ok, `sync read failed: HTTP ${syncRes.status}`);
    const sync = await syncRes.json();
    const lessonCount = sync.progress && sync.progress.lessons ? Object.keys(sync.progress.lessons).length : 0;
    const xp = sync.progress && typeof sync.progress.xp === "number" ? sync.progress.xp : 0;
    const completions = Array.isArray(sync.completions) ? sync.completions.length : 0;
    check(sync.hasProgress === false, "new account reports cloud progress");
    check(sync.progress === null || sync.progress === undefined, "new account has a cloud progress snapshot");
    check(lessonCount === 0, `new account has ${lessonCount} completed lessons`);
    check(xp === 0, `new account has ${xp} XP`);
    check(completions === 0, `new account has ${completions} completions`);
    check((sync.weeklyFirsts ?? 0) === 0, "new account has weekly first-place records");

    const notifRes = await getText(`${BASE}/api/notifications`, {
      headers: { Cookie: cookie },
      cache: "no-store",
    });
    check(notifRes.ok, `notifications read failed: HTTP ${notifRes.status}`);
    const notif = await notifRes.json();
    const notifications = Array.isArray(notif.notifications) ? notif.notifications.length : -1;
    check(notifications === 0, `new account has ${notifications} notifications/badges`);

    // Database counts for the new account: every progress-related table is 0.
    const counts = {};
    const countByUser = async (table) => {
      const res = await client.query(
        `SELECT count(*)::int AS n FROM "${table}" WHERE "userId" = $1`,
        [user.id]
      );
      return res.rows[0].n;
    };
    counts.progressProfiles = await countByUser("ProgressProfile");
    counts.courseCompletions = await countByUser("CourseCompletion");
    counts.sectionCompletions = await countByUser("SectionCompletion");
    counts.weeklyXp = await countByUser("WeeklyXp");
    counts.weeklyFirsts = await countByUser("WeeklyFirst");
    counts.notifications = await countByUser("Notification");
    const questions = await client.query(
      'SELECT count(*)::int AS n FROM "Question" WHERE "authorId" = $1',
      [user.id]
    );
    counts.questions = questions.rows[0].n;
    const answers = await client.query(
      'SELECT count(*)::int AS n FROM "QuestionAnswer" WHERE "authorId" = $1 OR "questionId" IN (SELECT id FROM "Question" WHERE "authorId" = $1)',
      [user.id]
    );
    counts.questionAnswers = answers.rows[0].n;
    const follows = await client.query(
      'SELECT count(*)::int AS n FROM "Follow" WHERE "followerId" = $1 OR "followedId" = $1',
      [user.id]
    );
    counts.follows = follows.rows[0].n;
    counts.feedbackTickets = await countByUser("FeedbackTicket");
    const votes = await client.query(
      'SELECT count(*)::int AS n FROM "PollVote" WHERE "voterKey" = $1',
      [`user:${user.id}`]
    );
    counts.pollVotes = votes.rows[0].n;
    counts.users = 1;
    for (const [table, value] of Object.entries(counts)) {
      check(value === 0 || table === "users", `new account has ${value} rows in ${table}`);
    }

    console.log(
      `[qa-fresh] verified zero state: completedLessons=${lessonCount} xp=${xp} reviews=0 badges=${notifications} certificates=${completions}`
    );
    console.log(`[qa-fresh] DB counts: ${JSON.stringify(counts)}`);
  } finally {
    await client.end();
  }
}

try {
  await main();
  console.log("[qa-fresh] account is fresh and starts at zero");
} catch (error) {
  console.error(`[qa-fresh] RESET FAILED: ${error instanceof Error ? error.message : error}`);
  console.error("[qa-fresh] stopping. Do not run the course pass until the reset succeeds.");
  process.exit(1);
}
