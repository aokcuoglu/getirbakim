import { isLoadShed } from "@/lib/db-errors";

const lastLogged = new Map<string, number>();

/**
 * A read a page can do without (#1487): when it fails the page renders with `fallback` instead of a 500, which the edge
 * would keep for a minute. `rethrow` hears the error first, so framework control-flow errors (Next's bailout from
 * `connection()`, `unstable_rethrow`) still propagate. A shed read is silent; any other failure is logged once a minute per label.
 */
export async function degradedRead<T>(label: string, read: () => Promise<T>, fallback: T, rethrow: (error: unknown) => void = () => {}): Promise<T> {
  try {
    return await read();
  } catch (error) {
    rethrow(error);
    if (isLoadShed(error)) return fallback;
    const now = Date.now();
    const last = lastLogged.get(label);
    if (last === undefined || now - last >= 60_000) {
      lastLogged.set(label, now);
      console.error(`Degraded read failed; rendering without it: ${label}`, error);
    }
    return fallback;
  }
}
