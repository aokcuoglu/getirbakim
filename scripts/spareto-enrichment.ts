// spareto.com enrichment: a fallback for products Trodo and otoparcasan.com could not find, and a second worker on
// the pending queue next to Trodo.
//   collect [--status pending|not_found|review|partial] [--limit N] [--ids file] [--retry] [--max-models N] [--dry-run]
//                 searches the part number and supplier OEM numbers, verifies the identity on the product page and
//                 writes image, specifications, reference numbers, vehicles and the part type's Trodo categories
//                 (product_type_categories dictionary) as each product is found. Vehicles
//                 load one fitment frame per model; past --max-models (default 150) the product stays partial.
//                 pending follows the Trodo catalog pass's tiers (in stock first), takes brands it has found before
//                 first and walks the rest of each tier from the other end, skips Trodo's unfinished run and runs
//                 alone (spareto-pending lock);
//                 products spareto cannot find stay pending for Trodo.
//                 --price-only-share F (or ENRICHMENT_PRICE_ONLY_SHARE, default 0) gives that share of the pending
//                 pass to Dinamik price-list-only codes of the brands enabled with enrichment:price-only (#1075);
//                 their searches are recorded under the price_only queue.
//                 Accepted identities: the same brand/part, an OE number the supplier names in the page's OE table,
//                 or the supplier's own brand/part in the page's cross-reference table (an equivalent part).
//                 partial re-collects products spareto already wrote as partial (e.g. before it collected vehicles)
//                 into its own checkpoint (artifacts/spareto/partial.jsonl); a result replaces the stored data only
//                 when it is complete or has more vehicles.
//   probe         one search page and one cdn image, no database and no writes; exit 0 healthy, 3 blocked, 2 other failure.
//   report        summarises the checkpoint (the attempts table in database mode)
// Headless (AWS, #1567): ENRICHMENT_CHECKPOINT=db keeps what was asked in enrichment_source_attempts instead of JSONL files
// (images only transiently under ENRICHMENT_WORK_DIR/spareto; ENRICHMENT_KEEP_IMAGES=0 deletes them after the write).
// collect --max-minutes N stops cleanly (also on SIGTERM/SIGINT) and exits 0; SPARETO_BLOCK_COOLDOWN_HOURS skips the run
// while the latest blocked attempt is younger. See docs/product-enrichment.md.
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {Pool} from 'pg';
import {SPARETO,buildData,findProduct as find,firstPhoto,searchPath,identify,improvesPartial,sparetoComplete,parseFitment,resolveVehicles,type FitmentRow,type ProductPage,type Supplier} from '../src/modules/enrichment/spareto-adapter';
import {SparetoClient,SourceBlocked} from '../src/modules/enrichment/spareto-client';
import {imageSize} from '../src/modules/enrichment/otoparcasan-adapter';
import {importEnrichments} from '../src/modules/enrichment/import';
import {recordAttempt} from '../src/modules/enrichment/source-attempts';
import {acquireSourceLock,logClientErrors,tryExclusiveRun,withSourceLock} from '../src/modules/enrichment/source-lock';
import {appendCheckpoint,assertWorkDirForDb,checkpointMode,discardImage,latestBlockedAt,stageImage,triedFromAttempts,workDir} from '../src/modules/enrichment/attempt-checkpoint';
import {blockCooldownActive,probeOutcome,runBudget,stopSignal} from '../src/modules/enrichment/parts2world-run-budget';
import {createMatcherCache} from '../src/modules/enrichment/matcher-cache';
import {pendingSuppliers,type PendingSupplier} from '../src/modules/enrichment/pending-queue';
import {interleaveStreams,priceOnlyShare,priceOnlySuppliers} from '../src/modules/enrichment/price-only-queue';
import {categoriesForType,loadTypeCategoriesOrEmpty,typeSlug} from '../src/modules/enrichment/type-categories';
import {enrichmentImportSchema} from '../src/modules/store/enrichment-contract';
import {createFitmentMatcher,type FitmentCatalogModel,type FitmentCatalogType} from '../src/modules/store/fitment-matcher';
import {isPlaceholderImage} from '../src/modules/enrichment/placeholder-images';

const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
logClientErrors(pool,error=>console.error('Database connection lost:',String(error)));
const [command='report',...args]=process.argv.slice(2);
const option=(name:string)=>{const at=args.indexOf('--'+name);return at>=0?args[at+1]:undefined;};
const statuses=['not_found','review','pending','partial'] as const;
const status=(option('status')||'not_found') as typeof statuses[number];
if(!statuses.includes(status))throw Error('--status must be pending, not_found, review or partial');
const mode=checkpointMode(),dbMode=mode==='db',keepImages=process.env.ENRICHMENT_KEEP_IMAGES!=='0';
if(dbMode&&command==='collect')assertWorkDirForDb();
const checkpoint=resolve(option('out')||(status==='partial'?'artifacts/spareto/partial.jsonl':'artifacts/spareto/results.jsonl'));
// Database mode has no checkpoint file: images wait in the work directory only until their package is written.
const imageDirectory=dbMode?resolve(workDir('spareto'),'images'):resolve(checkpoint,'..','images');
type Entry={supplierItemId:string;outcome:'collected'|'not_found'|'error'|'imported'|'skipped';at:string;url?:string;error?:string;
 counts?:{image:boolean;categories?:number;oems:number;crossReferences:number;specifications:number;basis:string;models?:number;modelsFetched?:number;vehicles?:number;resolved?:number;matched?:number;invalid?:number};package?:unknown};
const record=async(entry:Omit<Entry,'at'>,queue:string=status)=>{
 await appendCheckpoint(mode,checkpoint,entry);
 // The admin page reads searches from the database; a dry run leaves no trace there.
 if(!args.includes('--dry-run')&&(entry.outcome==='collected'||entry.outcome==='not_found'||entry.outcome==='error'))
  await recordAttempt(pool,'spareto',queue,entry.supplierItemId,entry.outcome==='collected'?'found':entry.outcome);};
/**
 * The latest entry per supplier item. The checkpoint is read line by line (it grew past V8's 512 MB string limit, #757)
 * and only packages still waiting to be written ('collected') stay in memory.
 */
async function entries(){
 const latest=new Map<string,Entry>();
 if(dbMode)return latest;
 try{await stat(checkpoint);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return latest;throw error;}
 for await(const line of createInterface({input:createReadStream(checkpoint),crlfDelay:Infinity}))if(line.trim()){const e=JSON.parse(line) as Entry;
  const merged=e.outcome==='imported'||e.outcome==='skipped'?{...latest.get(e.supplierItemId),...e}:e;
  if(merged.outcome!=='collected')delete merged.package;
  latest.set(e.supplierItemId,merged);}
 return latest;
}
// One supplier row per master product (present rows first); a product already enriched through another row is skipped.
const supplierSql=`SELECT DISTINCT ON (COALESCE(ps.product_id,j.supplier_item_id)) j.supplier_item_id AS id,s.code,
 COALESCE(NULLIF(s.product_data->>'uk',''),supplier_item_brand(s.supplier,s.product_data),'') AS brand,COALESCE(s.product_data->>'oe','') AS oem,
 (SELECT b.name FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id WHERE sb.supplier=s.supplier AND sb.label=supplier_item_brand(s.supplier,s.product_data)) AS "masterBrand"
 FROM product_enrichment_jobs j JOIN supplier_items s ON s.id=j.supplier_item_id LEFT JOIN product_sources ps ON ps.supplier_item_id=s.id
 WHERE j.status=$1 AND NOT EXISTS(SELECT 1 FROM product_sources other JOIN product_enrichment_jobs done ON done.supplier_item_id=other.supplier_item_id
  WHERE other.product_id=ps.product_id AND done.status IN ('complete','partial'))`;
// Partial products spareto wrote; a product another row completed is left alone.
const partialSql=`SELECT DISTINCT ON (COALESCE(ps.product_id,j.supplier_item_id)) j.supplier_item_id AS id,s.code,
 COALESCE(NULLIF(s.product_data->>'uk',''),supplier_item_brand(s.supplier,s.product_data),'') AS brand,COALESCE(s.product_data->>'oe','') AS oem,
 (SELECT b.name FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id WHERE sb.supplier=s.supplier AND sb.label=supplier_item_brand(s.supplier,s.product_data)) AS "masterBrand"
 FROM product_enrichment_jobs j JOIN product_enrichments e USING(supplier_item_id) JOIN supplier_items s ON s.id=j.supplier_item_id
 LEFT JOIN product_sources ps ON ps.supplier_item_id=s.id
 WHERE j.status=$1 AND e.source_url LIKE '${SPARETO}/%' AND NOT EXISTS(SELECT 1 FROM product_sources other JOIN product_enrichment_jobs done ON done.supplier_item_id=other.supplier_item_id
  WHERE other.product_id=ps.product_id AND done.status='complete')`;
// Pending products are read through pendingSuppliers (src/modules/enrichment/pending-queue.ts): the Trodo catalog
// pass's tiers, brands spareto finds and Trodo does not first (#380), products in an unfinished Trodo run left to it.

class DatabaseUnavailable extends Error {}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const connectionError=(error:unknown)=>{const e=error as {code?:string;message?:string};
 return /^(08|57P0)/.test(e.code||'')||['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EHOSTUNREACH'].includes(e.code||'')
  ||/Connection terminated|connection timeout|Client has encountered a connection error|terminating connection/i.test(e.message||'');};
const matcher=createMatcherCache();
// A product photo on the site's CDN (the test fixture's page); a 404 still proves the CDN answers.
const PROBE_IMAGE='https://cdn.spareto.com/variants/images_webp/004/280/479/medium/15-00105-FFA97E0C.webp?1794388879';
/** Writes one collected package; in file mode it is already in the checkpoint, so a database outage loses nothing. */
async function write(entry:{supplierItemId:string;package?:unknown}){
 for(const [attempt,delay] of [0,5000,30000,120000].entries()){
  if(delay){console.error(`Veritabanına yazılamadı, ${delay/1000} sn sonra tekrar (${attempt}/3)`);await sleep(delay);}
  try{
   // Another source may have enriched the job meanwhile; its result is kept.
   const open=(await pool.query("SELECT 1 FROM product_enrichment_jobs WHERE status IN ('pending','not_found','review') AND supplier_item_id=$1",[entry.supplierItemId])).rowCount;
   const stored=open?null:(await pool.query<{vehicles:number}>(`SELECT jsonb_array_length(COALESCE(e.payload->'vehicles','[]')) AS vehicles FROM product_enrichment_jobs j
    JOIN product_enrichments e USING(supplier_item_id) WHERE j.supplier_item_id=$1 AND j.status='partial' AND e.source_url LIKE '${SPARETO}/%'`,[entry.supplierItemId])).rows[0];
   if(!open&&!stored){await record({supplierItemId:entry.supplierItemId,outcome:'skipped',error:'job is no longer open'});return 'skipped';}
   const pkg=entry.package as {completeness:'complete'|'partial';data:{vehicles:unknown[]}};
   if(stored&&!improvesPartial(stored,{completeness:pkg.completeness,vehicles:pkg.data.vehicles.length})){
    await record({supplierItemId:entry.supplierItemId,outcome:'skipped',error:'no more data than the stored partial'});return 'skipped';}
   await importEnrichments(pool,[entry.package],matcher);
   await record({supplierItemId:entry.supplierItemId,outcome:'imported'});return 'imported';
  }catch(error){
   if(connectionError(error))continue;
   await record({supplierItemId:entry.supplierItemId,outcome:'skipped',error:String(error)});console.error(entry.supplierItemId,String(error));return 'skipped';
  }
 }
 throw new DatabaseUnavailable(dbMode?'Database unavailable; the package is not kept, so this product is asked again on a later run'
  :'Database unavailable; collected packages stay in the checkpoint and are written on the next run');
}
async function flush(){
 if(dbMode)return {imported:0,skipped:0};
 const pending=[...(await entries()).values()].filter(e=>e.outcome==='collected'&&e.package);
 const counts={imported:0,skipped:0};for(const entry of pending)counts[await write(entry)]++;
 return counts;
}
async function downloadImage(client:SparetoClient,url:string|null,id:string){
 if(!url)return null;
 const bytes=await client.image(url),size=bytes&&imageSize(bytes);
 // A listed source placeholder (#1098) is no photo: the product is saved without one.
 if(!bytes||!size||isPlaceholderImage(bytes))return null;
 const file=await stageImage(imageDirectory,id,bytes);
 return {file,source:url,...size};
}

const describe=(basis:NonNullable<ReturnType<typeof identify>>)=>basis.type==='exact_part'?'exact brand/part verified'
 :basis.type==='oem_reference'?'original OEM verified: '+basis.reference:`cross reference verified: ${basis.referenceBrand} ${basis.reference}`;
/** Suppliers to search: the status's whole list, or pending chunks read as the previous chunk is finished (#921), with
 *  the price-only share of Dinamik price-list-only codes woven in (#1075). */
async function* suppliers(done:Map<string,Entry>,attempted:Set<string>|null,limit:number,retry:boolean,ids:string[]|null):AsyncGenerator<Supplier&{id:string;priceOnly?:boolean}>{
 if(status!=='pending'){
  const rows=(await pool.query<Supplier&{id:string}>(`SELECT * FROM (${status==='partial'?partialSql:supplierSql}${ids?' AND j.supplier_item_id=ANY($2::uuid[])':''}
   ORDER BY COALESCE(ps.product_id,j.supplier_item_id),s.presence='present' DESC,j.supplier_item_id) x ORDER BY id`,ids?[status,ids]:[status])).rows
   .filter(row=>attempted?!attempted.has(row.id):retry?done.get(row.id)?.outcome!=='imported':!done.has(row.id)).slice(0,limit);
  yield* rows;return;
 }
 const tried=new Set(attempted??done.keys()),share=priceOnlyShare(option('price-only-share'));
 if(!(share>0)){yield* pendingSuppliers(pool,tried,limit);return;}
 let left=limit;
 for await(const supplier of interleaveStreams<PendingSupplier>(pendingSuppliers(pool,tried,limit),priceOnlySuppliers(pool,tried,limit),share)){
  yield supplier;if(--left<=0)return;
 }
}
async function vehicleRows(client:SparetoClient,page:ProductPage,maxModels:number){
 const rows:FitmentRow[]=[];let fetched=0;
 for(const frame of page.vehicleFrames.slice(0,maxModels)){
  try{const html=await client.page(frame.path);if(html){rows.push(...parseFitment(html,frame.make));fetched++;}}
  catch(error){if(error instanceof SourceBlocked)throw error;}
 }
 return {rows,fetched};
}
async function collect(){
 const dryRun=args.includes('--dry-run');
 const cooldownHours=Number(process.env.SPARETO_BLOCK_COOLDOWN_HOURS||0);
 if(cooldownHours>0&&blockCooldownActive(await latestBlockedAt(pool),cooldownHours)){console.log(JSON.stringify({skipped:'block-cooldown'}));return;}
 const maxMinutes=option('max-minutes')?Number(option('max-minutes')):undefined;
 if(maxMinutes!==undefined&&!(maxMinutes>0))throw Error('--max-minutes must be a positive number');
 const budget=runBudget({maxMinutes}),stop=maxMinutes!==undefined||dbMode?stopSignal():{stopped:()=>false};
 if(!dryRun){const flushed=await flush();if(flushed.imported||flushed.skipped)console.log(JSON.stringify({pendingWritten:flushed}));}
 const done=await entries(),limit=Number(option('limit')||50),retry=args.includes('--retry'),maxModels=Number(option('max-models')||150);
 // A pending pass ignores --retry, as in file mode.
 const attempted=dbMode?await triedFromAttempts(pool,status==='partial'?'partial':'open',retry&&status!=='pending'):null;
 const ids=option('ids')?(await readFile(option('ids')!,'utf8')).split(/\s+/).filter(Boolean):null;
 const models=(await pool.query<FitmentCatalogModel>('SELECT m.id,m.brand_id,m.name,b.name AS brand,b.display_name AS display_brand FROM vehicle_models m JOIN vehicle_brands b ON b.id=m.brand_id')).rows;
 const types=(await pool.query<FitmentCatalogType>(`SELECT id,model_id,name,cc,fuel_type,hp,kwt,to_char(year_of_constr_from,'YYYY-MM') AS date_from,
  to_char(year_of_constr_to,'YYYY-MM') AS date_to FROM vehicle_types`)).rows;
 const match=createFitmentMatcher(models,types);
 // spareto names no categories; the part type takes Trodo's (#851). Every write replaces the product's category links,
 // so a re-collection without them would drop what enrichment-categories backfill-types wrote.
 const dictionary=await loadTypeCategoriesOrEmpty(pool);
 const client=new SparetoClient(Number(process.env.SPARETO_INTERVAL_MS||1500));
 const alone=status==='pending'?await tryExclusiveRun(pool,'spareto-pending'):null;
 if(status==='pending'&&!alone){console.log(JSON.stringify({skipped:'another pending pass is running'}));return;}
 console.log(JSON.stringify({collecting:limit,status,checkpoint:dbMode?'enrichment_source_attempts':checkpoint}));
 let index=0;
 // One spareto client at a time: the pending pass yields between products, a queue pass holds the lock throughout.
 const whole=status==='pending'?null:await acquireSourceLock(pool,'spareto-source');
 /** Searches and writes one product; true when the run must stop. */
 const handle=async(supplier:Supplier&{id:string;priceOnly?:boolean})=>{
  const queue=supplier.priceOnly?'price_only':status;
  let imageFile:string|undefined;
  try{
   const {found,candidates}=await find(client,supplier);
   if(!found){await record({supplierItemId:supplier.id,outcome:'not_found',error:candidates?`${candidates} unverified candidates`:undefined},queue);
    console.log(`${index} ${supplier.code} → bulunamadı${candidates?` (${candidates} aday doğrulanamadı)`:''}`);return false;}
   const sourceRows=await vehicleRows(client,found.page,maxModels),vehicle=resolveVehicles(sourceRows.rows,models,types);
   const data=buildData(found.page,vehicle.vehicles,categoriesForType(dictionary,typeSlug(found.page.name))),image=await downloadImage(client,found.page.image,supplier.id);
   imageFile=image?.file;
   if(image){data.imageWidth=image.width;data.imageHeight=image.height;}
   const modelCount=found.page.vehicleFrames.length;
   const complete=sparetoComplete({models:modelCount,modelsFetched:sourceRows.fetched,invalid:vehicle.invalid.length,image:Boolean(image),vehicles:data.vehicles.length});
   const pkg=enrichmentImportSchema.parse({supplierItemId:supplier.id,supplierCode:supplier.code,supplierBrand:supplier.brand,source:SPARETO+found.path,
    sourceMethod:`spareto.com public HTTP adapter v2; ${describe(found.basis)}; vehicle models ${sourceRows.fetched}/${modelCount}; catalog-resolved ${vehicle.resolved}/${sourceRows.rows.length}; invalid rows ${vehicle.invalid.length}${image?'':'; no image'}${data.vehicles.length?'':'; no vehicles listed'}`,
    manufacturer:found.page.brand,partNumber:found.page.partNumber,matchBasis:found.basis,imageFile:image?.file,imageSource:image?.source,completeness:complete?'complete':'partial',data});
   const matched=data.vehicles.map(match).filter(row=>row.status==='matched').length;
   const counts={image:Boolean(image),categories:data.categories.length,oems:Object.values(data.oemNumbers).flat().length,crossReferences:Object.values(data.crossReferences).flat().length,specifications:data.specifications.length,basis:found.basis.type,
    models:modelCount,modelsFetched:sourceRows.fetched,vehicles:data.vehicles.length,resolved:vehicle.resolved,matched,invalid:vehicle.invalid.length};
   await record({supplierItemId:supplier.id,outcome:'collected',url:pkg.source,counts,package:pkg},queue);
   const written=dryRun?'toplandı':await write({supplierItemId:supplier.id,package:pkg})==='imported'?`yazıldı (${pkg.completeness==='complete'?'tamamlandı':'kısmi'})`:'yazılmadı';
   console.log(`${index} ${supplier.code} → ${pkg.source} [${found.basis.type}] ${found.page.brand} ${found.page.partNumber} · OEM ${counts.oems} · muadil ${counts.crossReferences} · özellik ${counts.specifications} · kategori ${counts.categories} · araç ${matched}/${counts.vehicles} eşleşti (model ${sourceRows.fetched}/${modelCount}) · görsel ${image?'var':'yok'} · ${written}`);
  }catch(error){
   if(error instanceof SourceBlocked&&!dryRun)await recordAttempt(pool,'spareto',queue,supplier.id,'blocked');
   if(error instanceof SourceBlocked||error instanceof DatabaseUnavailable){console.error(String(error));process.exitCode=2;return true;}
   if(connectionError(error)){console.error('Veritabanı bağlantısı yok:',String(error));process.exitCode=2;return true;}
   await record({supplierItemId:supplier.id,outcome:'error',error:String(error)},queue);console.log(`${index} ${supplier.code} → hata: ${error}`);
  }finally{
   // Database mode keeps no package to re-write later, so the image is no longer needed whatever the outcome.
   await discardImage(mode,keepImages,imageFile);
  }
  return false;
 };
 try{
  for await(const supplier of suppliers(done,attempted,limit,retry,ids)){
   // The current product is finished; the run then ends cleanly (exit 0), the rest is asked on the next pass.
   if(budget.expired()||stop.stopped()){console.log(JSON.stringify({stopped:budget.expired()?'max-minutes':'signal',index}));break;}
   index++;
   if(whole?await handle(supplier):await withSourceLock(pool,'spareto-source',()=>handle(supplier)))break;
  }
 }finally{await whole?.release();await alone?.release();}
 console.log(JSON.stringify({requests:client.requests}));
}

const sum=(counts:NonNullable<Entry['counts']>[],key:'vehicles'|'resolved'|'matched'|'invalid')=>counts.reduce((total,c)=>total+(c[key]||0),0);
/** Database mode keeps no per-package counts: the summary is the attempts table (searches, not writes). */
async function attemptsReport(){
 const {rows}=await pool.query<{queue:string|null;outcome:string;items:number;searches:number;last:Date}>(`SELECT queue,outcome,count(DISTINCT supplier_item_id)::int AS items,
  count(*)::int AS searches,max(attempted_at) AS last FROM enrichment_source_attempts WHERE source='spareto' GROUP BY 1,2 ORDER BY 1,2`);
 console.log(JSON.stringify({source:'enrichment_source_attempts',attempts:rows.map(row=>({...row,last:row.last.toISOString()}))},null,1));
}
/** One search page and one product photo from cdn.spareto.com: no database, no writes. Is the site (from this IP) answering? */
async function probe(){
 const client=new SparetoClient(0,0),startedAt=Date.now();
 let searchBytes=0,imageBytes=0,failure:unknown;
 try{
  const html=await client.page(searchPath('oil filter'));searchBytes=html?.length??0;
  // A photo the search page itself links: a fixed URL fails once spareto removes that photo (#1590).
  imageBytes=(await client.image((html&&firstPhoto(html))||PROBE_IMAGE))?.length??0;
 }catch(error){failure=error;}
 const outcome=probeOutcome(failure,error=>error instanceof SourceBlocked);
 console.log(JSON.stringify({ok:outcome.ok,ms:Date.now()-startedAt,searchBytes,imageBytes,...failure?{error:String(failure).slice(0,200)}:{}}));
 process.exitCode=outcome.exit;
}
async function report(){
 if(dbMode)return attemptsReport();
 const all=[...(await entries()).values()],by=(outcome:string)=>all.filter(e=>e.outcome===outcome).length;
 const counts=all.flatMap(e=>e.counts?[e.counts]:[]);
 console.log(JSON.stringify({checkpoint,total:all.length,collected:by('collected'),imported:by('imported'),skipped:by('skipped'),notFound:by('not_found'),errors:by('error'),
  unverifiedCandidates:all.filter(e=>e.outcome==='not_found'&&e.error).length,
  byBasis:Object.fromEntries(['exact_part','oem_reference','cross_reference'].map(b=>[b,counts.filter(c=>c.basis===b).length])),
  withImages:counts.filter(c=>c.image).length,withCategories:counts.filter(c=>c.categories).length,withSpecifications:counts.filter(c=>c.specifications).length,
  withVehicles:counts.filter(c=>c.vehicles).length,vehicles:sum(counts,'vehicles'),resolvedVehicles:sum(counts,'resolved'),matchedVehicles:sum(counts,'matched'),
  invalidRows:sum(counts,'invalid'),modelsCapped:counts.filter(c=>c.models!==undefined&&c.modelsFetched!==c.models).length},null,1));
}

try{
 if(command==='collect')await collect();else if(command==='probe')await probe();else if(command==='report')await report();
 else throw Error('Usage: spareto-enrichment.ts collect [--max-minutes N]|probe|report');
}finally{await pool.end();}
