"use client";
/**
 * Statskassan i gränssnittet:
 * - TreasuryButton: kassaläget i toppraden, öppnar fönstret.
 * - Treasury: översikt (utrymme, skäl, kostnadslogg), årsbudget (reglage + omröstning) och skuldkris
 *   (åtstramningar, långivare i chatt, betalningsinställelse).
 * - SpendToast: kort notis när pengar dras eller kommer in.
 * Allt ändras via motoråtgärder (store.perform).
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatDate } from "@/engine/date";
import {
  BUDGET_GAP_DAYS, LEVEL_LABEL, MEASURES, budgetAvailable, budgetEffects, budgetSupport, covered, fiscalRoom, lenders,
  type BudgetPlan, type FiscalLevel, type LedgerEntry,
} from "@/engine/treasury";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { fmtUsdBn } from "@/ui/format";
import { Badge, Button, Flag, Icon, IconButton, cx } from "@/ui/primitives";

const TONE: Record<FiscalLevel, "ok" | "accent" | "warn" | "danger"> = { healthy: "ok", stretched: "accent", strained: "warn", broke: "danger" };
const BAR: Record<FiscalLevel, string> = { healthy: "bg-ok", stretched: "bg-accent", strained: "bg-warn", broke: "bg-danger" };
const sgn = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}`;

export function TreasuryButton() {
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!w) return null;
  const f = fiscalRoom(w, w.playerId);
  const crisis = w.debtCrisis?.status === "active";
  return (
    <button onClick={() => useGame.setState({ treasury: crisis ? "debt" : "overview", paused: true })} data-testid="treasury-button" title="Treasury and budget"
      className={cx("flex items-center gap-1.5 rounded-sm border px-2 py-1.5 text-[11px] transition-colors duration-150 hover:text-ink",
        crisis || f.level === "broke" ? "border-danger/60 text-danger" : f.level === "strained" ? "border-warn/60 text-warn" : "border-line-strong text-ink-2")}>
      <Icon name="bank" size={15} />
      <span className="hidden sm:inline">{crisis ? "Debt crisis" : `Treasury ${f.score}`}</span>
    </button>
  );
}

export function Treasury() {
  const tab = useGame((s) => s.treasury);
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!w || !tab || typeof document === "undefined") return null;
  const close = () => useGame.setState({ treasury: null });
  const crisis = w.debtCrisis?.status === "active";
  const tabs: [NonNullable<typeof tab>, string][] = [["overview", "Overview"], ["budget", "Yearly budget"], ...(crisis ? [["debt", "Debt crisis"] as [NonNullable<typeof tab>, string]] : [])];
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={close}>
      <div className="fade-in flex h-[min(720px,94dvh)] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Treasury" data-testid="treasury">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Icon name="bank" size={18} className="text-ink-2" />
          <div className="flex-1 text-sm font-semibold">Treasury · {w.countries[w.playerId].name}</div>
          <IconButton icon="close" label="Close treasury" onClick={close} className="h-7 w-7" />
        </div>
        <div className="flex border-b border-line px-2" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => useGame.setState({ treasury: id })}
              className={cx("-mb-px border-b-2 px-3 py-2 text-xs transition-colors duration-150", tab === id ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink-2", id === "debt" && "text-danger")}>{label}</button>
          ))}
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
          {tab === "overview" && <Overview w={w} />}
          {tab === "budget" && <Budget w={w} />}
          {tab === "debt" && (crisis ? <Debt w={w} /> : <p className="text-sm text-ink-2">There is no debt crisis right now.</p>)}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Room({ w }: { w: WorldState }) {
  const f = fiscalRoom(w, w.playerId);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-xs text-ink-2">Fiscal room</span>
        <span className="flex items-center gap-2"><Badge tone={TONE[f.level]}>{LEVEL_LABEL[f.level]}</Badge><span className="tabular text-sm font-semibold">{f.score}/100</span></span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-sm bg-raised"><div className={cx("h-full transition-[width] duration-200", BAR[f.level])} style={{ width: `${f.score}%` }} /></div>
      <ul className="mt-2 space-y-0.5 text-xs text-ink-2">{f.reasons.map((r) => <li key={r}>· {r}</li>)}</ul>
    </div>
  );
}

const EFFECTS: Record<FiscalLevel, string> = {
  healthy: "We can afford what we decide. New armies get full size and normal training.",
  stretched: "Everything costs 25% more. New armies are about a quarter smaller and somewhat worse trained.",
  strained: "Everything costs 60% more. New armies are half the size with poor training and equipment; air strikes and mobilization lose effect.",
  broke: "Everything costs more than double. New armies are tiny and badly equipped, strikes lack munitions, spies lack money. If it lasts, markets stop lending to us.",
};

function Overview({ w }: { w: WorldState }) {
  const s = w.countries[w.playerId].stats;
  const f = fiscalRoom(w, w.playerId);
  const ledger = [...(w.ledger ?? [])].reverse().slice(0, 20);
  return (
    <div className="space-y-4">
      <Room w={w} />
      <p className={cx("rounded-sm border px-3 py-2 text-xs", f.level === "healthy" ? "border-line text-ink-2" : f.level === "broke" ? "border-danger/50 text-ink" : "border-warn/50 text-ink")}>{EFFECTS[f.level]}</p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <Fact k="Public debt" v={`${Math.round(s.debt)}% of GDP`} sub={fmtUsdBn((s.debt / 100) * s.gdp)} />
        <Fact k="Yearly balance" v={`${sgn(s.budgetBalance)}% of GDP`} sub={fmtUsdBn((s.budgetBalance / 100) * s.gdp)} tone={s.budgetBalance < -4 ? "danger" : s.budgetBalance < -2 ? "warn" : undefined} />
        <Fact k="Defense budget" v={`${s.defenseSpending.toFixed(1)}% of GDP`} sub={`Readiness ${Math.round(s.readiness)}`} />
      </dl>
      <section>
        <h3 className="label mb-1">Recent spending and income</h3>
        {!ledger.length && <p className="text-xs text-ink-3">Nothing yet. Armies, strikes, aid, investments and crisis costs show up here.</p>}
        <ul className="divide-y divide-line text-xs" data-testid="ledger">
          {ledger.map((e, i) => <LedgerRow key={i} e={e} />)}
        </ul>
      </section>
      <div className="flex justify-end"><Button variant="primary" onClick={() => useGame.setState({ treasury: "budget" })}>Open the yearly budget</Button></div>
    </div>
  );
}

function LedgerRow({ e }: { e: LedgerEntry }) {
  return (
    <li className="flex items-baseline gap-2 py-1">
      <span className="tabular w-20 shrink-0 text-ink-3">{formatDate(e.date)}</span>
      <span className="min-w-0 flex-1 truncate text-ink-2">{e.label}</span>
      <span className={cx("tabular shrink-0", e.pct > 0 ? "text-danger" : "text-ok")}>{e.pct > 0 ? "−" : "+"}{fmtUsdBn(Math.abs(e.bn))}</span>
    </li>
  );
}

function Fact({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "warn" | "danger" }) {
  return (
    <div className="rounded-sm border border-line px-2 py-1.5">
      <dt className="text-[10px] tracking-wide text-ink-3 uppercase">{k}</dt>
      <dd className={cx("tabular text-sm", tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-ink")}>{v}</dd>
      {sub && <dd className="tabular text-[11px] text-ink-3">{sub}</dd>}
    </div>
  );
}

const SLIDERS: { key: keyof BudgetPlan; label: string; hint: string; min: number; max: number }[] = [
  { key: "tax", label: "Taxes", hint: "More revenue; slows growth and is unpopular", min: -2, max: 2 },
  { key: "welfare", label: "Welfare and services", hint: "Popular and stabilizing; cuts anger voters", min: -2, max: 2 },
  { key: "defense", label: "Defense", hint: "Raises readiness over time", min: -1, max: 1 },
  { key: "invest", label: "Investment", hint: "Infrastructure and research: long-term growth", min: -1, max: 1.5 },
];

function Budget({ w }: { w: WorldState }) {
  const g = useGame();
  const [p, setP] = useState<BudgetPlan>({ tax: 0, welfare: 0, defense: 0, invest: 0 });
  const [result, setResult] = useState<string | null>(null);
  const av = budgetAvailable(w, w.playerId);
  const e = budgetEffects(w, w.playerId, p);
  const sup = budgetSupport(w, w.playerId, p);
  const s = w.countries[w.playerId].stats;
  const after = s.budgetBalance + e.balance;
  const submit = () => {
    const r = g.perform([{ type: "budget_propose", ...p }]);
    setResult(r.errors[0] ?? r.effects[0] ?? null);
  };
  const line = (label: string, v: number, unit = "", good = v > 0, d = 1) => v !== 0 && <li className={good ? "text-ok" : "text-danger"}>{label} {sgn(v, d)}{unit}</li>;
  return (
    <div className="space-y-4" data-testid="budget">
      <p className="text-xs text-ink-2">Set next year&apos;s budget. Changes are in percent of GDP per year and last until the next budget. {sup.decree ? "Our government rules by decree – no vote is needed, but unpopular budgets cost stability." : "Parliament must approve it; a rejected budget costs approval and can only be retried after a month."} One budget per {Math.round(BUDGET_GAP_DAYS / 30)} months.</p>
      {!av.ok && <p className="rounded-sm border border-warn/50 px-3 py-2 text-xs text-ink">{av.reason}</p>}
      <div className="space-y-3">
        {SLIDERS.map((sl) => {
          const v = p[sl.key] as number;
          return (
            <label key={sl.key} className="block">
              <div className="flex justify-between text-xs"><span className="text-ink">{sl.label} <span className="text-ink-3">· {sl.hint}</span></span><span className="tabular font-medium">{sgn(v)}%</span></div>
              <input type="range" min={sl.min} max={sl.max} step={0.5} value={v} disabled={!av.ok} aria-label={sl.label}
                onChange={(ev) => { setResult(null); setP({ ...p, [sl.key]: Number(ev.target.value) }); }} className="mt-1 w-full accent-[var(--color-accent)]" />
            </label>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-sm border border-line p-2">
          <h3 className="label mb-1">What it does</h3>
          <ul className="space-y-0.5 text-xs">
            <li className={cx("tabular", after < -4 ? "text-danger" : after < -2 ? "text-warn" : "text-ink")}>Yearly balance {sgn(s.budgetBalance)}% → {sgn(after)}% of GDP</li>
            {line("Approval", e.approval)}
            {line("Growth this year", e.growth, " pp", undefined, 2)}
            {line("Long-term growth", e.potential, " pp", undefined, 2)}
            {line("Defense spending", e.defense, "% of GDP")}
            {line("Stability", e.stability)}
            {e.inflation > 0 && <li className="text-danger">Inflation +{e.inflation.toFixed(1)}</li>}
            {e.balance === 0 && <li className="text-ink-3">No change – move the sliders.</li>}
          </ul>
        </section>
        <section className="rounded-sm border border-line p-2">
          <h3 className="label mb-1">{sup.decree ? "Decree" : "Parliament"}</h3>
          {!sup.decree && (
            <>
              <div className="flex justify-between text-xs"><span className="text-ink-2">Expected support</span><span className={cx("tabular font-medium", sup.support > 55 ? "text-ok" : sup.support >= 48 ? "text-warn" : "text-danger")}>{sup.support}%</span></div>
              <div className="relative mt-1 h-2 overflow-hidden rounded-sm bg-raised">
                <div className={cx("h-full transition-[width] duration-200", sup.support > 55 ? "bg-ok" : sup.support >= 48 ? "bg-warn" : "bg-danger")} style={{ width: `${sup.support}%` }} />
                <div className="absolute inset-y-0 left-1/2 w-px bg-ink-3" />
              </div>
              <p className="mt-1 text-[11px] text-ink-3">The final vote can differ by a few points.</p>
            </>
          )}
          <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">{sup.notes.map((n) => <li key={n}>· {n}</li>)}</ul>
          {!sup.decree && (
            <div className="mt-2 space-y-1 text-xs">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!p.regional} disabled={!av.ok} onChange={(ev) => setP({ ...p, regional: ev.target.checked })} /> Promise regional funds (+support, costs 0.2% of GDP)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!p.confidence} disabled={!av.ok} onChange={(ev) => setP({ ...p, confidence: ev.target.checked })} /> Make it a confidence vote (+support, heavy loss if it fails)</label>
            </div>
          )}
        </section>
      </div>
      {result && <p className="rounded-sm border border-line-strong px-3 py-2 text-sm text-ink" data-testid="budget-result">{result}</p>}
      <div className="flex justify-end gap-2">
        <Button onClick={() => { setP({ tax: 0, welfare: 0, defense: 0, invest: 0 }); setResult(null); }} disabled={!av.ok}>Reset</Button>
        <Button variant="primary" onClick={submit} disabled={!av.ok || (e.balance === 0 && p.tax === 0 && p.welfare === 0 && p.defense === 0 && p.invest === 0)}>{sup.decree ? "Enact budget" : "Put to a vote"}</Button>
      </div>
    </div>
  );
}

function Debt({ w }: { w: WorldState }) {
  const g = useGame();
  const d = w.debtCrisis!;
  const [msg, setMsg] = useState<string | null>(null);
  const [lender, setLender] = useState<string | null>(null);
  const [confirmDefault, setConfirmDefault] = useState(false);
  const cov = covered(d);
  const pct = Math.min(100, Math.round((cov / d.target) * 100));
  const ls = lenders(w);
  const act = (a: unknown) => { const r = g.perform([a]); setMsg(r.errors[0] ?? r.effects[0] ?? null); };
  return (
    <div className="space-y-4" data-testid="debt-crisis">
      <div className="rounded-sm border border-danger/50 px-3 py-2 text-xs text-ink">
        Markets no longer lend to us. Every month: growth −0.25, approval −1.2 and emergency interest on the debt. Close a funding gap of <strong>{d.target}% of GDP</strong> by {formatDate(d.deadline)} with savings and rescue loans – or the state defaults.
      </div>
      <div>
        <div className="flex justify-between text-xs"><span className="text-ink-2">Gap covered</span><span className={cx("tabular font-medium", pct >= 100 ? "text-ok" : pct >= 50 ? "text-warn" : "text-danger")}>{cov.toFixed(1)} of {d.target}% of GDP</span></div>
        <div className="mt-1 h-2 overflow-hidden rounded-sm bg-raised"><div className={cx("h-full transition-[width] duration-200", pct >= 100 ? "bg-ok" : pct >= 50 ? "bg-warn" : "bg-danger")} style={{ width: `${pct}%` }} /></div>
      </div>
      {msg && <p className="rounded-sm border border-line-strong px-3 py-2 text-xs text-ink">{msg}</p>}
      <section>
        <h3 className="label mb-1">Savings – each is permanent</h3>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {MEASURES.map((m) => {
            const done = d.measures.includes(m.id);
            const na = m.available && !m.available(w, w.playerId);
            return (
              <button key={m.id} disabled={done || !!na} onClick={() => act({ type: "debt_measure", measure: m.id })} data-testid={`measure-${m.id}`}
                className={cx("rounded-sm border px-2 py-1.5 text-left text-xs transition-colors duration-150", done ? "border-ok/50 bg-raised" : na ? "border-line opacity-50" : "border-line-strong hover:border-ink-3")}>
                <div className="flex justify-between gap-2"><span className="font-medium text-ink">{m.label}</span><span className="tabular text-ok">+{m.saving}%</span></div>
                <div className="text-ink-3">{done ? "Decided" : na ? "Not possible for us" : m.text}</div>
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h3 className="label mb-1">Rescue loans – negotiate</h3>
        <p className="mb-1 text-[11px] text-ink-3">Loans can cover at most 60% of the gap – the rest must be saved.</p>
        {!ls.length && <p className="text-xs text-ink-3">No rich country is friendly enough – or willing to lend more.</p>}
        <ul className="space-y-1">
          {ls.map((l) => {
            const st = d.talks[l.id];
            const c = w.countries[l.id];
            return (
              <li key={l.id} className="flex items-center gap-2 rounded-sm border border-line px-2 py-1.5 text-xs">
                <Flag code={c.flag} name={c.name} size={20} />
                <div className="min-w-0 flex-1"><div className="text-ink">{c.name} · up to {l.cover}% of GDP</div><div className="truncate text-ink-3">Wants {l.demand}</div></div>
                {st?.done ? <Badge tone="ok">Loan agreed</Badge> : <Button className="!py-1 text-xs" onClick={() => setLender(l.id)}>Negotiate</Button>}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="border-t border-line pt-3">
        {!confirmDefault
          ? <Button variant="danger" onClick={() => setConfirmDefault(true)}>Stop paying our creditors…</Button>
          : (
            <div className="rounded-sm border border-danger/60 p-2 text-xs text-ink">
              Default: 30% of the debt is written off, but growth −4, approval −8, stability −8, inflation +6, credibility −20, lenders turn against us and nobody lends to us for three years.
              <div className="mt-2 flex gap-2"><Button variant="danger" onClick={() => act({ type: "debt_default" })}>Default</Button><Button onClick={() => setConfirmDefault(false)}>Cancel</Button></div>
            </div>
          )}
      </section>
      {lender && <LoanChat w={w} lender={lender} onClose={() => setLender(null)} />}
    </div>
  );
}

const LOAN_SUGGESTIONS = [
  { label: "Interest", text: "We pay 5% interest." },
  { label: "Reforms", text: "We will carry out reforms and budget discipline." },
  { label: "Support", text: "We will support you politically at the UN." },
  { label: "Access", text: "Your companies get access to our markets." },
  { label: "Base", text: "You may use a military base on our territory." },
  { label: "Short loan", text: "A 3-year loan." },
];

function LoanChat({ w, lender, onClose }: { w: WorldState; lender: string; onClose: () => void }) {
  const g = useGame();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const st = w.debtCrisis?.talks[lender];
  const n = st?.log.length ?? 0;
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [n]);
  const c = w.countries[lender];
  const closed = !!st?.closedUntil && st.closedUntil > w.date;
  const send = (t: string) => {
    if (!t.trim()) return;
    const r = g.perform([{ type: "debt_loan_talk", lender, text: t }]);
    setError(r.errors[0] ?? null);
    if (!r.errors.length) setText("");
  };
  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-3" onClick={onClose}>
      <div className="fade-in flex h-[min(600px,92dvh)] w-full max-w-lg flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Loan talks with ${c.name}`} data-testid="loan-chat">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Flag code={c.flag} name={c.name} size={22} />
          <div className="min-w-0 flex-1 text-sm font-semibold">Loan talks with {c.name}</div>
          <IconButton icon="close" label="Close talks" onClick={onClose} className="h-7 w-7" />
        </div>
        <div ref={ref} className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          <p className="text-xs text-ink-3">Offer interest, reforms, political support, market access or a base. Lenders who are our allies ask less. Savings we have already decided make every lender more willing.</p>
          {(st?.log ?? []).map((m, i) => (
            <div key={i} className={cx("max-w-[85%] rounded-md px-3 py-2 text-sm", m.who === "us" ? "ml-auto bg-accent-dim/60 text-ink" : "border border-line bg-raised text-ink-2")}>
              {m.who === "them" && <span className="label mb-0.5 block">{c.name}</span>}{m.text}
            </div>
          ))}
          {st?.done && <div className="rounded-sm border border-ok/50 px-3 py-2 text-sm text-ink">Loan agreed. The interest is added to our yearly budget.</div>}
        </div>
        {!st?.done && (
          <div className="border-t border-line p-2">
            <div className="mb-2 flex flex-wrap gap-1">
              {LOAN_SUGGESTIONS.map((s) => <button key={s.label} onClick={() => setText((t) => (t ? `${t.trim()} ` : "") + s.text)} className="rounded-sm border border-line px-2 py-0.5 text-[11px] text-ink-2 hover:border-line-strong hover:text-ink">{s.label}</button>)}
            </div>
            {error && <p className="mb-1 text-xs text-danger">{error}</p>}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <input aria-label="Offer" disabled={closed} value={text} onChange={(e) => setText(e.target.value)} placeholder={closed ? `They will not talk until ${formatDate(st!.closedUntil!)}` : "e.g. “We pay 4% interest and carry out reforms”"}
                className="min-w-0 flex-1 rounded-sm border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent/60" />
              <Button type="submit" variant="primary" disabled={closed || !text.trim()}>Send</Button>
            </form>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Kort notis när statskassan belastas (eller får intäkter). */
export function SpendToast() {
  const w = useGame((s) => s.world);
  const rev = useGame((s) => s.rev);
  const seen = useRef<string | null>(null);
  const [shown, setShown] = useState<LedgerEntry | null>(null);
  useEffect(() => {
    const list = w?.ledger ?? [];
    const last = list.at(-1);
    const key = `${list.length}|${last?.date}|${last?.label}|${last?.bn}`;
    if (seen.current === null) { seen.current = key; return; }
    if (key !== seen.current && last && last.date === w?.date && Math.abs(last.pct) >= 0.05) {
      setShown(last);
      const t = setTimeout(() => setShown(null), 5000);
      seen.current = key;
      return () => clearTimeout(t);
    }
    seen.current = key;
  }, [w, rev]);
  if (!shown || !w) return null;
  return (
    <button onClick={() => useGame.setState({ treasury: "overview" })} data-testid="spend-toast"
      className="fade-in pointer-events-auto absolute bottom-3 left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-sm border border-line-strong bg-panel/95 px-3 py-1.5 text-xs shadow-overlay">
      <Icon name="bank" size={14} className="text-ink-3" />
      <span className="truncate text-ink-2">{shown.label}</span>
      <span className={cx("tabular", shown.pct > 0 ? "text-danger" : "text-ok")}>{shown.pct > 0 ? "−" : "+"}{fmtUsdBn(Math.abs(shown.bn))}</span>
      <span className="text-ink-3">· treasury {fiscalRoom(w, w.playerId).score}</span>
    </button>
  );
}
