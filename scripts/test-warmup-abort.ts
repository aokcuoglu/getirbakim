import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { shutdownSignal } from "../src/lib/shutdown";
import { requestPages, serverReady, warmGet } from "../src/modules/store/warmup-pages";
import { warmSitemaps } from "../src/modules/seo/sitemap-warmup";

const state = globalThis as typeof globalThis & { __shutdown?: AbortController };

test("shutdownSignal aborts on SIGTERM, is one signal across calls, and re-raises only when nobody else listens", () => {
  delete state.__shutdown;
  const target = new EventEmitter();
  const signal = shutdownSignal(target);
  assert.equal(shutdownSignal(target), signal);
  assert.equal(signal.aborted, false);
  const kills: unknown[][] = [];
  const kill = process.kill;
  process.kill = ((...args: unknown[]) => (kills.push(args), true)) as typeof process.kill;
  try {
    target.on("SIGTERM", () => {});
    target.emit("SIGTERM");
    assert.equal(signal.aborted, true);
    assert.equal(kills.length, 0);

    delete state.__shutdown;
    const bare = new EventEmitter();
    shutdownSignal(bare);
    bare.emit("SIGINT");
    assert.deepEqual(kills, [[process.pid, "SIGINT"]]);
  } finally {
    process.kill = kill;
    delete state.__shutdown;
  }
});

test("requestPages starts nothing after an abort and does not count aborts as failures", async () => {
  const controller = new AbortController();
  let calls = 0;
  const get = () => new Promise<Response>((_resolve, reject) => {
    calls++;
    controller.signal.addEventListener("abort", () => reject(new Error("aborted")));
  });
  const pending = requestPages(["/a", "/b", "/c", "/d"], get, { concurrency: 2, signal: controller.signal });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls, 2);
  controller.abort();
  assert.deepEqual(await pending, { requested: 2, failed: 0 });
  assert.equal(calls, 2);
});

test("an abort frees a server that never answers: close() completes within a second", async () => {
  const server = http.createServer(() => {});
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const controller = new AbortController();
  const pending = requestPages(["/a", "/b"], warmGet(origin, 60_000, controller.signal), { concurrency: 2, signal: controller.signal });
  await new Promise(resolve => setTimeout(resolve, 50));
  const started = Date.now();
  const closed = new Promise<void>(resolve => server.close(() => resolve()));
  controller.abort();
  await pending;
  await closed;
  assert.ok(Date.now() - started < 1000);
});

test("serverReady returns false at once when aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  const started = Date.now();
  assert.equal(await serverReady(async () => new Response("", { status: 503 }), { signal: controller.signal, pauseMs: 5_000 }), false);
  const later = new AbortController();
  const waiting = serverReady(async () => new Response("", { status: 503 }), { signal: later.signal, pauseMs: 5_000 });
  setTimeout(() => later.abort(), 20);
  assert.equal(await waiting, false);
  assert.ok(Date.now() - started < 1000);
});

test("warmSitemaps requests no further file once aborted", async () => {
  const controller = new AbortController();
  const asked: string[] = [];
  const fakeFetch = (async (url: string | URL | Request) => {
    asked.push(String(url));
    controller.abort();
    return new Response("", { status: 200 });
  }) as typeof fetch;
  await warmSitemaps("http://x", { fetch: fakeFetch, signal: controller.signal });
  assert.equal(asked.length, 1);
});
