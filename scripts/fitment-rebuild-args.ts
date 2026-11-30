import { z } from "zod";

// Pure helpers of scripts/rebuild-product-fitments.ts (kept apart so tests can import them without a database).

export type RebuildArgs = { itemsFile: string | null; dryRun: boolean; after: string | null };

const usage = "Usage: rebuild-product-fitments.ts [--items=<json file of supplier item ids> | --dry-run | --after=<supplier item uuid>]";

/** No arguments rebuild everything (bounded); --items=<file> rebuilds those items. --dry-run and --after only apply to the bounded rebuild. Anything else is an error. */
export function parseRebuildArgs(argv: string[]): RebuildArgs {
  const parsed: RebuildArgs = { itemsFile: null, dryRun: false, after: null };
  for (const arg of argv) {
    if (arg.startsWith("--items=") && parsed.itemsFile === null && arg.length > "--items=".length) parsed.itemsFile = arg.slice("--items=".length);
    else if (arg === "--dry-run" && !parsed.dryRun) parsed.dryRun = true;
    else if (arg.startsWith("--after=") && parsed.after === null) {
      const id = z.uuid().safeParse(arg.slice("--after=".length));
      if (!id.success) throw new Error(`--after must be a supplier item uuid. ${usage}`);
      parsed.after = id.data;
    } else throw new Error(`Unknown or repeated argument: ${arg}. ${usage}`);
  }
  if (parsed.itemsFile !== null && (parsed.dryRun || parsed.after !== null)) throw new Error(`--items cannot be combined with --dry-run or --after. ${usage}`);
  return parsed;
}

const itemsSchema = z.array(z.uuid());

/** The --items file: a JSON array of supplier item uuids (possibly empty). */
export function parseRebuildItems(text: string): string[] {
  const result = itemsSchema.safeParse(JSON.parse(text));
  if (!result.success) throw new Error(`The --items file must be a JSON array of supplier item uuids: ${result.error.issues[0]?.message ?? "invalid"}`);
  return result.data;
}
