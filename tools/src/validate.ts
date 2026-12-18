import Ajv2020 from "ajv/dist/2020";
import type { ErrorObject } from "ajv";
import schema from "../../schema/ofn-0.1.schema.json";
import { fromMicros, micros, sum, ZERO } from "./decimal";
import { isValidIban } from "./iban";
import type { Finding, Notice } from "./model";

/**
 * Validate a notice in the JSON model: the JSON Schema first (normative),
 * then the rules a schema cannot state (SPEC 3.2 – 3.4), then hints that do
 * not make a notice invalid.
 *
 * The rules are the ones Zahlenwerk's reader applies before it books from
 * the data, so a notice that passes here is read from its data there.
 */

const ajv = new Ajv2020({ allErrors: true, strict: false });
const check = ajv.compile(schema);

export type Validation = { valid: boolean; findings: Finding[]; notice: Notice | null };

export function validateNotice(raw: unknown): Validation {
  const findings: Finding[] = [];
  if (!check(raw)) {
    for (const e of check.errors ?? []) {
      const f = schemaFinding(e);
      if (f && !findings.some((x) => x.path === f.path && x.message === f.message)) findings.push(f);
    }
    return { valid: false, findings, notice: null };
  }
  const notice = raw as Notice;
  findings.push(...ruleFindings(notice), ...hints(notice));
  return { valid: !findings.some((f) => f.level === "error"), findings, notice };
}

function jsonPath(pointer: string): string {
  return pointer
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce((acc, p) => (/^\d+$/.test(p) ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), "");
}

function schemaFinding(e: ErrorObject): Finding | null {
  // The if/then wrappers repeat what the inner error already says.
  if (e.keyword === "if") return null;
  const path = jsonPath(e.instancePath);
  const at = (p: string) => (path ? `${path}.${p}` : p);
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case "required":
      return { level: "error", path: at(String(p.missingProperty)), message: "is missing" };
    case "additionalProperties":
      return { level: "error", path: at(String(p.additionalProperty)), message: "is not a field of Open Fund Notice 0.1" };
    case "enum":
      return { level: "error", path, message: `must be one of: ${(p.allowedValues as unknown[]).join(", ")}` };
    case "const":
      return { level: "error", path, message: `must be ${JSON.stringify(p.allowedValue)}` };
    case "pattern":
      return { level: "error", path, message: patternMessage(path) };
    case "anyOf":
      if (path.endsWith("payment_instructions")) {
        return { level: "error", path, message: "needs an iban, or an account_number outside IBAN countries" };
      }
      return { level: "error", path, message: e.message ?? "is not valid" };
    default:
      return { level: "error", path: path || "notice", message: e.message ?? "is not valid" };
  }
}

function patternMessage(path: string): string {
  const last = path.split(".").pop() ?? "";
  if (/date|period_(start|end)/.test(last)) return "must be a date as YYYY-MM-DD";
  if (last === "currency") return "must be an ISO 4217 code such as EUR";
  if (last === "iban") return "must be an IBAN without spaces";
  if (last === "bic") return "must be a BIC of 8 or 11 characters";
  if (last === "lei") return "must be a 20-character LEI";
  if (last === "isin") return "must be a 12-character ISIN";
  if (last === "domicile") return "must be an ISO 3166 country code such as DE";
  if (last === "ownership" || last === "lp_share_of_fund_unfunded") return "must be a fraction such as 0.0125, not a percentage";
  return "must be an amount as a decimal string such as \"125000.00\"";
}

function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function ruleFindings(n: Notice): Finding[] {
  const out: Finding[] = [];
  const err = (path: string, message: string) => out.push({ level: "error", path, message });

  for (const [path, value] of [
    ["issue_date", n.issue_date],
    ["cashflow.due_date", n.cashflow?.due_date],
    ["statement.period_start", n.statement?.period_start],
    ["statement.period_end", n.statement?.period_end],
  ] as const) {
    if (value != null && !isRealDate(value)) err(path, `${value} is not a calendar date`);
  }

  const cf = n.cashflow;
  if (cf) {
    const pi = cf.payment_instructions;
    if (pi?.iban != null && !isValidIban(pi.iban)) {
      err("cashflow.payment_instructions.iban", `${pi.iban} fails the IBAN check digits`);
    }
    const net = micros(cf.net_amount);
    if (net < ZERO) err("cashflow.net_amount", "must be positive; direction says who pays");
    const isCall = (t: string) => t.startsWith("call.");
    const calls = sum(cf.components.filter((c) => isCall(c.type)).map((c) => c.amount));
    const others = sum(cf.components.filter((c) => !isCall(c.type)).map((c) => c.amount));
    const signedNet = cf.direction === "investor_pays" ? net : -net;
    if (calls - others !== signedNet) {
      err(
        "cashflow.components",
        `call lines ${fromMicros(calls)} minus other lines ${fromMicros(others)} make ${fromMicros(calls - others)}, not the net amount ${cf.direction === "investor_pays" ? "" : "-"}${cf.net_amount}`,
      );
    }
    const inside = cf.components.filter((c) => c.fund_scope === "inside");
    if (cf.fund_total != null && inside.length > 0 && inside.every((c) => c.fund_amount != null)) {
      const fundSum = sum(inside.map((c) => c.fund_amount));
      const callSide = sum(inside.filter((c) => isCall(c.type)).map((c) => c.fund_amount));
      const otherSide = sum(inside.filter((c) => !isCall(c.type)).map((c) => c.fund_amount));
      const total = micros(cf.fund_total);
      if (fundSum !== total && callSide - otherSide !== total && otherSide - callSide !== total) {
        err("cashflow.fund_total", `${cf.fund_total} is not the sum of the inside-fund lines' fund_amount (${fromMicros(fundSum)})`);
      }
    }
    const c = n.commitment;
    if (c?.uncalled_before != null && c.uncalled != null) {
      const impact = sum(cf.components.map((x) => x.unfunded_impact));
      if (micros(c.uncalled_before) + impact !== micros(c.uncalled)) {
        err("commitment.uncalled", `uncalled_before ${c.uncalled_before} plus the unfunded impacts ${fromMicros(impact)} is not ${c.uncalled}`);
      }
    }
  }

  const c = n.commitment;
  if (c?.called_to_date != null && c.uncalled != null) {
    const left = micros(c.called_to_date) + micros(c.uncalled);
    const right = micros(c.commitment) + (c.recallable != null ? micros(c.recallable) : ZERO);
    if (left !== right) {
      err(
        "commitment",
        `called_to_date ${c.called_to_date} plus uncalled ${c.uncalled} is not commitment ${c.commitment} plus recallable ${c.recallable ?? "0.00"}`,
      );
    }
  }

  const s = n.statement;
  if (s) {
    const keys = ["contributions", "distributions", "management_fees", "fund_expenses", "realised_gains", "unrealised_gains", "income", "carried_interest", "other"];
    const movements = sum(keys.map((k) => s[k] as string | undefined));
    if (micros(s.opening_balance) + movements !== micros(s.closing_balance)) {
      err("statement.closing_balance", `opening balance ${s.opening_balance} plus the movements ${fromMicros(movements)} is not ${s.closing_balance}`);
    }
    if (isRealDate(s.period_start) && isRealDate(s.period_end) && s.period_start > s.period_end) {
      err("statement.period_end", "is before period_start");
    }
  }
  return out;
}

/** What a reader would like to have but the standard does not require. */
function hints(n: Notice): Finding[] {
  const out: Finding[] = [];
  const warn = (path: string, message: string) => out.push({ level: "warning", path, message });
  const pi = n.cashflow?.payment_instructions;
  if (pi?.iban && !pi.bic) warn("cashflow.payment_instructions.bic", "no BIC; SPEC 3.3 asks for IBAN and BIC");
  if (n.kind !== "capital_account_statement" && n.commitment && n.commitment.uncalled == null) {
    warn("commitment.uncalled", "no unfunded commitment after this notice; investors reconcile against it");
  }
  if (n.cashflow && n.cashflow.currency !== n.commitment?.currency && !n.cashflow.fx) {
    warn("cashflow.currency", `differs from the commitment currency ${n.commitment?.currency} without an fx block`);
  }
  return out;
}
