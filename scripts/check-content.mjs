/**
 * Content integrity checks for `content/lessons/*.mdx`.
 *
 * Run `npm run check:content` after editing a lesson (and before shipping one).
 * Five checks:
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
 *      that drifted from the files.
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
    for (const meta of snapshot.metas) {
      for (const objective of meta.objectives) {
        if (objective.includes("[object Object]")) {
          failures.push(`${meta.slug}: parsed objective contains "[object Object]"`);
        }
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

if (failures.length > 0) {
  console.error(`[content-check] ${failures.length} problem(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `[content-check] ok — ${files.length} lessons, ${snapshot.metas.length} in the snapshot, ` +
    "no forward prerequisites, snapshot fresh"
);
