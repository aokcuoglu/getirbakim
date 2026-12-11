import 'server-only';
import {cache} from 'react';
import {connection} from 'next/server';
import {db} from '@/lib/db';
import {staleCache} from '@/lib/stale-cache';
import type {StoreCategory} from './category-tree';
// Last-good (#1487): the header of every storefront page reads this; the value is shared across requests, so callers copy before they sort.
const cachedCategories=staleCache<StoreCategory[]>(60_000,1,{name:'store-categories',weigh:rows=>256*rows.length});
export const getStoreCategories=cache(async():Promise<StoreCategory[]>=>{
 // The shared header calls this; without it the build would prerender pages against the database.
 await connection();
 return readStoreCategories();
});
/** The cached tree without connection(): for callers that may run outside a request (the independent-products scope, #1905). */
export const readStoreCategories=()=>cachedCategories('all',loadStoreCategories);
/** The plain query, for callers outside a request (the container warm-up, #1725): no connection(), no cache. */
export const loadStoreCategories=async()=>(await db.query<StoreCategory>(`SELECT c.category_id AS id,c.parent_id AS "parentId",l.name,l.slug,c.path_ids AS path,
  CASE WHEN img.media_id IS NOT NULL THEN '/api/category-media/'||img.media_id::text END AS "imagePath",
  COALESCE((c.raw->>'l')::int,0) AS position FROM source_categories c JOIN source_category_labels l
  ON l.source=c.source AND l.category_id=c.category_id AND l.locale='tr'
  LEFT JOIN source_category_images img ON img.source=c.source AND img.category_id=c.category_id WHERE c.source='trodo'
  ORDER BY position,c.category_id`)).rows;
