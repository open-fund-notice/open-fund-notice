/**
 * Constants of Open Fund Notice 1.0 and a loose type for a notice.
 *
 * The JSON Schema (schema/ofn-1.0.schema.json, which also accepts 0.1 and 0.2 files) is normative; the type here
 * only names what this code reads. Amounts are decimal strings, never numbers.
 */

/** Every file is written as 1.0. Files written as 0.1 (notices) and 0.2 (fund reports) are still read (SPEC 7). */
export const OFN_VERSION = "1.0";
export const OFN_REPORT_VERSION = "1.0";
export const KNOWN_VERSIONS = ["1.0", "0.1", "0.2"] as const;
/** The XML namespace names the major version and stays the same for all 1.x (SPEC 4). */
export const OFN_XML_NAMESPACE = "urn:ofn:notice:1";
/** Namespaces a reader accepts: 1.x, and 0.x from earlier files. */
export const OFN_XML_NAMESPACES = ["urn:ofn:notice:1", "urn:ofn:notice:0.1"] as const;

/** SPEC 5.1: the attachment names a reader looks for, in this order. */
export const OFN_FILE_NAMES = ["ofn-notice.xml", "ofn-notice.json"] as const;

/** XMP namespace for the PDF-level description (SPEC 5.1, point 3). */
export const OFN_XMP_NAMESPACE = "urn:ofn:pdfa:notice#";
export const OFN_XMP_PREFIX = "ofn";

export type Kind = "capital_call" | "distribution" | "netted" | "capital_account_statement" | "fund_report";

export type FeeLine = {
  type: string;
  amount: string;
  inception_to_date?: string;
  lp_amount?: string;
  lp_inception_to_date?: string;
  description?: string;
};

export type Holding = {
  name: string;
  status: "unrealised" | "partially_realised" | "realised" | "written_off";
  ownership?: string;
  cost?: string;
  fair_value?: string;
  realised_proceeds?: string;
  realised_cost?: string;
  exit_date?: string;
  exit_type?: string;
  [k: string]: unknown;
};

export type Returns = { irr?: string; tvpi?: string; dpi?: string; rvpi?: string };

export type Report = {
  report_type: "quarterly" | "semi_annual" | "annual";
  period_start: string;
  period_end: string;
  currency: string;
  audit_status?: "audited" | "reviewed" | "unaudited";
  fund_figures?: Record<string, string>;
  performance?: { as_of: string; net?: Returns; gross?: Returns; net_without_facility?: Returns; gross_without_facility?: Returns; methodology?: string };
  fees_expenses?: FeeLine[];
  holdings?: Holding[];
  [k: string]: unknown;
};

export type Component = {
  type: string;
  amount: string;
  fund_scope: "inside" | "outside";
  unfunded_impact: string;
  fund_amount?: string;
  description?: string;
  securities?: Array<Record<string, string>>;
};

export type Notice = {
  ofn_version: string;
  notice_id: string;
  replaces_notice_id?: string;
  kind: Kind;
  issue_date: string;
  language?: string;
  issuer: { name: string; role?: string; lei?: string; website?: string };
  fund: { name: string; currency: string; [k: string]: unknown };
  /** Optional only on a fund-level report that goes to all investors alike. */
  investor?: { investor_code: string; name: string; lei?: string };
  commitment?: {
    currency: string;
    commitment: string;
    called_to_date?: string;
    uncalled?: string;
    distributed_to_date?: string;
    recallable?: string;
    uncalled_before?: string;
    [k: string]: unknown;
  };
  cashflow?: {
    direction: "investor_pays" | "fund_pays";
    currency: string;
    net_amount: string;
    due_date: string;
    call_number?: number;
    distribution_number?: number;
    components: Component[];
    fund_total?: string;
    methodology?: string;
    payment_instructions?: {
      account_holder: string;
      iban?: string;
      bic?: string;
      account_number?: string;
      routing_number?: string;
      bank_name?: string;
      reference: string;
    };
    [k: string]: unknown;
  };
  statement?: {
    period_start: string;
    period_end: string;
    currency: string;
    opening_balance: string;
    closing_balance: string;
    [k: string]: unknown;
  };
  report?: Report;
  [k: string]: unknown;
};

/** One finding of a check. Errors make a notice invalid; warnings do not. */
export type Finding = { level: "error" | "warning" | "info"; path: string; message: string };
