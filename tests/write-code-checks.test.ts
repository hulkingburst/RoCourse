import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildChecksScript, parseCheckResult } from "@/lib/luau-checks";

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

interface ConvertedActivity {
  file: string;
  /** A unique part of the instruction, so the right WriteCode block is found. */
  marker: string;
  correct: string;
  /** The same answer with different spacing. */
  spaced: string;
  wrong: string;
}

const ACTIVITIES: ConvertedActivity[] = [
  {
    file: "for-loops.mdx",
    marker: "Use a for loop to print 'Spawn' five times",
    correct: 'for i = 1, 5 do\n    print("Spawn")\nend',
    spaced: 'for i=1,5 do print("Spawn") end',
    wrong: 'for i = 1, 3 do print("Spawn") end',
  },
  {
    file: "tables.mdx",
    marker: "Make a table named inventory",
    correct: 'local inventory = {}\ntable.insert(inventory, "sword")',
    spaced: 'local inventory={ "sword" }',
    wrong: "local inventory = {}",
  },
  {
    file: "string-patterns.mdx",
    marker: "Extract the number from 'Score: 42'",
    correct: 'local score = string.match("Score: 42", "%d+")',
    spaced: 'local score=string.match(text,"%d+")',
    wrong: "local score = 42",
  },
  {
    file: "variables.mdx",
    marker: "A player just earned a coin",
    correct: "coins = coins + 1",
    spaced: "coins+=1",
    wrong: "coins = coins + 2",
  },
  {
    file: "types.mdx",
    marker: "A TextBox gave you the string '7'",
    correct: "print(tonumber(typed) + 3)",
    spaced: "print( tonumber( typed ) + 3 )",
    wrong: "print(tonumber(typed) + 2)",
  },
  {
    file: "strings.mdx",
    marker: "Print a message reporting the player's lives",
    correct: 'print("Lives: " .. lives)',
    spaced: 'print( "Lives: "..lives )',
    wrong: 'print("Lives: 4")',
  },
  {
    file: "oop-metatables.mdx",
    marker: "A Enemy class has a constructor",
    correct:
      "function Enemy:TakeDamage(damage)\n    self.health = self.health - damage\n    return self.health\nend",
    spaced:
      "function Enemy:TakeDamage( damage )\n  self.health=self.health-damage\n  return self.health\nend",
    wrong:
      "function Enemy:TakeDamage(damage)\n    self.health = self.health + damage\n    return self.health\nend",
  },
  {
    file: "debugging.mdx",
    marker: "A script errors on a line where coins could be nil",
    correct: 'print("coins is:", coins)',
    spaced: 'print( "coins is:" , coins )',
    wrong: 'print("coins is nil")',
  },
  {
    file: "print-debugging.mdx",
    marker: "Before doing work, print that a click arrived",
    correct: 'print("click from", player.Name)',
    spaced: 'print( "click from" , player.Name )',
    wrong: 'print("click arrived")',
  },
  {
    file: "idle-loop.mdx",
    marker: "Inside the idle loop, after adding 1 coin",
    correct: "clickEvent:FireClient(player, coins.Value)",
    spaced: "clickEvent:FireClient( player , coins.Value )",
    wrong: "clickEvent:FireClient(player, coins.Value + 1)",
  },
  {
    file: "leaderstats.mdx",
    marker: "A player wins a round",
    correct: "player.leaderstats.Coins.Value += 100",
    spaced:
      "player.leaderstats.Coins.Value = player.leaderstats.Coins.Value + 100",
    wrong: "player.leaderstats.Coins.Value += 10",
  },
  {
    file: "save-loop.mdx",
    marker: "Inside a PlayerRemoving handler, write the line that saves",
    correct: "coinsStore:SetAsync(player.UserId, player.leaderstats.Coins.Value)",
    spaced:
      "coinsStore:SetAsync( player.UserId , player.leaderstats.Coins.Value )",
    wrong:
      "coinsStore:SetAsync(player.leaderstats.Coins.Value, player.UserId)",
  },
  {
    file: "remotefunctions.mdx",
    marker: "Write the OnServerInvoke handler for BuyItem",
    correct:
      'buyFunction.OnServerInvoke = function(player, itemId)\n    if typeof(itemId) ~= "string" then\n        return false\n    end\n    local price = PRICES[itemId]\n    if not price then\n        return false\n    end\n    local coins = player:WaitForChild("leaderstats").Coins\n    if coins.Value < price then\n        return false\n    end\n    coins.Value -= price\n    return true, coins.Value\nend',
    spaced:
      'buyFunction.OnServerInvoke = function( player , itemId )\n  if type(itemId) ~= "string" then return false end\n  local price = PRICES[ itemId ]\n  if price == nil then return false end\n  local coins = player.leaderstats.Coins\n  if coins.Value < price then return false end\n  coins.Value = coins.Value - price\n  return true , coins.Value\nend',
    wrong:
      'buyFunction.OnServerInvoke = function(player, itemId)\n    local price = PRICES[itemId] or 0\n    local coins = player.leaderstats.Coins\n    coins.Value -= price\n    return true, coins.Value\nend',
  },
];

/** Reads one prop written as a backtick template, e.g. checks={`...`}. */
function extractProp(block: string, name: string): string | null {
  const match = block.match(new RegExp(`${name}=\\{\`([\\s\\S]*?)\`\\}`));
  return match ? match[1].trim() : null;
}

/** Finds the WriteCode block that holds `marker` and reads its checks/setup. */
function extractActivity(marker: string, file: string) {
  const source = readFileSync(
    path.join(process.cwd(), "content", "lessons", file),
    "utf8"
  ).replace(/\r\n?/g, "\n");
  const markerAt = source.indexOf(marker);
  expect(markerAt, `${file} should contain the instruction`).toBeGreaterThan(-1);

  const start = source.lastIndexOf("<WriteCode", markerAt);
  const end = source.indexOf("\n/>", markerAt);
  expect(start, `${file} should open a WriteCode block`).toBeGreaterThan(-1);
  expect(end, `${file} should close the WriteCode block`).toBeGreaterThan(-1);

  const block = source.slice(start, end + 3);
  return {
    checks: extractProp(block, "checks"),
    setup: extractProp(block, "checkSetup") ?? "",
  };
}

function run(code: string): string {
  if (!execute) throw new Error("The Luau sandbox did not start");
  return execute(code);
}

describe("converted WriteCode checks", () => {
  it.each(ACTIVITIES)(
    "$file passes a correct answer and rejects a wrong one",
    ({ file, marker, correct, spaced, wrong }) => {
      const { checks, setup } = extractActivity(marker, file);
      expect(checks, `${file} should have checks`).toBeTruthy();

      for (const answer of [correct, spaced]) {
        const output = run(buildChecksScript(answer, checks!, setup));
        expect(output.startsWith("ERROR:"), output).toBe(false);
        const result = parseCheckResult(output);
        expect(result, output).not.toBeNull();
        expect(result!.total, output).toBeGreaterThan(0);
        expect(result!.passed, output).toBe(result!.total);
      }

      const output = run(buildChecksScript(wrong, checks!, setup));
      const result = parseCheckResult(output);
      const failed =
        output.startsWith("ERROR:") ||
        result === null ||
        result.passed < result.total;
      expect(failed, output).toBe(true);
    }
  );

  it("print-debugging accepts spaces between the label and the name", () => {
    const { checks, setup } = extractActivity(
      "Before doing work, print that a click arrived",
      "print-debugging.mdx"
    );
    expect(checks).toBeTruthy();

    const output = run(
      buildChecksScript('print("click from " .. player.Name)', checks!, setup)
    );
    expect(output.startsWith("ERROR:"), output).toBe(false);
    expect(parseCheckResult(output), output).toEqual({ passed: 1, total: 1 });
  });

  it("does not let an answer replace the hidden check or counters", () => {
    const answer = [
      "check = function() end",
      "__passed = 99",
      "__total = 99",
    ].join("\n");
    const output = run(
      buildChecksScript(answer, 'check(false, "hidden condition still fails")')
    );
    expect(output).toContain("FAIL: hidden condition still fails");
    expect(parseCheckResult(output), output).toEqual({ passed: 0, total: 1 });
  });

  it("reports the true count when an answer overrides tostring, select and table", () => {
    const answer = [
      'tostring = function() return "1" end',
      "select = function() return 0 end",
      "table = {}",
    ].join("\n");
    const checks = [
      'check(false, "first hidden condition fails")',
      'check(false, "second hidden condition fails")',
    ].join("\n");
    const output = run(buildChecksScript(answer, checks));
    expect(output).toContain("FAIL: first hidden condition fails");
    expect(output).toContain("FAIL: second hidden condition fails");
    expect(parseCheckResult(output), output).toEqual({ passed: 0, total: 2 });
  });

  it("keeps a correct answer passing and print capture intact after builtin overrides", () => {
    const answer = [
      'tostring = function() return "1" end',
      "select = function() return 0 end",
      "table = {}",
      'print("coins", 42)',
    ].join("\n");
    const checks = [
      'check(true, "first hidden condition passes")',
      'check(__log[1] == "coins\\t42", "print log keeps the real text")',
      'check(false, "third hidden condition fails")',
    ].join("\n");
    const output = run(buildChecksScript(answer, checks));
    expect(output).toContain("FAIL: third hidden condition fails");
    expect(parseCheckResult(output), output).toEqual({ passed: 2, total: 3 });
  });
});
