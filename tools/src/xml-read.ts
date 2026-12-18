import { XMLParser } from "fast-xml-parser";
import { OFN_XML_NAMESPACE, OFN_XML_NAMESPACES } from "./model";

/**
 * The XML serialisation of an Open Fund Notice, turned into the JSON model.
 *
 * SPEC 4: the same model with element names in PascalCase, namespace
 * `urn:ofn:notice:0.1`. Two things differ from JSON and are handled here:
 *
 *  · Every money element carries its currency as an attribute, like
 *    `currencyID` in UBL and ZUGFeRD (`<NetAmount currency="EUR">…`). JSON
 *    states the currency once per block instead, so the attributes of a
 *    block's amounts must agree and become that block's `currency`. A money
 *    element without one is an error, never a guess from `fund.currency`.
 *  · Repeated things sit in wrapper elements (`<Components><Component>`) or
 *    repeat in place (`<Footnote>`, `<Row>`), and scalars that describe an
 *    element are attributes (`<Component type="call.investments">`).
 *
 * Unknown elements are carried over under their snake_case name, so the
 * strict schema refuses them by name instead of this file dropping them.
 * There is no XSD yet (SPEC 4); the JSON Schema is the reference.
 */

/** Fields that are money and must carry a currency in XML. */
export const MONEY_FIELDS = new Set([
  "size",
  "called_to_date",
  "distributed_to_date",
  "recallable_distributed_to_date",
  "commitment",
  "uncalled",
  "recallable",
  "uncalled_before",
  "net_amount",
  "amount",
  "fund_amount",
  "unfunded_impact",
  "fund_total",
  "opening_balance",
  "contributions",
  "distributions",
  "management_fees",
  "fund_expenses",
  "realised_gains",
  "unrealised_gains",
  "income",
  "carried_interest",
  "other",
  "closing_balance",
  "cost",
  "value",
  // fund reports
  "unfunded",
  "nav",
  "nav_previous",
  "investments_at_cost",
  "investments_at_fair_value",
  "inception_to_date",
  "lp_amount",
  "lp_inception_to_date",
  "facility_limit",
  "outstanding",
  "carried_interest_accrued",
  "fair_value",
  "realised_proceeds",
  "realised_cost",
]);

/** Blocks whose currency JSON states once and XML states on each amount. */
export const CURRENCY_BLOCKS = new Set(["commitment", "cashflow", "statement", "fx", "report"]);

export const INTEGER_FIELDS = new Set(["call_number", "distribution_number", "average_days_outstanding"]);

/** Wrapper element → the element it repeats. */
export const WRAPPERS: Record<string, string> = {
  Components: "Component",
  Consents: "Consent",
  Securities: "Security",
  FeesExpenses: "FeeLine",
  Documents: "Document",
  Holdings: "Holding",
};

/** Elements that repeat in place, and the JSON array they fill. */
export const REPEATED: Record<string, string> = {
  Footnote: "footnotes",
  Row: "rows",
};

const ARRAY_TAGS = new Set([...Object.values(WRAPPERS), ...Object.keys(REPEATED)]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type XNode = Record<string, unknown>;

export function looksLikeOfnXml(xml: string): boolean {
  return OFN_XML_NAMESPACES.some((ns) => xml.includes(ns)) && /<(\w+:)?Notice[\s>]/.test(xml);
}

/** PascalCase / camelCase to snake_case: `NoticeId` → `notice_id`, `IBAN` → `iban`. */
export function snakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

export function ofnXmlToJson(xml: string): { value: unknown; errors: string[] } {
  const errors: string[] = [];
  // A notice has no business declaring a DTD or entities of its own; refusing
  // them is cheaper than reasoning about expansion.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    return { value: null, errors: ["the XML declares a DTD or entities, which a notice never needs"] };
  }
  let doc: XNode;
  try {
    doc = parser.parse(xml) as XNode;
  } catch (err) {
    return { value: null, errors: [`the XML does not parse: ${(err as Error).message}`] };
  }
  const root = doc.Notice as XNode | undefined;
  if (!root || typeof root !== "object") {
    return { value: null, errors: ["the XML has no <Notice> root element"] };
  }
  // The parser drops namespace declarations, so read it off the start tag.
  const startTag = /<(?:[\w.-]+:)?Notice\b[^>]*>/.exec(xml)?.[0] ?? "";
  if (!OFN_XML_NAMESPACES.some((ns) => startTag.includes(`"${ns}"`) || startTag.includes(`'${ns}'`))) {
    errors.push(`the <Notice> element is not in the namespace ${OFN_XML_NAMESPACE}`);
  }
  const value = convertElement(root, "", errors, true);
  return { value, errors };
}

function convertElement(node: XNode, path: string, errors: string[], isRoot = false): XNode {
  const out: XNode = {};
  const currencies = new Set<string>();
  for (const [key, raw] of Object.entries(node)) {
    if (key === "#text") continue;
    if (key.startsWith("@")) {
      const attr = key.slice(1);
      if (attr === "xmlns" || attr.startsWith("xmlns:")) continue;
      if (isRoot && attr === "ofnVersion") out.ofn_version = raw;
      else out[snakeCase(attr)] = raw;
      continue;
    }
    if (key in WRAPPERS) {
      const inner = (raw !== null && typeof raw === "object" ? (raw as XNode)[WRAPPERS[key]] : undefined) as unknown[] | undefined;
      const items = Array.isArray(inner) ? inner : [];
      out[snakeCase(key)] = items.map((item, i) =>
        typeof item === "object" && item !== null
          ? convertElement(item as XNode, `${join(path, snakeCase(key))}[${i}]`, errors)
          : String(item),
      );
      continue;
    }
    if (key in REPEATED) {
      const items = Array.isArray(raw) ? raw : [raw];
      out[REPEATED[key]] = items.map((item, i) => {
        const itemPath = `${join(path, REPEATED[key])}[${i}]`;
        if (key === "Row") return convertRow(item as XNode | string, itemPath, errors);
        return textOf(item);
      });
      continue;
    }
    const field = snakeCase(key);
    const fieldPath = join(path, field);
    if (Array.isArray(raw)) {
      errors.push(`${fieldPath}: appears more than once`);
      continue;
    }
    if (raw !== null && typeof raw === "object" && !("#text" in raw) && hasChildElements(raw as XNode)) {
      out[field] = convertElement(raw as XNode, fieldPath, errors);
      continue;
    }
    // A scalar, possibly with a currency attribute.
    const text = textOf(raw);
    const cur = raw !== null && typeof raw === "object" ? (raw as XNode)["@currency"] : undefined;
    if (MONEY_FIELDS.has(field)) {
      if (typeof cur !== "string" || !cur) {
        errors.push(`${fieldPath}: an amount without its currency attribute`);
      } else {
        currencies.add(cur);
      }
    }
    out[field] = INTEGER_FIELDS.has(field) && /^\d+$/.test(text) ? Number(text) : text;
  }

  // The currencies of this element's own amounts and those of its line items
  // (components), which share the block's currency.
  const blockName = path.split(".").pop()?.replace(/\[\d+\]$/, "") ?? "";
  collectNestedCurrencies(out, currencies);
  if (CURRENCY_BLOCKS.has(blockName)) {
    if (currencies.size > 1) {
      errors.push(`${path}: amounts in more than one currency (${[...currencies].join(", ")})`);
    }
    const stated = typeof out.currency === "string" ? out.currency : null;
    const [only] = currencies;
    if (stated && only && currencies.size === 1 && stated !== only) {
      errors.push(`${path}: currency ${stated} differs from its amounts' ${only}`);
    }
    if (!stated && currencies.size === 1) out.currency = only;
  } else if (blockName === "fund" && typeof out.currency === "string") {
    for (const c of currencies) {
      if (c !== out.currency) errors.push(`fund: an amount in ${c}, not the fund currency ${out.currency}`);
    }
  } else if (currencies.size > 0 && !isRoot) {
    // Hand them up to the enclosing block (a component's lines to cashflow).
    (out as XNode & { [CURRENCIES]?: Set<string> })[CURRENCIES] = currencies;
  }
  return out;
}

const CURRENCIES = Symbol("currencies");

function collectNestedCurrencies(out: XNode, into: Set<string>) {
  for (const v of Object.values(out)) {
    const items = Array.isArray(v) ? v : [v];
    for (const item of items) {
      const nested = (item as { [CURRENCIES]?: Set<string> } | null)?.[CURRENCIES];
      if (nested) {
        for (const c of nested) into.add(c);
        delete (item as { [CURRENCIES]?: Set<string> })[CURRENCIES];
      }
    }
  }
}

function convertRow(item: XNode | string, path: string, errors: string[]): XNode {
  if (typeof item !== "object" || item === null) {
    errors.push(`${path}: a row without its label and currency`);
    return { amount: String(item) };
  }
  if (typeof item["@currency"] !== "string") {
    errors.push(`${path}: an amount without its currency attribute`);
  }
  const row: XNode = { label: item["@label"], amount: textOf(item) };
  const currency = item["@currency"];
  if (typeof currency === "string") {
    (row as XNode & { [CURRENCIES]?: Set<string> })[CURRENCIES] = new Set([currency]);
  }
  return row;
}

function hasChildElements(node: XNode): boolean {
  return Object.keys(node).some((k) => !k.startsWith("@") && k !== "#text");
}

function textOf(raw: unknown): string {
  if (raw == null) return "";
  if (typeof raw === "object") {
    const t = (raw as XNode)["#text"];
    return t == null ? "" : String(t);
  }
  return String(raw);
}

function join(path: string, field: string): string {
  return path ? `${path}.${field}` : field;
}
