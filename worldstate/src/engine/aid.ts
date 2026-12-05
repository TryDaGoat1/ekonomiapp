/**
 * Be andra länder om hjälp: vapen, underrättelser eller trupper (att gå med i kriget),
 * och om att få se deras arméer. Motorn avgör svaret deterministiskt från relationer,
 * avtal, fiendens styrka och hur ofta vi redan har frågat – rådgivaren visar samma bedömning.
 */
import { addNews, type ApplyResult } from "./actions";
import { addDays } from "./date";
import { getRelation, adjustMutual } from "./relations";
import { militaryStrength } from "./stats";
import { sideOf } from "./war";
import type { CountryId, War, WorldState } from "./types";

export type AidKind = "any" | "weapons" | "troops" | "intel";
export type AidGive = "troops" | "weapons" | "intel" | "none";

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const warOf = (w: WorldState, id: CountryId): War | undefined => w.wars.find((x) => sideOf(x, id) >= 0);
const foesOf = (war: War, id: CountryId) => (sideOf(war, id) === 0 ? war.defenders : war.attackers);
const defensePartners = (w: WorldState, a: CountryId, b: CountryId) =>
  w.treaties.some((t) => t.active && t.members.includes(a) && t.members.includes(b) && t.obligations.includes("mutual_defense"));
const anyTreaty = (w: WorldState, a: CountryId, b: CountryId) => w.treaties.some((t) => t.active && t.members.includes(a) && t.members.includes(b));
const askedRecently = (w: WorldState, key: string) => (w.aidAsked?.[key] ?? "") > w.date;

/** Hur villigt `helper` är att hjälpa `asker` och vad det i så fall ger. */
export function aidWillingness(w: WorldState, helper: CountryId, asker: CountryId, kind: AidKind = "any"): { score: number; give: AidGive; reason: string } {
  const h = w.countries[helper], a = w.countries[asker];
  if (!h?.alive || !a?.alive || helper === asker) return { score: 0, give: "none", reason: "not possible" };
  const war = warOf(w, asker);
  const foes = war ? foesOf(war, asker) : [];
  if (foes.includes(helper)) return { score: 0, give: "none", reason: "they are at war with us" };
  if (war && sideOf(war, helper) === sideOf(war, asker)) return { score: 100, give: "none", reason: "they already fight on our side" };
  let score = getRelation(w, helper, asker);
  const why: string[] = [];
  if (defensePartners(w, helper, asker)) { score += 15; why.push("treaty ally"); } else if (anyTreaty(w, helper, asker)) score += 5;
  if (foes.length) {
    const likesFoe = Math.max(...foes.map((f) => getRelation(w, helper, f)));
    if (likesFoe > 60) { score -= 20; why.push(`close to ${nm(w, foes[0])}`); }
    if (likesFoe < 30) { score += 8; why.push(`hostile to ${nm(w, foes[0])}`); }
  }
  if (askedRecently(w, `${asker}>${helper}`)) { score -= 15; why.push("we asked recently"); }
  if (warOf(w, helper)) { score -= 10; why.push("busy with its own war"); }
  const fearsFoe = foes.some((f) => w.countries[f]?.nuclear || militaryStrength(w.countries[f].stats, false) > militaryStrength(h.stats, false) * 1.4);
  let give: AidGive = "none";
  if (war && score >= 95 && defensePartners(w, helper, asker) && !fearsFoe && kind !== "weapons" && kind !== "intel") give = "troops";
  else if (score >= 70 && kind !== "intel") give = "weapons";
  else if (score >= 58 && kind !== "troops" && kind !== "weapons") give = "intel";
  else if (score >= 58 && kind === "weapons" && war) give = "intel";
  if (kind === "troops" && give === "none" && score >= 70) give = "weapons";
  return { score: Math.round(score), give, reason: why.join(", ") || (score >= 58 ? "good relations" : "relations are not close enough") };
}

export function requestAid(w: WorldState, from: CountryId, to: CountryId, kind: AidKind = "any"): ApplyResult {
  if (!w.countries[from]?.alive || !w.countries[to]?.alive || from === to) return { ok: false, error: "Invalid request" };
  const { give, reason } = aidWillingness(w, to, from, kind);
  (w.aidAsked ??= {})[`${from}>${to}`] = addDays(w.date, 60);
  const war = warOf(w, from);
  if (give === "none") {
    return { ok: true, effect: `${nm(w, to)} declines to help (${reason})` };
  }
  if (give === "intel") {
    for (const f of war ? foesOf(war, from) : []) (w.intel ??= {})[`${from}>${f}`] = addDays(w.date, 120);
    adjustMutual(w, from, to, 1);
    return { ok: true, effect: war ? `${nm(w, to)} shares intelligence on ${foesOf(war, from).map((f) => nm(w, f)).join(", ")} (enemy armies visible for 4 months)` : `${nm(w, to)} offers intelligence cooperation` };
  }
  if (give === "weapons") {
    for (const army of w.armies) if (army.owner === from) { army.aid = Math.min(30, (army.aid ?? 0) + (war ? 8 : 4)); army.morale = Math.min(95, army.morale + 3); }
    if (war) { war.support = { ...(war.support ?? {}), [to]: sideOf(war, from) as 0 | 1 }; }
    adjustMutual(w, from, to, 2);
    // Flera givare samma dag samlas i en nyhet.
    const same = w.news.find((n) => n.date === w.date && n.countries[0] === from && n.headline.includes(`weapons to ${nm(w, from)}`));
    const donors = [...(same ? same.countries.slice(1) : []), to];
    const names = donors.map((d) => nm(w, d));
    const who = names.length <= 2 ? names.join(" and ") : `${names.length} countries`;
    const item = { headline: `${who} send${names.length === 1 ? "s" : ""} weapons to ${nm(w, from)}`, body: `${names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0]} announced packages of arms, ammunition and equipment for the armed forces of ${nm(w, from)}.`, countries: [from, ...donors] };
    if (same) Object.assign(same, item);
    else addNews(w, { ...item, category: "conflict", importance: 2 });
    return { ok: true, effect: `${nm(w, to)} sends weapons and equipment – our armies are better equipped` };
  }
  // Trupper: landet går med i kriget på vår sida.
  const side = sideOf(war!, from) as 0 | 1;
  (side === 0 ? war!.attackers : war!.defenders).push(to);
  if (war!.support) delete war!.support[to];
  adjustMutual(w, from, to, 4);
  addNews(w, { headline: `${nm(w, to)} enters the war alongside ${nm(w, from)}`, body: `Answering a request from ${nm(w, from)}, ${nm(w, to)} has committed its armed forces to the ${war!.name}.`, countries: [to, from, ...foesOf(war!, from)], category: "conflict", importance: 3, breaking: true });
  return { ok: true, effect: `${nm(w, to)} joins the war on our side` };
}

/** Får vi se landets arméer? Kräver mycket goda relationer (eller försvarsavtal och goda relationer). */
export function intelWillingness(w: WorldState, owner: CountryId, asker: CountryId): { ok: boolean; score: number; reason: string } {
  if (owner === asker || !w.countries[owner]?.alive) return { ok: false, score: 0, reason: "not possible" };
  const war = warOf(w, asker);
  if (war && foesOf(war, asker).includes(owner)) return { ok: false, score: 0, reason: "they are our enemy – send spies instead" };
  const rel = getRelation(w, owner, asker);
  const pact = defensePartners(w, owner, asker);
  const score = rel + (pact ? 12 : 0) - (askedRecently(w, `${asker}?${owner}`) ? 15 : 0);
  return { ok: score >= 78, score: Math.round(score), reason: score >= 78 ? (pact ? "trusted ally" : "very close relations") : rel < 50 ? "they do not trust us" : "relations are not close enough" };
}

export function requestIntel(w: WorldState, from: CountryId, to: CountryId): ApplyResult {
  const v = intelWillingness(w, to, from);
  if (v.reason === "not possible") return { ok: false, error: "Invalid request" };
  (w.aidAsked ??= {})[`${from}?${to}`] = addDays(w.date, 60);
  if (!v.ok) return { ok: true, effect: `${nm(w, to)} will not share its troop positions (${v.reason})` };
  (w.intel ??= {})[`${from}>${to}`] = addDays(w.date, 365);
  return { ok: true, effect: `${nm(w, to)} shares its troop positions with us for a year` };
}
