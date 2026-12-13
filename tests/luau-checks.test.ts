import { describe, expect, it } from "vitest";
import {
  buildChecksScript,
  parseCheckResult,
  stripResultMarker,
} from "@/lib/luau-checks";

describe("buildChecksScript", () => {
  it("runs setup before the answer and checks after it", () => {
    const script = buildChecksScript(
      "coins = coins + 1",
      'check(coins == 1, "one coin")',
      "local coins = 0"
    );
    expect(script.indexOf("local coins = 0")).toBeLessThan(
      script.indexOf("coins = coins + 1")
    );
    expect(script.indexOf("coins = coins + 1")).toBeLessThan(
      script.indexOf('check(coins == 1, "one coin")')
    );
  });

  it("leaves the script unchanged when there is no setup", () => {
    const withSetup = buildChecksScript("print(1)", "check(true)", "");
    const withoutSetup = buildChecksScript("print(1)", "check(true)");
    expect(withSetup).toBe(withoutSetup);
  });
});

describe("parseCheckResult", () => {
  it("reads the final pass count", () => {
    expect(parseCheckResult("hi\n__LUAU_RESULT__ 2/3\n")).toEqual({
      passed: 2,
      total: 3,
    });
  });

  it("returns null when the run did not finish", () => {
    expect(parseCheckResult("FAIL: nope")).toBeNull();
  });
});

describe("stripResultMarker", () => {
  it("removes only the marker line", () => {
    expect(stripResultMarker("FAIL: nope\n__LUAU_RESULT__ 0/1\n")).toBe(
      "FAIL: nope"
    );
  });
});
