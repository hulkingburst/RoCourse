import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildChecksScript, parseCheckResult } from "@/lib/luau-checks";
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
  "save-data-hardening.mdx"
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
/* SaveCheckpoint hidden checks                                                */
/* -------------------------------------------------------------------------- */

const SAVE_BLOCK = blockFrom("SaveCheckpoint", "Harden the save loop: add a retry helper");
const SAVE_CHECKS = extractProp(SAVE_BLOCK, "checks") ?? "";
const SAVE_SETUP = extractProp(SAVE_BLOCK, "checkSetup") ?? "";
const SAVE_STARTER = extractProp(SAVE_BLOCK, "starterCode") ?? "";

interface SaveBodies {
  retry: string;
  claimSession: string;
  saveSession: string;
}

function completeSaveCheckpoint(bodies: SaveBodies): string {
  let code = SAVE_STARTER;
  for (const name of ["retry", "claimSession", "saveSession"] as const) {
    const marker = `    -- TODO: ${name}`;
    expect(code, `starter should keep the ${name} TODO marker`).toContain(marker);
    code = code.replace(marker, bodies[name]);
  }
  return code;
}

const lines = (...rows: string[]) => rows.join("\n");

const REFERENCE_SAVE: SaveBodies = {
  retry: lines(
    "    local delay = BASE_DELAY",
    "    local lastError = nil",
    "    for attempt = 1, MAX_ATTEMPTS do",
    "        local ok, result = pcall(call)",
    "        if ok then",
    "            return true, result",
    "        end",
    "        lastError = result",
    "        if attempt < MAX_ATTEMPTS then",
    "            task.wait(delay)",
    "            delay = math.min(delay * 2, MAX_DELAY)",
    "        end",
    "    end",
    "    return false, lastError"
  ),
  claimSession: lines(
    "    local function readRecord(saved)",
    "        if type(saved) == \"number\" then",
    "            return { schemaVersion = 1, coins = saved }",
    "        end",
    "        if type(saved) == \"table\" then",
    "            local oldCoins = saved.coins",
    "            if type(oldCoins) ~= \"number\" then",
    "                oldCoins = 0",
    "            end",
    "            return {",
    "                schemaVersion = saved.schemaVersion or 1,",
    "                coins = oldCoins,",
    "                backup = saved.backup,",
    "                lock = saved.lock,",
    "            }",
    "        end",
    "        return { schemaVersion = 1, coins = 0 }",
    "    end",
    "",
    "    local ok, record = retry(function()",
    "        return store:UpdateAsync(key, function(saved)",
    "            local current = readRecord(saved)",
    "            local lock = current.lock",
    "            if lock and lock.jobId ~= jobId and lock.expiresAt > os.time() then",
    "                return nil",
    "            end",
    "            return {",
    "                schemaVersion = CURRENT_VERSION,",
    "                coins = current.coins,",
    "                backup = current.backup,",
    "                lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
    "            }",
    "        end)",
    "    end)",
    "    if not ok then",
    "        return nil",
    "    end",
    "    return record"
  ),
  saveSession: lines(
    "    local ok, result = retry(function()",
    "        return store:UpdateAsync(key, function(saved)",
    "            local current = nil",
    "            if type(saved) == \"number\" then",
    "                current = { schemaVersion = 1, coins = saved }",
    "            elseif type(saved) == \"table\" then",
    "                local oldCoins = saved.coins",
    "                if type(oldCoins) ~= \"number\" then",
    "                    oldCoins = 0",
    "                end",
    "                current = {",
    "                    schemaVersion = saved.schemaVersion or 1,",
    "                    coins = oldCoins,",
    "                    lock = saved.lock,",
    "                }",
    "            end",
    "            if not current or type(current.lock) ~= \"table\" or current.lock.jobId ~= jobId then",
    "                return nil",
    "            end",
    "            return {",
    "                schemaVersion = CURRENT_VERSION,",
    "                coins = coins,",
    "                backup = { schemaVersion = current.schemaVersion, coins = current.coins },",
    "                lock = if release then nil else { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
    "            }",
    "        end)",
    "    end)",
    "    if not ok then",
    "        return false",
    "    end",
    "    return result ~= nil"
  ),
};

const ALTERNATIVE_SAVE: SaveBodies = {
  retry: lines(
    "    local waitTime = BASE_DELAY",
    "    local lastError = nil",
    "    for attempt = 1, MAX_ATTEMPTS do",
    "        local ok, result = pcall(call)",
    "        if ok then",
    "            return true, result",
    "        end",
    "        lastError = result",
    "        if attempt ~= MAX_ATTEMPTS then",
    "            task.wait(math.min(MAX_DELAY, waitTime + 0.25))",
    "            waitTime = waitTime * 2",
    "        end",
    "    end",
    "    return false, lastError"
  ),
  claimSession: lines(
    "    local function normalize(saved)",
    "        if type(saved) == \"number\" then",
    "            return { schemaVersion = 1, coins = saved }",
    "        elseif type(saved) == \"table\" then",
    "            local version = saved.schemaVersion",
    "            if type(version) ~= \"number\" then",
    "                version = 1",
    "            end",
    "            local oldCoins = saved.coins",
    "            if type(oldCoins) ~= \"number\" then",
    "                oldCoins = 0",
    "            end",
    "            return {",
    "                schemaVersion = version,",
    "                coins = oldCoins,",
    "                backup = saved.backup,",
    "                lock = saved.lock,",
    "            }",
    "        end",
    "        return { schemaVersion = 1, coins = 0 }",
    "    end",
    "",
    "    local ok, result = retry(function()",
    "        return store:UpdateAsync(key, function(saved)",
    "            local data = normalize(saved)",
    "            local lock = data.lock",
    "            if lock ~= nil and lock.jobId ~= jobId and lock.expiresAt > os.time() then",
    "                return nil",
    "            end",
    "            return {",
    "                schemaVersion = CURRENT_VERSION,",
    "                coins = data.coins,",
    "                backup = data.backup,",
    "                lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
    "            }",
    "        end)",
    "    end)",
    "    if not ok then",
    "        return nil",
    "    end",
    "    return result"
  ),
  saveSession: lines(
    "    local ok, result = retry(function()",
    "        return store:UpdateAsync(key, function(saved)",
    "            local data = nil",
    "            if type(saved) == \"number\" then",
    "                data = { schemaVersion = 1, coins = saved }",
    "            elseif type(saved) == \"table\" then",
    "                local version = saved.schemaVersion",
    "                if type(version) ~= \"number\" then",
    "                    version = 1",
    "                end",
    "                local oldCoins = saved.coins",
    "                if type(oldCoins) ~= \"number\" then",
    "                    oldCoins = 0",
    "                end",
    "                data = {",
    "                    schemaVersion = version,",
    "                    coins = oldCoins,",
    "                    backup = saved.backup,",
    "                    lock = saved.lock,",
    "                }",
    "            end",
    "            if not data or type(data.lock) ~= \"table\" or data.lock.jobId ~= jobId then",
    "                return nil",
    "            end",
    "            local nextRecord = {",
    "                schemaVersion = CURRENT_VERSION,",
    "                coins = coins,",
    "                backup = { schemaVersion = data.schemaVersion, coins = data.coins },",
    "            }",
    "            if not release then",
    "                nextRecord.lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS }",
    "            end",
    "            return nextRecord",
    "        end)",
    "    end)",
    "    if not ok then",
    "        return false",
    "    end",
    "    return result ~= nil"
  ),
};

const BROKEN_SAVE: Record<string, Partial<SaveBodies>> = {
  "uses a blind SetAsync for the session lock": {
    claimSession: lines(
      "    local record = {",
      "        schemaVersion = CURRENT_VERSION,",
      "        coins = 0,",
      "        lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
      "    }",
      "    store:SetAsync(key, record)",
      "    return record"
    ),
  },
  "ignores a live lock owned by another server": {
    claimSession: lines(
      "    local ok, record = retry(function()",
      "        return store:UpdateAsync(key, function(saved)",
      "            local oldCoins = 0",
      "            local backup = nil",
      "            if type(saved) == \"number\" then",
      "                oldCoins = saved",
      "            elseif type(saved) == \"table\" then",
      "                oldCoins = saved.coins or 0",
      "                backup = saved.backup",
      "            end",
      "            return {",
      "                schemaVersion = CURRENT_VERSION,",
      "                coins = oldCoins,",
      "                backup = backup,",
      "                lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
      "            }",
      "        end)",
      "    end)",
      "    if not ok then",
      "        return nil",
      "    end",
      "    return record"
    ),
  },
  "forgets to migrate old plain-number saves": {
    claimSession: lines(
      "    local ok, record = retry(function()",
      "        return store:UpdateAsync(key, function(saved)",
      "            local current = if type(saved) == \"table\" then saved else nil",
      "            local lock = current and current.lock",
      "            if lock and lock.jobId ~= jobId and lock.expiresAt > os.time() then",
      "                return nil",
      "            end",
      "            return {",
      "                schemaVersion = CURRENT_VERSION,",
      "                coins = current and current.coins or 0,",
      "                backup = current and current.backup,",
      "                lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
      "            }",
      "        end)",
      "    end)",
      "    if not ok then",
      "        return nil",
      "    end",
      "    return record"
    ),
  },
  "does not keep the replaced snapshot in backup": {
    saveSession: REFERENCE_SAVE.saveSession.replace(
      "                backup = { schemaVersion = current.schemaVersion, coins = current.coins },",
      ""
    ),
  },
  "stamps every backup with the current schema version": {
    saveSession: REFERENCE_SAVE.saveSession.replace(
      "backup = { schemaVersion = current.schemaVersion, coins = current.coins }",
      "backup = { schemaVersion = CURRENT_VERSION, coins = current.coins }"
    ),
  },
  "does not check lock ownership before saving": {
    saveSession: lines(
      "    local ok, result = retry(function()",
      "        return store:UpdateAsync(key, function(saved)",
      "            local current = nil",
      "            if type(saved) == \"table\" then",
      "                current = saved",
      "            end",
      "            if not current then",
      "                return nil",
      "            end",
      "            return {",
      "                schemaVersion = CURRENT_VERSION,",
      "                coins = coins,",
      "                backup = { schemaVersion = current.schemaVersion or 1, coins = current.coins or 0 },",
      "                lock = if release then nil else { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },",
      "            }",
      "        end)",
      "    end)",
      "    if not ok then",
      "        return false",
      "    end",
      "    return result ~= nil"
    ),
  },
  "keeps the lock after release": {
    saveSession: REFERENCE_SAVE.saveSession.replace(
      "lock = if release then nil else { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS }",
      "lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS }"
    ),
  },
  "uses a fixed wait instead of exponential backoff": {
    retry: lines(
      "    local lastError = nil",
      "    for attempt = 1, MAX_ATTEMPTS do",
      "        local ok, result = pcall(call)",
      "        if ok then",
      "            return true, result",
      "        end",
      "        lastError = result",
      "        if attempt < MAX_ATTEMPTS then",
      "            task.wait(BASE_DELAY)",
      "        end",
      "    end",
      "    return false, lastError"
    ),
  },
  "gives up after two attempts": {
    retry: lines(
      "    local delay = BASE_DELAY",
      "    local lastError = nil",
      "    for attempt = 1, 2 do",
      "        local ok, result = pcall(call)",
      "        if ok then",
      "            return true, result",
      "        end",
      "        lastError = result",
      "        task.wait(delay)",
      "        delay = math.min(delay * 2, MAX_DELAY)",
      "    end",
      "    return false, lastError"
    ),
  },
  "does not wrap DataStore calls in pcall": {
    retry: lines(
      "    local result = call()",
      "    return true, result"
    ),
  },
};

/* -------------------------------------------------------------------------- */
/* ProcessReceipt RunCode hidden checks                                        */
/* -------------------------------------------------------------------------- */

const RECEIPT_BLOCK = blockFrom("RunCode", "Complete processReceipt so it grants");
const RECEIPT_CHECKS = extractProp(RECEIPT_BLOCK, "checks") ?? "";
const RECEIPT_SETUP = extractProp(RECEIPT_BLOCK, "checkSetup") ?? "";
const RECEIPT_STARTER = extractProp(RECEIPT_BLOCK, "starterCode") ?? "";

function completeReceipt(body: string): string {
  const marker = "    -- TODO: processReceipt";
  expect(RECEIPT_STARTER, "starter should keep the processReceipt TODO marker").toContain(marker);
  return RECEIPT_STARTER.replace(marker, body);
}

const REFERENCE_RECEIPT = lines(
  "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
  "        return Enum.ProductPurchaseDecision.NotProcessedYet",
  "    end",
  "",
  "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
  "    if not player then",
  "        return Enum.ProductPurchaseDecision.NotProcessedYet",
  "    end",
  "",
  "    local success, granted = pcall(function()",
  "        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
  "            if alreadyGranted then",
  "                return true",
  "            end",
  "",
  "            local leaderstats = player:FindFirstChild(\"leaderstats\")",
  "            local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
  "            if not coins then",
  "                return nil",
  "            end",
  "",
  "            coins.Value += COINS_PER_PACK",
  "            return true",
  "        end)",
  "    end)",
  "",
  "    if not success or granted ~= true then",
  "        return Enum.ProductPurchaseDecision.NotProcessedYet",
  "    end",
  "    return Enum.ProductPurchaseDecision.PurchaseGranted"
);

const ALTERNATIVE_RECEIPT = lines(
  "    if not receiptInfo or receiptInfo.ProductId ~= COIN_PACK_ID then",
  "        return Enum.ProductPurchaseDecision.NotProcessedYet",
  "    end",
  "",
  "    local buyer = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
  "    if buyer == nil then",
  "        return Enum.ProductPurchaseDecision.NotProcessedYet",
  "    end",
  "",
  "    local ok, result = pcall(purchaseHistory.UpdateAsync, purchaseHistory, receiptInfo.PurchaseId, function(recorded)",
  "        if recorded == true then",
  "            return true",
  "        end",
  "        local stats = buyer.leaderstats",
  "        local coins = stats and stats.Coins",
  "        if not coins then",
  "            return nil",
  "        end",
  "        coins.Value = coins.Value + COINS_PER_PACK",
  "        return true",
  "    end)",
  "",
  "    if ok and result == true then",
  "        return Enum.ProductPurchaseDecision.PurchaseGranted",
  "    end",
  "    return Enum.ProductPurchaseDecision.NotProcessedYet"
);

const BROKEN_RECEIPTS: Record<string, string> = {
  "grants twice on a repeated PurchaseId": lines(
    "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local success, granted = pcall(function()",
    "        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
    "            local leaderstats = player:FindFirstChild(\"leaderstats\")",
    "            local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
    "            if not coins then",
    "                return nil",
    "            end",
    "            coins.Value += COINS_PER_PACK",
    "            return true",
    "        end)",
    "    end)",
    "    if success and granted == true then",
    "        return Enum.ProductPurchaseDecision.PurchaseGranted",
    "    end",
    "    return Enum.ProductPurchaseDecision.NotProcessedYet"
  ),
  "returns PurchaseGranted when the write was cancelled": lines(
    "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local success, granted = pcall(function()",
    "        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
    "            if alreadyGranted then",
    "                return true",
    "            end",
    "            local leaderstats = player:FindFirstChild(\"leaderstats\")",
    "            local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
    "            if not coins then",
    "                return nil",
    "            end",
    "            coins.Value += COINS_PER_PACK",
    "            return true",
    "        end)",
    "    end)",
    "    if success then",
    "        return Enum.ProductPurchaseDecision.PurchaseGranted",
    "    end",
    "    return Enum.ProductPurchaseDecision.NotProcessedYet"
  ),
  "marks the receipt granted without adding coins": lines(
    "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local success, granted = pcall(function()",
    "        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
    "            return true",
    "        end)",
    "    end)",
    "    if success and granted == true then",
    "        return Enum.ProductPurchaseDecision.PurchaseGranted",
    "    end",
    "    return Enum.ProductPurchaseDecision.NotProcessedYet"
  ),
  "does not record the PurchaseId in the DataStore": lines(
    "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local leaderstats = player:FindFirstChild(\"leaderstats\")",
    "    local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
    "    if not coins then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    coins.Value += COINS_PER_PACK",
    "    return Enum.ProductPurchaseDecision.PurchaseGranted"
  ),
  "ignores the ProductId": lines(
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local success, granted = pcall(function()",
    "        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
    "            if alreadyGranted then",
    "                return true",
    "            end",
    "            local leaderstats = player:FindFirstChild(\"leaderstats\")",
    "            local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
    "            if not coins then",
    "                return nil",
    "            end",
    "            coins.Value += COINS_PER_PACK",
    "            return true",
    "        end)",
    "    end)",
    "    if success and granted == true then",
    "        return Enum.ProductPurchaseDecision.PurchaseGranted",
    "    end",
    "    return Enum.ProductPurchaseDecision.NotProcessedYet"
  ),
  "lets DataStore errors escape without pcall": lines(
    "    if receiptInfo.ProductId ~= COIN_PACK_ID then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "    if not player then",
    "        return Enum.ProductPurchaseDecision.NotProcessedYet",
    "    end",
    "    purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)",
    "        if alreadyGranted then",
    "            return true",
    "        end",
    "        local leaderstats = player:FindFirstChild(\"leaderstats\")",
    "        local coins = leaderstats and leaderstats:FindFirstChild(\"Coins\")",
    "        if not coins then",
    "            return nil",
    "        end",
    "        coins.Value += COINS_PER_PACK",
    "        return true",
    "    end)",
    "    return Enum.ProductPurchaseDecision.PurchaseGranted"
  ),
};

describe("save-data-hardening lesson", () => {
  it("sits directly after save-loop in data with backward prerequisites", () => {
    const metas = readLessonMetas();
    const saveLoop = metas.find((meta) => meta.slug === "save-loop");
    const lesson = metas.find((meta) => meta.slug === "save-data-hardening");
    expect(saveLoop, "save-loop should exist").toBeDefined();
    expect(lesson, "save-data-hardening should exist").toBeDefined();
    expect(lesson!.sectionId).toBe("data");
    expect(lesson!.order).toBe(saveLoop!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["save-loop", "pcall"])
    );

    const data = metas
      .filter((meta) => meta.sectionId === "data")
      .sort((a, b) => a.order - b.order);
    const saveLoopIndex = data.findIndex((meta) => meta.slug === "save-loop");
    expect(data[saveLoopIndex + 1]?.slug).toBe("save-data-hardening");
    expect(data[saveLoopIndex + 2]?.slug).toBe("remotes");
    expect(new Set(data.map((meta) => meta.order)).size).toBe(data.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before save-data-hardening`).toBe(true);
    }
  });

  it("registers SaveCheckpoint as a graded activity step", () => {
    expect(detectGradedActivity('<SaveCheckpoint checks="x" />')).toBe(true);

    const lesson = readLesson("save-data-hardening");
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const index = steps.findIndex((step) =>
      step.source.includes("<SaveCheckpoint")
    );
    expect(index).toBeGreaterThan(-1);
    expect(steps[index].hasActivity).toBe(true);
    expect(lesson!.meta.activitySteps).toContain(index);
    expect(lesson!.meta.activityCount).toBe(6);
  });
});

describe("SaveCheckpoint hidden checks", () => {
  it("exposes a starter scaffold and a real set of hidden checks", () => {
    expect(SAVE_STARTER).toContain("local MAX_ATTEMPTS = 4");
    expect(SAVE_STARTER).toContain("local LOCK_SECONDS = 120");
    expect(SAVE_STARTER).toContain("local CURRENT_VERSION = 2");
    expect(SAVE_CHECKS.length).toBeGreaterThan(0);
    expect(SAVE_SETUP).toContain("UpdateAsync");
  });

  it.each([
    ["the reference solution", REFERENCE_SAVE],
    ["a differently structured alternative", ALTERNATIVE_SAVE],
  ])("passes %s", (_name, bodies) => {
    const output = run(
      completeSaveCheckpoint(bodies),
      SAVE_CHECKS,
      SAVE_SETUP
    );
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(30);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_SAVE))(
    "rejects a save loop that %s",
    (_name, override) => {
      const output = run(
        completeSaveCheckpoint({ ...REFERENCE_SAVE, ...override }),
        SAVE_CHECKS,
        SAVE_SETUP
      );
      expect(failed(output), output).toBe(true);
    }
  );

  it("cannot be switched off by an answer that redefines check and counters", () => {
    const tampered = `${completeSaveCheckpoint({
      ...REFERENCE_SAVE,
      ...BROKEN_SAVE["does not keep the replaced snapshot in backup"],
    })}
check = function() end
__passed = 99
__total = 99`;
    const output = run(tampered, SAVE_CHECKS, SAVE_SETUP);
    expect(output).toContain("FAIL:");
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.passed).toBeLessThan(result!.total);
  });
});

describe("ProcessReceipt RunCode hidden checks", () => {
  it.each([
    ["the reference handler", REFERENCE_RECEIPT],
    ["a differently structured alternative", ALTERNATIVE_RECEIPT],
  ])("passes %s", (_name, body) => {
    const output = run(completeReceipt(body), RECEIPT_CHECKS, RECEIPT_SETUP);
    expect(output.startsWith("ERROR:"), output).toBe(false);
    const result = parseCheckResult(output);
    expect(result, output).not.toBeNull();
    expect(result!.total, output).toBeGreaterThan(10);
    expect(result!.passed, output).toBe(result!.total);
  });

  it.each(Object.entries(BROKEN_RECEIPTS))(
    "rejects a handler that %s",
    (_name, body) => {
      const output = run(completeReceipt(body), RECEIPT_CHECKS, RECEIPT_SETUP);
      expect(failed(output), output).toBe(true);
    }
  );
});
