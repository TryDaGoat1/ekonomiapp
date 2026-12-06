"use client";
/**
 * Husknappens översikt: alla nyckeltal som siffror med ändringen sedan förra månaden,
 * statskassans flöden per år, vad som drar åt olika håll och de senaste förändringarna.
 */
import { daysBetween, formatDate } from "@/engine/date";
import { upkeepView } from "@/engine/forces";
import { snapshot } from "@/engine/history";
import { exportIncome, readout } from "@/engine/readout";
import { fiscalRoom, LEVEL_LABEL } from "@/engine/treasury";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { fmtUsdBn } from "@/ui/format";
import { cx } from "@/ui/primitives";

const r1 = (v: number) => Math.round(v * 10) / 10;
const money = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v) < 10 ? Math.abs(r1(v)).toFixed(1) : Math.round(Math.abs(v))} bn`;

interface Row { k: string; v: string; d?: number; fmt?: (d: number) => string; good?: 1 | -1; tone?: "warn" | "danger" }

export default function HomeOverview({ w }: { w: WorldState }) {
  const log = useGame((s) => s.changeLog);
  const s = w.countries[w.playerId].stats;
  const now = readout(w);
  const past = [...(w.history ?? [])].reverse().find((h) => daysBetween(h.d, w.date) >= 25);
  const room = fiscalRoom(w, w.playerId);
  const snap = snapshot(w);
  const u = upkeepView(w);
  const sign = (n: number, f: (x: number) => string) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${f(Math.abs(n))}`;
  const rows: Row[] = [
    { k: "GDP", v: fmtUsdBn(s.gdp), d: past ? s.gdp - past.gdp : undefined, fmt: (d) => sign(d, (x) => `$${x < 10 ? x.toFixed(1) : Math.round(x)} bn`), good: 1 },
    { k: "Growth", v: `${s.gdpGrowth.toFixed(1)}%`, d: past ? s.gdpGrowth - past.growth : undefined, fmt: (d) => sign(d, (x) => x.toFixed(1)), good: 1, tone: s.gdpGrowth < 0 ? "danger" : undefined },
    { k: "Approval", v: String(Math.round(s.approval)), d: past ? s.approval - past.approval : undefined, fmt: (d) => sign(d, (x) => x.toFixed(1)), good: 1, tone: s.approval < 35 ? "warn" : undefined },
    { k: "Stability", v: String(Math.round(s.stability)), d: past ? s.stability - past.stability : undefined, fmt: (d) => sign(d, (x) => x.toFixed(1)), good: 1, tone: s.stability < 35 ? "danger" : undefined },
    { k: "Inflation", v: `${s.inflation.toFixed(1)}%`, d: past ? s.inflation - past.inflation : undefined, fmt: (d) => sign(d, (x) => x.toFixed(1)), good: -1, tone: s.inflation > 8 ? "warn" : undefined },
    { k: "Public debt", v: `${s.debt.toFixed(1)}% of GDP`, d: past ? s.debt - past.debt : undefined, fmt: (d) => sign(d, (x) => x.toFixed(2)), good: -1, tone: s.debt > 100 ? "warn" : undefined },
    { k: "Fiscal room", v: `${room.score}/100 · ${LEVEL_LABEL[room.level]}`, d: past ? room.score - past.room : undefined, fmt: (d) => sign(d, (x) => String(Math.round(x))), good: 1, tone: room.level === "broke" ? "danger" : room.level === "strained" ? "warn" : undefined },
    { k: "Military strength", v: String(Math.round(snap.military)), d: past ? snap.military - past.military : undefined, fmt: (d) => sign(d, (x) => x.toFixed(1)), good: 1 },
  ];
  const balanceBn = (s.budgetBalance / 100) * s.gdp;
  const exportsBn = exportIncome(w);
  const net = balanceBn + exportsBn - u.extra;
  const flows: { k: string; v: number; note: string }[] = [
    { k: "Budget balance", v: balanceBn, note: `${s.budgetBalance.toFixed(1)}% of GDP` },
    { k: "Export contracts", v: exportsBn, note: "state's share of export income" },
    { k: "Army upkeep beyond budget", v: -u.extra, note: u.extra < 0 ? "fewer troops than budgeted" : `total upkeep ${money(u.total)}` },
  ];
  const pressures = tensions(w, now.upkeep, u.extra);
  const ledger = [...(w.ledger ?? [])].reverse().slice(0, 8);

  return (
    <div className="space-y-4 text-xs" data-testid="home-overview">
      <section>
        <div className="label mb-1.5">Key figures {past ? <span className="normal-case text-ink-3">· change since {formatDate(past.d)}</span> : <span className="normal-case text-ink-3">· changes appear after the first month</span>}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {rows.map((r) => (
            <div key={r.k} className="rounded-sm border border-line p-2" data-testid={`kpi-${r.k.toLowerCase().replace(/\s+/g, "-")}`}>
              <div className="text-[10px] tracking-wide text-ink-3 uppercase">{r.k}</div>
              <div className={cx("tabular text-sm", r.tone === "danger" ? "text-danger" : r.tone === "warn" ? "text-warn" : "text-ink")}>{r.v}</div>
              {r.d !== undefined && r.fmt && <div className={cx("tabular text-[11px]", Math.abs(r.d) < 0.05 ? "text-ink-3" : r.d * (r.good ?? 1) > 0 ? "text-ok" : "text-danger")}>{r.fmt(r.d)}</div>}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-sm border border-line p-2.5">
        <div className="label mb-1.5">Treasury flows per year</div>
        <dl className="space-y-1">
          {flows.map((f) => (
            <div key={f.k} className="flex items-baseline gap-2">
              <dt className="flex-1 text-ink-2">{f.k} <span className="text-ink-3">· {f.note}</span></dt>
              <dd className={cx("tabular", f.v > 0.05 ? "text-ok" : f.v < -0.05 ? "text-danger" : "text-ink-3")}>{money(f.v)}</dd>
            </div>
          ))}
          <div className="flex items-baseline gap-2 border-t border-line pt-1">
            <dt className="flex-1 text-ink">Net {net >= 0 ? "– debt shrinks" : "– debt grows"}</dt>
            <dd className={cx("tabular font-semibold", net >= 0 ? "text-ok" : "text-danger")} data-testid="net-flow">{money(net)}</dd>
          </div>
        </dl>
      </section>

      {pressures.length > 0 && (
        <section className="rounded-sm border border-line p-2.5">
          <div className="label mb-1.5">Pulling in different directions</div>
          <ul className="space-y-1">{pressures.map((p, i) => <li key={i} className={p.tone === "danger" ? "text-danger" : p.tone === "warn" ? "text-warn" : "text-ink-2"}>{p.text}</li>)}</ul>
        </section>
      )}

      <section>
        <div className="label mb-1.5">What our decisions changed</div>
        {log.length ? (
          <ul className="divide-y divide-line rounded-sm border border-line" data-testid="change-log">
            {log.slice(0, 10).map((e) => (
              <li key={e.id} className="p-2">
                <div className="flex gap-2"><span className="flex-1 truncate text-ink">{e.label || "Decision"}</span><span className="text-ink-3">{formatDate(e.date)}</span></div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  {e.items.map((c) => <span key={c.key} className={cx("tabular", c.tone === "good" ? "text-ok" : c.tone === "bad" ? "text-danger" : "text-ink-2")}>{c.label} {c.delta}</span>)}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-ink-3">Nothing yet. Every decision you take shows what it did to GDP, approval, debt and the military here.</p>}
      </section>

      {ledger.length > 0 && (
        <section>
          <div className="label mb-1.5">Treasury: one-off spending and income</div>
          <ul className="divide-y divide-line rounded-sm border border-line">
            {ledger.map((e, i) => (
              <li key={i} className="flex gap-2 p-1.5">
                <span className="text-ink-3">{formatDate(e.date)}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">{e.label}</span>
                <span className={cx("tabular", e.bn > 0 ? "text-danger" : "text-ok")}>{e.bn > 0 ? "−" : "+"}${Math.abs(e.bn).toFixed(1)} bn</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Spänningar mellan målen – det som gör det svårt att hålla allt i balans. */
function tensions(w: WorldState, upkeep: number, extra: number) {
  const s = w.countries[w.playerId].stats;
  const out: { text: string; tone?: "warn" | "danger" }[] = [];
  if (extra > 0.05) out.push({ text: `Armies cost ${money(extra)} a year more than the defense budget – disbanding one in peacetime saves money and pleases voters.`, tone: "warn" });
  if (s.inflation > 6) out.push({ text: `Inflation ${s.inflation.toFixed(1)}%: more spending pushes it higher and eats approval.`, tone: s.inflation > 12 ? "danger" : "warn" });
  if (s.budgetBalance < -3) out.push({ text: `Budget deficit ${(-s.budgetBalance).toFixed(1)}% of GDP: the debt grows every month.`, tone: "warn" });
  if (s.approval < 40) out.push({ text: `Approval ${Math.round(s.approval)}: new armies and cuts will be hard to push through.`, tone: s.approval < 30 ? "danger" : "warn" });
  if (s.gdpGrowth < 0.5) out.push({ text: `Growth ${s.gdpGrowth.toFixed(1)}%: conscription and arms spending take workers and money from the economy.`, tone: s.gdpGrowth < 0 ? "danger" : "warn" });
  if (upkeep > s.gdp * 0.04) out.push({ text: `Army upkeep is ${((upkeep / s.gdp) * 100).toFixed(1)}% of GDP.`, tone: "warn" });
  if (!out.length) out.push({ text: "Nothing urgent. Exports raise GDP, armies cost upkeep, and every new army costs approval and growth." });
  return out;
}
