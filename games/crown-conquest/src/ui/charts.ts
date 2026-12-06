// Small SVG line charts for history graphs.

import { fmt } from "../core/format";

export function lineChart(series: { name: string; data: number[]; color: string; dash?: boolean }[], h = 120, label = (v: number) => fmt(v)): string {
  const all = series.flatMap((s) => s.data);
  if (all.length < 2) return `<p class="note">Graphs appear after the first month.</p>`;
  const W = 360;
  let min = Math.min(0, ...all), max = Math.max(...all);
  if (max === min) max = min + 1;
  const n = Math.max(...series.map((s) => s.data.length));
  const x = (i: number) => (i / Math.max(1, n - 1)) * (W - 44) + 40;
  const y = (v: number) => h - 14 - ((v - min) / (max - min)) * (h - 24);
  const grid = [min, (min + max) / 2, max].map((v) => `<line x1="40" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" stroke="#cdbb92" stroke-width="1"/><text x="36" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#5a4630">${label(v)}</text>`).join("");
  const zero = min < 0 ? `<line x1="40" x2="${W - 4}" y1="${y(0)}" y2="${y(0)}" stroke="#8a7458" stroke-width="1"/>` : "";
  const lines = series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ""} points="${s.data.map((v, i) => `${x(i + n - s.data.length).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/>`).join("");
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><span class="swatch" style="background:${s.color}"></span> ${s.name}</span>`).join("")}</div>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="${series.map((s) => s.name).join(", ")} over time">${grid}${zero}${lines}</svg>${legend}`;
}

export function bar(frac: number, cls = ""): string {
  return `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, frac * 100)).toFixed(1)}%"></i></div>`;
}
