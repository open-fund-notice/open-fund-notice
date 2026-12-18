#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { checkAgainstPage, checkFile, embedNotice, readTemplate, validateNotice, type Finding, type Notice } from "./index";
import { pdfText } from "./node-text";

/**
 * ofn validate <file.pdf|.xml|.json>...       check notices, exit 1 if any is invalid
 * ofn embed <notice.pdf> <data.xml|.json|template.xlsx> [-o out.pdf] [--sheet name] [--json]
 * ofn extract <notice.pdf>                      print the embedded data
 * ofn template <template.xlsx>                  print the notices a filled template holds, as JSON
 */

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const bool = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};

function print(findings: Finding[]) {
  for (const f of findings) console.log(`  ${f.level === "error" ? "✗" : f.level === "warning" ? "!" : "·"} ${f.path}: ${f.message}`);
}

async function main() {
  if (cmd === "validate") {
    let bad = 0;
    for (const file of args) {
      const bytes = new Uint8Array(readFileSync(file));
      const res = await checkFile(bytes, basename(file));
      const findings = [...res.findings];
      if (res.pdf && res.notice) findings.push(...checkAgainstPage(res.notice, await pdfText(bytes)));
      const valid = !findings.some((f) => f.level === "error");
      if (!valid) bad++;
      console.log(`${valid ? "valid  " : "INVALID"} ${file}${res.source.fileName && res.pdf ? ` (${res.source.fileName})` : ""}`);
      print(findings);
    }
    process.exit(bad ? 1 : 0);
  }
  if (cmd === "embed") {
    const out = flag("-o");
    const sheet = flag("--sheet");
    const json = bool("--json");
    const [pdfPath, dataPath] = args;
    if (!pdfPath || !dataPath) throw new Error("usage: ofn embed <notice.pdf> <data.xml|.json|template.xlsx> [-o out.pdf]");
    const pdf = new Uint8Array(readFileSync(pdfPath));
    let notice: Notice | null;
    const data = new Uint8Array(readFileSync(dataPath));
    if (/\.xlsx$/i.test(dataPath)) {
      const notices = readTemplate(data).filter((n) => (sheet ? n.sheet === sheet : !n.example));
      if (notices.length !== 1) throw new Error(`the workbook holds ${notices.length} notices; pick one with --sheet (${readTemplate(data).map((n) => n.sheet).join(", ")})`);
      print(notices[0].findings);
      const v = validateNotice(notices[0].notice);
      notice = v.notice;
      if (!v.valid) {
        print(v.findings);
        throw new Error("the sheet does not make a valid notice");
      }
    } else {
      const res = await checkFile(data, basename(dataPath));
      notice = res.notice;
      if (!notice) {
        print(res.findings);
        throw new Error("the data is not a valid notice");
      }
    }
    const pageFindings = checkAgainstPage(notice!, await pdfText(pdf));
    print(pageFindings);
    if (pageFindings.some((f) => f.level === "error")) throw new Error("the data contradicts the page; nothing written");
    const res = await embedNotice(pdf, notice!, { format: json ? "json" : "xml" });
    print(res.findings);
    const target = out ?? pdfPath.replace(/\.pdf$/i, "") + ".ofn.pdf";
    writeFileSync(target, res.bytes);
    console.log(`wrote ${target} with ${res.fileName}`);
    return;
  }
  if (cmd === "extract") {
    const res = await checkFile(new Uint8Array(readFileSync(args[0])), basename(args[0]));
    if (res.text) process.stdout.write(res.text);
    else {
      print(res.findings);
      process.exit(1);
    }
    return;
  }
  if (cmd === "template") {
    const notices = readTemplate(new Uint8Array(readFileSync(args[0])));
    console.log(JSON.stringify(notices, null, 2));
    return;
  }
  console.log(readFileSync(new URL(import.meta.url)).toString().match(/\/\*\*([\s\S]*?)\*\//)?.[1].replace(/^ \* ?/gm, "") ?? "");
  process.exit(cmd ? 1 : 0);
}

main().catch((err) => {
  console.error(`ofn: ${(err as Error).message}`);
  process.exit(2);
});
