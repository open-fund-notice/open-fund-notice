import Ajv2020 from "ajv/dist/2020";
import type { ErrorObject } from "ajv";
import schema from "../../schema/ofn-0.2.schema.json";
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
      return { level: "error", path: at(String(p.additionalProperty)), message: "is not a field of Open Fund Notice" };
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
    ["report.period_start", n.report?.period_start],
    ["report.period_end", n.report?.period_end],
    ["report.performance.as_of", n.report?.performance?.as_of],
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

  // SPEC 3.8: fund reports.
  const r = n.report;
  if (r) {
    if (isRealDate(r.period_start) && isRealDate(r.period_end) && r.period_start > r.period_end) {
      err("report.period_end", "is before period_start");
    }
    if (s && s.period_end !== r.period_end) {
      err("statement.period_end", `${s.period_end} is not the report's period end ${r.period_end}`);
    }
    if (s && s.currency !== r.currency) {
      err("statement.currency", `${s.currency} is not the report currency ${r.currency}`);
    }
    const seen = new Set<string>();
    (r.fees_expenses ?? []).forEach((l, i) => {
      if (seen.has(l.type)) err(`report.fees_expenses[${i}].type`, `${l.type} appears twice; one line per type`);
      seen.add(l.type);
      const reducing = /\.(offsets|waivers|rebates)$/.test(l.type);
      const fields = ["amount", "inception_to_date", "lp_amount", "lp_inception_to_date"] as const;
      for (const f of fields) {
        const v = l[f];
        if (v == null) continue;
        const m = micros(v);
        if (reducing && m > ZERO) err(`report.fees_expenses[${i}].${f}`, `${l.type} reduces the fee, so it is negative`);
        if (!reducing && m < ZERO && !l.type.startsWith("carried_interest.")) {
          err(`report.fees_expenses[${i}].${f}`, "a charge is positive; offsets, waivers and rebates are their own negative lines");
        }
      }
      if (l.lp_amount != null && abs(micros(l.lp_amount)) > abs(micros(l.amount))) {
        err(`report.fees_expenses[${i}].lp_amount`, `the investor's share ${l.lp_amount} is more than the fund total ${l.amount}`);
      }
      if (l.inception_to_date != null && abs(micros(l.inception_to_date)) < abs(micros(l.amount))) {
        err(`report.fees_expenses[${i}].inception_to_date`, `${l.inception_to_date} since inception is less than ${l.amount} this period`);
      }
    });
    const names = new Set<string>();
    const held: typeof r.holdings = [];
    (r.holdings ?? []).forEach((h, i) => {
      const at = `report.holdings[${i}]`;
      if (names.has(h.name)) err(`${at}.name`, `${h.name} appears twice; one entry per company`);
      names.add(h.name);
      for (const f of ["cost", "fair_value", "realised_proceeds", "realised_cost"] as const) {
        if (h[f] != null && micros(h[f] as string) < ZERO) err(`${at}.${f}`, "is not negative");
      }
      if (h.ownership != null && (micros(h.ownership) < ZERO || micros(h.ownership) > micros("1"))) {
        err(`${at}.ownership`, `${h.ownership} is not a fraction between 0 and 1`);
      }
      if ((h.status === "realised" || h.status === "written_off") && h.fair_value != null && micros(h.fair_value) !== ZERO) {
        err(`${at}.fair_value`, `a ${h.status.replace("_", " ")} investment has no fair value left`);
      }
      if (h.realised_cost != null && h.cost != null && micros(h.realised_cost as string) > micros(h.cost)) {
        err(`${at}.realised_cost`, `${h.realised_cost} is more than the cost ${h.cost}`);
      }
      const gone = h.status === "realised" || h.status === "written_off";
      if (gone && h.cost != null && h.realised_cost != null && h.realised_cost !== h.cost) {
        out.push({ level: "warning", path: `${at}.realised_cost`, message: `a ${h.status.replace("_", " ")} investment has realised all its cost (${h.cost})` });
      }
      if (gone && h.exit_date == null) out.push({ level: "warning", path: `${at}.exit_date`, message: "no exit date for a company no longer held" });
      if ((h.exit_type === "write_off") !== (h.status === "written_off") && h.exit_type != null) {
        err(`${at}.exit_type`, `${h.exit_type} does not fit status ${h.status}`);
      }
      if (h.status === "unrealised" || h.status === "partially_realised") held.push(h);
    });
    const ffh = r.fund_figures;
    for (const [field, key] of [["investments_at_fair_value", "fair_value"], ["investments_at_cost", "cost"]] as const) {
      const total = ffh?.[field];
      if (total == null || held.length === 0 || held.some((h) => h[key] == null)) continue;
      // Cost still held: cost minus the part already sold.
      const s2 =
        key === "cost"
          ? sum(held.map((h) => h.cost as string)) - sum(held.map((h) => h.realised_cost as string | undefined))
          : sum(held.map((h) => h[key] as string));
      if (s2 !== micros(total)) {
        out.push({ level: "warning", path: `report.fund_figures.${field}`, message: `${total} is not the sum of the held companies' ${key} (${fromMicros(s2)})` });
      }
    }
    const ff = r.fund_figures;
    if (ff?.carried_interest_accrued != null && micros(ff.carried_interest_accrued) < ZERO) {
      err("report.fund_figures.carried_interest_accrued", "is a balance owed to the GP and not negative; a clawback goes in the notes");
    }
    if (ff?.size != null && n.fund.size != null && ff.size !== n.fund.size) {
      err("report.fund_figures.size", `${ff.size} is not fund.size ${n.fund.size}`);
    }
    if (ff?.size != null && ff.called_to_date != null && ff.unfunded != null) {
      // As for the investor (SPEC 3.2): called + unfunded = size + recallable.
      const left = micros(ff.called_to_date) + micros(ff.unfunded);
      const right = micros(ff.size) + (ff.recallable_distributed_to_date != null ? micros(ff.recallable_distributed_to_date) : ZERO);
      if (left !== right && left !== micros(ff.size)) {
        out.push({
          level: "warning",
          path: "report.fund_figures.unfunded",
          message: `called_to_date ${ff.called_to_date} plus unfunded ${ff.unfunded} is neither the fund size nor the size plus recallable distributions`,
        });
      }
    }
  }
  return out;
}

const abs = (x: bigint) => (x < ZERO ? -x : x);

/** What a reader would like to have but the standard does not require. */
function hints(n: Notice): Finding[] {
  const out: Finding[] = [];
  const warn = (path: string, message: string) => out.push({ level: "warning", path, message });
  const pi = n.cashflow?.payment_instructions;
  if (pi?.iban && !pi.bic) warn("cashflow.payment_instructions.bic", "no BIC; SPEC 3.3 asks for IBAN and BIC");
  const r = n.report;
  if (r) {
    if (r.report_type === "annual" && !r.audit_status) warn("report.audit_status", "an annual report usually says whether its figures are audited");
    if (!r.performance) warn("report.performance", "no performance; LPs read IRR and multiples from it (ILPA Performance Template)");
    for (const [key, ret] of Object.entries(r.performance ?? {})) {
      if (!ret || typeof ret !== "object") continue;
      const { tvpi, dpi, rvpi } = ret as { tvpi?: string; dpi?: string; rvpi?: string };
      if (tvpi != null && dpi != null && rvpi != null) {
        const diff = abs(micros(dpi) + micros(rvpi) - micros(tvpi));
        if (diff > micros("0.01")) warn(`report.performance.${key}.tvpi`, `${tvpi} is not dpi ${dpi} plus rvpi ${rvpi}`);
      }
      const irr = (ret as { irr?: string }).irr;
      if (irr != null && (micros(irr) > micros("5") || micros(irr) < micros("-1"))) {
        warn(`report.performance.${key}.irr`, `${irr} looks like a percentage; rates are fractions (0.112 = 11.2 %)`);
      }
    }
    if (n.statement && !n.investor) warn("investor", "a report with a capital account names the investor it belongs to");
  }
  if (n.kind !== "capital_account_statement" && n.kind !== "fund_report" && n.commitment && n.commitment.uncalled == null) {
    warn("commitment.uncalled", "no unfunded commitment after this notice; investors reconcile against it");
  }
  if (n.cashflow && n.cashflow.currency !== n.commitment?.currency && !n.cashflow.fx) {
    warn("cashflow.currency", `differs from the commitment currency ${n.commitment?.currency} without an fx block`);
  }
  return out;
}
