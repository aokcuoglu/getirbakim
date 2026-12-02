import { z } from "zod";

// Pure helpers of scripts/rebuild-product-fitments.ts (kept apart so tests can import them without a database).

export type RebuildArgs = { dryRun: boolean; after: string | null };

const usage = "Usage: rebuild-product-fitments.ts [--dry-run] [--after=<supplier item uuid>]";

/** No arguments rebuild everything (bounded). --dry-run and --after refine that rebuild. Anything else is an error. */
export function parseRebuildArgs(argv: string[]): RebuildArgs {
  const parsed: RebuildArgs = { dryRun: false, after: null };
  for (const arg of argv) {
    if (arg === "--dry-run" && !parsed.dryRun) parsed.dryRun = true;
    else if (arg.startsWith("--after=") && parsed.after === null) {
      const id = z.uuid().safeParse(arg.slice("--after=".length));
      if (!id.success) throw new Error(`--after must be a supplier item uuid. ${usage}`);
      parsed.after = id.data;
    } else throw new Error(`Unknown or repeated argument: ${arg}. ${usage}`);
  }
  return parsed;
}
