// Merchant Center disapproval exports (#1670, #1843, #1940): the CSV's rows, which of them are image problems, and the
// feed image denylist (feed-image-denylist.ts) written back from the hashes found. Pure; scripts/merchant-image-flags.ts
// reads the database and the file.

export type MerchantIssue = { id: string; title: string; issue: string };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** CSV records with quoted fields ("" is a quote, commas and line breaks inside quotes stay); a leading BOM is dropped. */
function records(csv: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const text = csv.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (char === '"') quoted = false; else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(value => value !== "")) out.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some(value => value !== "")) out.push(row);
  return out;
}

/** The rows of an export (throws when its header lacks the id and issue columns; an empty text has none) with an id, a title and an issue title (columns Öğe Kimliği, Başlık, Sorun başlığı); rows whose id is no uuid are ignored. */
export function parseMerchantIssues(csv: string): MerchantIssue[] {
  const [header, ...rows] = records(csv);
  if (!header) return [];
  const column = (name: string) => header.findIndex(value => value.trim() === name);
  const idAt = column("Öğe Kimliği"), titleAt = column("Başlık"), issueAt = column("Sorun başlığı");
  if (idAt < 0 || issueAt < 0) throw new Error("Not a Merchant Center export: the header has no Öğe Kimliği / Sorun başlığı columns");
  return rows.flatMap(values => {
    const id = values[idAt]?.trim().toLowerCase() ?? "";
    return uuid.test(id) ? [{ id, title: titleAt < 0 ? "" : values[titleAt]?.trim() ?? "", issue: values[issueAt]?.trim() ?? "" }] : [];
  });
}

/** What an issue says about the image: baked-in promotional overlay, invalid encoding, or nothing about the image (policy, still processing). */
export function imageIssueKind(issue: Pick<MerchantIssue, "issue">): "overlay" | "encoding" | null {
  if (issue.issue === "Resimde tanıtım amaçlı yer paylaşımı") return "overlay";
  if (/^Resim kodlaması geçersiz/.test(issue.issue)) return "encoding";
  return null;
}

export type DenylistEntry = { sha256: string; note: string };

/** The existing entries plus the new ones, one per hash (the existing note wins), sorted by sha256. */
export function mergeDenylist(existing: readonly DenylistEntry[], added: readonly DenylistEntry[]): DenylistEntry[] {
  const byHash = new Map<string, DenylistEntry>();
  for (const entry of [...added, ...existing]) byHash.set(entry.sha256, entry);
  return [...byHash.values()].sort((a, b) => a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0);
}

/** The lines of the denylist array body, in the file's format. */
export function renderDenylistEntries(entries: readonly DenylistEntry[]): string {
  return entries.map(entry => `  { sha256: ${JSON.stringify(entry.sha256)}, note: ${JSON.stringify(entry.note)} },\n`).join("");
}
