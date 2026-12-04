// Gör den statiska exporten fristående för förhandsvisning (t.ex. som artefakt under en undersökväg):
// - absoluta /_next/-sökvägar blir relativa
// - mappen _next byter namn till next (vissa värdar reserverar namn som börjar med "_")
// - filer som bara behövs för Pages Router (_buildManifest, _app, _error, 404) tas bort
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(import.meta.dirname, "../out");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
if (fs.existsSync(path.join(out, "_next"))) fs.renameSync(path.join(out, "_next"), path.join(out, "next"));
let changed = 0, removed = 0;
for (const f of walk(out)) {
  const rel = path.relative(out, f);
  if (rel.split(path.sep).some((seg) => seg.startsWith("_")) || /^404|\.txt$/.test(rel) || rel.startsWith("_not-found")) {
    fs.rmSync(f); removed++; continue;
  }
  const ext = path.extname(f);
  if (![".html", ".js", ".css"].includes(ext)) continue;
  let s = fs.readFileSync(f, "utf8");
  const before = s;
  if (ext === ".html") s = s.replaceAll("/_next/", "./next/").replaceAll("../next/", "./next/").replaceAll("..next/", "./next/");
  if (ext === ".css") s = s.replaceAll("url(/_next/static/", "url(../");
  if (ext === ".js") s = s.replace(/\.p="\/_next\/"/g, '.p=document.baseURI.replace(/[^/]*([?#].*)?$/,"")+"next/"');
  if (s !== before) { fs.writeFileSync(f, s); changed++; }
}
for (const d of walk(out).map(path.dirname)) if (fs.existsSync(d) && !fs.readdirSync(d).length) fs.rmdirSync(d);
console.log(`preview: ${changed} files rewritten, ${removed} removed`);
