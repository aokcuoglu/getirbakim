/** parts2world catalog clone (#1507): parsing, article rows, crawl order and the SQL helpers of the `parts2world`
 *  schema (db/parts2world-catalog.sql). Pure functions plus helpers taking a Pool or PoolClient. */
import {z} from 'zod';
import type {Pool,PoolClient} from 'pg';
import {manufacturerBrandKey,partKey} from '../store/enrichment-contract';
type Db=Pool|PoolClient;

export const spareGroupsSchema=z.object({data:z.array(z.object({id:z.number().int().positive(),name:z.string(),hasChilds:z.boolean(),parentId:z.number().int().nullable()})).nullable()});
export type SpareGroup=NonNullable<z.infer<typeof spareGroupsSchema>['data']>[number];
const articleSchema=z.object({id:z.number().int().positive(),articleLinkId:z.number().int().positive(),name:z.string(),brand:z.string(),
 brandId:z.number().int().nullish(),spareInfo:z.string().nullish(),spareInfoId:z.number().int().nullish(),
 partProperties:z.union([z.record(z.string(),z.unknown()),z.array(z.unknown())]).nullish(),
 partImages:z.array(z.object({image:z.string()})).nullish(),eanNumbers:z.array(z.unknown()).nullish(),
 oenNumbers:z.array(z.object({brand:z.string(),code:z.string()})).nullish()});
export const articleListSchema=z.object({data:z.array(z.unknown()).nullable()});
export type ListedArticle=z.infer<typeof articleSchema>;
export const parseSpareGroups=(raw:unknown)=>spareGroupsSchema.parse(raw).data??[];
/** The valid articles of a list answer; an article the schema rejects is skipped and counted instead of failing the leaf. */
export function parseArticleList(raw:unknown){
 const articles:ListedArticle[]=[];let invalid=0;
 for(const item of articleListSchema.parse(raw).data??[]){const parsed=articleSchema.safeParse(item);if(parsed.success)articles.push(parsed.data);else invalid++;}
 return {articles,invalid};
}

/** Ids of the groups with no children, ascending: only those are asked for articles (a root group takes minutes). */
export const leafGroupIds=(groups:SpareGroup[])=>groups.filter(g=>!g.hasChilds).map(g=>g.id).sort((a,b)=>a-b);

/** Leaf groups of the products getirbakim sells most (#1539); the crawl walks them for every vehicle type before the rest.
 *  Filters: oil 100259, 100470; air 100260, 100384; cabin 100263, 100346; fuel 100261, 100253; hydraulic 706725;
 *  filter set 102901; DPF 100318. Wipers: 100133. Oils: 101994, 706233, 102203, 101996, 102201. Fluids: antifreeze
 *  102205, brake fluid 102208, hydraulic fluid 104813. */
export const CONSUMABLE_GROUP_IDS=[100259,100470,100260,100384,100263,100346,100261,100253,706725,102901,100318,
 100133,
 101994,706233,102203,101996,102201,
 102205,102208,104813] as const;
const consumableGroups=new Set<number>(CONSUMABLE_GROUP_IDS);
/** The consumable groups among failed group ids, in the given order. */
export const failedConsumables=(failed:number[])=>failed.filter(id=>consumableGroups.has(id));
/** Sweep attempts per vehicle for failed consumable groups (#1541), counted at claim time, and the least hours between two. */
export const CONSUMABLE_RETRY_LIMIT=2;
export const CONSUMABLE_RETRY_BACKOFF_HOURS=6;
/** The leaf list the crawl stores: consumable groups first, then the rest, each part in its given order. */
export function consumablesFirst(leaves:number[]):{leaves:number[];consumableCount:number}{
 const consumables=leaves.filter(id=>consumableGroups.has(id));
 return {leaves:[...consumables,...leaves.filter(id=>!consumableGroups.has(id))],consumableCount:consumables.length};
}

export type ArticleRow={article_id:number;first_link_id:number;first_car_id:number;first_group_id:number;brand:string;brand_id:number|null;
 part_number:string;brand_key:string;part_key:string;spare_info:string|null;spare_info_id:number|null;properties:Record<string,unknown>|null;
 eans:string[];oe_numbers:[string,string][];oe_keys:string[];image_urls:string[]};
const imagePath=/^\/_debug\/tecdoc-images\/[0-9a-f/]+\.(?:jpe?g|png|webp)$/i;
/** The stored row of a listed article, or null when its brand or part number has no key (nothing could match it). */
export function articleRow(article:ListedArticle,carId:number,groupId:number):ArticleRow|null{
 const brandKey=manufacturerBrandKey(article.brand),key=partKey(article.name);
 if(!brandKey||!key)return null;
 const pairs=new Map<string,[string,string]>();
 for(const o of article.oenNumbers||[]){const brand=o.brand.trim(),code=o.code.trim();if(brand&&code)pairs.set(brand+'\u0000'+code,[brand,code]);}
 const oeKeys=new Set<string>();
 for(const [,code] of pairs.values()){const k=code.toUpperCase().replace(/[^A-Z0-9]/g,'');if(k.length>=5)oeKeys.add(k);}
 return {article_id:article.id,first_link_id:article.articleLinkId,first_car_id:carId,first_group_id:groupId,brand:article.brand,brand_id:article.brandId??null,
  part_number:article.name,brand_key:brandKey,part_key:key,spare_info:article.spareInfo?.trim()||null,spare_info_id:article.spareInfoId??null,
  properties:article.partProperties&&!Array.isArray(article.partProperties)?article.partProperties:null,
  eans:[...new Set((article.eanNumbers||[]).map(String).filter(v=>/^\d{8,14}$/.test(v)))],
  oe_numbers:[...pairs.values()],oe_keys:[...oeKeys],
  image_urls:[...new Set((article.partImages||[]).map(i=>i.image).filter(path=>imagePath.test(path)))]};
}

/** Inserts new articles; one row per article id. ON CONFLICT DO NOTHING takes no row lock on the articles already stored
 *  (DO UPDATE ... WHERE would lock every conflicting row even when the WHERE is false, and two lanes could deadlock).
 *  Rows go in id order. An article seen again keeps its first-seen link, car, group and content; only last_seen_at
 *  moves, in a separate UPDATE at most once a week. */
export async function upsertArticles(db:Db,rows:ArticleRow[]){
 const sorted=[...new Map(rows.map(r=>[r.article_id,r])).values()].sort((a,b)=>a.article_id-b.article_id);
 if(!sorted.length)return {seen:0,inserted:0};
 const inserted=await db.query<{article_id:string}>(`INSERT INTO parts2world.articles(article_id,first_link_id,first_car_id,first_group_id,brand,brand_id,part_number,brand_key,part_key,
   spare_info,spare_info_id,properties,eans,oe_numbers,oe_keys,image_urls)
  SELECT r.article_id,r.first_link_id,r.first_car_id,r.first_group_id,r.brand,r.brand_id,r.part_number,r.brand_key,r.part_key,r.spare_info,r.spare_info_id,r.properties,r.eans,r.oe_numbers,r.oe_keys,r.image_urls
  FROM ROWS FROM (jsonb_to_recordset($1::jsonb) AS (article_id bigint,first_link_id bigint,first_car_id integer,first_group_id integer,brand text,brand_id integer,part_number text,
   brand_key text,part_key text,spare_info text,spare_info_id integer,properties jsonb,eans text[],oe_numbers jsonb,oe_keys text[],image_urls text[])) WITH ORDINALITY AS r ORDER BY ordinality
  ON CONFLICT (article_id) DO NOTHING RETURNING article_id`,[JSON.stringify(sorted)]);
 // Every (article, group) sighting, also of known articles: the same article is listed under several groups (#1517).
 const links=[...new Map(rows.map(r=>[`${r.article_id}:${r.first_group_id}`,[r.article_id,r.first_group_id] as const])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 await db.query('INSERT INTO parts2world.article_categories(article_id,category_id) SELECT * FROM unnest($1::bigint[],$2::int[]) ON CONFLICT DO NOTHING',
  [links.map(l=>l[0]),links.map(l=>l[1])]);
 const fresh=new Set(inserted.rows.map(r=>r.article_id));
 const older=sorted.map(r=>r.article_id).filter(id=>!fresh.has(String(id)));
 if(older.length)await db.query(`UPDATE parts2world.articles SET last_seen_at=now() WHERE article_id=ANY($1::bigint[]) AND last_seen_at<now()-interval '7 days'`,[older]);
 return {seen:sorted.length,inserted:inserted.rowCount??0};
}

/** Stores the leaf categories of a vehicle type (#1517); existing links stay. */
export async function storeVehicleCategories(db:Db,vehicleTypeId:number,groupIds:number[]){
 if(!groupIds.length)return;
 await db.query('INSERT INTO parts2world.vehicle_categories(vehicle_type_id,category_id) SELECT $1,g FROM unnest($2::int[]) AS g ON CONFLICT DO NOTHING',
  [vehicleTypeId,[...new Set(groupIds)].sort((a,b)=>a-b)]);
}

/** Stores the group tree; Turkish names (name_tr) are never touched. */
export async function upsertCategories(db:Db,groups:SpareGroup[]){
 for(let at=0;at<groups.length;at+=2000){
  const chunk=groups.slice(at,at+2000);
  await db.query(`INSERT INTO parts2world.categories AS c(id,parent_id,name,has_childs)
   SELECT * FROM unnest($1::int[],$2::int[],$3::text[],$4::boolean[])
   ON CONFLICT (id) DO UPDATE SET parent_id=EXCLUDED.parent_id,name=EXCLUDED.name,has_childs=EXCLUDED.has_childs,updated_at=now()
   WHERE (c.parent_id,c.name,c.has_childs) IS DISTINCT FROM (EXCLUDED.parent_id,EXCLUDED.name,EXCLUDED.has_childs)`,
   [chunk.map(g=>g.id),chunk.map(g=>g.parentId),chunk.map(g=>g.name),chunk.map(g=>g.hasChilds)]);
 }
}

/** Brands the crawl takes first, as TecDoc brand ids (owner's list, #1515): VW, Renault, Fiat, Ford, Toyota, Hyundai,
 *  Opel, Peugeot, Citroën, Dacia, Honda, Mercedes-Benz, BMW, Audi, Skoda, Seat, Nissan, Kia, Volvo, Mazda, Mitsubishi,
 *  Suzuki, Chevrolet, Mini, Land Rover, Jeep, Alfa Romeo, DS, Cupra, Isuzu. */
export const POPULAR_BRAND_IDS=[121,93,35,36,111,183,84,88,21,139,45,74,16,5,106,104,80,184,120,72,77,109,138,1523,1820,882,2,4468,4896,54];
export type CrawlType={id:number;modelId:number;fitments:number;popular:boolean};
/** Crawl order: popular brands' types first (all years), then our fitment density, then id. Phase A is one
 *  representative type per model (the first of its model in that order), phase B the rest; rank counts within a phase. */
export function crawlOrder(types:CrawlType[]){
 const sorted=[...types].sort((a,b)=>Number(b.popular)-Number(a.popular)||b.fitments-a.fitments||a.id-b.id);
 const models=new Set<number>(),rank={A:0,B:0};
 return sorted.map(t=>{const phase=models.has(t.modelId)?'B' as const:'A' as const;models.add(t.modelId);return {id:t.id,phase,rank:rank[phase]++};});
}

async function requireVehicleCatalog(db:Db){
 const missing=(await db.query<{missing:boolean}>(`SELECT to_regclass('vehicle_types') IS NULL AS missing`)).rows[0].missing;
 if(missing)throw Error('This database has no vehicle catalog (crawl-only database): plan on the main database and push it with "npm run enrichment:parts2world-vps -- replan"');
}

/** Inserts vehicle types the crawl does not know yet and rewrites phase/rank/fitments of the still queued ones. */
export async function planCrawl(db:Db){
 await requireVehicleCatalog(db);
 const types=(await db.query<CrawlType>(`SELECT t.id,t.model_id AS "modelId",COALESCE(f.n,0)::int AS fitments,m.brand_id=ANY($1::int[]) AS popular
  FROM vehicle_types t JOIN vehicle_models m ON m.id=t.model_id LEFT JOIN (SELECT vehicle_type_id,count(*)::int AS n FROM product_vehicle_fitments WHERE vehicle_type_id IS NOT NULL GROUP BY 1) f ON f.vehicle_type_id=t.id`,[POPULAR_BRAND_IDS])).rows;
 const fitments=new Map(types.map(t=>[t.id,t.fitments]));
 const order=crawlOrder(types);
 for(let at=0;at<order.length;at+=5000){
  const chunk=order.slice(at,at+5000);
  await db.query(`INSERT INTO parts2world.vehicle_crawl AS v(vehicle_type_id,phase,rank,fitments)
   SELECT * FROM unnest($1::int[],$2::text[],$3::int[],$4::int[])
   ON CONFLICT (vehicle_type_id) DO UPDATE SET phase=EXCLUDED.phase,rank=EXCLUDED.rank,fitments=EXCLUDED.fitments,updated_at=now()
   WHERE v.status='queued' AND (v.phase,v.rank,v.fitments) IS DISTINCT FROM (EXCLUDED.phase,EXCLUDED.rank,EXCLUDED.fitments)`,
   [chunk.map(o=>o.id),chunk.map(o=>o.phase),chunk.map(o=>o.rank),chunk.map(o=>fitments.get(o.id)??0)]);
 }
 return {types:types.length,phaseA:order.filter(o=>o.phase==='A').length};
}

export type CrawlVehicle={vehicle_type_id:number;leaf_group_ids:number[]|null;cursor:number;failed_group_ids:number[];requests:number;articles_seen:number;articles_new:number;group_attempts:number;
 consumable_count:number|null;consumables_done_at:Date|null;consumable_retries:number;consumables_retried_at:Date|null};
const vehicleColumns='vehicle_type_id,leaf_group_ids,cursor,failed_group_ids,requests,articles_seen,articles_new,group_attempts,consumable_count,consumables_done_at,consumable_retries,consumables_retried_at';
/** Where this pass over a vehicle's leaf list stops (#1539): at the end of the consumable prefix while the consumable
 *  pass is not over, else at the end. A list stored before (consumable_count NULL) and a --retry-failed list (the
 *  vehicle is consumables-done) are walked to the end. The consumable retry sweep (#1541) does not use it: it re-asks only
 *  the failed consumable groups and leaves the cursor alone. */
export const passEnd=(v:Pick<CrawlVehicle,'consumable_count'|'consumables_done_at'>,leafCount:number)=>
 v.consumables_done_at===null&&v.consumable_count!==null?Math.min(v.consumable_count,leafCount):leafCount;
/** Closes a pass over a vehicle. The consumable pass puts it back in the queue (cursor and failed groups stay, the full
 *  pass resumes there); the full pass finishes it as done or partial and marks it consumables-done as well. */
export async function finishPass(db:Db,vehicleTypeId:number,{consumablesOnly,failed}:{consumablesOnly:boolean;failed:boolean}):Promise<'consumables'|'done'|'partial'>{
 if(consumablesOnly){
  await db.query(`UPDATE parts2world.vehicle_crawl SET status='queued',lane=NULL,consumables_done_at=now(),updated_at=now() WHERE vehicle_type_id=$1`,[vehicleTypeId]);
  return 'consumables';
 }
 const status=failed?'partial':'done';
 await db.query(`UPDATE parts2world.vehicle_crawl SET status=$2,finished_at=now(),consumables_done_at=COALESCE(consumables_done_at,now()),updated_at=now() WHERE vehicle_type_id=$1`,[vehicleTypeId,status]);
 return status;
}
/** The next vehicle for a lane, in this order: its own running row (a crashed or blocked pass resumes where it stopped);
 *  a queued vehicle whose consumable pass is pending (phase A, then B; #1539); a consumable retry sweep (#1541): a queued,
 *  consumables-done vehicle with failed consumable groups, under CONSUMABLE_RETRY_LIMIT sweeps and CONSUMABLE_RETRY_BACKOFF_HOURS
 *  since the last, which stays queued (the sweep changes no status, lane, cursor or group list; `pass` is 'consumable-retry');
 *  then the full pass. The sweep claim stamps consumables_retried_at, so every queued claim skips a row swept within the
 *  backoff window: two lanes never take the same row (SKIP LOCKED + that lease). `consumableRetry:false` turns the sweep off.
 *  `retry` takes partial rows instead and walks only their failed groups; `skip` lists vehicles this pass already handled. */
export async function claimVehicle(db:Db,lane:string,phase:'A'|'B'|null,options:{retry?:boolean;skip?:number[];consumableRetry?:boolean}={}):Promise<(CrawlVehicle&{pass:'walk'|'consumable-retry'})|null>{
 const skip=options.skip??[];
 const walk=(vehicle:CrawlVehicle)=>({...vehicle,pass:'walk' as const});
 if(options.retry){
  // A retry walks only the failed groups; a vehicle parked without a group list (spare-groups kept failing) asks for it again.
  const claimed=await db.query<CrawlVehicle>(`UPDATE parts2world.vehicle_crawl SET status='running',lane=$1,started_at=COALESCE(started_at,now()),updated_at=now(),
   leaf_group_ids=CASE WHEN leaf_group_ids IS NULL THEN NULL ELSE failed_group_ids END,cursor=0,failed_group_ids='{}',group_attempts=0
   WHERE vehicle_type_id=(SELECT vehicle_type_id FROM parts2world.vehicle_crawl WHERE status='partial' AND ($2::text IS NULL OR phase=$2) AND vehicle_type_id<>ALL($3::int[])
    AND (cardinality(failed_group_ids)>0 OR leaf_group_ids IS NULL) ORDER BY phase,rank,vehicle_type_id FOR UPDATE SKIP LOCKED LIMIT 1)
   RETURNING ${vehicleColumns}`,[lane,phase,skip]);
  return claimed.rows[0]?walk(claimed.rows[0]):null;
 }
 const own=await db.query<CrawlVehicle>(`SELECT ${vehicleColumns} FROM parts2world.vehicle_crawl WHERE status='running' AND lane=$1 AND ($2::text IS NULL OR phase=$2)
  AND vehicle_type_id<>ALL($3::int[]) ORDER BY phase,rank,vehicle_type_id LIMIT 1`,[lane,phase,skip]);
 if(own.rows[0])return walk(own.rows[0]);
 const consumables=[...CONSUMABLE_GROUP_IDS];
 const promote=(extra:string)=>`UPDATE parts2world.vehicle_crawl SET status='running',lane=$1,started_at=COALESCE(started_at,now()),updated_at=now()
  WHERE vehicle_type_id=(SELECT vehicle_type_id FROM parts2world.vehicle_crawl WHERE status='queued' AND ($2::text IS NULL OR phase=$2) AND vehicle_type_id<>ALL($3::int[])
   ${extra} ORDER BY phase,rank,vehicle_type_id FOR UPDATE SKIP LOCKED LIMIT 1)
  RETURNING ${vehicleColumns}`;
 const pending=await db.query<CrawlVehicle>(promote('AND consumables_done_at IS NULL'),[lane,phase,skip]);
 if(pending.rows[0])return walk(pending.rows[0]);
 // Parameters from `at`: consumable group ids, retry limit, backoff hours (the sweep claim does not use the lane parameter).
 const sweepable=(at:number)=>`failed_group_ids && $${at}::int[] AND consumable_retries<$${at+1}`;
 const leased=(at:number)=>`(consumables_retried_at IS NULL OR consumables_retried_at<now()-make_interval(hours=>$${at}))`;
 if(options.consumableRetry!==false){
  const sweep=await db.query<CrawlVehicle>(`UPDATE parts2world.vehicle_crawl SET consumable_retries=consumable_retries+1,consumables_retried_at=now(),updated_at=now()
   WHERE vehicle_type_id=(SELECT vehicle_type_id FROM parts2world.vehicle_crawl
    WHERE status='queued' AND consumables_done_at IS NOT NULL AND ($1::text IS NULL OR phase=$1) AND vehicle_type_id<>ALL($2::int[])
     AND ${sweepable(3)} AND ${leased(5)}
    ORDER BY phase,rank,vehicle_type_id FOR UPDATE SKIP LOCKED LIMIT 1)
   RETURNING ${vehicleColumns}`,[phase,skip,consumables,CONSUMABLE_RETRY_LIMIT,CONSUMABLE_RETRY_BACKOFF_HOURS]);
  if(sweep.rows[0])return {...sweep.rows[0],pass:'consumable-retry'};
 }
 const full=await db.query<CrawlVehicle>(promote(`AND consumables_done_at IS NOT NULL AND NOT (${sweepable(4)}) AND ${leased(6)}`),
  [lane,phase,skip,consumables,CONSUMABLE_RETRY_LIMIT,CONSUMABLE_RETRY_BACKOFF_HOURS]);
 return full.rows[0]?walk(full.rows[0]):null;
}
/** Gives a sweep attempt back when no group of the sweep reached an outcome (stopped or blocked before the first request). */
export async function releaseConsumableRetry(db:Db,vehicleTypeId:number){
 await db.query(`UPDATE parts2world.vehicle_crawl SET consumable_retries=GREATEST(consumable_retries-1,0),consumables_retried_at=NULL,updated_at=now() WHERE vehicle_type_id=$1`,[vehicleTypeId]);
}

/** Crawl progress per phase (#1539): vehicles still waiting for (or in) their consumable pass, consumables-done ones,
 *  those queued for the full pass, fully done (done or empty), partial and running. */
export const crawlProgressSql=`SELECT phase,
 count(*) FILTER (WHERE consumables_done_at IS NULL AND status IN ('queued','running'))::int AS "consumablesPending",
 count(*) FILTER (WHERE consumables_done_at IS NOT NULL)::int AS "consumablesDone",
 count(*) FILTER (WHERE status='queued' AND consumables_done_at IS NOT NULL)::int AS "fullQueued",
 count(*) FILTER (WHERE status IN ('done','empty'))::int AS "fullDone",
 count(*) FILTER (WHERE status='partial')::int AS partial,
 count(*) FILTER (WHERE status='running')::int AS running,
 count(*) FILTER (WHERE status='queued' AND consumables_done_at IS NOT NULL AND failed_group_ids && ARRAY[${CONSUMABLE_GROUP_IDS.join(',')}]::int[]
  AND consumable_retries<${CONSUMABLE_RETRY_LIMIT})::int AS "consumableRetryPending"
 FROM parts2world.vehicle_crawl GROUP BY phase ORDER BY phase`;

/** Stops a lane after `limit` failures in a row (HTTP 529 or another request error); any success starts the count again. */
export class LaneGuard{
 private streak=0;
 constructor(readonly limit=10){}
 success(){this.streak=0;}
 failure():{stop:boolean}{this.streak++;return {stop:this.streak>=this.limit};}
}

/** Whether the collect worker of this egress is running: its source lock is held. The lock is taken and released at once
 *  on a dedicated connection, never kept (a crawl only slows down beside collect, #1507). */
export async function collectActive(pool:Pool,lockName:string){
 const client=await pool.connect();
 let broken=false;
 try{
  const free=(await client.query<{locked:boolean}>('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',[lockName])).rows[0].locked;
  if(free)await client.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[lockName]);
  return !free;
 }catch(error){broken=true;throw error;}
 // A connection whose unlock failed may still hold the lock: drop it instead of returning it to the pool.
 finally{client.release(broken);}
}

/** Attempts after which a vehicle whose spare-groups request keeps failing is parked as partial (re-asked by --retry-failed). */
export const SPARE_GROUP_ATTEMPTS=3;
