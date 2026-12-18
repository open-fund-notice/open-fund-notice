import { micros, fromMicros } from "./decimal";
import { groupIban, normalizeIban, scanIbans } from "./iban";
import type { Finding, Notice } from "./model";

/**
 * Compare the data with what the page prints (SPEC 6): the page is what a
 * person reads and signs off, the data travels with it unseen. Data that
 * names a bank account the page does not print is exactly the tampered file
 * a reader must refuse, so that is an error. Figures the page does not show
 * are only warnings: a page may round, or print them in a table the text
 * layer splits apart.
 */

/** Every amount printed in a text, as millionths, in both decimal styles. */
export function amountsIn(text: string): Set<bigint> {
  const out = new Set<bigint>();
  const re = /\d{1,3}(?:[.,'’   ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;
  for (const m of text.matchAll(re)) {
    const tok = m[0];
    const last = Math.max(tok.lastIndexOf("."), tok.lastIndexOf(","));
    const digitsAfter = last >= 0 ? tok.length - last - 1 : 0;
    const clean = (s: string) => s.replace(/[^\d]/g, "");
    const add = (s: string) => {
      try {
        out.add(micros(s));
      } catch {
        /* not a number */
      }
    };
    if (last >= 0 && digitsAfter <= 2) {
      add(`${clean(tok.slice(0, last))}.${tok.slice(last + 1)}`);
    } else if (last >= 0 && digitsAfter === 3) {
      add(clean(tok)); // thousands separator
      const groups = tok.split(/[.,'’   ]/);
      if (groups.length === 2) add(`${groups[0]}.${groups[1]}`); // or three decimals
    } else {
      add(clean(tok));
    }
  }
  return out;
}

export function checkAgainstPage(notice: Notice, pageText: string): Finding[] {
  const findings: Finding[] = [];
  const text = pageText.replace(/\s+/g, " ");
  if (text.trim().length < 20) {
    return [{ level: "info", path: "page", message: "has no text layer (a scan?), so the data cannot be compared with it" }];
  }

  const iban = notice.cashflow?.payment_instructions?.iban;
  if (iban) {
    const onPage = scanIbans(text);
    const want = normalizeIban(iban);
    if (onPage.includes(want)) {
      findings.push({ level: "info", path: "cashflow.payment_instructions.iban", message: `${groupIban(want)} is printed on the page` });
    } else if (onPage.length > 0) {
      findings.push({
        level: "error",
        path: "cashflow.payment_instructions.iban",
        message: `${groupIban(want)} is not the account the page prints (${onPage.map(groupIban).join(", ")}). A reader must not use data that names another account.`,
      });
    } else {
      findings.push({ level: "warning", path: "cashflow.payment_instructions.iban", message: "the page prints no IBAN to compare with" });
    }
  }

  const amounts = amountsIn(text);
  const want: Array<[string, string | undefined]> = [
    ["cashflow.net_amount", notice.cashflow?.net_amount],
    ["statement.closing_balance", notice.statement?.closing_balance],
  ];
  for (const [path, value] of want) {
    if (value == null) continue;
    const v = micros(value);
    const abs = v < BigInt(0) ? -v : v;
    if (amounts.has(abs)) findings.push({ level: "info", path, message: `${fromMicros(abs)} is printed on the page` });
    else findings.push({ level: "warning", path, message: `${fromMicros(abs)} is not printed on the page as far as its text shows` });
  }

  const code = notice.investor?.investor_code;
  if (code) {
    const found = text.toUpperCase().includes(code.toUpperCase());
    findings.push(
      found
        ? { level: "info", path: "investor.investor_code", message: `${code} is printed on the page` }
        : { level: "warning", path: "investor.investor_code", message: `${code} is not printed on the page; investors match notices by it` },
    );
  }
  return findings;
}
