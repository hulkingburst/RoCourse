import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildChecksScript, parseCheckResult } from "@/lib/luau-checks";
import { parseProgressImport } from "@/lib/export";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";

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

const LESSON_FILE = path.join(
  process.cwd(),
  "content",
  "lessons",
  "typed-luau.mdx"
);

/** Lesson files can be checked out with CRLF line endings; compare as LF. */
function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function sourceOf(): string {
  return toLf(readFileSync(LESSON_FILE, "utf8").replace(/^\uFEFF/, ""));
}

/** Reads a JSX prop written as a backtick template, e.g. checks={`...`}. */
function extractProp(block: string, name: string): string | null {
  const tick = String.fromCharCode(96);
  const open = `${name}={${tick}`;
  const start = block.indexOf(open);
  if (start === -1) return null;
  const contentStart = start + open.length;
  const end = block.indexOf(`${tick}}`, contentStart);
  if (end === -1) return null;
  return block.slice(contentStart, end).trim();
}

function blockFrom(tag: string, marker: string): string {
  const source = sourceOf();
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
  return execute(buildChecksScript(toLf(code), toLf(checks), toLf(setup)));
}

function failed(output: string): boolean {
  const result = parseCheckResult(output);
  return (
    output.startsWith("ERROR:") ||
    result === null ||
    result.passed < result.total
  );
}

/* -------------------------------------------------------------------------- */
/* WriteCode typed addCoins hidden checks                                      */
/* -------------------------------------------------------------------------- */

const ADD_BLOCK = blockFrom(
  "WriteCode",
  "Write a function addCoins(total, amount)"
);
const ADD_CHECKS = extractProp(ADD_BLOCK, "checks") ?? "";
const ADD_SETUP = extractProp(ADD_BLOCK, "checkSetup") ?? "";

const CORRECT_ADD = [
  `local function addCoins(total: number, amount: number): number
    return total + amount
end`,
  `function addCoins(total: number, amount: number): number
    return total + amount
end`,
  `--!strict
local function addCoins(total: number, amount: number): number
    return amount + total
end`,
];

const BROKEN_ADD: Record<string, string> = {
  "returns a hardcoded 15": `local function addCoins(total: number, amount: number): number
    return 15
end`,
  "subtracts instead of adding": `local function addCoins(total: number, amount: number): number
    return total - amount
end`,
  "joins the numbers as text": `local function addCoins(total: number, amount: number): number
    return total .. amount
end`,
  "returns only the first number": `local function addCoins(total: number, amount: number): number
    return total
end`,
  "forgets to return a value": `local function addCoins(total: number, amount: number): number
end`,
  "returns a fixed fraction": `local function addCoins(total: number, amount: number): number
    return total / 2
end`,
};

/* -------------------------------------------------------------------------- */
/* RunCode safeDouble hidden checks                                            */
/* -------------------------------------------------------------------------- */

const SAFE_BLOCK = blockFrom(
  "RunCode",
  "Complete safeDouble so a number is doubled"
);
const SAFE_CHECKS = extractProp(SAFE_BLOCK, "checks") ?? "";
const SAFE_STARTER = extractProp(SAFE_BLOCK, "starterCode") ?? "";

const STARTER_BODY = `    -- TODO: return 0 when value is not a number
    return value * 2`;

function completeSafe(body: string): string {
  const starter = toLf(SAFE_STARTER);
  const marker = toLf(STARTER_BODY);
  expect(starter).toContain(marker);
  return starter.replace(marker, toLf(body));
}

const REFERENCE_BODY = `    if typeof(value) ~= "number" then
        return 0
    end
    return value * 2`;

const ALTERNATIVE_BODY = `    if typeof(value) == "number" then
        return value + value
    end
    return 0`;

const BROKEN_SAFE: Record<string, string> = {
  "skips the guard": "    return value * 2",
  "returns a hardcoded 42": "    return 42",
  "always returns 0": "    return 0",
  "has the guard backwards": `    if typeof(value) == "number" then
        return 0
    end
    return value * 2`,
  "accepts strings as numbers": `    if typeof(value) ~= "number" and typeof(value) ~= "string" then
        return 0
    end
    return value * 2`,
  "doubles text by repeating it": `    if typeof(value) ~= "number" then
        return tostring(value) .. tostring(value)
    end
    return value * 2`,
};

describe("typed-luau lesson", () => {
  it("sits directly after types in luau-basics with backward prerequisites", () => {
    const metas = readLessonMetas();
    const types = metas.find((meta) => meta.slug === "types");
    const lesson = metas.find((meta) => meta.slug === "typed-luau");
    const numbers = metas.find((meta) => meta.slug === "numbers");
    expect(types, "types should exist").toBeDefined();
    expect(lesson, "typed-luau should exist").toBeDefined();
    expect(numbers, "numbers should exist").toBeDefined();
    expect(lesson!.sectionId).toBe("luau-basics");
    expect(lesson!.order).toBe(types!.order + 1);
    expect(numbers!.order).toBe(lesson!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["variables", "types"])
    );

    const basics = metas
      .filter((meta) => meta.sectionId === "luau-basics")
      .sort((a, b) => a.order - b.order);
    const typesIndex = basics.findIndex((meta) => meta.slug === "types");
    expect(basics[typesIndex + 1]?.slug).toBe("typed-luau");
    expect(basics[typesIndex + 2]?.slug).toBe("numbers");
    expect(new Set(basics.map((meta) => meta.order)).size).toBe(basics.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before typed-luau`).toBe(true);
    }
  });

  it("registers the hidden-check activities as graded steps", () => {
    const lesson = readLesson("typed-luau");
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const writeIndex = steps.findIndex((step) => step.source.includes("<WriteCode"));
    const runIndex = steps.findIndex((step) => step.source.includes("<RunCode"));
    expect(writeIndex).toBeGreaterThan(-1);
    expect(runIndex).toBeGreaterThan(-1);
    expect(steps[writeIndex].hasActivity).toBe(true);
    expect(steps[runIndex].hasActivity).toBe(true);
    expect(lesson!.meta.activitySteps).toContain(writeIndex);
    expect(lesson!.meta.activitySteps).toContain(runIndex);
    expect(lesson!.meta.activityCount).toBe(5);
    expect(lesson!.content).toContain("--!strict");
    expect(lesson!.content).toContain("typeof");
  });
});

describe("Typed Luau addCoins hidden checks", () => {
  it("exposes hidden checks that do not rely on one literal", () => {
    expect(ADD_CHECKS.length).toBeGreaterThan(0);
    expect(ADD_CHECKS).toContain("addCoins(10, 5) == 15");
    expect(ADD_CHECKS).toContain("addCoins(2, 8) == 10");
    expect(ADD_CHECKS).toContain("addCoins(-3, 3) == 0");
    expect(ADD_CHECKS).toContain("addCoins(1.5, 2.5) == 4");
    expect(ADD_SETUP).toBe("");
  });

  it.each(CORRECT_ADD)("passes a correct function:\n%s", (answer) => {
    const output = run(answer, ADD_CHECKS, ADD_SETUP);
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(3);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_ADD))(
    "rejects code that %s",
    (_name, answer) => {
      const output = run(answer, ADD_CHECKS, ADD_SETUP);
      expect(failed(output), output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = [
      BROKEN_ADD["returns a hardcoded 15"],
      "check = function() end",
      "__passed = 99",
      "__total = 99",
    ].join("\n");
    const output = run(tampered, ADD_CHECKS, ADD_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});

describe("Typed Luau safeDouble RunCode hidden checks", () => {
  it("exposes a starter scaffold and checks for every value kind", () => {
    expect(SAFE_STARTER).toContain("local function safeDouble(value: any): number");
    expect(SAFE_STARTER).toContain("return value * 2");
    expect(SAFE_CHECKS).toContain('safeDouble("21") == 0');
    expect(SAFE_CHECKS).toContain("safeDouble(true) == 0");
    expect(SAFE_CHECKS).toContain("safeDouble(nil) == 0");
    expect(SAFE_CHECKS).toContain("safeDouble({}) == 0");
  });

  it.each([
    ["the reference guard", REFERENCE_BODY],
    ["a differently structured alternative", ALTERNATIVE_BODY],
  ])("passes %s", (_name, body) => {
    const output = run(completeSafe(body), SAFE_CHECKS, "");
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(8);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_SAFE))(
    "rejects a function that %s",
    (_name, body) => {
      const output = run(completeSafe(body), SAFE_CHECKS, "");
      expect(failed(output), output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = `${completeSafe(BROKEN_SAFE["returns a hardcoded 42"])}
check = function() end
__passed = 99
__total = 99`;
    const output = run(tampered, SAFE_CHECKS, "");
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});

describe("typed-luau progress export", () => {
  it("keeps a completed typed-luau record through export and import", () => {
    const record = {
      completedAt: "2026-12-18T00:00:00.000Z",
      reviewStage: 0,
      reviewDueAt: "2026-12-19T00:00:00.000Z",
      lastReviewedAt: null,
      lastVisitedAt: "2026-12-18T00:00:00.000Z",
      quizCorrect: 2,
      quizAttempted: 2,
      challengesSolved: 0,
      challengesAttempted: 0,
      activitiesSolved: 5,
      activitiesAttempted: 5,
      firstTrySolvedSteps: ["0", "1", "2", "3", "4"],
      skippedSteps: [],
      skipped: false,
    };
    const exported = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-12-18T00:00:05.000Z",
      progress: { lessons: { "typed-luau": record } },
      completions: [],
    });

    const parsed = parseProgressImport(exported);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons["typed-luau"]).toEqual(record);
  });
});
