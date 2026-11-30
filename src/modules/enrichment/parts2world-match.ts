import type {Pool,PoolClient} from 'pg';
import {manufacturerBrandKey,matchesSupplierPart,partCodeOems,supplierOemReferences,supplierPartKeys} from '../store/enrichment-contract';
import {partCodeMakers,type Supplier} from './parts2world-adapter';
import {CONSUMABLE_GROUP_IDS} from './parts2world-catalog';
// The parts2world match step (moved unchanged from scripts/parts2world-enrichment.ts, #1507): rebuilds
// parts2world_job_articles from the archived article index so the collect worker has its queue.
export const supplierColumns=`s.code,COALESCE(NULLIF(s.product_data->>'uk',''),supplier_item_brand(s.supplier,s.product_data),'') AS brand,COALESCE(s.product_data->>'oe','') AS oem,COALESCE(s.product_data->>'kull1s','') AS make,
 (SELECT b.name FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id WHERE sb.supplier=s.supplier AND sb.label=supplier_item_brand(s.supplier,s.product_data)) AS "masterBrand"`;


export const oemKey=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');

/** Key pairs a supplier row can name: its label and master brand with the code as given and with every leading word
 *  run dropped (a supplier prefix such as "BCH 0986…" or "VICTOR REINZ 61-…"); matchesSupplierPart decides which of
 *  them really names the article. */
export function candidateKeys(row:Supplier){
 const keys=new Set<string>();
 for(const brand of [row.brand,row.masterBrand])if(brand)for(const part of supplierPartKeys(row.code))keys.add(`${manufacturerBrandKey(brand)}|${part}`);
 return [...keys];
}
/** With a `client` the caller owns the transaction (tests); otherwise the queue is replaced in a transaction of its own. */
export async function rebuildJobArticles(pool:Pool,client?:PoolClient){
 const db=client??pool;
 const articles=new Map<string,{brand:string;part:string}>();
 for(const row of (await db.query<{brand_key:string;part_key:string;brand:string;part_number:string}>('SELECT brand_key,part_key,brand,part_number FROM parts2world_articles')).rows)
  articles.set(`${row.brand_key}|${row.part_key}`,{brand:row.brand,part:row.part_number});
 const found:{id:string;key:string;oem:string|null}[]=[];let viaOem=0,viaSupplierOem=0,scanned=0,after='00000000-0000-0000-0000-000000000000';
 for(;;){
  const rows=(await db.query<Supplier&{id:string}>(`SELECT j.supplier_item_id AS id,${supplierColumns} FROM product_enrichment_jobs j JOIN supplier_items s ON s.id=j.supplier_item_id
   WHERE j.status IN ('pending','partial','not_found','review') AND j.supplier_item_id>$1 ORDER BY j.supplier_item_id LIMIT 20000`,[after])).rows;
  if(!rows.length)break;
  for(const row of rows){
   scanned++;
   for(const key of candidateKeys(row)){const article=articles.get(key);
    if(article&&matchesSupplierPart(row.brand,row.code,article.brand,article.part,row.masterBrand)){found.push({id:row.id,key,oem:null});break;}}
  }
  // A part code that carries an OE number (OE-PSA's own number, ORIJINAL, WENDERPARTS' copied number) is listed by
  // archived aftermarket articles: the lowest such link with vehicles stands for it; collect re-checks the number
  // on the live answer.
  const matched=new Set(found.map(f=>f.id)),open=rows.filter(row=>!matched.has(row.id))
   // TAIWAN codes are sometimes the maker's own: only a row whose vehicle maker is known is matched (#405).
   .filter(row=>row.brand!=='TAIWAN'||partCodeMakers(row))
   .map(row=>({row,refs:partCodeOems(row.brand,row.code).map(r=>r.reference).filter(r=>oemKey(r).length>=5)})).filter(o=>o.refs.length);
  if(open.length){
   const hits=new Map((await db.query<{key:string;article:string}>(`SELECT DISTINCT ON (o.oem_key) o.oem_key AS key,a.brand_key||'|'||a.part_key AS article
    FROM parts2world_article_oems o JOIN parts2world_articles a ON a.link_id=o.link_id WHERE o.oem_key=ANY($1::text[]) ORDER BY o.oem_key,o.link_id`,
    [[...new Set(open.flatMap(o=>o.refs.map(oemKey)))]])).rows.map(h=>[h.key,h.article]));
   for(const {row,refs} of open){const ref=refs.find(r=>hits.has(oemKey(r)));
    if(ref){found.push({id:row.id,key:hits.get(oemKey(ref))!,oem:ref});viaOem++;}}
  }
  // Then the OE numbers the supplier lists for the product (#418); collect keeps the vehicles of the makers whose OE
  // number the live answer lists.
  const taken=new Set(found.map(f=>f.id)),listed=rows.filter(row=>!taken.has(row.id)&&row.oem)
   .map(row=>({row,refs:supplierOemReferences(row.oem).filter(r=>r.length>=5)})).filter(o=>o.refs.length);
  if(listed.length){
   const hits=new Map((await db.query<{key:string;article:string}>(`SELECT DISTINCT ON (o.oem_key) o.oem_key AS key,a.brand_key||'|'||a.part_key AS article
    FROM parts2world_article_oems o JOIN parts2world_articles a ON a.link_id=o.link_id WHERE o.oem_key=ANY($1::text[]) ORDER BY o.oem_key,o.link_id`,
    [[...new Set(listed.flatMap(o=>o.refs))]])).rows.map(h=>[h.key,h.article]));
   for(const {row,refs} of listed){const ref=refs.find(r=>hits.has(r));
    if(ref){found.push({id:row.id,key:hits.get(ref)!,oem:ref});viaSupplierOem++;}}
  }
  after=rows[rows.length-1].id;
 }
 // Matches whose article the catalog clone lists under a consumable group go first in the collect queue (#1539). The
 // set is read before the transaction: the scan of the archived articles must not run under the TRUNCATE lock (#1543).
 const consumableKeys=new Set<string>();
 if((await db.query<{present:boolean}>(`SELECT to_regclass('parts2world.article_categories') IS NOT NULL AS present`)).rows[0].present)
  for(const row of (await db.query<{key:string}>(`SELECT DISTINCT a.brand_key||'|'||a.part_key AS key FROM parts2world.articles a JOIN parts2world.article_categories c USING(article_id)
   WHERE c.category_id=ANY($1::int[])`,[CONSUMABLE_GROUP_IDS])).rows)consumableKeys.add(row.key);
 const writer=client??await pool.connect();
 let consumable=0;
 try{
  if(!client)await writer.query('BEGIN');
  await writer.query('TRUNCATE parts2world_job_articles');
  for(let at=0;at<found.length;at+=5000){const chunk=found.slice(at,at+5000),flags=chunk.map(r=>consumableKeys.has(r.key));
   consumable+=flags.filter(Boolean).length;
   await writer.query(`INSERT INTO parts2world_job_articles(supplier_item_id,brand_key,part_key,oem_reference,consumable)
    SELECT id,split_part(key,'|',1),split_part(key,'|',2),oem,flag FROM unnest($1::uuid[],$2::text[],$3::text[],$4::boolean[]) AS r(id,key,oem,flag)`,
    [chunk.map(r=>r.id),chunk.map(r=>r.key),chunk.map(r=>r.oem),flags]);}
  if(!client)await writer.query('COMMIT');
 }catch(error){if(!client)await writer.query('ROLLBACK');throw error;}finally{if(!client)writer.release();}
 const byStatus=(await db.query<{status:string;count:number}>(`SELECT j.status,count(*)::int AS count FROM parts2world_job_articles m
  JOIN product_enrichment_jobs j USING(supplier_item_id) GROUP BY 1 ORDER BY 2 DESC`)).rows;
 return {articles:articles.size,scanned,matched:found.length,viaOem,viaSupplierOem,consumable,byStatus:Object.fromEntries(byStatus.map(r=>[r.status,r.count]))};
}

