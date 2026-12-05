/** Identifierar länder och avtal i fritext – vanlig programmering, inga AI-anrop. */
import { ALT_NAMES } from "@/engine/scenario";
import type { WorldState } from "@/engine/types";
import { editDistance } from "./normalize";

const ALIASES: Record<string, string> = {
  US: "USA", USA: "USA", America: "USA", "United States": "USA", Americans: "USA", Washington: "USA",
  UK: "GBR", Britain: "GBR", "Great Britain": "GBR", England: "GBR", British: "GBR", London: "GBR",
  UAE: "ARE", Emirates: "ARE", DRC: "COD", PRC: "CHN", Beijing: "CHN", Chinese: "CHN", Moscow: "RUS", Kremlin: "RUS",
  Russian: "RUS", "South Korea": "KOR", ROK: "KOR", Korea: "KOR", "North Korea": "PRK", DPRK: "PRK", Pyongyang: "PRK",
  KSA: "SAU", Saudi: "SAU", Holland: "NLD", Dutch: "NLD", German: "DEU", French: "FRA", Swedish: "SWE", Norwegian: "NOR",
  Danish: "DNK", Finnish: "FIN", Ukrainian: "UKR", Kyiv: "UKR", Israeli: "ISR", Iranian: "IRN", Tehran: "IRN",
  Turkey: "TUR", Turkish: "TUR", Indian: "IND", Japanese: "JPN", Tokyo: "JPN", Taiwanese: "TWN", Polish: "POL",
  Italian: "ITA", Spanish: "ESP", Brazilian: "BRA", Mexican: "MEX", Canadian: "CAN", Australian: "AUS", Vatican: "VAT",
  "Czech Republic": "CZE", Czechia: "CZE", "Ivory Coast": "CIV", Burma: "MMR", Palestine: "PSE", Kosovo: "UNK",
  Belarusian: "BLR", Georgian: "GEO", Hungarian: "HUN", Czech: "CZE", Romanian: "ROU", Greek: "GRC", Austrian: "AUT", Swiss: "CHE",
  Egyptian: "EGY", Syrian: "SYR", Iraqi: "IRQ", Pakistani: "PAK", Afghan: "AFG", Estonian: "EST", Latvian: "LVA", Lithuanian: "LTU",
  Portuguese: "PRT", Irish: "IRL", Belgian: "BEL", Argentine: "ARG", Argentinian: "ARG", Chilean: "CHL", Venezuelan: "VEN", Cuban: "CUB",
  Vietnamese: "VNM", Thai: "THA", Indonesian: "IDN", Filipino: "PHL", Mongolian: "MNG", Kazakh: "KAZ", Serbian: "SRB", Croatian: "HRV",
  Bulgarian: "BGR", Moldovan: "MDA", Armenian: "ARM", Azerbaijani: "AZE", Nigerian: "NGA", Ethiopian: "ETH", Kenyan: "KEN",
  Yemeni: "YEM", Libyan: "LBY", Algerian: "DZA", Moroccan: "MAR", Sudanese: "SDN", Somali: "SOM", Icelandic: "ISL",
  "North Korean": "PRK", "South Korean": "KOR", "South African": "ZAF", "New Zealand": "NZL", Kiwi: "NZL", Slovak: "SVK", Slovenian: "SVN",
  // Svenska namn och adjektiv
  ryska: "RUS", ryssarna: "RUS", ryssen: "RUS", finska: "FIN", norska: "NOR", danska: "DNK", tyska: "DEU", franska: "FRA", polska: "POL", ukrainska: "UKR", kinesiska: "CHN", amerikanska: "USA", svenska: "SWE",
  Ryssland: "RUS", Kanada: "CAN", Tyskland: "DEU", Frankrike: "FRA", Norge: "NOR", Danmark: "DNK", Kina: "CHN", Sverige: "SWE",
  Storbritannien: "GBR", Spanien: "ESP", Italien: "ITA", Polen: "POL", Nederländerna: "NLD", Belgien: "BEL", Schweiz: "CHE",
  Österrike: "AUT", Grekland: "GRC", Turkiet: "TUR", Ungern: "HUN", Tjeckien: "CZE", Rumänien: "ROU", Estland: "EST", Lettland: "LVA",
  Litauen: "LTU", Vitryssland: "BLR", Belarus: "BLR", Sydkorea: "KOR", Nordkorea: "PRK", Indien: "IND", Brasilien: "BRA", Mexiko: "MEX",
  Sydafrika: "ZAF", Egypten: "EGY", Saudiarabien: "SAU", Irak: "IRQ", Syrien: "SYR", Libanon: "LBN", Marocko: "MAR", Algeriet: "DZA",
  Australien: "AUS", "Nya Zeeland": "NZL", Island: "ISL", Irland: "IRL", Kroatien: "HRV", Serbien: "SRB", Bulgarien: "BGR",
  Ukraina: "UKR", Georgien: "GEO", Armenien: "ARM", Azerbajdzjan: "AZE", Kazakstan: "KAZ", Mongoliet: "MNG", Vietnam: "VNM",
  Indonesien: "IDN", Filippinerna: "PHL", Thailand: "THA", Argentina: "ARG", Colombia: "COL", Kuba: "CUB", Etiopien: "ETH",
};

interface Entry { re: RegExp; id: string; len: number }
let cache: { key: string; entries: Entry[] } | null = null;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function entries(w: WorldState): Entry[] {
  const key = Object.values(w.countries).filter((c) => c.alive).map((c) => c.id + c.name).join();
  if (cache?.key === key) return cache.entries;
  const list: Entry[] = [];
  const add = (name: string, id: string) => {
    if (!w.countries[id]?.alive) return;
    const short = name.length <= 4 && name === name.toUpperCase();
    list.push({ re: new RegExp(`(^|[^\\p{L}])${esc(name)}(?=$|[^\\p{L}])`, short ? "u" : "iu"), id, len: name.length });
  };
  for (const c of Object.values(w.countries)) {
    if (!c.alive) continue;
    add(c.name, c.id); add(c.officialName, c.id);
    for (const n of ALT_NAMES[c.id] ?? []) if (n.length > 3) add(n, c.id);
  }
  for (const [n, id] of Object.entries(ALIASES)) add(n, id);
  list.sort((a, b) => b.len - a.len);
  cache = { key, entries: list };
  return list;
}

export function findCountries(w: WorldState, text: string): string[] {
  let rest = " " + text + " ";
  const found: string[] = [];
  for (const e of entries(w)) {
    const m = rest.match(e.re);
    if (!m) continue;
    if (!found.includes(e.id)) found.push(e.id);
    rest = rest.replace(e.re, "$1 ");
  }
  // Ordning efter förekomst i texten.
  const pos = (id: string) => {
    const c = w.countries[id];
    const i = text.toLowerCase().indexOf(c.name.toLowerCase());
    return i < 0 ? 999 : i;
  };
  if (!found.length) return fuzzyCountries(w, text);
  return found.sort((a, b) => pos(a) - pos(b));
}

/** Stavfelstolerant reserv: jämför ord och ordpar mot landsnamn ("Canda" → Kanada). */
function fuzzyCountries(w: WorldState, text: string): string[] {
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter((x) => x.length >= 4);
  const grams = [...words, ...words.slice(1).map((x, i) => `${words[i]} ${x}`)];
  const names: [string, string][] = [];
  for (const c of Object.values(w.countries)) if (c.alive) { names.push([c.name.toLowerCase(), c.id]); for (const n of ALT_NAMES[c.id] ?? []) if (n.length > 4) names.push([n.toLowerCase(), c.id]); }
  for (const [n, id] of Object.entries(ALIASES)) if (n.length > 4 && w.countries[id]?.alive) names.push([n.toLowerCase(), id]);
  const out: string[] = [];
  for (const g of grams) {
    const max = g.length <= 5 ? 1 : 2;
    let best: string | null = null, bd = max + 1;
    for (const [n, id] of names) { const d = editDistance(g, n, max); if (d < bd) { bd = d; best = id; } }
    if (best && !out.includes(best)) out.push(best);
  }
  return out;
}

export function findTreaties(w: WorldState, text: string): string[] {
  const low = text.toLowerCase();
  const res: string[] = [];
  for (const t of w.treaties) {
    if (!t.active) continue;
    const shortRe = new RegExp(`(^|\\W)${esc(t.short)}(?=$|\\W)`, t.short.length <= 5 ? "" : "i");
    if (shortRe.test(text) || low.includes(t.name.toLowerCase())) res.push(t.id);
  }
  if (/\beuropean union\b/i.test(text) && !res.includes("eu")) res.push("eu");
  return res;
}
