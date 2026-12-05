/**
 * Stora försörjningskriser (1–3 per år, oftast 1–2): embargo, stängda sund, missväxt och chipskris.
 * Spelaren väljer: rida ut stormen (sämst), använda nödlager (köper tid) eller lägga om försörjningen
 * på kriskartan – med förhandlingar när leverantörer inte vill. Brist ger inflation, lägre tillväxt och
 * missnöje varje månad tills försörjningen är tryggad eller krisen är över.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays, daysBetween } from "./date";
import { chance, nextRandom, pick } from "./rng";
import { CHOKEPOINTS, EXPORTERS, RESOURCE_LABEL, coverage, ensureSupply, importsOf, priceIndex, route, type Resource } from "./supply";
import type { CountryId, ISODate, WorldState } from "./types";

export type CrisisKind = "embargo" | "strait" | "harvest" | "chips";
export type CrisisChoice = "ride" | "reserves" | "reroute";

export interface TalkLine { who: "us" | "them"; text: string }
export interface Crisis {
  id: string;
  kind: CrisisKind;
  /** Resurser som drabbas (ett stängt sund kan slå mot flera). */
  resources: Resource[];
  title: string;
  text: string;
  blockedCountries: CountryId[];
  blockedPoints: string[];
  /** Leverantörer som inte vill öka till oss utan förhandling. */
  reluctant: CountryId[];
  started: ISODate;
  ends: ISODate;
  status: "choice" | "active" | "resolved" | "ended";
  choice?: CrisisChoice;
  reserveUntil?: ISODate;
  /** Förhandlingar per land. */
  talks: Record<CountryId, { rounds: number; log: TalkLine[]; closedUntil?: ISODate; done?: boolean }>;
}

export const MAX_CRISES_PER_YEAR = 3;
export const MIN_DAYS_BETWEEN = 75;
/** Daglig sannolikhet: i snitt ungefär 1,5 kriser per år. */
export const DAILY_CHANCE = 1.6 / 365;

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const open = (w: WorldState) => (w.crises ?? []).filter((c) => c.status !== "ended");
export const activeCrisis = (w: WorldState) => open(w)[0];

/** Hur stor andel av vår försörjning av `r` som går genom landet/sundet. */
function exposure(w: WorldState, r: Resource, test: (from: CountryId) => boolean): number {
  return (w.supply?.[r] ?? []).filter((l) => test(l.from)).reduce((s, l) => s + l.share, 0);
}

interface Candidate { kind: CrisisKind; resources: Resource[]; blockedCountries: CountryId[]; blockedPoints: string[]; title: string; text: string; weight: number }

function candidates(w: WorldState): Candidate[] {
  ensureSupply(w);
  const out: Candidate[] = [];
  const p = w.playerId;
  const imports = importsOf(w);
  // 1) Embargo från en stor leverantör.
  for (const r of imports) for (const l of w.supply?.[r] ?? []) {
    if (l.share < 20 || !w.countries[l.from]?.alive) continue;
    const reason = pick(w, r === "oil" || r === "gas"
      ? ["a production war with other exporters", "a political dispute with importing nations", "sabotage at its main export terminal", "a decision to cut output and push prices up"]
      : ["a domestic shortage", "a political dispute with importing nations", "a ban to protect its own market"]);
    out.push({ kind: "embargo", resources: [r], blockedCountries: [l.from], blockedPoints: [],
      title: `${nm(w, l.from)} halts ${RESOURCE_LABEL[r].toLowerCase()} exports`,
      text: `${nm(w, l.from)} has stopped all ${RESOURCE_LABEL[r].toLowerCase()} exports after ${reason}. ${l.share}% of our supply came from there. World prices are surging.`, weight: l.share });
  }
  // 2) Ett sund stängs.
  const via: Record<string, Resource[]> = {};
  for (const r of imports) for (const l of w.supply?.[r] ?? []) for (const x of route(w, l.from, p, r).via) if (l.share >= 20) (via[x] ??= []).includes(r) || via[x].push(r);
  for (const [x, rs] of Object.entries(via)) {
    if (x === "cape") continue;
    const why = x === "hormuz" ? "naval clashes in the Gulf" : x === "taiwan" ? "a naval blockade around Taiwan" : x === "bab" ? "missile attacks on shipping" : x === "suez" ? "a grounded supertanker and unrest" : x === "bosphorus" ? "a military closure of the strait" : "a blockade";
    const share = Math.max(...rs.map((r) => exposure(w, r, (f) => route(w, f, p, r).via.includes(x))));
    out.push({ kind: "strait", resources: rs, blockedCountries: x === "taiwan" ? ["TWN"] : [], blockedPoints: [x],
      title: `${CHOKEPOINTS[x].name} closed to shipping`,
      text: `The ${CHOKEPOINTS[x].name} has been closed after ${why}. ${rs.map((r) => RESOURCE_LABEL[r].toLowerCase()).join(" and ")} shipments through it have stopped. Ships can only reroute where another sea lane exists.`, weight: share });
  }
  // 3) Missväxt hos stora spannmålsexportörer.
  if (imports.includes("grain")) {
    const hit = (w.supply?.grain ?? []).filter((l) => l.share >= 15).map((l) => l.from).slice(0, 2);
    if (hit.length) out.push({ kind: "harvest", resources: ["grain"], blockedCountries: hit, blockedPoints: [],
      title: `Harvest failure in ${hit.map((h) => nm(w, h)).join(" and ")}`,
      text: `Drought and heat have destroyed much of the harvest in ${hit.map((h) => nm(w, h)).join(" and ")}. Export bans are in force and bread prices are rising.`, weight: exposure(w, "grain", (f) => hit.includes(f)) });
  }
  // 4) Chipskris: brand eller jordbävning hos en stor tillverkare.
  if (imports.includes("chips")) {
    const top = [...(w.supply?.chips ?? [])].sort((a, b) => b.share - a.share)[0];
    if (top && top.share >= 20) out.push({ kind: "chips", resources: ["chips"], blockedCountries: [top.from], blockedPoints: [],
      title: `Chip production halted in ${nm(w, top.from)}`,
      text: `An earthquake and fires have shut the largest chip factories in ${nm(w, top.from)}. Car makers, hospitals and the defense industry face shortages.`, weight: top.share });
  }
  return out.filter((c) => c.weight >= 20);
}

/** Starta en kris (används av den dagliga kontrollen och i tester). */
export function startCrisis(w: WorldState, c: Candidate): Crisis {
  const r = c.resources[0];
  const others = Object.keys(EXPORTERS[r]).filter((id) => id !== w.playerId && !c.blockedCountries.includes(id) && w.countries[id]?.alive)
    .sort((a, b) => (EXPORTERS[r][b] ?? 0) - (EXPORTERS[r][a] ?? 0));
  // En eller två stora alternativa leverantörer prioriterar andra kunder – man måste förhandla.
  const reluctant = others.slice(0, 6).filter(() => nextRandom(w) < 0.45).slice(0, 2);
  const days = c.kind === "strait" ? 70 + Math.floor(nextRandom(w) * 130) : c.kind === "harvest" ? 150 + Math.floor(nextRandom(w) * 100) : 110 + Math.floor(nextRandom(w) * 190);
  const crisis: Crisis = { id: `cr_${w.nextId++}`, ...c, reluctant, started: w.date, ends: addDays(w.date, days), status: "choice", talks: {} };
  delete (crisis as unknown as Record<string, unknown>).weight;
  (w.crises ??= []).push(crisis);
  if (w.crises.length > 20) w.crises = w.crises.filter((x) => x.status !== "ended" || x.started > addDays(w.date, -800));
  // Världsmarknaden: alla importörer märker priserna.
  const acts: EngineAction[] = [];
  for (const x of Object.values(w.countries)) {
    if (!x.alive || x.id === w.playerId || !c.resources.some((rr) => !(EXPORTERS[rr][x.id] >= 1))) continue;
    acts.push({ type: "stat", country: x.id, stat: "inflation", delta: c.resources.includes("oil") || c.resources.includes("grain") ? 0.6 : 0.3 });
  }
  for (const b of c.blockedCountries) if (c.kind === "embargo") acts.push({ type: "stat", country: b, stat: "gdpGrowth", delta: -0.5 });
  applyAll(w, acts);
  const reluctantText = reluctant.length ? ` ${reluctant.map((x) => nm(w, x)).join(" and ")} refuse${reluctant.length === 1 ? "s" : ""} to sell us more for now.` : "";
  crisis.text += reluctantText;
  addNews(w, { headline: c.title, body: c.text + reluctantText, countries: [w.playerId, ...c.blockedCountries], category: "economy", importance: 3, consequences: [`Our ${c.resources.map((x) => RESOURCE_LABEL[x].toLowerCase()).join(" and ")} supply: ${c.resources.map((x) => coverage(w, x)).join("% / ")}% covered`, "World prices rise"] });
  return crisis;
}

/** Daglig: ny kris (sällan), naturligt slut och "löst"-kontroll. Returnerar en ny kris om en startade. */
export function processCrises(w: WorldState): Crisis | null {
  for (const c of open(w)) {
    if (c.ends <= w.date) {
      c.status = "ended";
      addNews(w, { headline: `${c.title.replace(/ (halts|closed|halted).*/, "")}: crisis over`, body: `The ${c.kind === "strait" ? "sea lane has reopened" : c.kind === "embargo" ? "embargo has been lifted" : "supply is recovering"}. Prices are falling back.`, countries: [w.playerId, ...c.blockedCountries], category: "economy", importance: 2 });
      continue;
    }
    if (c.status === "active" && c.resources.every((r) => coverage(w, r) >= 100)) {
      c.status = "resolved";
      addNews(w, { headline: `Supplies secured: ${c.resources.map((r) => RESOURCE_LABEL[r].toLowerCase()).join(" and ")} fully covered again`, body: "New supply routes and contracts cover our needs despite the crisis.", countries: [w.playerId], category: "economy", importance: 2 });
    }
  }
  if (open(w).length) return null;
  const last = (w.crises ?? []).at(-1);
  if (last && daysBetween(last.started, w.date) < MIN_DAYS_BETWEEN) return null;
  if (daysBetween(w.startDate, w.date) < 45) return null;
  const thisYear = (w.crises ?? []).filter((c) => c.started.slice(0, 4) === w.date.slice(0, 4)).length;
  if (thisYear >= MAX_CRISES_PER_YEAR || !chance(w, DAILY_CHANCE)) return null;
  const cands = candidates(w);
  if (!cands.length) return null;
  const total = cands.reduce((s, c) => s + c.weight, 0);
  let x = nextRandom(w) * total;
  const chosen = cands.find((c) => (x -= c.weight) <= 0) ?? cands[0];
  return startCrisis(w, chosen);
}

/** Effekterna per procentenhet brist och månad. */
const PER_POINT: Record<Resource, Partial<Record<string, number>>> = {
  oil: { inflation: 0.04, gdpGrowth: -0.03, approval: -0.05 },
  gas: { inflation: 0.03, gdpGrowth: -0.025, approval: -0.05, stability: -0.02 },
  grain: { inflation: 0.05, approval: -0.08, stability: -0.05 },
  chips: { gdpGrowth: -0.05, unemployment: 0.02, tech: -0.01 },
};

/** Hur mycket som saknas (0–100) med hänsyn till nödlager och spotmarknad. */
export function shortfall(w: WorldState, c: Crisis, r: Resource): number {
  if (c.reserveUntil && c.reserveUntil > w.date) return 0;
  const gap = Math.max(0, 100 - coverage(w, r));
  return c.choice === "ride" ? gap * 0.6 : gap; // spotmarknaden täcker en del – till ett högt pris
}

/** Uppskattade följder per månad (visas i krisrummet och dras månadsvis). */
export function monthlyImpact(w: WorldState, c: Crisis): { stat: string; delta: number }[] {
  const sum: Record<string, number> = {};
  for (const r of c.resources) {
    const gap = shortfall(w, c, r);
    for (const [k, v] of Object.entries(PER_POINT[r])) sum[k] = (sum[k] ?? 0) + gap * (v ?? 0);
    const premium = Math.max(0, priceIndex(w, r) - 100) + (c.choice === "ride" ? Math.max(0, 100 - coverage(w, r)) * 0.4 : 0);
    if (r !== "chips") sum.budgetBalance = (sum.budgetBalance ?? 0) - premium * 0.006;
  }
  return Object.entries(sum).map(([stat, delta]) => ({ stat, delta: Math.round(delta * 100) / 100 })).filter((x) => Math.abs(x.delta) >= 0.01);
}

/** Månadsvis: dra följderna av brist och höga priser. */
export function monthlyCrisisEffects(w: WorldState) {
  for (const c of open(w)) {
    if (c.status === "choice") { c.status = "active"; c.choice = "ride"; } // obesvarat val = rida ut
    const acts = monthlyImpact(w, c).map((x): EngineAction => x.stat === "budgetBalance"
      ? { type: "spend", country: w.playerId, pct: Math.min(3, -x.delta), label: `Crisis: higher ${c.resources.join("/")} import prices` }
      : { type: "stat", country: w.playerId, stat: x.stat, delta: Math.max(-4, Math.min(4, x.delta)) });
    applyAll(w, acts);
  }
}

/** Spelarens val när krisen bryter ut. */
export function chooseCrisis(w: WorldState, id: string, option: CrisisChoice): { ok: boolean; error?: string; effect?: string } {
  const c = open(w).find((x) => x.id === id);
  if (!c) return { ok: false, error: "That crisis is over" };
  if (option === "reserves") {
    if (c.reserveUntil) return { ok: false, error: "The emergency reserves are already in use" };
    c.reserveUntil = addDays(w.date, c.resources.includes("chips") ? 45 : 60);
    applyAll(w, [{ type: "spend", country: w.playerId, pct: 0.4, label: "Emergency reserves released" }]);
  }
  if (c.status === "choice") c.status = "active";
  c.choice = option === "reserves" ? c.choice ?? "reroute" : option;
  return { ok: true, effect: option === "ride" ? "We ride out the crisis on the spot market – expensive and with shortages"
    : option === "reserves" ? `Emergency ${c.resources.includes("chips") ? "industry subsidies" : "reserves"} released – no shortages until ${c.reserveUntil}`
    : "Crisis room opened: find new suppliers" };
}
