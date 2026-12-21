/**
 * Generates the static narration audio for RoCourse (author-time only).
 *
 * Reads every lesson's narration sections from the server-rendered lesson
 * pages (start `npm run dev` first — the dev server compiles the MDX steps),
 * extracts each step's prose with the app's own `extractProseText` and
 * `toNarrationText`, applies the per-language pronunciation overrides
 * (`src/lib/narration-pronounce.ts`), hashes the final spoken text plus the
 * fixed voice, and renders `public/audio/<slug>/<section>-<hash>.opus` with
 * Kokoro-82M (Apache 2.0) via `scripts/kokoro_generate.py` on the CPU.
 *
 * Incremental and content-addressed:
 *  - a file whose name (text + voice hash) already exists is skipped;
 *  - files for changed/removed sections are deleted as orphans;
 *  - the manifest (`src/generated/audio-manifest.json`) is rebuilt from disk.
 *
 * Nothing here runs at build time or at runtime. The site never calls a speech
 * service; it only serves the committed files.
 *
 * Usage:
 *   npm run audio:generate                       # whole course
 *   npm run audio:generate -- --lesson welcome   # one lesson (others untouched)
 *   npm run audio:generate -- --url http://localhost:3217 --lang en
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(root, "public");
const AUDIO_DIR = path.join(PUBLIC_DIR, "audio");
const MANIFEST_PATH = path.join(root, "src", "generated", "audio-manifest.json");

/** Same alias hook as scripts/generate-content-snapshot.mjs (tsconfig paths). */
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

const { readLessonMetas, readLesson } = await import("../src/lib/lesson-content.ts");
const { extractProseText } = await import("../src/lib/narration-extract.ts");
const { toNarrationText } = await import("../src/lib/narration.ts");
const {
  applyNarrationPronunciation,
  narrationPronunciationCount,
} = await import("../src/lib/narration-pronounce.ts");
const {
  DEFAULT_NARRATION_LANGUAGE,
  isNarrationLanguage,
  kokoroLangCode,
  narrationAudioFile,
  narrationAudioUrl,
  narrationSectionName,
  narrationTextHash,
  narrationVoice,
} = await import("../src/lib/narration-audio.ts");

function parseArgs(argv) {
  const options = {
    baseUrl: process.env.AUDIO_SOURCE_URL || "http://localhost:3217",
    lang: DEFAULT_NARRATION_LANGUAGE,
    lesson: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--url" || arg === "--base-url") {
      options.baseUrl = argv[++i];
    } else if (arg === "--lang") {
      options.lang = argv[++i];
    } else if (arg === "--lesson") {
      options.lesson = argv[++i];
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/generate-audio.mjs [--url http://localhost:3217] [--lang en|es] [--lesson slug]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.baseUrl) throw new Error("Missing --url value");
  if (!isNarrationLanguage(options.lang)) {
    throw new Error(`Unsupported narration language: ${options.lang} (use en or es)`);
  }
  return options;
}

/** Lower this process (and its children) so the PC stays usable while rendering. */
function lowerPriority() {
  try {
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Not fatal: the Python renderer lowers its own priority as well.
  }
}

function resolvePython() {
  const configured = process.env.KOKORO_PYTHON;
  if (configured && existsSync(configured)) return configured;
  const venv =
    process.platform === "win32"
      ? path.join(os.homedir(), ".cache", "rocourse-kokoro", "venv", "Scripts", "python.exe")
      : path.join(os.homedir(), ".cache", "rocourse-kokoro", "venv", "bin", "python");
  if (existsSync(venv)) return venv;
  return process.platform === "win32" ? "python" : "python3";
}

async function fetchLessonHtml(baseUrl, slug) {
  const url = new URL(`/en/lessons/${slug}`, baseUrl);
  let response;
  try {
    response = await fetch(url, {
      redirect: "follow",
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    throw new Error(
      `Could not reach the app at ${baseUrl} for ${slug}: ${error instanceof Error ? error.message : String(error)}. ` +
        "Start the dev server first (npm run dev) or pass --url."
    );
  }
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status}`);
  }
  return response.text();
}

/** Extracts each step's prepared narration text from server-rendered HTML. */
function narrationSectionsFromHtml(html) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const nodes = Array.from(document.querySelectorAll("[data-step-index]"));
  if (nodes.length === 0) return [];
  const byIndex = new Map();
  for (const node of nodes) {
    const index = Number(node.getAttribute("data-step-index"));
    if (Number.isInteger(index) && index >= 0) byIndex.set(index, node);
  }
  const sections = [];
  for (let index = 0; index < byIndex.size; index += 1) {
    const node = byIndex.get(index);
    sections.push(node ? toNarrationText(extractProseText(node)) : "");
  }
  return sections;
}

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function directoryStats(dir) {
  const files = walkFiles(dir);
  const bytes = files.reduce((sum, file) => sum + statSync(file).size, 0);
  return { files: files.length, bytes };
}

function readManifest() {
  if (!existsSync(MANIFEST_PATH)) return {};
  try {
    const parsed = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeManifest(manifest) {
  const ordered = {};
  for (const slug of Object.keys(manifest).sort()) ordered[slug] = manifest[slug];
  const serialized = `${JSON.stringify(ordered, null, 2)}\n`;
  const previous = existsSync(MANIFEST_PATH) ? readFileSync(MANIFEST_PATH, "utf8") : null;
  if (previous === serialized) {
    console.log(`[audio] manifest unchanged (${Object.keys(ordered).length} lessons)`);
    return;
  }
  mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  writeFileSync(MANIFEST_PATH, serialized, "utf8");
  console.log(
    `[audio] wrote manifest ${path.relative(root, MANIFEST_PATH)} (${Object.keys(ordered).length} lessons)`
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  lowerPriority();
  const startedAt = Date.now();
  const voice = narrationVoice(options.lang);
  const lang = kokoroLangCode(options.lang);
  console.log(
    `[audio] engine Kokoro-82M (CPU), language ${options.lang}, voice ${voice}, source ${options.baseUrl}`
  );
  console.log(
    `[audio] pronunciation overrides (${options.lang}): ${narrationPronunciationCount(options.lang)}`
  );

  const metas = readLessonMetas();
  if (options.lesson && !metas.some((meta) => meta.slug === options.lesson)) {
    throw new Error(`Unknown lesson slug: ${options.lesson}`);
  }
  const selected = options.lesson ? metas.filter((meta) => meta.slug === options.lesson) : metas;

  const records = [];
  const jobs = [];
  let lessonFailures = 0;

  for (const meta of selected) {
    const lesson = readLesson(meta.slug);
    if (!lesson) {
      console.log(`[audio] WARN lesson source missing for ${meta.slug}`);
      lessonFailures += 1;
      continue;
    }
    let sections;
    try {
      const html = await fetchLessonHtml(options.baseUrl, meta.slug);
      sections = narrationSectionsFromHtml(html);
    } catch (error) {
      console.log(`[audio] FAILED ${meta.slug}: ${error instanceof Error ? error.message : String(error)}`);
      lessonFailures += 1;
      continue;
    }
    if (sections.length === 0) {
      console.log(`[audio] FAILED ${meta.slug}: no narration sections found in the rendered page`);
      lessonFailures += 1;
      continue;
    }

    const record = {
      slug: meta.slug,
      sections: sections.map((narration, section) => {
        // The final spoken text (narration after the per-language
        // pronunciation overrides) is both what gets phonemized and what gets
        // hashed, so changing an override re-renders only the clips that
        // contain the affected term.
        const spoken = applyNarrationPronunciation(narration ?? "", options.lang);
        const hash = narrationTextHash(spoken, voice);
        const file = narrationAudioFile(meta.slug, section, hash);
        const url = narrationAudioUrl(meta.slug, section, hash);
        return { section, narration: spoken, hash, file, url };
      }),
    };
    records.push(record);

    for (const entry of record.sections) {
      if (!entry.narration.trim()) {
        console.log(
          `[audio] WARN ${meta.slug} step-${entry.section + 1}: no narration text, skipping`
        );
        continue;
      }
      const absolute = path.join(PUBLIC_DIR, entry.file);
      if (existsSync(absolute) && statSync(absolute).size > 0) continue;
      jobs.push({
        id: `${meta.slug}__${narrationSectionName(entry.section)}__${entry.hash}`,
        slug: meta.slug,
        section: entry.section,
        hash: entry.hash,
        voice,
        lang,
        chars: entry.narration.length,
        narration: entry.narration,
        file: entry.file,
      });
    }
  }

  // Remove orphaned files: any file in a processed lesson's folder that is not
  // the current content-addressed name for one of its sections.
  let removed = 0;
  for (const record of records) {
    const dir = path.join(AUDIO_DIR, record.slug);
    if (!existsSync(dir)) continue;
    const expected = new Set(
      record.sections
        .filter((entry) => entry.narration.trim())
        .map((entry) => path.basename(entry.file))
    );
    for (const name of readdirSync(dir)) {
      if (expected.has(name)) continue;
      rmSync(path.join(dir, name), { force: true });
      removed += 1;
      console.log(`[audio] removed orphan audio/${record.slug}/${name}`);
    }
    if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
  }
  if (!options.lesson && existsSync(AUDIO_DIR)) {
    const known = new Set(metas.map((meta) => meta.slug));
    for (const entry of readdirSync(AUDIO_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || known.has(entry.name)) continue;
      rmSync(path.join(AUDIO_DIR, entry.name), { recursive: true, force: true });
      removed += 1;
      console.log(`[audio] removed orphan lesson folder audio/${entry.name}/`);
    }
  }

  const totalSections = records.reduce((sum, record) => sum + record.sections.length, 0);
  console.log(
    `[audio] sections: ${totalSections} in ${records.length} lesson(s); ` +
      `to render: ${jobs.length}; already present: ${totalSections - jobs.length - records.reduce((sum, record) => sum + record.sections.filter((entry) => !entry.narration.trim()).length, 0)}; ` +
      `orphans removed: ${removed}`
  );

  let failed = [];
  if (jobs.length > 0) {
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "rocourse-audio-"));
    const jobsPath = path.join(tempDir, "jobs.json");
    const resultsPath = path.join(tempDir, "results.json");
    const wavDir = path.join(tempDir, "wav");
    mkdirSync(wavDir, { recursive: true });
    writeFileSync(jobsPath, JSON.stringify(jobs), "utf8");
    try {
      const python = resolvePython();
      console.log(`[audio] rendering ${jobs.length} section(s) with ${python}`);
      const run = spawnSync(
        python,
        [
          path.join(root, "scripts", "kokoro_generate.py"),
          "--jobs",
          jobsPath,
          "--public-dir",
          PUBLIC_DIR,
          "--wav-dir",
          wavDir,
          "--results",
          resultsPath,
        ],
        {
          stdio: "inherit",
          env: {
            ...process.env,
            PYTHONUNBUFFERED: "1",
            ONNX_PROVIDER: "CPUExecutionProvider",
          },
          windowsHide: true,
        }
      );
      if (run.error) throw run.error;
      if (run.status !== 0) {
        throw new Error(`kokoro_generate.py exited with status ${run.status}`);
      }
      const results = existsSync(resultsPath)
        ? JSON.parse(readFileSync(resultsPath, "utf8"))
        : { generated: [], failed: [] };
      failed = Array.isArray(results.failed) ? results.failed : [];
      for (const job of jobs) {
        const absolute = path.join(PUBLIC_DIR, job.file);
        if (failed.some((item) => item.id === job.id)) continue;
        if (!existsSync(absolute) || statSync(absolute).size === 0) {
          failed.push({
            id: job.id,
            slug: job.slug,
            section: job.section,
            error: "output file missing after render",
          });
        }
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  // Rebuild the manifest from what is actually on disk.
  const manifest = options.lesson ? readManifest() : {};
  for (const record of records) {
    const entries = record.sections.map((entry) =>
      existsSync(path.join(PUBLIC_DIR, entry.file)) &&
      statSync(path.join(PUBLIC_DIR, entry.file)).size > 0
        ? entry.url
        : null
    );
    manifest[record.slug] = entries;
  }
  if (options.lesson && records.length === 0 && !existsSync(MANIFEST_PATH)) {
    writeManifest(manifest);
  } else {
    writeManifest(manifest);
  }

  const stats = directoryStats(AUDIO_DIR);
  const elapsed = Date.now() - startedAt;
  const minutes = Math.floor(elapsed / 60000);
  const seconds = Math.round((elapsed % 60000) / 1000);
  console.log(
    `[audio] done in ${minutes}m${String(seconds).padStart(2, "0")}s — ` +
      `rendered ${jobs.length - failed.length}, skipped ${totalSections - jobs.length}, ` +
      `failed ${failed.length + lessonFailures}, orphans removed ${removed}`
  );
  console.log(
    `[audio] public/audio: ${stats.files} file(s), ${(stats.bytes / (1024 * 1024)).toFixed(2)} MB`
  );
  for (const item of failed) {
    console.log(`[audio] FAILED ${item.slug} step-${item.section + 1}: ${item.error}`);
  }
  if (failed.length > 0 || lessonFailures > 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(`[audio] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
