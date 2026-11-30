// Pure argument parser of scripts/import-vehicles.ts (kept apart so tests can import it without a database).

export type VehicleImportArgs = { dryRun: boolean; treeOnly: boolean; allowSlugLoss: boolean };

const usage = "Usage: import-vehicles.ts [--dry-run | --tree-only] [--allow-slug-loss]";

/** No flags is the full import (tree + bounded fitment rebuild after the commit, #1523). Unknown or repeated flags are errors; --dry-run cannot be combined with --tree-only. */
export function parseVehicleImportArgs(argv: string[]): VehicleImportArgs {
  const parsed: VehicleImportArgs = { dryRun: false, treeOnly: false, allowSlugLoss: false };
  for (const arg of argv) {
    if (arg === "--dry-run" && !parsed.dryRun) parsed.dryRun = true;
    else if (arg === "--tree-only" && !parsed.treeOnly) parsed.treeOnly = true;
    else if (arg === "--allow-slug-loss" && !parsed.allowSlugLoss) parsed.allowSlugLoss = true;
    else throw new Error(`Unknown or repeated argument: ${arg}. ${usage}`);
  }
  if (parsed.dryRun && parsed.treeOnly) throw new Error(`--dry-run and --tree-only cannot be combined. ${usage}`);
  return parsed;
}
