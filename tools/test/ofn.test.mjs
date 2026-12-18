import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import * as OFN from "../dist/ofn.mjs";

const root = new URL("../../", import.meta.url).pathname;
const fx = (f) => new Uint8Array(readFileSync(join(root, "tools/test/fixtures", f)));
const example = (f) => JSON.parse(readFileSync(join(root, "examples", f), "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "ofn-"));
const has = (bin) => {
  try {
    execFileSync("which", [bin], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

async function pdfText(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  let out = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out += c.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("");
  }
  await task.destroy();
  return out;
}

const EXAMPLES = [
  "capital-call.json",
  "distribution.json",
  "netted.json",
  "capital-account-statement.json",
  "quarterly-report.json",
  "annual-report.json",
];

test("the examples of the standard are valid, without warnings for the reports", () => {
  for (const f of EXAMPLES) {
    const v = OFN.validateNotice(example(f));
    assert.equal(v.valid, true, `${f}: ${JSON.stringify(v.findings)}`);
    if (f.includes("report")) assert.deepEqual(v.findings, [], f);
  }
});

test("the XML example is the JSON example", () => {
  const xml = readFileSync(join(root, "examples/capital-call.xml"), "utf8");
  const { value, errors } = OFN.ofnXmlToJson(xml);
  assert.deepEqual(errors, []);
  assert.deepEqual(value, example("capital-call.json"));
});

test("JSON → XML → JSON gives every example back", () => {
  for (const f of EXAMPLES) {
    const n = example(f);
    const xml = OFN.noticeToXml(n);
    const { value, errors } = OFN.ofnXmlToJson(xml);
    assert.deepEqual(errors, [], f);
    assert.deepEqual(value, n, f);
  }
});

test("the written XML matches the example's shape", () => {
  const xml = OFN.noticeToXml(example("capital-call.json"));
  assert.match(xml, /<Notice xmlns="urn:ofn:notice:1" ofnVersion="1.0" ilpaTemplate="2.0">/);
  assert.match(xml, /<Component type="call.investments" fundScope="inside">/);
  assert.match(xml, /<IBAN>DE89370400440532013000<\/IBAN>/);
  assert.match(xml, /<NetAmount currency="EUR">100000.00<\/NetAmount>/);
  assert.match(xml, /<Row label="Commitment" currency="EUR">1000000.00<\/Row>/);
  assert.doesNotMatch(xml, /<Commitment>\s*<Currency>/);
});

test("rule errors: sums, IBAN check digits, dates", () => {
  const n = example("capital-call.json");
  n.cashflow.net_amount = "100000.01";
  n.cashflow.payment_instructions.iban = "DE89370400440532013001";
  n.issue_date = "2026-02-30";
  const v = OFN.validateNotice(n);
  assert.equal(v.valid, false);
  const paths = v.findings.filter((f) => f.level === "error").map((f) => f.path).sort();
  assert.deepEqual(paths, ["cashflow.components", "cashflow.payment_instructions.iban", "issue_date"]);
});

test("schema errors read as field and fix", () => {
  const n = example("capital-call.json");
  delete n.investor.investor_code;
  n.cashflow.components[0].type = "call.investment";
  n.fund.colour = "blue";
  const v = OFN.validateNotice(n);
  const msgs = v.findings.map((f) => `${f.path}: ${f.message}`);
  assert.ok(msgs.includes("investor.investor_code: is missing"), msgs.join("\n"));
  assert.ok(msgs.some((m) => m.startsWith("cashflow.components[0].type: must be one of")), msgs.join("\n"));
  assert.ok(msgs.includes("fund.colour: is not a field of Open Fund Notice"), msgs.join("\n"));
});

test("reads the app's test PDFs like the app does", async () => {
  assert.equal((await OFN.checkFile(fx("capital-call.pdf"))).valid, true);
  assert.equal((await OFN.checkFile(fx("distribution.pdf"))).valid, true);
  assert.equal((await OFN.checkFile(fx("capital-account-statement.pdf"))).valid, true);
  const bad = await OFN.checkFile(fx("invalid-iban.pdf"));
  assert.equal(bad.valid, false);
  assert.ok(bad.findings.some((f) => f.path === "cashflow.payment_instructions.iban" && f.level === "error"));
  const none = await OFN.checkFile(fx("no-ofn.pdf"));
  assert.equal(none.valid, false);
  assert.match(none.findings[0].message, /no attachment/);
});

test("a data IBAN the page does not print is an error", async () => {
  const pdf = fx("page-mismatch.pdf");
  const res = await OFN.checkFile(pdf);
  const page = OFN.checkAgainstPage(res.notice, await pdfText(pdf));
  assert.ok(page.some((f) => f.level === "error" && f.path === "cashflow.payment_instructions.iban"), JSON.stringify(page));
});

test("amounts are found in German and English notation", () => {
  const a = OFN.amountsIn("Total 100.000,00 EUR, fee 12,500.00 and 2 500,00 and 1'234.50");
  for (const v of ["100000.00", "12500.00", "2500.00", "1234.50"]) {
    assert.ok([...a].some((x) => x === BigInt(Math.round(Number(v) * 1e6))), v);
  }
});

async function pixels(pdf, name) {
  const p = join(tmp, name);
  writeFileSync(`${p}.pdf`, pdf);
  execFileSync("pdftoppm", ["-r", "60", "-png", `${p}.pdf`, p]);
  return readFileSync(`${p}-1.png`);
}

const REAL = ["real-libreoffice.pdf", "real-libreoffice-pdfa2b.pdf", "real-ghostscript.pdf", "form-acroform.pdf", "no-ofn.pdf"];

for (const file of REAL) {
  test(`embed into ${file}: original bytes kept, same page, data readable by others`, async () => {
    const pdf = fx(file);
    const n = example("capital-call.json");
    const res = await OFN.embedNotice(pdf, n, { date: new Date("2026-12-18T00:00:00Z") });
    const out = res.bytes;
    assert.deepEqual(out.subarray(0, pdf.length), pdf, "the original bytes are untouched");
    const back = await OFN.checkFile(out);
    assert.equal(back.valid, true, JSON.stringify(back.findings));
    assert.deepEqual(back.notice, n);
    assert.equal(back.source.fileName, "ofn-notice.xml");
    assert.equal(back.pdf.ofnXmp, true);
    // An independent reader (poppler) sees the attachment and the same page.
    if (has("pdfdetach")) {
      writeFileSync(join(tmp, `out-${file}`), out);
      const list = execFileSync("pdfdetach", ["-list", join(tmp, `out-${file}`)]).toString();
      assert.match(list, /ofn-notice\.xml/);
      const info = execFileSync("pdfinfo", [join(tmp, `out-${file}`)], { stdio: ["ignore", "pipe", "pipe"] }).toString();
      assert.match(info, /Pages:/);
    }
    if (has("pdftoppm")) {
      assert.ok((await pixels(pdf, `a-${file}`)).equals(await pixels(out, `b-${file}`)), "page renders identically");
    }
    assert.equal(await pdfText(out), await pdfText(pdf));
  });
}

test("PDF/A-2b is marked PDF/A-3b after embedding", async () => {
  const res = await OFN.embedNotice(fx("real-libreoffice-pdfa2b.pdf"), example("capital-call.json"));
  const back = await OFN.checkFile(res.bytes);
  assert.deepEqual(back.pdf.pdfa, { part: 3, conformance: "B" });
  assert.equal(back.findings.filter((f) => f.level !== "info").length, 0, JSON.stringify(back.findings));
});

test("embedding again replaces the data, other attachments stay", async () => {
  const first = await OFN.embedNotice(fx("capital-call.pdf"), example("capital-call.json"));
  const n = example("capital-call.json");
  n.notice_id = "NLV2-CC-004-LP0147-R1";
  n.replaces_notice_id = "NLV2-CC-004-LP0147";
  const second = await OFN.embedNotice(first.bytes, n);
  const back = await OFN.checkFile(second.bytes);
  assert.equal(back.notice.notice_id, "NLV2-CC-004-LP0147-R1");
  assert.equal(back.pdf.attachments.filter((a) => /^ofn-notice/.test(a.name)).length, 1);
});

test("embed into a PDF whose cross-references are a stream", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText("Amount due EUR 100000.00, IBAN DE89 3704 0044 0532 0130 00", { x: 40, y: 700, size: 11, font });
  const pdf = await doc.save({ useObjectStreams: true });
  assert.match(Buffer.from(pdf).toString("latin1"), /\/XRef/);
  const res = await OFN.embedNotice(pdf, example("capital-call.json"));
  assert.equal((await OFN.checkFile(res.bytes)).valid, true);
  if (has("pdfdetach")) {
    writeFileSync(join(tmp, "xrefstream.pdf"), res.bytes);
    assert.match(execFileSync("pdfdetach", ["-list", join(tmp, "xrefstream.pdf")]).toString(), /ofn-notice\.xml/);
  }
});

test("the filled template example becomes a valid notice", () => {
  const notices = OFN.readTemplate(new Uint8Array(readFileSync(join(root, "templates/ofn-notice-template.xlsx"))), {
    issuer: { name: "Nordlicht Capital Management GmbH", role: "manager" },
  });
  const ex = notices.find((n) => n.example);
  assert.ok(ex, "the Example sheet is read");
  const v = OFN.validateNotice(ex.notice);
  assert.equal(v.valid, true, JSON.stringify([...ex.findings, ...v.findings], null, 1));
  const cf = ex.notice.cashflow;
  assert.equal(cf.net_amount, "20000.00");
  assert.equal(cf.direction, "investor_pays");
  assert.equal(cf.fund_total, "3600000.00");
  assert.equal(cf.call_number, 14);
  assert.equal(ex.notice.commitment.uncalled, "367500.00");
  assert.equal(ex.notice.issue_date, "2026-11-16");
  assert.equal(cf.payment_instructions.iban, "DE89370400440532013000");
});

test("fund reports: rules on fee lines, periods and the capital account", () => {
  const q = example("quarterly-report.json");
  const bad = structuredClone(q);
  bad.report.fees_expenses[1].amount = "25000.00"; // an offset must be negative
  bad.report.fees_expenses[0].lp_amount = "700000.00"; // more than the fund total
  bad.report.fees_expenses.push({ type: "partnership_expenses.legal", amount: "1.00" }); // twice
  bad.statement.period_end = "2026-06-30";
  const v = OFN.validateNotice(bad);
  assert.equal(v.valid, false);
  const paths = v.findings.filter((f) => f.level === "error").map((f) => f.path);
  for (const p of [
    "report.fees_expenses[1].amount",
    "report.fees_expenses[0].lp_amount",
    "report.fees_expenses[8].type",
    "statement.period_end",
  ]) assert.ok(paths.includes(p), `${p} in ${paths}`);

  const h = structuredClone(q);
  h.report.holdings[0].fair_value = "9000000.00"; // sum no longer matches
  h.report.holdings[4].fair_value = "1.00"; // written off but still valued
  h.report.holdings.push({ ...h.report.holdings[1] }); // twice
  h.report.holdings[3].realised_cost = "8000000.00"; // more than cost
  h.report.holdings[2].exit_type = "write_off"; // but still held
  const hv = OFN.validateNotice(h);
  const hp = hv.findings.map((f) => `${f.level} ${f.path}`);
  for (const p of ["warning report.fund_figures.investments_at_fair_value", "error report.holdings[4].fair_value", "error report.holdings[5].name", "error report.holdings[3].realised_cost", "error report.holdings[2].exit_type"]) {
    assert.ok(hp.includes(p), `${p} in ${hp}`);
  }

  const pct = structuredClone(q);
  pct.report.performance.net.irr = "11.2";
  assert.ok(OFN.validateNotice(pct).findings.some((f) => f.path === "report.performance.net.irr" && f.level === "warning"));

  const old = structuredClone(example("annual-report.json"));
  old.ofn_version = "0.1";
  assert.equal(OFN.validateNotice(old).valid, false, "a fund report is not a 0.1 kind");

  const noInvestor = structuredClone(example("capital-call.json"));
  delete noInvestor.investor;
  assert.equal(OFN.validateNotice(noInvestor).valid, false, "only a fund report may leave out the investor");
});

test("a fund report embeds and reads back, XMP says fund_report 1.0", async () => {
  const n = example("quarterly-report.json");
  const res = await OFN.embedNotice(fx("real-libreoffice.pdf"), n, { date: new Date("2026-12-18T00:00:00Z") });
  const back = await OFN.checkFile(res.bytes);
  assert.deepEqual(back.notice, n);
  const xmp = new TextDecoder("latin1").decode(res.bytes);
  assert.match(xmp, /<ofn:DocumentType>fund_report<\/ofn:DocumentType>/);
  assert.match(xmp, /<ofn:Version>1\.0<\/ofn:Version>/);
});

test("the template's report example becomes a valid fund report", () => {
  const sheets = OFN.readTemplate(new Uint8Array(readFileSync(join(root, "templates/ofn-notice-template.xlsx"))));
  const ex = sheets.find((s) => s.sheet === "Report example");
  assert.ok(ex, sheets.map((s) => s.sheet).join(", "));
  const v = OFN.validateNotice(ex.notice);
  assert.equal(v.valid, true, JSON.stringify(v.findings));
  assert.equal(ex.notice.ofn_version, "1.0");
  assert.equal(ex.notice.report.fees_expenses.length, 6);
  assert.deepEqual(ex.notice.statement, undefined);
  assert.deepEqual(ex.notice.report.holdings, example("quarterly-report.json").report.holdings.map(({ legal_name, ...h }) => h));
  assert.equal(ex.notice.report.fund_figures.carried_interest_accrued, "1180000.00");
});

test("files written as 0.1 and 0.2 (namespace urn:ofn:notice:0.1) still read and validate", () => {
  for (const [f, kind, version] of [["legacy-0.1-capital-call.xml", "capital_call", "0.1"], ["legacy-0.2-quarterly-report.xml", "fund_report", "0.2"]]) {
    const xml = readFileSync(join(root, "tools/test/fixtures", f), "utf8");
    assert.match(xml, /xmlns="urn:ofn:notice:0\.1"/);
    const { value, errors } = OFN.ofnXmlToJson(xml);
    assert.deepEqual(errors, [], f);
    assert.equal(value.kind, kind);
    assert.equal(value.ofn_version, version);
    const v = OFN.validateNotice(value);
    assert.equal(v.findings.filter((x) => x.level === "error").length, 0, `${f}: ${JSON.stringify(v.findings)}`);
  }
  const n = example("capital-call.json");
  assert.equal(OFN.validateNotice({ ...n, ofn_version: "0.2" }).valid, false, "0.2 was only used for fund reports");
});
