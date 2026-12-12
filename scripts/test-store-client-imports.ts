import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { imports, resolve, sourceFiles } from "./test-helpers/import-graph";

// Zod is ~90 kB of transfer; one "use client" file that reaches it ships it to every storefront page (#968).
const adminRoots = ["src/components/admin", "src/app/yonetim"];
const files = sourceFiles("src");

const head = (text: string) => text.slice(0, 200);
const isClient = (text: string) => /^\s*(?:\/\/.*\n\s*)*"use client"/.test(head(text));
const isServerOnly = (text: string) => /^\s*(?:\/\/.*\n\s*)*"use server"/.test(head(text));

/** The static import chain from `file` to a module matching `match`, if any (`import()` is not followed). */
function chainTo(file: string, match: (specifier: string, from: string) => boolean, seen = new Set<string>()): string[] | undefined {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const text = fs.readFileSync(file, "utf8");
  if (isServerOnly(text)) return undefined;
  for (const specifier of imports(text)) {
    if (match(specifier, file)) return [file, specifier];
    const target = resolve(file, specifier);
    if (target && !adminRoots.some(root => target.startsWith(root))) {
      const chain = chainTo(target, match, seen);
      if (chain) return [file, ...chain];
    }
  }
  return undefined;
}

const isZod = (specifier: string) => specifier === "zod" || specifier.startsWith("zod/");

test("no storefront client component reaches zod", () => {
  const found = files
    .filter(file => !adminRoots.some(root => file.startsWith(root)) && isClient(fs.readFileSync(file, "utf8")))
    .map(file => chainTo(file, isZod))
    .filter((chain): chain is string[] => Boolean(chain))
    .map(chain => chain.join(" -> "));
  assert.deepEqual(found, []);
});

// The header and the cookie banner are on every storefront page; their sheets, popover and checkboxes load on first intent
// through `lazyModule(() => import(...))` (#1017). A static import would put Base UI's dialog stack back into every page.
const headerRoots = ["src/app/(store)/layout.tsx", "src/components/layout/site-header.tsx", "src/components/privacy/cookie-consent.tsx", "src/components/garage/garage-button.tsx", "src/components/assistant/assistant-launcher.tsx"];
const deferred = ["@base-ui/react/dialog", "@base-ui/react/popover", "@base-ui/react/checkbox", "@base-ui/react/tabs", "@base-ui/react/select"];

test("header never statically reaches the deferred Base UI modules", () => {
  const found = headerRoots
    .map(root => chainTo(root, specifier => deferred.includes(specifier)))
    .filter((chain): chain is string[] => Boolean(chain))
    .map(chain => chain.join(" -> "));
  assert.deepEqual(found, []);
});

test("the home page and footer never statically reach Base UI Collapsible or Checkbox", () => {
  const banned = ["@base-ui/react/collapsible", "@base-ui/react/checkbox"];
  const found = ["src/app/(store)/layout.tsx", "src/app/(store)/page.tsx"]
    .map(root => chainTo(root, specifier => banned.includes(specifier)))
    .filter((chain): chain is string[] => Boolean(chain))
    .map(chain => chain.join(" -> "));
  assert.deepEqual(found, [], "use StoreCheckbox / a plain disclosure button on the home page and in the footer (#1640)");
});

test("the deferred modules are still reached through import()", () => {
  for (const [file, target] of [
    ["src/components/garage/garage-button.tsx", "./vehicle-sheet"],
    ["src/components/navigation/category-menu.tsx", "./category-sheet"],
    ["src/components/auth/account-menu.tsx", "./account-panel"],
    ["src/components/privacy/cookie-consent.tsx", "./cookie-settings"],
    ["src/components/assistant/assistant-launcher.tsx", "./assistant-panel"],
    ["src/components/site/lazy-select.tsx", "./select"],
  ]) assert.match(fs.readFileSync(file, "utf8"), new RegExp(`import\\("${target.replace(".", "\\.")}"\\)`), file);
});

// #1604: query.ts carries the synonym tables and the parser (server work); the minimum-length rule the search box needs lives in min-length.ts.
test("no storefront client component statically reaches the search query parser", () => {
  const found = files
    .filter(file => !adminRoots.some(root => file.startsWith(root)) && isClient(fs.readFileSync(file, "utf8")))
    .map(file => chainTo(file, (specifier, from) => resolve(from, specifier) === "src/modules/search/query.ts"))
    .filter((chain): chain is string[] => Boolean(chain))
    .map(chain => chain.join(" -> "));
  assert.deepEqual(found, [], "import normalizeSearchText / searchTooShort from @/modules/search/min-length");
});

// The select placeholder (site/select-trigger.tsx, no Base UI) must look like the stock trigger it stands in for.
test("the placeholder's trigger and value classes are the stock ones", async () => {
  const { selectTriggerBase, selectValueBase } = await import("../src/components/site/select-trigger");
  const stock = fs.readFileSync("src/components/ui/select.tsx", "utf8");
  assert.ok(stock.includes(JSON.stringify(selectTriggerBase)), "selectTriggerBase drifted from ui/select.tsx");
  assert.ok(stock.includes(JSON.stringify(selectValueBase)), "selectValueBase drifted from ui/select.tsx");
});

// #1213: a server component that imports lucide puts the icon definition and long dedupe references into the RSC flight.
// Storefront server files use StoreIcon (a name-keyed client wrapper); this list only shrinks; it is empty since #1333.
const lucideAllowlist: string[] = [];

// Permanent: no "use client" directive, but every importer is a client component, so it is client by inheritance and costs no flight.
const lucideInherited = ["src/components/navigation/category-parts.tsx"];

test("storefront server components do not import lucide-react", () => {
  const importing = files
    .filter(file => (file.startsWith("src/app/(store)/") || file.startsWith("src/components/")) && !file.startsWith("src/components/ui/") && !file.startsWith("src/components/admin/"))
    .filter(file => { const text = fs.readFileSync(file, "utf8"); return !isClient(text) && imports(text).includes("lucide-react"); })
    .sort();
  const unexpected = importing.filter(file => !lucideAllowlist.includes(file) && !lucideInherited.includes(file));
  assert.deepEqual(unexpected, [], "use StoreIcon from @/components/site/store-icon in storefront server components");
  const stale = [...lucideAllowlist, ...lucideInherited].filter(file => !importing.includes(file));
  assert.deepEqual(stale, [], "these files no longer import lucide-react: remove them from the allowlist");
});

// useModule() is a hook (useSyncExternalStore): behind &&, || or ?: it changes the hook count between renders and crashes the page (#1604).
test("lazyModule's useModule() is always called unconditionally", () => {
  const found = files
    .filter(file => /\.useModule\(\)/.test(fs.readFileSync(file, "utf8")))
    .flatMap(file => fs.readFileSync(file, "utf8").split("\n")
      .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
      .filter(({ line }) => /(?:&&|\|\||\?\??)\s*!*[\w.]*\.useModule\(\)/.test(line) || /\bif\s*\(.*\.useModule\(\)/.test(line))
      .map(({ at }) => at));
  assert.deepEqual(found, [], "assign useModule() to a const at the top of the component, then branch on it");
});
