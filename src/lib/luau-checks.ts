"use client";

/**
 * Hidden-test harness shared by the runtime-graded activities (RunCode and the
 * checks mode of WriteCode). The learner's code runs inside a wrapper that
 * captures print output (into `__log` for assertions) and exposes a `check`
 * helper; a final marker line reports `passed/total` for grading.
 */

export const RESULT_MARKER = "__LUAU_RESULT__";

export interface CheckSummary {
  passed: number;
  total: number;
}

/**
 * Builds the full script: harness prelude, optional setup, user code, then a
 * fresh check harness and the hidden checks, then a marker line with the pass
 * count. `setupCode` runs before the learner's answer, so a snippet can use
 * the starter context. The hidden check and counters are declared again after
 * the answer, so an answer that assigns to `check`, `__passed` or `__total`
 * only changes the earlier bindings. The builtins the harness needs are
 * captured before the answer runs, and the result marker is concatenated
 * without `tostring`, so an answer that replaces `tostring`, `select` or
 * `table` cannot change the pass count or the captured print output.
 */
export function buildChecksScript(
  userCode: string,
  checks: string,
  setupCode = ""
): string {
  const checkHarness = [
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
    ...checkHarness,
    "print = function(...)",
    "    local parts = {}",
    '    for i = 1, __select("#", ...) do',
    "        __insert(parts, __toString(__select(i, ...)))",
    "    end",
    "    local line = __concat(parts, \"\\t\")",
    "    __insert(__log, line)",
    "    __realPrint(line)",
    "end",
    "",
    ...(setupCode ? [setupCode, ""] : []),
    userCode,
    "",
    ...checkHarness,
    checks,
    `__realPrint("${RESULT_MARKER} " .. __passed .. "/" .. __total)`,
  ].join("\n");
}

/** Extracts the final pass/total line, or null when the run didn't finish. */
export function parseCheckResult(output: string): CheckSummary | null {
  const lines = output.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i]
      .trim()
      .match(new RegExp(`^${RESULT_MARKER} (\\d+)/(\\d+)$`));
    if (match) {
      return { passed: Number(match[1]), total: Number(match[2]) };
    }
  }
  return null;
}

/** Removes marker line(s) so the learner sees only their own output. */
export function stripResultMarker(output: string): string {
  return output
    .split("\n")
    .filter((line) => !line.trim().startsWith(RESULT_MARKER))
    .join("\n")
    .trim();
}
