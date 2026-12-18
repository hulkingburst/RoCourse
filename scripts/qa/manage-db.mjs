#!/usr/bin/env node
/**
 * Local-only QA Postgres manager for the nightly RoCourse QA pass.
 *
 * Uses the portable PostgreSQL install under C:\dev\rocourse-qa\pgsql
 * (override with QA_PG_HOME). It never reads DATABASE_URL from .env/.env.local,
 * so it cannot touch the production Neon database.
 *
 * Commands:
 *   init    create the local cluster if it does not exist
 *   start   start the local cluster on 127.0.0.1:55432
 *   stop    stop the local cluster
 *   reset   guard local URL, start, drop + recreate the QA database, apply Prisma migrations
 *   size    print the QA database size
 *   status  print server status
 *
 * `reset` also refuses to run unless .env.qa (and any shell DATABASE_URL)
 * point at the local QA database on 127.0.0.1:55432. It no longer seeds the QA
 * account: scripts/qa/fresh-account.mjs creates it through the app sign-up.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadLocalQaEnv } from "./local-guard.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const PG_HOME = process.env.QA_PG_HOME || "C:/dev/rocourse-qa";
const PG_BIN = path.join(PG_HOME, "pgsql", "bin");
const DATA_DIR = path.join(PG_HOME, "pgdata");
const LOG_DIR = path.join(PG_HOME, "logs");
const PORT = process.env.QA_PG_PORT || "55432";
const DB_NAME = "rocourse_qa";
const DB_USER = "postgres";

const exe = (name) => (process.platform === "win32" ? `${name}.exe` : name);
const pgBin = (name) => path.join(PG_BIN, exe(name));

function run(name, args, options = {}) {
  const result = spawnSync(pgBin(name), args, {
    cwd: ROOT,
    stdio: options.ignore ? "ignore" : options.capture ? "pipe" : "inherit",
    encoding: "utf8",
    env: options.env ?? process.env,
    timeout: options.timeout,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFail) {
    if (options.capture) {
      process.stderr.write(result.stdout ?? "");
      process.stderr.write(result.stderr ?? "");
    }
    throw new Error(`${name} exited with code ${result.status}`);
  }
  return result;
}

function isInitialized() {
  return fs.existsSync(path.join(DATA_DIR, "PG_VERSION"));
}

function isRunning() {
  if (!isInitialized()) return false;
  const result = run("pg_ctl", ["-D", DATA_DIR, "status"], {
    capture: true,
    allowFail: true,
  });
  return result.status === 0;
}

function init() {
  if (isInitialized()) {
    console.log(`[qa-db] cluster already initialized at ${DATA_DIR}`);
    return;
  }
  if (!fs.existsSync(pgBin("initdb"))) {
    console.error(`[qa-db] PostgreSQL binaries not found at ${PG_BIN}`);
    console.error("[qa-db] See docs/nightly-qa.md for the portable install steps.");
    process.exit(1);
  }
  fs.mkdirSync(LOG_DIR, { recursive: true });
  run("initdb", [
    "-D",
    DATA_DIR,
    "-U",
    DB_USER,
    "-A",
    "trust",
    "-E",
    "UTF8",
    "--locale=C",
    "--no-sync",
  ]);
  console.log(`[qa-db] initialized cluster at ${DATA_DIR}`);
}

function start() {
  init();
  if (isRunning()) {
    console.log(`[qa-db] already running on 127.0.0.1:${PORT}`);
    return;
  }
  fs.mkdirSync(LOG_DIR, { recursive: true });
  // stdio "ignore" so the detached postgres child cannot inherit our terminal
  // pipe on Windows (which would keep a calling shell open forever).
  run(
    "pg_ctl",
    [
      "-D",
      DATA_DIR,
      "-l",
      path.join(LOG_DIR, "postgres.log"),
      "-o",
      `-p ${PORT} -c listen_addresses=127.0.0.1`,
      "-w",
      "start",
    ],
    { ignore: true }
  );
  if (!isRunning()) throw new Error("postgres did not start; see logs/postgres.log in QA_PG_HOME");
  console.log(`[qa-db] started on 127.0.0.1:${PORT}`);
}

function stop() {
  if (!isRunning()) {
    console.log("[qa-db] not running");
    return;
  }
  run("pg_ctl", ["-D", DATA_DIR, "-m", "fast", "-w", "stop"], { ignore: true });
  console.log("[qa-db] stopped");
}

function migrate() {
  const prismaCli = path.join(ROOT, "node_modules", "prisma", "build", "index.js");
  if (!fs.existsSync(prismaCli)) {
    throw new Error(`Prisma CLI not found at ${prismaCli}; run npm install first.`);
  }
  const url = `postgresql://${DB_USER}@127.0.0.1:${PORT}/${DB_NAME}`;
  const env = {
    ...process.env,
    DATABASE_URL: url,
    DATABASE_URL_UNPOOLED: url,
  };
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: ROOT,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy exited with code ${result.status}`);
  }
}

function reset() {
  const { url } = loadLocalQaEnv();
  console.log(`[qa-db] local guard OK: ${url}`);
  start();
  const connArgs = ["-h", "127.0.0.1", "-p", PORT, "-U", DB_USER];
  run("dropdb", [...connArgs, "--if-exists", "--force", "--maintenance-db=postgres", DB_NAME]);
  run("createdb", [...connArgs, "-E", "UTF8", "-T", "template0", DB_NAME]);
  console.log(`[qa-db] fresh database ${DB_NAME} created`);
  migrate();
  console.log(
    "[qa-db] migrations applied (no seeded account: scripts/qa/fresh-account.mjs creates it through app sign-up)"
  );
  size();
}

function size() {
  const result = run(
    "psql",
    [
      "-h",
      "127.0.0.1",
      "-p",
      PORT,
      "-U",
      DB_USER,
      "-d",
      DB_NAME,
      "-tAc",
      `SELECT pg_size_pretty(pg_database_size('${DB_NAME}')) || ' (' || pg_database_size('${DB_NAME}') || ' bytes)'`,
    ],
    { capture: true }
  );
  console.log(`[qa-db] ${DB_NAME} size: ${result.stdout.trim()}`);
}

function status() {
  if (!isInitialized()) {
    console.log("[qa-db] not initialized");
    return;
  }
  const running = isRunning();
  console.log(`[qa-db] ${running ? "running" : "stopped"} (${DATA_DIR}, port ${PORT})`);
}

const commands = { init, start, stop, reset, size, status };
const command = process.argv[2] || "status";
if (!commands[command]) {
  console.error("Usage: node scripts/qa/manage-db.mjs <init|start|stop|reset|size|status>");
  process.exit(1);
}
try {
  commands[command]();
} catch (error) {
  console.error(`[qa-db] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
