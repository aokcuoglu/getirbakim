import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import pg from "pg";
import { isolatedSchema } from "./isolated-schema";

// The last-good reads behind every storefront page (#1487), in an isolated copy of the schema: the category tree and the
// vehicle brand list keep serving their previous rows when the database fails, and the home page's optional sections
// degrade instead of throwing. Nothing is written to the shared database's tables.
// next/navigation builds React contexts that the react-server condition's React does not have: swap it for its one export
// used here (unstable_rethrow only re-throws Next's own control-flow errors, which this test never raises).
const nodeRequire = createRequire(import.meta.url);
const navigationId = realpathSync(nodeRequire.resolve("next/navigation"));
nodeRequire.cache[navigationId] = { id: navigationId, filename: navigationId, loaded: true, exports: { unstable_rethrow: () => {} } } as unknown as NodeJS.Module;

type Categories = typeof import("../src/modules/store/categories");
type Brands = typeof import("../src/modules/store/vehicle-catalog.server");
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let closeDb: () => Promise<void>;
// getStoreCategories calls connection(), which needs a request scope: a static work store lets it run.
let workStorage: typeof import("next/dist/server/app-render/work-async-storage.external").workAsyncStorage;
const inRequest = <T>(run: () => Promise<T>) => workStorage.run({ route: "/test", forceStatic: true } as Parameters<typeof workStorage.run>[0], run);
/** A second copy of a module with its own process cache: a cold process. */
const fresh = async <T>(path: string, name: string) => await import(`${path}?${name}`) as T;
const categoriesPath = "../src/modules/store/categories.ts", brandsPath = "../src/modules/store/vehicle-catalog.server.ts";

/** Runs `run` with the statements `fails` accepts rejected with an error; every statement's text goes to `texts`. */
async function intercepted(fails: (text: string) => Error | undefined, run: () => Promise<unknown>, texts: string[] = []) {
  const original = pg.Client.prototype.query;
  pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
    const config = args[0];
    const text = typeof config === "string" ? config : (config as { text?: string } | undefined)?.text ?? "";
    texts.push(text);
    const failure = fails(text);
    if (!failure) return (original as (...rest: unknown[]) => unknown).apply(this, args);
    const callback = args.find(arg => typeof arg === "function") as ((error: Error) => void) | undefined;
    if (!callback) return Promise.reject(failure);
    process.nextTick(() => callback(failure));
    return undefined;
  } as typeof original;
  try {
    await run();
  } finally {
    pg.Client.prototype.query = original;
  }
}
const failure = (code: string) => Object.assign(new Error(`simulated ${code}`), { code });
const failures = [failure("57014"), new Error("timeout exceeded when trying to connect")];
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

before(async () => {
  schema = await isolatedSchema("home_reads_test");
  await schema.pool.query(`INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
    ('trodo',3,NULL,'Yedek parçalar','yedek-parca','{3}','','{}'),('trodo',252,3,'Fren','fren','{3,252}','','{}');
    INSERT INTO source_category_labels(source,category_id,locale,name,slug) VALUES
    ('trodo',3,'tr','Yedek parçalar','yedek-parca'),('trodo',252,'tr','Fren','fren');
    INSERT INTO vehicle_brands(id,name,display_name) VALUES(2,'VW','VW'),(1,'AUDI','AUDI')`);
  Object.assign(globalThis, { AsyncLocalStorage });
  workStorage = (await import("next/dist/server/app-render/work-async-storage.external")).workAsyncStorage;
  closeDb = async () => (await import("../src/lib/db")).db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

test("the category tree and the vehicle brands keep the previous rows when their reload fails after the TTL", async t => {
  t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const error of failures) {
    const categories = await fresh<Categories>(categoriesPath, `ttl-${error.message}`);
    const brands = await fresh<Brands>(brandsPath, `ttl-${error.message}`);
    const loadedCategories = await inRequest(categories.getStoreCategories);
    const loadedBrands = await brands.getVehicleBrands();
    assert.deepEqual(loadedCategories.map(category => category.slug), ["yedek-parca", "fren"]);
    assert.deepEqual(loadedBrands.map(brand => brand.name), ["AUDI", "VW"]);
    t.mock.timers.tick(11 * 60_000);
    const texts: string[] = [];
    await intercepted(text => /source_categor|vehicle_brands/.test(text) ? error : undefined, async () => {
      assert.equal(await inRequest(categories.getStoreCategories), loadedCategories, `${error.message}: stale categories served`);
      assert.equal(await brands.getVehicleBrands(), loadedBrands, `${error.message}: stale brands served`);
      await settle();
      assert.equal(await inRequest(categories.getStoreCategories), loadedCategories, `${error.message}: still served after the failed reload`);
      assert.equal(await brands.getVehicleBrands(), loadedBrands);
      assert.deepEqual(await inRequest(categories.getStoreCategoriesOrEmpty), loadedCategories);
    }, texts);
    assert.ok(texts.some(text => text.includes("source_categories")) && texts.some(text => text.includes("vehicle_brands")), "the reloads were attempted");
  }
});

test("a cold failing read still throws for the shared functions and the header variant renders empty", async t => {
  const logged = t.mock.method(console, "error", () => {});
  for (const error of failures) {
    const categories = await fresh<Categories>(categoriesPath, `cold-${error.message}`);
    const brands = await fresh<Brands>(brandsPath, `cold-${error.message}`);
    await intercepted(text => /source_categor|vehicle_brands/.test(text) ? error : undefined, async () => {
      await assert.rejects(inRequest(categories.getStoreCategories), error);
      await assert.rejects(brands.getVehicleBrands(), error);
      assert.deepEqual(await inRequest(categories.getStoreCategoriesOrEmpty), []);
    });
  }
  assert.ok(logged.mock.calls.length >= 1, "the degraded read was logged");
});

test("homeProductCategories sends no statement without cards", async () => {
  const { homeProductCategories } = await import("../src/modules/store/home");
  const texts: string[] = [];
  await intercepted(() => undefined, async () => assert.equal((await homeProductCategories([], [])).size, 0), texts);
  assert.deepEqual(texts, []);
});
