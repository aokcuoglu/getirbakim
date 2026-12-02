// Usage: npm run harness:css -- --unused [file.css ...]   (measure-css.mjs calls `runUnused`)
// Unused class selector probe (#1642): lists the class selectors of the shipped storefront stylesheet(s) that no
// storefront source references, biggest first, as a candidate list for trimming (not a CI gate, exit 0). Reads the CSS
// chunks of the last `npm run build` (.next/static/chunks/*.css, the workspace chunk skipped), or compiles the given
// files. A class counts as referenced when it appears as a whole token (same `boundary` scan as
// scripts/test-stylesheet-scope.ts) in the comment-stripped corpus of the non-admin sources under src/app,
// src/components and src/content, where a ui file contributes only the exports the storefront imports. Class names
// composed at run time (template strings, cva keys) look unreferenced: check before deleting.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import postcss from "postcss";
import { resolve, sourceFiles } from "../test-helpers/import-graph.ts";
import { adminSentinel } from "./css-chunks.mjs";

export const isAdmin = (file) => file.startsWith("src/app/yonetim/") || file.startsWith("src/components/admin/");

export const boundary = (name) =>
  new RegExp(`(?<![A-Za-z0-9_\\-:/\\[\\].!])${name.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")}(?![A-Za-z0-9_\\-:/\\[\\]])`);

/** `text` without block and line comments (a `//` after `:` or a quote is kept: URLs). */
export const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

/** Top-level `function`/`const` declarations of a ui file, each with the text up to the next declaration. */
export function declarations(text) {
  const starts = [...text.matchAll(/^(?:export\s+)?(?:function|const)\s+([A-Za-z0-9_]+)/gm)];
  return starts.map((match, index) => ({ name: match[1], text: text.slice(match.index, starts[index + 1]?.index ?? text.length) }));
}

/** Named value imports of a ui file (`import { A, B as C } from "<specifier>"`). */
export function namedImports(text) {
  const found = [];
  for (const [, names, specifier] of text.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm)) {
    found.push({ specifier, names: names.split(",").map((part) => part.trim().replace(/^type\s+.*/, "").split(/\s+as\s+/)[0]).filter(Boolean) });
  }
  return found;
}

/**
 * Which top-level exports of the `uiFiles` the storefront `files` import, directly or through another export of the same
 * or another ui file. Returns { chunks: Map<"file#Name", { file, name, text }>, used: Map<key, first importer>,
 * wholeModule: files that import a ui module as a namespace or dynamically }.
 */
export function usedUiExports({ files, uiFiles, read }) {
  const chunks = new Map();
  for (const file of uiFiles) for (const chunk of declarations(read(file))) chunks.set(`${file}#${chunk.name}`, { file, ...chunk });

  const used = new Map();
  const queue = [];
  const mark = (key, by) => {
    if (chunks.has(key) && !used.has(key)) {
      used.set(key, by);
      queue.push(key);
    }
  };

  const wholeModule = [];
  for (const file of files) {
    const text = read(file);
    if (/import\s*\*\s*as\s+\w+\s+from\s*["']@\/components\/ui\//.test(text) || /import\(\s*["']@\/components\/ui\//.test(text)) wholeModule.push(file);
    for (const { specifier, names } of namedImports(text)) {
      const target = specifier.startsWith("@/components/ui/") ? resolve(file, specifier) : undefined;
      if (target) for (const name of names) mark(`${target}#${name}`, file);
    }
  }

  while (queue.length) {
    const key = queue.shift();
    const chunk = chunks.get(key);
    const importer = used.get(key);
    for (const other of chunks.values()) {
      if (other.file === chunk.file && other.name !== chunk.name && new RegExp(`\\b${other.name}\\b`).test(chunk.text)) mark(`${other.file}#${other.name}`, importer);
    }
    for (const { specifier, names } of namedImports(read(chunk.file))) {
      const target = specifier.startsWith("@/components/ui/") ? resolve(chunk.file, specifier) : undefined;
      if (target) for (const name of names) if (new RegExp(`\\b${name}\\b`).test(chunk.text)) mark(`${target}#${name}`, importer);
    }
  }
  return { chunks, used, wholeModule };
}

/** The ui files the storefront sheet scans: every `src/components/ui/*.tsx` not named in globals.css `@source not`. */
export function scannedUiFiles(globalsCss) {
  const names = globalsCss.match(/@source not "\.\.\/components\/ui\/\{([^}]+)\}\.tsx";/)?.[1];
  const excluded = new Set((names ?? "").split(",").map((name) => `src/components/ui/${name}.tsx`));
  return readdirSync("src/components/ui")
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => path.join("src/components/ui", name))
    .filter((file) => !excluded.has(file));
}

function contentFiles() {
  return readdirSync("src/content", { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:json|mdx?)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * One comment-stripped corpus of what the storefront can reference: non-admin sources under src/app, src/components and
 * src/content (ui files excluded), the used declarations and the preamble of the scanned ui files, content json/md.
 */
export function referenceText({ read = (file) => readFileSync(file, "utf8"), scannedUi = scannedUiFiles(read("src/app/globals.css")) } = {}) {
  const sources = [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/content")].filter((file) => !isAdmin(file));
  const plain = sources.filter((file) => !file.startsWith("src/components/ui/"));
  const { chunks, used } = usedUiExports({ files: sourceFiles("src").filter((file) => !isAdmin(file) && !file.startsWith("src/components/ui/")), uiFiles: scannedUi, read });
  const parts = plain.map((file) => stripComments(read(file)));
  for (const file of scannedUi) {
    const text = read(file);
    const first = declarations(text)[0];
    parts.push(stripComments(first ? text.slice(0, text.indexOf(first.text)) : text));
  }
  for (const [key, chunk] of chunks) if (used.has(key)) parts.push(stripComments(chunk.text));
  for (const file of contentFiles()) parts.push(read(file));
  return parts.join("\n");
}

/** A class selector token as written in source: `\:` → `:`, `\[` → `[`, hex escapes (`\32 xl` → `2xl`). */
export function unescapeClass(token) {
  return token
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");
}

/** Index of the `)` closing the `(` at `open`. */
function closingParen(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === "\\") index++;
    else if (text[index] === "(") depth++;
    else if (text[index] === ")" && --depth === 0) return index;
  }
  return text.length;
}

/** Top-level comma parts of `text`. */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "\\") index++;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/**
 * What a selector requires: { required: class names all needed, anyOf: one entry per multi-argument `:is()`/`:where()`,
 * each a list of alternatives (themselves requirements) of which one is enough }. Unescaped `[...]` parts and `:not(...)`
 * are ignored; a single-argument `:is(.dark *)` stays required.
 */
function requirements(selector) {
  const anyOf = [];
  let out = "";
  for (let index = 0; index < selector.length; index++) {
    const char = selector[index];
    if (char === "\\") {
      out += char + (selector[index + 1] ?? "");
      index++;
    } else if (char === "[") {
      let quote = "";
      for (index++; index < selector.length; index++) {
        const inner = selector[index];
        if (inner === "\\") index++;
        else if (quote) {
          if (inner === quote) quote = "";
        } else if (inner === '"' || inner === "'") quote = inner;
        else if (inner === "]") break;
      }
    } else if (selector.startsWith(":not(", index)) {
      index = closingParen(selector, index + 4);
    } else if (selector.startsWith(":is(", index) || selector.startsWith(":where(", index)) {
      const open = selector.indexOf("(", index);
      const close = closingParen(selector, open);
      const args = splitTopLevel(selector.slice(open + 1, close));
      if (args.length > 1) {
        anyOf.push(args.map(requirements));
        index = close;
      } else out += char;
    } else out += char;
  }
  const required = [...out.matchAll(/\.((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[A-Za-z0-9_-])+)/g)].map((match) => unescapeClass(match[1]));
  return { required, anyOf };
}

/** The class names (unescaped) a selector requires; classes of multi-argument `:is()`/`:where()` are alternatives and left out. */
export function selectorClasses(selector) {
  return requirements(selector).required;
}

const everyClass = (need) => [...need.required, ...need.anyOf.flatMap((group) => group.flatMap(everyClass))];

/** The class names that make `need` unsatisfiable; empty when it holds. An `anyOf` group fails only if every alternative does. */
function lacking(need, referenced) {
  const missing = need.required.filter((name) => !referenced(name));
  for (const group of need.anyOf) {
    const failed = group.map((alternative) => lacking(alternative, referenced));
    if (failed.every((names) => names.length)) missing.push(...failed.flat());
  }
  return missing;
}

const bytes = (text) => Buffer.byteLength(text);

function atRuleOf(rule) {
  const chain = [];
  for (let parent = rule.parent; parent && parent.type !== "root"; parent = parent.parent) if (parent.type === "atrule") chain.unshift(`@${parent.name} ${parent.params}`.trim());
  return chain.join(" > ");
}

const inKeyframes = (rule) => {
  for (let parent = rule.parent; parent; parent = parent.parent) if (parent.type === "atrule" && /keyframes$/i.test(parent.name)) return true;
  return false;
};

/**
 * Rules of `css` that require a class `isReferenced` rejects. A comma part is unused when any class it requires is;
 * a rule with every part unused is `full` and costs its whole text, otherwise the unused parts and commas.
 * Returns { rows: [{ className, selector, bytes, atRule, full }] sorted by bytes, totalBytes, classCount, unusedClassCount }.
 */
export function unusedSelectors(css, isReferenced) {
  const root = postcss.parse(css);
  const verdict = new Map();
  const referenced = (name) => {
    if (!verdict.has(name)) verdict.set(name, isReferenced(name));
    return verdict.get(name);
  };
  const classes = new Set();
  const rows = [];
  root.walkRules((rule) => {
    if (inKeyframes(rule)) return;
    const parts = rule.selectors;
    let unusedBytes = 0;
    let unusedParts = 0;
    const missing = new Set();
    for (const part of parts) {
      const need = requirements(part);
      for (const name of everyClass(need)) classes.add(name);
      const unmet = lacking(need, referenced);
      if (!unmet.length) continue;
      unusedParts++;
      unusedBytes += bytes(part) + 1;
      for (const name of unmet) missing.add(name);
    }
    if (!unusedParts) return;
    const full = unusedParts === parts.length;
    rows.push({ className: [...missing].join(" "), selector: rule.selector, bytes: full ? bytes(rule.toString()) : unusedBytes, atRule: atRuleOf(rule), full });
  });
  rows.sort((a, b) => b.bytes - a.bytes);
  const unusedClasses = new Set(rows.flatMap((row) => row.className.split(" ")));
  return { rows, totalBytes: rows.reduce((sum, row) => sum + row.bytes, 0), classCount: classes.size, unusedClassCount: unusedClasses.size };
}

/** `css` with the fully unused rules of `rows` removed. */
export function without(css, rows) {
  const drop = new Set(rows.filter((row) => row.full).map((row) => `${row.atRule}\u0000${row.selector}`));
  const root = postcss.parse(css);
  root.walkRules((rule) => {
    if (drop.has(`${atRuleOf(rule)}\u0000${rule.selector}`)) rule.remove();
  });
  return root.toString();
}

const kb = (value) => (value / 1024).toFixed(1);
const gzipSize = (text) => gzipSync(text, { level: 9 }).length;

function report(label, css, isReferenced, top) {
  const { rows, totalBytes, classCount, unusedClassCount } = unusedSelectors(css, isReferenced);
  const after = without(css, rows);
  console.log(`${label}: ${unusedClassCount} of ${classCount} class selectors unreferenced, ${kb(totalBytes)} KB raw, sheet gzip ${kb(gzipSize(css))} → ${kb(gzipSize(after))} KB (gzip counts only fully removable rules)`);
  for (const row of rows.slice(0, top)) {
    console.log(`${String(row.bytes).padStart(6)}  ${row.selector}${row.atRule ? `  [${row.atRule}]` : ""}  unreferenced: ${row.className}${row.full ? "" : " (partial)"}`);
  }
  if (rows.length > top) console.log(`        … ${rows.length - top} more rules`);
}

/** Prints the report for each sheet; returns the exit code (0, or 2 when there is no build and no file was given). */
export async function runUnused({ root = ".next", files = [], compile, top = 40 } = {}) {
  const sheets = [];
  if (files.length) {
    for (const file of files) sheets.push([file, await compile(file)]);
  } else {
    const dir = path.join(root, "static/chunks");
    const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".css")).sort() : [];
    if (!names.length) {
      console.error(`measure-css: no build in ${root} (run npm run build first)`);
      return 2;
    }
    for (const name of names) {
      const css = readFileSync(path.join(dir, name), "utf8");
      if (!css.includes(adminSentinel)) sheets.push([path.join(dir, name), css]);
    }
  }
  const corpus = referenceText();
  const cache = new Map();
  const isReferenced = (name) => {
    if (!cache.has(name)) cache.set(name, corpus.includes(name) && boundary(name).test(corpus));
    return cache.get(name);
  };
  for (const [label, css] of sheets) report(label, css, isReferenced, top);
  return 0;
}
