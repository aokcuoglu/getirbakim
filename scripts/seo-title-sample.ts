import { Client } from "pg";
import { productPageTitle, productSeoTitle, numberWithoutBrand } from "../src/modules/seo/product-meta";
import { readableProductName } from "../src/modules/store/product-name";
import { turkishTypeName } from "../src/modules/store/suggestion-names";

// npm run seo:title-sample (#1743): prints the product page title before (productSeoTitle with the confirmed vehicles) and
// after (productPageTitle) for a small sample of the catalog, then counts titles over the 60 character budget and titles
// that lost their brand or part number. Read-only (the session is set read-only; a development database via the tunnel);
// exits 1 when a counter is above 0. It covers the supplier-name path only: the admin's and the enrichment's display names
// (`curatedName`) are not read here. The sample is repeatable: the three issue rows and a few table samples.
const issueRows = ["43d57a83-37cc-4eb4-bb82-2d76942e209e", "29506738-7030-457a-ab3a-b2a49548dc40", "e13a008c-1f01-446f-ae03-8b68e35d5016"];
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = new Client({ connectionString: url, options: "-c default_transaction_read_only=on", statement_timeout: 120_000 });

type Row = { id: string; brand: string; code: string; name: string; description: string | null; oem: string | null;
  vehicles: string[] | null; fits: string[] | null; category: string | null };

try {
  await client.connect();
  const ids = (await client.query<{ id: string }>(`
    SELECT id::text FROM (
      SELECT unnest($1::uuid[]) AS id
      UNION SELECT * FROM (SELECT id FROM supplier_items TABLESAMPLE SYSTEM (0.03) REPEATABLE (1743) WHERE presence='present' AND company='DINAMIK' LIMIT 25) a
    ) u`, [issueRows])).rows.map(row => row.id);
  const more = [
    (await client.query<{ id: string }>("SELECT supplier_item_id::text AS id FROM product_enrichments TABLESAMPLE SYSTEM (0.6) REPEATABLE (1743) LIMIT 15")).rows,
    (await client.query<{ id: string }>("SELECT supplier_item_id::text AS id FROM product_model_fitments TABLESAMPLE SYSTEM (0.05) REPEATABLE (1743) LIMIT 10")).rows,
  ].flat().map(row => row.id);
  const rows = (await client.query<Row>(`
    SELECT c.id::text, c.display_brand AS brand, c.display_code AS code, c.name, c.description, c.oem,
     (SELECT array_agg(DISTINCT v->>'model') FROM storefront_enrichments e, jsonb_array_elements(COALESCE(e.payload->'vehicles','[]'::jsonb)) v
       WHERE e.supplier_item_id=c.id AND v->>'model' IS NOT NULL) AS vehicles,
     (SELECT array_agg(DISTINCT b.display_name||' '||m.name) FROM storefront_description_fits f JOIN vehicle_models m ON m.id=f.model_id
       JOIN vehicle_brands b ON b.id=m.brand_id WHERE f.supplier_item_id=c.id) AS fits,
     (SELECT sl.name FROM product_source_categories pc JOIN source_categories sc ON sc.source=pc.source AND sc.category_id=pc.category_id
       JOIN source_category_labels sl ON sl.source=pc.source AND sl.category_id=pc.category_id AND sl.locale='tr'
       WHERE pc.supplier_item_id=c.id ORDER BY cardinality(sc.path_ids) DESC, pc.source, pc.category_id LIMIT 1) AS category
    FROM storefront_catalog c WHERE c.id = ANY($1::uuid[])`, [[...new Set([...ids, ...more])]])).rows;

  let over = 0, lost = 0;
  for (const row of rows) {
    const confirmed = [...new Set(row.vehicles ?? [])];
    const vehicles = confirmed.length ? confirmed : [...new Set(row.fits ?? [])];
    const hint = `${row.name} ${row.description ?? ""}`;
    const oem = row.oem ?? undefined;
    const before = productSeoTitle({ brand: row.brand, name: turkishTypeName(row.name) ?? readableProductName(row.name), partNumber: row.code, oem, vehicles: confirmed, hint });
    const after = productPageTitle({ brand: row.brand, partNumber: row.code, supplierName: row.name, categoryName: row.category ?? undefined, oem, vehicles, hint });
    if (after.length > 60) over++;
    if (!after.startsWith(row.brand) || !after.includes(numberWithoutBrand(row.code, row.brand))) lost++;
    console.log(`${row.name}\n   - ${before} (${before.length})\n   + ${after} (${after.length})`);
  }
  console.log(`rows ${rows.length}, over budget ${over}, lost brand or number ${lost}`);
  if (over > 0 || lost > 0) process.exitCode = 1;
} finally {
  await client.end();
}
