// Photos for partial products whose data source had none: spareto.com is asked, skipped when it is the product's own
// data source (otoparcasan.com was dropped with its collection, #1492). A candidate is accepted on the same identity rules as the
// collectors (exact brand/part, an OE number in the page's OE table, or the supplier's part in the cross-reference
// table) and only its image is written; the product's vehicles, OEM numbers and specifications are left alone.
//   collect [--status partial] [--limit N] [--dry-run]   products without an image, one per master product; a product
//                 whose candidates have no photo is logged and not retried. A blocked source is left out for the rest
//                 of the run; the run stops when every source is.
//                 --retry-no-image retries products logged as having no photo (#1076: spareto photos under images_webp were missed).
//                 Products whose own data source is a spareto page are left out before --limit (#1583): own-spareto
//                 handles them.
//   own-spareto [--limit N] [--max-minutes N] [--dry-run]   partial products whose own data source is a spareto page but
//                 that were saved without its photo (#1076): the stored page is read again (identity was verified when it
//                 was collected) and only its photo is written. One page per URL; checkpoint artifacts/image-fill/spareto-own.jsonl.
//   report        summarises the checkpoint
// Headless (AWS, #1567): ENRICHMENT_CHECKPOINT=db takes what was tried from enrichment_source_attempts instead of JSONL files
// (images only transiently under ENRICHMENT_WORK_DIR/image-fill; ENRICHMENT_KEEP_IMAGES=0 deletes them after the write);
// own-spareto records its items there too (queue partial, #1583). collect/own-spareto --max-minutes N stop cleanly (also
// on SIGTERM/SIGINT) and exit 0; SPARETO_BLOCK_COOLDOWN_HOURS skips the run while spareto's latest blocked attempt is younger.
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Pool} from 'pg';
import {imageSize,type Supplier} from '../src/modules/enrichment/otoparcasan-adapter';
import {SPARETO,findProduct as findSpareto,parseProductPage as parseSparetoPage} from '../src/modules/enrichment/spareto-adapter';
import {SparetoClient,SourceBlocked as SparetoBlocked} from '../src/modules/enrichment/spareto-client';
import {attachProductImage,type ImageFillResult} from '../src/modules/enrichment/image-fill';
import {recordAttempt,type FallbackSource} from '../src/modules/enrichment/source-attempts';
import {logClientErrors,tryExclusiveRun,withSourceLock} from '../src/modules/enrichment/source-lock';
import {appendCheckpoint,assertWorkDirForDb,checkpointMode,discardImage,latestBlockedAt,stageImage,triedFromAttempts,workDir} from '../src/modules/enrichment/attempt-checkpoint';
import {blockCooldownActive,runBudget,stopSignal} from '../src/modules/enrichment/parts2world-run-budget';
import {isPlaceholderImage} from '../src/modules/enrichment/placeholder-images';

const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
logClientErrors(pool,error=>console.error('Database connection lost:',String(error)));
const [command='report',...args]=process.argv.slice(2);
const option=(name:string)=>{const at=args.indexOf('--'+name);return at>=0?args[at+1]:undefined;};
const status=option('status')||'partial';
if(status!=='partial')throw Error('--status must be partial');
const dryRun=args.includes('--dry-run');
const mode=checkpointMode(),dbMode=mode==='db',keepImages=process.env.ENRICHMENT_KEEP_IMAGES!=='0';
if(dbMode&&(command==='collect'||command==='own-spareto'))assertWorkDirForDb();
const checkpoint=resolve(option('out')||(command==='own-spareto'?'artifacts/image-fill/spareto-own.jsonl':'artifacts/image-fill/results.jsonl'));
type Entry={supplierItemId:string;outcome:'image'|'no_image'|'error';source?:string;url?:string;result?:ImageFillResult;error?:string;at:string};
// Database mode has no checkpoint file: what was tried lives in enrichment_source_attempts (recordAttempt).
const record=(entry:Omit<Entry,'at'>)=>appendCheckpoint(mode,checkpoint,entry);
const imageDirectory=dbMode?resolve(workDir('image-fill'),'images'):resolve(checkpoint,'..','images');
async function entries(){
 const latest=new Map<string,Entry>();
 if(dbMode)return latest;
 try{for(const line of (await readFile(checkpoint,'utf8')).split('\n'))if(line.trim()){const e=JSON.parse(line) as Entry;latest.set(e.supplierItemId,e);}}
 catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 return latest;
}
const connectionError=(error:unknown)=>{const e=error as {code?:string;message?:string};
 return /^(08|57P0)/.test(e.code||'')||['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EHOSTUNREACH'].includes(e.code||'')
  ||/Connection terminated|connection timeout|Client has encountered a connection error|terminating connection/i.test(e.message||'');};

// One supplier row per master product (present rows first) among partial products without an image. Rows whose own
// data source is spareto are left out here, before DISTINCT ON and --limit (#1583): spareto is the only search source, so
// they would only take slots; own-spareto reads their stored page instead.
const candidateSql=`SELECT DISTINCT ON (COALESCE(ps.product_id,j.supplier_item_id)) j.supplier_item_id AS id,s.code,
 COALESCE(NULLIF(s.product_data->>'uk',''),supplier_item_brand(s.supplier,s.product_data),'') AS brand,COALESCE(s.product_data->>'oe','') AS oem,
 (SELECT b.name FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id WHERE sb.supplier=s.supplier AND sb.label=supplier_item_brand(s.supplier,s.product_data)) AS "masterBrand",
 split_part(e.source_url,'/',3) AS host
 FROM product_enrichment_jobs j JOIN product_enrichments e USING(supplier_item_id) JOIN supplier_items s ON s.id=j.supplier_item_id
 LEFT JOIN product_sources ps ON ps.supplier_item_id=s.id
 WHERE j.status='partial' AND e.image_id IS NULL AND s.code<>'' AND split_part(e.source_url,'/',3)<>$1
 ORDER BY COALESCE(ps.product_id,j.supplier_item_id),s.presence='present' DESC,j.supplier_item_id`;
type Candidate=Supplier&{id:string;host:string};

async function saveImage(bytes:Buffer|null,source:string,id:string){
 const size=bytes&&imageSize(bytes);
 // A listed source placeholder (#1098) is no photo: the product is saved without one.
 if(!bytes||!size||isPlaceholderImage(bytes))return null;
 const file=await stageImage(imageDirectory,id,bytes);
 return {file,source,...size};
}
type Found={url:string;basis:string;image:Awaited<ReturnType<typeof saveImage>>};
/** Each source's search: the verified page's photo, or null when nothing verified or the page has no photo. */
const sources:{key:FallbackSource;host:string;blocked:(error:unknown)=>boolean;search:(supplier:Candidate)=>Promise<Found|null>}[]=[];
function setup(){
 const spareto=new SparetoClient(Number(process.env.SPARETO_INTERVAL_MS||1500));
 sources.push({key:'spareto',host:new URL(SPARETO).hostname,blocked:error=>error instanceof SparetoBlocked,search:supplier=>withSourceLock(pool,'spareto-source',async()=>{
  const {found}=await findSpareto(spareto,supplier);
  if(!found)return null;
  const image=found.page.image?await saveImage(await spareto.image(found.page.image),found.page.image,supplier.id):null;
  return {url:SPARETO+found.path,basis:found.basis.type,image};
 })});
 return {requests:()=>({spareto:spareto.requests})};
}

/** collect and own-spareto: skipped during spareto's block cooldown and while another image fill runs (one lock for both). */
async function exclusive(run:()=>Promise<void>){
 const cooldownHours=Number(process.env.SPARETO_BLOCK_COOLDOWN_HOURS||0);
 if(cooldownHours>0&&blockCooldownActive(await latestBlockedAt(pool),cooldownHours)){console.log(JSON.stringify({skipped:'block-cooldown'}));return;}
 const alone=await tryExclusiveRun(pool,'image-fill');
 if(!alone){console.log(JSON.stringify({skipped:'another image fill is running'}));return;}
 try{await run();}finally{await alone.release();}
}
/** --max-minutes budget and the SIGTERM/SIGINT flag (always listened to in database mode). */
function runLimits(){
 const maxMinutes=option('max-minutes')?Number(option('max-minutes')):undefined;
 if(maxMinutes!==undefined&&!(maxMinutes>0))throw Error('--max-minutes must be a positive number');
 return {budget:runBudget({maxMinutes}),stop:maxMinutes!==undefined||dbMode?stopSignal():{stopped:()=>false}};
}
async function collectRows(){
 const {budget,stop}=runLimits();
 const done=await entries(),limit=Number(option('limit')||100),retryNoImage=args.includes('--retry-no-image');
 const attempted=dbMode?await triedFromAttempts(pool,'image-fill',retryNoImage):null;
 const rows=(await pool.query<Candidate>(candidateSql,[new URL(SPARETO).hostname])).rows.filter(row=>{
  if(attempted)return !attempted.has(row.id);
  const entry=done.get(row.id);return !entry||retryNoImage&&entry.outcome==='no_image';}).slice(0,limit);
 const clients=setup(),blocked=new Set<FallbackSource>();
 const counts={image:0,complete:0,noImage:0,errors:0};
 console.log(JSON.stringify({collecting:rows.length,status,checkpoint:dbMode?'enrichment_source_attempts':checkpoint,dryRun}));
 for(const [index,supplier] of rows.entries()){
  // The current product is finished; the run then ends cleanly (exit 0), the rest is asked on the next pass.
  if(budget.expired()||stop.stopped()){console.log(JSON.stringify({stopped:budget.expired()?'max-minutes':'signal',index}));break;}
  const label=`${index+1}/${rows.length} ${supplier.brand} ${supplier.code}`;
  let found:Found|null=null,searched=0;
  for(const source of sources){
   if(blocked.has(source.key)||source.host===supplier.host)continue;
   try{
    searched++;found=await source.search(supplier);
    // Database mode records a found photo only after it is attached: a failed or killed attach leaves the item to be asked again.
    if(!dryRun&&!(dbMode&&found?.image))await recordAttempt(pool,source.key,status,supplier.id,found?.image?'found':'not_found');
    if(found?.image){found={...found,url:found.url};break;}
    found=null;
   }catch(error){
    if(source.blocked(error)){blocked.add(source.key);console.error(String(error));if(!dryRun)await recordAttempt(pool,source.key,status,supplier.id,'blocked');continue;}
    if(connectionError(error))throw error;
    counts.errors++;await record({supplierItemId:supplier.id,outcome:'error',source:source.key,error:String(error)});
    // The file checkpoint remembers the error; database mode asks again only after a week.
    if(dbMode&&!dryRun)await recordAttempt(pool,source.key,status,supplier.id,'error');console.log(`${label} → ${source.key} hata: ${error}`);
   }
  }
  if(blocked.size===sources.length){console.error('Kaynak engelledi; koşu durdu');process.exitCode=2;break;}
  if(!searched)continue;
  if(!found){counts.noImage++;await record({supplierItemId:supplier.id,outcome:'no_image'});console.log(`${label} → görsel bulunamadı`);continue;}
  const image=found.image!;
  if(dryRun){counts.image++;await discardImage(mode,keepImages,image.file);console.log(`${label} → ${found.url} [${found.basis}] ${image.width}×${image.height} · toplandı`);continue;}
  let result:ImageFillResult;
  try{result=await attachProductImage(pool,{supplierItemId:supplier.id,...image});}finally{await discardImage(mode,keepImages,image.file);}
  if(dbMode)await recordAttempt(pool,'spareto',status,supplier.id,'found');
  if(result==='complete')counts.complete++;else if(result==='partial')counts.image++;
  await record({supplierItemId:supplier.id,outcome:'image',source:new URL(found.url).hostname,url:found.url,result});
  console.log(`${label} → ${found.url} [${found.basis}] ${image.width}×${image.height} · ${result==='complete'?'görsel eklendi, tamamlandı':result==='partial'?'görsel eklendi, kısmi kaldı':'yazılmadı'}`);
 }
 console.log(JSON.stringify({...counts,requests:clients.requests()}));
}


// Partial products collected from a spareto page that has a photo the adapter did not read before #1076.
const ownSparetoSql=`SELECT e.source_url AS url,array_agg(j.supplier_item_id ORDER BY j.supplier_item_id) AS ids
 FROM product_enrichment_jobs j JOIN product_enrichments e USING(supplier_item_id)
 WHERE j.status='partial' AND e.image_id IS NULL AND e.source_url LIKE '${SPARETO}/products/%'
 GROUP BY e.source_url ORDER BY e.source_url`;
// Database mode (#1583) records each item as a spareto attempt of the partial queue: found once the photo is attached,
// not_found when the page has none, error (asked again after a week), blocked (never counts; drives the cooldown).
async function ownSparetoPages(){
 const {budget,stop}=runLimits();
 const done=await entries(),limit=Number(option('limit')||1000000);
 const attempted=dbMode?await triedFromAttempts(pool,'image-fill'):null,tried=(id:string)=>attempted?attempted.has(id):done.has(id);
 const pages=(await pool.query<{url:string;ids:string[]}>(ownSparetoSql)).rows
  .map(page=>({...page,ids:dbMode?page.ids.filter(id=>!tried(id)):page.ids})).filter(page=>page.ids.some(id=>!tried(id))).slice(0,limit);
 const spareto=new SparetoClient(Number(process.env.SPARETO_INTERVAL_MS||1500)),counts={pages:0,image:0,complete:0,noImage:0,errors:0};
 const attempt=async(id:string,outcome:'found'|'not_found'|'error'|'blocked')=>{if(dbMode&&!dryRun)await recordAttempt(pool,'spareto',status,id,outcome);};
 console.log(JSON.stringify({ownSpareto:pages.length,checkpoint:dbMode?'enrichment_source_attempts':checkpoint,dryRun}));
 for(const [index,{url,ids}] of pages.entries()){
  if(budget.expired()||stop.stopped()){console.log(JSON.stringify({stopped:budget.expired()?'max-minutes':'signal',index}));break;}
  const label=`${index+1}/${pages.length} ${url}`;
  try{
   // One spareto client at a time (#371): the lock is held per page, so the pending pass can interleave.
   const image=await withSourceLock(pool,'spareto-source',async()=>{
    const html=await spareto.page(new URL(url).pathname);
    const photo=html?parseSparetoPage(html).image:null;
    return photo?{photo,bytes:await spareto.image(photo)}:null;
   });
   counts.pages++;
   if(!image?.bytes){counts.noImage+=ids.length;if(!dryRun)for(const id of ids){await record({supplierItemId:id,outcome:'no_image',source:'spareto.com',url});await attempt(id,'not_found');}console.log(`${label} → görsel yok`);continue;}
   for(const id of ids){
    const saved=await saveImage(image.bytes,image.photo,id);
    if(!saved){counts.noImage++;if(!dryRun){await record({supplierItemId:id,outcome:'no_image',source:'spareto.com',url});await attempt(id,'not_found');}continue;}
    if(dryRun){counts.image++;await discardImage(mode,keepImages,saved.file);continue;}
    let result:ImageFillResult;
    try{result=await attachProductImage(pool,{supplierItemId:id,...saved});}finally{await discardImage(mode,keepImages,saved.file);}
    await attempt(id,'found');
    if(result==='complete')counts.complete++;else if(result==='partial')counts.image++;
    await record({supplierItemId:id,outcome:'image',source:'spareto.com',url,result});
   }
   console.log(`${label} → ${ids.length} ürün · görsel ${dryRun?'bulundu (dry-run)':'eklendi'}`);
  }catch(error){
   if(error instanceof SparetoBlocked){console.error(String(error));await attempt(ids[0],'blocked');process.exitCode=2;break;}
   if(connectionError(error))throw error;
   counts.errors++;if(!dryRun)for(const id of ids){await record({supplierItemId:id,outcome:'error',source:'spareto.com',url,error:String(error)});await attempt(id,'error');}console.log(`${label} → hata: ${error}`);
  }
 }
 console.log(JSON.stringify({...counts,requests:spareto.requests}));
}

async function report(){
 if(dbMode){
  const {rows}=await pool.query<{outcome:string;items:number}>("SELECT outcome,count(DISTINCT supplier_item_id)::int AS items FROM enrichment_source_attempts WHERE source='spareto' AND queue='partial' GROUP BY 1 ORDER BY 1");
  console.log(JSON.stringify({source:'enrichment_source_attempts',partialQueue:Object.fromEntries(rows.map(row=>[row.outcome,row.items]))},null,1));return;
 }
 const all=[...(await entries()).values()],by=(outcome:string)=>all.filter(e=>e.outcome===outcome).length;
 console.log(JSON.stringify({checkpoint,total:all.length,images:by('image'),completed:all.filter(e=>e.result==='complete').length,noImage:by('no_image'),errors:by('error'),
  bySource:Object.fromEntries(['otoparcasan.com','spareto.com'].map(host=>[host,all.filter(e=>e.outcome==='image'&&e.source===host).length]))},null,1));
}

try{
 if(command==='collect')await exclusive(collectRows);else if(command==='own-spareto')await exclusive(ownSparetoPages);else if(command==='report')await report();
 else throw Error('Usage: enrichment-image-fill.ts collect|own-spareto|report');
}catch(error){
 if(connectionError(error)){console.error('Veritabanı bağlantısı yok:',String(error));process.exitCode=2;}else throw error;
}finally{await pool.end();}
