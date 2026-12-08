// parts2world.com enrichment (#382): TecDoc article data with the full vehicle list in one call, reached through the ids
// of the old v1 parts2world catalog crawl (the site has no part-number search).
//   index --file F   replaces parts2world_articles with the archive export: CSV rows of
//                    brand,part_number,link_id,article_id(optional),vehicle_type_id; produced on the archive DB with
//                    COPY (SELECT b.name,coalesce(nullif(p.part_no,''),p.name),p.article_link_id,p.tecdoc_article_id,
//                     (SELECT min(v.vehicle_type_id) FROM part_vehicle_types v WHERE v.part_id=p.id)
//                     FROM parts p JOIN part_brands b ON b.id=p.brand_id) TO STDOUT WITH (FORMAT csv)
//                    (rows without a vehicle type are dropped: article-info needs one the link belongs to).
//   index-oems --file F  replaces parts2world_article_oems with CSV rows of oem,link_id: the OE numbers of archived
//                    articles with vehicles, produced on the archive DB with
//                    COPY (SELECT DISTINCT regexp_replace(upper(o.code),'[^A-Z0-9]','','g'),o.part_id FROM part_oens o
//                     WHERE o.part_id IN (SELECT part_id FROM part_vehicle_types)) TO STDOUT WITH (FORMAT csv)
//   match            rebuilds parts2world_job_articles: open jobs whose supplier brand/part names an archived article,
//                    by the import contract's own brand/part rule; then jobs whose part code carries an OE number of an
//                    archived article: OE-PSA, OE-OPEL… (#394), ORIJINAL, WENDERPARTS (#396), WENDER (#399) and TAIWAN (#405);
//                    last jobs whose supplier OE numbers name one (#418: only the OE brands' makers' vehicles are written).
//   collect --status partial|pending|not_found [--limit N] [--ids file] [--retry] [--dry-run]
//                    fetches each matched article, re-verifies brand/part on the live answer and writes image,
//                    specifications, OE numbers, cross references and vehicles (TecDoc type ids, linked directly).
//                    pending goes in stock order; a partial product is replaced only by a complete result or one with
//                    more vehicles. One request every PARTS2WORLD_INTERVAL_MS (default 2500) + up to 1 s; HTTP 403/429/503
//                    stops the run, collected packages stay in the checkpoint and are written on the next run.
//                    HTTP 529 is per article: the first is an error asked again on the next pass, the second is not_found (#1469).
//                    25 HTTP 529s in a row hold back the second-529 verdicts and ask a canary article (the newest collected one):
//                    a healthy canary records them, a 529 canary stops the run and leaves them open (#1484; a dry run asks it too).
//                    The article's TecDoc part type name (spareInfo) is stored in parts2world_article_types and
//                    mapped to Trodo categories through product_type_categories (#852).
//   fetch-types [--limit N] [--retry] [--uncategorized]  asks article-info again for the articles of stored enrichments (default 50, in a
//                    hashed order) and stores only their part type names; no enrichment is written. Then
//                    enrichment:categories -- backfill-types --source parts2world writes the categories. Holds the same
//                    locks as collect; --retry re-asks articles answered without a name. A 404, an empty or an invalid
//                    answer is stored without a name; 10 transient errors in a row stop the run.
//                    --uncategorized (#1749) asks only the articles of enrichments without categories that the crawl
//                    catalog (parts2world.articles) does not name either.
//   --via-proxy      (fetch-types and collect) sends every request through SUPPLIER_EGRESS_PROXY (a forward proxy that allows
//                    www.parts2world.com; the VPS squid was removed in #1561) and takes the locks parts2world-collect:proxy / parts2world-source:proxy,
//                    so it runs beside a direct run (the site limits per IP); without the proxy variable it refuses to start.
//                    A proxy collect keeps its own checkpoint (results.proxy.jsonl) and walks the queue from the other
//                    end (md5 descending within each tier), so the two workers meet only at the end (#1082).
//   --price-only-share F  (collect --status pending; or ENRICHMENT_PRICE_ONLY_SHARE, default 0) gives that share of the
//                    run to matched Dinamik price-list-only codes of any brand (#1075), recorded under the price_only queue.
//   trim-oem-vehicles [--dry-run]  products written through an OE number keep only the maker's vehicles and no EAN,
//                    properties or cross references of the other article (#422)
//                    (#401; collect filters new ones the same way)
//   --out F          (file checkpoint) overrides the checkpoint path; images always go to PARTS2WORLD_WORK_DIR/images (default artifacts/parts2world/images).
//   report           summarises the checkpoint
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {join,resolve} from 'node:path';
import {Pool} from 'pg';
import {PARTS2WORLD,articleInfoPath,articleType,articleTypeAnswer,buildData,buildVehicles,identifyBasis,imageUrl,madeBy,makerApplicability,oemBrandMakers,oemList,oemMatchedData,partCodeMakers,parseArticleInfo,parts2worldComplete,productUrl,type CatalogType,type Supplier} from '../src/modules/enrichment/parts2world-adapter';
import {ArticleUnavailable,Parts2WorldClient,SourceBlocked,SourceUnreachable} from '../src/modules/enrichment/parts2world-client';
import {checkpointFile,checkpointFromEnv,checkpointMode,importFailureEntry,workDir,type CheckpointEntry as Entry,type CheckpointLane} from '../src/modules/enrichment/parts2world-checkpoint';
import {blockCooldownActive,probeOutcome,runBudget,stopSignal} from '../src/modules/enrichment/parts2world-run-budget';
import {CANARY_PATH,OutageGuard,canaryPaths,failureText,openRow,runCanary,rowStillOpenSql,seen529,unavailableEntry,type Held} from '../src/modules/enrichment/parts2world-retry';
import {oemKey,rebuildJobArticles,supplierColumns} from '../src/modules/enrichment/parts2world-match';
import {parts2worldLockNames} from '../src/modules/enrichment/parts2world-locks';
import {parseEgressProxy} from '../src/modules/suppliers/egress-proxy';
import {requireEnrichmentSchema} from '../src/modules/enrichment/schema';
import {imageSize} from '../src/modules/enrichment/otoparcasan-adapter';
import {importEnrichments} from '../src/modules/enrichment/import';
import {recordAttempt,startSourceRun,type RunOutcome} from '../src/modules/enrichment/source-attempts';
import {acquireSourceLock,tryExclusiveRun} from '../src/modules/enrichment/source-lock';
import {categoriesForType,loadTypeCategoriesOrEmpty,typeSlug} from '../src/modules/enrichment/type-categories';
import {pendingArticleTypes,saveArticleType} from '../src/modules/enrichment/parts2world-types';
import {lockFitmentSync} from '../src/modules/store/fitment-sync';
import {createMatcherCache} from '../src/modules/enrichment/matcher-cache';
import {interleaveByShare,priceOnlyArticleQueueSql,priceOnlyShare} from '../src/modules/enrichment/price-only-queue';
import {enrichmentImportSchema,manufacturerBrandKey,partKey} from '../src/modules/store/enrichment-contract';
import {isPlaceholderImage} from '../src/modules/enrichment/placeholder-images';

const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
pool.on('error',error=>console.error('Database connection lost:',String(error)));
const [command='report',...args]=process.argv.slice(2);
const option=(name:string)=>{const at=args.indexOf('--'+name);return at>=0?args[at+1]:undefined;};
const statuses=['partial','pending','not_found'] as const;
const status=(option('status')||'partial') as typeof statuses[number];
if(command==='collect'&&!statuses.includes(status))throw Error('--status must be partial, pending or not_found');
const viaProxy=args.includes('--via-proxy');
/** --via-proxy sends every request through SUPPLIER_EGRESS_PROXY (own egress IP, own locks); no silent direct fallback. */
const egressProxy=viaProxy?parseEgressProxy(process.env.SUPPLIER_EGRESS_PROXY):undefined;
if(viaProxy&&command!=='fetch-types'&&command!=='collect')throw Error('--via-proxy is only supported for fetch-types and collect');
if(viaProxy&&!egressProxy)throw Error('--via-proxy needs SUPPLIER_EGRESS_PROXY=http://user:password@host:port');
const egress=viaProxy?'proxy' as const:'direct' as const;
const locks=parts2worldLockNames(egress);
const newClient=()=>new Parts2WorldClient(Number(process.env.PARTS2WORLD_INTERVAL_MS||2500),1000,egressProxy);
const lane:CheckpointLane=viaProxy&&command==='collect'?'proxy':'direct';
const checkpoint=resolve(option('out')||checkpointFile(lane));
const storeFor=(which:CheckpointLane)=>checkpointFromEnv(pool,which,{file:which===lane&&option('out')?checkpoint:undefined,readOnly:args.includes('--dry-run')});
const store=storeFor(lane);
const record=async(entry:Omit<Entry,'at'>,queue:string=status)=>{await store.record(entry);
 if(!args.includes('--dry-run')&&(entry.outcome==='collected'||entry.outcome==='not_found'||entry.outcome==='error'))
  await recordAttempt(pool,'parts2world',queue,entry.supplierItemId,entry.outcome==='collected'?'found':entry.outcome);};
const entries=()=>store.latest();
const keepImages=process.env.PARTS2WORLD_KEEP_IMAGES!=='0';
const dropImage=async(pkg:unknown)=>{const file=(pkg as {imageFile?:string}|undefined)?.imageFile;if(!keepImages&&file)await rm(file,{force:true});};
/** CSV line with optional double-quoted fields (PostgreSQL's csv format). */
function csvFields(line:string){
 const fields:string[]=[];let field='',quoted=false;
 for(let i=0;i<line.length;i++){const c=line[i];
  if(quoted){if(c==='"'&&line[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
  else if(c==='"')quoted=true;else if(c===','){fields.push(field);field='';}else field+=c;}
 fields.push(field);return fields;
}
async function index(){
 const file=option('file');if(!file)throw Error('index needs --file');
 const rows=new Map<string,[string,string,string,string,number,number,number]>();let read=0,noVehicle=0;
 for await(const line of createInterface({input:createReadStream(resolve(file))})){
  if(!line.trim())continue;read++;
  const [brand,part,link,article,vehicle]=csvFields(line);
  if(!brand||!part||!/^\d+$/.test(link||''))continue;
  if(!/^\d+$/.test(vehicle||'')){noVehicle++;continue;}
  const brandKey=manufacturerBrandKey(brand),key=partKey(part);if(!brandKey||!key)continue;
  const id=`${brandKey}|${key}`;
  // The archive's id is the link id; its TecDoc article id is often blank and the link id then serves as both.
  if(!rows.has(id))rows.set(id,[brandKey,key,brand,part,Number(/^\d+$/.test(article||'')?article:link),Number(link),Number(vehicle)]);
 }
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('TRUNCATE parts2world_articles CASCADE');
  const all=[...rows.values()];
  for(let at=0;at<all.length;at+=5000){
   const chunk=all.slice(at,at+5000);
   await client.query(`INSERT INTO parts2world_articles(brand_key,part_key,brand,part_number,article_id,link_id,vehicle_type_id)
    SELECT * FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::bigint[],$6::bigint[],$7::int[])`,
    [0,1,2,3,4,5,6].map(column=>chunk.map(r=>r[column])));
  }
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 console.log(JSON.stringify({read,withoutVehicle:noVehicle,articles:rows.size}));
 await match();
}

async function indexOems(){
 const file=option('file');if(!file)throw Error('index-oems needs --file');
 const rows=new Map<string,[string,number]>();let read=0;
 for await(const line of createInterface({input:createReadStream(resolve(file))})){
  if(!line.trim())continue;read++;
  const [oem,link]=csvFields(line),key=oemKey(oem||'');
  if(key.length<5||!/^\d+$/.test(link||''))continue;
  rows.set(`${key}|${link}`,[key,Number(link)]);
 }
 const client=await pool.connect();
 try{
  await client.query('BEGIN');await client.query('TRUNCATE parts2world_article_oems');
  const all=[...rows.values()];
  for(let at=0;at<all.length;at+=10000){const chunk=all.slice(at,at+10000);
   await client.query('INSERT INTO parts2world_article_oems(oem_key,link_id) SELECT * FROM unnest($1::text[],$2::bigint[])',[chunk.map(r=>r[0]),chunk.map(r=>r[1])]);}
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 console.log(JSON.stringify({read,oems:rows.size}));
 await match();
}
async function match(){console.log(JSON.stringify(await rebuildJobArticles(pool)));}

type Row=Supplier&{id:string;articleId:string;linkId:string;vehicleTypeId:number;oemReference:string|null;priceOnly?:boolean};
// One supplier row per master product (present rows first). A product another row already enriched is skipped; for the
// partial queue only a complete one. Pending, like Trodo and spareto, takes only storefront catalog products still
// pending there (a supplier row linked to no master product is not in the catalog, #386), goes in the Trodo pass's
// stock tiers and leaves products in an unfinished Trodo run to it. The pending check reads the materialized
// enrichment_product_states (synced first): the catalog view is rebuilt per product (#921). Matches in a consumable
// group of the catalog clone (parts2world_job_articles.consumable, #1539) go before the stock tiers.
const queueSql=(withIds:boolean)=>`SELECT id,code,brand,oem,make,"masterBrand","articleId","linkId","vehicleTypeId","oemReference" FROM (
 SELECT DISTINCT ON (COALESCE(ps.product_id,j.supplier_item_id)) j.supplier_item_id AS id,${supplierColumns},
  a.article_id::text AS "articleId",a.link_id::text AS "linkId",a.vehicle_type_id AS "vehicleTypeId",m.oem_reference AS "oemReference",m.consumable,
  CASE WHEN c.id IS NULL THEN 3 WHEN COALESCE((c.stock_data->>'stok')::numeric,0)>0 OR COALESCE((c.stock_data->>'sFarkliDepo')::numeric,0)>0 THEN 1 ELSE 2 END AS tier
 FROM parts2world_job_articles m JOIN parts2world_articles a USING(brand_key,part_key)
 JOIN product_enrichment_jobs j ON j.supplier_item_id=m.supplier_item_id JOIN supplier_items s ON s.id=j.supplier_item_id
 LEFT JOIN product_sources ps ON ps.supplier_item_id=s.id LEFT JOIN commerce_supplier_items c ON c.id=j.supplier_item_id
 WHERE j.status=$1${withIds?' AND j.supplier_item_id=ANY($2::uuid[])':''}
  AND NOT EXISTS(SELECT 1 FROM product_sources other JOIN product_enrichment_jobs done ON done.supplier_item_id=other.supplier_item_id
   WHERE other.product_id=ps.product_id AND done.status IN (${status==='partial'?"'complete'":"'complete','partial'"}))
  ${status==='pending'?`AND EXISTS(SELECT 1 FROM enrichment_product_states pc WHERE pc.product_id=ps.product_id AND pc.status='pending')
   AND NOT EXISTS(SELECT 1 FROM enrichment_run_items i JOIN enrichment_runs r ON r.id=i.run_id
   WHERE i.product_id=ps.product_id AND r.status IN ('prepared','running','blocked','stopped'))`:''}
 ORDER BY COALESCE(ps.product_id,j.supplier_item_id),s.presence='present' DESC,j.supplier_item_id) x
 ORDER BY consumable DESC,tier,md5(id::text)${viaProxy?' DESC':''}`;

class DatabaseUnavailable extends Error {}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const connectionError=(error:unknown)=>{const e=error as {code?:string;message?:string};
 return /^(08|57P0)/.test(e.code||'')||['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EHOSTUNREACH'].includes(e.code||'')
  ||/Connection terminated|connection timeout|Client has encountered a connection error|terminating connection/i.test(e.message||'');};
const matcher=createMatcherCache();
/** Writes one collected package; it is already in the checkpoint, so a database outage loses nothing. An open job takes
 *  it; a partial one only a complete package or one with more vehicles (the import refuses a poorer partial from
 *  another source); a complete one is left alone. */
async function write(entry:{supplierItemId:string;package?:unknown}){
 for(const [attempt,delay] of [0,5000,30000,120000].entries()){
  if(delay){console.error(`Veritabanına yazılamadı, ${delay/1000} sn sonra tekrar (${attempt}/3)`);await sleep(delay);}
  try{
   const job=(await pool.query<{status:string;vehicles:number|null}>(`SELECT j.status,jsonb_array_length(COALESCE(e.payload->'vehicles','[]'))::int AS vehicles
    FROM product_enrichment_jobs j LEFT JOIN product_enrichments e USING(supplier_item_id) WHERE j.supplier_item_id=$1`,[entry.supplierItemId])).rows[0];
   const pkg=entry.package as {completeness:'complete'|'partial';data:{vehicles:unknown[]}};
   if(!job||job.status==='complete'){await record({supplierItemId:entry.supplierItemId,outcome:'skipped',error:'job is no longer open'});await dropImage(entry.package);return 'skipped';}
   if(job.status==='partial'&&pkg.completeness==='partial'&&pkg.data.vehicles.length<=(job.vehicles??0)){
    await record({supplierItemId:entry.supplierItemId,outcome:'skipped',error:'no more vehicles than the stored partial'});await dropImage(entry.package);return 'skipped';}
   await importEnrichments(pool,[entry.package],matcher);
   await record({supplierItemId:entry.supplierItemId,outcome:'imported'});await dropImage(entry.package);return 'imported';
  }catch(error){
   if(connectionError(error))continue;
   const failure=importFailureEntry(checkpointMode(),entry.supplierItemId,error);if(failure)await record(failure);
   console.error(entry.supplierItemId,String(error));return 'skipped';
  }
 }
 throw new DatabaseUnavailable('Database unavailable; collected packages stay in the checkpoint and are written on the next run');
}
async function flush(){
 const pending=await store.unwritten();
 const counts={imported:0,skipped:0};for(const entry of pending)counts[await write(entry)]++;
 return counts;
}
async function downloadImage(client:Parts2WorldClient,url:string|null,id:string){
 if(!url)return null;
 const bytes=await client.image(url),size=bytes&&imageSize(bytes);
 // A listed source placeholder (#1098) is no photo: the product is saved without one.
 if(!bytes||!size||isPlaceholderImage(bytes))return null;
 const directory=join(workDir(),'images');await mkdir(directory,{recursive:true});
 const file=resolve(directory,`${id}.bin`);await writeFile(file,bytes);
 return {file,source:url,...size};
}

async function collect(){
 const dryRun=args.includes('--dry-run');
 const alone=await tryExclusiveRun(pool,locks.run);
 if(!alone){console.log(JSON.stringify({skipped:'another parts2world run is going'}));return;}
 const lock=await acquireSourceLock(pool,locks.source).catch(async error=>{await alone.release();throw error;});
 const client=newClient();
 try{
  const cooldownHours=Number(process.env.PARTS2WORLD_BLOCK_COOLDOWN_HOURS||0);
  if(cooldownHours>0){
   // The runs table has no lane column: the latest parts2world run of any lane decides.
   const last=(await pool.query<{outcome:string|null;at:Date}>("SELECT outcome,COALESCE(finished_at,started_at) AS at FROM enrichment_source_runs WHERE source='parts2world' ORDER BY started_at DESC LIMIT 1")).rows[0];
   if(last?.outcome==='blocked'&&blockCooldownActive(last.at,cooldownHours)){console.log(JSON.stringify({skipped:'block-cooldown'}));return;}
  }
  await client.preflight();
  if(!dryRun){const flushed=await flush();if(flushed.imported||flushed.skipped)console.log(JSON.stringify({pendingWritten:flushed}));}
  const done=await entries(),limit=Number(option('limit')||50),retry=args.includes('--retry');
  const ids=option('ids')?(await readFile(option('ids')!,'utf8')).split(/\s+/).filter(Boolean):null;
  if(status==='pending')await pool.query('SELECT enrichment_product_states_sync()');
  // The other egress's worker walks the same queue (#1082): rows it already tried are left to it (#1094).
  // Taken before `other` is read, and record() appends the checkpoint line before inserting the attempt, so the in-run skip has no gap (#1469).
  // Exception (#1484): a held second-529 row has no attempt row for up to ~25 requests, so the other egress's worker may ask it again; accepted, the verdicts agree.
  const startedAt=(await pool.query<{at:Date}>('SELECT now() AS at')).rows[0].at;
  const other=retry||ids?new Map<string,Entry>():await storeFor(viaProxy?'direct':'proxy').latest();
  const open=(row:Row)=>openRow(done.get(row.id),other.get(row.id),retry);
  const queued=(await pool.query<Row>(queueSql(Boolean(ids)),ids?[status,ids]:[status])).rows.filter(open);
  // Matched Dinamik price-list-only codes take their share of a pending pass (#1075).
  const share=status==='pending'&&!ids?priceOnlyShare(option('price-only-share')):0;
  const priceOnly=share>0?(await pool.query<Row>(priceOnlyArticleQueueSql(viaProxy))).rows.filter(open):[];
  const rows=interleaveByShare(queued,priceOnly,share).slice(0,limit);
  const catalog=new Map((await pool.query<CatalogType>(`SELECT t.id,b.name AS brand,m.name AS model,t.name,t.fuel_type,t.cc,t.hp,t.kwt,
   to_char(t.year_of_constr_from,'YYYY-MM') AS date_from,to_char(t.year_of_constr_to,'YYYY-MM') AS date_to
   FROM vehicle_types t JOIN vehicle_models m ON m.id=t.model_id JOIN vehicle_brands b ON b.id=m.brand_id`)).rows.map(t=>[t.id,t]));
  // parts2world names no categories; the part type takes Trodo's (#852). Every write replaces the product's category
  // links, so a re-collection without them would drop what backfill-types wrote.
  const dictionary=await loadTypeCategoriesOrEmpty(pool);
  let storeTypes=!dryRun;
  console.log(JSON.stringify({collecting:rows.length,status,egress,checkpoint:checkpointMode()==='db'?'db':checkpoint,intervalMs:client.intervalMs}));
  // A full queue pass is shown with its progress on the admin page (#403); an --ids pick is not a run.
  const finishRun=dryRun||ids?null:await startSourceRun(pool,'parts2world',status,rows.length);
  let index=0,outcome:RunOutcome='failed';
  const guard=new OutageGuard(),runCollected:{url?:string;at:string}[]=[];
  const recordHeld=async(rows:readonly Held[])=>{for(const held of rows){
   await record({supplierItemId:held.id,...unavailableEntry(held.message,true)},held.queue);
   console.log(`${held.id} → bulunamadı (ikinci HTTP 529, makale parts2world'de yok)`);}};
  // Asks the canary (#1484). A 404/null answer counts as healthy: the site answered, the 529s are per article.
  // Healthy: the held rows become not_found. Outage or block: they stay unrecorded (open for the next pass), the run stops.
  const askCanary=async(lastId:string,lastQueue:string)=>{
   const result=await runCanary(path=>client.articleInfo(path),canaryPaths(runCollected,[...done.values()]));
   if(result.status==='healthy'){await recordHeld(guard.canaryHealthy());console.log("canary sağlıklı: ardışık 529'lar makaleye özgü, devam");return true;}
   guard.canaryFailed();
   if(result.status==='blocked'){
    if(!dryRun)await recordAttempt(pool,'parts2world',lastQueue,lastId,'blocked');
    console.error(`canary engellendi (${String(result.error)}), koşu durduruldu`);
   }else console.error(`ardışık HTTP 529 ve canary de başarısız (${String(result.error)}): parts2world genelinde arıza, koşu durduruldu (satırlar sonraki geçişte yeniden sorulur)`);
   process.exitCode=2;outcome='blocked';return false;
  };
  const maxMinutes=option('max-minutes')?Number(option('max-minutes')):undefined;
  if(maxMinutes!==undefined&&!(maxMinutes>0))throw Error('--max-minutes must be a positive number');
  const budget=runBudget({maxMinutes}),stop=maxMinutes!==undefined?stopSignal():{stopped:()=>false};
  try{
  for(const row of rows){
   // The current row is finished; the run then closes as stopped (never as failed) and exits 0.
   if(budget.expired()||stop.stopped()){outcome='stopped';console.log(JSON.stringify({stopped:budget.expired()?'max-minutes':'signal',index}));break;}
   index++;
   const queue=row.priceOnly?'price_only':status;
   // The row list is fixed at the start; a job another worker or source has written since costs no request (#1094),
   // nor does a row the other egress's worker tried during this run (#1469).
   if(!dryRun&&(await (ids?pool.query('SELECT 1 FROM product_enrichment_jobs WHERE supplier_item_id=$1 AND status=$2',[row.id,status]):pool.query(rowStillOpenSql,[row.id,status,startedAt]))).rowCount===0)continue;
   try{
    const ids={articleId:row.articleId,linkId:row.linkId,vehicleTypeId:row.vehicleTypeId};
    const answer=await client.articleInfo(articleInfoPath(row.articleId,row.linkId,row.vehicleTypeId));
    await recordHeld(guard.otherAnswer());
    const info=parseArticleInfo(answer);
    const type=info&&articleType(info);
    // The name is a fact of the article, whatever the identity check says; a schema without the table only warns.
    if(info&&storeTypes)await saveArticleType(pool,{articleId:row.articleId,linkId:row.linkId,brand:info.brand,partNumber:info.name,spareInfo:type})
     .catch(error=>{if((error as {code?:string}).code!=='42P01')throw error;storeTypes=false;
      console.warn('Uyarı: parts2world_article_types tablosu yok; parça tipleri saklanmayacak (npm run db:setup)');});
    const basis=info&&identifyBasis(row,info);
    if(!info||!basis){
     await record({supplierItemId:row.id,outcome:'not_found',error:info?`answer names ${info.brand} ${info.name}`:'no article for the archived ids'},queue);
     console.log(`${index} ${row.code} → bulunamadı${info?` (yanıt: ${info.brand} ${info.name})`:''}`);continue;
    }
    // Through an OE number only the part code's maker's vehicles apply (#401): the article may serve many makers.
    const makers=basis.type!=='oem_reference'?null:basis.referenceSource==='supplier_oem'?oemBrandMakers(info.oenNumbers,basis.reference):partCodeMakers(row),listed=info.applicability||[];
    const applicability=makers?makerApplicability(listed,makers,catalog):listed;
    if(makers&&listed.length&&!applicability.length){
     await record({supplierItemId:row.id,outcome:'not_found',error:`no ${makers.join('/')} vehicle among the ${listed.length} of ${info.brand} ${info.name}`},queue);
     console.log(`${index} ${row.code} → bulunamadı (${info.brand} ${info.name}: ${makers.join('/')} aracı yok)`);continue;
    }
    const vehicle=buildVehicles(applicability,catalog),built=buildData(info,vehicle.vehicles,categoriesForType(dictionary,type?typeSlug(type):null));
    const data=basis.type==='oem_reference'?oemMatchedData(built,makers,basis.reference):built;
    const image=await downloadImage(client,imageUrl(info),row.id);
    if(image){data.imageWidth=image.width;data.imageHeight=image.height;}
    const complete=parts2worldComplete({image:Boolean(image),vehicles:data.vehicles.length,invalid:vehicle.invalid.length});
    const pkg=enrichmentImportSchema.parse({supplierItemId:row.id,supplierCode:row.code,supplierBrand:row.brand,source:productUrl(ids),
     sourceMethod:`parts2world.com TecDoc API adapter v1; ${basis.type==='exact_part'?'exact brand/part verified':`OE number ${basis.type==='oem_reference'&&basis.referenceSource==='supplier_oem'?basis.reference+' of the supplier':row.code} listed by the article`}; archived article ${row.articleId}/${row.linkId}; catalog types ${vehicle.known}/${vehicle.total}; invalid rows ${vehicle.invalid.length}${image?'':'; no image'}${makers?`; vehicles of ${makers.join('/')} only`:''}${basis.type==='oem_reference'?'; other-article data dropped':''}${data.vehicles.length?'':'; no vehicles listed'}`,
     manufacturer:info.brand,partNumber:info.name,matchBasis:basis,imageFile:image?.file,imageSource:image?.source,completeness:complete?'complete':'partial',data});
    const counts={image:Boolean(image),categories:data.categories.length,oems:Object.values(data.oemNumbers).flat().length,crossReferences:Object.values(data.crossReferences).flat().length,
     specifications:data.specifications.length,vehicles:data.vehicles.length,known:vehicle.known,total:vehicle.total,invalid:vehicle.invalid.length};
    await record({supplierItemId:row.id,outcome:'collected',url:pkg.source,counts,package:pkg},queue);runCollected.push({url:pkg.source,at:new Date().toISOString()});
    const written=dryRun?'toplandı':await write({supplierItemId:row.id,package:pkg})==='imported'?`yazıldı (${complete?'tamamlandı':'kısmi'})`:'yazılmadı';
    console.log(`${index} ${row.code} → ${info.brand} ${info.name} · kategori ${counts.categories} · OEM ${counts.oems} · muadil ${counts.crossReferences} · özellik ${counts.specifications} · araç ${vehicle.known}/${vehicle.total} katalogda · görsel ${image?'var':'yok'} · ${written}`);
   }catch(error){
    if(error instanceof SourceBlocked){if(!dryRun)await recordAttempt(pool,'parts2world',queue,row.id,'blocked');console.error(String(error));process.exitCode=2;outcome='blocked';break;}
    // Unreachable site (#1696): no outcome is recorded for the row, it stays open for the next run.
    if(error instanceof SourceUnreachable){console.error('parts2world.com ulaşılamıyor; koşu durduruldu:',String(error));process.exitCode=2;break;}
    if(error instanceof DatabaseUnavailable||connectionError(error)){console.error('Veritabanı bağlantısı yok:',String(error));process.exitCode=2;break;}
    if(error instanceof ArticleUnavailable){
     const seen=seen529(done.get(row.id),other.get(row.id));
     const result=guard.answer529({id:row.id,queue,message:error.message},seen);
     if(result.record){
      const entry=unavailableEntry(error.message,false);
      await record({supplierItemId:row.id,...entry},queue);
      console.log(`${index} ${row.code} → hata: ${error.message}`);
     }else console.log(`${index} ${row.code} → ikinci HTTP 529, karar bekletiliyor (${guard.streak}/${guard.limit})`);
     if(result.askCanary&&!await askCanary(row.id,queue))break;
     continue;
    }
    await record({supplierItemId:row.id,outcome:'error',error:failureText(error)},queue);console.log(`${index} ${row.code} → hata: ${failureText(error)}`);
    if(guard.otherFailure().askCanary&&!await askCanary(row.id,queue))break;
   }
  }
  if(!process.exitCode&&outcome!=='stopped'){
   const last=guard.heldRows.at(-1);
   if(!last||await askCanary(last.id,last.queue))outcome='complete';
  }
  }finally{await finishRun?.(outcome);}
 }finally{await lock.release();await alone.release();}
 console.log(JSON.stringify({requests:client.requests}));
}

/** Products already written through an OE number keep only the maker's vehicles (#401) and no other-article data
 *  (#422: EAN, properties, cross references, other makers' OE numbers). The stored package is imported again (its image
 *  stays); one left with no vehicle goes back to pending. */
async function trimOemVehicles(){
 const dryRun=args.includes('--dry-run'),counts={checked:0,unknownMaker:0,unchanged:0,trimmed:0,removedVehicles:0,strippedData:0,noneLeft:0};
 const rows=(await pool.query(`SELECT e.supplier_item_id AS id,e.supplier_code,e.supplier_brand,e.source_url,e.source_method,e.manufacturer,
   e.manufacturer_part_number,e.payload,e.match_basis,j.status,${supplierColumns}
  FROM product_enrichments e JOIN product_enrichment_jobs j USING(supplier_item_id) JOIN supplier_items s ON s.id=e.supplier_item_id
  WHERE e.source_url LIKE 'https://www.parts2world.com/%' AND e.match_basis->>'type'='oem_reference' ORDER BY 1`)).rows;
 const noneLeft:string[]=[];
 for(const row of rows){
  counts.checked++;
  const supplierOem=row.match_basis.referenceSource==='supplier_oem';
  const makers=supplierOem?oemBrandMakers(oemList(row.payload.oemNumbers),row.match_basis.reference):partCodeMakers(row);
  if(!makers)counts.unknownMaker++;
  const vehicles=row.payload.vehicles as {model:string}[],kept=makers?vehicles.filter(v=>madeBy(makers,v.model)):vehicles;
  const data=oemMatchedData({...row.payload,vehicles:kept},makers,row.match_basis.reference);
  const stripped=JSON.stringify([data.specifications,data.crossReferences,data.oemNumbers])!==JSON.stringify([row.payload.specifications,row.payload.crossReferences,row.payload.oemNumbers]);
  if(kept.length===vehicles.length&&!stripped){counts.unchanged++;continue;}
  if(makers&&vehicles.length&&!kept.length){
   // None of the article's vehicles is the maker's: the number belongs to another maker. The product goes back to
   // pending without this data; collect now answers it as not found.
   counts.noneLeft++;noneLeft.push(`${row.id} ${row.code} → ${row.manufacturer} ${row.manufacturer_part_number} (${vehicles.length})`);
   if(!dryRun){const client=await pool.connect();
    try{await client.query('BEGIN');await lockFitmentSync(client);
     for(const table of ['product_vehicle_fitments','product_source_categories','product_enrichments'])
      await client.query(`DELETE FROM ${table} WHERE supplier_item_id=$1`,[row.id]);
     await client.query(`UPDATE product_enrichment_jobs SET status='pending',last_error=$2,updated_at=now() WHERE supplier_item_id=$1`,
      [row.id,`parts2world OE match lists no ${makers.join('/')} vehicle (#401)`]);
     await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
   continue;
  }
  if(kept.length<vehicles.length){counts.trimmed++;counts.removedVehicles+=vehicles.length-kept.length;}
  if(stripped)counts.strippedData++;
  const method=[row.source_method,makers&&!row.source_method.includes('only')?`vehicles of ${makers.join('/')} only`:null,
   row.source_method.includes('article data dropped')?null:'other-article data dropped'].filter(Boolean).join('; ');
  if(!dryRun)await importEnrichments(pool,[{supplierItemId:row.id,supplierCode:row.supplier_code,supplierBrand:row.supplier_brand,source:row.source_url,
   sourceMethod:method,manufacturer:row.manufacturer,partNumber:row.manufacturer_part_number,
   matchBasis:row.match_basis,completeness:row.status==='complete'?'complete':'partial',data}],matcher);
 }
 console.log(JSON.stringify({dryRun,...counts,noneLeft},null,1));
}

/** Part type names for the articles of enrichments written before #852: one article-info call per article, only the
 *  name is stored. Runs under collect's locks, so it never adds to another parts2world client. */
async function fetchTypes(){
 await requireEnrichmentSchema(pool,['source_categories','source_category_labels','product_type_categories','parts2world_article_types']);
 const alone=await tryExclusiveRun(pool,locks.run);
 if(!alone){console.log(JSON.stringify({skipped:'another parts2world run is going'}));return;}
 const lock=await acquireSourceLock(pool,locks.source).catch(async error=>{await alone.release();throw error;});
 const client=newClient();
 const counts={remainingBefore:0,fetched:0,named:0,noArticle:0,invalid:0,errors:0,rowsCovered:0,mapped:0};
 // Transient failures (network, HTTP 5xx) stay unwritten for the next run; a run of them is an outage, and the run stops
 // rather than hold both locks for hours.
 const maxConsecutiveErrors=10;let consecutiveErrors=0;
 const unmapped=new Map<string,number>();
 try{
  await client.preflight();
  const dictionary=await loadTypeCategoriesOrEmpty(pool),limit=Number(option('limit')||50);
  if(!Number.isInteger(limit)||limit<1)throw Error('--limit must be a positive integer');
  const pending=await pendingArticleTypes(pool,{retry:args.includes('--retry'),uncategorized:args.includes('--uncategorized')});
  counts.remainingBefore=pending.length;
  const jobs=pending.slice(0,limit);
  console.log(JSON.stringify({fetching:jobs.length,egress,remainingBefore:pending.length,intervalMs:client.intervalMs}));
  for(const [index,job] of jobs.entries()){
   try{
    const answer=articleTypeAnswer(await client.articleInfo(articleInfoPath(job.articleId,job.linkId,job.vehicleTypeId)));
    const info=answer.kind==='article'?answer.info:null,type=answer.kind==='article'?answer.type:null;
    await saveArticleType(pool,{articleId:job.articleId,linkId:job.linkId,brand:info?.brand??null,partNumber:info?.name??null,spareInfo:type});
    counts.fetched++;consecutiveErrors=0;
    if(answer.kind==='none')counts.noArticle++;
    if(answer.kind==='invalid'){counts.invalid++;console.error(`${job.articleId}/${job.linkId} → geçersiz yanıt: ${answer.error}`);}
    if(type){
     counts.named++;counts.rowsCovered+=job.rows;
     if(categoriesForType(dictionary,typeSlug(type)).length)counts.mapped+=job.rows;else unmapped.set(type,(unmapped.get(type)??0)+job.rows);
    }
   }catch(error){
    if(error instanceof SourceBlocked||error instanceof SourceUnreachable){console.error(String(error));process.exitCode=2;break;}
    if(connectionError(error)){console.error('Veritabanı bağlantısı yok:',String(error));process.exitCode=2;break;}
    counts.errors++;consecutiveErrors++;console.error(`${job.articleId}/${job.linkId} → hata: ${error}`);
    if(consecutiveErrors>=maxConsecutiveErrors){console.error(`Art arda ${consecutiveErrors} hata; koşu durduruldu`);process.exitCode=2;break;}
   }
   if((index+1)%100===0)console.log(`${index+1}/${jobs.length} · adlı ${counts.named} · makale yok ${counts.noArticle} · geçersiz ${counts.invalid} · hata ${counts.errors}`);
  }
 }finally{await lock.release();await alone.release();}
 console.log(JSON.stringify({...counts,mappedShare:counts.rowsCovered?Number((counts.mapped/counts.rowsCovered).toFixed(3)):0,requests:client.requests},null,1));
 for(const [type,rows] of [...unmapped].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,50))console.log(String(rows).padStart(6)+'  '+type);
}

/** One article-info request, no preflight, no database, no writes: is the site (from this IP) answering? */
async function probe(){
 const client=new Parts2WorldClient(0,0,undefined,undefined,0),startedAt=Date.now();
 let status:number|null=null,bytes=0,failure:unknown;
 try{const answer=await client.articleInfo(CANARY_PATH);status=answer===null?404:200;bytes=answer===null?0:JSON.stringify(answer).length;}
 catch(error){failure=error;status=Number(/HTTP (\d{3})/.exec(String(error))?.[1])||null;}
 const outcome=probeOutcome(failure);
 console.log(JSON.stringify({ok:outcome.ok,status,ms:Date.now()-startedAt,bytes,...failure?{error:String(failure).slice(0,200)}:{}}));
 process.exitCode=outcome.exit;
}

async function report(){
 const all=[...(await entries()).values()],by=(outcome:string)=>all.filter(e=>e.outcome===outcome).length;
 const counts=all.flatMap(e=>e.counts?[e.counts]:[]),sum=(key:'vehicles'|'known'|'total'|'invalid')=>counts.reduce((total,c)=>total+c[key],0);
 const queue=(await pool.query<{status:string;count:number}>(`SELECT j.status,count(*)::int AS count FROM parts2world_job_articles m
  JOIN product_enrichment_jobs j USING(supplier_item_id) GROUP BY 1 ORDER BY 2 DESC`)).rows;
 console.log(JSON.stringify({checkpoint,source:PARTS2WORLD,total:all.length,collected:by('collected'),imported:by('imported'),skipped:by('skipped'),notFound:by('not_found'),errors:by('error'),
  withImages:counts.filter(c=>c.image).length,withVehicles:counts.filter(c=>c.vehicles).length,vehicles:sum('vehicles'),catalogTypes:sum('known'),sourceTypes:sum('total'),invalidRows:sum('invalid'),
  matchedJobs:Object.fromEntries(queue.map(r=>[r.status,r.count]))},null,1));
}

try{
 if(command==='index')await index();else if(command==='match')await match();else if(command==='index-oems')await indexOems();
 else if(command==='collect')await collect();else if(command==='trim-oem-vehicles')await trimOemVehicles();
 else if(command==='probe')await probe();else if(command==='fetch-types')await fetchTypes();else if(command==='report')await report();
 else throw Error('Usage: parts2world-enrichment.ts index --file F|match|index-oems --file F|collect --status partial|pending|not_found [--max-minutes N]|probe|fetch-types [--limit N] [--retry] [--uncategorized]|trim-oem-vehicles|report');
}finally{await pool.end();}
