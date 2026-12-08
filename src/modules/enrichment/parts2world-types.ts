import type {Pool,PoolClient} from 'pg';
import {typedSourceUrlLike,typeSlug,type TypedEnrichment} from './type-categories';

// parts2world part types (#852): article-info names each article's TecDoc generic article ("V-ribbed Belt"). Collect
// stores it as it goes; fetch-types re-asks the articles of enrichments written before; backfill-types maps the names
// through the Trodo dictionary.
type Db=Pool|PoolClient;
/** The stored source URL's ids, in SQL (the same URL productUrl builds). */
const urlPattern='^https://www\\.parts2world\\.com/tecdoc/#/product\\?mod=(\\d+)&link=(\\d+)&id=(\\d+)$';
const normalize=(value:string|null)=>(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');

export type ArticleType={articleId:number|string;linkId:number|string;brand:string|null;partNumber:string|null;spareInfo:string|null};
/** Stores one article's answer; brand/part/name null when the API had no article. An answer without a name never
 *  replaces a stored name (nor the brand and part number it belongs to). */
export async function saveArticleType(db:Db,a:ArticleType){
 await db.query(`INSERT INTO parts2world_article_types AS t(article_id,link_id,brand,part_number,spare_info) VALUES($1,$2,$3,$4,$5)
  ON CONFLICT(article_id,link_id) DO UPDATE SET
   brand=CASE WHEN EXCLUDED.spare_info IS NULL AND t.spare_info IS NOT NULL THEN t.brand ELSE EXCLUDED.brand END,
   part_number=CASE WHEN EXCLUDED.spare_info IS NULL AND t.spare_info IS NOT NULL THEN t.part_number ELSE EXCLUDED.part_number END,
   spare_info=COALESCE(EXCLUDED.spare_info,t.spare_info),fetched_at=now()`,
  [a.articleId,a.linkId,a.brand,a.partNumber,a.spareInfo]);
}

export type PendingArticle={articleId:number;linkId:number;vehicleTypeId:number;rows:number};
/** Articles of stored parts2world enrichments without a stored answer (retry: also those answered without a name),
 *  one per article in a hashed order, so a sample is not one brand. `uncategorized` (#1749) keeps only the articles of
 *  enrichments without categories whose type the crawl catalog does not name either: asking the others again would not
 *  give a product a category it lacks (production: ~36k articles instead of ~154k). */
export async function pendingArticleTypes(db:Db,{retry=false,uncategorized=false}:{retry?:boolean;uncategorized?:boolean}={}):Promise<PendingArticle[]>{
 const crawl=uncategorized&&await crawlCatalogReadable(db);
 const rows=(await db.query<{article_id:string;link_id:string;vehicle_type_id:string;rows:number}>(`WITH ids AS (
   SELECT regexp_match(source_url,$1) AS m FROM product_enrichments WHERE source_url LIKE $3
    AND (NOT $4::boolean OR COALESCE(payload->'categories','[]'::jsonb)='[]'::jsonb)),
  articles AS (SELECT m[3]::bigint AS article_id,m[2]::bigint AS link_id,min(m[1]::bigint) AS vehicle_type_id,count(*)::int AS rows
   FROM ids WHERE m IS NOT NULL GROUP BY 1,2)
  SELECT a.article_id::text,a.link_id::text,a.vehicle_type_id::text,a.rows FROM articles a
  WHERE NOT EXISTS(SELECT 1 FROM parts2world_article_types t WHERE t.article_id=a.article_id AND t.link_id=a.link_id AND (NOT $2::boolean OR t.spare_info IS NOT NULL))
  ${crawl?'AND NOT EXISTS(SELECT 1 FROM parts2world.articles c WHERE c.article_id=a.article_id AND c.spare_info IS NOT NULL)':''}
  ORDER BY md5(a.article_id::text||'/'||a.link_id::text)`,[urlPattern,retry,typedSourceUrlLike('parts2world'),uncategorized])).rows;
 return rows.map(r=>({articleId:Number(r.article_id),linkId:Number(r.link_id),vehicleTypeId:Number(r.vehicle_type_id),rows:r.rows}));
}

/** Whether this database holds the crawl catalog's articles (#1507) and this role may read them. */
async function crawlCatalogReadable(db:Db){
 // CASE keeps the order: the privilege functions raise for a missing schema or table, and the table lookup without USAGE.
 const row=(await db.query<{readable:boolean}>(`SELECT CASE WHEN to_regnamespace('parts2world') IS NULL THEN false
   WHEN NOT has_schema_privilege('parts2world','USAGE') THEN false
   WHEN to_regclass('parts2world.articles') IS NULL THEN false
   ELSE has_table_privilege('parts2world.articles','SELECT') END AS readable`)).rows[0];
 return Boolean(row?.readable);
}

/** Every parts2world enrichment with its part type. The stored article-info answer names it first; without a name there
 *  the crawl catalog's article (parts2world.articles, #1507) does (#1747): enrichments written before #852 whose types
 *  were never asked again on this database get theirs without a request. A name counts only while its source still
 *  names the enrichment's article (same brand and part number); otherwise, or without a name, the type is null and the
 *  backfill leaves the row alone. */
export async function parts2worldTypedEnrichments(db:Db):Promise<TypedEnrichment[]>{
 const crawl=await crawlCatalogReadable(db);
 const rows=(await db.query<{supplier_item_id:string;source_url:string;manufacturer:string;manufacturer_part_number:string;
  brand:string|null;part_number:string|null;spare_info:string|null;crawl_brand:string|null;crawl_part_number:string|null;crawl_spare_info:string|null}>(
  `SELECT e.supplier_item_id::text,e.source_url,e.manufacturer,e.manufacturer_part_number,
   t.brand,t.part_number,t.spare_info,${crawl?'a.brand AS crawl_brand,a.part_number AS crawl_part_number,a.spare_info AS crawl_spare_info'
    :'NULL::text AS crawl_brand,NULL::text AS crawl_part_number,NULL::text AS crawl_spare_info'}
  FROM (SELECT supplier_item_id,source_url,manufacturer,manufacturer_part_number,regexp_match(source_url,$1) AS m
   FROM product_enrichments WHERE source_url LIKE $2) e
  LEFT JOIN parts2world_article_types t ON t.article_id=e.m[3]::bigint AND t.link_id=e.m[2]::bigint
  ${crawl?'LEFT JOIN parts2world.articles a ON a.article_id=e.m[3]::bigint':''}
  ORDER BY e.supplier_item_id`,[urlPattern,typedSourceUrlLike('parts2world')])).rows;
 return rows.map(r=>{
  const named=(brand:string|null,part:string|null,name:string|null)=>Boolean(name)
   &&normalize(brand)===normalize(r.manufacturer)&&normalize(part)===normalize(r.manufacturer_part_number)?typeSlug(name!)||null:null;
  const type=named(r.brand,r.part_number,r.spare_info)??named(r.crawl_brand,r.crawl_part_number,r.crawl_spare_info);
  return {supplierItemId:r.supplier_item_id,sourceUrl:r.source_url,type};
 });
}

/** The stored part type names (#860, report-unmapped): each name with its slug and how many articles carry it. */
export async function parts2worldStoredTypes(db:Db){
 const rows=(await db.query<{name:string;articles:number}>(
  'SELECT spare_info AS name,count(*)::int AS articles FROM parts2world_article_types WHERE spare_info IS NOT NULL GROUP BY spare_info ORDER BY 2 DESC,1')).rows;
 return rows.map(r=>({type:typeSlug(r.name),name:r.name,articles:r.articles}));
}
