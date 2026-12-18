/**
 * The tools as one script for the site: the library on `window.OFN`, plus
 * the text layer via pdf.js, loaded from vendor/ only when a PDF is read.
 */
import { zipSync } from "fflate";
import * as OFN from "./index";

const scriptBase = new URL(".", (document.currentScript as HTMLScriptElement | null)?.src ?? location.href).href;

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import(/* webpackIgnore: true */ `${scriptBase}vendor/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${scriptBase}vendor/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  let out = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    out += content.items.map((it: { str?: string; hasEOL?: boolean }) => (it.str != null ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("") + "\n";
  }
  await task.destroy();
  return out;
}

/** Several files as one ZIP, for "download all". */
function zip(files: Record<string, Uint8Array>): Uint8Array {
  return zipSync(files, { level: 0 });
}

(window as unknown as { OFN: unknown }).OFN = { ...OFN, pdfText, zip };
