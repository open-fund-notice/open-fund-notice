import { amountFromNumber, fractionFromNumber, fromMicros, micros, sum, ZERO } from "./decimal";
import { normalizeIban } from "./iban";
import { OFN_REPORT_VERSION, OFN_VERSION, type Component, type FeeLine, type Finding, type Holding, type Notice } from "./model";
import { excelDate, readXlsx, type CellValue, type Sheet } from "./xlsx";

/**
 * The notice template (templates/ofn-notice-template.xlsx) turned into notices.
 *
 * Fields are found by their label in column B, not by cell address, so a
 * sheet that gained or lost a row still reads. Every sheet that has a
 * "Notice ID" row is one notice (the template asks to copy the sheet once per
 * investor). Formula cells are not trusted: net amount, fund total and the
 * unfunded commitment after the notice are computed here from the inputs.
 */

export const ILPA_TYPES: Array<[string, string]> = [
  ["Capital Call: Investments", "call.investments"],
  ["Capital Call: Management Fees", "call.management_fees"],
  ["Capital Call: Partnership Expenses", "call.partnership_expenses"],
  ["Capital Call: Placement Agent Fees", "call.placement_agent_fees"],
  ["Capital Call: Working Capital", "call.working_capital"],
  ["Capital Call: Fund-level Subscription Facility Fees/Interest", "call.subscription_facility_costs"],
  ["Capital Call: Deemed GP Contribution from LPs", "call.deemed_gp_contribution"],
  ["Capital Call: Subsequent Close Interest", "call.subsequent_close_interest"],
  ["Capital Call: Total Amount", "call.total_amount"],
  ["Capital Call: Other", "call.other"],
  ["Distribution: Return of Capital - Cash", "distribution.return_of_capital_cash"],
  ["Distribution: Return of Capital - Stock", "distribution.return_of_capital_stock"],
  ["Distribution: Realized Gain / (Loss) - Cash", "distribution.realised_gain_cash"],
  ["Distribution: Realized Gain / (Loss) - Stock", "distribution.realised_gain_stock"],
  ["Distribution: Income", "distribution.income"],
  ["Distribution: Dividends", "distribution.dividends"],
  ["Distribution: Carry", "distribution.carry"],
  ["Distribution: Clawback", "distribution.clawback"],
  ["Distribution: From NAV-Based Facility", "distribution.nav_facility"],
  ["Distribution: Subsequent Close Interest", "distribution.subsequent_close_interest"],
  ["Distribution: Tax Withheld", "distribution.tax_withheld"],
  ["Distribution: Refund of Tax Withheld", "distribution.tax_refund"],
  ["Distribution: Other", "distribution.other"],
  ["Negative Contribution: Return of Excess Capital Called", "negative_contribution.excess_capital"],
  ["Negative Contribution: Return of Excess Capital Called - Investments", "negative_contribution.excess_capital_investments"],
  ["Negative Contribution: Return of Excess Capital Called - Management Fees/Partnership Expenses", "negative_contribution.excess_capital_fees"],
];
const TYPE_BY_NAME = new Map(ILPA_TYPES.map(([ilpa, ofn]) => [ilpa.toLowerCase(), ofn]));
const OFN_TYPES = new Set(ILPA_TYPES.map(([, ofn]) => ofn));

export type TemplateNotice = {
  sheet: string;
  /** The template's own filled example, not a real notice. */
  example: boolean;
  /** The notice as built from the sheet; validate it before use. */
  notice: Notice;
  /** What the sheet lacked or what was assumed. */
  findings: Finding[];
};

export type TemplateDefaults = {
  issuer?: { name: string; role?: string };
  language?: string;
};

/** Labels in column B, matched by their start, case and spacing ignored. */
const L = {
  noticeId: "notice id",
  kind: "kind",
  issueDate: "issue date",
  dueDate: "due date",
  number: "call or distribution number",
  methodology: "methodology",
  currency: "currency of this notice",
  issuerName: "sender (issuer) name",
  issuerRole: "sender role",
  language: "language",
  fundName: "fund name",
  fundLegalName: "fund legal name",
  vehicle: "vehicle",
  fundCurrency: "fund currency",
  fundSize: "fund size",
  investorName: "investor name",
  investorCode: "investor code",
  commitment: "commitment",
  ownership: "ownership",
  lpUnfundedShare: "lp % of total fund unfunded",
  unfundedBefore: "unfunded commitment before",
  calledToDate: "called to date",
  distributedToDate: "distributed to date",
  recallable: "recallable distributions",
  holder: "account holder",
  iban: "iban",
  bic: "bic",
  account: "account and routing number",
  bankName: "bank name",
  reference: "payment reference",
  mgmt: "management fee calculation",
  waterfall: "waterfall",
  clawback: "clawback",
  prior: "reconciliation to prior notice",
  footnotes: "footnotes",
} as const;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function rowOf(ref: string): number {
  return Number(/\d+/.exec(ref)?.[0] ?? 0);
}

class SheetReader {
  private labels = new Map<number, string>();
  constructor(private sheet: Sheet) {
    for (const [ref, v] of sheet.cells) if (/^B\d+$/.test(ref) && typeof v === "string") this.labels.set(rowOf(ref), norm(v));
  }
  rowFor(label: string, after = 0): number | null {
    let best: number | null = null;
    for (const [row, text] of this.labels) {
      if (row <= after) continue;
      if (text === label || text.startsWith(label + " ") || text.startsWith(label + "(") || text.startsWith(label)) {
        if (best == null || row < best) best = row;
      }
    }
    return best;
  }
  at(ref: string): CellValue | undefined {
    return this.sheet.cells.get(ref);
  }
  value(label: string, after = 0): CellValue | undefined {
    const r = this.rowFor(label, after);
    return r == null ? undefined : this.at(`C${r}`);
  }
}

const str = (v: CellValue | undefined): string | undefined => {
  if (v == null) return undefined;
  const s = (typeof v === "number" && Number.isInteger(v) ? String(v) : String(v)).trim();
  return s === "" ? undefined : s;
};
const num = (v: CellValue | undefined): number | undefined => {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const s = v.replace(/[\s']/g, "");
    if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(",", "."));
  }
  return undefined;
};
const amount = (v: CellValue | undefined) => {
  const n = num(v);
  return n == null ? undefined : amountFromNumber(n);
};

export function readTemplate(bytes: Uint8Array, defaults: TemplateDefaults = {}): TemplateNotice[] {
  const sheets = readXlsx(bytes);
  const out: TemplateNotice[] = [];
  for (const sheet of sheets) {
    const r = new SheetReader(sheet);
    if (r.rowFor("report id") != null) out.push(sheetToReport(sheet, r, defaults));
    else if (r.rowFor(L.noticeId) != null) out.push(sheetToNotice(sheet, r, defaults));
  }
  return out;
}

function sheetToNotice(sheet: Sheet, r: SheetReader, defaults: TemplateDefaults): TemplateNotice {
  const findings: Finding[] = [];
  const warn = (path: string, message: string) => findings.push({ level: "warning", path, message });
  const titleCell = str(sheet.cells.get("B1")) ?? "";
  const example = /example/i.test(sheet.name) || /EXAMPLE/.test(titleCell);

  const kind = (str(r.value(L.kind)) ?? "") as Notice["kind"];
  const currency = str(r.value(L.currency))?.toUpperCase();
  const fundCurrency = str(r.value(L.fundCurrency))?.toUpperCase() ?? currency;

  const issuerName = str(r.value(L.issuerName)) ?? defaults.issuer?.name;
  const issuerRole = str(r.value(L.issuerRole)) ?? defaults.issuer?.role;

  const notice: Notice = {
    ofn_version: OFN_VERSION,
    notice_id: str(r.value(L.noticeId)) ?? "",
    kind,
    issue_date: excelDate(r.value(L.issueDate)) ?? "",
    language: str(r.value(L.language)) ?? defaults.language,
    issuer: { name: issuerName ?? "", ...(issuerRole ? { role: issuerRole } : {}) },
    fund: {
      name: str(r.value(L.fundName)) ?? "",
      legal_name: str(r.value(L.fundLegalName)),
      vehicle: str(r.value(L.vehicle)),
      currency: fundCurrency ?? "",
      size: amount(r.value(L.fundSize)),
    },
    investor: { investor_code: str(r.value(L.investorCode)) ?? "", name: str(r.value(L.investorName)) ?? "" },
    ilpa_template: "2.0",
  };
  if (!issuerName) warn("issuer.name", "the sheet names no sender; enter the manager or administrator that issues the notice");

  // The transaction lines: from the header row down to "Total".
  const components: Component[] = [];
  const header = r.rowFor("transaction type (ilpa)");
  if (header != null) {
    for (let row = header + 1; row < header + 200; row++) {
      const label = str(r.at(`B${row}`));
      if (label && norm(label) === "total") break;
      const lp = num(r.at(`G${row}`));
      if (!label && lp == null) continue;
      const path = `cashflow.components[${components.length}]`;
      const type = label ? (TYPE_BY_NAME.get(norm(label)) ?? (OFN_TYPES.has(label) ? label : undefined)) : undefined;
      if (!type) {
        findings.push({ level: "error", path: `${path}.type`, message: label ? `"${label}" is not an ILPA transaction type of the template` : `row ${row} has an amount but no transaction type` });
      }
      const scope = norm(str(r.at(`E${row}`)) ?? "");
      if (scope !== "inside" && scope !== "outside") {
        findings.push({ level: "error", path: `${path}.fund_scope`, message: `row ${row}: choose Inside or Outside fund` });
      }
      const impact = num(r.at(`H${row}`));
      if (impact == null) warn(`${path}.unfunded_impact`, `row ${row}: no impact on unfunded given, 0.00 assumed`);
      const fund = num(r.at(`F${row}`));
      const c: Component = {
        type: type ?? label ?? "",
        amount: amountFromNumber(lp ?? 0),
        fund_scope: (scope === "outside" ? "outside" : "inside"),
        unfunded_impact: amountFromNumber(impact ?? 0),
      };
      if (fund != null) c.fund_amount = amountFromNumber(fund);
      const desc = str(r.at(`D${row}`));
      if (desc) c.description = desc;
      components.push(c);
    }
  }

  if (kind === "capital_account_statement") {
    findings.push({ level: "error", path: "kind", message: "capital account statements are not part of this template yet" });
  }

  if (components.length > 0 || kind !== "capital_account_statement") {
    const isCall = (t: string) => t.startsWith("call.");
    const signed = sum(components.filter((c) => isCall(c.type)).map((c) => c.amount)) - sum(components.filter((c) => !isCall(c.type)).map((c) => c.amount));
    const net = signed < ZERO ? -signed : signed;
    const number = num(r.value(L.number));
    const inside = components.filter((c) => c.fund_scope === "inside" && c.fund_amount != null);
    let fundTotal: string | undefined;
    if (inside.length > 0) {
      const t = sum(inside.filter((c) => isCall(c.type)).map((c) => c.fund_amount)) - sum(inside.filter((c) => !isCall(c.type)).map((c) => c.fund_amount));
      fundTotal = fromMicros(t < ZERO ? -t : t);
    }
    const holder = str(r.value(L.holder));
    const iban = str(r.value(L.iban));
    const account = str(r.value(L.account));
    const reference = str(r.value(L.reference));
    const bankName = str(r.value(L.bankName));
    const bic = str(r.value(L.bic))?.replace(/\s/g, "").toUpperCase();
    const pay = holder || iban || account || reference;
    notice.cashflow = {
      direction: signed < ZERO ? "fund_pays" : "investor_pays",
      currency: currency ?? "",
      net_amount: fromMicros(net),
      due_date: excelDate(r.value(L.dueDate)) ?? "",
      ...(number != null ? (kind === "distribution" ? { distribution_number: number } : { call_number: number }) : {}),
      components,
      ...(fundTotal ? { fund_total: fundTotal } : {}),
      ...(str(r.value(L.methodology)) ? { methodology: str(r.value(L.methodology)) } : {}),
      ...(pay
        ? {
            payment_instructions: {
              account_holder: holder ?? "",
              ...(iban ? { iban: normalizeIban(iban) } : {}),
              ...(bic ? { bic } : {}),
              ...(account ? { account_number: account } : {}),
              ...(bankName ? { bank_name: bankName } : {}),
              reference: reference ?? "",
            },
          }
        : {}),
    };

    const before = amount(r.value(L.unfundedBefore));
    const impact = sum(components.map((c) => c.unfunded_impact));
    const own = num(r.value(L.ownership));
    const share = num(r.value(L.lpUnfundedShare));
    notice.commitment = {
      currency: currency ?? "",
      commitment: amount(r.value(L.commitment)) ?? "",
      called_to_date: amount(r.value(L.calledToDate)),
      uncalled: before != null ? fromMicros(micros(before) + impact) : undefined,
      distributed_to_date: amount(r.value(L.distributedToDate)),
      recallable: amount(r.value(L.recallable)),
      uncalled_before: before,
      ...(own != null ? { ownership: fractionFromNumber(own) } : {}),
      ...(share != null ? { lp_share_of_fund_unfunded: fractionFromNumber(share) } : {}),
    };
  }

  const calc = (label: string) => {
    const note = str(r.value(label));
    return note ? { note } : undefined;
  };
  const footnotes = str(r.value(L.footnotes))
    ?.split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const supplemental = {
    management_fee_calculation: calc(L.mgmt),
    waterfall_calculation: calc(L.waterfall),
    clawback: calc(L.clawback),
    prior_period_reconciliation: calc(L.prior),
    footnotes: footnotes?.length ? footnotes : undefined,
  };
  if (Object.values(supplemental).some((v) => v != null)) notice.supplemental = supplemental;

  return { sheet: sheet.name, example, notice: prune(notice) as Notice, findings };
}

/** Drop undefined and empty-string fields, so the schema reports what is missing. */
function prune(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(prune);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined || x === "") continue;
      const p = prune(x);
      if (p && typeof p === "object" && !Array.isArray(p) && Object.keys(p).length === 0) continue;
      out[k] = p;
    }
    return out;
  }
  return v;
}

/** A multiple or rate as a decimal string: 1.38 → "1.38", 0.112 → "0.112". */
function ratio(v: CellValue | undefined): string | undefined {
  const n = num(v);
  if (n == null) return undefined;
  const t = n.toFixed(6).replace(/0+$/, "");
  const [i, d = ""] = t.split(".");
  return `${i}.${d.padEnd(2, "0")}`;
}

/**
 * A "Report" sheet (OFN 0.2, proposed): a fund report. Labels in column B,
 * values in C; the fee table has one fixed row per OFN type, the type code in
 * column H, amounts in C–F and the description in G. Empty rows are left out.
 */
function sheetToReport(sheet: Sheet, r: SheetReader, defaults: TemplateDefaults): TemplateNotice {
  const findings: Finding[] = [];
  const warn = (path: string, message: string) => findings.push({ level: "warning", path, message });
  const example = /example/i.test(sheet.name);
  const v = (label: string) => r.value(label);
  const issuerName = str(v("sender (issuer) name")) ?? defaults.issuer?.name;
  const issuerRole = str(v("sender role")) ?? defaults.issuer?.role;
  const currency = str(v("reporting currency"))?.toUpperCase() ?? "";
  const size = amount(v("fund size"));

  const returns = (prefix: string) => ({
    irr: ratio(v(`${prefix} irr`)),
    tvpi: ratio(v(`${prefix} tvpi`)),
    dpi: ratio(v(`${prefix} dpi`)),
    rvpi: ratio(v(`${prefix} rvpi`)),
  });

  const fees: FeeLine[] = [];
  const head = r.rowFor("line");
  if (head != null) {
    for (let row = head + 1; row < head + 60; row++) {
      const label = str(r.at(`B${row}`));
      if (!label || norm(label).startsWith("net management fee")) break;
      const type = str(r.at(`H${row}`));
      const line = {
        type: type ?? "",
        amount: amount(r.at(`C${row}`)),
        inception_to_date: amount(r.at(`D${row}`)),
        lp_amount: amount(r.at(`E${row}`)),
        lp_inception_to_date: amount(r.at(`F${row}`)),
        description: str(r.at(`G${row}`)),
      };
      if ([line.amount, line.inception_to_date, line.lp_amount, line.lp_inception_to_date].every((x) => x == null)) continue;
      if (line.amount == null) line.amount = "0.00";
      fees.push(line as FeeLine);
    }
  }

  const holdings: Record<string, unknown>[] = [];
  const hHead = r.rowFor("company");
  if (hHead != null) {
    for (let row = hHead + 1; row < hHead + 80; row++) {
      const name = str(r.at(`B${row}`));
      if (name && norm(name).startsWith("held at period end")) break;
      if (!name) continue;
      holdings.push({
        name,
        status: str(r.at(`C${row}`)),
        country: str(r.at(`K${row}`))?.toUpperCase(),
        sector: str(r.at(`L${row}`)),
        stage: str(r.at(`M${row}`)),
        first_investment_date: excelDate(r.at(`N${row}`)) ?? undefined,
        ownership: ratio(r.at(`D${row}`)),
        cost: amount(r.at(`E${row}`)),
        realised_cost: amount(r.at(`F${row}`)),
        fair_value: amount(r.at(`G${row}`)),
        realised_proceeds: amount(r.at(`H${row}`)),
        exit_date: excelDate(r.at(`I${row}`)) ?? undefined,
        exit_type: str(r.at(`J${row}`)),
        valuation_method: str(r.at(`O${row}`)),
        valuation_note: str(r.at(`P${row}`)),
        profile: str(r.at(`Q${row}`)),
        period_note: str(r.at(`R${row}`)),
      });
    }
  }

  const investorCode = str(v("investor code"));
  const investorName = str(v("investor name"));
  const docs = str(v("documents"))?.split(";").map((d) => d.trim()).filter(Boolean);
  const days = num(v("average days outstanding"));

  const notice: Notice = {
    ofn_version: OFN_REPORT_VERSION,
    notice_id: str(v("report id")) ?? "",
    kind: "fund_report",
    issue_date: excelDate(v("issue date")) ?? "",
    language: str(v("language")) ?? defaults.language,
    issuer: { name: issuerName ?? "", ...(issuerRole ? { role: issuerRole } : {}) },
    fund: { name: str(v("fund name")) ?? "", currency, size },
    ...(investorCode || investorName ? { investor: { investor_code: investorCode ?? "", name: investorName ?? "" } } : {}),
    report: {
      report_type: (str(v("report type")) ?? "") as "quarterly",
      period_start: excelDate(v("period start")) ?? "",
      period_end: excelDate(v("period end")) ?? "",
      currency,
      audit_status: str(v("audit status")) as "audited" | undefined,
      valuation_status: str(v("valuation status")),
      valuation_basis: str(v("valuation basis")),
      fund_figures: {
        size,
        called_to_date: amount(v("called to date")),
        distributed_to_date: amount(v("distributed to date")),
        recallable_distributed_to_date: amount(v("of which recallable")),
        unfunded: amount(v("unfunded")),
        nav: amount(v("nav at period end")),
        carried_interest_accrued: amount(v("accrued carried interest")),
        nav_previous: amount(v("nav at previous period end")),
        investments_at_cost: amount(v("investments at cost")),
        investments_at_fair_value: amount(v("investments at fair value")),
      } as Record<string, string>,
      performance: {
        as_of: excelDate(v("performance as of")) ?? excelDate(v("period end")) ?? "",
        net: returns("net"),
        gross: returns("gross"),
        net_without_facility: returns("net without subscription facility"),
        methodology: str(v("methodology")),
      },
      fees_expenses: fees.length ? fees : undefined,
      subscription_facility: {
        facility_limit: amount(v("facility limit")),
        outstanding: amount(v("outstanding at period end")),
        average_days_outstanding: days != null ? Math.round(days) : undefined,
      },
      holdings: holdings.length ? (holdings as Holding[]) : undefined,
      documents: docs?.length ? docs : undefined,
    },
    notes: str(v("notes")),
  };
  if (!issuerName) warn("issuer.name", "the sheet names no sender; enter the manager or administrator that issues the report");
  const out = prune(notice) as Notice;
  // A performance block with nothing but its date says nothing.
  const perf = out.report?.performance as Record<string, unknown> | undefined;
  if (perf && Object.keys(perf).length === 1) delete out.report!.performance;
  return { sheet: sheet.name, example, notice: out, findings };
}
