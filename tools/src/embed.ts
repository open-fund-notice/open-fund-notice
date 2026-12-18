import {
  AFRelationship,
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import { OFN_FILE_NAMES, OFN_VERSION, OFN_XMP_NAMESPACE, OFN_XMP_PREFIX, type Finding, type Notice } from "./model";
import { embeddedFileEntries, embeddedFiles, isSigned, loadPdf, pdfaOf, xmpOf } from "./pdf-files";
import { noticeToXml } from "./xml-write";

/**
 * Put the notice data into an existing PDF without touching what is there
 * (SPEC 5.1): the data as `ofn-notice.xml` (or `.json`), AFRelationship
 * "Alternative", listed in the catalog's /AF and /Names /EmbeddedFiles, and
 * the OFN version in the XMP.
 *
 * It is written as an incremental update: the original bytes stay exactly as
 * they were and the new objects are appended after them, the way a PDF
 * editor saves. So the page looks the same to the last pixel, and a reader
 * that strips the update gets the original file back. A PDF already marked
 * PDF/A-2 or -3 is marked PDF/A-3 with the same conformance level.
 *
 * Embedding again replaces earlier OFN data; other attachments stay.
 */

export type EmbedOptions = {
  format?: "xml" | "json";
  /** Modification date written to the attachment; defaults to now. */
  date?: Date;
};

export type EmbedResult = { bytes: Uint8Array; findings: Finding[]; fileName: string };

const enc = new TextEncoder();
const latin1 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};

export async function embedNotice(pdf: Uint8Array, notice: Notice, opts: EmbedOptions = {}): Promise<EmbedResult> {
  const format = opts.format ?? "xml";
  const fileName = format === "xml" ? OFN_FILE_NAMES[0] : OFN_FILE_NAMES[1];
  const content = format === "xml" ? noticeToXml(notice) : JSON.stringify(notice, null, 2) + "\n";
  const date = opts.date ?? new Date();
  const findings: Finding[] = [];

  const doc = await loadPdf(pdf);
  if (doc.isEncrypted) throw new Error("The PDF is encrypted. Save it without a password first, then add the data.");
  if (isSigned(doc)) {
    findings.push({
      level: "warning",
      path: "pdf",
      message: "is signed. The signature stays intact, but viewers will show that the file was changed after signing. Add the data before signing.",
    });
  }

  const tail = locateLastXref(pdf);
  if (!tail) throw new Error("The PDF's cross-reference table cannot be found, so the data cannot be appended safely.");

  const ctx = doc.context;
  const root = ctx.trailerInfo.Root;
  if (!(root instanceof PDFRef)) throw new Error("The PDF has no document catalog.");
  let next = Math.max(ctx.largestObjectNumber + 1, tail.size);
  const alloc = () => PDFRef.of(next++);
  const objects: Array<[PDFRef, PDFObject]> = [];

  // 1. The embedded file and its file spec.
  const fileBytes = enc.encode(content);
  const fileRef = alloc();
  const pdfDate = PDFString.fromDate(date);
  objects.push([
    fileRef,
    ctx.stream(fileBytes, {
      Type: "EmbeddedFile",
      Subtype: format === "xml" ? "text/xml" : "application/json",
      Params: { Size: fileBytes.length, ModDate: pdfDate, CreationDate: pdfDate },
    }),
  ]);
  const specRef = alloc();
  const spec = ctx.obj({
    Type: "Filespec",
    F: PDFString.of(fileName),
    UF: PDFHexString.fromText(fileName),
    Desc: PDFString.of("Open Fund Notice data"),
    AFRelationship: AFRelationship.Alternative,
    EF: { F: fileRef, UF: fileRef },
  });
  objects.push([specRef, spec]);

  // 2. The name tree, flattened: earlier OFN data out, ours in, sorted.
  const ofnNames = new Set<string>(OFN_FILE_NAMES);
  const replacedSpecs = embeddedFiles(doc).filter((f) => ofnNames.has(f.name.toLowerCase())).map((f) => f.specRef);
  const entries = embeddedFileEntries(doc).filter(([name]) => !ofnNames.has(name.toLowerCase()));
  entries.push([fileName, specRef]);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const treeRef = alloc();
  const namesArr = PDFArray.withContext(ctx);
  for (const [name, ref] of entries) {
    namesArr.push(PDFHexString.fromText(name));
    namesArr.push(ref);
  }
  const tree = PDFDict.withContext(ctx);
  tree.set(PDFName.of("Names"), namesArr);
  objects.push([treeRef, tree]);

  const catalog = doc.catalog.clone(ctx);
  const oldNames = ctx.lookup(catalog.get(PDFName.of("Names")));
  const names = oldNames instanceof PDFDict ? oldNames.clone(ctx) : PDFDict.withContext(ctx);
  names.set(PDFName.of("EmbeddedFiles"), treeRef);
  const namesRef = alloc();
  objects.push([namesRef, names]);
  catalog.set(PDFName.of("Names"), namesRef);

  // 3. /AF: earlier OFN specs out, ours in.
  const af = PDFArray.withContext(ctx);
  const oldAf = ctx.lookup(catalog.get(PDFName.of("AF")));
  if (oldAf instanceof PDFArray) {
    for (const item of oldAf.asArray()) {
      const same = replacedSpecs.some((r) => r === item || (r instanceof PDFRef && item instanceof PDFRef && r.objectNumber === item.objectNumber));
      if (!same) af.push(item);
    }
  }
  af.push(specRef);
  catalog.set(PDFName.of("AF"), af);

  // 4. XMP: the OFN description, and PDF/A-3 where the file was PDF/A-2 or -3.
  const oldXmp = xmpOf(doc);
  const pdfa = pdfaOf(oldXmp);
  if (!pdfa) {
    findings.push({
      level: "warning",
      path: "pdf",
      message: "is not PDF/A. The data is embedded and every OFN reader finds it, but SPEC 5.1 asks for PDF/A-3: export the notice as PDF/A from your report tool to be fully conformant.",
    });
  } else if (pdfa.part === 1) {
    findings.push({ level: "warning", path: "pdf", message: "was PDF/A-1 and is now marked PDF/A-3. Check it once with veraPDF." });
  }
  const xmp = withOfnXmp(oldXmp, { fileName, kind: notice.kind, version: notice.ofn_version, markPdfA3: !!pdfa });
  const xmpBytes = enc.encode(xmp);
  const metaRef = alloc();
  objects.push([metaRef, ctx.stream(xmpBytes, { Type: "Metadata", Subtype: "XML" })]);
  catalog.set(PDFName.of("Metadata"), metaRef);

  objects.push([root, catalog]);

  // 5. Append the objects and the new cross-reference section.
  const parts: Uint8Array[] = [];
  let offset = pdf.length;
  const push = (b: Uint8Array) => {
    parts.push(b);
    offset += b.length;
  };
  if (pdf[pdf.length - 1] !== 0x0a && pdf[pdf.length - 1] !== 0x0d) push(enc.encode("\n"));
  const offsets = new Map<number, { offset: number; gen: number }>();
  for (const [ref, obj] of objects) {
    offsets.set(ref.objectNumber, { offset, gen: ref.generationNumber });
    push(enc.encode(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    const body = new Uint8Array(obj.sizeInBytes());
    obj.copyBytesInto(body, 0);
    push(body);
    push(enc.encode("\nendobj\n"));
  }

  const id = trailerId(ctx.trailerInfo.ID);
  const info = ctx.trailerInfo.Info;
  if (tail.kind === "table") {
    const xrefAt = offset;
    const size = next;
    push(enc.encode(xrefTable(offsets)));
    const trailer = [
      `/Size ${size}`,
      `/Root ${root.toString()}`,
      info ? `/Info ${info.toString()}` : "",
      `/ID [${id}]`,
      `/Prev ${tail.offset}`,
    ].filter(Boolean);
    push(enc.encode(`trailer\n<< ${trailer.join(" ")} >>\nstartxref\n${xrefAt}\n%%EOF\n`));
  } else {
    const xrefRef = alloc();
    const xrefAt = offset;
    offsets.set(xrefRef.objectNumber, { offset: xrefAt, gen: 0 });
    const nums = [...offsets.keys()].sort((a, b) => a - b);
    const index: number[] = [];
    for (const n of nums) {
      if (index.length && index[index.length - 2] + index[index.length - 1] === n) index[index.length - 1]++;
      else index.push(n, 1);
    }
    const data = new Uint8Array(nums.length * 7);
    nums.forEach((n, i) => {
      const { offset: o, gen } = offsets.get(n)!;
      const p = i * 7;
      data[p] = 1;
      data[p + 1] = (o >>> 24) & 0xff;
      data[p + 2] = (o >>> 16) & 0xff;
      data[p + 3] = (o >>> 8) & 0xff;
      data[p + 4] = o & 0xff;
      data[p + 5] = (gen >>> 8) & 0xff;
      data[p + 6] = gen & 0xff;
    });
    const dict = [
      "/Type /XRef",
      `/Size ${next}`,
      "/W [1 4 2]",
      `/Index [${index.join(" ")}]`,
      `/Root ${root.toString()}`,
      info ? `/Info ${info.toString()}` : "",
      `/ID [${id}]`,
      `/Prev ${tail.offset}`,
      `/Length ${data.length}`,
    ].filter(Boolean);
    push(enc.encode(`${xrefRef.objectNumber} 0 obj\n<< ${dict.join(" ")} >>\nstream\n`));
    push(data);
    push(enc.encode(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`));
  }

  const out = new Uint8Array(offset);
  out.set(pdf, 0);
  let p = pdf.length;
  for (const b of parts) {
    out.set(b, p);
    p += b.length;
  }
  return { bytes: out, findings, fileName };
}

/** The last `startxref` offset, what sits there, and the trailer's /Size. */
function locateLastXref(pdf: Uint8Array): { offset: number; kind: "table" | "stream"; size: number } | null {
  const tailText = latin1(pdf.subarray(Math.max(0, pdf.length - 2048)));
  const m = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tailText) ?? /startxref\s+(\d+)(?![\s\S]*startxref)/.exec(tailText);
  if (!m) return null;
  const offset = Number(m[1]);
  if (!(offset > 0 && offset < pdf.length)) return null;
  const at = latin1(pdf.subarray(offset, Math.min(pdf.length, offset + 4096)));
  const kind = at.startsWith("xref") ? "table" : /^\d+\s+\d+\s+obj/.test(at) ? "stream" : null;
  if (!kind) return null;
  // /Size of the trailer (after a table) or of the xref stream's dictionary.
  const after = kind === "table" ? latin1(pdf.subarray(offset)) : at;
  const size = /\/Size\s+(\d+)/.exec(after.slice(after.indexOf(kind === "table" ? "trailer" : "<<")))?.[1];
  return { offset, kind, size: size ? Number(size) : 0 };
}

function xrefTable(offsets: Map<number, { offset: number; gen: number }>): string {
  const nums = [...offsets.keys()].sort((a, b) => a - b);
  let out = "xref\n";
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out += `${nums[i]} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) {
      const { offset, gen } = offsets.get(nums[k])!;
      out += `${String(offset).padStart(10, "0")} ${String(gen).padStart(5, "0")} n\r\n`;
    }
    i = j + 1;
  }
  return out;
}

/** Keep the file's permanent identifier, give this revision a new one. */
function trailerId(id: PDFObject | undefined): string {
  const fresh = PDFHexString.of(randomHex(16)).toString();
  if (id instanceof PDFArray && id.size() >= 1) return `${id.get(0).toString()} ${fresh}`;
  return `${fresh} ${fresh}`;
}

function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}

const EXT_SCHEMA = `<rdf:li rdf:parseType="Resource">
      <pdfaSchema:schema>Open Fund Notice PDFA Extension Schema</pdfaSchema:schema>
      <pdfaSchema:namespaceURI>${OFN_XMP_NAMESPACE}</pdfaSchema:namespaceURI>
      <pdfaSchema:prefix>${OFN_XMP_PREFIX}</pdfaSchema:prefix>
      <pdfaSchema:property><rdf:Seq>
       <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Name of the embedded Open Fund Notice data file</pdfaProperty:description></rdf:li>
       <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Kind of notice: capital_call, distribution, netted, capital_account_statement or fund_report</pdfaProperty:description></rdf:li>
       <rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Open Fund Notice version of the embedded data</pdfaProperty:description></rdf:li>
      </rdf:Seq></pdfaSchema:property>
     </rdf:li>`;

const EXT_NS =
  'xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"';

/**
 * The XMP packet with the OFN description, its PDF/A extension schema, and
 * (when asked) pdfaid:part 3. An earlier OFN description is replaced.
 */
export function withOfnXmp(xmp: string | null, o: { fileName: string; kind: string; version?: string; markPdfA3: boolean }): string {
  const desc = `  <rdf:Description rdf:about="" xmlns:${OFN_XMP_PREFIX}="${OFN_XMP_NAMESPACE}">
   <${OFN_XMP_PREFIX}:DocumentFileName>${o.fileName}</${OFN_XMP_PREFIX}:DocumentFileName>
   <${OFN_XMP_PREFIX}:DocumentType>${o.kind}</${OFN_XMP_PREFIX}:DocumentType>
   <${OFN_XMP_PREFIX}:Version>${o.version ?? OFN_VERSION}</${OFN_XMP_PREFIX}:Version>
  </rdf:Description>`;
  if (!xmp || !/<\/rdf:RDF>/.test(xmp)) {
    return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
${desc}
  <rdf:Description rdf:about="" ${EXT_NS}>
   <pdfaExtension:schemas><rdf:Bag>
     ${EXT_SCHEMA}
   </rdf:Bag></pdfaExtension:schemas>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  }
  let out = xmp;
  // Drop an earlier OFN description (any prefix bound to our namespace).
  const nsEsc = OFN_XMP_NAMESPACE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  out = out.replace(new RegExp(`\\s*<rdf:Description\\b[^>]*xmlns:\\w+="${nsEsc}"[^>]*>[\\s\\S]*?</rdf:Description>`, "g"), "");
  out = out.replace(new RegExp(`\\s*<rdf:Description\\b[^>]*xmlns:\\w+="${nsEsc}"[^>]*/>`, "g"), "");
  if (o.markPdfA3) {
    out = out.replace(/(pdfaid:part=")\d(")/, "$13$2").replace(/(<pdfaid:part>)\s*\d\s*(<\/pdfaid:part>)/, "$13$2");
  }
  const hasSchema = out.includes(`<pdfaSchema:namespaceURI>${OFN_XMP_NAMESPACE}</pdfaSchema:namespaceURI>`);
  let extra = desc;
  if (!hasSchema) {
    // Into the file's own extension schema list, if it declares the
    // prefixes this code writes; else as a description of its own.
    const bag = /(<pdfaExtension:schemas>\s*<rdf:Bag>)/.exec(out);
    const prefixesBound =
      out.includes('xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"') &&
      out.includes('xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"');
    if (bag && prefixesBound) {
      out = out.replace(bag[1], `${bag[1]}\n     ${EXT_SCHEMA}`);
    } else {
      extra += `\n  <rdf:Description rdf:about="" ${EXT_NS}>\n   <pdfaExtension:schemas><rdf:Bag>\n     ${EXT_SCHEMA}\n   </rdf:Bag></pdfaExtension:schemas>\n  </rdf:Description>`;
    }
  }
  return out.replace(/<\/rdf:RDF>/, `${extra}\n </rdf:RDF>`);
}

