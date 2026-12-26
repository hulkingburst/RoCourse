import { describe, expect, it } from "vitest";
import { formatStatNumber } from "@/lib/compact-number";

describe("formatStatNumber", () => {
  it("keeps exact digits with grouping below 10,000", () => {
    expect(formatStatNumber(0, "en")).toBe("0");
    expect(formatStatNumber(117, "en")).toBe("117");
    expect(formatStatNumber(1234, "en")).toBe("1,234");
    expect(formatStatNumber(9999, "en")).toBe("9,999");
    // Spanish locale does not group four-digit numbers.
    expect(formatStatNumber(9999, "es")).toBe("9999");
  });

  it("formats large values compactly with k, M and B", () => {
    expect(formatStatNumber(10_000, "en")).toBe("10k");
    expect(formatStatNumber(12_340, "en")).toBe("12.3k");
    expect(formatStatNumber(12_340, "es")).toBe("12,3k");
    expect(formatStatNumber(200_000, "en")).toBe("200k");
    expect(formatStatNumber(200_000, "es")).toBe("200k");
    expect(formatStatNumber(999_000, "en")).toBe("999k");
    expect(formatStatNumber(1_250_000, "en")).toBe("1.3M");
    expect(formatStatNumber(3_000_000_000, "en")).toBe("3B");
  });

  it("formats trillions with T", () => {
    expect(formatStatNumber(1_000_000_000_000, "en")).toBe("1T");
    expect(formatStatNumber(1_250_000_000_000, "en")).toBe("1.3T");
    expect(formatStatNumber(1_250_000_000_000, "es")).toBe("1,3T");
    expect(formatStatNumber(500_000_000_000_000, "en")).toBe("500T");
  });

  it("rolls over to the next unit instead of showing 1000 of a unit", () => {
    expect(formatStatNumber(999_950, "en")).toBe("1M");
    expect(formatStatNumber(999_999_999, "en")).toBe("1B");
    expect(formatStatNumber(999_950_000_000, "en")).toBe("1T");
    expect(formatStatNumber(999_999_999_999, "en")).toBe("1T");
    expect(formatStatNumber(99_950, "en")).toBe("100k");
  });

  it("keeps every possible compact value short enough for a phone card", () => {
    const samples = [
      10_000,
      99_999,
      999_999,
      9_999_999,
      999_999_999,
      999_950_000_000,
      1_000_000_000_000,
      999_000_000_000_000,
    ];
    for (const value of samples) {
      expect(formatStatNumber(value, "en").length).toBeLessThanOrEqual(6);
    }
  });
});
