import assert from "node:assert/strict";
import test from "node:test";
import { boundary, selectorClasses, unescapeClass, unusedSelectors, usedUiExports, without } from "./css-unused.mjs";

test("unescapeClass undoes CSS escapes", () => {
  assert.equal(unescapeClass("max-\\[600px\\]\\:text-\\[13px\\]"), "max-[600px]:text-[13px]");
  assert.equal(unescapeClass("\\32 xl\\:grid"), "2xl:grid");
  assert.equal(unescapeClass("p-0\\.5"), "p-0.5");
  assert.equal(unescapeClass("w-1\\/2"), "w-1/2");
});

test("selectorClasses ignores attribute parts and :not(), a compound requires both classes", () => {
  assert.deepEqual(selectorClasses('.a[data-slot="a.b"]'), ["a"]);
  assert.deepEqual(selectorClasses(".a:not(.x)"), ["a"]);
  assert.deepEqual(selectorClasses(".a .b"), ["a", "b"]);
  assert.deepEqual(selectorClasses(".\\32 xl\\:grid:hover"), ["2xl:grid"]);
  assert.deepEqual(selectorClasses(".max-\\[600px\\]\\:text-\\[13px\\]"), ["max-[600px]:text-[13px]"]);
});

test("boundary matches whole class tokens only", () => {
  assert.ok(boundary("text-sm").test('className="text-sm p-2"'));
  assert.ok(!boundary("text-sm").test('className="md:text-sm"'));
});

const referencedIn = (names) => (name) => names.includes(name);

test("unusedSelectors costs full rules whole and partial rules by the unused parts", () => {
  const css = ".a{color:red}.b{color:blue}.a,.b{margin:0}.c .a{top:0}";
  const { rows, totalBytes, classCount, unusedClassCount } = unusedSelectors(css, referencedIn(["a"]));
  assert.deepEqual(
    rows.map((row) => [row.selector, row.bytes, row.full]),
    [
      [".b", ".b{color:blue}".length, true],
      [".c .a", ".c .a{top:0}".length, true],
      [".a,.b", ".b".length + 1, false],
    ],
  );
  assert.equal(rows[1].className, "c");
  assert.equal(totalBytes, rows.reduce((sum, row) => sum + row.bytes, 0));
  assert.equal(classCount, 3);
  assert.equal(unusedClassCount, 2);
});

test("unusedSelectors looks inside @media and @layer, skips @keyframes and sorts by bytes", () => {
  const css = "@layer utilities{.small{a:b}@media (width>=48rem){.md\\:big{padding:1rem 2rem 3rem 4rem}}}@keyframes spin{from{x:y}to{x:z}}";
  const { rows } = unusedSelectors(css, () => false);
  assert.deepEqual(rows.map((row) => row.className), ["md:big", "small"]);
  assert.equal(rows[0].atRule, "@layer utilities > @media (width>=48rem)");
  assert.equal(rows[1].atRule, "@layer utilities");
});

test("without drops only the fully unused rules", () => {
  const css = ".a{color:red}.b{color:blue}.a,.b{margin:0}";
  const { rows } = unusedSelectors(css, referencedIn(["a"]));
  assert.equal(without(css, rows), ".a{color:red}.a,.b{margin:0}");
});

test("usedUiExports: an export referenced only by another unused export stays unused", () => {
  const files = {
    "src/app/page.tsx": 'import { Card } from "@/components/ui/card";\n',
    "src/components/ui/card.tsx": "export function Card() {}\nexport function CardTitle() {}\nexport function CardFooter() { return CardTitle }\n",
  };
  const { used, wholeModule } = usedUiExports({ files: ["src/app/page.tsx"], uiFiles: ["src/components/ui/card.tsx"], read: (file) => files[file] });
  assert.deepEqual([...used.keys()], ["src/components/ui/card.tsx#Card"]);
  assert.deepEqual(wholeModule, []);
});
