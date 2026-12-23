#!/usr/bin/env node
/**
 * Offline check that every QA-only reference solution in solutions.js passes
 * the lesson's real hidden checks in the same Luau harness the app uses.
 * Run: node scripts/qa/verify-solutions.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(import.meta.url);

vm.runInThisContext(readFileSync(path.join(import.meta.dirname, "solutions.js"), "utf8"));
const SOLUTIONS = globalThis.__QA_SOLUTIONS;

const createLuau = require(path.join(ROOT, "public", "luau", "luau.js"));
const Module = await createLuau({
  locateFile: (file) => path.join(ROOT, "public", "luau", file),
});
const execute = Module.cwrap("executeScript", "string", ["string"]);

const MARKER = "__LUAU_RESULT__";
function buildChecksScript(userCode, checks, setupCode = "") {
  const harness = [
    "local __passed = 0",
    "local __total = 0",
    "local function check(condition, message)",
    "    __total += 1",
    "    if condition then",
    "        __passed += 1",
    "    else",
    '        __realPrint("FAIL: " .. message)',
    "    end",
    "end",
  ];
  return [
    "local __realPrint = print",
    "local __toString = tostring",
    "local __select = select",
    "local __insert = table.insert",
    "local __concat = table.concat",
    "local __log = {}",
    ...harness,
    "print = function(...)",
    "    local parts = {}",
    '    for i = 1, __select("#", ...) do',
    "        __insert(parts, __toString(__select(i, ...)))",
    "    end",
    '    local line = __concat(parts, "\\t")',
    "    __insert(__log, line)",
    "    __realPrint(line)",
    "end",
    "",
    ...(setupCode ? [setupCode, ""] : []),
    userCode,
    "",
    ...harness,
    checks,
    `__realPrint("${MARKER} " .. __passed .. "/" .. __total)`,
  ].join("\n");
}

function source(slug) {
  return readFileSync(path.join(ROOT, "content", "lessons", `${slug}.mdx`), "utf8").replace(/^\uFEFF/, "");
}
function extractProp(block, name) {
  let at = block.indexOf(name + "=");
  if (at === -1) return null;
  let start = at + name.length + 1;
  if (block[start] === "{") start++;
  const open = block[start];
  if (open === "`") {
    const end = block.indexOf("`}", start + 1);
    return end === -1 ? null : block.slice(start + 1, end);
  }
  if (open === "'" || open === '"') {
    const re = new RegExp(`${open}[\\s\\S]*?${open}(?=\\s*(?:\\r?\\n|$))`, "g");
    re.lastIndex = start;
    const m = re.exec(block);
    return m ? m[0].slice(1, -1) : null;
  }
  return null;
}
function blockFrom(slug, tag, marker) {
  const src = source(slug);
  const at = src.indexOf(marker);
  if (at === -1) throw new Error(`${slug}: marker not found: ${marker}`);
  const start = src.lastIndexOf(`<${tag}`, at);
  const end = src.indexOf("\n/>", at);
  return src.slice(start, end + 3);
}

const CASES = [
  ["shop-checkpoint", "BuildCheckpoint", "Build the complete shop purchase flow", "checkpoint"],
  ["save-data-hardening", "SaveCheckpoint", "Harden the save loop: add a retry helper", "checkpoint"],
  ["save-data-hardening", "RunCode", "Complete processReceipt so it grants", "runCode"],
  ["collection-service", "RunCode", "Complete addCoin, removeCoin, and watchCoins", "runCode"],
  ["client-performance", "RunCode", "Make the loop rebuild the label string", "runCode"],
  ["custom-movement", "RunCode", "Write canDash so it returns true", "runCode"],
  ["function-returns", "RunCode", "A player has 30 coins and an item costs 10", "runCode"],
  ["functions", "RunCode", "Define a function named cheer", "runCode"],
  ["funnel-analysis", "RunCode", "Write report(stages, counts)", "runCode"],
  ["refactoring", "RunCode", "The damage math from the sword fight", "runCode"],
  ["typed-luau", "RunCode", "Complete safeDouble so a number is doubled", "runCode"],
  ["testing-fundamentals", "RunCode", "Working in the editor, first write at least three", "runCode"],
];

function solutionCode(slug, kind, starter, cfg) {
  if (kind === "checkpoint") {
    if (cfg?.checkpoint) return cfg.checkpoint;
    if (cfg?.checkpointTodos) {
      let code = starter;
      for (const [marker, body] of Object.entries(cfg.checkpointTodos)) {
        if (!code.includes(marker)) throw new Error(`${slug}: missing marker ${marker}`);
        code = code.replace(marker, body);
      }
      return code;
    }
  } else {
    if (cfg?.runCode) return cfg.runCode;
    if (cfg?.runCodeTodo) {
      if (!starter.includes(cfg.runCodeTodo.marker)) throw new Error(`${slug}: missing marker`);
      return starter.replace(cfg.runCodeTodo.marker, cfg.runCodeTodo.body);
    }
    if (cfg?.runCodeTodos) {
      let code = starter;
      for (const [marker, body] of Object.entries(cfg.runCodeTodos)) {
        if (!code.includes(marker)) throw new Error(`${slug}: missing marker ${marker}`);
        code = code.replace(marker, body);
      }
      return code;
    }
  }
  throw new Error(`${slug}: no ${kind} solution`);
}

let failures = 0;
for (const [slug, tag, marker, kind] of CASES) {
  const block = blockFrom(slug, tag, marker);
  const starter = extractProp(block, "starterCode") ?? "";
  const checks = extractProp(block, "checks") ?? "";
  const setup = extractProp(block, "checkSetup") ?? "";
  const cfg = SOLUTIONS[slug];
  try {
    const code = solutionCode(slug, kind, starter, cfg);
    const output = execute(buildChecksScript(code, checks, setup));
    const lines = output.trim().split(/\r?\n/);
    const markerLine = lines.filter((l) => l.trim().startsWith(MARKER)).pop() ?? "";
    const m = markerLine.trim().match(/^__LUAU_RESULT__ (\d+)\/(\d+)$/);
    const ok = m && m[1] === m[2] && Number(m[2]) > 0;
    console.log(`${ok ? "PASS" : "FAIL"} ${slug} (${kind}) ${m ? `${m[1]}/${m[2]}` : output.slice(-120)}`);
    if (!ok) {
      failures++;
      console.log(output.split(/\r?\n/).filter((l) => l.includes("FAIL") || l.includes("ERROR")).slice(0, 5).join("\n"));
    }
  } catch (error) {
    failures++;
    console.log(`ERROR ${slug} (${kind}): ${error.message}`);
  }
}
if (failures > 0) process.exit(1);
console.log(`All ${CASES.length} QA solutions pass their hidden checks.`);
