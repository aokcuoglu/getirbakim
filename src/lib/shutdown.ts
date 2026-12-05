// The process-wide shutdown signal (#1734): aborts on the first SIGTERM or SIGINT. Next's own handler (start-server.js)
// drains connections and exits; long background work (the storefront warm-up) watches this signal so a self-request of
// its own does not keep that drain waiting. On globalThis, not in this module: Next bundles instrumentation.ts apart from
// the route handlers, so each bundle has its own copy of this module. It never exits the process itself.
type Target = { once(signal: string, listener: () => void): unknown; listenerCount(signal: string): number };
const state = globalThis as typeof globalThis & { __shutdown?: AbortController };
const signals = ["SIGTERM", "SIGINT"] as const;

export function shutdownSignal(target: Target = process): AbortSignal {
  if (state.__shutdown) return state.__shutdown.signal;
  const controller = (state.__shutdown = new AbortController());
  for (const name of signals) {
    target.once(name, () => {
      controller.abort();
      // A once-listener removes the default exit: when nobody else handles the signal, give it back.
      if (target.listenerCount(name) === 0) process.kill(process.pid, name);
    });
  }
  return controller.signal;
}
