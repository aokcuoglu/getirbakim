import { feedImageDenylist } from "./feed-image-denylist";

/**
 * Images the Merchant Center feed must not carry (#1670): watermarked or promotional pictures a source adds. The rule
 * is feed-only: the store, its cards and its product pages keep showing them. A row whose image is excluded falls back
 * to its next image (the admin's uploads in position order, then the automatic one unless hidden); a row left with none
 * stays out of the feed as `noImage` (merchant-feed.server.ts, getFeedProductImages).
 *
 * Entries are added only after the Merchant Center export is analysed (#1670): classify the rejected images by
 * `product_media_objects.source_url` host/path prefix and by sha256, then list them here, reviewed and tested like the
 * placeholder list (src/modules/enrichment/placeholder-images.ts). Keep both lists sorted.
 *
 * Host rules match the media's stored `source_url`, which for an admin upload is the admin product page
 * (storeProductImageBytes), so a host rule never hits an upload unless the same bytes were imported from a source first
 * (the first source_url of a sha256 is kept); use a sha256 entry to exclude an upload.
 */
export type FeedImageRules = {
  /** `host` matches exactly or as a dot-suffix (`cdn.example.com` for `example.com`); `pathPrefix` narrows it. */
  sources: readonly { host: string; pathPrefix?: string; note: string }[];
  sha256: readonly { sha256: string; note: string }[];
};

// Hash list from the first Merchant Center export (feed-image-denylist.ts); no host rules (the overlays are not per source).
export const feedImageRules: FeedImageRules = { sources: [], sha256: feedImageDenylist };

export const feedRulesActive = (rules: FeedImageRules) => rules.sources.length + rules.sha256.length > 0;

// One Set per rules object, built on first use (the list is ~500 long and checked per media).
const hashSets = new WeakMap<FeedImageRules, ReadonlySet<string>>();
function hashSet(rules: FeedImageRules): ReadonlySet<string> {
  let set = hashSets.get(rules);
  if (!set) { set = new Set(rules.sha256.map(rule => rule.sha256)); hashSets.set(rules, set); }
  return set;
}

/** True when the media (its stored source and content hash) is excluded by the rules. An unparsable source is not matched by host. */
export function feedImageExcluded(media: { sourceUrl: string | null; sha256: string }, rules: FeedImageRules = feedImageRules): boolean {
  if (hashSet(rules).has(media.sha256)) return true;
  if (!rules.sources.length || !media.sourceUrl) return false;
  let url: URL;
  try { url = new URL(media.sourceUrl); } catch { return false; }
  const host = url.hostname.toLowerCase();
  return rules.sources.some(rule => {
    const ruleHost = rule.host.toLowerCase();
    return (host === ruleHost || host.endsWith(`.${ruleHost}`)) && (!rule.pathPrefix || url.pathname.startsWith(rule.pathPrefix));
  });
}
