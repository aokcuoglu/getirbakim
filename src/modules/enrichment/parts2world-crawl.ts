import {DatabaseError,type Pool,type PoolClient} from 'pg';
import {SourceBlocked,SourceUnreachable,type Parts2WorldClient} from './parts2world-client';
import {CONSUMABLE_GROUP_IDS,CONSUMABLE_RETRY_LIMIT,articleRow,failedConsumables,parseArticleList,releaseConsumableRetry,upsertArticles,type ArticleRow,type CrawlVehicle,type LaneGuard} from './parts2world-catalog';

// The per-group steps of the catalog crawl (scripts/parts2world-catalog.ts), kept here so they take their collaborators
// from a context and can be driven by a stub client in tests.

/** Ten failed requests in a row stop the lane (exit code 2). */
export class LaneOutage extends Error {}
export const lastError=(error:unknown)=>String(error).slice(0,500);

export type CrawlContext={
 pool:Pool;
 client:Pick<Parts2WorldClient,'catalog'|'requests'>;
 /** Main lane guard (walk requests and every successful sweep request). */
 guard:LaneGuard;
 /** The sweep's own failure streak: when it trips, `sweepOn` is cleared for the rest of the run. */
 sweepGuard:LaneGuard;
 sweep:{on:boolean};
 pause:()=>Promise<void>;
 stopping:()=>boolean;
 budgetLeft:()=>boolean;
};

/** One group's articles request: rows, or the error (a blocked or unreachable source is rethrown: not this group's failure, #1696). */
export async function fetchGroup(ctx:CrawlContext,id:number,group:number){
 try{
  const raw=await ctx.client.catalog(`/api/v2/tecdoc/articles/${id}/${group}/`);
  const parsed=raw===null?{articles:[],invalid:0}:parseArticleList(raw);
  if(parsed.invalid)console.log(`araç ${id} grup ${group}: ${parsed.invalid} geçersiz makale atlandı`);
  return {rows:parsed.articles.flatMap(article=>articleRow(article,id,group)??[]) as ArticleRow[]|null,error:undefined as unknown,invalid:parsed.invalid};
 }catch(caught){
  if(caught instanceof SourceBlocked||caught instanceof SourceUnreachable)throw caught;
  return {rows:null as ArticleRow[]|null,error:caught as unknown,invalid:0};
 }
}

/** Runs one group's database work in a transaction; a concurrent writer can deadlock the upsert (rows are sorted), so one more try. */
export async function groupTransaction<T>(ctx:CrawlContext,id:number,group:number,work:(db:PoolClient,attempt:number)=>Promise<T>):Promise<T>{
 for(let attempt=1;;attempt++){
  const db=await ctx.pool.connect();
  try{
   await db.query('BEGIN');
   const result=await work(db,attempt);
   await db.query('COMMIT');
   return result;
  }catch(dbError){
   await db.query('ROLLBACK').catch(()=>undefined);
   if(dbError instanceof DatabaseError&&dbError.code==='40P01'&&attempt===1){console.log(`araç ${id} grup ${group}: kilitlenme, bir kez daha deneniyor`);continue;}
   throw dbError;
  }finally{db.release();}
 }
}

/** Walks leaves[cursor..end) of a vehicle: one request and one transaction per group, the cursor advances past a failed
 *  group too (it goes to `failed`, which is mutated). Returns 'stopped' when asked to stop or out of budget; throws
 *  LaneOutage on ten failures in a row. `delta` returns the requests made since the last call. */
export async function walkGroups(ctx:CrawlContext,v:{id:number;leaves:number[];cursor:number;end:number;failed:number[];delta:()=>number}){
 const {id,leaves,end,failed,delta}=v;
 let seen=0,fresh=0,invalid=0;
 for(let cursor=v.cursor;cursor<end;cursor++){
  if(ctx.stopping()||!ctx.budgetLeft())return {state:'stopped' as const,seen,fresh,invalid};
  const group=leaves[cursor];
  await ctx.pause();
  const {rows,error,invalid:skipped}=await fetchGroup(ctx,id,group);
  invalid+=skipped;
  const requests=delta();
  const stored=await groupTransaction(ctx,id,group,async(db,attempt)=>{
   if(rows){
    const result=await upsertArticles(db,rows);
    await db.query(`UPDATE parts2world.vehicle_crawl SET cursor=$2,requests=requests+$3,articles_seen=articles_seen+$4,articles_new=articles_new+$5,updated_at=now() WHERE vehicle_type_id=$1`,
     [id,cursor+1,requests,result.seen,result.inserted]);
    return result;
   }
   if(attempt===1)failed.push(group);
   await db.query('UPDATE parts2world.vehicle_crawl SET cursor=$2,requests=requests+$3,failed_group_ids=$4,last_error=$5,updated_at=now() WHERE vehicle_type_id=$1',
    [id,cursor+1,requests,failed,lastError(error)]);
   return undefined;
  });
  if(stored){seen+=stored.seen;fresh+=stored.inserted;}
  if(rows)ctx.guard.success();
  else{console.log(`araç ${id} grup ${group}: istek başarısız (${lastError(error)})`);if(ctx.guard.failure().stop)throw new LaneOutage('10 failed requests in a row');}
 }
 return {state:'walked' as const,seen,fresh,invalid};
}

/** Consumable retry sweep (#1541): asks the failed consumable groups of a queued vehicle again; the vehicle stays queued.
 *  A group that comes back leaves failed_group_ids (array_remove); a failure keeps it and counts on the sweep's own guard.
 *  When the last failed consumable group comes back the lease is cleared, so the full pass does not wait out the backoff.
 *  No outcome at all gives the claimed attempt back. */
export async function retryConsumables(ctx:CrawlContext,v:CrawlVehicle){
 const id=v.vehicle_type_id;
 let ok=0,outcomes=0,fresh=0,state:'stopped'|'retried'='retried',counted=ctx.client.requests;
 const delta=()=>{const n=ctx.client.requests-counted;counted=ctx.client.requests;return n;};
 try{
  for(const group of failedConsumables(v.failed_group_ids)){
   if(ctx.stopping()||!ctx.budgetLeft()){state='stopped';break;}
   await ctx.pause();
   const {rows,error}=await fetchGroup(ctx,id,group);
   const requests=delta();
   outcomes++;
   if(rows){
    const stored=await groupTransaction(ctx,id,group,async db=>{
     const result=await upsertArticles(db,rows);
     await db.query(`UPDATE parts2world.vehicle_crawl SET failed_group_ids=array_remove(failed_group_ids,$2),
      consumables_retried_at=CASE WHEN array_remove(failed_group_ids,$2)&&$6::int[] THEN consumables_retried_at ELSE NULL END,
      requests=requests+$3,articles_seen=articles_seen+$4,articles_new=articles_new+$5,updated_at=now() WHERE vehicle_type_id=$1`,
      [id,group,requests,result.seen,result.inserted,[...CONSUMABLE_GROUP_IDS]]);
     return result;
    });
    fresh+=stored.inserted;ok++;
    ctx.guard.success();ctx.sweepGuard.success();
   }else{
    await ctx.pool.query('UPDATE parts2world.vehicle_crawl SET requests=requests+$2,last_error=$3,updated_at=now() WHERE vehicle_type_id=$1',[id,requests,lastError(error)]);
    console.log(`araç ${id} grup ${group}: sarf yeniden denemesi başarısız (${lastError(error)})`);
    if(ctx.sweepGuard.failure().stop){
     ctx.sweep.on=false;
     console.log('sarf yeniden denemesi bu koşuda durduruldu (art arda 10 hata)');
     break;
    }
   }
  }
 }finally{
  if(!outcomes)await releaseConsumableRetry(ctx.pool,id).catch(()=>undefined);
 }
 if(outcomes){
  const left=failedConsumables((await ctx.pool.query<{failed_group_ids:number[]}>('SELECT failed_group_ids FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1',[id])).rows[0]?.failed_group_ids??[]).length;
  console.log(`araç ${id}: sarf yeniden deneme (${v.consumable_retries}/${CONSUMABLE_RETRY_LIMIT}): ${ok} grup alındı, ${left} hâlâ başarısız`);
 }
 return {state,fresh};
}
