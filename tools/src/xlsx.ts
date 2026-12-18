import { unzipSync, strFromU8 } from "fflate";
import { XMLParser } from "fast-xml-parser";

/**
 * A minimal .xlsx reader: sheet names and cell values, nothing else. Enough
 * for the notice template, and small enough to run in the browser without a
 * spreadsheet library. Formulas are read by their cached value, if the file
 * was last saved by a spreadsheet program.
 */

export type CellValue = string | number | boolean;
export type Sheet = { name: string; cells: Map<string, CellValue> };

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => ["sheet", "row", "c", "si", "r", "Relationship"].includes(name),
});

type X = Record<string, unknown>;

function text(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (typeof node === "object") {
    const t = (node as X)["#text"];
    return t == null ? "" : String(t);
  }
  return "";
}

export function readXlsx(bytes: Uint8Array): Sheet[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("The file is not an Excel workbook (.xlsx).");
  }
  const read = (p: string) => (files[p] ? parser.parse(strFromU8(files[p])) : null);
  const wb = read("xl/workbook.xml");
  if (!wb) throw new Error("The file is not an Excel workbook (.xlsx).");
  const rels = read("xl/_rels/workbook.xml.rels");
  const targets = new Map<string, string>();
  for (const r of (rels?.Relationships?.Relationship ?? []) as X[]) {
    const t = String(r["@Target"]).replace(/^\/?(xl\/)?/, "");
    targets.set(String(r["@Id"]), `xl/${t}`);
  }
  const shared: string[] = [];
  const sst = read("xl/sharedStrings.xml");
  for (const si of (sst?.sst?.si ?? []) as X[]) {
    if (si.t != null) shared.push(text(si.t));
    else shared.push(((si.r ?? []) as X[]).map((r) => text(r.t)).join(""));
  }
  const sheets: Sheet[] = [];
  for (const s of (wb.workbook?.sheets?.sheet ?? []) as X[]) {
    const path = targets.get(String(s["@id"]));
    const doc = path ? read(path) : null;
    const cells = new Map<string, CellValue>();
    for (const row of (doc?.worksheet?.sheetData?.row ?? []) as X[]) {
      for (const c of (row.c ?? []) as X[]) {
        const ref = String(c["@r"]);
        const t = c["@t"];
        let value: CellValue | null = null;
        if (t === "s") value = shared[Number(text(c.v))] ?? "";
        else if (t === "inlineStr") value = text((c.is as X | undefined)?.t);
        else if (t === "str") value = text(c.v);
        else if (t === "b") value = text(c.v) === "1";
        else if (t === "e") value = null;
        else if (c.v != null && text(c.v) !== "") value = Number(text(c.v));
        if (value !== null && value !== "") cells.set(ref, value);
      }
    }
    sheets.push({ name: String(s["@name"]), cells });
  }
  return sheets;
}

/** An Excel date serial (1900 system) as YYYY-MM-DD. */
export function excelDate(v: CellValue | undefined): string | null {
  if (typeof v === "number") {
    const ms = Math.round((v - 25569) * 86400000);
    return new Date(ms).toISOString().slice(0, 10);
  }
  if (typeof v === "string") {
    const s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
    if (de) return `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}`;
  }
  return null;
}
