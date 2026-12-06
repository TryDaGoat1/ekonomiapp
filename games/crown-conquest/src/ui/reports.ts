// Battle report with casualties, explanatory factors and an animated replay from snapshots.

import { fmtDate } from "../core/calendar";
import { fmt } from "../core/format";
import { ROLE_INFO } from "../data/units";
import type { Game } from "../game/game";
import { esc, modal } from "./dom";

export function showBattleReport(g: Game, id: number): void {
  const st = g.st;
  const b = st.battles.find((x) => x.id === id);
  if (!b) return;
  const name = (k: string) => st.kingdoms[k]?.name ?? (k === "rebels" ? "Rebels" : k);
  const sides = b.sides.map((s) => {
    const start = s.units.reduce((a, u) => a + u.start, 0), end = s.units.reduce((a, u) => a + u.end, 0);
    return `<div class="card"><div class="row"><span class="swatch" style="background:${st.kingdoms[s.kingdom]?.color ?? "#777"}"></span><b class="grow">${esc(name(s.kingdom))}${s.kingdom === b.winner ? " — victor" : ""}</b><span class="note">${b.commanders[s.kingdom] ? esc(b.commanders[s.kingdom]) : ""}</span></div>
      <div class="note">Engaged ${fmt(start)} · lost ${fmt(start - end)} · captured ${fmt(s.units.reduce((a, u) => a + u.captured, 0))}</div>
      <table>${s.units.map((u) => `<tr><td>${esc(u.name)}<div class="note">${ROLE_INFO[u.role].name}${u.routed ? " · routed" : ""}</div></td><td class="r">${fmt(u.start)} → ${fmt(u.end)}</td><td class="r">${fmt(u.kills)} kills</td></tr>`).join("")}</table></div>`;
  }).join("");
  const ammo = Object.entries(b.ammoUsed).filter(([, v]) => v > 0);
  const body = `<p class="note">${fmtDate(b.start, true)}${b.end ? ` – ${fmtDate(b.end, true)}` : " (in progress)"}</p>
    ${b.snaps.length > 1 ? `<canvas class="replay" width="640" height="400"></canvas><div class="row" style="margin-top:4px"><button class="btn small" id="rpPlay">Play</button><input type="range" id="rpT" min="0" max="${b.snaps.length - 1}" value="${b.snaps.length - 1}" class="grow" aria-label="Replay time"></div>` : ""}
    ${b.factors.length ? `<h3>Why it went this way</h3>${b.factors.map((f) => `<div>• ${esc(f)}</div>`).join("")}` : ""}
    <h3>Forces</h3>${sides}
    ${ammo.length ? `<h3>Ammunition spent</h3><div class="note">${ammo.map(([k, v]) => `${esc(name(k))}: ${fmt(v)} units`).join(" · ")}</div>` : ""}`;
  const m = modal(esc(b.name), body, [{ label: "Show on map", act: () => g.focus(b.x, b.y, 40) }, { label: "Close", cls: "primary", act: () => {} }], { wide: true });
  const cv = m.root.querySelector("canvas.replay") as HTMLCanvasElement | null;
  if (!cv) return;
  const ctx = cv.getContext("2d")!;
  // fixed frame around all snapshot positions
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of b.snaps) for (const u of s.u) { x0 = Math.min(x0, u[1]); y0 = Math.min(y0, u[2]); x1 = Math.max(x1, u[1]); y1 = Math.max(y1, u[2]); }
  const pad = 0.3;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const sc = Math.min(cv.width / (x1 - x0), cv.height / (y1 - y0));
  const owner = new Map<number, string>();
  for (const s of b.sides) for (const u of s.units) owner.set(u.id, s.kingdom);
  const start = new Map<number, number>();
  for (const s of b.sides) for (const u of s.units) start.set(u.id, u.start);
  const draw = (i: number) => {
    const s = b.snaps[i];
    ctx.fillStyle = "#d9cba7"; ctx.fillRect(0, 0, cv.width, cv.height);
    for (const [id, x, y, men, routing] of s.u) {
      const k = st.kingdoms[owner.get(id) ?? ""];
      const r = Math.max(3, Math.sqrt(men) * 0.35);
      const px = (x - x0) * sc + (cv.width - (x1 - x0) * sc) / 2, py = (y - y0) * sc + (cv.height - (y1 - y0) * sc) / 2;
      ctx.globalAlpha = routing ? 0.45 : 1;
      ctx.fillStyle = k?.color ?? "#555";
      ctx.fillRect(px - r, py - r * 0.5, r * 2, r);
      ctx.strokeStyle = "#2b1d10"; ctx.lineWidth = 1; ctx.strokeRect(px - r, py - r * 0.5, r * 2, r);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#2b1d10"; ctx.font = "11px 'Alegreya Sans', sans-serif";
      ctx.fillText(fmt(men), px + r + 3, py + 4);
      void start;
    }
    ctx.fillStyle = "#2b1d10"; ctx.font = "13px Cinzel, serif";
    ctx.fillText(`+${Math.round(s.t - b.start)} min`, 10, 20);
  };
  const range = m.root.querySelector("#rpT") as HTMLInputElement;
  draw(b.snaps.length - 1);
  range.oninput = () => draw(Number(range.value));
  let timer = 0;
  (m.root.querySelector("#rpPlay") as HTMLButtonElement).onclick = () => {
    clearInterval(timer);
    let i = 0;
    timer = window.setInterval(() => {
      if (!cv.isConnected || i >= b.snaps.length) { clearInterval(timer); return; }
      range.value = String(i); draw(i); i++;
    }, 120);
  };
}
