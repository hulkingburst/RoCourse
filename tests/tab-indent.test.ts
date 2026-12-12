import { describe, expect, it } from "vitest";
import { applyInsert, applyNewline } from "@/lib/tab-indent";

describe("applyInsert", () => {
  it("inserts a symbol at the caret", () => {
    const result = applyInsert("print()", 6, 6, "x");
    expect(result.value).toBe("print(x)");
    expect(result.start).toBe(7);
    expect(result.end).toBe(7);
  });

  it("wraps a selection and keeps it selected inside the pair", () => {
    const result = applyInsert('print(name)', 6, 10, "{", "}");
    expect(result.value).toBe("print({name})");
    expect(result.start).toBe(7);
    expect(result.end).toBe(11);
  });

  it("wraps a selection in quotes", () => {
    const result = applyInsert('print(text)', 6, 10, '"', '"');
    expect(result.value).toBe('print("text")');
    expect(result.start).toBe(7);
    expect(result.end).toBe(11);
  });

  it("inserts an empty pair and puts the caret between it", () => {
    const result = applyInsert("x = ", 4, 4, "(", ")");
    expect(result.value).toBe("x = ()");
    expect(result.start).toBe(5);
    expect(result.end).toBe(5);
  });

  it("replaces a selection with a lone symbol", () => {
    const result = applyInsert("abc", 1, 2, "=");
    expect(result.value).toBe("a=c");
    expect(result.start).toBe(2);
  });
});

describe("applyNewline", () => {
  it("keeps the indentation of the line being typed on", () => {
    const value = "    local x = 1";
    const result = applyNewline(value, value.length, value.length);
    expect(result.value).toBe("    local x = 1\n    ");
    expect(result.start).toBe(value.length + 5);
  });

  it("starts at column 0 on an unindented line", () => {
    const result = applyNewline("end", 3, 3);
    expect(result.value).toBe("end\n");
    expect(result.start).toBe(4);
  });
});
