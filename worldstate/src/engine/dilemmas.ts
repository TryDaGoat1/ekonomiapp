/**
 * Beslutssituationer för spelaren: händelser i världen som kräver ett val. Varje alternativ är en
 * lista motoråtgärder (valideras som vanligt). Obesvarade val avgörs med standardalternativet.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays } from "./date";
import { occupationShare } from "./provinces";
import { getRelation, isAtWar } from "./relations";
import { BORDERS } from "./scenario";
import { chance, pick } from "./rng";
import { sideOf, warScore } from "./war";
import type { Dilemma, WorldState } from "./types";

type Option = Dilemma["options"][number];
const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const stat = (country: string, s: string, delta: number): EngineAction => ({ type: "stat", country, stat: s, delta });
const cost = (country: string, pct: number, label: string): EngineAction => ({ type: "spend", country, pct, label });
const rel = (from: string, to: string, delta: number, mutual = false): EngineAction => ({ type: "relation", from, to, delta, mutual, lasting: 0.6 });

export function openDilemma(w: WorldState, key: string, title: string, text: string, options: Option[], defaultOption = options.length - 1, days = 30) {
  if (w.dilemmas.some((d) => d.status === "open" && d.id.startsWith(`dl_${key}`))) return;
  w.dilemmas.push({ id: `dl_${key}_${w.nextId++}`, date: w.date, title, text, options, status: "open", expires: addDays(w.date, days), defaultOption });
}

/** Daglig kontroll: nya beslutssituationer och utgångna val. */
export function processDilemmas(w: WorldState) {
  for (const d of w.dilemmas) if (d.status === "open" && d.expires <= w.date) {
    resolveDilemma(w, d.id, d.defaultOption, true);
  }
  if (w.dilemmas.length > 60) w.dilemmas = w.dilemmas.filter((d) => d.status === "open" || d.date > addDays(w.date, -365));
  peaceOffers(w);
  if (w.dilemmas.some((d) => d.status === "open")) return;
  if (!chance(w, 1 / 30)) return; // ungefär en gång i månaden (öppna val blockerar nya)
  const gens = [refugees, strike, investment, espionage, armsRequest, scandal, energy, cyber, mediation, baseRequest, takeover, disasterAid, detained, asylum, summitHost, tradeOffer];
  for (let i = 0; i < 6; i++) if (pick(w, gens)(w)) return;
}

export function resolveDilemma(w: WorldState, id: string, option: number, auto = false): { ok: boolean; message: string } {
  const d = w.dilemmas.find((x) => x.id === id);
  if (!d || d.status !== "open") return { ok: false, message: "That decision is no longer pending." };
  const o = d.options[option];
  if (!o) return { ok: false, message: "Unknown option." };
  const r = applyAll(w, o.actions);
  d.status = auto ? "expired" : "resolved";
  const msg = `${auto ? "No decision was taken in time – default applied: " : ""}${o.label}.${r.effects.length ? " " + r.effects.slice(0, 4).join("; ") + "." : ""}`;
  return { ok: true, message: msg };
}

// ---------- Generatorer (returnerar true om ett val skapades) ----------

function refugees(w: WorldState): boolean {
  const p = w.playerId;
  const src = (BORDERS[p] ?? []).find((n) => w.countries[n]?.alive && (isAtWar(w, n) || w.countries[n].stats.stability < 30));
  if (!src) return false;
  openDilemma(w, "refugees", `Refugees arrive from ${nm(w, src)}`,
    `Tens of thousands of people are fleeing ${nm(w, src)} and gathering at our border. Aid agencies urge us to open the crossings.`, [
      { label: "Open the border", hint: "Humanitarian credit, short-term cost, long-term labor supply", actions: [rel(src, p, 6), stat(p, "approval", -3), cost(p, 0.3, "Open the border"), stat(p, "potentialGrowth", 0.05), { type: "credibility", country: p, delta: 3 }] },
      { label: "Accept a quota", hint: "Balanced response", actions: [rel(src, p, 2), cost(p, 0.1, "Accept a quota")] },
      { label: "Close the border", hint: "Popular at home, criticized abroad", actions: [rel(src, p, -5), stat(p, "approval", 2), { type: "credibility", country: p, delta: -2 }] },
    ], 1);
  return true;
}

function strike(w: WorldState): boolean {
  const c = w.countries[w.playerId];
  if (c.stats.inflation < 4 && c.stats.unemployment < 7) return false;
  openDilemma(w, "strike", "Nationwide general strike announced",
    `Unions are calling a general strike over ${c.stats.inflation >= 4 ? "rising living costs" : "job losses"}. Ports, rail and hospitals will be affected.`, [
      { label: "Meet their wage demands", hint: "Ends the strike; adds inflation and spending", actions: [stat(c.id, "approval", 4), stat(c.id, "inflation", 0.5), cost(c.id, 0.4, "Meet their wage demands")] },
      { label: "Negotiate a compromise", hint: "Partial settlement", actions: [stat(c.id, "approval", 1), stat(c.id, "inflation", 0.2), stat(c.id, "gdpGrowth", -0.1)] },
      { label: "Hold firm", hint: "Fiscal discipline; unrest and lost output", actions: [stat(c.id, "approval", -4), stat(c.id, "stability", -3), stat(c.id, "gdpGrowth", -0.3)] },
    ], 1);
  return true;
}

function investment(w: WorldState): boolean {
  const p = w.playerId;
  const partners = w.relationIds.filter((id) => id !== p && w.countries[id].stats.gdp > 1500 && getRelation(w, id, p) >= 50);
  if (!partners.length) return false;
  const inv = pick(w, partners);
  const a = w.countries[inv];
  const dir = a.alignment > 0.3 ? 0.03 : a.alignment < -0.3 ? -0.03 : 0;
  openDilemma(w, `invest_${inv}`, `${a.name} offers a major investment package`,
    `A consortium backed by ${a.name} proposes to build a factory complex and port terminal in our country, worth billions. Critics warn of strategic dependence.`, [
      { label: "Accept the investment", hint: "Growth and jobs; closer to their orbit", actions: [stat(p, "potentialGrowth", 0.15), stat(p, "unemployment", -0.3), rel(inv, p, 5, true), { type: "alignment", country: p, delta: dir }] },
      { label: "Accept with security screening", hint: "Smaller gains, less risk", actions: [stat(p, "potentialGrowth", 0.07), rel(inv, p, 1)] },
      { label: "Decline", hint: "Keeps independence; they take offense", actions: [rel(inv, p, -4)] },
    ], 1);
  return true;
}

function espionage(w: WorldState): boolean {
  const p = w.playerId;
  const foes = w.relationIds.filter((id) => id !== p && getRelation(w, p, id) < 35 && w.countries[id].stats.gdp > 100);
  if (!foes.length) return false;
  const f = pick(w, foes);
  openDilemma(w, `spy_${f}`, `Spy ring linked to ${nm(w, f)} uncovered`,
    `Our security service has arrested several people suspected of spying for ${nm(w, f)} on defense research. The media is demanding a response.`, [
      { label: "Expel their diplomats", hint: "Strong signal; relations worsen", actions: [rel(f, p, -8), rel(p, f, -4), stat(p, "approval", 2), { type: "news", headline: `${nm(w, p)} expels ${nm(w, f)} diplomats over espionage`, body: `The expulsions follow the arrest of a suspected spy ring.`, countries: [p, f], category: "diplomacy", importance: 2 }] },
      { label: "Lodge a formal protest", hint: "Measured response", actions: [rel(f, p, -2)] },
      { label: "Handle it quietly", hint: "Avoids escalation; looks weak", actions: [stat(p, "approval", -2)] },
    ], 1);
  return true;
}

function armsRequest(w: WorldState): boolean {
  const p = w.playerId;
  const war = w.wars.find((x) => sideOf(x, p) < 0 && [...x.attackers, ...x.defenders].some((m) => getRelation(w, p, m) >= 60) && !x.support?.[p]);
  if (!war) return false;
  const friend = [...war.defenders, ...war.attackers].find((m) => getRelation(w, p, m) >= 60)!;
  const enemy = sideOf(war, friend) === 0 ? war.defenders[0] : war.attackers[0];
  openDilemma(w, `arms_${war.id}`, `${nm(w, friend)} asks for weapons`,
    `${nm(w, friend)} is fighting ${nm(w, enemy)} and has formally requested air defense systems, artillery ammunition and financial support from us.`, [
      { label: "Send weapons and money", hint: "Strengthens them at the front; angers their enemy", actions: [{ type: "war_support", country: p, supports: friend, active: true }, rel(friend, p, 10), rel(enemy, p, -12), cost(p, 0.5, "Send weapons and money"), stat(p, "readiness", -2)] },
      { label: "Humanitarian aid only", hint: "Goodwill without escalation", actions: [rel(friend, p, 3), cost(p, 0.1, "Humanitarian aid only")] },
      { label: "Stay out of it", hint: "No risk; they will remember", actions: [rel(friend, p, -6)] },
    ], 1);
  return true;
}

function scandal(w: WorldState): boolean {
  const c = w.countries[w.playerId];
  if (c.stats.corruption < 30 && !chance(w, 0.3)) return false;
  openDilemma(w, "scandal", "Corruption scandal engulfs a senior minister",
    `Leaked documents suggest a cabinet minister steered public contracts to a company owned by relatives. The opposition demands a resignation.`, [
      { label: "Fire the minister and order an inquiry", hint: "Short-term turmoil, restores trust", actions: [stat(c.id, "approval", 3), stat(c.id, "stability", -1), stat(c.id, "corruption", -2)] },
      { label: "Defend the minister", hint: "Keeps the coalition together; trust erodes", actions: [stat(c.id, "approval", -5), stat(c.id, "corruption", 1)] },
    ], 1);
  return true;
}

function energy(w: WorldState): boolean {
  const c = w.countries[w.playerId];
  if (c.stats.energySecurity > 60) return false;
  openDilemma(w, "energy", "Energy prices spike",
    `Electricity and fuel prices have jumped by a third after supply disruptions abroad. Households and industry are calling for help.`, [
      { label: "Subsidize energy bills", hint: "Popular but expensive", actions: [stat(c.id, "approval", 3), cost(c.id, 1, "Subsidize energy bills"), stat(c.id, "inflation", -0.3)] },
      { label: "Fast-track domestic energy", hint: "Investment for long-term security", actions: [cost(c.id, 0.6, "Fast-track domestic energy"), { type: "schedule", days: 540, title: "New energy capacity online", actions: [stat(c.id, "energySecurity", 10)] }] },
      { label: "Let the market adjust", hint: "No cost; inflation and anger", actions: [stat(c.id, "approval", -4), stat(c.id, "inflation", 0.8)] },
    ], 2);
  return true;
}

function cyber(w: WorldState): boolean {
  const p = w.playerId;
  const foes = w.relationIds.filter((id) => id !== p && getRelation(w, id, p) < 30 && w.countries[id].stats.tech > 55);
  if (!foes.length) return false;
  const f = pick(w, foes);
  openDilemma(w, `cyber_${f}`, `Major cyberattack traced to ${nm(w, f)}`,
    `Hackers disrupted our payment systems and a regional power grid for two days. Intelligence agencies attribute the attack to groups tied to ${nm(w, f)}.`, [
      { label: "Retaliate in kind", hint: "Deterrence; risk of escalation", actions: [rel(f, p, -6, true), stat(p, "approval", 2), stat(f, "stability", -1)] },
      { label: "Impose sanctions", hint: "Economic pressure", actions: [{ type: "sanction", from: p, to: f, active: true }, rel(f, p, -5)] },
      { label: "Invest in cyber defense", hint: "Costs money, reduces future damage", actions: [cost(p, 0.2, "Invest in cyber defense"), stat(p, "tech", 1), stat(p, "stability", -1)] },
    ], 2);
  return true;
}

/** Fienden erbjuder fred när den förlorar eller är utmattad (spelarens krig). */
function peaceOffers(w: WorldState) {
  const p = w.playerId;
  for (const war of w.wars) {
    const side = sideOf(war, p);
    if (side < 0) continue;
    const enemy = side === 0 ? war.defenders[0] : war.attackers[0];
    if (!enemy || w.dilemmas.some((d) => d.status === "open" && d.id.startsWith(`dl_peace_${war.id}`))) continue;
    const score = warScore(w, war) * (side === 0 ? 1 : -1); // positivt = vi vinner
    const exE = war.exhaustion?.[1 - side] ?? 0;
    const losing = occupationShare(w, enemy) > 0.25 || exE > 70;
    const winning = occupationShare(w, p) > 0.2 && score < -10;
    const recent = w.dilemmas.some((d) => d.id.startsWith(`dl_peace_${war.id}`) && d.date > addDays(w.date, -90));
    if (recent || !(losing || winning) || !chance(w, 0.03)) continue;
    const keep = score > 0 ? "We keep the territory we hold." : score < 0 ? `${nm(w, enemy)} keeps the territory it holds.` : "Both sides return to pre-war borders.";
    openDilemma(w, `peace_${war.id}`, `${nm(w, enemy)} proposes a ceasefire`,
      `Through intermediaries, ${nm(w, enemy)} offers to end the ${war.name}. War score: ${score > 0 ? "+" : ""}${score} (${score > 0 ? "in our favor" : score < 0 ? "against us" : "even"}). ${keep}`, [
        { label: "Accept peace", hint: "Ends the war; current front line becomes the border", actions: [{ type: "war_end", a: p, b: enemy }, { type: "stat", country: p, stat: "approval", delta: 4 }] },
        { label: "Fight on", hint: "Seek a better outcome; exhaustion grows", actions: [] },
      ], 1, 20);
    addNews(w, { headline: `${nm(w, enemy)} signals readiness for ceasefire talks`, body: `Diplomats say ${nm(w, enemy)} has offered to end hostilities with ${nm(w, p)}.`, countries: [enemy, p], category: "conflict", importance: 2 });
  }
}

// ---------- Förfrågningar från andra länder (v0.7) ----------

const alive = (w: WorldState, id: string) => !!w.countries[id]?.alive && id !== w.playerId;
const friends = (w: WorldState, min: number) => w.relationIds.filter((id) => alive(w, id) && getRelation(w, id, w.playerId) >= min && !isAtWar(w, id, w.playerId));

function mediation(w: WorldState): boolean {
  const p = w.playerId;
  const war = w.wars.find((x) => sideOf(x, p) < 0 && getRelation(w, x.attackers[0], p) >= 40 && getRelation(w, x.defenders[0], p) >= 40);
  if (!war) return false;
  const a = war.attackers[0], b = war.defenders[0];
  openDilemma(w, `mediate_${war.id}`, `Both sides ask us to mediate`,
    `${nm(w, a)} and ${nm(w, b)} have each signalled that they would accept us as a neutral mediator in the ${war.name}. Hosting talks raises our profile but ties us to the outcome.`, [
      { label: "Host peace talks", hint: "Prestige and goodwill; costs if the talks fail", actions: [rel(a, p, 3), rel(b, p, 3), { type: "credibility", country: p, delta: 4 }, cost(p, 0.06, "Host peace talks")] },
      { label: "Decline politely", hint: "No risk, no gain", actions: [] },
    ], 1, 20);
  return true;
}

function baseRequest(w: WorldState): boolean {
  const p = w.playerId;
  const ally = friends(w, 68).find((id) => w.countries[id].stats.gdp > 1500 && w.treaties.some((t) => t.active && t.members.includes(id) && t.members.includes(p)));
  if (!ally) return false;
  const rival = w.relationIds.find((id) => alive(w, id) && getRelation(w, id, ally) < 25 && (BORDERS[p] ?? []).includes(id));
  openDilemma(w, "base", `${nm(w, ally)} wants a military base on our soil`,
    `${nm(w, ally)} proposes stationing aircraft and a few thousand troops with us, paying rent and sharing intelligence.${rival ? ` ${nm(w, rival)} has warned that it would see this as a threat.` : ""}`, [
      { label: "Accept the base", hint: "Safer and closer ties; some protests at home", actions: [rel(ally, p, 8), stat(p, "readiness", 4), stat(p, "approval", -2), stat(p, "budgetBalance", 0.05), ...(rival ? [rel(rival, p, -8)] : [])] },
      { label: "Only joint exercises", hint: "A middle way", actions: [rel(ally, p, 2), stat(p, "readiness", 1)] },
      { label: "Refuse", hint: "Keeps our independence; they are disappointed", actions: [rel(ally, p, -5), ...(rival ? [rel(rival, p, 3)] : [])] },
    ], 1);
  return true;
}

function takeover(w: WorldState): boolean {
  const p = w.playerId;
  const buyer = pick(w, w.relationIds.filter((id) => alive(w, id) && w.countries[id].stats.gdp > 2000 && w.countries[id].stats.democracy < 50));
  if (!buyer) return false;
  const asset = pick(w, ["our largest container port", "a national telecom operator", "the main electricity grid company", "a leading chip designer"]);
  openDilemma(w, "takeover", `${nm(w, buyer)} bids for ${asset}`,
    `A state-backed company from ${nm(w, buyer)} has offered a generous price for ${asset}. Security services warn of foreign control over critical infrastructure.`, [
      { label: "Approve the sale", hint: "Investment and growth; security risk", actions: [rel(buyer, p, 6), stat(p, "gdpGrowth", 0.2), stat(p, "energySecurity", -3), { type: "credibility", country: p, delta: -1 }] },
      { label: "Approve with conditions", hint: "Smaller deal, smaller risk", actions: [rel(buyer, p, 2), stat(p, "gdpGrowth", 0.08)] },
      { label: "Block the deal", hint: "Secure, but they are offended", actions: [rel(buyer, p, -6)] },
    ], 2);
  return true;
}

function disasterAid(w: WorldState): boolean {
  const p = w.playerId;
  const hit = w.news.find((n) => n.category === "disaster" && n.date > addDays(w.date, -10) && n.countries.length && alive(w, n.countries[0]) && !n.countries.includes(p));
  if (!hit) return false;
  const c = hit.countries[0];
  openDilemma(w, `aid_${c}`, `${nm(w, c)} appeals for disaster relief`,
    `After the disaster ("${hit.headline}"), the government of ${nm(w, c)} has asked friendly nations for rescue teams, tents and money.`, [
      { label: "Send rescue teams and money", hint: "Strong goodwill; small cost", actions: [rel(c, p, 8), cost(p, 0.1, "Send rescue teams and money"), { type: "credibility", country: p, delta: 2 }] },
      { label: "Send a token donation", hint: "Some goodwill", actions: [rel(c, p, 2)] },
      { label: "Do nothing", hint: "They notice", actions: [rel(c, p, -2)] },
    ], 1, 15);
  return true;
}

function detained(w: WorldState): boolean {
  const p = w.playerId;
  const c = pick(w, w.relationIds.filter((id) => alive(w, id) && getRelation(w, id, p) < 40 && w.countries[id].stats.democracy < 40));
  if (!c) return false;
  openDilemma(w, "detained", `Our citizen detained in ${nm(w, c)}`,
    `A journalist from our country has been arrested in ${nm(w, c)} on espionage charges. The family and media demand action; ${nm(w, c)} hints at an exchange.`, [
      { label: "Negotiate quietly", hint: "Likely release; looks weak to some", actions: [rel(c, p, 1), stat(p, "approval", 1)] },
      { label: "Protest publicly and sanction officials", hint: "Popular at home; relations worsen", actions: [rel(c, p, -8, true), stat(p, "approval", 3)] },
      { label: "Offer a prisoner exchange", hint: "Quick release; encourages more arrests", actions: [rel(c, p, 4), stat(p, "approval", 2), { type: "credibility", country: p, delta: -2 }] },
    ], 0);
  return true;
}

function asylum(w: WorldState): boolean {
  const p = w.playerId;
  const c = pick(w, w.relationIds.filter((id) => alive(w, id) && w.countries[id].stats.democracy < 35 && w.countries[id].stats.gdp > 300));
  if (!c) return false;
  openDilemma(w, "asylum", `Opposition leader from ${nm(w, c)} seeks asylum`,
    `A prominent opposition figure from ${nm(w, c)} has fled and asked for asylum in our embassy. ${nm(w, c)} demands that we hand them over.`, [
      { label: "Grant asylum", hint: "Principled; they retaliate", actions: [rel(c, p, -10), { type: "credibility", country: p, delta: 3 }, stat(p, "approval", 2)] },
      { label: "Help them travel on to a third country", hint: "A quiet compromise", actions: [rel(c, p, -3)] },
      { label: "Hand them over", hint: "Good with them; damages our reputation", actions: [rel(c, p, 6), { type: "credibility", country: p, delta: -5 }, stat(p, "approval", -4)] },
    ], 1);
  return true;
}

function summitHost(w: WorldState): boolean {
  const p = w.playerId;
  if (w.countries[p].stats.stability < 40) return false;
  openDilemma(w, "summit", "Invitation to host an international summit",
    "Several governments propose that we host next year's summit on trade and security. It is a chance to shape the agenda, but security and logistics are expensive.", [
      { label: "Host the summit", hint: "Prestige and better relations; costs money", actions: [...friends(w, 50).slice(0, 6).map((id) => rel(id, p, 3)), { type: "credibility", country: p, delta: 3 }, cost(p, 0.2, "Host the summit"), stat(p, "approval", 2)] },
      { label: "Decline", hint: "Saves money", actions: [] },
    ], 1, 20);
  return true;
}

function tradeOffer(w: WorldState): boolean {
  const p = w.playerId;
  const c = pick(w, friends(w, 50).filter((id) => w.countries[id].stats.gdp > 400 && !w.treaties.some((t) => t.active && (t.type === "economic" || t.type === "integration") && t.members.includes(id) && t.members.includes(p))));
  if (!c) return false;
  openDilemma(w, `trade_${c}`, `${nm(w, c)} proposes a trade partnership`,
    `${nm(w, c)} offers to cut tariffs on our exports in exchange for access for its farmers and car makers. Our producers are divided.`, [
      { label: "Accept", hint: "Growth and closer ties; some sectors lose", actions: [rel(c, p, 5, true), stat(p, "gdpGrowth", 0.25), stat(p, "tradeOpenness", 2), stat(p, "approval", -1)] },
      { label: "Ask for better terms", hint: "Smaller gain, keeps talks alive", actions: [rel(c, p, 1), stat(p, "gdpGrowth", 0.08)] },
      { label: "Reject", hint: "Protects domestic industry", actions: [rel(c, p, -3), stat(p, "approval", 1)] },
    ], 1);
  return true;
}
