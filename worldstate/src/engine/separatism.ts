/**
 * Självständighetsrörelser och nya stater. Stödet förändras med moderlandets stabilitet, krig och
 * utländskt stöd. Demokratier tillåter oftast folkomröstningar; auktoritära stater slår ned
 * rörelser – vilket kan leda till ensidig självständighet och krig.
 */
import { addNews, applyAll, type ApplyResult } from "./actions";
import { addDays } from "./date";
import { SEPARATISTS, PROVINCE, transferProvinces, type SeparatistInfo } from "./provinces";
import { addToMatrix, getRelation, isAtWar, setRelation } from "./relations";
import { chance, nextRandom } from "./rng";
import type { CountryState, MovementState, WorldState } from "./types";

/** Utgångsläge för stöd till självständighet (ungefärligt, 2026). */
const START_SUPPORT: Record<string, number> = {
  CAT: 44, SCO: 48, KRD: 72, QUE: 34, FLA: 28, GRL: 56, NCL: 44, PRI: 6, SML: 86, SAH: 60,
  SRP: 56, TRN: 70, BIA: 42, BGV: 85, FRO: 40,
};

export function initialMovements(): Record<string, MovementState> {
  return Object.fromEntries(SEPARATISTS.map((s) => [s.id, { status: "dormant", support: START_SUPPORT[s.id] ?? 40 } as MovementState]));
}

/** Alla rörelser: fördefinierade och de som uppstått under spelet. */
export const allMovements = (w: WorldState): SeparatistInfo[] => [...SEPARATISTS, ...(w.customMovements ?? [])];
const info = (w: WorldState, id: string) => allMovements(w).find((s) => s.id === id);
const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;

/** Moderlandet = nuvarande ägare av rörelsens provinser (kan ha bytts genom krig eller union). */
export function parentOf(w: WorldState, s: SeparatistInfo): string | null {
  const counts: Record<string, number> = {};
  for (const p of s.provinces) { const o = w.provinceOwner[p]; if (o) counts[o] = (counts[o] ?? 0) + 1; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Månatlig utveckling av alla rörelser. */
export function monthlyMovements(w: WorldState) {
  for (const s of allMovements(w)) {
    const m = w.movements[s.id];
    if (!m || m.status === "independent") continue;
    const parentId = parentOf(w, s);
    const parent = parentId ? w.countries[parentId] : null;
    if (!parent?.alive) continue;
    const war = isAtWar(w, parent.id);
    let d = (nextRandom(w) - 0.5) * 1.6;
    if (parent.stats.stability < 40) d += 0.35;
    if (parent.stats.stability > 70) d -= 0.2;
    if (parent.stats.approval < 30) d += 0.2;
    if (war) d += 0.7;
    d += (m.backers?.length ?? 0) * 0.4;
    if (m.status === "suppressed") d += 0.25; // förtryck göder missnöje på sikt
    m.support = Math.max(0, Math.min(100, m.support + d));

    if (m.status === "referendum" && m.due && m.due <= w.date) { referendum(w, s, m, parent); continue; }
    if (m.status === "suppressed" && m.due && m.due <= w.date) m.status = "dormant";
    if (m.status !== "dormant" || m.support < 50) continue;
    const p = 0.012 + (m.support - 50) / 1000 + (war ? 0.02 : 0) + (m.backers?.length ? 0.01 : 0);
    if (!chance(w, p)) continue;
    if (parent.id === w.playerId) { referendumDemand(w, s, m); continue; }
    if (parent.stats.democracy >= 68) {
      m.status = "referendum";
      m.due = addDays(w.date, 90 + Math.floor(nextRandom(w) * 120));
      addNews(w, { headline: `${s.name} to hold independence referendum`, body: `The government of ${parent.name} has agreed to a binding vote on independence for ${s.name}. Polls show ${Math.round(m.support)}% support.`, countries: [parent.id], category: "politics", importance: 2, consequences: [`Vote on ${m.due}`] });
    } else if (m.support >= 72 && (parent.stats.stability < 38 || war) && chance(w, 0.5)) {
      declareIndependence(w, s.id, true);
    } else {
      m.status = "suppressed";
      m.due = addDays(w.date, 365);
      m.support = Math.max(0, m.support - 6);
      parent.stats.stability = Math.max(0, parent.stats.stability - 3);
      addNews(w, { headline: `${parent.name} cracks down on ${s.name} independence movement`, body: `Security forces in ${s.name} arrested activists and banned a planned independence rally. Rights groups condemned the move.`, countries: [parent.id], category: "politics", importance: 2 });
    }
  }
}

/** Spelarens land: rörelsen kräver folkomröstning → ett val med alternativ. */
function referendumDemand(w: WorldState, s: SeparatistInfo, m: MovementState) {
  if (w.dilemmas.some((d) => d.status === "open" && d.id.startsWith(`dl_sep_${s.id}`))) return;
  const p = w.playerId;
  w.dilemmas.push({
    id: `dl_sep_${s.id}_${w.nextId++}`, date: w.date, status: "open", expires: addDays(w.date, 30), defaultOption: 1,
    title: `${s.name} demands an independence referendum`,
    text: `Regional leaders in ${s.name} have passed a resolution demanding a binding vote on independence. Support stands at about ${Math.round(m.support)}%. How do we respond?`,
    options: [
      { label: "Allow a referendum", hint: "Democratic legitimacy; we may lose the region", actions: [
        { type: "movement", movement: s.id, status: "referendum", days: 120 },
        { type: "stat", country: p, stat: "democracy", delta: 1 },
        { type: "news", headline: `${nm(w, p)} agrees to ${s.name} independence referendum`, body: `The vote will be held in four months.`, countries: [p], category: "politics", importance: 2 }] },
      { label: "Offer more autonomy", hint: "Costs money, lowers support for independence", actions: [
        { type: "movement", movement: s.id, support: -14, status: "suppressed", days: 540 },
        { type: "spend", country: p, pct: 0.4, label: `Autonomy package for ${s.name}` },
        { type: "news", headline: `${nm(w, p)} offers ${s.name} expanded self-government`, body: `A new autonomy package devolves taxation and policing powers to ${s.name}.`, countries: [p], category: "politics", importance: 1 }] },
      { label: "Refuse and crack down", hint: "Keeps the region for now; stability and reputation suffer", actions: [
        { type: "movement", movement: s.id, support: 6, status: "suppressed", days: 365 },
        { type: "stat", country: p, stat: "stability", delta: -5 },
        { type: "stat", country: p, stat: "democracy", delta: -4 },
        { type: "credibility", country: p, delta: -5 },
        { type: "news", headline: `${nm(w, p)} rejects ${s.name} referendum, deploys police`, body: `The central government declared the planned vote illegal.`, countries: [p], category: "politics", importance: 2 }] },
    ],
  });
}

function referendum(w: WorldState, s: SeparatistInfo, m: MovementState, parent: CountryState) {
  const pYes = 1 / (1 + Math.exp(-(m.support - 50) / 6));
  const yes = chance(w, pYes);
  const share = Math.round(Math.max(20, Math.min(90, m.support + (nextRandom(w) - 0.5) * 8)));
  if (yes) {
    declareIndependence(w, s.id, false, `${share >= 50 ? share : 51}% voted yes`);
  } else {
    m.status = "dormant"; m.due = undefined; m.support = Math.max(0, m.support - 15);
    addNews(w, { headline: `${s.name} votes to remain part of ${parent.name}`, body: `In a closely watched referendum, ${Math.min(share, 49)}% supported independence. The result settles the question for now.`, countries: [parent.id], category: "politics", importance: 2, consequences: ["Status quo maintained"] });
  }
}

/** Skapar en ny stat av rörelsens provinser. Fientlig = moderlandet vägrar och kriget börjar. */
export function declareIndependence(w: WorldState, movementId: string, hostile: boolean, detail?: string): ApplyResult {
  const s = info(w, movementId);
  const m = w.movements[movementId];
  if (!s || !m || m.status === "independent") return { ok: false, error: "Unknown or already independent movement" };
  const parentId = parentOf(w, s);
  const parent = parentId ? w.countries[parentId] : null;
  if (!parent?.alive) return { ok: false, error: "No parent state" };
  const owned = s.provinces.filter((p) => w.provinceOwner[p] === parent.id);
  if (!owned.length) return { ok: false, error: "The region is not held by its parent state" };
  if (owned.length && s.provinces.every((p) => w.provinceOwner[p] === parent.id) && Object.keys(w.provinceOwner).filter((p) => w.provinceOwner[p] === parent.id).length <= owned.length)
    return { ok: false, error: "The region is the whole country" };

  const id = w.countries[s.id] ? `${s.id}${w.nextId++}`.slice(0, 6) : s.id;
  const c: CountryState = {
    ...structuredClone(parent),
    id, name: s.name, officialName: s.name, flag: s.flag, capital: PROVINCE[owned[0]].capital || PROVINCE[owned[0]].name,
    government: parent.stats.democracy >= 60 ? "parliamentary_republic" : "transitional",
    nextElection: addDays(w.date, 365), dataQuality: "baseline", credibility: 55, notes: [`Independent from ${parent.name} (${w.date})`], alive: true,
    mapColor: 1 + Math.floor(nextRandom(w) * 9),
  };
  c.stats = { ...parent.stats, population: 0, gdp: 0, debt: Math.min(parent.stats.debt, 40), stability: hostile ? 30 : 55, approval: 70, readiness: hostile ? 55 : 30, defenseSpending: hostile ? 3 : 1.2 };
  w.countries[id] = c;
  addToMatrix(w, id, parent.id);
  transferProvinces(w, owned, id, 1);
  // Relationer: moderlandet bittert eller korrekt; omvärlden försiktig.
  setRelation(w, parent.id, id, hostile ? 8 : 42);
  setRelation(w, id, parent.id, hostile ? 10 : 50);
  for (const o of w.relationIds) if (o !== id && o !== parent.id) setRelation(w, o, id, Math.min(60, getRelation(w, o, parent.id) - (hostile ? 12 : 4)));
  for (const b of m.backers ?? []) if (w.countries[b]?.alive) { setRelation(w, id, b, 75); setRelation(w, b, id, 72); }
  m.status = "independent"; m.countryId = id;

  addNews(w, {
    headline: hostile ? `${s.name} declares independence from ${parent.name}` : `A new nation is born: ${s.name} becomes independent`,
    body: hostile
      ? `Separatist leaders in ${s.name} unilaterally declared independence. ${parent.name} called the move illegal and mobilized its armed forces.`
      : `${detail ? detail + ". " : ""}${s.name} has formally separated from ${parent.name} after a negotiated process. The new state will seek international recognition and membership of international organizations.`,
    countries: [id, parent.id], category: "politics", importance: 3, breaking: true,
    consequences: [hostile ? "War of independence likely" : "New state on the world map", `${parent.name} loses territory and population`],
  });
  if (hostile) applyAll(w, [{ type: "war_declare", attacker: parent.id, defender: id }]);
  return { ok: true, effect: `${s.name} is now independent` };
}

export const movementForCountry = (w: WorldState, parentId: string) =>
  allMovements(w).filter((s) => parentOf(w, s) === parentId && w.movements[s.id]?.status !== "independent");
