import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  findUnclassified,
  parseClassifiedTables,
  parseCreatedTables,
} from "./lib/dev-refresh-tables";

const INFRA_REPO = "aokcuoglu/getirbakim-infra";
const TSV_PATH = "docker/db-admin/dev-refresh/tables.tsv";

function fetchTsv(): string | null {
  const local = process.env.DEV_REFRESH_TABLES_TSV;
  try {
    if (local) return readFileSync(local, "utf8");
    return execFileSync(
      "gh",
      ["api", `repos/${INFRA_REPO}/contents/${TSV_PATH}`, "-H", "Accept: application/vnd.github.raw+json"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch {
    return null;
  }
}

const tsv = fetchTsv();
if (tsv === null) {
  console.log(
    `::warning::dev refresh table list (${INFRA_REPO} ${TSV_PATH}) could not be read; classification check skipped. Set DEV_REFRESH_TABLES_TSV or GH_TOKEN with read access.`,
  );
  process.exit(0);
}

const dbDir = join(process.cwd(), "db");
const created = [
  ...new Set(
    readdirSync(dbDir)
      .filter((file) => file.endsWith(".sql"))
      .flatMap((file) => parseCreatedTables(readFileSync(join(dbDir, file), "utf8"))),
  ),
].sort();
const missing = findUnclassified(created, parseClassifiedTables(tsv));

if (missing.length > 0) {
  console.error(`${missing.length} table(s) created by db/*.sql are not classified in the dev refresh list:`);
  for (const table of missing) console.error(`  ${table}`);
  console.error(
    `\nFix: add one "<schema>.<table>\\t<keep|anonymize|empty-personal|empty-bulk>" line per table to ${TSV_PATH} in ${INFRA_REPO} (and redeploy the Dev image). Otherwise the weekly prod -> dev refresh refuses to run.`,
  );
  process.exit(1);
}
console.log(`dev refresh classification ok (${created.length} tables checked)`);
