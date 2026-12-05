"use client";
/**
 * Handel: marknaden (vad vi kan sälja och vem som köper), förhandling i chatt med reglage som i krisrummet,
 * och löpande avtal. Allt ändras via motoråtgärder (store.perform).
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatDate } from "@/engine/date";
import { arsenalOf } from "@/engine/forces";
import {
  GOOD_LABEL, PAY_LABEL, assessTrade, buyers, contractsOf, demand, describeTerms, payOptions, supplyOf, theirResource, yearlyEffects,
  type PayKind, type TradeGood, type TradeTalk,
} from "@/engine/trade";
import { RESOURCE_LABEL } from "@/engine/supply";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, Icon, IconButton, cx } from "@/ui/primitives";

export function TradeButton() {
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!w) return null;
  const n = contractsOf(w).length;
  return (
    <button onClick={() => useGame.setState({ tradeView: { good: null, tab: "market" }, paused: true })} data-testid="trade-button" title="Trade: sell resources, goods and equipment"
      className="flex items-center gap-1.5 rounded-sm border border-line-strong px-2 py-1.5 text-[11px] text-ink-2 transition-colors duration-150 hover:text-ink">
      <Icon name="trade" size={15} />
      <span className="hidden sm:inline">Trade{n ? ` ${n}` : ""}</span>
    </button>
  );
}

const VERDICT = { accept: ["Likely to accept", "text-ok"], close: ["Close", "text-warn"], far: ["Far apart", "text-danger"], insulting: ["Unacceptable to them", "text-danger"] } as const;
const money = (v: number) => `$${Math.round(v * 10) / 10} bn`;

export default function Trade() {
  const view = useGame((s) => s.tradeView);
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!view || !w || typeof document === "undefined") return null;
  const talk = w.trade?.talk;
  const close = () => useGame.setState({ tradeView: null });
  const n = contractsOf(w).length;
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={close}>
      <div className="fade-in flex h-[min(760px,94dvh)] w-full max-w-3xl flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Trade" data-testid="trade">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Icon name="trade" size={18} className="text-ink-2" />
          <div className="flex-1 text-sm font-semibold">Trade · {w.countries[w.playerId].name}</div>
          <span className="text-[11px] text-ink-3">Arsenal: {Math.round(arsenalOf(w, w.playerId))}k sets</span>
          <IconButton icon="close" label="Close trade" onClick={close} className="h-7 w-7" />
        </div>
        {talk ? <Talk w={w} talk={talk} /> : (
          <>
            <div className="flex border-b border-line px-2" role="tablist">
              {(["market", "contracts"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={view.tab === t} onClick={() => useGame.setState({ tradeView: { ...view, tab: t } })}
                  className={cx("-mb-px border-b-2 px-3 py-2 text-xs transition-colors duration-150", view.tab === t ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink-2")}>{t === "market" ? "Market" : `Contracts${n ? ` (${n})` : ""}`}</button>
              ))}
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
              {view.tab === "market" ? <Market w={w} good={view.good} /> : <Contracts w={w} />}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Market({ w, good }: { w: WorldState; good: TradeGood | null }) {
  const g = useGame();
  const supply = supplyOf(w);
  const sel = good && supply.some((x) => x.good === good) ? good : supply[0]?.good ?? null;
  const [msg, setMsg] = useState<string | null>(null);
  if (!supply.length) return <p className="text-sm text-ink-2">We produce almost nothing for export. Investment in industry and technology can change that.</p>;
  const pick = (x: TradeGood) => useGame.setState({ tradeView: { good: x, tab: "market" } });
  const free = supply.find((x) => x.good === sel)?.free ?? 0;
  const run = (a: unknown) => { const r = g.perform([a]); setMsg(r.errors[0] ?? r.effects[0] ?? null); };
  return (
    <div className="grid gap-3 md:grid-cols-[200px_1fr]">
      <div className="flex gap-1.5 overflow-x-auto md:flex-col" role="listbox" aria-label="What we can sell">
        {supply.map((x) => (
          <button key={x.good} onClick={() => pick(x.good)} aria-selected={sel === x.good} role="option" data-testid={`good-${x.good}`}
            className={cx("shrink-0 rounded-sm border px-2 py-1.5 text-left text-xs transition-colors duration-150", sel === x.good ? "border-accent bg-accent-dim/40" : "border-line-strong hover:border-ink-3")}>
            <div className="font-medium text-ink">{GOOD_LABEL[x.good]}</div>
            <div className="tabular text-ink-3">{money(x.free)} free of {money(x.capacity)} / yr</div>
          </button>
        ))}
      </div>
      <div className="min-w-0">
        {msg && <p className="mb-2 rounded-sm border border-line-strong px-3 py-2 text-xs text-ink" role="status">{msg}</p>}
        {sel && (
          <>
            <p className="mb-2 text-[11px] text-ink-3">Buyers for {GOOD_LABEL[sel].toLowerCase()}. Price is versus the world price. “Sell now” signs a three-year contract paid in money; “Negotiate” lets you set volume, price, length and payment.</p>
            <ul className="space-y-1.5" data-testid="buyers">
              {buyers(w, sel).map((b) => {
                const c = w.countries[b.id];
                const vol = Math.round(Math.max(0.1, Math.min(free * 0.5, b.demand * 0.4)) * 10) / 10;
                return (
                  <li key={b.id} className={cx("rounded-sm border px-2 py-1.5 text-xs", b.blocked ? "border-line opacity-60" : "border-line-strong")}>
                    <div className="flex items-center gap-2">
                      <Flag code={c.flag} name={c.name} size={18} />
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{c.name}</span>
                      <span className="tabular text-ink-2">needs {money(b.demand)}/yr</span>
                      <span className={cx("tabular w-12 text-right", b.price >= 0 ? "text-ok" : "text-warn")}>{b.price >= 0 ? "+" : ""}{b.price}%</span>
                    </div>
                    {(b.note || b.blocked) && <div className={cx("mt-0.5", b.blocked ? "text-ink-3" : "text-warn")}>{b.blocked ?? b.note}</div>}
                    {!b.blocked && free > 0 && (
                      <div className="mt-1 flex gap-1.5">
                        <Button className="!py-0.5 text-[11px]" onClick={() => run({ type: "trade_quick", buyer: b.id, good: sel, value: vol })}>Sell now: {money(vol)}/yr</Button>
                        <Button variant="ghost" className="!py-0.5 text-[11px]" onClick={() => run({ type: "trade_open", buyer: b.id, good: sel })}>Negotiate</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function Contracts({ w }: { w: WorldState }) {
  const g = useGame();
  const [arm, setArm] = useState<string | null>(null);
  const list = contractsOf(w);
  if (!list.length) return <p className="text-sm text-ink-2">No running export contracts. Sign one in the market.</p>;
  const total = list.reduce((s, c) => s + yearlyEffects(w, c, c.buyer).treasury, 0);
  return (
    <div className="space-y-2" data-testid="contracts">
      <p className="text-xs text-ink-2">Treasury income from exports: <span className="tabular text-ink">{money(total)}</span> a year.</p>
      {list.map((c) => {
        const e = yearlyEffects(w, c, c.buyer);
        return (
          <section key={c.id} className="rounded-sm border border-line-strong p-2 text-xs">
            <div className="flex items-center gap-2"><Flag code={w.countries[c.buyer]?.flag ?? null} name={e.buyer} size={18} /><span className="flex-1 font-medium text-ink">{GOOD_LABEL[c.good]} to {e.buyer}</span><span className="text-ink-3">until {formatDate(c.until)}</span></div>
            <p className="mt-1 text-ink-2">{describeTerms(w, c, c.buyer)}.</p>
            <p className="mt-0.5 text-ink-3">{effectLine(e)}</p>
            <div className="mt-1.5">
              {arm === c.id
                ? <span className="flex gap-1.5"><Button className="!py-0.5 text-[11px]" onClick={() => { g.perform([{ type: "contract_cancel", contract: c.id }]); setArm(null); }}>Break it: relations −10, credibility −3</Button><Button variant="ghost" className="!py-0.5 text-[11px]" onClick={() => setArm(null)}>Keep</Button></span>
                : <Button variant="ghost" className="!py-0.5 text-[11px]" onClick={() => setArm(c.id)}>Cancel contract…</Button>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function effectLine(e: ReturnType<typeof yearlyEffects>) {
  const parts = [`Treasury +${money(e.treasury)}/yr`];
  if (e.kits) parts.push(`${e.kits}k sets of equipment/yr`);
  if (e.tech) parts.push(`technology +${e.tech}/yr`);
  if (e.inflation) parts.push(`inflation −${e.inflation}/yr`);
  if (e.growth) parts.push(`growth +${e.growth} once`);
  return parts.join(" · ");
}

function Talk({ w, talk }: { w: WorldState; talk: TradeTalk }) {
  const g = useGame();
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [talk.log.length]);
  const b = w.countries[talk.buyer];
  const d = talk.draft;
  const open = talk.status === "open";
  const a = assessTrade(w, talk.buyer, d, talk.rounds);
  const e = yearlyEffects(w, d, talk.buyer);
  const free = supplyOf(w).find((x) => x.good === d.good)?.free ?? 0;
  const maxVal = Math.max(0.2, Math.round(Math.min(free, Math.max(0.5, demand(w, talk.buyer, d.good)) * 2) * 10) / 10);
  const act = (x: unknown) => { const r = g.perform([x]); if (r.errors.length) useGame.setState({ notice: r.errors[0] }); };
  const set = (patch: Record<string, unknown>) => act({ type: "trade_draft", ...patch });
  const send = () => { if (!text.trim()) return; act({ type: "trade_propose", text }); setText(""); };
  const leave = () => act({ type: "trade_leave" });
  const res = theirResource(w, talk.buyer);
  return (
    <div className="scroll-thin grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_1fr] md:overflow-hidden" data-testid="trade-talk">
      <div className="scroll-thin space-y-3 border-line p-3 md:min-h-0 md:overflow-y-auto md:border-r">
        <div className="flex items-center gap-2"><Flag code={b.flag} name={b.name} size={22} /><div className="flex-1 text-sm font-semibold">{GOOD_LABEL[d.good]} for {b.name}</div><Button variant="ghost" className="!py-0.5 text-[11px]" onClick={leave}>{open ? "Leave talks" : "Back to market"}</Button></div>
        {open ? (
          <>
            <Slider label="Volume a year" value={d.value} min={0.1} max={maxVal} step={maxVal > 20 ? 0.5 : 0.1} fmt={money} onChange={(v) => set({ value: v })} />
            <Slider label="Price versus world price" value={d.premium} min={-30} max={50} step={1} fmt={(v) => `${v >= 0 ? "+" : ""}${v}%`} onChange={(v) => set({ premium: v })} />
            <Slider label="Contract length" value={d.years} min={1} max={10} step={1} fmt={(v) => `${v} year${v === 1 ? "" : "s"}`} onChange={(v) => set({ years: v })} />
            <label className="block text-xs">
              <span className="label mb-1 block">Payment</span>
              <select value={d.pay} onChange={(ev) => set({ pay: ev.target.value as PayKind })} aria-label="Payment" className="w-full rounded-sm border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink">
                {payOptions(w, talk.buyer).map((p) => <option key={p} value={p}>{p === "resource" && res ? `Their ${RESOURCE_LABEL[res].toLowerCase()}` : PAY_LABEL[p]}</option>)}
              </select>
            </label>
            <p className="text-[11px] text-ink-3">{effectLine(e)}</p>
            <section className="rounded-sm border border-line p-2" data-testid="trade-assessment">
              <div className="flex justify-between text-xs"><span className="text-ink-2">Their view</span><span className={cx("font-medium", VERDICT[a.verdict][1])}>{VERDICT[a.verdict][0]}</span></div>
              <ul className="mt-1 space-y-0.5 text-[11px]">
                {a.factors.slice(1).map((f) => <li key={f.label} className="flex justify-between gap-2"><span className="text-ink-2">{f.label}</span><span className={cx("tabular", f.value >= 0 ? "text-ok" : "text-danger")}>{f.value > 0 ? "+" : ""}{f.value}</span></li>)}
              </ul>
            </section>
            <Button variant="primary" className="!py-1 text-xs" onClick={() => act({ type: "trade_propose" })}>Propose these terms</Button>
            {talk.counter && (
              <section className="rounded-sm border border-warn/50 p-2 text-xs" data-testid="trade-counter">
                <Badge tone="warn">Counter-offer</Badge>
                <p className="mt-1 text-ink-2">{describeTerms(w, talk.counter, talk.buyer)}.</p>
                <div className="mt-1.5 flex gap-1.5">
                  <Button className="!py-1 text-xs" onClick={() => act({ type: "trade_accept_counter" })}>Accept</Button>
                  <Button variant="ghost" className="!py-1 text-xs" onClick={() => set({ ...talk.counter })}>Edit from it</Button>
                </div>
              </section>
            )}
          </>
        ) : <p className={cx("rounded-sm border px-3 py-2 text-sm", talk.status === "signed" ? "border-ok/50" : "border-danger/50")}>{talk.status === "signed" ? "Contract signed. It appears under Contracts." : "The talks have broken down."}</p>}
      </div>
      <div className="flex flex-col border-t border-line p-3 md:min-h-0 md:border-t-0">
        <div ref={logRef} className="scroll-thin max-h-64 space-y-1.5 overflow-y-auto md:max-h-none md:min-h-0 md:flex-1" data-testid="trade-log">
          {talk.log.map((m, i) => (
            <div key={i} className={cx("rounded-md px-2.5 py-1.5 text-xs", m.who === "us" ? "ml-6 bg-accent-dim/60 text-ink" : "mr-6 border border-line bg-raised text-ink-2")}>
              {m.who === "them" && <span className="label mb-0.5 block">{b.name}</span>}{m.text}
            </div>
          ))}
        </div>
        {open && (
          <form className="mt-2 flex gap-1.5" onSubmit={(ev) => { ev.preventDefault(); send(); }}>
            <input value={text} onChange={(ev) => setText(ev.target.value)} aria-label="Offer" placeholder="e.g. 4 bn a year for 5 years at 10% above market"
              className="min-w-0 flex-1 rounded-sm border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none" />
            <Button type="submit" variant="primary">Send</Button>
          </form>
        )}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block text-xs">
      <div className="flex justify-between"><span className="text-ink">{label}</span><span className="tabular">{fmt(value)}</span></div>
      <input type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-[var(--color-accent)]" />
    </label>
  );
}
