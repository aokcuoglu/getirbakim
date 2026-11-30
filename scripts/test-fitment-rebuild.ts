import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { parseRebuildArgs, parseRebuildItems } from "./fitment-rebuild-args";
import { FITMENT_MATCHER_VERSION, type FitmentMatch } from "../src/modules/store/fitment-matcher";
import { ENRICHMENT_FK, fitmentsDiffer, isVanishedProduct, rebuildFitmentsBounded, takeBatch, type StoredFitment } from "../src/modules/store/fitment-rebuild";
import { rebuildProductFitments } from "../src/modules/store/fitment-sync";
import { importBundleEnrichments } from "./storefront-bundle-enrichments";

// The scoped fitment rebuild of the storefront sync (#561): rebuilding the items a bundle wrote plus the rows of an
// older matcher version leaves product_vehicle_fitments exactly as a full rebuild would.

test("rebuild arguments are strict: no arguments rebuild everything, anything unknown is an error", () => {
  assert.deepEqual(parseRebuildArgs([]), { itemsFile: null, dryRun: false, after: null });
  assert.deepEqual(parseRebuildArgs(["--items=/tmp/items.json"]), { itemsFile: "/tmp/items.json", dryRun: false, after: null });
  const resume = randomUUID();
  assert.deepEqual(parseRebuildArgs(["--dry-run"]), { itemsFile: null, dryRun: true, after: null });
  assert.deepEqual(parseRebuildArgs([`--after=${resume}`, "--dry-run"]), { itemsFile: null, dryRun: true, after: resume });
  assert.throws(() => parseRebuildArgs(["--after=nope"]), /--after must be a supplier item uuid/);
  assert.throws(() => parseRebuildArgs(["--after="]), /--after must be a supplier item uuid/);
  assert.throws(() => parseRebuildArgs(["--items=/tmp/x.json", "--dry-run"]), /cannot be combined/);
  assert.throws(() => parseRebuildArgs([`--after=${resume}`, "--items=/tmp/x.json"]), /cannot be combined/);
  assert.throws(() => parseRebuildArgs(["--dry-run", "--dry-run"]), /Unknown or repeated argument/);
  for (const argv of [["--item=/tmp/x.json"], ["--items"], ["--items="], ["/tmp/x.json"], ["--items=a", "--items=b"], ["--full"]]) {
    assert.throws(() => parseRebuildArgs(argv), /Unknown or repeated argument/, argv.join(" "));
  }
  const id = randomUUID();
  assert.deepEqual(parseRebuildItems(JSON.stringify([id])), [id]);
  assert.deepEqual(parseRebuildItems("[]"), []);
  assert.throws(() => parseRebuildItems(JSON.stringify(["not-a-uuid"])), /JSON array of supplier item uuids/);
  assert.throws(() => parseRebuildItems(JSON.stringify({ items: [id] })), /JSON array of supplier item uuids/);
  assert.throws(() => parseRebuildItems(JSON.stringify([1])), /JSON array of supplier item uuids/);
});

test("takeBatch takes the longest prefix within the byte cap, and at least one row", () => {
  const key = (id: string, bytes: number) => ({ id, bytes });
  assert.deepEqual(takeBatch([], 100), []);
  assert.deepEqual(takeBatch([key("a", 40), key("b", 40), key("c", 40)], 100).map(k => k.id), ["a", "b"]);
  assert.deepEqual(takeBatch([key("a", 40), key("b", 60), key("c", 1)], 100).map(k => k.id), ["a", "b"]);
  assert.deepEqual(takeBatch([key("a", 500), key("b", 1)], 100).map(k => k.id), ["a"], "an oversized payload still runs alone");
  assert.deepEqual(takeBatch([key("a", 10), key("b", 500), key("c", 1)], 100).map(k => k.id), ["a"], "a prefix, never a skip");
});

test("fitmentsDiffer compares count, type, status, candidates, matcher version and the source flag", () => {
  const match = (over: Partial<FitmentMatch> = {}): FitmentMatch => ({ sourceIndex: 0, source: {} as FitmentMatch["source"], typeId: 340, status: "matched", candidateTypeIds: [340], ...over });
  const row = (at?: number, value?: unknown, at2?: number, value2?: unknown): StoredFitment => {
    const stored: unknown[] = [0, 340, "matched", [340], FITMENT_MATCHER_VERSION, true];
    if (at !== undefined) stored[at] = value;
    if (at2 !== undefined) stored[at2] = value2;
    return stored as StoredFitment;
  };
  assert.equal(fitmentsDiffer([row()], [match()]), "same");
  assert.equal(fitmentsDiffer([], []), "same");
  assert.equal(fitmentsDiffer([], [match()]), "differs");
  assert.equal(fitmentsDiffer([row()], []), "differs");
  assert.equal(fitmentsDiffer([row(3, [341, 340])], [match({ candidateTypeIds: [340, 341] })]), "same", "candidate order is heap order, not meaning");
  assert.equal(fitmentsDiffer([row(1, 341)], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(1, null)], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(2, "ambiguous")], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(3, [340, 341])], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(4, "strict-v2")], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(0, 1)], [match()]), "differs");
  assert.equal(fitmentsDiffer([row(5, false)], [match()]), "source-unknown");
  assert.equal(fitmentsDiffer([row(5, false, 2, "ambiguous")], [match()]), "differs");
});

describe("scoped fitment rebuild", { skip: !process.env.DATABASE_URL }, () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  const ids: Record<string, string> = {};

  const vehicle = (overrides: Record<string, unknown> = {}) => ({ model: "MERCEDES-BENZ 190 (W201)", engineAndCodes: "2.0 M102", fuel: "Petrol",
    kw: 90, ps: 122, cc: 1997, from: "09/1984", to: "08/1993", ...overrides });
  const matched = vehicle();
  const datesDiffer = vehicle({ from: "01/1985" });
  const modelMissing = vehicle({ model: "OPEL ASTRA G" });
  const ambiguous = vehicle({ model: "TOYOTA COROLLA", engineAndCodes: "1.6", kw: 81, ps: 110, cc: 1598, from: "01/2000", to: "12/2005" });
  const byType = vehicle({ model: "UNKNOWN MODEL", engineAndCodes: "X", typeId: 344 });

  const payload = (vehicles: unknown[]) => JSON.stringify({ specifications: [], vehicles, oemNumbers: {}, crossReferences: {} });
  async function item(key: string) {
    const code = `TST ${key}`;
    ids[key] = (await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('basbug','BASBUG','G','MRK',$1,'{"uk":"TST","ac":"TEST","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now())
      RETURNING id::text`, [code])).rows[0].id;
  }
  async function enrich(key: string, vehicles: unknown[]) {
    await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload)
      VALUES($1,$2,'TST','https://example.com/x','test','TST',$2,$3)`, [ids[key], `TST ${key}`, payload(vehicles)]);
  }
  /** Writes a payload the way the bundle import does: without touching the fitments. */
  const setVehicles = (key: string, vehicles: unknown[]) =>
    schema.pool.query("UPDATE product_enrichments SET payload=$2 WHERE supplier_item_id=$1", [ids[key], payload(vehicles)]);
  async function rebuild(items?: string[]) {
    const client = await schema.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await rebuildProductFitments(client, { items });
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  const snapshot = async () => (await schema.pool.query(`SELECT supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,candidate_type_ids,matcher_version
    FROM product_vehicle_fitments ORDER BY 1,2`)).rows;
  const matchedAt = async (key: string) => (await schema.pool.query<{ at: string }>(
    "SELECT string_agg(matched_at::text,',' ORDER BY source_index) AS at FROM product_vehicle_fitments WHERE supplier_item_id=$1", [ids[key]])).rows[0].at;
  const queued = async () => (await schema.pool.query<{ kind: string; id: string }>("SELECT kind,id::text FROM product_enrichment_shared_queue ORDER BY 2")).rows;
  const statuses = async (key: string) => (await schema.pool.query<{ match_status: string }>(
    "SELECT match_status FROM product_vehicle_fitments WHERE supplier_item_id=$1 ORDER BY source_index", [ids[key]])).rows.map(row => row.match_status);

  before(async () => {
    schema = await isolatedSchema("fitment_rebuild_test");
    await schema.pool.query(`INSERT INTO vehicle_brands(id,name,display_name) VALUES(1,'MERCEDES-BENZ','MERCEDES-BENZ'),(2,'TOYOTA','TOYOTA');
      INSERT INTO vehicle_models(id,brand_id,name) VALUES(10,1,'190 (W201)'),(20,2,'COROLLA');
      INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,year_of_constr_to,search_text) VALUES
       (340,10,'2.0',1997,'Petrol','Benzin',122,90,'1984-09-01','1993-08-01','2.0'),
       (344,10,'2.3',2299,'Petrol','Benzin',136,100,'1984-09-01','1993-08-01','2.3'),
       (900,20,'1.6',1598,'Petrol','Benzin',110,81,'2000-01-01','2005-12-01','1.6'),
       (901,20,'1.6',1598,'Petrol','Benzin',110,81,'2000-01-01','2005-12-01','1.6');`);
    for (const key of ["A", "B", "C", "D", "E"]) await item(key);
    await enrich("A", [matched, modelMissing]);
    await enrich("B", [matched, byType]);
    await enrich("D", [matched, ambiguous, byType]);
    await enrich("E", [matched, datesDiffer, byType]);
  });
  after(async () => { await schema?.drop(); });

  test("a full rebuild derives every product's fitments", async () => {
    const result = await rebuild();
    assert.deepEqual({ mode: result.mode, requested: result.requested, outdated: result.outdated, products: result.products },
      { mode: "full", requested: 0, outdated: 0, products: 4 });
    assert.deepEqual(result.counts, { matched: 7, model_missing: 1, ambiguous: 1, dates_differ: 1 });
    assert.deepEqual(await statuses("D"), ["matched", "ambiguous", "matched"]);
    assert.deepEqual(await statuses("E"), ["matched", "dates_differ", "matched"]);
  });

  test("a scoped rebuild of the written items plus outdated rows equals a full rebuild", async () => {
    const dBefore = await matchedAt("D");
    await setVehicles("A", [modelMissing, ambiguous, byType]);
    await setVehicles("B", []);
    await enrich("C", [datesDiffer, matched]);
    // E was built by an older matcher: wrong rows that only a version-aware rebuild repairs; E is not in the list.
    await schema.pool.query(`UPDATE product_vehicle_fitments SET matcher_version='strict-v2',
      match_status=CASE WHEN match_status='matched' THEN 'ambiguous' ELSE match_status END,vehicle_type_id=NULL WHERE supplier_item_id=$1`, [ids.E]);
    await schema.pool.query("TRUNCATE product_enrichment_shared_queue");

    const result = await rebuild([ids.A, ids.B, ids.C, randomUUID()]);
    assert.deepEqual({ mode: result.mode, requested: result.requested, outdated: result.outdated, products: result.products },
      { mode: "scoped", requested: 4, outdated: 1, products: 4 });
    const scoped = await snapshot();
    assert.equal(await matchedAt("D"), dBefore, "an untouched product is not rewritten");
    assert.deepEqual(await statuses("B"), []);
    assert.deepEqual(await statuses("C"), ["dates_differ", "matched"]);
    assert.deepEqual(await statuses("E"), ["matched", "dates_differ", "matched"]);
    assert.equal((await schema.pool.query("SELECT 1 FROM product_vehicle_fitments WHERE matcher_version<>$1", [FITMENT_MATCHER_VERSION])).rowCount, 0);
    const queue = await queued();
    assert.ok(queue.every(row => row.kind === "i"), JSON.stringify(queue));
    assert.deepEqual(new Set(queue.map(row => row.id)), new Set([ids.A, ids.B, ids.C, ids.E]));

    const full = await rebuild();
    assert.equal(full.mode, "full");
    assert.equal(full.products, 5);
    assert.deepEqual(await snapshot(), scoped);
    assert.notEqual(await matchedAt("D"), dBefore, "a full rebuild rewrites every product");
  });

  test("an empty item list with nothing outdated changes nothing", async () => {
    const before = await snapshot();
    await schema.pool.query("TRUNCATE product_enrichment_shared_queue");
    const result = await rebuild([]);
    assert.deepEqual({ mode: result.mode, requested: result.requested, outdated: result.outdated, products: result.products, counts: result.counts },
      { mode: "scoped", requested: 0, outdated: 0, products: 0, counts: {} });
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await queued(), []);
  });

  test("the bundle's enrichment upsert returns a row each time it is applied, unchanged or not", async () => {
    const client = await schema.pool.connect();
    try {
      await client.query("BEGIN");
      const bundleId = randomUUID(), missing = randomUUID();
      await client.query(`CREATE TEMP TABLE bundle_items ON COMMIT DROP AS
        SELECT * FROM (VALUES ($1::uuid,$2::uuid),($3::uuid,NULL::uuid)) t(bundle_id,id)`, [bundleId, ids.D, missing]);
      await client.query("CREATE TEMP TABLE bundle_media(bundle_id uuid,id uuid) ON COMMIT DROP");
      const row = (supplierItemId: string) => ({ supplier_item_id: supplierItemId, supplier_code: "TST D", supplier_brand: "TST", source_url: "https://example.com/x",
        source_method: "test", manufacturer: "TST", manufacturer_part_number: "TST D", image_id: null, payload: JSON.parse(payload([matched])),
        imported_at: "2026-11-01T00:00:00Z", match_basis: { type: "exact_part" } });
      const rows = [row(bundleId), row(missing)];
      assert.deepEqual(await importBundleEnrichments(client, rows), { written: 1, items: [ids.D] });
      assert.deepEqual(await importBundleEnrichments(client, rows), { written: 1, items: [ids.D] }, "a retried, unchanged row is written and returned again");
    } finally { await client.query("ROLLBACK"); client.release(); }
  });

  describe("bounded rebuild", () => {
    const oneRowPerBatch = { batchBytes: 1 };
    const rows = (key: string) => schema.pool.query("SELECT source_index,match_status,matcher_version,matched_at::text,xmin::text FROM product_vehicle_fitments WHERE supplier_item_id=$1 ORDER BY 1", [ids[key]]).then(result => result.rows);
    const fullSnapshotWithTimes = async () => (await schema.pool.query("SELECT supplier_item_id,source_index,matched_at::text FROM product_vehicle_fitments ORDER BY 1,2")).rows;
    /** What a full rebuild derives from the current state, computed in a transaction that is rolled back. */
    async function oracle() {
      const client = await schema.pool.connect();
      try {
        await client.query("BEGIN");
        await rebuildProductFitments(client, {});
        return (await client.query(`SELECT supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,candidate_type_ids,matcher_version
          FROM product_vehicle_fitments ORDER BY 1,2`)).rows;
      } finally { await client.query("ROLLBACK"); client.release(); }
    }

    test("a consistent state is left alone: nothing written, nothing queued", async () => {
      for (const key of ["F", "G", "H", "I"]) await item(key);
      for (const key of ["F", "G", "H", "I"]) await enrich(key, [matched, datesDiffer]);
      await rebuild();
      await schema.pool.query("TRUNCATE product_enrichment_shared_queue");
      const times = await fullSnapshotWithTimes();
      const dryRun = await rebuildFitmentsBounded(schema.pool, { dryRun: true, ...oneRowPerBatch });
      const result = await rebuildFitmentsBounded(schema.pool, oneRowPerBatch);
      for (const run of [dryRun, result]) {
        assert.deepEqual({ scanned: run.scanned, changed: run.changed, unchanged: run.unchanged, invalidCount: run.invalidCount, sourceFallbacks: run.sourceFallbacks },
          { scanned: 9, changed: 0, unchanged: 9, invalidCount: 0, sourceFallbacks: 0 });
        assert.equal(run.batches, 9, "one row per batch");
      }
      assert.deepEqual(await queued(), []);
      assert.deepEqual(await fullSnapshotWithTimes(), times);
    });

    test("a payload key the schema strips does not rewrite the product on every run", async () => {
      await schema.pool.query(`UPDATE product_enrichments SET payload=jsonb_set(payload,'{vehicles,0,extra}','"x"') WHERE supplier_item_id=$1`, [ids.F]);
      const before = await rows("F");
      const result = await rebuildFitmentsBounded(schema.pool);
      assert.equal(result.changed, 0);
      assert.equal(result.sourceFallbacks, 1);
      assert.deepEqual(await rows("F"), before);
    });

    test("changed products are the only ones rewritten; the dry run writes nothing; the result equals a full rebuild", async () => {
      await schema.pool.query(`INSERT INTO vehicle_brands(id,name,display_name) VALUES(3,'OPEL','OPEL');
        INSERT INTO vehicle_models(id,brand_id,name) VALUES(30,3,'ASTRA G');
        INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,year_of_constr_to,search_text) VALUES
         (950,30,'2.0',1997,'Petrol','Benzin',122,90,'1984-09-01','1993-08-01','2.0')`);
      await setVehicles("C", [matched, matched, byType]);
      await schema.pool.query("UPDATE product_vehicle_fitments SET matcher_version='strict-v2' WHERE supplier_item_id=$1", [ids.F]);
      await schema.pool.query("DELETE FROM product_vehicle_fitments WHERE supplier_item_id=$1 AND source_index=1", [ids.G]);
      await schema.pool.query(`INSERT INTO product_vehicle_fitments(supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,candidate_type_ids,matcher_version)
        VALUES($1,7,'{}',NULL,'model_missing','{}',$2)`, [ids.H, FITMENT_MATCHER_VERSION]);
      await schema.pool.query("TRUNCATE product_enrichment_shared_queue");
      const changedKeys = ["A", "C", "F", "G", "H"];
      const untouched = ["B", "D", "E", "I"];
      const keep = Object.fromEntries(await Promise.all(untouched.map(async key => [key, await rows(key)])));
      const snapshotBefore = await snapshot();

      const dryRun = await rebuildFitmentsBounded(schema.pool, { dryRun: true, ...oneRowPerBatch });
      assert.deepEqual({ dryRun: dryRun.dryRun, scanned: dryRun.scanned, changed: dryRun.changed, unchanged: dryRun.unchanged }, { dryRun: true, scanned: 9, changed: 5, unchanged: 4 });
      assert.deepEqual(await snapshot(), snapshotBefore);
      assert.deepEqual(await queued(), []);

      const result = await rebuildFitmentsBounded(schema.pool, oneRowPerBatch);
      assert.deepEqual({ mode: result.mode, scanned: result.scanned, changed: result.changed, unchanged: result.unchanged, invalidCount: result.invalidCount },
        { mode: "bounded", scanned: 9, changed: 5, unchanged: 4, invalidCount: 0 });
      assert.equal(result.lastId, Object.values(ids).sort().at(-1));
      assert.deepEqual(await snapshot(), await oracle());
      assert.deepEqual(await statuses("A"), ["matched", "ambiguous", "matched"]);
      assert.deepEqual(new Set((await queued()).map(row => row.id)), new Set(changedKeys.map(key => ids[key])));
      for (const key of untouched) assert.deepEqual(await rows(key), keep[key], `${key} keeps matched_at and xmin`);

      const again = await rebuildFitmentsBounded(schema.pool, oneRowPerBatch);
      assert.equal(again.changed, 0);
      assert.equal(again.unchanged, 9);
    });

    test("--after scans only larger ids, and the batches span the run", async () => {
      const sorted = Object.values(ids).sort();
      const result = await rebuildFitmentsBounded(schema.pool, { dryRun: true, after: sorted[4], batchBytes: 1 });
      assert.equal(result.scanned, sorted.length - 5);
      assert.equal(result.batches, sorted.length - 5);
      const paged = await rebuildFitmentsBounded(schema.pool, { dryRun: true, pageSize: 2 });
      assert.equal(paged.scanned, sorted.length);
    });

    test("the advisory lock is released between batches", async () => {
      let probed = 0;
      await rebuildFitmentsBounded(schema.pool, { ...oneRowPerBatch, onProgress: async () => {
        const other = await schema.pool.connect();
        try {
          await other.query("BEGIN");
          assert.equal((await other.query("SELECT pg_try_advisory_xact_lock(20261003,3) AS ok")).rows[0].ok, true);
          probed++;
        } finally { await other.query("ROLLBACK"); other.release(); }
      } });
      assert.equal(probed, 9);
    });

    test("a catalog change during the run aborts it", async () => {
      await assert.rejects(rebuildFitmentsBounded(schema.pool, { ...oneRowPerBatch, onProgress: async progress => {
        if (progress.batch === 2) await schema.pool.query("UPDATE vehicle_types SET name=name WHERE id=340");
      } }), /catalog changed.*last committed id/);
    });

    test("an invalid payload is skipped, counted and left untouched", async () => {
      await schema.pool.query(`UPDATE product_enrichments SET payload=jsonb_set(payload,'{vehicles}','"broken"') WHERE supplier_item_id=$1`, [ids.I]);
      await schema.pool.query("UPDATE product_vehicle_fitments SET matcher_version='strict-v2' WHERE supplier_item_id=$1", [ids.I]);
      const before = await rows("I");
      const result = await rebuildFitmentsBounded(schema.pool);
      assert.deepEqual({ invalid: result.invalid, invalidCount: result.invalidCount, scanned: result.scanned }, { invalid: [ids.I], invalidCount: 1, scanned: 8 });
      assert.deepEqual(await rows("I"), before);
    });

    test("a payload without a vehicles key is invalid, not empty, and its fitments stay", async () => {
      await schema.pool.query("UPDATE product_enrichments SET payload=payload-'vehicles' WHERE supplier_item_id=$1", [ids.F]);
      const before = await rows("F");
      const result = await rebuildFitmentsBounded(schema.pool, { dryRun: true });
      assert.ok(result.invalid.includes(ids.F));
      assert.equal(result.invalidCount, 2, "F and the broken I");
      assert.deepEqual(await rows("F"), before);
      await schema.pool.query("UPDATE product_enrichments SET payload=jsonb_set(payload,'{vehicles}',$2::jsonb) WHERE supplier_item_id=$1", [ids.F, JSON.stringify([matched, datesDiffer])]);
    });

    test("only the enrichment FK counts as a vanished product", async () => {
      const violation = (sql: string, params: unknown[]) => schema.pool.query(sql, params).then(() => null, (error: unknown) => error);
      const orphan = await violation(`INSERT INTO product_vehicle_fitments(supplier_item_id,source_index,source_vehicle,match_status,matcher_version)
        VALUES($1,0,'{}','model_missing','x')`, [randomUUID()]);
      assert.equal((orphan as { constraint?: string }).constraint, ENRICHMENT_FK, "the default FK name is what the predicate expects");
      assert.equal(isVanishedProduct(orphan), true);
      const unknownType = await violation(`INSERT INTO product_vehicle_fitments(supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,matcher_version)
        VALUES($1,99,'{}',987654,'matched','x')`, [ids.A]);
      assert.equal((unknownType as { code?: string }).code, "23503");
      assert.equal(isVanishedProduct(unknownType), false);
      assert.equal(isVanishedProduct(new Error("x")), false);
    });

    test("a mid-run failure reports the last committed id, and --after resumes from it", async () => {
      await schema.pool.query("UPDATE product_vehicle_fitments SET matcher_version='strict-v2' WHERE supplier_item_id=ANY($1::uuid[])", [[ids.A, ids.B, ids.C, ids.D, ids.E]]);
      const sorted = Object.values(ids).sort();
      const failure = await rebuildFitmentsBounded(schema.pool, { ...oneRowPerBatch, onProgress: progress => { if (progress.batch === 3) throw new Error("boom"); } })
        .then(() => null, (error: Error) => error);
      assert.ok(failure);
      assert.match(failure.message, new RegExp(`boom \\(last committed id: ${sorted[2]}, catalog revision: \\d+\\)`));
      // Batches 1-3 are committed; the resume rewrites exactly what is left of the five outdated products.
      const resumed = await rebuildFitmentsBounded(schema.pool, { after: sorted[2], ...oneRowPerBatch });
      assert.equal(resumed.scanned + resumed.invalidCount, sorted.length - 3);
      const rest = await rebuildFitmentsBounded(schema.pool);
      assert.equal(rest.changed, 0, "the failed run plus the resume left nothing outdated");
    });
  });
});
