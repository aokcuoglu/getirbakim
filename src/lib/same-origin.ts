/** Whether a browser request's Origin header names this site: one of the request's hosts or the configured site origin. */
export function sameOriginRequest(input: { origin: string | null; hosts: string[]; siteOrigin: string }) {
  let origin: URL | null = null;
  try { origin = input.origin ? new URL(input.origin) : null; } catch { origin = null; }
  return Boolean(origin && (input.hosts.includes(origin.host) || origin.origin === input.siteOrigin));
}
