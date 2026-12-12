// Shopper-facing product names (#1844) and the equivalents table's title (#1928).
import assert from "node:assert/strict";
import test from "node:test";
import { brandedPartName, shopperPartName, supplierTypeName, titleCase, turkishPartOrder, vehicleFitLine, vehiclePartTitle } from "../src/modules/store/shopper-name";
import { hasEquivalents, withoutPartNumber } from "../src/modules/store/shopper-references";
import { listingCardModel, homeCardModel } from "../src/modules/store/listing-card";
import { productSummary } from "../src/modules/store/product-summary";
import type { CatalogProduct } from "../src/modules/store/catalog";

const product = (name: string, overrides: Partial<{ name_overridden: boolean; display_brand: string; display_code: string }> = {}) =>
  ({ name, name_overridden: false, display_brand: "TRW", display_code: "GDB1528", ...overrides });

test("position words move to the front, as Turkish names a part", () => {
  assert.equal(turkishPartOrder("Fren Balatası Ön"), "Ön Fren Balatası");
  assert.equal(turkishPartOrder("Stop Lambası Dış Sol"), "Dış Sol Stop Lambası");
  assert.equal(turkishPartOrder("Ön Fren Balatası"), "Ön Fren Balatası");
  assert.equal(turkishPartOrder("Ön"), "Ön");
  assert.equal(titleCase("Fren balatası"), "Fren Balatası");
  assert.equal(titleCase("ABS sensörü"), "ABS Sensörü");
});

test("the supplier name's part type stops at numbers and vehicle makes, at most five words", () => {
  assert.equal(supplierTypeName("FREN BALATASI ON"), "Ön Fren Balatası");
  assert.equal(supplierTypeName("ON FREN BALATASI FISLI FABIA 1,4 00>03 A6 1,8T"), "Ön Fren Balatası Fişli Fabia");
  assert.equal(supplierTypeName("HAVA FILTRESI PEUGEOT 206"), "Hava Filtresi");
  assert.equal(supplierTypeName("BRAKE PAD SET, DISC BRAKE"), "Disk Fren Balata Seti");
  assert.equal(supplierTypeName("EGR RADYATOR CONTASI AMAROK CRAFTER GOLF VI VII"), "EGR Radyatör Contası Amarok Crafter");
});

test("layers: admin name, enrichment name, the supplier type naming the category, the category, the supplier type", () => {
  assert.equal(shopperPartName(product("Ön balata seti TRW GDB1528", { name_overridden: true })), "Ön balata seti");
  assert.equal(shopperPartName(product("FREN BALATASI ON"), { curatedName: "Fren balatası ön" }), "Ön fren balatası");
  assert.equal(shopperPartName(product("FREN BALATASI ON"), { categoryName: "Fren balataları" }), "Ön Fren Balatası");
  assert.equal(shopperPartName(product("EGR RADYATOR CONTASI AMAROK CRAFTER"), { categoryName: "EGR valfi contası" }), "EGR Valfi Contası");
  assert.equal(shopperPartName(product("FREN BALATASI ON TRW GDB1528")), "Ön Fren Balatası");
  // A name of only the brand and part number names nothing; one starting with a number is read whole, without the code.
  assert.equal(shopperPartName(product("TRW GDB1528")), "Yedek Parça");
  assert.equal(shopperPartName(product("Tekma Mega X 15W40 208 Litre Motor Yağı", { display_brand: "MOTUL", display_code: "100172" }), { categoryName: "Motor yağı" }), "Tekma Mega X 15W40 208 Litre Motor Yağı");
  assert.equal(shopperPartName(product("4100 POWER 15W50 4 LITRE MOTOR YAGI", { display_brand: "MOTUL", display_code: "100271" })), "4100 Power 15W50 4 Litre Motor Yağı");
});

test("fit line: the garage vehicle with ile uyumlu, or nothing", () => {
  assert.equal(vehicleFitLine("Renault Clio V (2019–2023)"), "Renault Clio V (2019–2023) ile uyumlu");
  assert.equal(vehicleFitLine(null), null);
  assert.equal(brandedPartName("Ön Fren Balatası", "TRW"), "TRW Ön Fren Balatası");
});

test("a part name loses the product's own part number", () => {
  assert.equal(withoutPartNumber("TRW GDB1528 ön balata, GDB 1528 fişli.", ["GDB1528", "TRW GDB1528"]), "ön balata, fişli.");
  assert.equal(withoutPartNumber("Gdb-1528 uyumlu", ["GDB1528"]), "uyumlu");
  assert.equal(withoutPartNumber("XGDB1528 kalır", ["GDB1528"]), "XGDB1528 kalır");
  assert.equal(withoutPartNumber("12 ve 120 mm", ["12"]), "12 ve 120 mm");
});

test("the equivalents table keeps every brand's numbers; its title names equivalents only when other brands are listed (#1928)", () => {
  const oemBrands = new Set(["AUDI", "VW"]);
  assert.equal(hasEquivalents({ rows: [["AUDI", ["4B0698151AD"]], ["VW", ["8E0698151"]]], oemBrands }), false);
  assert.equal(hasEquivalents({ rows: [["AUDI", ["4B0698151AD"]], ["FERODO", ["FDB1407", ["FDB1408", "/urun/ferodo-on-fren-balatasi-1"]]]], oemBrands }), true);
});

test("the summary names the maker without a part number", () => {
  const base = { title: "Ön Fren Balatası", brand: "TRW", partNumber: "", models: [], modelsFromDescription: false, referenceBrands: [], oemBrands: new Set<string>() };
  assert.equal(productSummary(base)[0], "Ön Fren Balatası, TRW tarafından üretilir.");
  assert.equal(productSummary({ ...base, brand: "ORIJINAL", original: true })[0], "Ön Fren Balatası, araç üreticisinin orijinal parçasıdır.");
});

const row = {
  id: "0000df72-b78a-4fca-92ec-700be2e7baf2", category: null, supplier: "basbug", code: "TRW GDB1528", name: "FREN BALATASI ON",
  brand: "TRW", description: "", price_kurus: 100000, stock: 3, updated_at: new Date(0), oem: "4B0698151AD", source: "supplier",
  company: "x", available: true, max_quantity: 3, stock_label: "Stokta", pricing_snapshot: {}, display_brand: "TRW",
  display_code: "GDB1528", name_overridden: false, brand_label: "TRW", price_only: false,
} as unknown as CatalogProduct;

test("cards carry no part number; the vehicle leads the title of a vehicle page or a fitting product (#1936)", () => {
  const plain = listingCardModel({ product: row });
  assert.equal(plain.title, "Ön Fren Balatası");
  assert.equal(plain.name, "Ön Fren Balatası");
  assert.ok(!JSON.stringify(plain).includes("GDB1528"), JSON.stringify(plain));
  // A product that fits the garage vehicle names it in the title; the name stays bare and there is no fit line.
  const fitting = listingCardModel({ product: row, fitsVehicle: true, vehicleChecked: true, titleVehicle: "Renault Clio V (2019–2023)" });
  assert.equal(fitting.title, "Renault Clio V (2019–2023) Ön Fren Balatası");
  assert.equal(fitting.name, "Ön Fren Balatası");
  assert.ok(!("fitLine" in fitting));
  assert.equal(fitting.fit, "match");
  // A vehicle the product is not linked to does not name it.
  const other = listingCardModel({ product: row, vehicleChecked: true, titleVehicle: "Renault Clio V (2019–2023)" });
  assert.equal(other.title, "Ön Fren Balatası");
  assert.ok(!("fitLine" in other));
  assert.ok(!("fitLine" in plain));
  // Fitting without a vehicle name keeps the bare title and no fit line.
  const nameless = listingCardModel({ product: row, fitsVehicle: true, vehicleChecked: true });
  assert.equal(nameless.title, "Ön Fren Balatası");
  assert.ok(!("fitLine" in nameless));
  // A vehicle page names its vehicle on every card, brand-less, and wins over the garage vehicle.
  const page = listingCardModel({ product: row, pageVehicle: "Renault Clio 5 (2019–)", fitsVehicle: true, vehicleChecked: true, titleVehicle: "Renault Clio V (2019–2023)" });
  assert.equal(page.title, "Renault Clio 5 (2019–) Ön Fren Balatası");
  assert.equal(page.name, "Ön Fren Balatası");
  assert.ok(!("fitLine" in page));
  assert.ok(!page.title.includes("TRW"));
  const home = homeCardModel({ product: row });
  assert.equal(home.title, "TRW Ön Fren Balatası");
  assert.ok(!JSON.stringify(home).includes("GDB1528"));
});

test("vehiclePartTitle puts the vehicle before the part name", () => {
  assert.equal(vehiclePartTitle("Hava Filtresi", "Renault Clio 5 (2019–)"), "Renault Clio 5 (2019–) Hava Filtresi");
  assert.equal(vehiclePartTitle("Hava Filtresi"), "Hava Filtresi");
  assert.equal(vehiclePartTitle("Hava Filtresi", null), "Hava Filtresi");
  assert.equal(vehiclePartTitle("Hava Filtresi", ""), "Hava Filtresi");
});

test("a supplier name that opens with its brand and part number reads as its part type (#1844)", () => {
  const name = (raw: string, brand: string, code: string) => shopperPartName({ name: raw, name_overridden: false, display_brand: brand, display_code: code });
  assert.equal(name("TRW GDB1528 FREN BALATASI ON", "TRW", "GDB1528"), "Ön Fren Balatası");
  assert.equal(name("MANN W 712/95 YAG FILTRESI", "MANN", "W 712/95"), "Yağ Filtresi");
  // #952: a known English type reads Turkish whatever its case, so the cart, the contract and the order line agree.
  assert.equal(name("Brake disc", "TEST", "AGR-1"), "Fren Diski");
});
