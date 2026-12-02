/** Where the spareto collectors remember what they asked: JSONL files under artifacts/ (a worker with a persistent disk, default) or the
 *  table enrichment_source_attempts (a headless ECS task whose /app is read-only, #1567). */
import {appendFile,mkdir,rm,writeFile} from 'node:fs/promises';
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

/** Database mode writes only transient images, and a container's /app is read-only: without an explicit work directory
 *  the first image would fail and be recorded as an error attempt. Fails at startup instead. */
export function assertWorkDirForDb(env:Record<string,string|undefined>=process.env){
 if(checkpointMode(env)==='db'&&!env.ENRICHMENT_WORK_DIR)throw Error('ENRICHMENT_CHECKPOINT=db needs ENRICHMENT_WORK_DIR (a writable directory, e.g. /tmp/enrichment)');
}

/** One JSONL checkpoint line; database mode writes none (what was asked lives in enrichment_source_attempts). */
export async function appendCheckpoint(mode:CheckpointMode,file:string,entry:object){
 if(mode==='db')return;
 await mkdir(resolve(file,'..'),{recursive:true});
 await appendFile(file,JSON.stringify({...entry,at:new Date().toISOString()})+'\n');
}

/** Writes a downloaded photo to `<directory>/<id>.bin` and returns its path. */
export async function stageImage(directory:string,id:string,bytes:Buffer){
 await mkdir(directory,{recursive:true});
 const file=resolve(directory,`${id}.bin`);
 await writeFile(file,bytes);
 return file;
}

/** Deletes a staged photo once it is no longer needed: database mode with ENRICHMENT_KEEP_IMAGES=0 (file mode keeps
 *  collected packages' images for the next flush). */
export async function discardImage(mode:CheckpointMode,keepImages:boolean,file?:string){
 if(mode==='db'&&!keepImages&&file)await rm(file,{force:true});
}

/** How long a `found` attempt on a still-open job counts as tried: a found attempt whose job is still open means the
 *  write failed, so it is asked again after a week. */
export const FOUND_RETRY_DAYS=7;

// `always`: outcomes that stay tried; `recent`: the one outcome that stays tried for FOUND_RETRY_DAYS. image-fill keeps a
// photo search's `error` for a week too (a deterministically failing item must not be searched every hour).
const scopes:Record<AttemptScope,{queue:string;jobs:string;always:string;recent:string}>={
 open:{queue:"a.queue IS DISTINCT FROM 'partial'",jobs:"j.status IN ('pending','not_found','review')",always:"a.outcome IN ('not_found','error')",recent:'found'},
 partial:{queue:"a.queue='partial'",jobs:"j.status='partial'",always:"a.outcome IN ('not_found','error')",recent:'found'},
 'image-fill':{queue:"a.queue='partial'",jobs:"j.status='partial'",always:"a.outcome IN ('found','not_found')",recent:'error'},
};

/** Supplier items spareto already asked, from enrichment_source_attempts: the database-mode counterpart of the JSONL
 *  checkpoint. A blocked attempt never counts (the item was not answered). A recent `found` attempt counts too (open and
 *  partial scopes); with `retry` only that one stays tried, so items spareto did not find or failed on are asked again. */
export async function triedFromAttempts(pool:Pick<Pool,'query'>,scope:AttemptScope,retry=false):Promise<Set<string>>{
 const {queue,jobs,always,recent}=scopes[scope],within=`a.attempted_at>now()-interval '${FOUND_RETRY_DAYS} days'`;
 const outcome=retry?`a.outcome='found' AND ${within}`:`(${always} OR a.outcome='${recent}' AND ${within})`;
 const {rows}=await pool.query<{id:string}>(`SELECT DISTINCT a.supplier_item_id::text AS id FROM enrichment_source_attempts a
  JOIN product_enrichment_jobs j ON j.supplier_item_id=a.supplier_item_id WHERE a.source='spareto' AND ${queue} AND ${jobs} AND ${outcome}`);
 return new Set(rows.map(row=>row.id));
}

/** Time of spareto's latest `blocked` attempt (any queue); null when it was never blocked. */
export async function latestBlockedAt(pool:Pick<Pool,'query'>):Promise<Date|null>{
 const {rows}=await pool.query<{at:Date|null}>("SELECT max(attempted_at) AS at FROM enrichment_source_attempts WHERE source='spareto' AND outcome='blocked'");
 return rows[0].at;
}
