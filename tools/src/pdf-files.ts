import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  type PDFObject,
} from "pdf-lib";

/**
 * Files embedded in a PDF: the catalog's /Names /EmbeddedFiles tree and the
 * PDF/A-3 /AF array, which some writers fill without a name tree.
 */

export type EmbeddedFile = {
  /** The name as the file spec gives it (/UF, else /F, else the tree key). */
  name: string;
  /** /AFRelationship, e.g. "Alternative", when the writer set one. */
  relationship: string | null;
  /** /Subtype of the embedded stream, e.g. "text/xml". */
  mimeType: string | null;
  /** The file spec, as it is referenced. */
  specRef: PDFObject;
  /** Decoded bytes; null when the stream cannot be decoded. */
  bytes: () => Uint8Array | null;
};

export async function loadPdf(buf: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
}

export function pdfText(o: PDFObject | undefined): string | null {
  if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
  return null;
}

export function streamBytes(stream: PDFRawStream): Uint8Array | null {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return null;
  }
}

export function embeddedFiles(doc: PDFDocument): EmbeddedFile[] {
  const ctx = doc.context;
  const lookup = (o: PDFObject | undefined) => (o ? ctx.lookup(o) : undefined);
  const out: EmbeddedFile[] = [];
  const seen = new Set<PDFObject>();
  const addSpec = (specObj: PDFObject | undefined, fallbackName?: string) => {
    if (!specObj) return;
    const spec = lookup(specObj);
    if (!(spec instanceof PDFDict) || seen.has(spec)) return;
    seen.add(spec);
    const nameObj = spec.get(PDFName.of("UF")) ?? spec.get(PDFName.of("F"));
    const name = pdfText(lookup(nameObj)) ?? fallbackName ?? "";
    const rel = lookup(spec.get(PDFName.of("AFRelationship")));
    const ef = lookup(spec.get(PDFName.of("EF")));
    if (!(ef instanceof PDFDict)) return;
    const stream = lookup(ef.get(PDFName.of("F")) ?? ef.get(PDFName.of("UF")));
    if (!(stream instanceof PDFRawStream)) return;
    const sub = stream.dict.get(PDFName.of("Subtype"));
    out.push({
      name,
      relationship: rel instanceof PDFName ? rel.decodeText() : null,
      mimeType: sub instanceof PDFName ? sub.decodeText() : null,
      specRef: specObj,
      bytes: () => streamBytes(stream),
    });
  };
  const walk = (nodeObj: PDFObject | undefined, depth = 0) => {
    const node = lookup(nodeObj);
    if (!(node instanceof PDFDict) || depth > 16) return;
    const names = lookup(node.get(PDFName.of("Names")));
    if (names instanceof PDFArray) {
      for (let i = 0; i + 1 < names.size(); i += 2) addSpec(names.get(i + 1), pdfText(lookup(names.get(i))) ?? undefined);
    }
    const kids = lookup(node.get(PDFName.of("Kids")));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.get(i), depth + 1);
  };
  const namesDict = lookup(doc.catalog.get(PDFName.of("Names")));
  if (namesDict instanceof PDFDict) walk(namesDict.get(PDFName.of("EmbeddedFiles")));
  const af = lookup(doc.catalog.get(PDFName.of("AF")));
  if (af instanceof PDFArray) for (let i = 0; i < af.size(); i++) addSpec(af.get(i));
  return out;
}

/** The name tree's entries as [name, file spec] pairs, flattened. */
export function embeddedFileEntries(doc: PDFDocument): Array<[string, PDFObject]> {
  const ctx = doc.context;
  const lookup = (o: PDFObject | undefined) => (o ? ctx.lookup(o) : undefined);
  const out: Array<[string, PDFObject]> = [];
  const walk = (nodeObj: PDFObject | undefined, depth = 0) => {
    const node = lookup(nodeObj);
    if (!(node instanceof PDFDict) || depth > 16) return;
    const names = lookup(node.get(PDFName.of("Names")));
    if (names instanceof PDFArray) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const key = pdfText(lookup(names.get(i)));
        if (key != null) out.push([key, names.get(i + 1)]);
      }
    }
    const kids = lookup(node.get(PDFName.of("Kids")));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.get(i), depth + 1);
  };
  const namesDict = lookup(doc.catalog.get(PDFName.of("Names")));
  if (namesDict instanceof PDFDict) walk(namesDict.get(PDFName.of("EmbeddedFiles")));
  return out;
}

/** The catalog's XMP packet as text, or null. */
export function xmpOf(doc: PDFDocument): string | null {
  const meta = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata")));
  if (!(meta instanceof PDFRawStream)) return null;
  const bytes = streamBytes(meta);
  return bytes ? new TextDecoder("utf-8").decode(bytes) : null;
}

/** PDF/A part and conformance from the XMP, e.g. { part: 3, conformance: "B" }. */
export function pdfaOf(xmp: string | null): { part: number; conformance: string | null } | null {
  if (!xmp) return null;
  const part = /pdfaid:part(?:="|>)\s*(\d)/.exec(xmp)?.[1];
  if (!part) return null;
  const conf = /pdfaid:conformance(?:="|>)\s*([A-Za-z])/.exec(xmp)?.[1] ?? null;
  return { part: Number(part), conformance: conf ? conf.toUpperCase() : null };
}

/** Whether the PDF carries a digital signature (a signed /Sig field or DocMDP). */
export function isSigned(doc: PDFDocument): boolean {
  const ctx = doc.context;
  const lookup = (o: PDFObject | undefined) => (o ? ctx.lookup(o) : undefined);
  const perms = lookup(doc.catalog.get(PDFName.of("Perms")));
  if (perms instanceof PDFDict && perms.get(PDFName.of("DocMDP"))) return true;
  const acro = lookup(doc.catalog.get(PDFName.of("AcroForm")));
  if (!(acro instanceof PDFDict)) return false;
  const fields = lookup(acro.get(PDFName.of("Fields")));
  if (!(fields instanceof PDFArray)) return false;
  const stack: PDFObject[] = fields.asArray();
  let guard = 0;
  while (stack.length && guard++ < 5000) {
    const f = lookup(stack.pop());
    if (!(f instanceof PDFDict)) continue;
    const ft = f.get(PDFName.of("FT"));
    if (ft instanceof PDFName && ft.decodeText() === "Sig" && f.get(PDFName.of("V"))) return true;
    const kids = lookup(f.get(PDFName.of("Kids")));
    if (kids instanceof PDFArray) stack.push(...kids.asArray());
  }
  return false;
}

export function isRef(o: unknown): o is PDFRef {
  return o instanceof PDFRef;
}
