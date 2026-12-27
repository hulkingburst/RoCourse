import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    // Deliberately no `groupBy`, like the Neon SQL layer on Cloudflare.
    feedbackTicket: {
      findMany: mocks.findMany,
      count: mocks.count,
    },
  },
}));

import { neonDb } from "@/lib/db/neon";
import {
  getFeedbackBadgeStats,
  getFeedbackResolvedCount,
} from "@/lib/feedback-resolved";

const MODEL_METHODS = [
  "aggregate",
  "count",
  "create",
  "deleteMany",
  "findFirst",
  "findMany",
  "findUnique",
  "update",
  "updateMany",
  "upsert",
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getFeedbackBadgeStats", () => {
  it("counts resolved and open tickets with findMany only", async () => {
    mocks.findMany.mockResolvedValue([
      { state: "closed" },
      { state: "closed" },
      { state: "open" },
    ]);

    await expect(getFeedbackBadgeStats("u1")).resolves.toEqual({
      resolved: 2,
      pending: 1,
    });
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { userId: "u1" },
      select: { state: true },
    });
  });

  it("returns zeros when the learner has no tickets", async () => {
    mocks.findMany.mockResolvedValue([]);

    await expect(getFeedbackBadgeStats("u1")).resolves.toEqual({
      resolved: 0,
      pending: 0,
    });
  });

  it("ignores states other than open and closed", async () => {
    mocks.findMany.mockResolvedValue([
      { state: "closed" },
      { state: "unknown" },
    ]);

    await expect(getFeedbackBadgeStats("u1")).resolves.toEqual({
      resolved: 1,
      pending: 0,
    });
  });

  it("keeps getFeedbackResolvedCount on count", async () => {
    mocks.count.mockResolvedValue(3);

    await expect(getFeedbackResolvedCount("u1")).resolves.toBe(3);
    expect(mocks.count).toHaveBeenCalledWith({
      where: { userId: "u1", state: "closed" },
    });
  });
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

describe("Neon SQL shim method coverage", () => {
  it("gives every model exactly the implemented methods", () => {
    for (const [model, api] of Object.entries(neonDb)) {
      if (model === "$queryRaw") {
        expect(typeof api, "$queryRaw").toBe("function");
        continue;
      }
      const record = api as unknown as Record<string, unknown>;
      expect(Object.keys(record).sort(), model).toEqual([...MODEL_METHODS].sort());
      for (const method of MODEL_METHODS) {
        expect(typeof record[method], `${model}.${method}`).toBe("function");
      }
      expect("groupBy" in record, `${model}.groupBy must stay absent`).toBe(false);
    }
  });

  it("implements every prisma call in src", () => {
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const models = neonDb as unknown as Record<string, Record<string, unknown> | undefined>;
    const missing: string[] = [];
    const checked: string[] = [];

    for (const file of sourceFiles(root)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/\bprisma\s*\.\s*([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
        const [, model, method] = match;
        checked.push(`prisma.${model}.${method}`);
        const api = models[model];
        if (!api || typeof api !== "object") {
          missing.push(`prisma.${model}.${method} (no model ${model} in neonDb)`);
        } else if (typeof api[method] !== "function") {
          missing.push(`prisma.${model}.${method}`);
        }
      }
      for (const match of text.matchAll(/\bprisma\s*\.\s*(\$[A-Za-z_]\w*)/g)) {
        const [, method] = match;
        checked.push(`prisma.${method}`);
        if (typeof (neonDb as unknown as Record<string, unknown>)[method] !== "function") {
          missing.push(`prisma.${method}`);
        }
      }
    }

    expect(checked.length).toBeGreaterThan(0);
    expect([...new Set(missing)]).toEqual([]);
  });
});
