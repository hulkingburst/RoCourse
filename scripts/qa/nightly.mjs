#!/usr/bin/env node
/**
 * Nightly QA run script (local only).
 *
 * Always runs, in order:
 *   1. Local-only database guard (refuses anything but 127.0.0.1:55432/rocourse_qa).
 *   2. Fresh local QA database (drop + create + Prisma migrations).
 *   3. Restart the local dev server on localhost:3217 (fresh code, no stale cache).
 *   4. Recreate qa-nightly@local.test through the app's normal sign-up path,
 *      sign in with the password, and prove the account starts at zero
 *      (0 lessons, 0 XP, no reviews, no badges, no certificate).
 *   5. Offline reference-solution preflight + expose the browser driver files
 *      in public/qa-tmp for the Freebuff browser pass.
 *
 * Any failure stops the run with exit code 1. The course pass must not start
 * unless steps 1-5 all succeed.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { ROOT, loadLocalQaEnv } from "./local-guard.mjs";

const PORT = process.env.QA_PORT || "3217";
const BASE = `http://localhost:${PORT}`;
const LOG_DIR = path.join(process.env.QA_PG_HOME || "C:/dev/rocourse-qa", "logs");
const DEV_LOG = path.join(LOG_DIR, "dev.log");

const fail = (message) => {
  console.error(`[qa-nightly] STOP: ${message}`);
  process.exit(1);
};

function runNode(script, args = []) {
  const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "qa", script), ...args], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) fail(`${script} failed to start: ${result.error.message}`);
  if (result.status !== 0) fail(`${script} exited with code ${result.status}. The pass must not run.`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function serverAnswers() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${BASE}/lessons`, { cache: "no-store", signal: controller.signal });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

function stopPortListener() {
  if (process.platform !== "win32") return;
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `(Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`,
    ],
    { encoding: "utf8" }
  );
  const pid = Number(String(result.stdout || "").trim());
  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid);
      console.log(`[qa-nightly] stopped old dev server on port ${PORT} (pid ${pid})`);
    } catch {
      // already gone
    }
  }
}

async function restartDevServer() {
  stopPortListener();
  for (let i = 0; i < 20 && (await serverAnswers()); i += 1) await sleep(250);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFd = fs.openSync(DEV_LOG, "w");
  const child = spawn(
    process.execPath,
    [path.join(ROOT, "scripts", "qa", "start-dev.mjs"), String(PORT)],
    {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      windowsHide: true,
    }
  );
  child.unref();
  fs.closeSync(logFd);
  console.log(`[qa-nightly] starting dev server on ${BASE} (log ${DEV_LOG})`);
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await serverAnswers()) {
      console.log(`[qa-nightly] dev server is up on ${BASE}`);
      return;
    }
    await sleep(1000);
  }
  let tail = "";
  try {
    tail = fs.readFileSync(DEV_LOG, "utf8").slice(-1200);
  } catch {
    // ignore
  }
  fail(`dev server did not answer ${BASE}/lessons within 120s.\n${tail}`);
}

async function main() {
  try {
    const { url } = loadLocalQaEnv();
    console.log(`[qa-nightly] guard OK: local QA database ${url}`);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  console.log("[qa-nightly] 1/5 fresh local QA database (migrations only)");
  runNode("manage-db.mjs", ["reset"]);

  console.log("[qa-nightly] 2/5 restart local dev server");
  await restartDevServer();

  console.log("[qa-nightly] 3/5 delete old QA account and create it through app sign-up");
  runNode("fresh-account.mjs");

  console.log("[qa-nightly] 4/5 offline solution preflight");
  runNode("verify-solutions.mjs");
  runNode("verify-writecode.mjs");

  console.log("[qa-nightly] 5/5 expose browser driver files in public/qa-tmp");
  const tmpDir = path.join(ROOT, "public", "qa-tmp");
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  for (const file of ["solutions.js", "browser-pass.js"]) {
    fs.copyFileSync(path.join(ROOT, "scripts", "qa", file), path.join(tmpDir, file));
  }

  console.log(
    [
      "[qa-nightly] READY for the browser pass.",
      `[qa-nightly] Open a Freebuff incognito tab at ${BASE}/lessons, clear localStorage/sessionStorage, and inject:`,
      "  (async () => {",
      "    const s = await (await fetch('/qa-tmp/solutions.js', { cache: 'no-store' })).text(); (0, eval)(s);",
      "    const b = await (await fetch('/qa-tmp/browser-pass.js', { cache: 'no-store' })).text(); (0, eval)(b);",
      "    return await __qa.init();",
      "  })()",
      "[qa-nightly] Then run __qa.start(), poll __qa.status() until running=false, run __qa.startFinish(), poll until finishing=false and end is present, read __qa.report(), and remove public/qa-tmp.",
    ].join("\n")
  );
}

try {
  await main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
