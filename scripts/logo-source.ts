// Downloads a logo source for the logo scripts (scripts/vehicle-logos.ts, logos:reencode -- svg).
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Wikimedia rate-limits bursts: space requests out and honour Retry-After on 429.
export async function downloadLogoSource(url: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    await pause(3000);
    const response = await fetch(url, { headers: { "User-Agent": "getirbakim-logo-import/1.0 (https://getirbakim.com)" } });
    if (response.status === 429) { await pause((Number(response.headers.get("retry-after")) || 15) * 1000); continue; }
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
  throw Error("HTTP 429");
}
