import { KNOWN_VERSIONS, OFN_FILE_NAMES, OFN_XMP_NAMESPACE, type Finding, type Notice } from "./model";
import { embeddedFiles, isSigned, loadPdf, pdfaOf, xmpOf, type EmbeddedFile } from "./pdf-files";
import { validateNotice } from "./validate";
import { looksLikeOfnXml, ofnXmlToJson } from "./xml-read";

/**
 * Read and check a notice: a PDF with the data embedded (SPEC 5.1), or the
 * bare XML or JSON. Every finding says where it is and what is wrong, so a
 * fund can fix its export before the notice goes out.
 */

export type Format = "xml" | "json";

export type PdfFacts = {
  pages: number;
  pdfa: { part: number; conformance: string | null } | null;
  ofnXmp: boolean;
  signed: boolean;
  encrypted: boolean;
  attachments: Array<{ name: string; relationship: string | null; mimeType: string | null }>;
};

export type CheckResult = {
  /** True when the notice data is valid; warnings do not count. */
  valid: boolean;
  /** Where the data came from: the attachment name, or the file itself. */
  source: { kind: "pdf" | "xml" | "json"; fileName: string | null; format: Format | null };
  notice: Notice | null;
  /** The data as found, before validation (XML turned into the JSON model). */
  raw: unknown;
  /** The data's text exactly as found (the XML or JSON). */
  text: string | null;
  pdf: PdfFacts | null;
  findings: Finding[];
};

const isPdf = (b: Uint8Array) => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

export async function checkFile(bytes: Uint8Array, fileName = ""): Promise<CheckResult> {
  if (isPdf(bytes)) return checkPdf(bytes);
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  const format: Format | null = /^\s*</.test(text) ? "xml" : /^\s*[{[]/.test(text) ? "json" : null;
  if (!format) {
    return {
      valid: false,
      source: { kind: "json", fileName, format: null },
      notice: null,
      raw: null,
      text: null,
      pdf: null,
      findings: [{ level: "error", path: "file", message: "is neither a PDF nor Open Fund Notice XML or JSON" }],
    };
  }
  const parsed = checkText(text, format);
  return { ...parsed, source: { kind: format, fileName, format }, pdf: null, text };
}

export function checkText(text: string, format: Format): Pick<CheckResult, "valid" | "notice" | "raw" | "findings"> {
  const findings: Finding[] = [];
  let raw: unknown = null;
  if (format === "xml") {
    const converted = ofnXmlToJson(text);
    raw = converted.value;
    for (const e of converted.errors) findings.push(splitMessage(e));
  } else {
    try {
      raw = JSON.parse(text);
    } catch (err) {
      findings.push({ level: "error", path: "file", message: `the JSON does not parse: ${(err as Error).message}` });
      return { valid: false, notice: null, raw: null, findings };
    }
  }
  if (raw == null) return { valid: false, notice: null, raw, findings };
  const version = (raw as { ofn_version?: unknown }).ofn_version;
  if (typeof version === "string" && !(KNOWN_VERSIONS as readonly string[]).includes(version)) {
    findings.push({ level: "error", path: "ofn_version", message: `${version} is not a version this validator knows (${KNOWN_VERSIONS.join(", ")})` });
  }
  const v = validateNotice(raw);
  findings.push(...v.findings);
  const valid = !findings.some((f) => f.level === "error");
  return { valid, notice: valid ? v.notice : null, raw, findings };
}

/** "cashflow.net_amount: an amount without…" → path and message. */
function splitMessage(e: string): Finding {
  const m = /^([\w.[\]]+): (.*)$/.exec(e);
  return m ? { level: "error", path: m[1], message: m[2] } : { level: "error", path: "xml", message: e };
}

export async function checkPdf(bytes: Uint8Array): Promise<CheckResult> {
  const findings: Finding[] = [];
  const base = { source: { kind: "pdf" as const, fileName: null, format: null }, notice: null, raw: null, text: null };
  let doc;
  try {
    doc = await loadPdf(bytes);
  } catch (err) {
    return { ...base, valid: false, pdf: null, findings: [{ level: "error", path: "pdf", message: `the PDF cannot be opened: ${(err as Error).message}` }] };
  }
  const files = embeddedFiles(doc);
  const xmp = xmpOf(doc);
  const pdf: PdfFacts = {
    pages: doc.getPageCount(),
    pdfa: pdfaOf(xmp),
    ofnXmp: !!xmp && xmp.includes(OFN_XMP_NAMESPACE),
    signed: isSigned(doc),
    encrypted: doc.isEncrypted,
    attachments: files.map((f) => ({ name: f.name, relationship: f.relationship, mimeType: f.mimeType })),
  };

  const found = findOfnAttachment(files);
  if (!found) {
    findings.push({
      level: "error",
      path: "pdf",
      message:
        files.length === 0
          ? "carries no attachment, so no Open Fund Notice data"
          : `has ${files.length} attachment(s) (${files.map((f) => f.name).join(", ")}), none of them Open Fund Notice data`,
    });
    return { ...base, valid: false, pdf, findings };
  }
  const { file, format, text } = found;
  if (!OFN_FILE_NAMES.includes(file.name.toLowerCase() as (typeof OFN_FILE_NAMES)[number])) {
    findings.push({ level: "warning", path: "pdf.attachment", message: `is named ${file.name}; SPEC 5.1 names it ofn-notice.xml or ofn-notice.json` });
  }
  if (file.relationship !== "Alternative") {
    findings.push({
      level: "warning",
      path: "pdf.attachment",
      message: `AFRelationship is ${file.relationship ?? "not set"}; SPEC 5.1 asks for Alternative, the data says what the page says`,
    });
  }
  if (!pdf.pdfa) {
    findings.push({ level: "warning", path: "pdf", message: "is not marked as PDF/A; SPEC 5.1 asks for PDF/A-3. Readers still find the data." });
  } else if (pdf.pdfa.part !== 3) {
    findings.push({ level: "warning", path: "pdf", message: `is marked PDF/A-${pdf.pdfa.part}, which allows no data attachments; SPEC 5.1 asks for PDF/A-3` });
  }
  if (!pdf.ofnXmp) {
    findings.push({ level: "warning", path: "pdf.xmp", message: "does not name the Open Fund Notice version (SPEC 5.1, point 3)" });
  }
  const parsed = checkText(text, format);
  findings.push(...parsed.findings);
  return {
    valid: parsed.valid,
    source: { kind: "pdf", fileName: file.name, format },
    notice: parsed.notice,
    raw: parsed.raw,
    text,
    pdf,
    findings,
  };
}

export function findOfnAttachment(files: EmbeddedFile[]): { file: EmbeddedFile; format: Format; text: string } | null {
  const decode = (f: EmbeddedFile) => {
    const b = f.bytes();
    return b ? new TextDecoder("utf-8").decode(b).replace(/^﻿/, "") : null;
  };
  for (const name of OFN_FILE_NAMES) {
    const file = files.find((f) => f.name.toLowerCase() === name);
    const text = file ? decode(file) : null;
    if (file && text != null) return { file, format: name.endsWith(".xml") ? "xml" : "json", text };
  }
  for (const file of files) {
    if (!/\.(xml|json)$/i.test(file.name)) continue;
    const text = decode(file);
    if (text == null) continue;
    if (/\.xml$/i.test(file.name) && looksLikeOfnXml(text)) return { file, format: "xml", text };
    if (/\.json$/i.test(file.name) && /"ofn_version"\s*:/.test(text)) return { file, format: "json", text };
  }
  return null;
}
