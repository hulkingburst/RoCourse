/**
 * Content integrity checks for `content/lessons/*.mdx`.
 *
 * Run `npm run check:content` after editing a lesson (and before shipping one).
 * Seven checks:
 *
 *   1. Every objective is a readable string. YAML turns an unquoted
 *      `key: value` list item into a mapping, and that used to reach pages as
 *      "[object Object]". The parser now spells mappings out, but the content
 *      should still quote those lines — this fails when it doesn't, and also
 *      catches a literal "[object Object]" that was pasted in.
 *   2. Slugs are unique. A slug is the lesson's URL and its file lookup, so two
 *      lessons sharing one makes one of them unreachable.
 *   3. Every `sectionId` exists in `content/course.ts`; the parser throws on an
 *      unknown section, which would take down every page that lists lessons.
 *   4. Every prerequisite names a real lesson, and it is taught earlier in
 *      course order (section order, then lesson order). A forward edge means a
 *      learner is asked to use an idea before the lesson that explains it.
 *   5. The committed snapshot in `src/generated/content-snapshot.json` matches
 *      a fresh build, so the Cloudflare bundle can never serve a lesson list
 *      that drifted from the files. Every lesson must also carry its search
 *      prose sentences in the snapshot.
 *   6. The lesson count and total estimated minutes match the release figures
 *      below, so a lost lesson file or a minutes typo cannot ship silently.
 *   7. No lesson renders the literal text "[object Object]" — not in its parsed
 *      metadata, its headings, or its body outside code fences.
 *   8. Every `<FillBlank>` prompt carries at least one four-underscore
 *      "____" gap, and no lesson uses a shorter "___" gap. The splitter needs
 *      four underscores, so a prompt without one renders no input at all.
 *   9. The FAQ does not write the lesson count as a literal — it reads
 *      `countLessons()` so the copy cannot drift from the course.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import yaml from "js-yaml";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT_DIR = path.join(root, "content", "lessons");
const SNAPSHOT = path.join(root, "src", "generated", "content-snapshot.json");

/**
 * Release figures: the lesson count and the sum of every estimatedMinutes.
 * Update both in the same commit as the content change they describe.
 */
const EXPECTED_LESSON_COUNT = 121;
const EXPECTED_TOTAL_MINUTES = 839;

/** Text of a JSX string prop: `{`...`}`, "..." or '...'. Null when absent. */
function propText(block, name) {
  const braced = block.match(new RegExp(`${name}=\\{\`([\\s\\S]*?)\`\\}`));
  if (braced) return braced[1];
  const quoted = block.match(new RegExp(`${name}=(?:"([^"]*)"|'([^']*)')`));
  if (quoted) return quoted[1] ?? quoted[2];
  return null;
}

/** Every string in a parsed value, paired with its dotted path. */
function stringLeaves(value, prefix = "") {
  if (typeof value === "string") return [[prefix || "value", value]];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      stringLeaves(item, prefix ? `${prefix}[${index}]` : `[${index}]`)
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      stringLeaves(item, prefix ? `${prefix}.${key}` : key)
    );
  }
  return [];
}

/**
 * The app imports through the tsconfig `paths` aliases, which plain Node does
 * not resolve. Register the same two mappings so this script can call the app's
 * own parser and course outline instead of re-implementing them.
 */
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
        // Windows absolute paths (`C:\...`) are not valid ESM specifiers, so
        // hand the loader a file URL instead.
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { buildContentSnapshot } = await import("../src/lib/lesson-content.ts");
const { courseSections } = await import("@content/course");

const failures = [];
const files = readdirSync(CONTENT_DIR)
  .filter((file) => file.endsWith(".mdx"))
  .sort();
const slugs = new Map();
const validSections = new Set(courseSections.map((section) => section.id));

for (const file of files) {
  const raw = readFileSync(path.join(CONTENT_DIR, file), "utf8").replace(/^\uFEFF/, "");
  const close = raw.indexOf("\n---", 3);
  let data = {};
  try {
    data = (close === -1 ? yaml.load(raw.slice(3)) : yaml.load(raw.slice(3, close))) ?? {};
  } catch (error) {
    failures.push(`${file}: frontmatter is not valid YAML (${error.message})`);
    continue;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    failures.push(`${file}: frontmatter is not a YAML mapping`);
    continue;
  }

  const slug = data.slug === undefined ? "" : String(data.slug);
  if (!slug) {
    failures.push(`${file}: missing "slug"`);
  } else if (slugs.has(slug)) {
    failures.push(`${file}: duplicate slug "${slug}" (also used by ${slugs.get(slug)})`);
  } else {
    slugs.set(slug, file);
  }

  if (!validSections.has(String(data.sectionId))) {
    failures.push(
      `${file}: unknown sectionId "${String(data.sectionId)}" — valid ids: ` +
        courseSections.map((section) => section.id).join(", ")
    );
  }

  const objectives = Array.isArray(data.objectives) ? data.objectives : [];
  objectives.forEach((objective, index) => {
    if (typeof objective === "string") {
      if (objective.includes("[object Object]")) {
        failures.push(`${file}: objective ${index + 1} contains the literal "[object Object]"`);
      }
      return;
    }
    const kind = Array.isArray(objective) ? "list" : "mapping";
    failures.push(
      `${file}: objective ${index + 1} is a YAML ${kind}, not a string — quote the line ` +
        `(${JSON.stringify(objective)})`
    );
  });

  // The body is MDX, so a literal here would render as visible text.
  const body = close === -1 ? raw : raw.slice(close + 4);
  if (body.replace(/```[\s\S]*?```/g, "").includes("[object Object]")) {
    failures.push(`${file}: lesson body renders the literal "[object Object]"`);
  }

  // `<FillBlank>` splits its prompt on four underscores; a three-underscore gap
  // reaches the page as plain text with no input, so the lesson cannot be solved.
  if (/(?<!_)___(?!_)/.test(body)) {
    failures.push(
      `${file}: a "___" gap is not four underscores — the fill-in-the-blank ` +
        "prompt needs \"____\""
    );
  }

  // A gap-free prompt renders no input: `FillBlank` draws one input per gap and
  // disables Check while there are none, so the step can never be solved.
  const fillBlanks = body.match(/<FillBlank\b[\s\S]*?\/>/g) ?? [];
  fillBlanks.forEach((block, index) => {
    const prompt = propText(block, "prompt");
    if (prompt !== null && !prompt.includes("____")) {
      failures.push(
        `${file}: fill-in-the-blank ${index + 1} has no "____" gap — the page ` +
          "renders no input, so the step cannot be solved"
      );
    }
  });
}

/** Parsed metas must also be clean: a mapping that slips past the raw check. */
let snapshot = null;
if (failures.length === 0) {
  try {
    snapshot = buildContentSnapshot();
  } catch (error) {
    failures.push(`parser: ${error.message}`);
  }

  if (snapshot) {
    const literal = "[object Object]";
    for (const meta of snapshot.metas) {
      for (const [field, text] of stringLeaves(meta)) {
        if (text.includes(literal)) {
          failures.push(`${meta.slug}: parsed ${field} contains the literal "${literal}"`);
        }
      }
    }
    for (const [slug, headings] of Object.entries(snapshot.headings)) {
      for (const [field, text] of stringLeaves(headings)) {
        if (text.includes(literal)) {
          failures.push(`${slug}: parsed heading ${field} contains the literal "${literal}"`);
        }
      }
    }
    for (const [slug, sentences] of Object.entries(snapshot.bodies)) {
      for (const [field, text] of stringLeaves(sentences)) {
        if (text.includes(literal)) {
          failures.push(`${slug}: search prose ${field} contains the literal "${literal}"`);
        }
      }
    }
    for (const meta of snapshot.metas) {
      const sentences = snapshot.bodies[meta.slug];
      if (!Array.isArray(sentences) || sentences.length === 0) {
        failures.push(`${meta.slug}: content snapshot has no prose sentences for search`);
      }
    }

    const metasBySlug = new Map(snapshot.metas.map((meta) => [meta.slug, meta]));
    for (const meta of snapshot.metas) {
      for (const prerequisite of meta.prerequisites) {
        const earlier = metasBySlug.get(prerequisite);
        if (!earlier) {
          failures.push(`${meta.slug}: prerequisite "${prerequisite}" is not a lesson`);
          continue;
        }
        const taughtLater =
          earlier.sectionOrder > meta.sectionOrder ||
          (earlier.sectionOrder === meta.sectionOrder && earlier.order >= meta.order);
        if (taughtLater) {
          failures.push(
            `${meta.slug}: prerequisite "${prerequisite}" is taught at or after it ` +
              `(section ${earlier.sectionOrder}/order ${earlier.order} vs ` +
              `${meta.sectionOrder}/${meta.order})`
          );
        }
      }
    }

    const totalMinutes = snapshot.metas.reduce(
      (sum, meta) => sum + meta.estimatedMinutes,
      0
    );
    if (snapshot.metas.length !== EXPECTED_LESSON_COUNT) {
      failures.push(
        `lesson count is ${snapshot.metas.length}, expected ${EXPECTED_LESSON_COUNT} — ` +
          "update EXPECTED_LESSON_COUNT in scripts/check-content.mjs with the release"
      );
    }
    if (totalMinutes !== EXPECTED_TOTAL_MINUTES) {
      failures.push(
        `total estimated minutes are ${totalMinutes}, expected ${EXPECTED_TOTAL_MINUTES} — ` +
          "update EXPECTED_TOTAL_MINUTES in scripts/check-content.mjs with the release"
      );
    }

    const serialized = `${JSON.stringify(snapshot, null, 2)}\n`;
    const onDisk = existsSync(SNAPSHOT) ? readFileSync(SNAPSHOT, "utf8") : null;
    if (onDisk === null) {
      failures.push(
        "src/generated/content-snapshot.json is missing — run `npm run content:snapshot`"
      );
    } else if (onDisk !== serialized) {
      failures.push(
        "src/generated/content-snapshot.json is stale — run `npm run content:snapshot`"
      );
    }
  }
}

/** The FAQ reads the live count; a literal there is what drifted to 85. */
const FAQ_PAGE = path.join(root, "src", "app", "[locale]", "(main)", "faq", "page.tsx");
if (existsSync(FAQ_PAGE)) {
  const faq = readFileSync(FAQ_PAGE, "utf8");
  if (/\b\d+\s+short lessons/.test(faq)) {
    failures.push(
      "src/app/[locale]/(main)/faq/page.tsx: writes the lesson count as a literal — " +
        "use countLessons() so it cannot drift"
    );
  }
}

if (failures.length > 0) {
  console.error(`[content-check] ${failures.length} problem(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const totalMinutes = snapshot.metas.reduce(
  (sum, meta) => sum + meta.estimatedMinutes,
  0
);
console.log(
  `[content-check] ok — ${snapshot.metas.length} lessons, ${totalMinutes} minutes, ` +
    "no forward prerequisites, no [object Object], no short gaps, FAQ count generated, " +
    "snapshot fresh"
);
