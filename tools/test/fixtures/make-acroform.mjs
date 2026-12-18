// Builds form-acroform.pdf: a fictional fillable notice form with AcroForm
// fields, a filled value and compressed object streams, to test embedding into
// a PDF that has a form. Run: node test/fixtures/make-acroform.mjs
import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFileSync } from "node:fs";

const doc = await PDFDocument.create();
doc.setTitle("Nordlicht Ventures II · Investor details form");
doc.setAuthor("Nordlicht Ventures II (fictional)");
doc.setProducer("open-fund-notice test fixture");
doc.setCreationDate(new Date("2026-12-18T00:00:00Z"));
doc.setModificationDate(new Date("2026-12-18T00:00:00Z"));
const page = doc.addPage([595, 842]);
const font = await doc.embedFont(StandardFonts.Helvetica);
page.drawText("Nordlicht Ventures II · Investor details", { x: 50, y: 780, size: 16, font });
page.drawText("Fictional test document.", { x: 50, y: 755, size: 10, font });
const form = doc.getForm();
const rows = [["Investor", "Muster Beteiligungs GmbH"], ["Investor code", "LP-0147"], ["IBAN", ""], ["Signature date", ""]];
rows.forEach(([label, value], i) => {
  const y = 700 - i * 50;
  page.drawText(label, { x: 50, y: y + 6, size: 11, font });
  const f = form.createTextField(`field_${i}`);
  f.addToPage(page, { x: 180, y, width: 300, height: 22, font });
  if (value) f.setText(value);
});
const c = form.createCheckBox("confirm");
c.addToPage(page, { x: 50, y: 480, width: 14, height: 14 });
page.drawText("I confirm the details above.", { x: 72, y: 482, size: 11, font });
form.updateFieldAppearances(font);
writeFileSync(new URL("./form-acroform.pdf", import.meta.url), await doc.save({ useObjectStreams: true }));
console.log("wrote form-acroform.pdf");
