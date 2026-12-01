/** Where the spareto collectors remember what they asked: JSONL files under artifacts/ (the Mac worker, default) or the
 *  table enrichment_source_attempts (a headless ECS task whose /app is read-only, #1567). */
import {resolve} from 'node:path';
import type {Pool} from 'pg';

export type CheckpointMode='db'|'file';
/** `open`: pending/not_found/review jobs; `partial`: spareto's own partial re-collection; `image-fill`: photo search for partial jobs. */
export type AttemptScope='open'|'partial'|'image-fill';

/** ENRICHMENT_CHECKPOINT=db|file (default file). */
export function checkpointMode(env:Record<string,string|undefined>=process.env):CheckpointMode{
 const mode=env.ENRICHMENT_CHECKPOINT||'file';
 if(mode!=='db'&&mode!=='file')throw Error('ENRICHMENT_CHECKPOINT must be db or file');
 return mode;
}

/** Directory of one collector's local files (images, and the checkpoint in file mode). ENRICHMENT_WORK_DIR is the parent
 *  shared by every collector (/tmp/enrichment in a container); default artifacts/<name>. */
export const workDir=(name:string,env:Record<string,string|undefined>=process.env)=>env.ENRICHMENT_WORK_DIR?resolve(env.ENRICHMENT_WORK_DIR,name):resolve('artifacts',name);

/** How long a `found` attempt on a still-open job counts as tried: a found attempt whose job is still open means the
 *  write failed, so it is asked again after a week. */
export const FOUND_RETRY_DAYS=7;

const scopes:Record<AttemptScope,{queue:string;jobs:string;always:string}>={
 open:{queue:"a.queue IS DISTINCT FROM 'partial'",jobs:"j.status IN ('pending','not_found','review')",always:"a.outcome IN ('not_found','error')"},
 partial:{queue:"a.queue='partial'",jobs:"j.status='partial'",always:"a.outcome IN ('not_found','error')"},
 'image-fill':{queue:"a.queue='partial'",jobs:"j.status='partial'",always:"a.outcome IN ('found','not_found')"},
};

/** Supplier items spareto already asked, from enrichment_source_attempts: the database-mode counterpart of the JSONL
 *  checkpoint. A blocked attempt never counts (the item was not answered). A recent `found` attempt counts too (open and
 *  partial scopes); with `retry` only that one stays tried, so items spareto did not find or failed on are asked again. */
export async function triedFromAttempts(pool:Pick<Pool,'query'>,scope:AttemptScope,retry=false):Promise<Set<string>>{
 const {queue,jobs,always}=scopes[scope],recentFound=`a.outcome='found' AND a.attempted_at>now()-interval '${FOUND_RETRY_DAYS} days'`;
 const outcome=retry?recentFound:scope==='image-fill'?always:`(${always} OR ${recentFound})`;
 const {rows}=await pool.query<{id:string}>(`SELECT DISTINCT a.supplier_item_id::text AS id FROM enrichment_source_attempts a
  JOIN product_enrichment_jobs j ON j.supplier_item_id=a.supplier_item_id WHERE a.source='spareto' AND ${queue} AND ${jobs} AND ${outcome}`);
 return new Set(rows.map(row=>row.id));
}

/** Time of spareto's latest `blocked` attempt (any queue); null when it was never blocked. */
export async function latestBlockedAt(pool:Pick<Pool,'query'>):Promise<Date|null>{
 const {rows}=await pool.query<{at:Date|null}>("SELECT max(attempted_at) AS at FROM enrichment_source_attempts WHERE source='spareto' AND outcome='blocked'");
 return rows[0].at;
}
