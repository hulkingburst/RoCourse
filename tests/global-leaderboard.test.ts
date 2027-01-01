import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildChecksScript, parseCheckResult } from "@/lib/luau-checks";
import { readLesson, readLessonMetas, readSearchEntries } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";
import { CONTENT_SNAPSHOT } from "@/lib/content-snapshot";
import { routing } from "@/i18n/routing";

interface LuauModule {
  cwrap(
    name: string,
    returnType: string,
    argTypes: string[]
  ): (code: string) => string;
}

type CreateLuau = (options: {
  locateFile: (file: string) => string;
}) => Promise<LuauModule>;

const require = createRequire(import.meta.url);
const createLuau = require("../public/luau/luau.js") as CreateLuau;

let execute: ((code: string) => string) | null = null;

beforeAll(async () => {
  const Module = await createLuau({
    locateFile: (file) => path.join(process.cwd(), "public", "luau", file),
  });
  execute = Module.cwrap("executeScript", "string", ["string"]);
}, 30_000);

const LESSON_SLUG = "global-leaderboard";
const LESSON_FILE = path.join(
  process.cwd(),
  "content",
  "lessons",
  `${LESSON_SLUG}.mdx`
);

/** Reads a JSX prop written as a backtick template, e.g. checks={`...`}. */
function extractProp(block: string, name: string): string | null {
  const tick = String.fromCharCode(96);
  const open = `${name}={${tick}`;
  const start = block.indexOf(open);
  if (start === -1) return null;
  const from = start + open.length;
  const end = block.indexOf(tick, from);
  if (end === -1) return null;
  return block.slice(from, end).trim();
}

function blockFrom(tag: string, marker: string): string {
  const source = readFileSync(LESSON_FILE, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const markerAt = source.indexOf(marker);
  expect(markerAt, `lesson should contain ${marker}`).toBeGreaterThan(-1);
  const start = source.lastIndexOf(`<${tag}`, markerAt);
  const end = source.indexOf("\n/>", markerAt);
  expect(start, `lesson should open a ${tag} block`).toBeGreaterThan(-1);
  expect(end, `the ${tag} block should close`).toBeGreaterThan(-1);
  return source.slice(start, end + 3);
}

function run(code: string, checks: string, setup = ""): string {
  if (!execute) throw new Error("The Luau sandbox did not start");
  return execute(buildChecksScript(code, checks, setup));
}

function failed(output: string): boolean {
  const result = parseCheckResult(output);
  return (
    output.startsWith("ERROR:") ||
    result === null ||
    result.passed < result.total
  );
}

const ACTIVITY_BLOCK = blockFrom(
  "WriteCode",
  "Write the fixed refreshBoard function. Get the top ten once with getTopTen()"
);
const ACTIVITY_CHECKS = extractProp(ACTIVITY_BLOCK, "checks") ?? "";
const ACTIVITY_SETUP = extractProp(ACTIVITY_BLOCK, "checkSetup") ?? "";

const CORRECT_FIXES = [
  [
    "local function refreshBoard()",
    "    local entries = getTopTen()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, entries)",
    "    end",
    "end",
  ].join("\n"),
  [
    "function refreshBoard()",
    "    local entries = getTopTen() -- one cached read for everyone",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, entries)",
    "    end",
    "end",
  ].join("\n"),
  [
    "local function refreshBoard()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, getTopTen())",
    "    end",
    "end",
  ].join("\n"),
];

const BROKEN_FIXES: Record<string, string> = {
  "keeps the per-player DataStore read": [
    "local function refreshBoard()",
    "    for _, player in Players:GetPlayers() do",
    "        local entries = fetchTopTen()",
    "        showBoard(player, entries)",
    "    end",
    "end",
  ].join("\n"),
  "reads the store on every refresh without the cache": [
    "local function refreshBoard()",
    "    local entries = scores:GetSortedAsync(false, 10):GetCurrentPage()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, entries)",
    "    end",
    "end",
  ].join("\n"),
  "calls fetchTopTen once per refresh instead of the cache": [
    "local function refreshBoard()",
    "    local entries = fetchTopTen()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, entries)",
    "    end",
    "end",
  ].join("\n"),
  "draws a hardcoded list without reading the store": [
    "local function refreshBoard()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, {})",
    "    end",
    "end",
  ].join("\n"),
  "draws for one player only": [
    "local function refreshBoard()",
    "    showBoard(Players:GetPlayers()[1], getTopTen())",
    "end",
  ].join("\n"),
  "passes nil to showBoard": [
    "local function refreshBoard()",
    "    local entries = getTopTen()",
    "    for _, player in Players:GetPlayers() do",
    "        showBoard(player, nil)",
    "    end",
    "end",
  ].join("\n"),
  "prints a fake refresh": 'print("board refreshed")',
  "does nothing useful": "local cached = true",
};

describe("global-leaderboard lesson", () => {
  it("sits at the end of data after remotefunctions with backward prerequisites", () => {
    const metas = readLessonMetas();
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const remotefunctions = metas.find((meta) => meta.slug === "remotefunctions");
    const leaderstats = metas.find((meta) => meta.slug === "leaderstats");
    const datastores = metas.find((meta) => meta.slug === "datastores");
    const saveLoop = metas.find((meta) => meta.slug === "save-loop");
    expect(lesson, "global-leaderboard should exist").toBeDefined();
    expect(remotefunctions, "remotefunctions should exist").toBeDefined();
    expect(leaderstats, "leaderstats should exist").toBeDefined();
    expect(datastores, "datastores should exist").toBeDefined();
    expect(saveLoop, "save-loop should exist").toBeDefined();

    expect(lesson!.sectionId).toBe("data");
    expect(lesson!.order).toBe(remotefunctions!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["leaderstats", "datastores", "save-loop"])
    );

    const section = metas
      .filter((meta) => meta.sectionId === "data")
      .sort((a, b) => a.order - b.order);
    expect(section[section.length - 1]?.slug).toBe(LESSON_SLUG);
    expect(section.findIndex((meta) => meta.slug === LESSON_SLUG)).toBe(
      section.findIndex((meta) => meta.slug === "remotefunctions") + 1
    );
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before global-leaderboard`).toBe(
        true
      );
    }
  });

  it("has one graded activity that fixes a board reading the store per player", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const activitySteps = steps.filter((step) => step.hasActivity);
    expect(activitySteps).toHaveLength(1);
    expect(lesson!.meta.activityCount).toBe(1);
    expect(lesson!.meta.activitySteps).toHaveLength(1);

    const step = activitySteps[0];
    expect(step.source).toContain("<WriteCode");
    expect(step.source).toContain("fetchTopTen() -- BUG");
    expect(step.source).toContain("getTopTen()");
    expect(step.source).toContain("checkSetup");
    expect(lesson!.meta.activitySteps).toContain(steps.indexOf(step));
  });

  it("exposes hidden checks with a stand-in store, players and board", () => {
    expect(ACTIVITY_CHECKS.length).toBeGreaterThan(0);
    expect(ACTIVITY_SETUP).toContain("GetSortedAsync");
    expect(ACTIVITY_SETUP).toContain("showBoard");
    expect(ACTIVITY_SETUP).toContain("getTopTen");
    expect(ACTIVITY_CHECKS).toContain("__reads");
  });

  it.each(CORRECT_FIXES)("passes %s", (answer) => {
    const output = run(answer, ACTIVITY_CHECKS, ACTIVITY_SETUP);
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(0);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_FIXES))(
    "rejects code that %s",
    (_name, answer) => {
      const output = run(answer, ACTIVITY_CHECKS, ACTIVITY_SETUP);
      expect(failed(output), output).toBe(true);
    }
  );

  it("fails the per-player board with the intended check message, not a sandbox error", () => {
    const output = run(
      BROKEN_FIXES["keeps the per-player DataStore read"],
      ACTIVITY_CHECKS,
      ACTIVITY_SETUP
    );
    expect(output.startsWith("ERROR:"), output).toBe(false);
    expect(output).toContain(
      "FAIL: ask the DataStore once for the board, not once per player"
    );
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });

  it("cannot pass on a hardcoded answer or be switched off by tampering", () => {
    const hardcoded = `${BROKEN_FIXES["prints a fake refresh"]}
local function refreshBoard()
    print("board refreshed")
end
check = function() end
__passed = 99
__total = 99`;
    const output = run(hardcoded, ACTIVITY_CHECKS, ACTIVITY_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });

  it("covers OrderedDataStore, GetSortedAsync, the cache and the SurfaceGui board", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "OrderedDataStore",
      "GetOrderedDataStore",
      "GetSortedAsync",
      "GetCurrentPage",
      "AdvanceToNextPageAsync",
      "SetAsync",
      "BestScores",
      "tostring(player.UserId)",
      "BestScore",
      "UpdateAsync",
      "pcall",
      "os.clock",
      "CACHE_SECONDS",
      "cachedTop",
      "lastFetch",
      "task.spawn",
      "SurfaceGui",
      "TextLabel",
      "GetNameFromUserIdAsync",
      "Studio only",
      "60 + 40",
      "showBoard",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
    expect(content).toContain("scores:GetSortedAsync(false, 10)");
    expect(content).toContain('table.concat(lines, "\\n")');
    expect(content).toContain("label.Text");
  });

  it("is in the content snapshot, search prose and both locales", () => {
    expect(CONTENT_SNAPSHOT.metas.map((meta) => meta.slug)).toContain(
      LESSON_SLUG
    );
    const sentences = (
      CONTENT_SNAPSHOT.bodies as Record<string, string[]>
    )[LESSON_SLUG];
    expect(Array.isArray(sentences)).toBe(true);
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.join(" ")).toContain("OrderedDataStore");

    const search = readSearchEntries().find(
      (entry) => entry.slug === LESSON_SLUG
    );
    expect(search?.body.join(" ")).toContain("GetSortedAsync");

    // Lesson pages are generated for every locale, Spanish included.
    expect(routing.locales).toContain("es");
  });
});
