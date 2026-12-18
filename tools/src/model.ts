/**
 * Constants of Open Fund Notice 0.1 and a loose type for a notice.
 *
 * The JSON Schema (schema/ofn-0.1.schema.json) is normative; the type here
 * only names what this code reads. Amounts are decimal strings, never numbers.
 */

export const OFN_VERSION = "0.1";
export const OFN_XML_NAMESPACE = "urn:ofn:notice:0.1";

/** SPEC 5.1: the attachment names a reader looks for, in this order. */
export const OFN_FILE_NAMES = ["ofn-notice.xml", "ofn-notice.json"] as const;

/** XMP namespace for the PDF-level description (SPEC 5.1, point 3). */
export const OFN_XMP_NAMESPACE = "urn:ofn:pdfa:notice#";
export const OFN_XMP_PREFIX = "ofn";

export type Kind = "capital_call" | "distribution" | "netted" | "capital_account_statement";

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
  investor: { investor_code: string; name: string; lei?: string };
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
  [k: string]: unknown;
};

/** One finding of a check. Errors make a notice invalid; warnings do not. */
export type Finding = { level: "error" | "warning" | "info"; path: string; message: string };
