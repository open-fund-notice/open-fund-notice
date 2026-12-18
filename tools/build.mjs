import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const common = { bundle: true, target: "es2020", logLevel: "warning", legalComments: "none" };

// Node: the library and the CLI.
await build({ ...common, entryPoints: ["src/index.ts"], outfile: "dist/ofn.mjs", format: "esm", platform: "node", external: ["pdfjs-dist"] });
await build({ ...common, entryPoints: ["src/cli.ts"], outfile: "dist/cli.mjs", format: "esm", platform: "node", external: ["pdfjs-dist"] });

// Browser: one script for the site's tool pages, pdf.js beside it.
const web = await build({ ...common, entryPoints: ["src/browser.ts"], outfile: "../site/tools/ofn-tools.js", format: "iife", platform: "browser", minify: true, external: ["*.mjs"], metafile: true });
mkdirSync("../site/tools/vendor", { recursive: true });
for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs"]) copyFileSync(`node_modules/pdfjs-dist/build/${f}`, `../site/tools/vendor/${f}`);

// Licences of everything bundled or copied for the site.
const pkgs = new Set(["pdfjs-dist"]);
for (const input of Object.keys(web.metafile.inputs)) {
  const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (m) pkgs.add(m[1]);
}
let notice = "Open Fund Notice tools (Apache-2.0) bundle the following packages.\n";
for (const name of [...pkgs].sort()) {
  const dir = `node_modules/${name}`;
  const pkg = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
  const lic = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  notice += `\n==== ${name} ${pkg.version} (${pkg.license})\n\n${lic && existsSync(`${dir}/${lic}`) ? readFileSync(`${dir}/${lic}`, "utf8").trim() : "(no licence file)"}\n`;
}
writeFileSync("../site/tools/THIRD-PARTY.txt", notice);
console.log("built dist/ and site/tools/");
