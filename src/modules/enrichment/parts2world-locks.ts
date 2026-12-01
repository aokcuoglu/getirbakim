// Advisory-lock names of a parts2world run. The site's rate limit is per egress IP, so runs on the same IP exclude
// each other while a run through the egress proxy (its own IP) may go beside a direct one (#946). `vps2` is the egress
// host's second IPv4 (#1547).
export type Parts2WorldEgress='direct'|'proxy'|'vps2';
const lockSuffix=(egress:Parts2WorldEgress)=>egress==='direct'?'':':'+egress;
export function parts2worldLockNames(egress:Parts2WorldEgress){
 const suffix=lockSuffix(egress);
 return {run:'parts2world-collect'+suffix,source:'parts2world-source'+suffix};
}
/** Locks of a catalog crawl or vehicle sync (#1507) on one egress lane: its own run lock, plus the name of the collect
 *  worker's source lock, which the crawl only probes (never holds) to slow down beside a running collect. */
export function parts2worldCrawlLockNames(egress:Parts2WorldEgress){
 const suffix=lockSuffix(egress);
 return {run:'parts2world-crawl'+suffix,collectSource:parts2worldLockNames(egress).source};
}

/** Crawl lane: `vps` = the crawler runs on the egress host itself (no proxy hop, same IP as the proxy lane), so it shares
 *  that lane's lock and label; `vps2` = on the same host, bound to its second IPv4 (P2W_LOCAL_ADDRESS, #1547), with its
 *  own lock and label. */
export type Parts2WorldCrawlLane='direct'|'proxy'|'vps'|'vps2';
export const crawlLaneEgress=(lane:Parts2WorldCrawlLane):Parts2WorldEgress=>lane==='direct'?'direct':lane==='vps2'?'vps2':'proxy';
