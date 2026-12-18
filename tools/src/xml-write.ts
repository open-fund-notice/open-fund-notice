import schema from "../../schema/ofn-1.0.schema.json";
import { OFN_XML_NAMESPACE, type Notice } from "./model";
import { CURRENCY_BLOCKS, MONEY_FIELDS, REPEATED, WRAPPERS } from "./xml-read";

/**
 * The JSON model as the XML embedded in the PDF (SPEC 4): the inverse of
 * xml-read.ts, so `ofnXmlToJson(noticeToXml(n))` gives `n` back.
 *
 *  · Element names in PascalCase, acronyms in capitals (IBAN, BIC, LEI, ISIN).
 *  · Every amount carries its currency as an attribute; a block that states
 *    its currency once in JSON (commitment, cashflow, statement, fx) drops
 *    the `currency` element, because its amounts carry it.
 *  · Scalars that describe an element are attributes: the version on
 *    <Notice>, the issuer's role, the cashflow's direction and methodology,
 *    a line's type and scope, a calculation row's label.
 *  · Elements come in the order of the JSON Schema's properties.
 */

type Json = Record<string, unknown>;
type SchemaNode = { $ref?: string; properties?: Record<string, SchemaNode>; items?: SchemaNode };

const ACRONYMS: Record<string, string> = { iban: "IBAN", bic: "BIC", lei: "LEI", isin: "ISIN" };

/** Attributes per schema definition ("" is the root). */
const ATTRIBUTES: Record<string, string[]> = {
  "": ["ofn_version", "ilpa_template"],
  issuer: ["role"],
  cashflow: ["direction", "methodology"],
  component: ["type", "fund_scope"],
  report: ["report_type"],
  fee_line: ["type"],
  holding: ["status"],
};

const WRAPPER_OF: Record<string, [string, string]> = Object.fromEntries(
  Object.entries(WRAPPERS).map(([outer, inner]) => [snake(outer), [outer, inner]]),
);
const REPEATED_OF: Record<string, string> = Object.fromEntries(
  Object.entries(REPEATED).map(([el, field]) => [field, el]),
);

function snake(pascal: string): string {
  return pascal.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

export function pascalCase(field: string): string {
  return field
    .split("_")
    .map((part) => ACRONYMS[part] ?? part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function camelCase(field: string): string {
  const p = pascalCase(field);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

function resolve(node: SchemaNode | undefined): { node: SchemaNode | undefined; def: string | null } {
  if (node?.$ref) {
    const def = node.$ref.replace("#/$defs/", "");
    return { node: (schema as unknown as { $defs: Record<string, SchemaNode> }).$defs[def], def };
  }
  return { node, def: null };
}

function esc(s: string, attr = false): string {
  const out = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return attr ? out.replace(/"/g, "&quot;") : out;
}

function orderedKeys(value: Json, node: SchemaNode | undefined): string[] {
  const known = Object.keys(node?.properties ?? {}).filter((k) => k in value);
  const rest = Object.keys(value).filter((k) => !known.includes(k));
  return [...known, ...rest];
}

export function noticeToXml(notice: Notice | Json): string {
  const n = notice as Json;
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const rowCurrency =
    ((n.cashflow as Json | undefined)?.currency as string | undefined) ??
    ((n.commitment as Json | undefined)?.currency as string | undefined) ??
    ((n.report as Json | undefined)?.currency as string | undefined) ??
    ((n.fund as Json | undefined)?.currency as string | undefined);
  writeObject(lines, "Notice", n, schema as SchemaNode, "", 0, undefined, rowCurrency, true);
  return lines.join("\n") + "\n";
}

function writeObject(
  out: string[],
  tag: string,
  value: Json,
  node: SchemaNode | undefined,
  def: string,
  depth: number,
  currency: string | undefined,
  rowCurrency: string | undefined,
  isRoot = false,
) {
  const pad = "  ".repeat(depth);
  const attrNames = ATTRIBUTES[def] ?? [];
  const attrs: string[] = isRoot ? [`xmlns="${OFN_XML_NAMESPACE}"`] : [];
  for (const a of attrNames) {
    if (value[a] != null) attrs.push(`${camelCase(a)}="${esc(String(value[a]), true)}"`);
  }
  // A block's own currency: the fund states it as an element, the currency
  // blocks carry it on each amount instead.
  const blockName = def || tag.toLowerCase();
  const ownCurrency = typeof value.currency === "string" ? value.currency : currency;
  const isCurrencyBlock = CURRENCY_BLOCKS.has(blockName) || CURRENCY_BLOCKS.has(snake(tag));
  const children: string[] = [];
  for (const key of orderedKeys(value, node)) {
    if (attrNames.includes(key)) continue;
    if (key === "currency" && isCurrencyBlock) continue;
    const v = value[key];
    if (v == null) continue;
    const childSchema = resolve(node?.properties?.[key]);
    const childPad = "  ".repeat(depth + 1);
    if (key in WRAPPER_OF && Array.isArray(v)) {
      const [outer, inner] = WRAPPER_OF[key];
      const itemSchema = resolve(childSchema.node?.items);
      children.push(`${childPad}<${outer}>`);
      for (const item of v) {
        if (item !== null && typeof item === "object") {
          writeObject(children, inner, item as Json, itemSchema.node, itemSchema.def ?? snake(inner), depth + 2, ownCurrency, rowCurrency);
        } else {
          children.push(`${"  ".repeat(depth + 2)}<${inner}>${esc(String(item))}</${inner}>`);
        }
      }
      children.push(`${childPad}</${outer}>`);
      continue;
    }
    if (key in REPEATED_OF && Array.isArray(v)) {
      const el = REPEATED_OF[key];
      for (const item of v) {
        if (el === "Row" && item && typeof item === "object") {
          const row = item as Json;
          children.push(
            `${childPad}<Row label="${esc(String(row.label ?? ""), true)}" currency="${esc(rowCurrency ?? "", true)}">${esc(String(row.amount ?? ""))}</Row>`,
          );
        } else {
          children.push(`${childPad}<${el}>${esc(String(item))}</${el}>`);
        }
      }
      continue;
    }
    const el = pascalCase(key);
    if (typeof v === "object" && !Array.isArray(v)) {
      writeObject(children, el, v as Json, childSchema.node, childSchema.def ?? key, depth + 1, ownCurrency, rowCurrency);
      continue;
    }
    const money = MONEY_FIELDS.has(key) && ownCurrency ? ` currency="${esc(ownCurrency, true)}"` : "";
    children.push(`${childPad}<${el}${money}>${esc(String(v))}</${el}>`);
  }
  const open = `${pad}<${tag}${attrs.length ? " " + attrs.join(" ") : ""}`;
  if (children.length === 0) out.push(`${open}/>`);
  else out.push(`${open}>`, ...children, `${pad}</${tag}>`);
}
