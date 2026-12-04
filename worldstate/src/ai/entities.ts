/** Identifierar länder och avtal i fritext – vanlig programmering, inga AI-anrop. */
import { ALT_NAMES } from "@/engine/scenario";
import type { WorldState } from "@/engine/types";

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
  return found.sort((a, b) => pos(a) - pos(b));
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
