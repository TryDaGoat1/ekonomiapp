// Events arising from the simulation, with player choices.

import { dayOf, dayOfYear, monthOf, yearOf } from "../core/calendar";
import { fmt } from "../core/format";
import { Rng } from "../core/rng";
import { KINGDOMS } from "../data/kingdoms";
import { commanderName } from "../data/names";
import type { World } from "../world/world";
import { note } from "./battle";
import { harvestOutlook, popOf, setPolicy, foodNeedPerDay, anyWar, atWar } from "./economy";
import { makeFormation, addLedger } from "./military";
import { buyGoods } from "./production";
import { declareWar, applyProposal, type Proposal } from "./diplomacy";
import type { GameEvent, GameState, Kingdom, Settlement } from "./types";
import { checkElimination } from "./control";

function push(st: GameState, k: Kingdom, e: Omit<GameEvent, "id" | "kingdom" | "expires"> & { days?: number }): void {
  if (st.events.some((x) => x.kingdom === k.id && x.kind === e.kind)) return;
  st.events.push({ ...e, id: st.nextId++, kingdom: k.id, expires: st.minute + 1440 * (e.days ?? 25) });
  note(st, 2, "event", e.title);
}

export function dailyEvents(st: GameState, world: World): void {
  const rng = new Rng(st.rng ^ 0x3c3c);
  const day = dayOf(st.minute);
  const doy = dayOfYear(st.minute);
  const pk = st.kingdoms[st.player];

  // rebellions everywhere
  for (const s of st.settlements) {
    if (s.unrest >= 100 && s.controller !== "rebels") spawnRebels(st, s, rng);
  }
  // rebel-held settlements become independent realms
  for (const s of st.settlements) if (s.controller === "rebels") independence(st, world, s);

  for (const kid of st.order) {
    const k = st.kingdoms[kid];
    if (!k.alive) continue;
    const isP = k.player;
    const cap = st.settlements[k.capital];
    // ruler mortality
    if (rng.chance(1 / (365 * 22))) succession(st, k, rng);
    // disease
    for (const s of st.settlements) {
      if (s.controller !== kid || s.disease > 0) continue;
      const risk = (popOf(s) > 150000 ? 1.5 : 1) * (s.siegeBy ? 4 : 1) * (anyWar(st, kid) ? 1.3 : 1) / (365 * 30);
      if (rng.chance(risk)) {
        s.disease = rng.range(0.3, 0.9);
        if (isP) push(st, k, {
          kind: "plague", title: `Pestilence in ${s.name}`, settlement: s.id,
          text: `Sickness spreads through ${s.name}. Physicians urge closing the gates; merchants protest.`,
          options: [
            { label: "Quarantine the city", effect: "quarantine", tip: `Halves the outbreak. Costs ${fmt(600)} gold and hurts trade for a month.` },
            { label: "Pay for physicians", effect: "physicians", tip: "Costs 300 gold, reduces severity by a third." },
            { label: "Let it run its course", effect: "none", tip: "No cost now. Deaths and unhappiness follow." },
          ],
        });
      }
    }
    if (!isP) continue;
    // poor harvest warning at the start of harvest
    if (doy === 190 && cap) {
      const q = harvestOutlook(st, cap);
      if (q < 0.85) push(st, k, {
        kind: "harvest", title: "A poor harvest is expected",
        text: `Wet weather and blight ruin the fields around ${cap.name}. Reeves expect a yield ${Math.round((1 - q) * 100)}% below normal.`,
        options: [
          { label: "Buy grain abroad now", effect: "buyGrain", tip: "Buys two months of food at market price." },
          { label: "Reduce rations", effect: "rations", tip: "Lowers consumption by 20%. Unpopular." },
          { label: "Trust the granaries", effect: "none", tip: "No action." },
        ],
      });
    }
    // food shortage
    const need = foodNeedPerDay(st, k);
    if (k.stock.food < need * 20 && day % 10 === 0) push(st, k, {
      kind: "famine", title: "Granaries are nearly empty",
      text: `Only ${Math.floor(k.stock.food / Math.max(1, need))} days of food remain. Hunger will kill the weak and anger the strong.`,
      options: [
        { label: "Requisition from the nobility", effect: "requisition", tip: "Gains a month of food. Stability −6." },
        { label: "Buy grain at any price", effect: "buyGrainPremium", tip: "Buys a month of food at 1.5× price." },
        { label: "Reduce rations", effect: "rations", tip: "Consumption −20%. Unhappiness." },
      ],
    });
    // political dispute
    if (k.stability < 35 && rng.chance(1 / 40)) push(st, k, {
      kind: "nobles", title: "The great lords are restless",
      text: "Powerful nobles meet in secret, complaining of taxes and favourites at court.",
      options: [
        { label: "Lower taxes by 3%", effect: "lowerTax", tip: "Income falls, stability +6." },
        { label: `Grant privileges (${fmt(400 + k.gold * 0.05)} gold)`, effect: "bribe", tip: "Stability +8." },
        { label: "Refuse their demands", effect: "refuseNobles", tip: "Stability −6, unrest rises in the provinces." },
      ],
    });
    // merchants
    if (k.policy.tariff > 14 && rng.chance(1 / 60)) push(st, k, {
      kind: "merchants", title: "Merchants petition the crown",
      text: `The guilds argue that tariffs of ${k.policy.tariff}% are driving trade to foreign ports.`,
      options: [
        { label: "Lower tariffs to 10%", effect: "lowerTariff", tip: "Less tariff income, happier merchants." },
        { label: "Refuse", effect: "none", tip: "Relations with the guilds sour." },
      ],
    });
    // mercenaries
    if (anyWar(st, k.id) && k.gold > 3000 && rng.chance(1 / 45)) {
      const men = rng.int(4, 12) * 100;
      const cost = Math.round(men * 3.2);
      push(st, k, {
        kind: "mercenary", title: "A free company offers its swords",
        text: `A captain with ${men} seasoned soldiers offers service for ${fmt(cost)} gold now and double wages after.`,
        options: [
          { label: `Hire them (${fmt(cost)} gold)`, effect: "hireMercs", tip: "A trained, experienced formation appears at your capital." },
          { label: "Send them away", effect: "none", tip: "They may sell their swords to your enemies." },
        ], data: { men, cost },
      });
    }
    // border incident
    if (rng.chance(1 / 90)) {
      const rivals = st.order.filter((o) => o !== kid && st.kingdoms[o].alive && (k.relations[o] ?? 0) < -30);
      if (rivals.length) {
        const r = rng.pick(rivals);
        push(st, k, {
          kind: "border", title: `Border raid by ${st.kingdoms[r].name}`,
          text: `Riders from ${st.kingdoms[r].name} burned villages along the frontier. Your lords demand an answer.`,
          options: [
            { label: "Demand reparations", effect: "demand", tip: "May gain gold; relations worsen." },
            { label: "Declare war", effect: "war", tip: "Opens hostilities." },
            { label: "Ignore it", effect: "ignore", tip: "Stability −3." },
          ], data: { from: r },
        });
      }
    }
    // discoveries
    if (rng.chance(1 / 500)) {
      const mine = st.settlements.filter((s) => s.controller === kid);
      if (mine.length) {
        const s = rng.pick(mine);
        s.dev.mining += 2000;
        note(st, 2, "economy", `Prospectors found a rich iron vein near ${s.name}. Mining capacity increased.`, s.x, s.y);
        st.chronicle.push({ t: st.minute, text: `A rich iron vein was found near ${s.name}.`, kingdom: kid });
      }
    }
    // severe winter
    if (monthOf(st.minute).month === 11 && monthOf(st.minute).day === 15 && rng.chance(0.25)) {
      const lost = k.stock.food * 0.08;
      k.stock.food -= lost;
      note(st, 2, "population", `A severe winter: ${fmt(lost)} t of food spoiled and armies in the field will suffer.`);
    }
  }
  // AI resolves its own events automatically; expired player events take their last option
  for (const e of [...st.events]) {
    const k = st.kingdoms[e.kingdom];
    if (!k?.player) resolveEvent(st, world, e, 0);
    else if (e.expires < st.minute) resolveEvent(st, world, e, e.options.length - 1);
  }
  st.rng = rng.s;
  void pk;
}

function spawnRebels(st: GameState, s: Settlement, rng: Rng): void {
  const men = Math.min(6000, Math.max(300, Math.round(s.adults * 0.01)));
  s.adults -= men;
  s.unrest = 30;
  const f = makeFormation(st, "rebels", `Rebels of ${s.name}`, men, { weapon: rng.chance(0.5) ? "spear" : "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false }, 0, null, 0);
  f.x = s.x + rng.range(-6, 6); f.y = s.y + rng.range(-6, 6);
  f.training = 15; f.morale = 70; f.supply = 30; f.exp = 5;
  f.order = { type: "siege", x: s.x, y: s.y, target: s.id };
  const k = st.kingdoms[s.controller];
  const text = `Rebellion in ${s.name}! ${men} armed peasants rise against ${k?.name ?? "their lords"}.`;
  st.chronicle.push({ t: st.minute, text, kingdom: s.controller });
  if (k?.player) note(st, 3, "population", text, s.x, s.y);
}

function independence(st: GameState, world: World, s: Settlement): void {
  const id = `free_${s.id}_${yearOf(st.minute)}`;
  const prev = s.owner;
  const base = st.kingdoms[st.player];
  const colours = ["#8a7a5a", "#5a7a6a", "#7a5a6a", "#6a6a8a", "#8a6a4a"];
  st.kingdoms[id] = {
    ...structuredClone(base), id, name: `Free Lands of ${s.name}`, ruler: commanderName(prev, () => new Rng(s.id * 31 + dayOf(st.minute)).next()), color: colours[s.id % colours.length],
    flag: { div: "bend", t1: "vert", t2: "argent", charge: "sword", tc: "sable" }, personality: "defensive", player: false, alive: true, capital: s.id,
    gold: 500, debt: 0, production: [], intel: {}, mustering: [], demob: [], recruits: 0, manpower: 200, pending: [], prisoners: {},
    history: { pop: [], gold: [], mil: [], land: [], happy: [], food: [] }, relations: {}, research: null, researchProgress: 0,
    stats: { battlesWon: 0, battlesLost: 0, killed: 0, lost: 0, captured: 0, peakLand: 1 },
    ai: { nextThink: st.minute, target: null, stance: "build", rally: null, lastWarCheck: 0 }, stability: 50, warExhaustion: 0, unpaid: 0,
  };
  const nk = st.kingdoms[id];
  for (const r of Object.keys(nk.stock)) nk.stock[r as keyof typeof nk.stock] = 50;
  nk.stock.food = popOf(s) * 0.1;
  for (const e of Object.keys(nk.equip)) nk.equip[e as keyof typeof nk.equip] = 0;
  st.order.push(id);
  s.owner = id; s.controller = id; s.core = id; s.unrest = 0; s.happiness = 60;
  for (const f of st.formations) if (f.owner === "rebels" && Math.hypot(f.x - s.x, f.y - s.y) < 20) { f.owner = id; f.order = { type: "hold" }; f.base = s.id; }
  st.wars.push({ id: st.nextId++, attackers: [id], defenders: [prev], start: st.minute, score: {}, name: `War of ${s.name}'s Independence` });
  const text = `${s.name} has thrown off the rule of ${st.kingdoms[prev]?.name} and declared itself free.`;
  st.chronicle.push({ t: st.minute, text });
  note(st, prev === st.player ? 3 : 1, "war", text, s.x, s.y);
  checkElimination(st, world, prev);
}

function succession(st: GameState, k: Kingdom, rng: Rng): void {
  const old = k.ruler;
  const def = KINGDOMS.find((d) => d.id === k.id);
  const first = (def?.ruler ?? old).split(" ")[0];
  k.ruler = `${rng.chance(0.5) ? first : commanderName(k.id, () => rng.next()).split(" ")[0]} ${["II", "III", "IV", "the Younger", "the Bold", "the Pious"][rng.int(0, 5)]}`;
  k.stability = Math.max(0, k.stability - 10);
  const text = `${old} of ${k.name} has died. ${k.ruler} succeeds to the throne.`;
  st.chronicle.push({ t: st.minute, text, kingdom: k.id });
  note(st, k.player ? 3 : 1, "event", text);
  if (k.player && k.stability < 40) push(st, k, {
    kind: "succession", title: "A disputed succession",
    text: `A cousin of the late ${old} claims the crown and gathers supporters.`,
    options: [
      { label: "Buy off the pretender (800 gold)", effect: "payPretender", tip: "Stability +5." },
      { label: "Arrest him", effect: "arrest", tip: "Stability −5, but the matter is closed." },
      { label: "Ignore him", effect: "ignorePretender", tip: "Unrest rises in the provinces." },
    ],
  });
}

export function resolveEvent(st: GameState, world: World, e: GameEvent, idx: number): string {
  const k = st.kingdoms[e.kingdom];
  st.events = st.events.filter((x) => x !== e);
  if (!k) return "";
  const opt = e.options[idx];
  const s = e.settlement != null ? st.settlements[e.settlement] : undefined;
  const need = foodNeedPerDay(st, k);
  switch (opt?.effect) {
    case "quarantine": if (s) { s.disease *= 0.5; s.dev.trade *= 0.9; } k.gold -= 600; addLedger(k, "expense", "Public spending", 600); break;
    case "physicians": if (s) s.disease *= 0.66; k.gold -= 300; addLedger(k, "expense", "Public spending", 300); break;
    case "buyGrain": buyGoods(st, k, "food", Math.floor(need * 60)); break;
    case "buyGrainPremium": { const n = Math.floor(need * 30); const cost = n * 4 * 1.5 * (st.market.food ?? 1); if (k.gold >= cost) { k.gold -= cost; k.stock.food += n; addLedger(k, "expense", "Imports", cost); } break; }
    case "rations": setPolicy(st, k, "rations", "reduced"); break;
    case "requisition": k.stock.food += need * 30; k.stability = Math.max(0, k.stability - 6); break;
    case "lowerTax": setPolicy(st, k, "tax", Math.max(0, k.policy.tax - 3)); k.stability = Math.min(100, k.stability + 6); break;
    case "bribe": { const c = 400 + k.gold * 0.05; k.gold -= c; addLedger(k, "expense", "Administration", c); k.stability = Math.min(100, k.stability + 8); break; }
    case "refuseNobles": k.stability = Math.max(0, k.stability - 6); for (const x of st.settlements) if (x.controller === k.id) x.unrest += 10; break;
    case "lowerTariff": setPolicy(st, k, "tariff", 10); break;
    case "hireMercs": {
      const men = Number(e.data?.men ?? 500), cost = Number(e.data?.cost ?? 1500);
      if (k.gold < cost) return "Not enough gold to pay the company.";
      k.gold -= cost; addLedger(k, "expense", "Mercenaries", cost);
      const cap = st.settlements[k.capital];
      const f = makeFormation(st, k.id, "Free Company", men, { weapon: "pike", shield: false, armour: "light", helmet: true, mounted: false, lance: false }, 0, null, 0);
      f.training = 65; f.exp = 45; f.morale = 70; f.quality = 1.05; f.supply = 15; f.x = cap.x + 0.5; f.y = cap.y + 0.5; f.base = cap.id;
      break;
    }
    case "demand": {
      const r = st.kingdoms[String(e.data?.from)];
      if (r) { r.relations[k.id] = (r.relations[k.id] ?? 0) - 10; if (r.gold > 2000 && (st.minute / 1440) % 5 < 2) { r.gold -= 500; k.gold += 500; addLedger(k, "income", "War reparations", 500); } }
      break;
    }
    case "war": declareWar(st, k.id, String(e.data?.from)); break;
    case "ignore": k.stability = Math.max(0, k.stability - 3); break;
    case "acceptPeace": {
      const from = String(e.data?.from);
      if (st.kingdoms[from]?.alive) applyProposal(st, world, from, k.id, { kind: "peace", cede: [], gold: -Number(e.data?.gold ?? 0), vassal: false });
      break;
    }
    case "annexAll": {
      const loser = String(e.data?.loser);
      if (st.kingdoms[loser]?.alive && atWar(st, k.id, loser)) applyProposal(st, world, k.id, loser, { kind: "peace", cede: [], gold: 0, vassal: false, annex: true });
      break;
    }
    case "treatyTable": return `treaty:${String(e.data?.loser)}`;
    case "acceptTerms": {
      const from = String(e.data?.from);
      const terms = JSON.parse(String(e.data?.terms ?? "{}")) as Extract<Proposal, { kind: "peace" }>;
      if (st.kingdoms[from]?.alive && atWar(st, k.id, from)) applyProposal(st, world, from, k.id, { ...terms, kind: "peace" });
      break;
    }
    case "fightOn": k.stability = Math.max(0, k.stability - 10); k.warExhaustion = Math.min(100, k.warExhaustion + 10); break;
    case "payPretender": k.gold -= 800; k.stability = Math.min(100, k.stability + 5); break;
    case "arrest": k.stability = Math.max(0, k.stability - 5); break;
    case "ignorePretender": for (const x of st.settlements) if (x.controller === k.id) x.unrest += 25; break;
  }
  if (k.player) st.chronicle.push({ t: st.minute, text: `${e.title}: ${opt?.label ?? "no decision"}.`, kingdom: k.id });
  return "";
}
