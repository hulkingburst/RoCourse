import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildChecksScript, parseCheckResult } from "@/lib/luau-checks";
import { parseProgressImport } from "@/lib/export";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";
import { detectGradedActivity, splitLessonSource } from "@/lib/steps";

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
  "shop-checkpoint.mdx"
);

function sourceOf(): string {
  return readFileSync(LESSON_FILE, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
}

function extractProp(block: string, name: string): string | null {
  const match = block.match(new RegExp(`${name}=\\{\`([\\s\\S]*?)\`\\}`));
  return match ? match[1].trim() : null;
}

function checkpointBlock(): string {
  const source = sourceOf();
  const start = source.indexOf("<BuildCheckpoint");
  const end = source.indexOf("\n/>", start);
  expect(start, "lesson should open a BuildCheckpoint block").toBeGreaterThan(-1);
  expect(end, "the BuildCheckpoint block should close").toBeGreaterThan(-1);
  return source.slice(start, end + 3);
}

function hiddenChecks(): string {
  const value = extractProp(checkpointBlock(), "checks");
  expect(value, "the checkpoint should carry hidden checks").toBeTruthy();
  return value!;
}

function run(code: string): string {
  if (!execute) throw new Error("The Luau sandbox did not start");
  return execute(code);
}

const CORRECT = `local SHOP = {
    Sword = 50,
    Potion = 5,
}

local resultEvent = {
    FireClient = function(self, player, ok, newTotal)
    end,
}

local function buy(player, itemId)
    if type(itemId) ~= "string" then
        local coins = player.leaderstats.Coins
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    local price = SHOP[itemId]
    if not price then
        local coins = player.leaderstats.Coins
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    local coins = player.leaderstats.Coins
    if coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    coins.Value -= price
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`;

/** The same flow written with different spacing and combined guards. */
const ALTERNATIVE = `local SHOP = { Sword = 50, Potion = 5 }

local resultEvent = {
    FireClient = function(self, player, ok, newTotal) end,
}

local function buy(player, itemId)
    local coins = player.leaderstats.Coins
    local price = SHOP[itemId]
    if price == nil or type(itemId) ~= "string" or coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end
    coins.Value = coins.Value - price
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`;

const BROKEN: Record<string, string> = {
  "takes the coins without checking funds": `local SHOP = { Sword = 50, Potion = 5 }
local resultEvent = { FireClient = function(self, player, ok, newTotal) end }
local function buy(player, itemId)
    local price = SHOP[itemId]
    if not price then
        resultEvent:FireClient(player, false, player.leaderstats.Coins.Value)
        return false
    end
    player.leaderstats.Coins.Value -= price
    resultEvent:FireClient(player, true, player.leaderstats.Coins.Value)
    return true, player.leaderstats.Coins.Value
end`,
  "returns success without deducting the price": `local SHOP = { Sword = 50, Potion = 5 }
local resultEvent = { FireClient = function(self, player, ok, newTotal) end }
local function buy(player, itemId)
    local coins = player.leaderstats.Coins
    local price = SHOP[itemId]
    if not price or coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`,
  "never sends the result back to the player": `local SHOP = { Sword = 50, Potion = 5 }
local resultEvent = { FireClient = function(self, player, ok, newTotal) end }
local function buy(player, itemId)
    local coins = player.leaderstats.Coins
    local price = SHOP[itemId]
    if not price or coins.Value < price then
        return false
    end
    coins.Value -= price
    return true, coins.Value
end`,
  "charges Sword's price for every item": `local SHOP = { Sword = 50, Potion = 50 }
local resultEvent = { FireClient = function(self, player, ok, newTotal) end }
local function buy(player, itemId)
    local coins = player.leaderstats.Coins
    local price = SHOP[itemId]
    if not price or coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end
    coins.Value -= price
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`,
  "sells unknown items for a default price": `local SHOP = { Sword = 50, Potion = 5 }
local resultEvent = { FireClient = function(self, player, ok, newTotal) end }
local function buy(player, itemId)
    local coins = player.leaderstats.Coins
    local price = SHOP[itemId] or 1
    if coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end
    coins.Value -= price
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`,
};

describe("shop-checkpoint lesson", () => {
  it("sits directly after the upgrades shop lesson in gameplay", () => {
    const metas = readLessonMetas();
    const shop = metas.find((meta) => meta.slug === "upgrades");
    const checkpoint = metas.find((meta) => meta.slug === "shop-checkpoint");
    expect(shop, "upgrades should exist").toBeDefined();
    expect(checkpoint, "shop-checkpoint should exist").toBeDefined();
    expect(checkpoint!.sectionId).toBe("gameplay");
    expect(checkpoint!.sectionId).toBe(shop!.sectionId);
    expect(checkpoint!.order).toBe(shop!.order + 1);
    expect(checkpoint!.prerequisites).toContain("upgrades");

    const gameplay = metas
      .filter((meta) => meta.sectionId === "gameplay")
      .sort((a, b) => a.order - b.order);
    const shopIndex = gameplay.findIndex((meta) => meta.slug === "upgrades");
    expect(gameplay[shopIndex + 1]?.slug).toBe("shop-checkpoint");
    expect(new Set(gameplay.map((meta) => meta.order)).size).toBe(
      gameplay.length
    );
  });

  it("registers BuildCheckpoint as a graded activity step", () => {
    expect(detectGradedActivity('<BuildCheckpoint checks="x" />')).toBe(true);

    const lesson = readLesson("shop-checkpoint");
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const index = steps.findIndex((step) =>
      step.source.includes("<BuildCheckpoint")
    );
    expect(index).toBeGreaterThan(-1);
    expect(steps[index].hasActivity).toBe(true);
    expect(lesson!.meta.activitySteps).toContain(index);
    expect(lesson!.meta.activityCount).toBeGreaterThanOrEqual(1);
  });
});

describe("shop-checkpoint progress export", () => {
  it("keeps a completed checkpoint record through export and import", () => {
    const record = {
      completedAt: "2026-12-16T00:21:31.241Z",
      reviewStage: 0,
      reviewDueAt: "2026-12-17T00:21:31.241Z",
      lastReviewedAt: null,
      lastVisitedAt: "2026-12-16T00:19:04.670Z",
      quizCorrect: 0,
      quizAttempted: 0,
      challengesSolved: 0,
      challengesAttempted: 0,
      activitiesSolved: 3,
      activitiesAttempted: 3,
      firstTrySolvedSteps: ["1", "2", "3"],
      skippedSteps: [],
      skipped: false,
    };
    const exported = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-12-16T00:21:40.000Z",
      progress: { lessons: { "shop-checkpoint": record } },
      completions: [],
    });

    const parsed = parseProgressImport(exported);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons["shop-checkpoint"]).toEqual(record);
  });
});

describe("shop-checkpoint hidden checks", () => {
  it.each([
    ["the reference solution", CORRECT],
    ["a differently spaced alternative", ALTERNATIVE],
  ])("passes %s", (_name, answer) => {
    const output = run(buildChecksScript(answer, hiddenChecks()));
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(10);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN))(
    "rejects a flow that %s",
    (_name, answer) => {
      const output = run(buildChecksScript(answer, hiddenChecks()));
      const result = parseCheckResult(output);
      const failed =
        output.startsWith("ERROR:") ||
        result === null ||
        result.passed < result.total;
      expect(failed, output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = [
      BROKEN["takes the coins without checking funds"],
      "check = function() end",
      "__passed = 99",
      "__total = 99",
    ].join("\n");
    const output = run(buildChecksScript(tampered, hiddenChecks()));
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});
