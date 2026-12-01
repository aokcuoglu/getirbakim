// Preload for CLI tests: every fetch answers like a Cloudflare block, so a collector run never reaches the real site.
globalThis.fetch = async () => new Response("blocked", { status: 403 });
