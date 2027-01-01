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
  "collection-service.mdx"
);

function sourceOf(): string {
  return readFileSync(LESSON_FILE, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
}

/** Reads a JSX prop written as a backtick template, e.g. checks={`...`}. */
function extractProp(block: string, name: string): string | null {
  const tick = String.fromCharCode(96);
  const found = block.match(new RegExp(`${name}=\\{${tick}([\\s\\S]*?)${tick}\\}`));
  return found ? found[1].trim() : null;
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

/* -------------------------------------------------------------------------- */
/* WriteCode GetTagged hidden checks                                           */
/* -------------------------------------------------------------------------- */

const TAGGED_BLOCK = blockFrom(
  "WriteCode",
  "Complete the line so coins holds"
);
const TAGGED_CHECKS = extractProp(TAGGED_BLOCK, "checks") ?? "";
const TAGGED_SETUP = extractProp(TAGGED_BLOCK, "checkSetup") ?? "";

const CORRECT_TAGGED = [
  'local coins = CollectionService:GetTagged("Coin")',
  'coins = CollectionService:GetTagged("Coin")',
  'local coins = game:GetService("CollectionService"):GetTagged("Coin")',
];

const BROKEN_TAGGED: Record<string, string> = {
  "grabs every workspace child instead of tagged coins":
    "local coins = workspace:GetChildren()",
  "uses the wrong tag name":
    'local coins = CollectionService:GetTagged("Coins")',
  "wraps the returned array in another table":
    'local coins = { CollectionService:GetTagged("Coin") }',
  "stores an empty list":
    "local coins = {}",
  "calls GetTags on an instance instead of GetTagged":
    'local coins = CollectionService:GetTags("Coin")',
};

/* -------------------------------------------------------------------------- */
/* RunCode tag-driven tracker hidden checks                                    */
/* -------------------------------------------------------------------------- */

const TRACKER_BLOCK = blockFrom(
  "RunCode",
  "Complete addCoin, removeCoin, and watchCoins"
);
const TRACKER_CHECKS = extractProp(TRACKER_BLOCK, "checks") ?? "";
const TRACKER_SETUP = extractProp(TRACKER_BLOCK, "checkSetup") ?? "";
const TRACKER_STARTER = extractProp(TRACKER_BLOCK, "starterCode") ?? "";

interface TrackerBodies {
  addCoin: string;
  removeCoin: string;
  watchCoins: string;
}

function completeTracker(bodies: TrackerBodies): string {
  let code = TRACKER_STARTER;
  for (const name of ["addCoin", "removeCoin", "watchCoins"] as const) {
    const marker = `    -- TODO: ${name}`;
    expect(code, `starter should keep the ${name} TODO marker`).toContain(marker);
    code = code.replace(marker, bodies[name]);
  }
  return code;
}

const lines = (...rows: string[]) => rows.join("\n");

const CONNECT_ADDED =
  '    CollectionService:GetInstanceAddedSignal("Coin"):Connect(addCoin)';
const CONNECT_REMOVED =
  '    CollectionService:GetInstanceRemovedSignal("Coin"):Connect(removeCoin)';
const LOOP_EXISTING = lines(
  '    for _, coin in ipairs(CollectionService:GetTagged("Coin")) do',
  "        addCoin(coin)",
  "    end"
);

const REFERENCE_TRACKER: TrackerBodies = {
  addCoin: "    active[coin] = true",
  removeCoin: "    active[coin] = nil",
  watchCoins: lines(CONNECT_ADDED, CONNECT_REMOVED, "", LOOP_EXISTING),
};

const ALTERNATIVE_TRACKER: TrackerBodies = {
  addCoin: lines(
    "    if active[coin] == nil then",
    "        active[coin] = coin",
    "    end"
  ),
  removeCoin: "    active[coin] = nil",
  watchCoins: lines(
    '    local added = CollectionService:GetInstanceAddedSignal("Coin")',
    "    added:Connect(function(coin)",
    "        addCoin(coin)",
    "    end)",
    '    CollectionService:GetInstanceRemovedSignal("Coin"):Connect(function(coin)',
    "        removeCoin(coin)",
    "    end)",
    '    local current = CollectionService:GetTagged("Coin")',
    "    for index = 1, #current do",
    "        addCoin(current[index])",
    "    end"
  ),
};

const BROKEN_TRACKER: Record<string, Partial<TrackerBodies>> = {
  "misses coins that were already tagged": {
    watchCoins: lines(CONNECT_ADDED, CONNECT_REMOVED),
  },
  "never connects the added signal": {
    watchCoins: lines(CONNECT_REMOVED, "", LOOP_EXISTING),
  },
  "connects the added signal to an empty handler": {
    watchCoins: lines(
      CONNECT_REMOVED,
      '    CollectionService:GetInstanceAddedSignal("Coin"):Connect(function(coin) end)',
      "",
      LOOP_EXISTING
    ),
  },
  "never connects the removed signal": {
    watchCoins: lines(CONNECT_ADDED, "", LOOP_EXISTING),
  },
  "clears every tracked coin when one is removed": {
    removeCoin: "    active = {}",
  },
  "tracks only the first existing coin": {
    watchCoins: lines(
      CONNECT_ADDED,
      CONNECT_REMOVED,
      "",
      '    for _, coin in ipairs(CollectionService:GetTagged("Coin")) do',
      "        addCoin(coin)",
      "        break",
      "    end"
    ),
  },
  "looks for the wrong tag": {
    watchCoins: lines(
      '    CollectionService:GetInstanceAddedSignal("Coins"):Connect(addCoin)',
      '    CollectionService:GetInstanceRemovedSignal("Coins"):Connect(removeCoin)',
      "",
      '    for _, coin in ipairs(CollectionService:GetTagged("Coins")) do',
      "        addCoin(coin)",
      "    end"
    ),
  },
  "never marks a coin active": {
    addCoin: "    local tracked = coin",
  },
};

describe("collection-service lesson", () => {
  it("sits directly after attributes in objects with backward prerequisites", () => {
    const metas = readLessonMetas();
    const attributes = metas.find((meta) => meta.slug === "attributes");
    const lesson = metas.find((meta) => meta.slug === "collection-service");
    expect(attributes, "attributes should exist").toBeDefined();
    expect(lesson, "collection-service should exist").toBeDefined();
    expect(lesson!.sectionId).toBe("objects");
    expect(lesson!.order).toBe(attributes!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["instances", "attributes", "events"])
    );

    const objects = metas
      .filter((meta) => meta.sectionId === "objects")
      .sort((a, b) => a.order - b.order);
    const attributesIndex = objects.findIndex((meta) => meta.slug === "attributes");
    expect(objects[attributesIndex + 1]?.slug).toBe("collection-service");
    expect(objects[attributesIndex + 2]?.slug).toBe("sounds");
    expect(new Set(objects.map((meta) => meta.order)).size).toBe(objects.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before collection-service`).toBe(true);
    }
  });

  it("registers the hidden-check activities as graded steps", () => {
    expect(detectGradedActivity('<WriteCode checks="x" />')).toBe(true);
    expect(detectGradedActivity('<RunCode checks="x" />')).toBe(true);

    const lesson = readLesson("collection-service");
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
    expect(lesson!.meta.activityCount).toBe(4);
  });
});

describe("CollectionService GetTagged hidden checks", () => {
  it("exposes hidden checks and a stand-in service", () => {
    expect(TAGGED_CHECKS.length).toBeGreaterThan(0);
    expect(TAGGED_SETUP).toContain("GetTagged");
  });

  it.each(CORRECT_TAGGED)("passes %s", (answer) => {
    const output = run(answer, TAGGED_CHECKS, TAGGED_SETUP);
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(0);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_TAGGED))(
    "rejects code that %s",
    (_name, answer) => {
      const output = run(answer, TAGGED_CHECKS, TAGGED_SETUP);
      expect(failed(output), output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = [
      BROKEN_TAGGED["uses the wrong tag name"],
      "check = function() end",
      "__passed = 99",
      "__total = 99",
    ].join("\n");
    const output = run(tampered, TAGGED_CHECKS, TAGGED_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});

describe("CollectionService tracker RunCode hidden checks", () => {
  it("exposes a starter scaffold and a real set of hidden checks", () => {
    expect(TRACKER_STARTER).toContain("local active = {}");
    expect(TRACKER_STARTER).toContain("local function watchCoins()");
    expect(TRACKER_CHECKS.length).toBeGreaterThan(0);
    expect(TRACKER_SETUP).toContain("GetInstanceAddedSignal");
    expect(TRACKER_SETUP).toContain("GetInstanceRemovedSignal");
  });

  it.each([
    ["the reference solution", REFERENCE_TRACKER],
    ["a differently structured alternative", ALTERNATIVE_TRACKER],
  ])("passes %s", (_name, bodies) => {
    const output = run(
      completeTracker(bodies),
      TRACKER_CHECKS,
      TRACKER_SETUP
    );
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(10);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_TRACKER))(
    "rejects a tracker that %s",
    (_name, override) => {
      const output = run(
        completeTracker({ ...REFERENCE_TRACKER, ...override }),
        TRACKER_CHECKS,
        TRACKER_SETUP
      );
      expect(failed(output), output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = `${completeTracker({
      ...REFERENCE_TRACKER,
      ...BROKEN_TRACKER["clears every tracked coin when one is removed"],
    })}
check = function() end
__passed = 99
__total = 99`;
    const output = run(tampered, TRACKER_CHECKS, TRACKER_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});

describe("collection-service progress export", () => {
  it("keeps a completed collection-service record through export and import", () => {
    const record = {
      completedAt: "2026-12-17T00:00:00.000Z",
      reviewStage: 0,
      reviewDueAt: "2026-12-18T00:00:00.000Z",
      lastReviewedAt: null,
      lastVisitedAt: "2026-12-17T00:00:00.000Z",
      quizCorrect: 1,
      quizAttempted: 1,
      challengesSolved: 0,
      challengesAttempted: 0,
      activitiesSolved: 4,
      activitiesAttempted: 4,
      firstTrySolvedSteps: ["1", "2", "3", "4"],
      skippedSteps: [],
      skipped: false,
    };
    const exported = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-12-17T00:00:05.000Z",
      progress: { lessons: { "collection-service": record } },
      completions: [],
    });

    const parsed = parseProgressImport(exported);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons["collection-service"]).toEqual(record);
  });
});
