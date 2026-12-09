/**
 * One-off backfill for section certificates that were revoked by content
 * growth.
 *
 * Section certificates used to be derived from the current lesson list, so a
 * lesson added to a finished section removed the certificate of every learner
 * who had earned it. `SectionCompletion` now records the certificate durably,
 * but only for pushes that happen after it shipped. This script restores the
 * rows that the old behavior took away.
 *
 * For every learner with saved progress it considers only the lessons that
 * existed on or before that learner's last sync date (`ProgressProfile.updatedAt`)
 * — using the committed `scripts/lesson-add-dates.json` map, which
 * `scripts/generate-lesson-dates.mjs` regenerates from git history. A section
 * is restored when every one of those lessons is complete. Lessons added later
 * are ignored, so the earning rule is unchanged: the learner did finish the
 * section as it existed then.
 *
 * Idempotent: an existing row is never removed or moved. Guests have no saved
 * progress and are never touched.
 *
 *   node scripts/backfill-section-certificates.mjs           # dry run
 *   node scripts/backfill-section-certificates.mjs --apply   # write rows
 *
 * Run the dry run first and read the summary before passing --apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import yaml from "js-yaml";
import pg from "pg";

if (existsSync(".env")) process.loadEnvFile(".env");

/**
 * The app imports through the tsconfig `paths` aliases, which plain Node does
 * not resolve. Register the same mappings so the script can read the real
 * course outline for section titles and order.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALIASES = [
  ["@content/", path.join(root, "content")],
  ["@/", path.join(root, "src")],
];

registerHooks({
  resolve(specifier, context, nextResolve) {
    for (const [prefix, base] of ALIASES) {
      if (!specifier.startsWith(prefix)) continue;
      const mapped = path.join(base, specifier.slice(prefix.length));
      for (const candidate of [
        mapped,
        `${mapped}.ts`,
        `${mapped}.tsx`,
        path.join(mapped, "index.ts"),
      ]) {
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { courseSections } = await import("@content/course");

const APPLY = process.argv.includes("--apply");
const CONTENT_DIR = path.join(root, "content", "lessons");
const DATES = JSON.parse(
  readFileSync(path.join(root, "scripts", "lesson-add-dates.json"), "utf8")
);

/** Reads `slug` and `sectionId` from every lesson file's frontmatter. */
function readLessons() {
  const lessons = [];
  for (const file of readdirSync(CONTENT_DIR).filter((name) => name.endsWith(".mdx"))) {
    const raw = readFileSync(path.join(CONTENT_DIR, file), "utf8").replace(/^\uFEFF/, "");
    const close = raw.indexOf("\n---", 3);
    const data = (close === -1 ? yaml.load(raw.slice(3)) : yaml.load(raw.slice(3, close))) ?? {};
    if (typeof data.slug !== "string" || typeof data.sectionId !== "string") {
      throw new Error(`${file}: missing slug or sectionId`);
    }
    lessons.push({ slug: data.slug, sectionId: data.sectionId, added: DATES[data.slug] });
  }
  return lessons;
}

const connectionString =
  process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL_UNPOOLED or DATABASE_URL is required.");
  process.exit(1);
}

const lessons = readLessons();
const missingDates = lessons.filter((lesson) => !lesson.added);
if (missingDates.length > 0) {
  console.error(
    `No add date for: ${missingDates.map((lesson) => lesson.slug).join(", ")} — ` +
      "run `node scripts/generate-lesson-dates.mjs`."
  );
  process.exit(1);
}

const order = new Map(courseSections.map((section, index) => [section.id, index]));
const titles = new Map(courseSections.map((section) => [section.id, section.title]));

/** Lessons grouped by section, in course order. */
const sectionLessons = new Map();
for (const lesson of lessons) {
  const list = sectionLessons.get(lesson.sectionId);
  if (list) list.push(lesson);
  else sectionLessons.set(lesson.sectionId, [lesson]);
}
const sectionIds = [...sectionLessons.keys()].sort(
  (a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99)
);

function isComplete(record) {
  return Boolean(record && typeof record.completedAt === "string" && record.completedAt);
}

function toDate(value) {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/** Planned insert for one learner, given their blob and last sync date. */
function planForLearner(lessonsById, lastSync) {
  const plan = [];
  for (const sectionId of sectionIds) {
    const candidates = sectionLessons
      .get(sectionId)
      .filter((lesson) => lesson.added <= lastSync);
    if (candidates.length === 0) continue;
    if (!candidates.every((lesson) => isComplete(lessonsById[lesson.slug]))) continue;

    // The certificate date is the latest lesson completion in that section.
    let completedAt = null;
    for (const lesson of candidates) {
      const date = toDate(lessonsById[lesson.slug].completedAt);
      if (!date) continue;
      if (!completedAt || date > completedAt) completedAt = date;
    }
    if (!completedAt) continue;
    plan.push({ sectionId, completedAt });
  }
  return plan;
}

const client = new pg.Client({ connectionString });

try {
  await client.connect();
  const host = (() => {
    try {
      return new URL(connectionString).host;
    } catch {
      return "(unparseable)";
    }
  })();
  const database = await client.query("SELECT current_database() AS name");

  console.log(`Database: ${host}/${database.rows[0].name}`);
  console.log(`Mode:     ${APPLY ? "APPLY (rows will be written)" : "DRY RUN (no writes)"}`);
  console.log(`Lessons:  ${lessons.length} with committed add dates`);

  // The table does not exist until the migration lands; a dry run must still
  // work against a database where it has not been applied yet.
  let existing = new Map();
  let tableExists = true;
  try {
    const rows = await client.query(
      'SELECT "userId", "sectionId", "completedAt" FROM "SectionCompletion"'
    );
    existing = new Map(rows.rows.map((row) => [`${row.userId}:${row.sectionId}`, row]));
  } catch (error) {
    if (error.code !== "42P01") throw error;
    tableExists = false;
  }

  const learners = await client.query(
    'SELECT p."userId", p.data, p."updatedAt", u.handle FROM "ProgressProfile" p ' +
      'JOIN "User" u ON u.id = p."userId" ORDER BY p."updatedAt"'
  );

  const toInsert = [];
  let learnersWithProgress = 0;
  let learnersRestored = 0;
  let sectionsCompleted = 0;
  let alreadyStored = 0;
  let learnersRevived = 0;
  let revivedRows = 0;
  const perSection = new Map();

  for (const learner of learners.rows) {
    const data = typeof learner.data === "string" ? JSON.parse(learner.data) : learner.data;
    const lessonsById = data?.lessons ?? {};
    if (Object.keys(lessonsById).length === 0) continue;
    learnersWithProgress += 1;

    const lastSync = new Date(learner.updatedAt).toISOString().slice(0, 10);
    const plan = planForLearner(lessonsById, lastSync);
    sectionsCompleted += plan.length;

    let restored = 0;
    let revived = 0;
    for (const entry of plan) {
      const key = `${learner.userId}:${entry.sectionId}`;
      if (existing.has(key)) {
        alreadyStored += 1;
        continue;
      }
      // What the old read path would show today: every lesson in the section
      // as it exists now. When that fails but the learner's own set passes,
      // this row is a certificate that later content took away.
      const stillEarned = sectionLessons
        .get(entry.sectionId)
        .every((lesson) => isComplete(lessonsById[lesson.slug]));
      toInsert.push({
        userId: learner.userId,
        handle: learner.handle,
        sectionId: entry.sectionId,
        completedAt: entry.completedAt,
        revived: !stillEarned,
      });
      restored += 1;
      if (!stillEarned) revived += 1;
      perSection.set(entry.sectionId, (perSection.get(entry.sectionId) ?? 0) + 1);
    }
    if (restored > 0) learnersRestored += 1;
    if (revived > 0) {
      learnersRevived += 1;
      revivedRows += revived;
    }
  }

  console.log(`\nLearners with saved progress: ${learnersWithProgress}`);
  console.log(`Sections completed under the learner's own lesson set: ${sectionsCompleted}`);
  console.log(`Already stored (left untouched): ${alreadyStored}`);
  console.log(`Rows to insert: ${toInsert.length}`);
  console.log(`Learners gaining a stored row: ${learnersRestored}`);
  console.log(`  of which restored (the certificate is missing today): ${revivedRows} row(s), ${learnersRevived} learner(s)`);
  console.log(`  of which already earned today (stored for durability): ${toInsert.length - revivedRows}`);
  console.log(`Guests touched: 0 (a guest has no saved progress)`);
  if (!tableExists) {
    console.log("SectionCompletion table: not present yet (the migration has not run)");
  }

  if (perSection.size > 0) {
    console.log("\nRows per section:");
    for (const sectionId of sectionIds) {
      const count = perSection.get(sectionId);
      if (!count) continue;
      console.log(`  ${String(count).padStart(4)}  ${titles.get(sectionId) ?? sectionId} (${sectionId})`);
    }
  }

  if (toInsert.length > 0) {
    const byLearner = new Map();
    for (const row of toInsert) {
      byLearner.set(row.userId, (byLearner.get(row.userId) ?? 0) + 1);
    }
    const top = [...byLearner.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    console.log("\nMost rows restored for one learner:");
    for (const [userId, count] of top) {
      const handle = toInsert.find((row) => row.userId === userId)?.handle ?? "(no handle)";
      console.log(`  ${String(count).padStart(4)}  @${handle} (${userId})`);
    }
  }

  if (!APPLY) {
    console.log("\nDry run only — no changes made. Re-run with --apply to write these rows.");
  } else if (toInsert.length === 0) {
    console.log("\nNothing to write.");
  } else {
    await client.query("BEGIN");
    let inserted = 0;
    for (const row of toInsert) {
      const result = await client.query(
        'INSERT INTO "SectionCompletion" ("id", "userId", "sectionId", "completedAt") ' +
          "VALUES (gen_random_uuid()::text, $1, $2, $3) " +
          'ON CONFLICT ("userId", "sectionId") DO NOTHING',
        [row.userId, row.sectionId, row.completedAt.toISOString()]
      );
      inserted += result.rowCount ?? 0;
    }
    await client.query("COMMIT");
    console.log(`\nInserted ${inserted} row(s); ${toInsert.length - inserted} already existed.`);
  }
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    // No transaction open.
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  await client.end();
}
