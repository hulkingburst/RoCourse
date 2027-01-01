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

const LESSON_SLUG = "tools";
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
  "The tool below applies damage on the client with no server check"
);
const ACTIVITY_CHECKS = extractProp(ACTIVITY_BLOCK, "checks") ?? "";
const ACTIVITY_SETUP = extractProp(ACTIVITY_BLOCK, "checkSetup") ?? "";

const CORRECT_FIXES = [
  "toolRemote:FireServer()",
  "toolRemote : FireServer( )",
  "toolRemote:FireServer() -- ask the server",
];

const BROKEN_FIXES: Record<string, string> = {
  "keeps damaging on the client": "target.Humanoid:TakeDamage(25)",
  "sends a damage number the server would have to trust":
    "toolRemote:FireServer(25)",
  "sends a chosen target from the client": "toolRemote:FireServer(target)",
  "hardcodes the damage as a number": "local damage = 25",
  "prints a fake request": 'print("server")',
  "fires the remote twice": "toolRemote:FireServer()\ntoolRemote:FireServer()",
  "only reads the remote without calling it": "toolRemote:FireServer",
  "does nothing useful": "local used = true",
};

describe("tools lesson", () => {
  it("sits at the end of objects after teleporting with backward prerequisites", () => {
    const metas = readLessonMetas();
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const teleporting = metas.find((meta) => meta.slug === "teleporting");
    const inventory = metas.find((meta) => meta.slug === "inventory-hotbar");
    const health = metas.find((meta) => meta.slug === "health-damage");
    const remotes = metas.find((meta) => meta.slug === "remotes");
    expect(lesson, "tools should exist").toBeDefined();
    expect(teleporting, "teleporting should exist").toBeDefined();
    expect(inventory, "inventory-hotbar should exist").toBeDefined();
    expect(health, "health-damage should exist").toBeDefined();
    expect(remotes, "remotes should exist").toBeDefined();

    expect(lesson!.sectionId).toBe("objects");
    expect(lesson!.order).toBe(teleporting!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["inventory-hotbar", "health-damage", "remotes"])
    );

    const section = metas
      .filter((meta) => meta.sectionId === "objects")
      .sort((a, b) => a.order - b.order);
    expect(section[section.length - 1]?.slug).toBe(LESSON_SLUG);
    expect(section.findIndex((meta) => meta.slug === LESSON_SLUG)).toBe(
      section.findIndex((meta) => meta.slug === "teleporting") + 1
    );
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before tools`).toBe(true);
    }
  });

  it("has one graded activity that fixes a tool damaging on the client", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const activitySteps = steps.filter((step) => step.hasActivity);
    expect(activitySteps).toHaveLength(1);
    expect(lesson!.meta.activityCount).toBe(1);
    expect(lesson!.meta.activitySteps).toHaveLength(1);

    const step = activitySteps[0];
    expect(step.source).toContain("<WriteCode");
    expect(step.source).toContain("TakeDamage(25)");
    expect(step.source).toContain("toolRemote:FireServer()");
    expect(step.source).toContain("checkSetup");
    expect(lesson!.meta.activitySteps).toContain(steps.indexOf(step));
  });

  it("exposes hidden checks with a stand-in remote", () => {
    expect(ACTIVITY_CHECKS.length).toBeGreaterThan(0);
    expect(ACTIVITY_SETUP).toContain("FireServer");
    expect(ACTIVITY_CHECKS).toContain("__toolFired");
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

  it("fails the client-damage answer with the intended check message, not a sandbox error", () => {
    const output = run(
      BROKEN_FIXES["keeps damaging on the client"],
      ACTIVITY_CHECKS,
      ACTIVITY_SETUP
    );
    expect(output.startsWith("ERROR:"), output).toBe(false);
    expect(output).toContain(
      "FAIL: the tool should ask the server once when it activates"
    );
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });

  it("cannot pass on a hardcoded answer or be switched off by tampering", () => {
    const hardcoded = `${BROKEN_FIXES["hardcodes the damage as a number"]}
check = function() end
__passed = 99
__total = 99`;
    const output = run(hardcoded, ACTIVITY_CHECKS, ACTIVITY_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });

  it("covers Tool, Handle, RequiresHandle, the three events and the server checks", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "Tool",
      "Handle",
      "RequiresHandle",
      "Equipped",
      "Unequipped",
      "Activated",
      "RemoteEvent",
      "FireServer",
      "OnServerEvent",
      "ownedTools",
      "lastUse",
      "COOLDOWN",
      "RANGE",
      "Backpack",
      "ServerStorage",
      "HumanoidRootPart",
      "TakeDamage",
      "PlayerRemoving",
      "Studio only",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
    expect(content).toContain("RequiresHandle = true");
    expect(content).toContain('handle.Name = "Handle"');
    expect(content).toContain('character:FindFirstChildOfClass("Tool")');
    expect(content).toContain("toolRemote:FireServer()");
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
    expect(sentences.join(" ")).toContain("RequiresHandle");

    const search = readSearchEntries().find(
      (entry) => entry.slug === LESSON_SLUG
    );
    expect(search?.body.join(" ")).toContain("Tool");

    // Lesson pages are generated for every locale, Spanish included.
    expect(routing.locales).toContain("es");
  });
});
