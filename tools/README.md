# Open Fund Notice tools

Free tools for [Open Fund Notice](../SPEC.md): check a notice, write its XML, and embed the data into a notice PDF that already exists. The same code runs on [openfundnotice.org/validator](https://openfundnotice.org/validator) and [/converter](https://openfundnotice.org/converter), in the visitor's browser, and here in Node. No file is uploaded anywhere.

Licence: Apache 2.0. Bundled packages and their licences: [THIRD-PARTY.txt](https://www.openfundnotice.org/tools/THIRD-PARTY.txt) (written by `npm run build`).

## What it does

| | |
|---|---|
| **Validate** | The JSON Schema 0.1, then the rules a schema cannot state (SPEC 3.2 – 3.4): call lines minus other lines equal the net amount, `uncalled_before` + impacts = `uncalled`, called + uncalled = commitment + recallable, fund total, statement balance, IBAN check digits, real calendar dates. The same rules Zahlenwerk applies before it books from the data. |
| **Check a PDF** | Finds the attachment (`ofn-notice.xml` / `.json`, or any attachment that is plainly OFN), checks AFRelationship, PDF/A part and the XMP, and compares the data with the page: an IBAN the page does not print is an error, amounts and the investor code the page does not show are warnings. |
| **Write XML** | The JSON model as the XML of SPEC 4. `ofnXmlToJson(noticeToXml(n))` gives `n` back for every example. |
| **Embed** | Appends the data to the existing PDF as an incremental update: the original bytes stay exactly as they were and the page renders pixel for pixel the same (tested with LibreOffice, Ghostscript, pdf-lib and AcroForm PDFs, both cross-reference styles). A PDF/A-2 or -3 is marked PDF/A-3; other PDFs get a warning. Embedding again replaces the earlier data; other attachments stay. |
| **Excel template** | Reads `templates/ofn-notice-template.xlsx`, one notice per sheet, by the labels in column B. Net amount, fund total and unfunded commitment are computed from the inputs, not taken from formula cells. |

## Command line

```bash
npm install
npm run build
node dist/cli.mjs validate notice.pdf more.xml data.json
node dist/cli.mjs embed notice.pdf ofn-notice.xml -o notice-with-data.pdf
node dist/cli.mjs embed notice.pdf template.xlsx --sheet "LP-0147"
node dist/cli.mjs extract notice-with-data.pdf
```

`embed` refuses data that does not validate, and data that names another bank account than the page prints.

## Library

```js
import { checkFile, validateNotice, noticeToXml, embedNotice, checkAgainstPage, readTemplate } from "./dist/ofn.mjs";

const result = await checkFile(pdfBytes);          // { valid, notice, findings, pdf, ... }
const { bytes } = await embedNotice(pdfBytes, notice); // the PDF with ofn-notice.xml
```

Every check returns findings as `{ level: "error" | "warning" | "info", path, message }`, with `path` in the JSON model (`cashflow.payment_instructions.iban`).

## Build and test

```bash
npm run typecheck
npm test            # builds, then runs test/*.test.mjs (needs poppler for the pixel and pdfdetach checks)
node build-samples.mjs   # the sample files the site offers; needs LibreOffice
```

`npm run build` writes `dist/` (Node) and `site/tools/ofn-tools.js` plus `site/tools/vendor/` (pdf.js) for the site. Neither is committed: the website build clones this repository and runs the same build, so a push to `main` here is what the site serves.

## Not yet

- Capital account statements from the Excel template (the template has no statement sheet yet).
- An independent PDF/A check (veraPDF) of the files marked PDF/A-3.
- Encrypted PDFs: save them without a password first.
