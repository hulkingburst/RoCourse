#!/usr/bin/env node
/**
 * Starts the RoCourse dev server for the nightly QA pass with the local-only
 * environment from .env.qa (repo root, gitignored).
 *
 * It blocks every secret/integration that lives in .env.local from being
 * loaded: setting a key to an empty string makes Next's env loader skip the
 * value in .env.local, and the empty key is dropped before the app sees it.
 * The QA run therefore talks only to the local Postgres database.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const ENV_FILE = path.join(ROOT, ".env.qa");
const PORT = process.env.QA_PORT || process.argv[2] || "3217";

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

if (!fs.existsSync(ENV_FILE)) {
  console.error(`[qa-dev] missing ${ENV_FILE}. See docs/nightly-qa.md.`);
  process.exit(1);
}

const qaEnv = parseEnv(fs.readFileSync(ENV_FILE, "utf8"));
if (!qaEnv.DATABASE_URL || !qaEnv.DATABASE_URL.startsWith("postgresql://postgres@127.0.0.1:")) {
  console.error("[qa-dev] .env.qa must point DATABASE_URL at 127.0.0.1 QA Postgres only.");
  process.exit(1);
}
if (qaEnv.DATABASE_URL.includes("neon.tech")) {
  console.error("[qa-dev] refusing to run: .env.qa points at Neon.");
  process.exit(1);
}

const env = { ...process.env, ...qaEnv, NEXT_TELEMETRY_DISABLED: "1" };

// Block production credentials that .env.local carries. An empty string makes
// Next's loader keep its value from the file out; the app then sees no key.
const BLOCKED = [
  "VERCEL_OIDC_TOKEN",
  "BLOB_READ_WRITE_TOKEN",
  "ELEVENLABS_API_KEY",
  "FEEDBACK_GITHUB_TOKEN",
  "RESOURCES_GITHUB_TOKEN",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "R2_PUBLIC_HOST",
  "FILE_STORAGE",
];
for (const key of BLOCKED) env[key] = "";

console.log(`[qa-dev] starting Next dev on http://127.0.0.1:${PORT} with local QA database`);
console.log(`[qa-dev] DATABASE_URL host: 127.0.0.1 (production credentials blocked)`);

const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
// Bind to loopback only. Next 16.4.x treats an internal next-intl rewrite as
// cross-origin when the server is bound with -H 127.0.0.1 (vercel/next.js
// #94745), so the English locale gets a 307 loop. Binding "localhost" keeps the
// server on loopback and makes the rewrite host match.
const HOST = process.env.QA_HOST || "localhost";
const child = spawn(
  process.execPath,
  [nextBin, "dev", "-H", HOST, "-p", PORT],
  { cwd: ROOT, env, stdio: "inherit" }
);

child.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
