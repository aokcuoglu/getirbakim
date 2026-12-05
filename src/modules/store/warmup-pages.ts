// The request side of the storefront warm-up (#1734), apart from warmup.server.ts so it can be tested without the server.

/** One GET against the server's own origin, bounded by timeoutMs and by the shutdown signal. */
export function warmGet(origin: string, timeoutMs: number, signal: AbortSignal) {
  return (path: string) => fetch(origin + path, {
    headers: { "user-agent": "getirbakim-warmup" }, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), cache: "no-store",
  });
}

/** Waits until the server answers its health check (register() runs before it listens); false once aborted. */
export async function serverReady(get: (path: string) => Promise<Response>, options: { attempts?: number; signal: AbortSignal; pauseMs?: number }) {
  const { attempts = 60, signal, pauseMs = 1_000 } = options;
  for (let attempt = 0; attempt < attempts && !signal.aborted; attempt++) {
    try { if ((await get("/api/health")).ok) return true; } catch {}
    if (signal.aborted) return false;
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
      const timer = setTimeout(done, pauseMs);
      signal.addEventListener("abort", done, { once: true });
    });
  }
  return false;
}

/** Requests the paths with `concurrency` workers; stops starting new ones once aborted (an abort is not a failure). */
export async function requestPages(paths: string[], get: (path: string) => Promise<Response>, options: { concurrency: number; signal: AbortSignal }) {
  const { concurrency, signal } = options;
  let next = 0, requested = 0, failed = 0;
  const worker = async () => {
    while (next < paths.length && !signal.aborted) {
      const path = paths[next++];
      requested++;
      try {
        const response = await get(path);
        await response.arrayBuffer();
        if (!response.ok) failed++;
      } catch { if (!signal.aborted) failed++; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return { requested, failed };
}
