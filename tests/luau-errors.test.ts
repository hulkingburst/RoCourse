import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import es from "@/i18n/messages/es.json";
import { readLessonMetas } from "@/lib/lesson-content";
import {
  LUAU_ERROR_RULES,
  matchLuauError,
  type LuauErrorId,
} from "@/lib/luau-errors";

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

/** Runs a snippet in the real sandbox and returns its raw error, or null. */
function runError(code: string): string | null {
  if (!execute) throw new Error("The Luau sandbox did not start");
  const output = execute(code);
  return output.startsWith("ERROR:") ? output.slice(6) : null;
}

const CASES: {
  id: LuauErrorId;
  lessonSlug: string;
  message: string;
}[] = [
  {
    id: "indexNil",
    lessonSlug: "common-errors",
    message: "lesson:2: attempt to index nil with 'Health'",
  },
  {
    id: "callNil",
    lessonSlug: "functions",
    message: "lesson:2: attempt to call a nil value",
  },
  {
    id: "unknownGlobal",
    lessonSlug: "variables",
    message: "lesson:1: Unknown global 'missingGlobal'",
  },
  {
    id: "stringArithmetic",
    lessonSlug: "common-errors",
    message: "lesson:1: attempt to perform arithmetic (add) on string and number",
  },
  {
    id: "compareTypes",
    lessonSlug: "types",
    message: "lesson:1: attempt to compare string < number",
  },
  {
    id: "argumentCount",
    lessonSlug: "functions",
    message: "lesson:1: missing argument #1 to 'abs' (number expected)",
  },
];

describe("matchLuauError table", () => {
  it.each(CASES)("matches $id and links to $lessonSlug", ({ id, lessonSlug, message }) => {
    expect(matchLuauError(message)).toEqual({ id, lessonSlug });
  });

  it("returns null for unknown messages instead of guessing", () => {
    for (const message of [
      "Execution timed out. This usually means your code has an infinite loop.",
      "The code runner couldn't start. Check your connection and try again.",
      "lesson:1: boom",
      "lesson:1: Expected identifier when parsing expression, got <eof>",
      "lesson:2: attempt to perform arithmetic (add) on nil and number",
      "lesson:1: invalid argument #1 to 'abs' (number expected, got string)",
      "lesson:1: attempt to concatenate string with table",
      "lesson:1: attempt to call a number value",
      "",
    ]) {
      expect(matchLuauError(message), message).toBeNull();
    }
    expect(matchLuauError(null)).toBeNull();
    expect(matchLuauError(undefined)).toBeNull();
  });

  it("links every rule to a real existing lesson", () => {
    const slugs = new Set(readLessonMetas().map((meta) => meta.slug));
    for (const rule of LUAU_ERROR_RULES) {
      expect(slugs.has(rule.lessonSlug), rule.lessonSlug).toBe(true);
    }
  });

  it("has copy for every case in both locales with key parity", () => {
    const enHelp = (en as { errorHelp: Record<string, unknown> }).errorHelp;
    const esHelp = (es as { errorHelp: Record<string, unknown> }).errorHelp;
    expect(Object.keys(esHelp).sort()).toEqual(Object.keys(enHelp).sort());
    for (const key of ["whatItMeans", "nextCheck"]) {
      expect(typeof enHelp[key], `en ${key}`).toBe("string");
      expect(typeof esHelp[key], `es ${key}`).toBe("string");
      expect((enHelp[key] as string).length).toBeGreaterThan(0);
      expect((esHelp[key] as string).length).toBeGreaterThan(0);
    }
    for (const rule of LUAU_ERROR_RULES) {
      const enCase = enHelp[rule.id] as Record<string, unknown>;
      const esCase = esHelp[rule.id] as Record<string, unknown>;
      expect(Object.keys(esCase).sort(), rule.id).toEqual(
        Object.keys(enCase).sort()
      );
      for (const field of ["cause", "next", "lesson"]) {
        expect(typeof enCase[field], `en ${rule.id}.${field}`).toBe("string");
        expect(typeof esCase[field], `es ${rule.id}.${field}`).toBe("string");
        expect((enCase[field] as string).length, `en ${rule.id}.${field}`).toBeGreaterThan(0);
        expect((esCase[field] as string).length, `es ${rule.id}.${field}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("real sandbox error shapes", () => {
  it("matches the raw errors the browser runner produces today", () => {
    const cases: { expected: LuauErrorId; code: string }[] = [
      { expected: "indexNil", code: "local x = nil\nprint(x.Health)" },
      { expected: "callNil", code: "local f = nil\nf()" },
      { expected: "stringArithmetic", code: 'local s = "ten"\nprint(s + 1)' },
      { expected: "compareTypes", code: 'print("5" < 5)' },
      { expected: "argumentCount", code: "print(math.abs())" },
    ];
    for (const { expected, code } of cases) {
      const error = runError(code);
      expect(error, code).not.toBeNull();
      expect(matchLuauError(error), `${code}: ${error}`).toEqual({
        id: expected,
        lessonSlug:
          CASES.find((item) => item.id === expected)!.lessonSlug,
      });
    }
  });

  it("reads an undefined global as nil and surfaces it as a call or index error", () => {
    expect(runError("print(missingGlobal)")).toBeNull();
    const call = runError("missingGlobal()");
    expect(call).toContain("attempt to call a nil value");
    expect(matchLuauError(call)?.id).toBe("callNil");
    const index = runError("print(missingGlobal.Name)");
    expect(index).toContain("attempt to index nil with 'Name'");
    expect(matchLuauError(index)?.id).toBe("indexNil");
    // Roblox's own message uses the capitalised "Unknown global" shape.
    expect(matchLuauError("Workspace.Script:1: Unknown global 'missingGlobal'")).toEqual({
      id: "unknownGlobal",
      lessonSlug: "variables",
    });
  });
});
