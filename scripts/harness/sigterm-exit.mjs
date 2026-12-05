// Usage: npm run harness:sigterm -- --port N [--build] [--phase start|pages] [--env-file <file>] [--settle-ms 2000]
//   [--max-ms 5000] [--deadline-ms 240000] [--db-grace-ms 15000]
// SIGTERM exit check (#1734): starts `next start` on its own port with the storefront warm-up on, sends SIGTERM while
// the warm-up runs and measures how long the process takes to exit. Pass: exit code 143 within --max-ms, and no database
// statement of this server (application_name getirbakim-sigterm-<pid>) still active --db-grace-ms after the exit.
//   --phase start  SIGTERM once the log says "Storefront warm-up: started" (the first page requests are in flight)
//   --phase pages  SIGTERM once the log says "Storefront warm-up: requesting <n> pages" (page workers are running)
// The database comes from DATABASE_URL: the shell, else --env-file (default .env.development.local, written by
// `npm run db:tunnel:dev -- --write-env`; open the tunnel first). Exit 0 pass, 1 fail, 2 bad usage / port 3000 / busy port.
// The server's process group is always killed at the end, on this script's own signals and at --deadline-ms (the deadline
// starts after --build; the marker wait itself is bounded at 180 s).
// A symlinked node_modules (worktrees) cannot be built by Turbopack (docs/harness/README.md): --webpack is used then.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import pg from "pg";

const argv = process.argv.slice(2);
const flag = (name) => (argv.includes(name) ? (argv.splice(argv.indexOf(name), 1), true) : false);
const value = (name) => {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv.splice(index, 2)[1];
};
const fail = (message) => (console.error(message), process.exit(2));
const build = flag("--build");
const portArg = value("--port"), phase = value("--phase") ?? "pages", envFile = value("--env-file");
const settleMs = Number(value("--settle-ms") ?? 2000), maxMs = Number(value("--max-ms") ?? 5000);
const deadlineMs = Number(value("--deadline-ms") ?? 240_000), dbGraceMs = Number(value("--db-grace-ms") ?? 15000);
const port = Number(portArg);
if (argv.length) fail(`Unknown argument: ${argv[0]}`);
if (!Number.isInteger(port) || port < 1) fail("--port is required");
if (port === 3000) fail("Port 3000 is the dev server: pick another port.");
if (!["start", "pages"].includes(phase)) fail("--phase must be start or pages");
if (![settleMs, maxMs, deadlineMs, dbGraceMs].every((n) => Number.isFinite(n) && n >= 0)) fail("Invalid --settle-ms / --max-ms / --deadline-ms / --db-grace-ms");

const fileEnv = (() => {
  const file = envFile ?? ".env.development.local";
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
})();
const databaseUrl = process.env.DATABASE_URL ?? fileEnv.DATABASE_URL;
if (!databaseUrl) fail("No DATABASE_URL: open the dev tunnel and pass --env-file (npm run db:tunnel:dev -- --write-env <file>).");

const marker = phase === "start" ? /Storefront warm-up: started/ : /Storefront warm-up: requesting \d+ pages/;
const appName = `getirbakim-sigterm-${process.pid}`;
const env = {
  ...process.env, ...fileEnv, DATABASE_URL: databaseUrl, PGAPPNAME: appName, PORT: String(port), NODE_ENV: "production",
  BUILD_VERSION: "sigterm-check", STOREFRONT_WARMUP: "1", ENRICHMENT_LINK_SYNC_INTERVAL_MS: "0", MEMORY_LOG_INTERVAL_MS: "0",
};
const next = ["node_modules/next/dist/bin/next"];
const webpack = lstatSync("node_modules").isSymbolicLink();
let server;
const stop = () => { if (server?.pid) try { process.kill(-server.pid, "SIGKILL"); } catch { /* already gone */ } server = undefined; };
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => (stop(), process.exit(130)));
let deadline;
const armDeadline = () => { deadline = setTimeout(() => { console.error(`Deadline of ${deadlineMs} ms reached: killing the server.`); stop(); process.exit(1); }, deadlineMs); };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const listening = () => new Promise((resolve) => {
  const socket = net.connect({ port, host: "127.0.0.1" });
  socket.once("connect", () => (socket.destroy(), resolve(true)));
  socket.once("error", () => resolve(false));
});

async function activeSessions() {
  const client = new pg.Client({ connectionString: databaseUrl, application_name: "getirbakim-sigterm-check" });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT pid, left(query, 80) AS query FROM pg_stat_activity WHERE application_name = $1 AND state = 'active'", [appName]);
    return rows;
  } finally {
    await client.end();
  }
}

async function main() {
  if (await listening()) fail(`Port ${port} is already in use: pick another with --port.`);
  if (build) {
    if (webpack) console.error("node_modules is a symlink: building with --webpack (Turbopack cannot).");
    const result = spawnSync("node", [...next, "build", ...(webpack ? ["--webpack"] : [])], { env, stdio: ["ignore", "inherit", "inherit"] });
    if (result.status !== 0) { console.error("next build failed"); return 1; }
  } else if (!existsSync(".next/BUILD_ID")) fail("No production build: run with --build first.");
  armDeadline();
  const logDir = mkdtempSync(join(tmpdir(), "sigterm-start-")), logFile = join(logDir, "start.log"), log = openSync(logFile, "w");
  server = spawn("node", [...next, "start", "-p", String(port)], { env, detached: true, stdio: ["ignore", log, log] });
  closeSync(log);
  const pid = server.pid;
  let exit;
  const exited = new Promise((resolve) => server.once("exit", (code, signal) => { exit = { code, signal, at: Date.now() }; resolve(); }));
  const tail = () => readFileSync(logFile, "utf8");
  const wait = async (until, what, limitMs) => {
    for (const started = Date.now(); Date.now() - started < limitMs; await sleep(250)) {
      if (exit) { console.error(`next start exited early (${exit.code ?? exit.signal}) before ${what}:\n${tail().slice(-1500)}`); return false; }
      if (await until()) return true;
    }
    console.error(`Timed out waiting for ${what}:\n${tail().slice(-1500)}`);
    return false;
  };
  if (!(await wait(() => fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false), "/api/health", 60_000))) return 1;
  if (!(await wait(() => marker.test(tail()), `the log line ${marker}`, 180_000))) return 1;
  await sleep(settleMs);
  if (exit) { console.error("Server exited before SIGTERM."); return 1; }

  const sentAt = Date.now();
  process.kill(pid, "SIGTERM");
  let timer;
  const timedOut = await Promise.race([exited.then(() => false), new Promise((resolve) => { timer = setTimeout(() => resolve(true), Math.max(maxMs, 1) * 4); })]);
  clearTimeout(timer);
  if (timedOut) {
    console.error(`Still running ${Math.max(maxMs, 1) * 4} ms after SIGTERM. Open sockets:`);
    try { console.error(execFileSync("lsof", ["-nP", "-a", "-p", String(pid), "-iTCP"], { encoding: "utf8" })); } catch (error) { console.error(String(error.stdout ?? error)); }
    return 1;
  }
  const ms = exit.at - sentAt;
  console.log(`phase=${phase} exit code=${exit.code ?? exit.signal} after ${ms} ms (max ${maxMs} ms)`);
  let ok = exit.code === 143 && ms <= maxMs;
  if (!ok) console.error(`Expected code 143 within ${maxMs} ms.`);
  if (await listening()) { console.error(`Port ${port} still accepts connections after the exit.`); ok = false; }

  await sleep(dbGraceMs);
  const rows = await activeSessions();
  console.log(`active database sessions of ${appName} ${dbGraceMs} ms after the exit: ${rows.length}`);
  for (const row of rows) console.error(`  pid ${row.pid}: ${row.query}`);
  if (rows.length) ok = false;
  rmSync(logDir, { recursive: true, force: true });
  return ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} finally {
  clearTimeout(deadline);
  stop();
}
