// parts2world catalog clone (#1507): a light local copy of the site's TecDoc catalog in the `parts2world` schema
// (db/parts2world-catalog.sql), built by walking vehicle -> leaf spare groups -> article list. Local data only.
// Commands (docs/product-enrichment.md, "parts2world katalog klonu"):
//   seed-categories [--file data/parts2world-categories-tr.tsv]
//                    upserts the spare-group tree with its Turkish names (id, parent_id, name, name_tr, has_childs; tab
//                    separated). The file comes from the v1 archive volume (public.part_categories) with a temporary container:
//                    docker run -d --name p2w-archive-peek -v getirbakim_archive_pg:/var/lib/postgresql/data postgres:17-alpine
//                    docker exec p2w-archive-peek psql -U postgres -d getirbakim -c "COPY (SELECT id,parent_id,name,name_tr,has_childs
//                     FROM public.part_categories ORDER BY id) TO STDOUT WITH (FORMAT text)" > data/parts2world-categories-tr.tsv
//                    docker stop p2w-archive-peek && docker rm p2w-archive-peek
//   plan             plans the crawl queue (vehicle types not yet known, phase/rank of queued ones) without any HTTP request;
//                    needs the vehicle catalog, so it runs on the main database (infra/p2w-crawl/sync.sh replan pushes it to the VPS).
//   crawl --lane direct|proxy|vps|vps2 [--phase A|B|all] [--limit N] [--max-requests N] [--retry-failed] [--replan]
//                    walks the vehicle queue: spare-groups/{car}/ once, then articles/{car}/{leaf group}/ for LEAF groups only,
//                    storing one row per TecDoc article id. Two passes (#1539): the leaf list is stored consumable groups
//                    first (CONSUMABLE_GROUP_IDS), the first pass walks only that prefix and puts the vehicle back in the
//                    queue as consumables-done; every consumable-pending vehicle is claimed before any full-pass work, which
//                    resumes at the cursor, so each group is asked once. Lists stored before stay as they are (one full pass).
//                    Before the full pass a consumable retry sweep (#1541) re-asks the failed consumable groups of queued
//                    vehicles (at most CONSUMABLE_RETRY_LIMIT times per vehicle, CONSUMABLE_RETRY_BACKOFF_HOURS apart; status, lane,
//                    cursor and group list stay as they are); 10 sweep failures in a row switch the sweep off for the run.
//                    Resumable (cursor per vehicle). One request every
//                    PARTS2WORLD_INTERVAL_MS (default 1800) + up to 1 s jitter; the proxy lane goes through
//                    SUPPLIER_EGRESS_PROXY; the vps lane runs on the egress host itself (infra/p2w-crawl) and shares the proxy lane's locks; the vps2 lane
//                    runs there too, bound to the host's second IPv4 (P2W_LOCAL_ADDRESS), with its own locks and label (#1547). HTTP 403/429/503 stops the lane at once (exit code 3; outage/failure exit 2); 10 failed requests in a row stop it as an
//                    outage; Ctrl-C finishes the current request. Beside a running collect worker on the same IP it
//                    waits one extra interval per request. --limit is in vehicles, --retry-failed re-walks failed groups only (and never sweeps).
//   match-catalog [--dry-run]
//                    matches the clone to open products (job status pending, not_found, partial; never complete or review) by
//                    part number (brand + part rule), OE number, then EAN; rewrites parts2world.article_matches, feeds the
//                    part number and OE matches into parts2world_articles / parts2world_article_oems and rebuilds
//                    parts2world_job_articles, so `enrichment:parts2world collect` fetches them. EAN matches are stored, not
//                    queued. --dry-run counts only. Run it again after `enrichment:parts2world index|index-oems` (they truncate fed rows).
//   catalog-report   queue, storage per article, projections and match counts as JSON.
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseError,Pool,type PoolClient} from 'pg';
import {Parts2WorldClient,SourceBlocked} from '../src/modules/enrichment/parts2world-client';
import {crawlLaneEgress,parts2worldCrawlLockNames,type Parts2WorldCrawlLane} from '../src/modules/enrichment/parts2world-locks';
import {isIP} from 'node:net';
import {parseEgressProxy} from '../src/modules/suppliers/egress-proxy';
import {requireEnrichmentSchema} from '../src/modules/enrichment/schema';
import {tryExclusiveRun} from '../src/modules/enrichment/source-lock';
import {matchCatalog} from '../src/modules/enrichment/parts2world-catalog-match';
import {CONSUMABLE_RETRY_LIMIT,LaneGuard,SPARE_GROUP_ATTEMPTS,claimVehicle,collectActive,consumablesFirst,failedConsumables,releaseConsumableRetry,crawlProgressSql,finishPass,leafGroupIds,parseArticleList,passEnd,parseSpareGroups,planCrawl,articleRow,storeVehicleCategories,upsertArticles,upsertCategories,type ArticleRow,type CrawlVehicle} from '../src/modules/enrichment/parts2world-catalog';

const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
pool.on('error',error=>console.error('Veritabanı bağlantısı koptu:',String(error)));
const [command='catalog-report',...args]=process.argv.slice(2);
const option=(name:string)=>{const at=args.indexOf('--'+name);return at>=0?args[at+1]:undefined;};
const connectionError=(error:unknown)=>{const e=error as {code?:string;message?:string};
 return /^(08|57P0)/.test(e.code||'')||['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EHOSTUNREACH'].includes(e.code||'')
  ||/Connection terminated|connection timeout|Client has encountered a connection error|terminating connection/i.test(e.message||'');};
const catalogTables=['parts2world.categories','parts2world.vehicle_crawl','parts2world.articles','parts2world.article_matches','parts2world.crawl_runs'];

async function seedCategories(){
 const file=resolve(option('file')||'data/parts2world-categories-tr.tsv');
 const rows=(await readFile(file,'utf8')).split('\n').filter(line=>line.trim()).map(line=>{
  const [id,parent,name,nameTr,hasChilds]=line.split('\t');
  if(!/^\d+$/.test(id||'')||!name||(hasChilds!=='t'&&hasChilds!=='f'))throw Error('Invalid category line: '+line);
  return {id:Number(id),parent:parent==='\\N'?null:Number(parent),name,nameTr:nameTr==='\\N'?null:nameTr,hasChilds:hasChilds==='t'};
 });
 await requireEnrichmentSchema(pool,catalogTables);
 for(let at=0;at<rows.length;at+=1000){
  const chunk=rows.slice(at,at+1000);
  await pool.query(`INSERT INTO parts2world.categories AS c(id,parent_id,name,name_tr,has_childs)
   SELECT * FROM unnest($1::int[],$2::int[],$3::text[],$4::text[],$5::boolean[])
   ON CONFLICT (id) DO UPDATE SET parent_id=EXCLUDED.parent_id,name=EXCLUDED.name,name_tr=EXCLUDED.name_tr,has_childs=EXCLUDED.has_childs,updated_at=now()
   WHERE (c.parent_id,c.name,c.name_tr,c.has_childs) IS DISTINCT FROM (EXCLUDED.parent_id,EXCLUDED.name,EXCLUDED.name_tr,EXCLUDED.has_childs)`,
   [chunk.map(r=>r.id),chunk.map(r=>r.parent),chunk.map(r=>r.name),chunk.map(r=>r.nameTr),chunk.map(r=>r.hasChilds)]);
 }
 console.log(JSON.stringify({rows:rows.length,withTurkish:rows.filter(r=>r.nameTr).length}));
}

class LaneOutage extends Error {}
type RunOutcome='complete'|'blocked'|'outage'|'stopped'|'failed';

async function crawl(){
 const laneOption=option('lane');
 if(laneOption!=='direct'&&laneOption!=='proxy'&&laneOption!=='vps'&&laneOption!=='vps2')throw Error('crawl needs --lane direct|proxy|vps|vps2');
 const lane:Parts2WorldCrawlLane=laneOption,egress=crawlLaneEgress(lane);
 const proxy=lane==='proxy'?parseEgressProxy(process.env.SUPPLIER_EGRESS_PROXY):undefined;
 if(lane==='proxy'&&!proxy)throw Error('--lane proxy needs SUPPLIER_EGRESS_PROXY=http://user:password@host:port');
 const localAddress=lane==='vps2'?process.env.P2W_LOCAL_ADDRESS?.trim():undefined;
 if(lane==='vps2'&&!isIP(localAddress??''))throw Error('--lane vps2 needs P2W_LOCAL_ADDRESS=<second IP address of this host>');
 const phaseOption=option('phase')??'all';
 if(!['A','B','all'].includes(phaseOption))throw Error('--phase must be A, B or all');
 const phase=phaseOption==='all'?null:phaseOption as 'A'|'B';
 const limit=Number(option('limit')||Infinity),maxRequests=Number(option('max-requests')||Infinity);
 if(!(limit>0)||!(maxRequests>0))throw Error('--limit and --max-requests must be positive numbers');
 const retry=args.includes('--retry-failed');
 await requireEnrichmentSchema(pool,catalogTables);
 const locks=parts2worldCrawlLockNames(egress);
 const alone=await tryExclusiveRun(pool,locks.run);
 if(!alone){console.log(JSON.stringify({skipped:`another ${egress} catalog crawl is going`}));return;}
 let stopping=false;
 const stop=()=>{stopping=true;};
 process.on('SIGINT',stop);process.on('SIGTERM',stop);
 const client=new Parts2WorldClient(Number(process.env.PARTS2WORLD_INTERVAL_MS||1800),1000,proxy,localAddress);
 let runId=0,vehiclesDone=0,articlesNew=0,outcome:RunOutcome='failed',detail:string|null=null,invalidTotal=0;
 try{
  client.onRequest=({path,ms,error})=>{if(error)console.log(`istek başarısız: ${path} (${(ms/1000).toFixed(1)} sn): ${error}`);else if(ms>=10000)console.log(`yavaş istek: ${path} ${(ms/1000).toFixed(1)} sn`);};
  await client.preflight();
  const known=(await pool.query<{n:number}>('SELECT count(*)::int AS n FROM parts2world.vehicle_crawl')).rows[0].n;
  if(!known||args.includes('--replan'))console.log(JSON.stringify({planned:await planCrawl(pool)}));
  runId=(await pool.query<{id:number}>('INSERT INTO parts2world.crawl_runs(lane) VALUES($1) RETURNING id',[egress])).rows[0].id;
  const guard=new LaneGuard(10),sweepGuard=new LaneGuard(10),handled:number[]=[];
  let sweepOn=!retry;
  let slow=false;
  // Beside a running collect worker on this IP the crawl takes one extra interval per request (the site limits per IP); the lock is probed before every request.
  const pause=async()=>{
   const now=await collectActive(pool,locks.collectSource);
   if(now!==slow)console.log(now?'collect çalışıyor: aralık ikiye katlandı':'collect bitti: aralık normale döndü');
   slow=now;
   client.slowdown=slow?2:1;
  };
  const budgetLeft=()=>client.requests<maxRequests;
  outcome='complete';
  while(handled.length<limit){
   if(stopping||!budgetLeft()){outcome='stopped';break;}
   const vehicle=await claimVehicle(pool,egress,phase,{retry,skip:handled,consumableRetry:sweepOn});
   if(!vehicle)break;
   handled.push(vehicle.vehicle_type_id);
   const result=vehicle.pass==='consumable-retry'?await retryConsumables(vehicle):await walkVehicle(vehicle);
   articlesNew+=result.fresh;
   if(result.state==='stopped'){outcome='stopped';break;}
   if(result.state!=='running'&&result.state!=='retried')vehiclesDone++;
  }
  const lastError=(error:unknown)=>String(error).slice(0,500);
  // One group's articles request: rows, or the error (a blocked source is rethrown).
  async function fetchGroup(id:number,group:number){
   try{
    const raw=await client.catalog(`/api/v2/tecdoc/articles/${id}/${group}/`);
    const parsed=raw===null?{articles:[],invalid:0}:parseArticleList(raw);
    if(parsed.invalid)console.log(`araç ${id} grup ${group}: ${parsed.invalid} geçersiz makale atlandı`);
    return {rows:parsed.articles.flatMap(article=>articleRow(article,id,group)??[]) as ArticleRow[]|null,error:undefined as unknown,invalid:parsed.invalid};
   }catch(caught){
    if(caught instanceof SourceBlocked)throw caught;
    return {rows:null as ArticleRow[]|null,error:caught as unknown,invalid:0};
   }
  }
  // Runs one group's database work in a transaction; a concurrent writer can deadlock the upsert (rows are sorted), so one more try.
  async function groupTransaction<T>(id:number,group:number,work:(db:PoolClient,attempt:number)=>Promise<T>):Promise<T>{
   for(let attempt=1;;attempt++){
    const db=await pool.connect();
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
  // Consumable retry sweep (#1541): asks the failed consumable groups of a queued vehicle again; the vehicle stays queued.
  async function retryConsumables(v:CrawlVehicle){
   const id=v.vehicle_type_id;
   let ok=0,outcomes=0,fresh=0,state:'stopped'|'retried'='retried',counted=client.requests;
   const delta=()=>{const n=client.requests-counted;counted=client.requests;return n;};
   try{
    for(const group of failedConsumables(v.failed_group_ids)){
     if(stopping||!budgetLeft()){state='stopped';break;}
     await pause();
     const {rows,error}=await fetchGroup(id,group);
     const requests=delta();
     outcomes++;
     if(rows){
      const stored=await groupTransaction(id,group,async db=>{
       const result=await upsertArticles(db,rows);
       await db.query(`UPDATE parts2world.vehicle_crawl SET failed_group_ids=array_remove(failed_group_ids,$2),requests=requests+$3,articles_seen=articles_seen+$4,articles_new=articles_new+$5,updated_at=now() WHERE vehicle_type_id=$1`,
        [id,group,requests,result.seen,result.inserted]);
       return result;
      });
      fresh+=stored.inserted;ok++;
      guard.success();sweepGuard.success();
     }else{
      await pool.query('UPDATE parts2world.vehicle_crawl SET requests=requests+$2,last_error=$3,updated_at=now() WHERE vehicle_type_id=$1',[id,requests,lastError(error)]);
      console.log(`araç ${id} grup ${group}: sarf yeniden denemesi başarısız (${lastError(error)})`);
      if(sweepGuard.failure().stop){
       sweepOn=false;
       console.log('sarf yeniden denemesi bu koşuda durduruldu (art arda 10 hata)');
       break;
      }
     }
    }
   }finally{
    if(!outcomes)await releaseConsumableRetry(pool,id).catch(()=>undefined);
   }
   if(outcomes){
    const left=failedConsumables((await pool.query<{failed_group_ids:number[]}>('SELECT failed_group_ids FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1',[id])).rows[0]?.failed_group_ids??[]).length;
    console.log(`araç ${id}: sarf yeniden deneme (${v.consumable_retries}/${CONSUMABLE_RETRY_LIMIT}): ${ok} grup alındı, ${left} hâlâ başarısız`);
   }
   return {state,fresh};
  }
  async function walkVehicle(v:CrawlVehicle){
   const id=v.vehicle_type_id;
   let leaves=v.leaf_group_ids,cursor=v.cursor,consumableCount=v.consumable_count;const failed=[...v.failed_group_ids];let seen=0,fresh=0,invalid=0,counted=client.requests;
   const delta=()=>{const n=client.requests-counted;counted=client.requests;return n;};
   if(!leaves){
    await pause();
    try{
     const raw=await client.catalog(`/api/v2/tecdoc/spare-groups/${id}/`);
     const groups=raw===null?[]:parseSpareGroups(raw);
     await upsertCategories(pool,groups);
     ({leaves,consumableCount}=consumablesFirst(leafGroupIds(groups)));
    }catch(error){
     if(error instanceof SourceBlocked||connectionError(error)||error instanceof DatabaseError)throw error;
     const attempts=(await pool.query<{n:number}>('UPDATE parts2world.vehicle_crawl SET requests=requests+$2,last_error=$3,group_attempts=group_attempts+1,updated_at=now() WHERE vehicle_type_id=$1 RETURNING group_attempts AS n',[id,delta(),lastError(error)])).rows[0].n;
     console.log(`araç ${id}: grup listesi alınamadı (${attempts}. deneme: ${lastError(error)})`);
     const stopLane=guard.failure().stop;
     // A vehicle whose group list keeps failing is parked, so it does not come first on every run; --retry-failed asks again.
     if(attempts>=SPARE_GROUP_ATTEMPTS){
      await pool.query(`UPDATE parts2world.vehicle_crawl SET status='partial',finished_at=now(),updated_at=now() WHERE vehicle_type_id=$1`,[id]);
      console.log(`araç ${id}: ${attempts} denemede grup listesi alınamadı, kısmi olarak park edildi`);
      if(stopLane)throw new LaneOutage('10 failed requests in a row');
      return {state:'partial' as const,fresh};
     }
     if(stopLane)throw new LaneOutage('10 failed requests in a row');
     return {state:'running' as const,fresh};
    }
    guard.success();
    if(!leaves.length){
     await pool.query(`UPDATE parts2world.vehicle_crawl SET status='empty',leaf_group_ids='{}',consumable_count=0,requests=requests+$2,finished_at=now(),consumables_done_at=now(),updated_at=now() WHERE vehicle_type_id=$1`,[id,delta()]);
     console.log(`araç ${id}: grup yok`);
     return {state:'empty' as const,fresh};
    }
    await storeVehicleCategories(pool,id,leaves);
    await pool.query('UPDATE parts2world.vehicle_crawl SET leaf_group_ids=$2,consumable_count=$4,requests=requests+$3,updated_at=now() WHERE vehicle_type_id=$1',[id,leaves,delta(),consumableCount]);
   }
   // The consumable pass stops at the end of the consumable prefix; the full pass (or a list stored before) runs to the end.
   const end=passEnd({consumable_count:consumableCount,consumables_done_at:v.consumables_done_at},leaves.length);
   for(;cursor<end;cursor++){
    if(stopping||!budgetLeft())return {state:'stopped' as const,fresh};
    const group=leaves[cursor];
    await pause();
    const {rows,error,invalid:skipped}=await fetchGroup(id,group);
    invalid+=skipped;
    const requests=delta();
    const stored=await groupTransaction(id,group,async(db,attempt)=>{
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
    if(rows)guard.success();
    else{console.log(`araç ${id} grup ${group}: istek başarısız (${lastError(error)})`);if(guard.failure().stop){cursor++;throw new LaneOutage('10 failed requests in a row');}}
   }
   const state=await finishPass(pool,id,{consumablesOnly:end<leaves.length,failed:failed.length>0});
   const notes=`${failed.length?`, ${failed.length} grup başarısız`:''}${invalid?`, ${invalid} geçersiz makale`:''}`;
   if(state==='consumables')console.log(`araç ${id}: sarf geçişi ${end} grup, ${seen} makale, ${fresh} yeni${notes}`);
   else console.log(`araç ${id}: ${leaves.length} yaprak grup, ${seen} makale, ${fresh} yeni${notes}`);
   if(invalid)invalidTotal+=invalid;
   return {state,fresh};
  }
 }catch(error){
  detail=String(error).slice(0,500);
  if(error instanceof SourceBlocked){outcome='blocked';console.error(String(error));process.exitCode=3;}
  else if(error instanceof LaneOutage){outcome='outage';console.error('Art arda 10 istek başarısız; hat durduruldu');process.exitCode=2;}
  else{outcome='failed';console.error(connectionError(error)?'Veritabanı bağlantısı yok:':'Hata:',String(error));process.exitCode=2;}
 }finally{
  if(invalidTotal)detail=`${detail??''}${detail?' | ':''}${invalidTotal} geçersiz makale atlandı`;
  if(runId)await pool.query('UPDATE parts2world.crawl_runs SET finished_at=now(),outcome=$2,requests=$3,vehicles_done=$4,articles_new=$5,detail=$6 WHERE id=$1',
   [runId,outcome,client.requests,vehiclesDone,articlesNew,detail]).catch(()=>undefined);
  await alone.release();
 }
 console.log(JSON.stringify({lane:egress,requests:client.requests,vehiclesDone,articlesNew,outcome}));
}

async function plan(){
 await requireEnrichmentSchema(pool,catalogTables);
 console.log(JSON.stringify({planned:await planCrawl(pool)}));
}

async function matchCommand(){
 await requireEnrichmentSchema(pool,[...catalogTables,'parts2world_articles','parts2world_article_oems','parts2world_job_articles','product_enrichment_jobs']);
 console.log(JSON.stringify(await matchCatalog(pool,{dryRun:args.includes('--dry-run')}),null,1));
}

async function catalogReport(){
 await requireEnrichmentSchema(pool,catalogTables);
 const rows=async<T>(sql:string,params:unknown[]=[])=>(await pool.query(sql,params)).rows as T[];
 const queue=await rows<{phase:string;status:string;n:number}>('SELECT phase,status,count(*)::int AS n FROM parts2world.vehicle_crawl GROUP BY 1,2 ORDER BY 1,2');
 const progress=await rows(crawlProgressSql);
 const totals=(await rows<{requests:number;seen:number;fresh:number}>('SELECT COALESCE(sum(requests),0)::int AS requests,COALESCE(sum(articles_seen),0)::int AS seen,COALESCE(sum(articles_new),0)::int AS fresh FROM parts2world.vehicle_crawl'))[0];
 const recent=(await rows<{seen:number;fresh:number}>(`SELECT COALESCE(sum(articles_seen),0)::int AS seen,COALESCE(sum(articles_new),0)::int AS fresh FROM
  (SELECT articles_seen,articles_new FROM parts2world.vehicle_crawl WHERE status IN ('done','partial') ORDER BY finished_at DESC LIMIT 20) x`))[0];
 const runs=await rows('SELECT DISTINCT ON (lane) id,lane,started_at,finished_at,outcome,requests,vehicles_done,articles_new,detail FROM parts2world.crawl_runs ORDER BY lane,id DESC');
 const categories=(await rows<{total:number;withTurkish:number}>('SELECT count(*)::int AS total,count(name_tr)::int AS "withTurkish" FROM parts2world.categories'))[0];
 const count=(await rows<{n:number}>('SELECT count(*)::int AS n FROM parts2world.articles'))[0].n;
 const sample=count<500000?100:5;
 const size=(await rows<{total:string;heap:string;indexes:string;toast:string}>(`SELECT pg_total_relation_size('parts2world.articles')::text AS total,pg_relation_size('parts2world.articles')::text AS heap,
  pg_indexes_size('parts2world.articles')::text AS indexes,COALESCE(pg_total_relation_size(NULLIF(c.reltoastrelid,0)),0)::text AS toast
  FROM pg_class c WHERE c.oid='parts2world.articles'::regclass`))[0];
 const averages=(await rows<{properties:number|null;oe:number|null;keys:number|null}>(`SELECT avg(pg_column_size(properties))::float AS properties,avg(pg_column_size(oe_numbers))::float AS oe,
  avg(cardinality(oe_keys))::float AS keys FROM parts2world.articles TABLESAMPLE SYSTEM ($1)`,[sample]))[0];
 const perArticle=count?Number(size.total)/count:null;
 const matches=await rows(`SELECT m.basis,COALESCE(j.status,'unknown') AS status,m.queued,count(*)::int AS n FROM parts2world.article_matches m
  LEFT JOIN product_enrichment_jobs j USING (supplier_item_id) GROUP BY 1,2,3 ORDER BY 1,2,3`);
 console.log(JSON.stringify({queue,progress,requests:totals.requests,articlesSeen:totals.seen,articlesNew:totals.fresh,
  newShareLast20Vehicles:recent.seen?recent.fresh/recent.seen:null,lastRuns:runs,categories,
  storage:{articles:count,totalBytes:Number(size.total),heapBytes:Number(size.heap),indexBytes:Number(size.indexes),toastBytes:Number(size.toast),bytesPerArticle:perArticle,
   avgPropertiesBytes:averages.properties,avgOeNumbersBytes:averages.oe,avgOeKeys:averages.keys,sampledPercent:sample,
   projectionGb:perArticle===null?null:Object.fromEntries([1e6,2e6,3e6].map(n=>[`${n/1e6}M`,Number((perArticle*n/1e9).toFixed(2))]))},matches},null,1));
}

try{
 if(command==='seed-categories')await seedCategories();
 else if(command==='plan')await plan();
 else if(command==='crawl')await crawl();
 else if(command==='match-catalog')await matchCommand();
 else if(command==='catalog-report')await catalogReport();
 else throw Error('Usage: parts2world-catalog.ts seed-categories [--file F]|plan|crawl --lane direct|proxy|vps|vps2 [--phase A|B|all] [--limit N] [--max-requests N] [--retry-failed] [--replan]|match-catalog [--dry-run]|catalog-report');
}finally{await pool.end();}
