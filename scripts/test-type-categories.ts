import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import type { CategoryNode, SourceCategory } from "../src/modules/enrichment/source-categories";
import {
  acceptedPairs, backfillTypeCategories, brandSlug, categoriesForType, curatedDictionary, learnTypeCategories, loadTypeCategories, loadTypeCategoriesOrEmpty,
  relearnTypeCategories, resolveCuratedTypes, trodoSlugType, trodoType, typeDictionary, typeMatch, typeSlug,
} from "../src/modules/enrichment/type-categories";
import { typeAliases, type CuratedType } from "../src/modules/enrichment/type-aliases";
import { suggestTypeCategories } from "../src/modules/enrichment/type-suggestions";
import { parts2worldTypedEnrichments, pendingArticleTypes, saveArticleType } from "../src/modules/enrichment/parts2world-types";
import { productUrl } from "../src/modules/enrichment/parts2world-adapter";

// Part type -> Trodo category dictionary (#851): slug helpers, thresholds and lookups in memory; learning from Trodo
// products and the backfill in an isolated copy of the schema.
const category = (id: number): SourceCategory => ({ source: "trodo", id, name: `C${id}`, path: [{ id, name: `C${id}` }] });
const dictionary = (entries: Record<string, number[]>) => typeDictionary(new Map(Object.entries(entries).map(([type, ids]) => [type, ids.map(category)])));
const ids = (categories: SourceCategory[]) => categories.map(c => c.id);

test("type and brand slugs fold punctuation, diacritics, & and +", () => {
  assert.equal(typeSlug("Shaft Seal, differential"), "shaft-seal-differential");
  assert.equal(typeSlug("Control/Trailing Arm, wheel suspension"), "control-trailing-arm-wheel-suspension");
  assert.equal(typeSlug("  V-ribbed Belt "), "v-ribbed-belt");
  assert.equal(brandSlug("MEAT & DORIA"), "meat-and-doria");
  assert.equal(brandSlug("HERTH+BUSS JAKOPARTS"), "herth-plus-buss-jakoparts");
  assert.equal(brandSlug("LEMFÖRDER"), "lemforder");
  assert.equal(brandSlug("A.B.S."), "a-b-s");
});

test("Trodo names and URL slugs give the part type before the brand", () => {
  assert.equal(trodoType("Sensor, coolant temperature AUTLOG AS2078", "AUTLOG"), "Sensor, coolant temperature");
  assert.equal(trodoType("Brake Disc BREMSI CD7697V", "BREMSI"), "Brake Disc");
  assert.equal(trodoType("Brake Disc BREMSIX CD7697V", "BREMSI"), null);
  assert.equal(trodoType("Oil Filter MANN", "MANN"), "Oil Filter");
  assert.equal(trodoType("Oil Filter", "MANN"), null);
  assert.equal(trodoSlugType("condenser-air-conditioning-nrf-35492", "NRF"), "condenser-air-conditioning");
  assert.equal(trodoSlugType("oil-filter-meat-and-doria-15001", "MEAT & DORIA"), "oil-filter");
  assert.equal(trodoSlugType("nrf-35492", "NRF"), null);
});

test("learning counts support per type; thresholds pick share and support", () => {
  const pairs = learnTypeCategories([
    ...Array.from({ length: 4 }, () => ({ type: "brake-disc", categoryIds: [10, 11] })),
    { type: "brake-disc", categoryIds: [10, 12] },
    { type: "oil-filter", categoryIds: [20, 20] },
    { type: "", categoryIds: [1] },
    { type: "wiper", categoryIds: [] },
  ]);
  assert.deepEqual(pairs, [
    { type: "brake-disc", categoryId: 10, support: 5, total: 5 },
    { type: "brake-disc", categoryId: 11, support: 4, total: 5 },
    { type: "brake-disc", categoryId: 12, support: 1, total: 5 },
    { type: "oil-filter", categoryId: 20, support: 1, total: 1 },
  ]);
  const accepted = (minShare: number, minSupport: number) => acceptedPairs(pairs, { minShare, minSupport }).map(p => `${p.type}:${p.categoryId}`);
  // 4/5 = 0.8 passes 0.8 and 0.79, not 0.81; a type keeps every category above the threshold.
  assert.deepEqual(accepted(0.8, 2), ["brake-disc:10", "brake-disc:11"]);
  assert.deepEqual(accepted(0.79, 2), ["brake-disc:10", "brake-disc:11"]);
  assert.deepEqual(accepted(0.81, 2), ["brake-disc:10"]);
  assert.deepEqual(accepted(0.8, 1), ["brake-disc:10", "brake-disc:11", "oil-filter:20"]);
});

test("lookups: exact, numeric tail, conservative plural folding, never a suffix", () => {
  const dict = dictionary({
    "brake-disc": [1, 2], "air-filter": [3], "v-ribbed-belt": [4], "timing-belt-set": [5], headlight: [6], battery: [7],
    "glass-headlight": [8], chassis: [9], "spring-gas": [10], "clutch-box": [11],
  });
  assert.deepEqual(ids(categoriesForType(dict, "brake-disc")), [1, 2]);
  assert.deepEqual(ids(categoriesForType(dict, "air-filter-1")), [3]);
  assert.deepEqual(ids(categoriesForType(dict, "brake-discs")), [1, 2]);
  assert.deepEqual(ids(categoriesForType(dict, "v-ribbed-belts")), [4]);
  assert.deepEqual(ids(categoriesForType(dict, "batteries")), [7]);
  assert.deepEqual(ids(categoriesForType(dict, "clutch-boxes")), [11]);
  assert.deepEqual(ids(categoriesForType(dict, "brake-discs-2")), [1, 2]);
  assert.deepEqual(ids(categoriesForType(dict, "glass-headlights")), [8]);
  assert.deepEqual(ids(categoriesForType(dict, "chassis")), [9]);
  assert.deepEqual(ids(categoriesForType(dict, "spring-gas")), [10]);
  // Words ending in s as singulars are not stripped.
  const singulars = dictionary({ glas: [12], chassi: [13], "headlight-len": [14], "spring-ga": [15] });
  for (const type of ["glass", "chassis", "headlight-lens", "spring-gas"]) assert.deepEqual(categoriesForType(singulars, type), [], type);
  // No suffix or substring matches.
  assert.deepEqual(categoriesForType(dict, "water-pump-and-timing-belt-set"), []);
  assert.deepEqual(categoriesForType(dict, "bulb-headlight"), []);
  assert.deepEqual(categoriesForType(dict, "unknown"), []);
  assert.deepEqual(categoriesForType(dict, null), []);
  assert.deepEqual(categoriesForType(dict, "1"), []);
  // Two types folding together with different categories are ambiguous; the exact types still map.
  const ambiguous = dictionary({ battery: [1], batterys: [2], "lamp-battery": [3], "lamp-batterys": [3] });
  assert.deepEqual(ids(categoriesForType(ambiguous, "battery")), [1]);
  assert.deepEqual(ids(categoriesForType(ambiguous, "batterys")), [2]);
  assert.deepEqual(categoriesForType(ambiguous, "batteries"), []);
  assert.deepEqual(ids(categoriesForType(ambiguous, "lamp-batteries")), [3]);
});

// Curated list (#860): a small tree (3 > 10, 3 > 20, 3 > 30) and learned types pointing into it.
const tree = new Map<number, CategoryNode>([
  [3, { category_id: 3, name: "Car parts", path_ids: [3] }],
  [10, { category_id: 10, name: "Brake discs", path_ids: [3, 10] }],
  [20, { category_id: 20, name: "Oil filters", path_ids: [3, 20] }],
  [30, { category_id: 30, name: "Lambda sensors", path_ids: [3, 30] }],
]);
const node = (id: number): SourceCategory => ({ source: "trodo", id, name: tree.get(id)!.name, path: tree.get(id)!.path_ids.map(i => ({ id: i, name: tree.get(i)!.name })) });
const learned = () => new Map<string, SourceCategory[]>([["brake-disc", [node(10)]], ["oil-filter", [node(20)]], ["lambda-sensor", [node(30)]], ["wiper", [node(10)]]]);

test("curated list: aliases inherit, manual entries map, learned types win unless override", () => {
  const list: CuratedType[] = [
    { type: "oxygen-sensor", alias: "lambda-sensor" },
    { type: "bulb-headlight", categories: [{ id: 20, name: "Oil filters" }] },
    { type: "wiper", categories: [{ id: 20, name: "Oil filters" }] },
    { type: "oil-filter", categories: [{ id: 30, name: "Lambda sensors" }], override: true },
    { type: "brake-discs", categories: [{ id: 20, name: "Oil filters" }] },
  ];
  const dict = curatedDictionary(learned(), tree, list, { strict: true });
  assert.deepEqual(typeMatch(dict, "oxygen-sensor"), { categories: [node(30)], via: "curated" });
  assert.deepEqual(typeMatch(dict, "bulb-headlight"), { categories: [node(20)], via: "curated" });
  // Not shadowed without override (reported as redundant), shadowed with it.
  assert.deepEqual(typeMatch(dict, "wiper"), { categories: [node(10)], via: "learned" });
  assert.deepEqual(typeMatch(dict, "oil-filter"), { categories: [node(30)], via: "curated" });
  assert.deepEqual(typeMatch(dict, "oil-filter-2"), { categories: [node(30)], via: "curated" });
  // A numeric tail on a curated type; the curated exact type comes before the learned plural fold.
  assert.deepEqual(ids(categoriesForType(dict, "oxygen-sensor-1")), [30]);
  assert.deepEqual(typeMatch(dict, "brake-discs"), { categories: [node(20)], via: "curated" });
  assert.deepEqual(typeMatch(dict, "lambda-sensors"), { categories: [node(30)], via: "learned" });
  // No suffix or prefix matching on curated types either.
  assert.deepEqual(typeMatch(dict, "bulb-headlight-left"), { categories: [], via: null });
  assert.deepEqual(typeMatch(dict, "headlight"), { categories: [], via: null });
  assert.deepEqual(typeMatch(dict, "front-oxygen-sensor"), { categories: [], via: null });
  assert.deepEqual(typeMatch(dict, null), { categories: [], via: null });
  assert.deepEqual(resolveCuratedTypes(learned(), tree, list).redundant, ["wiper"]);
  // Applied entries the learned types already resolve through a numeric tail or the plural fold are listed (info).
  assert.deepEqual(resolveCuratedTypes(learned(), tree, list).resolvedWithout, ["brake-discs"]);
  const tail = resolveCuratedTypes(learned(), tree, [{ type: "wiper-2", categories: [{ id: 20, name: "Oil filters" }] }]);
  assert.deepEqual([tail.resolvedWithout, tail.problems, [...tail.curated.keys()]], [["wiper-2"], [], ["wiper-2"]]);
});

test("curated list: every problem is listed together; workers drop broken entries with one warning", () => {
  const list: CuratedType[] = [
    { type: "a-type", categories: [{ id: 99, name: "Nope" }] },
    { type: "b-type", categories: [{ id: 10, name: "Brake disks" }] },
    { type: "c-type", alias: "unknown-type" },
    { type: "d-type", alias: "e-type" },
    { type: "e-type", alias: "lambda-sensor" },
    { type: "f-type", categories: [] },
    { type: "G Type", categories: [{ id: 10, name: "Brake discs" }] },
    { type: "h-type", categories: [{ id: 10, name: "Brake discs" }] },
    { type: "h-type", categories: [{ id: 20, name: "Oil filters" }] },
    { type: "good-type", categories: [{ id: 10, name: "Brake discs" }] },
  ];
  const { problems, curated } = resolveCuratedTypes(learned(), tree, list);
  assert.deepEqual(problems, [
    { type: "a-type", error: "unknown category id 99" },
    { type: "b-type", error: 'category 10 is "Brake discs", not "Brake disks"' },
    { type: "c-type", error: "alias target unknown-type is not an accepted learned type" },
    { type: "d-type", error: "alias chain: target e-type is itself curated" },
    { type: "f-type", error: "empty category list" },
    { type: "G Type", error: 'type is not a slug (typeSlug gives "g-type")' },
    { type: "h-type", error: "duplicate type" },
    { type: "h-type", error: "duplicate type" },
  ]);
  assert.deepEqual([...curated.keys()], ["e-type", "good-type"]);
  assert.throws(() => curatedDictionary(learned(), tree, list, { strict: true }), /a-type: unknown category id 99; b-type/);
  const warnings: string[] = [], warn = console.warn;
  console.warn = (message: string) => { warnings.push(message); };
  try {
    const dict = curatedDictionary(learned(), tree, list);
    assert.deepEqual(ids(categoriesForType(dict, "good-type")), [10]);
    assert.deepEqual(categoriesForType(dict, "a-type"), []);
    assert.deepEqual(categoriesForType(dict, "h-type"), []);
  } finally { console.warn = warn; }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /7 sorunlu kayıt atlandı/);
});

test("the seed list: slugs, no duplicates, no alias target curated, non-empty categories", () => {
  const types = typeAliases.map(e => e.type), keys = new Set(types);
  assert.equal(keys.size, types.length);
  for (const entry of typeAliases) {
    assert.equal(typeSlug(entry.type), entry.type, entry.type);
    assert.ok(entry.note, entry.type);
    if ("alias" in entry) assert.ok(!keys.has(entry.alias) && typeSlug(entry.alias) === entry.alias, entry.type);
    else assert.ok(entry.categories.length && entry.categories.every(c => Number.isInteger(c.id) && c.name), entry.type);
    assert.equal(entry.override, undefined, entry.type);
  }
});

test("suggestions: shared words with learned types and leaf categories, best first, at most 3", () => {
  const dict = typeDictionary(learned());
  const suggestions = suggestTypeCategories("sensor-lambda-front", dict, tree);
  assert.deepEqual(suggestions[0], { kind: "type", type: "lambda-sensor", categories: [node(30)], score: 0.67 });
  assert.ok(suggestions.length <= 3 && suggestions.every(s => s.score > 0));
  assert.deepEqual(suggestions.map(s => s.score), [...suggestions.map(s => s.score)].sort((a, b) => b - a));
  // Leaf category names, plural-folded; the parent "Car parts" is no candidate.
  assert.deepEqual(suggestTypeCategories("oil-filters", typeDictionary(new Map()), tree), [{ kind: "category", categories: [node(20)], score: 1 }]);
  assert.deepEqual(suggestTypeCategories("car-part", typeDictionary(new Map()), tree), []);
  assert.deepEqual(suggestTypeCategories("kit-set-system", dict, tree), []);
  assert.equal(suggestTypeCategories("sensor", dict, tree, { limit: 1 }).length, 1);
});

const skip = !process.env.DATABASE_URL && "DATABASE_URL not set";
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
const [basbug] = storefrontCompanies();
const items: string[] = [];

before(async () => {
  if (skip) return;
  schema = await isolatedSchema("type_categories_test");
  for (const code of ["A1", "A2", "A3", "A4", "A5"]) items.push((await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,
    product_data,price_data,stock_data,product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,'{"uk":"FEBI","ac":"PARCA","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
    RETURNING id::text`, [basbug, code])).rows[0].id);
  await schema.pool.query(`INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
    ('trodo',3,NULL,'Car parts','car-parts','{3}','https://example.invalid/3','{}'),
    ('trodo',10,3,'Brake discs','brake-discs','{3,10}','https://example.invalid/10','{}'),
    ('trodo',20,3,'Oil filters','oil-filters','{3,20}','https://example.invalid/20','{}')`);
});
after(async () => { await schema?.drop(); });

const cache = (slug: string, name: string, brand: string, categoryIds: number[]) => schema.pool.query(`INSERT INTO enrichment_source_cache(host,path,body,expires_at)
  VALUES('www.trodo.com',$1,$2,now()+interval '1 day')`, [`/rest/V1/catalog-product-api/product-url/${slug}/IE`,
  JSON.stringify([{ id: "1", attributes: { name, manufacturer: brand, label: { brand: { name: brand } }, category_ids: categoryIds,
    category: categoryIds.map(id => ({ category_id: id, name: `C${id}` })) } }])]);
const enrichment = (item: string, url: string, manufacturer: string, payload: object) => schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,
  supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,imported_at) VALUES($1,'X','FEBI',$2,'test',$3,'1',$4,now()-interval '1 day')`,
  [item, url, manufacturer, JSON.stringify(payload)]);

test("PostgreSQL: learning from Trodo products drops unknown categories; the backfill writes changes once", { skip }, async () => {
  await cache("brake-disc-febi-1", "Brake Disc FEBI BILSTEIN 1", "FEBI BILSTEIN", [10, 999]);
  await cache("brake-disc-febi-2", "Brake Disc FEBI BILSTEIN 2", "FEBI BILSTEIN", [10]);
  await cache("bulb-jpn-1", "Bulb JPN W21", "JPN", []);
  // A stored Trodo enrichment of a product the cache does not hold counts too.
  await enrichment(items[3], "https://www.trodo.com/oil-filter-mann-filter-w712", "MANN-FILTER", { categories: [category(20)] });
  await cache("oil-filter-bosch-1", "Oil Filter BOSCH 1", "BOSCH", [20]);

  const learned = await relearnTypeCategories(schema.pool);
  assert.deepEqual(learned, { types: 2, pairs: 2, observations: 4, products: 5, skippedNoType: 0, skippedNoCategory: 1, skippedUnknownCategory: 1 });
  assert.deepEqual((await schema.pool.query("SELECT type,category_id,support,total FROM product_type_categories ORDER BY type")).rows,
    [{ type: "brake-disc", category_id: 10, support: 2, total: 2 }, { type: "oil-filter", category_id: 20, support: 2, total: 2 }]);
  // Relearning replaces the dictionary.
  assert.deepEqual(await relearnTypeCategories(schema.pool), learned);

  const dict = await loadTypeCategories(schema.pool, { curated: [] });
  assert.deepEqual(categoriesForType(dict, "brake-discs"), [{ source: "trodo", id: 10, name: "Brake discs", path: [{ id: 3, name: "Car parts" }, { id: 10, name: "Brake discs" }] }]);
  assert.equal((await loadTypeCategories(schema.pool, { minSupport: 3, curated: [] })).exact.size, 0);

  const urls = ["https://spareto.com/products/febi-bilstein-brake-disc/1", "https://spareto.com/products/febi-bilstein-wiper/2", "https://spareto.com/products/febi-bilstein-brake-disc/3"];
  await enrichment(items[0], urls[0], "FEBI BILSTEIN", { specifications: [] });
  await enrichment(items[1], urls[1], "FEBI BILSTEIN", { specifications: [] });
  await enrichment(items[2], urls[2], "FEBI BILSTEIN", { specifications: [] });
  // The worker named this product's categories from its page; its URL names no type the backfill can strip.
  const fromPage = [{ source: "trodo", id: 10, name: "Brake discs", path: [{ id: 3, name: "Car parts" }, { id: 10, name: "Brake discs" }] }];
  await enrichment(items[4], "https://spareto.com/products/ab-s-brake-disc/4", "A.B.S.", { categories: fromPage });
  await schema.pool.query("INSERT INTO product_source_categories(supplier_item_id,source,category_id) VALUES($1,'trodo',10)", [items[4]]);
  const rows = [
    { supplierItemId: items[0], sourceUrl: urls[0], type: "brake-disc" },
    { supplierItemId: items[1], sourceUrl: urls[1], type: "wiper" },
    // The enrichment was re-collected from another URL meanwhile: not touched.
    { supplierItemId: items[2], sourceUrl: "https://spareto.com/products/febi-bilstein-brake-disc/old", type: "brake-disc" },
    { supplierItemId: items[4], sourceUrl: "https://spareto.com/products/ab-s-brake-disc/4", type: null },
  ];
  const state = async (item: string) => (await schema.pool.query<{ categories: unknown; fresh: boolean; links: number[] }>(`SELECT payload->'categories' AS categories,
    imported_at>now()-interval '1 hour' AS fresh,ARRAY(SELECT category_id FROM product_source_categories WHERE supplier_item_id=$1 ORDER BY 1) AS links
    FROM product_enrichments WHERE supplier_item_id=$1`, [item])).rows[0];

  const dry = await backfillTypeCategories(schema.pool, rows, dict, { dryRun: true });
  assert.deepEqual(dry, { rows: 4, mapped: 2, curated: 0, changed: 1, unchanged: 1, missing: 1, noType: 1, unmappedTypes: [{ type: "wiper", count: 1 }] });
  assert.equal((await state(items[0])).fresh, false);

  const first = await backfillTypeCategories(schema.pool, rows, dict);
  assert.deepEqual(first, dry);
  const written = await state(items[0]);
  assert.equal(written.fresh, true);
  assert.deepEqual(written.links, [10]);
  assert.deepEqual(written.categories, categoriesForType(dict, "brake-disc"));
  assert.deepEqual(await state(items[1]), { categories: null, fresh: false, links: [] });
  assert.deepEqual(await state(items[2]), { categories: null, fresh: false, links: [] });
  assert.deepEqual(await state(items[4]), { categories: fromPage, fresh: false, links: [10] });

  await schema.pool.query("UPDATE product_enrichments SET imported_at=now()-interval '1 day' WHERE supplier_item_id=$1", [items[0]]);
  const second = await backfillTypeCategories(schema.pool, rows, dict);
  assert.equal(second.changed, 0);
  assert.equal(second.unchanged, 2);
  assert.equal((await state(items[0])).fresh, false);
  assert.deepEqual((await state(items[0])).links, [10]);
  assert.deepEqual(await state(items[4]), { categories: fromPage, fresh: false, links: [10] });
});

test("PostgreSQL: parts2world part types (#852) are fetched once per article and backfilled when the article still matches", { skip }, async () => {
  // The dictionary of the test above (brake-disc -> 10, oil-filter -> 20).
  const dict = await loadTypeCategories(schema.pool, { curated: [] });
  const p2w: string[] = [];
  for (const code of ["P1", "P2", "P3", "P4"]) p2w.push((await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,
    product_data,price_data,stock_data,product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,'{"uk":"FEBI","ac":"PARCA","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
    RETURNING id::text`, [basbug, code])).rows[0].id);
  const write = (item: string, url: string, manufacturer: string, part: string) => schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,
    supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,imported_at) VALUES($1,'X','FEBI',$2,'test',$3,$4,'{"specifications":[]}',now()-interval '1 day')`,
    [item, url, manufacturer, part]);
  // Two rows share article 100/101 (through different vehicle types): one job, the lower type, both rows counted.
  const shared = [productUrl({ articleId: 100, linkId: 101, vehicleTypeId: 7 }), productUrl({ articleId: 100, linkId: 101, vehicleTypeId: 5 })];
  const other = productUrl({ articleId: 200, linkId: 201, vehicleTypeId: 9 }), none = productUrl({ articleId: 300, linkId: 300, vehicleTypeId: 9 });
  await write(p2w[0], shared[0], "FEBI BILSTEIN", "171209");
  await write(p2w[1], shared[1], "FEBI BILSTEIN", "171209");
  await write(p2w[2], other, "MANN-FILTER", "W 712");
  await write(p2w[3], none, "BOSCH", "1");

  const pending = await pendingArticleTypes(schema.pool);
  assert.equal(pending.length, 3);
  assert.deepEqual(pending.find(p => p.articleId === 100), { articleId: 100, linkId: 101, vehicleTypeId: 5, rows: 2 });

  // Upsert: a second answer replaces the first.
  await saveArticleType(schema.pool, { articleId: 100, linkId: 101, brand: "FEBI BILSTEIN", partNumber: "171209", spareInfo: "Wiper" });
  await saveArticleType(schema.pool, { articleId: 100, linkId: 101, brand: "FEBI BILSTEIN", partNumber: "171209", spareInfo: "Brake Disc" });
  // The live answer names another part than the stored enrichment: no type.
  await saveArticleType(schema.pool, { articleId: 200, linkId: 201, brand: "MANN-FILTER", partNumber: "W 713", spareInfo: "Oil Filter" });
  // No article for these ids.
  await saveArticleType(schema.pool, { articleId: 300, linkId: 300, brand: null, partNumber: null, spareInfo: null });
  assert.equal((await schema.pool.query("SELECT count(*)::int AS n FROM parts2world_article_types")).rows[0].n, 3);
  // A later answer without a name keeps the stored name with its brand and part number.
  await saveArticleType(schema.pool, { articleId: 100, linkId: 101, brand: null, partNumber: null, spareInfo: null });
  assert.deepEqual((await schema.pool.query("SELECT brand,part_number,spare_info FROM parts2world_article_types WHERE article_id=100")).rows,
    [{ brand: "FEBI BILSTEIN", part_number: "171209", spare_info: "Brake Disc" }]);
  assert.deepEqual(await pendingArticleTypes(schema.pool), []);
  assert.deepEqual((await pendingArticleTypes(schema.pool, { retry: true })).map(p => p.articleId), [300]);

  const typed = await parts2worldTypedEnrichments(schema.pool);
  const byItem = new Map(typed.map(t => [t.supplierItemId, t]));
  assert.equal(typed.length, 4);
  assert.deepEqual(byItem.get(p2w[0]), { supplierItemId: p2w[0], sourceUrl: shared[0], type: "brake-disc" });
  assert.equal(byItem.get(p2w[1])?.type, "brake-disc");
  assert.equal(byItem.get(p2w[2])?.type, null);
  assert.equal(byItem.get(p2w[3])?.type, null);

  const result = await backfillTypeCategories(schema.pool, typed, dict);
  assert.deepEqual(result, { rows: 4, mapped: 2, curated: 0, changed: 2, unchanged: 0, missing: 0, noType: 2, unmappedTypes: [] });
  const state = async (item: string) => (await schema.pool.query<{ categories: unknown; links: number[] }>(`SELECT payload->'categories' AS categories,
    ARRAY(SELECT category_id FROM product_source_categories WHERE supplier_item_id=$1 ORDER BY 1) AS links FROM product_enrichments WHERE supplier_item_id=$1`, [item])).rows[0];
  assert.deepEqual(await state(p2w[0]), { categories: categoriesForType(dict, "brake-disc"), links: [10] });
  assert.deepEqual(await state(p2w[1]), { categories: categoriesForType(dict, "brake-disc"), links: [10] });
  assert.deepEqual(await state(p2w[2]), { categories: null, links: [] });
  assert.deepEqual(await state(p2w[3]), { categories: null, links: [] });
});

test("PostgreSQL: a parts2world enrichment without a stored part type takes the crawl catalog's (#1747)", { skip }, async () => {
  const dict = await loadTypeCategories(schema.pool, { curated: [] });
  // parts2world.articles is a schema of its own, shared by the database (db/parts2world-catalog.sql): synthetic ids, deleted after.
  const articles = [9200000000001, 9200000000002, 9200000000003, 9200000000004];
  const items: string[] = [];
  for (const code of ["CRAWL1", "CRAWL2", "CRAWL3", "CRAWL4"]) items.push((await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,
    product_data,price_data,stock_data,product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,'{"uk":"BOSCH","ac":"PARCA","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
    RETURNING id::text`, [basbug, code])).rows[0].id);
  const urls = articles.map(articleId => productUrl({ articleId, linkId: articleId + 1, vehicleTypeId: 5 }));
  const write = (item: string, url: string, part: string) => schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,
    supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,imported_at) VALUES($1,'X','BOSCH',$2,'test','BOSCH',$3,'{"specifications":[],"categories":[]}',now()-interval '1 day')`,
    [item, url, part]);
  const article = (articleId: number, part: string, name: string) => schema.pool.query(`INSERT INTO parts2world.articles(article_id,first_link_id,first_car_id,
    first_group_id,brand,part_number,brand_key,part_key,spare_info) VALUES($1,$2,1,1,'BOSCH',$3,'BOSCH',$4,$5)`, [articleId, articleId + 1, part, part.replace(/\W/g, ""), name]);
  try {
    await write(items[0], urls[0], "F 026 407 327");
    await write(items[1], urls[1], "F 026 407 328");
    await write(items[2], urls[2], "F 026 407 329");
    await write(items[3], urls[3], "F 026 407 330");
    // No stored answer: the catalog names the type (spelling of the part number aside).
    await article(articles[0], "F026407327", "Oil Filter");
    // The catalog names another part: no type.
    await article(articles[1], "F 026 407 999", "Oil Filter");
    // A stored answer with a name wins over the catalog.
    await article(articles[2], "F 026 407 329", "Oil Filter");
    await saveArticleType(schema.pool, { articleId: articles[2], linkId: articles[2] + 1, brand: "BOSCH", partNumber: "F 026 407 329", spareInfo: "Brake Disc" });
    // A stored answer without a name leaves the catalog's.
    await article(articles[3], "F 026 407 330", "Oil Filter");
    await saveArticleType(schema.pool, { articleId: articles[3], linkId: articles[3] + 1, brand: null, partNumber: null, spareInfo: null });

    const typed = new Map((await parts2worldTypedEnrichments(schema.pool)).map(t => [t.supplierItemId, t.type]));
    assert.deepEqual(items.map(item => typed.get(item)), ["oil-filter", null, "brake-disc", "oil-filter"]);
    const rows = (await parts2worldTypedEnrichments(schema.pool)).filter(t => items.includes(t.supplierItemId));
    const result = await backfillTypeCategories(schema.pool, rows, dict);
    assert.equal(result.mapped, 3);
    assert.equal(result.noType, 1);
    const links = async (item: string) => (await schema.pool.query<{ ids: number[] }>(
      "SELECT ARRAY(SELECT category_id FROM product_source_categories WHERE supplier_item_id=$1 ORDER BY 1) AS ids", [item])).rows[0].ids;
    assert.deepEqual(await Promise.all(items.map(links)), [[20], [], [10], [20]]);
  } finally {
    await schema.pool.query("DELETE FROM parts2world.articles WHERE article_id=ANY($1::bigint[])", [articles]);
  }
});

test("PostgreSQL: fetch-types --uncategorized asks only articles no category and no crawl name covers (#1749)", { skip }, async () => {
  const articles = [9300000000001, 9300000000002, 9300000000003, 9300000000004];
  const items: string[] = [];
  for (const code of ["UNCAT1", "UNCAT2", "UNCAT3", "UNCAT4"]) items.push((await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,
    product_data,price_data,stock_data,product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,'{"uk":"BOSCH","ac":"PARCA","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
    RETURNING id::text`, [basbug, code])).rows[0].id);
  const write = (index: number, categories: unknown) => schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,
    supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,imported_at) VALUES($1,'X','BOSCH',$2,'test','BOSCH',$3,$4,now()-interval '1 day')`,
    [items[index], productUrl({ articleId: articles[index], linkId: articles[index] + 1, vehicleTypeId: 5 }), `P${index}`, JSON.stringify({ specifications: [], categories })]);
  try {
    await write(0, []);                                                   // no category, not in the catalog: asked
    await write(1, [category(10)]);                                       // has a category: not asked
    await write(2, []);                                                   // the catalog names it: not asked
    await write(3, []);                                                   // in the catalog without a name: asked
    await schema.pool.query(`INSERT INTO parts2world.articles(article_id,first_link_id,first_car_id,first_group_id,brand,part_number,brand_key,part_key,spare_info)
      VALUES($1,$2,1,1,'BOSCH','P2','BOSCH','P2','Oil Filter'),($3,$4,1,1,'BOSCH','P3','BOSCH','P3',NULL)`, [articles[2], articles[2] + 1, articles[3], articles[3] + 1]);
    const asked = async (options: { uncategorized?: boolean }) => (await pendingArticleTypes(schema.pool, options)).map(p => p.articleId).filter(id => articles.includes(id)).sort();
    assert.deepEqual(await asked({}), articles);
    assert.deepEqual(await asked({ uncategorized: true }), [articles[0], articles[3]]);
  } finally {
    await schema.pool.query("DELETE FROM parts2world.articles WHERE article_id=ANY($1::bigint[])", [articles]);
  }
});

test("PostgreSQL: the curated list maps and writes types the learned dictionary does not know", { skip }, async () => {
  const [item] = (await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,
    product_data,price_data,stock_data,product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK','C1','{"uk":"FEBI","ac":"PARCA","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
    RETURNING id::text`, [basbug])).rows;
  const url = "https://spareto.com/products/febi-bilstein-brake-rotor/c1";
  await enrichment(item.id, url, "FEBI BILSTEIN", { specifications: [] });
  const curated: CuratedType[] = [{ type: "brake-rotor", alias: "brake-disc" }, { type: "oil-cartridge", categories: [{ id: 20, name: "Oil filters" }] }];
  const dict = await loadTypeCategories(schema.pool, { curated, strict: true });
  await assert.rejects(loadTypeCategories(schema.pool, { curated: [{ type: "x", categories: [{ id: 20, name: "Oil filter" }] }], strict: true }), /x: category 20 is "Oil filters"/);
  const rows = [{ supplierItemId: item.id, sourceUrl: url, type: "brake-rotor" }, { supplierItemId: item.id, sourceUrl: url + "-other", type: "oil-cartridge" }];
  const result = await backfillTypeCategories(schema.pool, rows, dict);
  assert.deepEqual(result, { rows: 2, mapped: 2, curated: 2, changed: 1, unchanged: 0, missing: 1, noType: 0, unmappedTypes: [] });
  const state = (await schema.pool.query<{ categories: unknown; links: number[] }>(`SELECT payload->'categories' AS categories,
    ARRAY(SELECT category_id FROM product_source_categories WHERE supplier_item_id=$1 ORDER BY 1) AS links FROM product_enrichments WHERE supplier_item_id=$1`, [item.id])).rows[0];
  assert.deepEqual(state, { categories: categoriesForType(dict, "brake-disc"), links: [10] });
});

test("PostgreSQL: a worker's dictionary is empty, not an error, without learned types", { skip }, async () => {
  const client = await schema.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM product_type_categories");
    assert.equal((await loadTypeCategoriesOrEmpty(client)).exact.size, 0);
  } finally { await client.query("ROLLBACK"); client.release(); }
});
