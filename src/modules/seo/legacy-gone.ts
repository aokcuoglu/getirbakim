// Addresses of a previous site on this domain that Search Console still lists as 404 / soft 404 / 5xx (#1939):
// /tr/..., /en/... (language prefixes) and /part/<id>. None of them is a route of this app (scripts/test-legacy-gone.ts
// checks the route roots), and nothing here will ever replace them, so the proxy answers 410 Gone. Single-segment
// English slugs (/mirror, /dashboard) are not matched: they get the ordinary 404 and may collide with future pages.
const legacyGonePattern = /^\/(?:(?:tr|en)(?:\/.*)?|part\/\d+\/?)$/;

export function legacyGone(pathname: string): boolean {
  return legacyGonePattern.test(pathname);
}

export const legacyGoneBody = "410 Gone: bu adres artık yok.\n";
