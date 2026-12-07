// Research tree: branches are rows, decades are columns. Nodes show what is known,
// what can be started and what is locked; the dock at the bottom explains the selected
// technology and what has to be researched before it.

import { fmt } from "../core/format";
import { PROD_NAME, type ProdItem } from "../data/goods";
import { BRANCHES, TECHS, TECH_BY_ID, TIERS, missingChain, type Tech } from "../data/tech";
import type { Game } from "../game/game";
import { emblem } from "../render/emblems";
import { icon } from "../render/icons";
import { nextResearch, researchPerDay } from "../sim/economy";
import type { Kingdom } from "../sim/types";
import { esc } from "./dom";
import type { Action } from "./ui";

const NW = 150, NH = 54, CG = 30, RG = 6, LW = 92, HEAD = 26;

type State = "known" | "current" | "queued" | "avail" | "locked";

export function techState(k: Kingdom, t: Tech): State {
  if (k.tech.includes(t.id)) return "known";
  if (k.research === t.id) return "current";
  if ((k.researchQueue ?? []).includes(t.id)) return "queued";
  return t.req.every((r) => k.tech.includes(r)) ? "avail" : "locked";
}

const unlockName = (u: string): string => (u === "carrack" ? "Carracks" : PROD_NAME(u as ProdItem));
const days = (n: number): string => (isFinite(n) ? `${Math.max(1, Math.ceil(n))} d` : "–");

interface Pos { x: number; y: number }

function layout(): { pos: Record<string, Pos>; lanes: { id: string; y: number; h: number }[]; w: number; h: number } {
  const pos: Record<string, Pos> = {};
  const lanes: { id: string; y: number; h: number }[] = [];
  let y = HEAD;
  for (const b of BRANCHES) {
    const inB = TECHS.filter((t) => t.branch === b.id);
    const stack = Math.max(1, ...TIERS.map((_, i) => inB.filter((t) => t.tier === i).length));
    const h = stack * (NH + RG) + RG * 2;
    for (let i = 0; i < TIERS.length; i++) {
      inB.filter((t) => t.tier === i).forEach((t, j) => { pos[t.id] = { x: LW + i * (NW + CG), y: y + RG * 1.5 + j * (NH + RG) }; });
    }
    lanes.push({ id: b.id, y, h });
    y += h;
  }
  return { pos, lanes, w: LW + TIERS.length * (NW + CG), h: y };
}
const LAYOUT = layout();

export function researchPanel(g: Game, k: Kingdom): string {
  const rate = researchPerDay(k);
  const cur = k.research ? TECH_BY_ID[k.research] : null;
  const queue = (k.researchQueue ?? []).map((id) => TECH_BY_ID[id]).filter(Boolean);
  const selId = g.ui.form["res.sel"] ?? k.research ?? TECHS.find((t) => techState(k, t) === "avail")?.id ?? TECHS[0].id;
  const sel = TECH_BY_ID[selId] ?? TECHS[0];
  const budget = g.ui.form["res.budget"] ?? String(k.researchBudget);
  const { pos, lanes, w, h } = LAYOUT;
  const selChain = new Set(missingChain(k.tech, sel.id).map((t) => t.id));

  // connectors
  const lines: string[] = [];
  for (const t of TECHS) {
    const b = pos[t.id];
    for (const r of t.req) {
      const a = pos[r];
      if (!a) continue;
      const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
      const known = k.tech.includes(r);
      const hot = t.id === sel.id || (selChain.has(t.id) && (selChain.has(r) || k.tech.includes(r)));
      lines.push(`<path d="M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" class="${hot ? "hot" : known ? "known" : ""}"/>`);
    }
  }

  const nodes = TECHS.map((t) => {
    const p = pos[t.id];
    const s = techState(k, t);
    const qi = queue.findIndex((q) => q.id === t.id);
    const sub = s === "known" ? `${icon("check", 12)} Known`
      : s === "current" ? `${Math.floor((k.researchProgress / t.cost) * 100)}% · ${days((t.cost - k.researchProgress) / rate)}`
      : s === "queued" ? `Queued #${qi + 1}`
      : s === "avail" ? `${fmt(t.cost)} pts · ${days(t.cost / rate)}`
      : `${icon("lock", 12)} ${fmt(t.cost)} pts`;
    const prog = s === "current" ? `<i class="pg" style="width:${Math.min(100, (k.researchProgress / t.cost) * 100)}%"></i>` : "";
    const path = selChain.has(t.id) && t.id !== sel.id ? " path" : "";
    return `<button class="tnode ${s}${t.id === sel.id ? " sel" : ""}${path}" style="left:${p.x}px;top:${p.y}px;width:${NW}px;height:${NH}px" data-act="techSel" data-arg="${t.id}" aria-label="${esc(t.name)}">
      ${emblem(t.icon, 34)}<span class="tn"><b>${esc(t.name)}</b><small>${sub}</small></span>${t.unlocks?.length ? `<span class="tu" title="Unlocks equipment">${icon("anvil", 11)}</span>` : ""}${prog}</button>`;
  }).join("");

  const laneHtml = lanes.map((l, i) => {
    const b = BRANCHES.find((x) => x.id === l.id)!;
    return `<div class="lane ${i % 2 ? "odd" : ""}" style="top:${l.y}px;height:${l.h}px;width:${w}px"><span class="ll">${emblem(b.icon, 26)}<b>${b.name}</b></span></div>`;
  }).join("");
  const heads = TIERS.map((t, i) => `<span class="th" style="left:${LW + i * (NW + CG)}px;width:${NW}px">${t}</span>`).join("");

  const top = `<div class="res-head">
    <div class="rh-cur">${cur ? `${emblem(cur.icon, 40)}<div class="grow"><div class="lbl">Researching</div><b>${esc(cur.name)}</b>
      <div class="bar"><i style="width:${Math.min(100, (k.researchProgress / cur.cost) * 100)}%"></i></div>
      <div class="note">${fmt(k.researchProgress)} / ${fmt(cur.cost)} points · ${days((cur.cost - k.researchProgress) / rate)} left</div></div>`
      : `${icon("book", 34)}<div class="grow"><div class="lbl">Researching</div><b class="warn">Nothing</b><div class="note">Pick a technology in the tree below.</div></div>`}</div>
    <div class="rh-queue"><div class="lbl">Queue</div>${queue.length ? queue.map((q, i) => `<button class="qchip" data-act="techSel" data-arg="${q.id}" title="${esc(q.name)}">${emblem(q.icon, 22)}<span>${i + 1}</span></button>`).join("") : `<span class="note">Empty</span>`}</div>
    <div class="rh-budget"><div class="lbl">Budget <b>${fmt(Number(budget))}</b> gold/month · ${rate.toFixed(1)} pts/day</div>
      <div class="row"><input type="range" min="0" max="3000" step="50" data-k="res.budget" value="${esc(budget)}" aria-label="Research budget" class="grow">
      ${Number(budget) !== k.researchBudget ? `<button class="btn small primary" data-act="resBudget">Apply</button>` : ""}</div></div>
  </div>`;

  return `${top}
  <div class="tree-wrap" data-scroll="tree"><div class="tree" style="width:${w}px;height:${h}px">
    ${laneHtml}${heads}
    <svg class="links" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${lines.join("")}</svg>
    ${nodes}
  </div></div>
  ${techDock(k, sel, rate)}`;
}

function techDock(k: Kingdom, t: Tech, rate: number): string {
  const s = techState(k, t);
  const chain = missingChain(k.tech, t.id);
  const before = chain.filter((c) => c.id !== t.id);
  const br = BRANCHES.find((b) => b.id === t.branch)!;
  const unlocks = (t.unlocks ?? []).map((u) => `<span class="uchip">${emblem(u, 22)}${esc(unlockName(u))}</span>`).join("");
  const reqs = t.req.map((r) => { const rt = TECH_BY_ID[r]; const ok = k.tech.includes(r); return `<button class="uchip ${ok ? "ok" : "no"}" data-act="techSel" data-arg="${r}">${icon(ok ? "check" : "lock", 13)}${esc(rt.name)}</button>`; }).join("");
  const total = chain.reduce((a, c) => a + c.cost - (k.research === c.id ? k.researchProgress : 0), 0);
  let act = "";
  if (s === "known") act = `<span class="chip good">${icon("check", 13)} Known</span>`;
  else if (s === "current") act = `<span class="chip">In progress · ${days((t.cost - k.researchProgress) / rate)} left</span>`;
  else if (s === "queued") act = `<button class="btn small" data-act="unqueueTech" data-arg="${t.id}">${icon("close", 14)} Remove from queue</button>`;
  else if (s === "avail") act = k.research
    ? `<button class="btn primary" data-act="queueTech" data-arg="${t.id}">${icon("plus", 14)} Add to queue</button><button class="btn small" data-act="research" data-arg="${t.id}" data-tip="Progress on the current subject is lost">Switch now</button>`
    : `<button class="btn primary" data-act="research" data-arg="${t.id}">${icon("book", 15)} Research · ${days(t.cost / rate)}</button>`;
  else act = `<button class="btn primary" data-act="queueTech" data-arg="${t.id}">${icon("plus", 14)} Queue all ${chain.length} · ${days(total / rate)}</button>`;
  const lockedMsg = s === "locked" ? `<div class="locked-msg">${icon("lock", 15)} You need to research ${listAnd(before.map((c) => `<b>${esc(c.name)}</b>`))} first.</div>` : "";
  return `<div class="dock">
    <div class="row" style="flex-wrap:nowrap;align-items:flex-start">${emblem(t.icon, 46)}
      <div class="grow"><b class="dt">${esc(t.name)}</b><div class="note">${br.name} · ${TIERS[t.tier]} · ${t.cost ? `${fmt(t.cost)} points` : "known in 1450"}</div>
      <div>${esc(t.desc)}</div></div></div>
    ${lockedMsg}
    ${unlocks ? `<div class="dl"><span class="lbl">Unlocks</span>${unlocks}</div>` : ""}
    ${reqs ? `<div class="dl"><span class="lbl">Requires</span>${reqs}</div>` : ""}
    <div class="row" style="margin-top:6px">${act}</div>
  </div>`;
}

export function listAnd(xs: string[]): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

export const researchActions: Record<string, Action> = {
  techSel: (g, a) => { g.ui.form["res.sel"] = a; },
  research: (g, a) => {
    const k = g.me;
    const t = TECH_BY_ID[a];
    if (!t || !t.req.every((r) => k.tech.includes(r))) return;
    k.research = a; k.researchProgress = 0;
    k.researchQueue = (k.researchQueue ?? []).filter((x) => x !== a);
  },
  queueTech: (g, a) => {
    const k = g.me;
    const q = (k.researchQueue ??= []);
    for (const t of missingChain(k.tech, a)) if (t.id !== k.research && !q.includes(t.id)) q.push(t.id);
    nextResearch(k);
  },
  unqueueTech: (g, a) => {
    const k = g.me;
    // removing a subject also removes everything queued that depends on it
    const drop = new Set([a]);
    for (const id of k.researchQueue ?? []) if (missingChain(k.tech, id).some((t) => drop.has(t.id))) drop.add(id);
    k.researchQueue = (k.researchQueue ?? []).filter((x) => !drop.has(x));
  },
  resBudget: (g) => { g.me.researchBudget = Number(g.ui.form["res.budget"] ?? g.me.researchBudget); },
  /** Opens the research tree on a technology (from locked production or units). */
  techGoto: (g, a) => { g.ui.form["res.sel"] = a; g.ui.openSection("research"); },
};

