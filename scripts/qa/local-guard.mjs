/**
 * Local-only guard for the nightly QA reset scripts.
 *
 * The reset may only ever touch the local QA Postgres database:
 *   postgresql://postgres@127.0.0.1:55432/rocourse_qa
 * Anything else (Neon, Vercel, another host, port or database name) is refused.
 */
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");
export const QA_DATABASE_URL = "postgresql://postgres@127.0.0.1:55432/rocourse_qa";
export const QA_HOST = "127.0.0.1";
export const QA_PORT = "55432";
export const QA_DB_NAME = "rocourse_qa";

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function assertLocalQaDatabaseUrl(rawUrl, label = "DATABASE_URL") {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error(`[qa-guard] Refusing to reset: ${label} is missing.`);
  }
  const value = rawUrl.trim();
  if (/neon\.tech|vercel|supabase|render\.com/i.test(value)) {
    throw new Error(
      `[qa-guard] Refusing to reset: ${label} points at a hosted database. Only the local QA database is allowed.`
    );
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`[qa-guard] Refusing to reset: ${label} is not a valid URL.`);
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error(`[qa-guard] Refusing to reset: ${label} is not a Postgres URL.`);
  }
  if (url.hostname !== QA_HOST) {
    throw new Error(
      `[qa-guard] Refusing to reset: ${label} host is "${url.hostname}", not ${QA_HOST}. Only the local QA database is allowed.`
    );
  }
  if (url.port !== QA_PORT) {
    throw new Error(
      `[qa-guard] Refusing to reset: ${label} port is "${url.port || "(default)"}", not ${QA_PORT}. Only the local QA database is allowed.`
    );
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (database !== QA_DB_NAME) {
    throw new Error(
      `[qa-guard] Refusing to reset: ${label} database is "${database}", not ${QA_DB_NAME}. Only the local QA database is allowed.`
    );
  }
  return url;
}

/**
 * Loads `.env.qa` (repo root) and validates the local QA database URL.
 * Returns the parsed env file plus the validated connection string.
 */
export function loadLocalQaEnv() {
  const envFile = path.join(ROOT, ".env.qa");
  if (!fs.existsSync(envFile)) {
    throw new Error(`[qa-guard] Missing ${envFile}. See docs/nightly-qa.md.`);
  }
  const env = parseEnv(fs.readFileSync(envFile, "utf8"));
  const url = process.env.QA_DATABASE_URL ?? env.DATABASE_URL;
  assertLocalQaDatabaseUrl(url, "DATABASE_URL");
  if (env.DATABASE_URL_UNPOOLED) {
    assertLocalQaDatabaseUrl(env.DATABASE_URL_UNPOOLED, "DATABASE_URL_UNPOOLED");
  }
  // A production DATABASE_URL in the shell must never be used for the reset.
  if (process.env.DATABASE_URL) {
    assertLocalQaDatabaseUrl(process.env.DATABASE_URL, "shell DATABASE_URL");
  }
  return { env, url: url.trim(), envFile };
}
