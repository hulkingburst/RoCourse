import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(import.meta.url);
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
function extractProp(block, name) {
  const at = block.indexOf(name + "=");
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
function extractExpr(block, prop) {
  const at = block.indexOf(prop + "={");
  if (at === -1) return null;
  let i = at + prop.length + 2;
  const start = i;
  let depth = 1;
  let quote = null;
  for (; i < block.length && depth > 0; i++) {
    const ch = block[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  const expr = block.slice(start, i - 1);
  return new Function("return (" + expr + ")")();
}
function writeCodeAnswer(answer, hasChecks) {
  if (typeof answer === "string") return answer;
  if (!Array.isArray(answer)) return String(answer);
  if (answer.length === 0) return "";
  if (Array.isArray(answer[0])) return answer[0].map(String).join("\n");
  const lines = answer.map(String);
  if (lines.length === 1) return lines[0];
  const looksLikeLines =
    /\bend\s*$/.test(lines[lines.length - 1]) ||
    /\bdo\s*$/.test(lines[0]) ||
    /\bfunction\s*\(/.test(lines[0]) ||
    /=\s*function\s*\(/.test(lines[0]);
  if (looksLikeLines) return lines.join("\n");
  return hasChecks || !looksLikeLines ? lines[0] : lines.join("\n");
}
const dir = path.join(ROOT, "content", "lessons");
let total = 0;
let failures = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".mdx"))) {
  const src = readFileSync(path.join(dir, file), "utf8");
  const blocks = src.match(/<WriteCode[\s\S]*?\/>/g) || [];
  for (const block of blocks) {
    if (!block.includes("checks=")) continue;
    total++;
    const answer = extractExpr(block, "answer");
    const code = writeCodeAnswer(answer, true);
    const checks = extractProp(block, "checks") || "";
    const setup = extractProp(block, "checkSetup") || "";
    const output = execute(buildChecksScript(code, checks, setup));
    const lines = output.trim().split(/\r?\n/);
    const marker = lines.filter((l) => l.trim().startsWith(MARKER)).pop() || "";
    const m = marker.trim().match(/^__LUAU_RESULT__ (\d+)\/(\d+)$/);
    const ok = m && m[1] === m[2] && Number(m[2]) > 0;
    console.log(`${ok ? "PASS" : "FAIL"} ${file} ${m ? `${m[1]}/${m[2]}` : ""}`);
    if (!ok) {
      failures++;
      console.log("  answer:", JSON.stringify(answer).slice(0, 180));
      console.log("  code:", code.slice(0, 240).replace(/\n/g, "\\n"));
      console.log(output.split(/\r?\n/).filter((l) => l.includes("FAIL") || l.includes("ERROR")).slice(0, 5).join("\n"));
    }
  }
}
console.log(`${total} checked WriteCode activities, ${failures} failed`);
if (failures) process.exit(1);
