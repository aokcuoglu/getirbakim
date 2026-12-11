/** Pure helpers for scripts/check-dev-refresh-classification.ts (#1919). */

const CREATE_TABLE =
  /\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:"?[A-Za-z_][\w$]*"?\.)?"?[A-Za-z_][\w$]*"?)/gi;

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "");
}

/** Tables created by a db/*.sql source, normalised to `schema.name`. TEMP tables never match. */
export function parseCreatedTables(sql: string): string[] {
  const found = new Set<string>();
  for (const match of stripComments(sql).matchAll(CREATE_TABLE)) {
    const parts = match[1].replace(/"/g, "").toLowerCase().split(".");
    found.add(parts.length === 2 ? `${parts[0]}.${parts[1]}` : `public.${parts[0]}`);
  }
  return [...found].sort();
}

/** Classified tables of dev-refresh tables.tsv (`<schema>.<table>\t<class>`, `#` comments). */
export function parseClassifiedTables(tsv: string): Set<string> {
  const tables = new Set<string>();
  for (const line of tsv.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    tables.add(trimmed.split(/\s+/)[0].toLowerCase());
  }
  return tables;
}

export function findUnclassified(created: string[], classified: Set<string>): string[] {
  return created.filter((table) => !classified.has(table));
}
