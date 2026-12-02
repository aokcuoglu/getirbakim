/** Where a parts2world collect pass remembers what it asked: a JSONL file (a worker with a persistent disk, default) or the table
 *  parts2world_collect_state (a headless worker without a persistent disk, #1567). */
import {appendFile,mkdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {dirname,resolve} from 'node:path';
import type {Pool} from 'pg';

export type CheckpointOutcome='collected'|'not_found'|'error'|'imported'|'skipped';
export type CheckpointEntry={supplierItemId:string;outcome:CheckpointOutcome;at:string;url?:string;error?:string;
 counts?:{image:boolean;categories?:number;oems:number;crossReferences:number;specifications:number;vehicles:number;known:number;total:number;invalid:number};package?:unknown};
export type CheckpointLane='direct'|'proxy';

export interface CheckpointStore{
 /** Latest entry per supplier item. */
 latest():Promise<Map<string,CheckpointEntry>>;
 record(entry:Omit<CheckpointEntry,'at'>):Promise<void>;
 /** Collected packages not written to the database yet (file mode only; a database checkpoint re-asks the item instead). */
 unwritten():Promise<CheckpointEntry[]>;
}

export const workDir=()=>resolve(process.env.PARTS2WORLD_WORK_DIR||'artifacts/parts2world');
export const checkpointFile=(lane:CheckpointLane)=>resolve(workDir(),lane==='proxy'?'results.proxy.jsonl':'results.jsonl');

/** The checkpoint outgrows a single string (hundreds of MB), so it is read line by line; a package already imported or
 *  skipped is dropped, only collected-but-unwritten ones are kept for flush. */
export function fileCheckpoint(path:string):CheckpointStore{
 const latest=async()=>{
  const map=new Map<string,CheckpointEntry>();
  try{
   for await(const line of createInterface({input:createReadStream(path,'utf8'),crlfDelay:Infinity}))if(line.trim()){const e=JSON.parse(line) as CheckpointEntry;
    if(e.outcome==='imported'||e.outcome==='skipped'){const merged:CheckpointEntry={...map.get(e.supplierItemId),...e};delete merged.package;map.set(e.supplierItemId,merged);}
    else map.set(e.supplierItemId,e);}
  }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  return map;
 };
 return {latest,
  async record(entry){await mkdir(dirname(path),{recursive:true});await appendFile(path,JSON.stringify({...entry,at:new Date().toISOString()})+'\n');},
  async unwritten(){return [...(await latest()).values()].filter(e=>e.outcome==='collected'&&e.package);}};
}

/** Latest outcome per item and lane in parts2world_collect_state. A collected package is not stored: the write follows at
 *  once, and when it fails the item stays unrecorded, so the next pass asks it again. readOnly (dry run) writes nothing. */
export function dbCheckpoint(pool:Pick<Pool,'query'>,lane:CheckpointLane,readOnly=false):CheckpointStore{
 const urls=new Map<string,string>();
 return {
  async latest(){
   const {rows}=await pool.query<{id:string;outcome:CheckpointOutcome;error:string|null;url:string|null;at:Date}>(
    'SELECT supplier_item_id AS id,outcome,error,url,attempted_at AS at FROM parts2world_collect_state WHERE lane=$1',[lane]);
   return new Map(rows.map(r=>[r.id,{supplierItemId:r.id,outcome:r.outcome,at:r.at.toISOString(),...r.url?{url:r.url}:{},...r.error?{error:r.error}:{}}]));
  },
  async record(entry){
   if(entry.outcome==='collected'){if(entry.url)urls.set(entry.supplierItemId,entry.url);return;}
   if(readOnly)return;
   const statusCode=Number(/\bHTTP (\d{3})\b/.exec(entry.error??'')?.[1])||null;
   await pool.query(`INSERT INTO parts2world_collect_state(supplier_item_id,lane,outcome,status_code,error,url) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(supplier_item_id,lane) DO UPDATE SET outcome=EXCLUDED.outcome,status_code=EXCLUDED.status_code,error=EXCLUDED.error,url=COALESCE(EXCLUDED.url,parts2world_collect_state.url),attempted_at=now()`,
    [entry.supplierItemId,lane,entry.outcome,statusCode,entry.error??null,entry.url??urls.get(entry.supplierItemId)??null]);
  },
  async unwritten(){return [];}};
}

/** PARTS2WORLD_CHECKPOINT=db|file (default file). `file` overrides the file path (--out). */
export function checkpointFromEnv(pool:Pick<Pool,'query'>,lane:CheckpointLane,options:{file?:string;readOnly?:boolean}={}):CheckpointStore{
 const mode=process.env.PARTS2WORLD_CHECKPOINT||'file';
 if(mode==='db')return dbCheckpoint(pool,lane,options.readOnly);
 if(mode!=='file')throw Error('PARTS2WORLD_CHECKPOINT must be db or file');
 return fileCheckpoint(options.file??checkpointFile(lane));
}

/** What a failed package write leaves in the checkpoint. File mode keeps its package, so the failure is recorded as skipped
 *  (as always). Database mode stores no package: an import exception (S3/IAM, configuration) must leave the item open so
 *  the next run asks it again; null = record nothing. */
export function importFailureEntry(mode:'db'|'file',supplierItemId:string,error:unknown):Omit<CheckpointEntry,'at'>|null{
 return mode==='db'?null:{supplierItemId,outcome:'skipped',error:String(error)};
}
export const checkpointMode=():'db'|'file'=>process.env.PARTS2WORLD_CHECKPOINT==='db'?'db':'file';
