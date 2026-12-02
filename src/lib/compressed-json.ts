// JSON for the CloudFront-cached routes. It no longer encodes anything itself: Next 16.4 strips Content-Encoding and
// Content-Length from Route Handler responses (send-response.js FORBIDDEN_HEADERS), so a body encoded here would be
// gzipped again by Next's own compressor and reach the client corrupt (#1603). Next gzips the plain body (#453), and
// `Vary: Accept-Encoding` keeps the cached copies apart. `request` stays so callers do not change.
export function compressedJson(_request: Request, body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { ...init.headers, "Content-Type": "application/json; charset=utf-8", Vary: "Accept-Encoding" },
  });
}
