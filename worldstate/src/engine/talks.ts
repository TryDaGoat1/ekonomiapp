/**
 * Förhandlingar med ett land under en försörjningskris. Spelaren skriver fritt (svenska eller engelska)
 * eller klickar på förslag; texten tolkas till ett erbjudande. Landet värderar erbjudandet efter sina
 * behov (fattigt land vill ha pengar, sanktionerat land vill få sanktionerna hävda, rikt land vill ha
 * långa kontrakt och politiskt stöd) och svarar – ja, motbud eller nej. Deterministiskt, utan extern AI.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import type { Crisis } from "./crises";
import { addDays } from "./date";
import { getRelation, hasSanction } from "./relations";
import { gdpPerCapita } from "./stats";
import { EXPORTERS, RESOURCE_LABEL, dealUntil, isExporter, supplier, type Resource } from "./supply";
import type { CountryId, WorldState } from "./types";

export type Good = "grain" | "weapons" | "tech" | "goods";
export interface Offer {
  /** Pristillägg i procent. */
  premium?: number;
  /** Kontraktslängd i år. */
  years?: number;
  /** Investering i deras industri, miljarder dollar. */
  invest?: number;
  liftSanctions?: boolean;
  support?: boolean;
  sell?: Good;
  /** Förhandlingsrätt/tillträde (fiske, hamnar, handelssamtal). */
  rights?: boolean;
  /** Vi ber om mer volym (procentenheter av vårt behov). */
  more?: number;
}

const num = (s: string) => parseFloat(s.replace(",", "."));

/** Tolka fri text till ett erbjudande. */
export function parseOffer(text: string): Offer {
  const t = ` ${text.toLowerCase()} `;
  const o: Offer = {};
  const pct = t.match(/(\d+(?:[.,]\d+)?)\s*(%|procent|percent)/);
  const moreVol = /(more|mer|extra|öka|increase|additional|ytterligare)\s.{0,20}(oil|olja|oljan|gas|gasen|grain|spannmål|vete|chips|halvledare|volume|volym|leverans|deliver|supply)/.test(t);
  if (moreVol) o.more = pct && /more|mer|extra|öka|increase/.test(t.slice(Math.max(0, t.indexOf(pct[0]) - 25), t.indexOf(pct[0]) + 30)) && !/(price|pris|pay|betala|money|pengar)/.test(t) ? Math.min(50, num(pct[1])) : 10;
  if (pct && !(o.more && o.more === Math.min(50, num(pct[1])))) o.premium = Math.min(60, num(pct[1]));
  else if (/(more money|pay more|higher price|better price|mer pengar|betala mer|högre pris|bättre pris|extra pay|premium|mer betalt|bra betalt)/.test(t)) o.premium = 15;
  const yrs = t.match(/(\d+)\s*(-\s*)?(years?|år|års|årigt|year)/);
  if (yrs) o.years = Math.min(10, Math.max(1, parseInt(yrs[1], 10)));
  else if (/(long[- ]term|långsiktig|långt kontrakt|contract|kontrakt|avtal på lång)/.test(t)) o.years = 5;
  if (/(invest|investera|investering|build|bygga|infrastructure|infrastruktur)/.test(t)) {
    const bn = t.match(/(\d+(?:[.,]\d+)?)\s*(billion|bn|miljard|mdr|b\b)/);
    o.invest = bn ? Math.min(50, num(bn[1])) : 2;
  }
  if (/(lift|remove|ease|end|drop|häv|häva|ta bort|lätta|upphäv|avsluta).{0,25}(sanction|sanktion)/.test(t)) o.liftSanctions = true;
  if (/(support|stöd|back you|backa|vote|rösta|recogni|erkänn|ally|allierad|diplomat)/.test(t)) o.support = true;
  if (/(weapon|vapen|arms|jaktplan|fighter|air defen|luftvärn)/.test(t)) o.sell = "weapons";
  else if (/(grain|wheat|vete|spannmål|mat\b|food|livsmedel)/.test(t) && !/more (grain|wheat)/.test(t)) o.sell = "grain";
  else if (/(technolog|teknik|chips|semiconductor|halvledare|know-how|kunskap)/.test(t) && !moreVol) o.sell = "tech";
  else if (/(iron|järn|steel|stål|timber|trä|machines|maskiner|cars|bilar|goods|varor|fish|fisk|sell you|sälja)/.test(t)) o.sell = "goods";
  if (/(right|rättighet|förhandla|negotiat|fishing|fiske|port|hamn|access|tillträde|tillgång|trade talks|handelssamtal)/.test(t)) o.rights = true;
  return o;
}

export const offerEmpty = (o: Offer) => !o.premium && !o.years && !o.invest && !o.liftSanctions && !o.support && !o.sell && !o.rights && !o.more;

/** Kort beskrivning av erbjudandet (för loggen och bekräftelser). */
export function describeOffer(o: Offer, r: Resource): string {
  const parts: string[] = [];
  if (o.premium) parts.push(`${o.premium}% higher price`);
  if (o.years) parts.push(`a ${o.years}-year contract`);
  if (o.invest) parts.push(`$${o.invest} bn of investment`);
  if (o.liftSanctions) parts.push("lifting our sanctions");
  if (o.support) parts.push("political support");
  if (o.sell) parts.push(o.sell === "weapons" ? "arms sales" : o.sell === "tech" ? "technology cooperation" : o.sell === "grain" ? "grain deliveries" : "more trade in our goods");
  if (o.rights) parts.push("negotiation and access rights");
  if (o.more) parts.push(`asking for ${o.more}% more ${RESOURCE_LABEL[r].toLowerCase()}`);
  return parts.join(", ");
}

interface Profile { poor: boolean; sanctionedByUs: boolean; rich: boolean; wantsWeapons: boolean; wantsTech: boolean; importsGrain: boolean }
function profile(w: WorldState, us: CountryId, them: CountryId): Profile {
  const T = w.countries[them], U = w.countries[us];
  const pc = gdpPerCapita(T.stats);
  return {
    poor: pc < 9000 || T.stats.debt > 90 || T.stats.gdpGrowth < 0,
    sanctionedByUs: hasSanction(w, us, them),
    rich: pc > 25000,
    wantsWeapons: T.stats.democracy < 55 || T.stats.readiness < 40,
    wantsTech: U.stats.tech > T.stats.tech + 8,
    importsGrain: !isExporter(them, "grain"),
  };
}

/** Hur mycket landet kräver för ett avtal (högre = svårare). */
export function reluctance(w: WorldState, us: CountryId, them: CountryId, r: Resource, crisis: Crisis | undefined, more = 0): number {
  const rel = getRelation(w, them, us);
  let R = 62 - rel * 0.6 + Math.abs(w.countries[them].alignment - w.countries[us].alignment) * 12;
  if (crisis?.reluctant.includes(them)) R += 15;
  if (hasSanction(w, us, them)) R += 25;
  if (crisis?.kind === "embargo" && crisis.blockedCountries.includes(them)) R += 30; // be dem undanta oss från embargot
  R += (more / 10) * 10;
  return Math.max(8, Math.round(R));
}

/** Värdet av erbjudandet för dem. */
export function offerValue(w: WorldState, us: CountryId, them: CountryId, o: Offer): number {
  const p = profile(w, us, them);
  let v = 0;
  if (o.premium) v += o.premium * (p.poor ? 1.3 : 0.9);
  if (o.years) v += Math.min(10, o.years) * (p.rich ? 4 : 3);
  if (o.invest) v += Math.min(o.invest, 20) * (p.poor ? 6 : 2);
  if (o.liftSanctions && p.sanctionedByUs) v += 35;
  if (o.support) v += p.rich ? 12 : 8;
  if (o.sell === "weapons") v += p.wantsWeapons ? 14 : 4;
  if (o.sell === "tech") v += p.wantsTech ? 12 : 3;
  if (o.sell === "grain") v += p.importsGrain ? 12 : 2;
  if (o.sell === "goods") v += 6;
  if (o.rights) v += 6;
  return Math.round(v);
}

/** Vad landet helst vill ha (för motbuden). */
export function topDesire(w: WorldState, us: CountryId, them: CountryId): string {
  const p = profile(w, us, them);
  if (p.sanctionedByUs) return "an end to our sanctions";
  if (p.poor) return "money – a higher price or investment in their industry";
  if (p.rich) return "a long-term contract and political support";
  if (p.wantsWeapons) return "access to our weapons";
  if (p.wantsTech) return "technology cooperation";
  return "a better price and a longer contract";
}

/** Vad erbjudandet kostar oss (åtgärder som dras när avtalet sluts). */
function ourCosts(w: WorldState, us: CountryId, them: CountryId, o: Offer): EngineAction[] {
  const U = w.countries[us];
  const acts: EngineAction[] = [];
  if (o.invest) acts.push({ type: "spend", country: us, pct: Math.min(6, (o.invest / Math.max(1, U.stats.gdp)) * 100), label: `Investment in ${w.countries[them].name}` });
  if (o.liftSanctions && hasSanction(w, us, them)) acts.push({ type: "sanction", from: us, to: them, active: false });
  if (o.sell === "weapons") acts.push({ type: "stat", country: us, stat: "readiness", delta: -1 });
  if (o.support) for (const id of w.relationIds) if (id !== them && id !== us && getRelation(w, id, them) < 25 && getRelation(w, id, us) > 50) acts.push({ type: "relation", from: id, to: us, delta: -2 });
  return acts;
}

export interface TalkResult { ok: boolean; error?: string; effect?: string; reply?: string; accepted?: boolean }

/** En förhandlingsrunda. */
export function talk(w: WorldState, crisis: Crisis, them: CountryId, r: Resource, o: Offer, text: string): TalkResult {
  const us = w.playerId;
  const T = w.countries[them];
  if (!T?.alive || them === us) return { ok: false, error: "Invalid partner" };
  if (!(EXPORTERS[r][them] >= 1)) return { ok: false, error: `${T.name} does not export ${RESOURCE_LABEL[r].toLowerCase()}` };
  const s = (crisis.talks[them] ??= { rounds: 0, log: [] });
  if (s.closedUntil && s.closedUntil > w.date) return { ok: false, error: `${T.name} has broken off talks until ${s.closedUntil}` };
  if (s.done) return { ok: false, error: `We already have a deal with ${T.name}` };
  const v0 = supplier(w, them, r);
  if (v0.willing === "cut" && !(crisis.kind === "embargo" && crisis.blockedCountries.includes(them))) return { ok: false, error: `${T.name} cannot deliver: ${v0.reason.toLowerCase()}` };
  s.log.push({ who: "us", text: text.trim() || describeOffer(o, r) });
  const speaker = `${T.name}'s trade minister`;
  const say = (reply: string) => { s.log.push({ who: "them", text: reply }); return reply; };
  if (offerEmpty(o)) {
    const reply = say(`We are listening. What exactly do you offer? We are mostly interested in ${topDesire(w, us, them)}.`);
    return { ok: true, effect: `${speaker}: ${reply}`, reply };
  }
  s.rounds++;
  const R = reluctance(w, us, them, r, crisis, o.more ?? 0);
  const V = offerValue(w, us, them, o);
  const embargoExempt = crisis.kind === "embargo" && crisis.blockedCountries.includes(them);
  if (V >= R) {
    s.done = true;
    const years = o.years ?? 1;
    (w.deals ??= {})[`${r}:${them}`] = { premium: o.premium ?? 0, extraShare: (o.more ?? 0) + (years >= 3 ? 10 : 0), until: dealUntil(w, years), exempt: embargoExempt || undefined };
    applyAll(w, [...ourCosts(w, us, them, o), { type: "relation", from: them, to: us, delta: 4, mutual: true }]);
    const reply = say(embargoExempt
      ? `Agreed. ${describeOffer(o, r)} – in return ${w.countries[us].name} is exempted from our embargo. Deliveries can resume.`
      : `Agreed. ${describeOffer(o, r)} – you can count on our ${RESOURCE_LABEL[r].toLowerCase()}. Add us to your supply plan.`);
    addNews(w, { headline: `${w.countries[us].name} and ${T.name} strike ${RESOURCE_LABEL[r].toLowerCase()} deal`, body: `Amid the crisis, ${T.name} agreed to ${embargoExempt ? "exempt " + w.countries[us].name + " from its embargo" : "supply " + w.countries[us].name} in exchange for ${describeOffer(o, r)}.`, countries: [us, them], category: "economy", importance: 2 });
    return { ok: true, accepted: true, effect: `${speaker}: ${reply}`, reply };
  }
  const ratio = V / R;
  let reply: string;
  if (ratio < 0.35) {
    applyAll(w, [{ type: "relation", from: them, to: us, delta: -2 }]);
    reply = `That is not a serious offer. We need ${topDesire(w, us, them)}.`;
  } else if (ratio < 0.8) reply = `We are still far apart. ${cap(topDesire(w, us, them))} would change our minds.`;
  else reply = `We are close. Add a little more – ${o.years ? "a better price" : "a longer contract"} perhaps – and we have a deal.`;
  if (s.rounds >= 5) {
    s.closedUntil = addDays(w.date, 60);
    reply += ` We have nothing more to discuss for now.`;
  }
  say(reply);
  return { ok: true, effect: `${speaker}: ${reply}`, reply };
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
