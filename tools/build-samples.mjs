/**
 * The sample files the tool pages offer (site/tools/samples/). All fictional.
 *
 *   node build-samples.mjs        (needs LibreOffice for the plain PDFs)
 *
 * nordlicht-ii-drawdown-4.pdf          a notice with the data embedded (PDF/A-3b)
 * nordlicht-ii-drawdown-4-tampered.pdf the same page, data asking to be paid elsewhere
 * nordlicht-iii-drawdown-14-plain.pdf  a notice without data, for the converter
 * ofn-notice-template.xlsx             the Excel template, its Example sheet filled
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { embedNotice } from "./dist/ofn.mjs";

const out = "../site/tools/samples";
mkdirSync(out, { recursive: true });
const date = new Date("2026-11-16T09:00:00Z");

function toPdf(html, target) {
  execFileSync("soffice", ["--headless", "--convert-to", 'pdf:writer_web_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"2"}}', "--outdir", "samples", `samples/${html}`], { stdio: "ignore" });
  renameSync(`samples/${html.replace(/\.html$/, ".pdf")}`, target);
}

toPdf("nordlicht-ii-drawdown-4.html", "samples/nordlicht-ii-drawdown-4-plain.pdf");
toPdf("nordlicht-iii-drawdown-14.html", `${out}/nordlicht-iii-drawdown-14-plain.pdf`);

const plain = new Uint8Array(readFileSync("samples/nordlicht-ii-drawdown-4-plain.pdf"));
const call = JSON.parse(readFileSync("../examples/capital-call.json", "utf8"));
writeFileSync(`${out}/nordlicht-ii-drawdown-4.pdf`, (await embedNotice(plain, call, { date })).bytes);

const tampered = structuredClone(call);
tampered.cashflow.payment_instructions.iban = "GB33BUKB20201555555555";
tampered.cashflow.payment_instructions.bic = "BUKBGB22";
writeFileSync(`${out}/nordlicht-ii-drawdown-4-tampered.pdf`, (await embedNotice(plain, tampered, { date })).bytes);

copyFileSync("../templates/ofn-notice-template.xlsx", `${out}/ofn-notice-template.xlsx`);
console.log("samples written to", out);
