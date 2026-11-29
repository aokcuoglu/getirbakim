/** Matches the local parts2world catalog clone to our open products (#1507) and feeds the matched articles into the
 *  existing collect queue (public.parts2world_articles / _article_oems -> parts2world_job_articles). */
import type {Pool,PoolClient} from 'pg';
import {matchesSupplierPart,partCodeOems,supplierOemReferences} from '../store/enrichment-contract';
import {partCodeMakers} from './parts2world-adapter';
import {candidateKeys,oemKey,rebuildJobArticles,supplierColumns} from './parts2world-match';

/** Only these job statuses are matched: never complete, and not review (a person is looking at those). */
export const TARGET_JOB_STATUSES=['pending','not_found','partial'] as const;
export type MatchRow={id:string;status:string;code:string;brand:string;oem:string;make:string;masterBrand:string|null;barcodes:string[]};
export type CatalogMatch={supplierItemId:string;articleId:number;basis:'part_number'|'oe'|'ean';reference:string|null;queued:boolean};
const KEY_CHUNK=5000;
export type Lookups={byKey:Map<string,{articleId:number;brand:string;part:string}>;byOe:Map<string,number>;byEan:Map<string,number>};

/** TypeScript port of gtin_valid() in db/product-matching.sql: 8 or 12-14 digits, not all zeros, GS1 check digit. */
export function gtinValid(code:string){
 if(!/^([0-9]{8}|[0-9]{12,14})$/.test(code)||/^0+$/.test(code))return false;
 const digits=code.padStart(14,'0');let sum=0;
 for(let i=1;i<=13;i++)sum+=Number(digits[i-1])*(i%2===1?3:1);
 return (10-sum%10)%10===Number(digits[13]);
}
/** The OE references of a row in match order: its part code's own (TAIWAN only when the maker is known), then the supplier's. */
export function oeReferences(row:MatchRow){
 const own=row.brand!=='TAIWAN'||partCodeMakers(row)?partCodeOems(row.brand,row.code).map(r=>oemKey(r.reference)):[];
 return [...new Set([...own,...supplierOemReferences(row.oem)].filter(ref=>ref.length>=5))];
}
export const rowBarcodes=(row:MatchRow)=>[...new Set(row.barcodes.map(v=>(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'')).filter(v=>v.length>=7&&gtinValid(v)))];

/** One match per open row, by the first basis that hits: part number (brand + part rule, confirmed), OE number, EAN.
 *  Rows outside the target statuses yield nothing. EAN matches are reported but not queued (no EAN basis in the import contract). */
export function pickMatches(rows:MatchRow[],lookups:Lookups):CatalogMatch[]{
 const matches:CatalogMatch[]=[];
 for(const row of rows){
  if(!(TARGET_JOB_STATUSES as readonly string[]).includes(row.status))continue;
  const keyHit=candidateKeys(row).map(key=>lookups.byKey.get(key)).find(article=>article&&matchesSupplierPart(row.brand,row.code,article.brand,article.part,row.masterBrand));
  if(keyHit){matches.push({supplierItemId:row.id,articleId:keyHit.articleId,basis:'part_number',reference:null,queued:true});continue;}
  const ref=oeReferences(row).find(r=>lookups.byOe.has(r));
  if(ref){matches.push({supplierItemId:row.id,articleId:lookups.byOe.get(ref)!,basis:'oe',reference:ref,queued:true});continue;}
  const ean=rowBarcodes(row).find(code=>lookups.byEan.has(code));
  if(ean)matches.push({supplierItemId:row.id,articleId:lookups.byEan.get(ean)!,basis:'ean',reference:ean,queued:false});
 }
 return matches;
}

/** Reads the lookups the rows can hit: key pairs on the btree index, OE and EAN keys on the GIN indexes (lowest article id wins).
 *  The GIN lookups are one probe per value: min(article_id) behind OFFSET 0 keeps the planner from flattening the subquery into
 *  a join, which would scan the table instead of using the `@>` index. */
async function lookupsFor(db:Pick<Pool,'query'>,rows:MatchRow[]):Promise<Lookups>{
 const keys=[...new Set(rows.flatMap(row=>candidateKeys(row)))].map(k=>k.split('|') as [string,string]);
 const oes=[...new Set(rows.flatMap(oeReferences))],eans=[...new Set(rows.flatMap(rowBarcodes))];
 const byKey=new Map<string,{articleId:number;brand:string;part:string}>();
 for(let at=0;at<keys.length;at+=KEY_CHUNK){
  const chunk=keys.slice(at,at+KEY_CHUNK);
  for(const a of (await db.query<{brand_key:string;part_key:string;article_id:string;brand:string;part_number:string}>(
   `SELECT DISTINCT ON (a.brand_key,a.part_key) a.brand_key,a.part_key,a.article_id::text,a.brand,a.part_number
    FROM unnest($1::text[],$2::text[]) AS k(b,p) JOIN parts2world.articles a ON a.brand_key=k.b AND a.part_key=k.p ORDER BY a.brand_key,a.part_key,a.article_id`,
   [chunk.map(k=>k[0]),chunk.map(k=>k[1])])).rows)byKey.set(`${a.brand_key}|${a.part_key}`,{articleId:Number(a.article_id),brand:a.brand,part:a.part_number});
 }
 const lateral=async(column:'oe_keys'|'eans',values:string[])=>{
  const found=new Map<string,number>();
  for(let at=0;at<values.length;at+=KEY_CHUNK)for(const r of (await db.query<{k:string;article_id:string|null}>(
   `SELECT k,(SELECT min(article_id)::text FROM (SELECT article_id FROM parts2world.articles WHERE ${column} @> ARRAY[k] OFFSET 0) hits) AS article_id
    FROM unnest($1::text[]) AS k`,[values.slice(at,at+KEY_CHUNK)])).rows)if(r.article_id)found.set(r.k,Number(r.article_id));
  return found;
 };
 return {byKey,byOe:await lateral('oe_keys',oes),byEan:await lateral('eans',eans)};
}

export type MatchReport={scanned:number;matched:number;byBasisStatus:Record<string,number>;queued:number;notQueued:number};
/** Rebuilds parts2world.article_matches for the open products and feeds the queued ones into the collect queue; a dry run only counts.
 *  With `options.client` the caller owns the transaction (tests roll it back); otherwise one is opened here. */
export async function matchCatalog(pool:Pool,options:{dryRun?:boolean;client?:PoolClient}={}){
 const db:Pick<Pool,'query'>=options.client??pool;
 const all:CatalogMatch[]=[],status=new Map<string,string>();let scanned=0,after='00000000-0000-0000-0000-000000000000';
 for(;;){
  const rows=(await db.query<MatchRow>(`SELECT j.supplier_item_id AS id,j.status,${supplierColumns},
    CASE WHEN s.supplier='dinamik' THEN ARRAY[s.product_data->>'barkod1',s.product_data->>'barkod2',s.product_data->>'barkod3'] ELSE ARRAY[]::text[] END AS barcodes
   FROM product_enrichment_jobs j JOIN supplier_items s ON s.id=j.supplier_item_id
   WHERE j.status=ANY($1::text[]) AND j.supplier_item_id>$2 ORDER BY j.supplier_item_id LIMIT 20000`,[TARGET_JOB_STATUSES,after])).rows;
  if(!rows.length)break;
  scanned+=rows.length;after=rows[rows.length-1].id;
  for(const row of rows)status.set(row.id,row.status);
  all.push(...pickMatches(rows,await lookupsFor(db,rows)));
 }
 const byBasisStatus:Record<string,number>={};
 for(const m of all){const key=`${m.basis}:${status.get(m.supplierItemId)}`;byBasisStatus[key]=(byBasisStatus[key]||0)+1;}
 const report:MatchReport={scanned,matched:all.length,byBasisStatus,queued:all.filter(m=>m.queued).length,notQueued:all.filter(m=>!m.queued).length};
 if(options.dryRun)return {report};
 const client=options.client??await pool.connect();
 try{
  if(!options.client)await client.query('BEGIN');
  await client.query('TRUNCATE parts2world.article_matches');
  for(let at=0;at<all.length;at+=5000){
   const chunk=all.slice(at,at+5000);
   await client.query(`INSERT INTO parts2world.article_matches(supplier_item_id,article_id,basis,reference,queued)
    SELECT * FROM unnest($1::uuid[],$2::bigint[],$3::text[],$4::text[],$5::boolean[])`,
    [chunk.map(m=>m.supplierItemId),chunk.map(m=>m.articleId),chunk.map(m=>m.basis),chunk.map(m=>m.reference),chunk.map(m=>m.queued)]);
  }
  // The lowest article id per key stands for it; an archive row of the same key wins (its ids are known to answer).
  const fed=await client.query(`INSERT INTO public.parts2world_articles(brand_key,part_key,brand,part_number,article_id,link_id,vehicle_type_id)
   SELECT DISTINCT ON (a.brand_key,a.part_key) a.brand_key,a.part_key,a.brand,a.part_number,a.article_id,a.first_link_id,a.first_car_id
   FROM parts2world.article_matches m JOIN parts2world.articles a USING (article_id) WHERE m.queued ORDER BY a.brand_key,a.part_key,a.article_id
   ON CONFLICT (brand_key,part_key) DO NOTHING`);
  // An OE match is reached through the article's link: the one the (possibly archived) key row carries.
  const oems=await client.query(`INSERT INTO public.parts2world_article_oems(oem_key,link_id)
   SELECT DISTINCT m.reference,p.link_id FROM parts2world.article_matches m JOIN parts2world.articles a USING (article_id)
   JOIN public.parts2world_articles p ON p.brand_key=a.brand_key AND p.part_key=a.part_key WHERE m.basis='oe' AND m.queued ON CONFLICT DO NOTHING`);
  if(!options.client)await client.query('COMMIT');
  const queue=await rebuildJobArticles(pool,options.client);
  return {report,fedArticles:fed.rowCount,fedOems:oems.rowCount,queue};
 }catch(error){if(!options.client)await client.query('ROLLBACK').catch(()=>undefined);throw error;}finally{if(!options.client)client.release();}
}
