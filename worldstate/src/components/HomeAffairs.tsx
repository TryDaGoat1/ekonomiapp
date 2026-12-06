"use client";
/**
 * Inrikes: historik (små diagram), valrörelse och protester. Dessutom en kort notis för resultat av
 * åtgärder och en introduktion för nya spelare. Allt ändras via motoråtgärder (store.perform).
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { placeName } from "@/engine/armies";
import { addDays, formatDate, daysBetween } from "@/engine/date";
import {
  CAUSE_LABEL, DEBATE, ISSUE_LABEL, MAX_RALLIES, activeProtests, campaignOf, issueAppeal, playerCities, poll, responseView,
  type Issue, type ProtestResponse,
} from "@/engine/domestic";
import type { Snapshot } from "@/engine/history";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { fmtUsdBn } from "@/ui/format";
import { Badge, Button, Icon, IconButton, cx } from "@/ui/primitives";
import HomeMilitary from "./HomeMilitary";
import HomeOverview from "./HomeOverview";

type Tab = "overview" | "military" | "history" | "campaign" | "protests";

export function HomeButton() {
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!w) return null;
  const n = activeProtests(w).length;
  const camp = !!campaignOf(w);
  return (
    <button onClick={() => useGame.setState({ home: camp ? "campaign" : n ? "protests" : "overview", paused: true })} data-testid="home-button" title="Home: key figures, military, history, elections and protests"
      className={cx("relative flex items-center gap-1.5 rounded-sm border px-2 py-1.5 text-[11px] transition-colors duration-150 hover:text-ink", n ? "border-warn/60 text-warn" : camp ? "border-accent/60 text-accent" : "border-line-strong text-ink-2")}>
      <Icon name="home" size={15} />
      <span className="hidden sm:inline">{camp ? "Election" : n ? `Protests ${n}` : "Home"}</span>
    </button>
  );
}

export default function HomeAffairs() {
  const tab = useGame((s) => s.home);
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!w || !tab || typeof document === "undefined") return null;
  const close = () => useGame.setState({ home: null });
  const camp = campaignOf(w);
  const tabs: [Tab, string][] = [["overview", "Overview"], ["military", "Military"], ["history", "History"], ["campaign", camp ? "Election campaign" : "Elections"], ["protests", `Protests${activeProtests(w).length ? ` (${activeProtests(w).length})` : ""}`]];
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={close}>
      <div className="fade-in flex h-[min(720px,94dvh)] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Home affairs" data-testid="home-affairs">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Icon name="home" size={18} className="text-ink-2" />
          <div className="flex-1 text-sm font-semibold">Home affairs · {w.countries[w.playerId].name}</div>
          <IconButton icon="close" label="Close home affairs" onClick={close} className="h-7 w-7" />
        </div>
        <div className="scroll-thin flex overflow-x-auto border-b border-line px-2" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => useGame.setState({ home: id })}
              className={cx("-mb-px shrink-0 border-b-2 px-3 py-2 text-xs whitespace-nowrap transition-colors duration-150", tab === id ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink-2")}>{label}</button>
          ))}
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
          {tab === "overview" && <HomeOverview w={w} />}
          {tab === "military" && <HomeMilitary w={w} />}
          {tab === "history" && <History w={w} />}
          {tab === "campaign" && <CampaignTab w={w} />}
          {tab === "protests" && <Protests w={w} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- Historik ----------

const SERIES: { key: keyof Snapshot; label: string; fmt: (v: number) => string }[] = [
  { key: "gdp", label: "GDP", fmt: (v) => fmtUsdBn(v) },
  { key: "growth", label: "Growth (%)", fmt: (v) => `${v.toFixed(1)}%` },
  { key: "debt", label: "Public debt (% of GDP)", fmt: (v) => `${Math.round(v)}%` },
  { key: "room", label: "Fiscal room", fmt: (v) => `${Math.round(v)}/100` },
  { key: "approval", label: "Approval", fmt: (v) => String(Math.round(v)) },
  { key: "stability", label: "Stability", fmt: (v) => String(Math.round(v)) },
  { key: "inflation", label: "Inflation (%)", fmt: (v) => `${v.toFixed(1)}%` },
  { key: "military", label: "Military strength", fmt: (v) => String(Math.round(v)) },
];

function History({ w }: { w: WorldState }) {
  const h = w.history ?? [];
  if (h.length < 2) return <p className="text-sm text-ink-2">The history fills in month by month. Come back after a couple of months of play.</p>;
  return (
    <div>
      <p className="mb-3 text-xs text-ink-3">One point per month since {formatDate(h[0].d)}. Hover a chart to read a month.</p>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="history">
        {SERIES.map((s) => <Spark key={s.key} data={h} k={s.key} label={s.label} fmt={s.fmt} />)}
      </div>
    </div>
  );
}

function Spark({ data, k, label, fmt }: { data: Snapshot[]; k: keyof Snapshot; label: string; fmt: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const vals = data.map((d) => Number(d[k]));
  const W = 300, H = 90, pad = 4;
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max - min < 1e-6) { min -= 1; max += 1; }
  const x = (i: number) => pad + (i / Math.max(1, vals.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - min) / (max - min)) * (H - pad * 2);
  const line = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const i = hover ?? vals.length - 1;
  return (
    <figure className="rounded-sm border border-line p-2">
      <figcaption className="flex justify-between text-xs"><span className="text-ink-2">{label}</span><span className="tabular text-ink">{fmt(vals[i])} <span className="text-ink-3">{formatDate(data[i].d)}</span></span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-[90px] w-full text-accent" role="img" aria-label={`${label}: from ${fmt(vals[0])} to ${fmt(vals.at(-1)!)}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const t = (e.clientX - r.left) / r.width; setHover(Math.max(0, Math.min(vals.length - 1, Math.round(t * (vals.length - 1))))); }}>
        <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} className="text-line" stroke="currentColor" strokeWidth={1} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={x(i)} x2={x(i)} y1={pad} y2={H - pad} className="text-ink-3" stroke="currentColor" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
        <circle cx={x(i)} cy={y(vals[i])} r={4} fill="currentColor" className="stroke-panel" strokeWidth={2} />
      </svg>
      <div className="flex justify-between text-[10px] text-ink-3"><span>{fmt(min)}</span><span>{fmt(max)}</span></div>
    </figure>
  );
}

// ---------- Valrörelse ----------

function CampaignTab({ w }: { w: WorldState }) {
  const g = useGame();
  const c = campaignOf(w);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const country = w.countries[w.playerId];
  if (!c) {
    return <p className="text-sm text-ink-2">{country.stats.democracy < 35 ? "Our country holds no competitive elections." : country.nextElection ? `Next election: ${formatDate(country.nextElection)}. The campaign starts 90 days before.` : "No election is scheduled."}</p>;
  }
  const act = (a: Record<string, unknown>) => { const r = g.perform([{ type: "campaign", ...a }]); setMsg(r.errors[0] ?? r.effects[0] ?? null); };
  const pl = poll(w);
  const days = daysBetween(w.date, c.election);
  const debateOpen = days <= 30;
  const q = c.debate.length;
  return (
    <div className="space-y-4" data-testid="campaign">
      <div>
        <div className="flex justify-between text-xs"><span className="text-ink-2">Election {formatDate(c.election)} · {days} days left</span><span className={cx("tabular font-medium", pl.chance >= 0.55 ? "text-ok" : pl.chance >= 0.45 ? "text-warn" : "text-danger")}>{Math.round(pl.chance * 100)}% chance to win</span></div>
        <div className="relative mt-1 h-2 overflow-hidden rounded-sm bg-raised">
          <div className={cx("h-full transition-[width] duration-200", pl.chance >= 0.55 ? "bg-ok" : pl.chance >= 0.45 ? "bg-warn" : "bg-danger")} style={{ width: `${pl.chance * 100}%` }} />
          <div className="absolute inset-y-0 left-1/2 w-px bg-ink-3" />
        </div>
        <ul className="mt-1.5 space-y-0.5 text-[11px]">{pl.parts.map((p) => <li key={p.label} className="flex justify-between gap-2"><span className="text-ink-2">{p.label}</span><span className={cx("tabular", p.value >= 0 ? "text-ok" : "text-danger")}>{p.value > 0 ? "+" : ""}{p.value.toFixed(1)}</span></li>)}</ul>
      </div>
      {msg && <p className="rounded-sm border border-line-strong px-3 py-2 text-xs text-ink">{msg}</p>}
      <section>
        <h3 className="label mb-1">1 · Campaign themes {c.issues.length ? "" : "– pick two"}</h3>
        {c.issues.length ? <div className="flex gap-1.5">{c.issues.map((i) => <Badge key={i} tone="accent">{ISSUE_LABEL[i]}</Badge>)}</div> : (
          <>
            <p className="mb-1.5 text-[11px] text-ink-3">Voters judge us on our record in the issues we raise. Pick issues where we have results to show.</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(Object.keys(ISSUE_LABEL) as Issue[]).map((i) => {
                const a = issueAppeal(w, i);
                const on = issues.includes(i);
                return (
                  <button key={i} onClick={() => setIssues(on ? issues.filter((x) => x !== i) : [...issues, i].slice(-2))} aria-pressed={on}
                    className={cx("rounded-sm border px-2 py-1.5 text-left text-xs transition-colors duration-150", on ? "border-accent bg-accent-dim/40" : "border-line-strong hover:border-ink-3")}>
                    <div className="flex justify-between"><span className="font-medium text-ink">{ISSUE_LABEL[i]}</span><span className={cx("tabular", a.value >= 0 ? "text-ok" : "text-danger")}>{a.value > 0 ? "+" : ""}{a.value}</span></div>
                    <div className="text-ink-3">{a.why}</div>
                  </button>
                );
              })}
            </div>
            <Button variant="primary" className="mt-2 !py-1 text-xs" disabled={issues.length !== 2} onClick={() => act({ issues })}>Launch the campaign</Button>
          </>
        )}
      </section>
      <section>
        <h3 className="label mb-1">2 · Rallies ({c.rallies.length}/{MAX_RALLIES}, one per week)</h3>
        <p className="mb-1.5 text-[11px] text-ink-3">Big crowds help – but a rally where people are protesting backfires.</p>
        <div className="flex flex-wrap gap-1">
          {playerCities(w, 10).map((city) => {
            const done = c.rallies.includes(city.pid);
            const unrest = activeProtests(w).some((p) => p.pid === city.pid);
            return <button key={city.pid} disabled={done || c.rallies.length >= MAX_RALLIES} onClick={() => act({ rally: city.pid })}
              className={cx("rounded-sm border px-2 py-0.5 text-[11px] transition-colors duration-150", done ? "border-ok/50 text-ok" : unrest ? "border-warn/60 text-warn" : "border-line text-ink-2 hover:border-line-strong hover:text-ink", "disabled:opacity-60")}>{city.name}{unrest ? " (protests)" : ""}</button>;
          })}
        </div>
      </section>
      <section>
        <h3 className="label mb-1">3 · TV debate {debateOpen ? `(${q}/${DEBATE.length})` : `– opens ${formatDate(addDays(c.election, -30))}`}</h3>
        {debateOpen && q < DEBATE.length && (
          <div className="rounded-sm border border-line p-2 text-xs" data-testid="debate">
            <p className="mb-1.5 text-ink">“{DEBATE[q].q}”</p>
            <div className="space-y-1">{DEBATE[q].answers.map((a, i) => <button key={i} onClick={() => act({ answer: { q, a: i } })} className="block w-full rounded-sm border border-line-strong px-2 py-1 text-left text-ink-2 hover:border-ink-3 hover:text-ink">{a.text}</button>)}</div>
          </div>
        )}
        {q >= DEBATE.length && <p className="text-xs text-ink-2">The debate is over.</p>}
      </section>
    </div>
  );
}

// ---------- Protester ----------

function Protests({ w }: { w: WorldState }) {
  const g = useGame();
  const [msg, setMsg] = useState<string | null>(null);
  const list = activeProtests(w);
  const past = (w.protests ?? []).filter((p) => p.status === "ended").slice(-5).reverse();
  const act = (id: string, response: ProtestResponse) => { const r = g.perform([{ type: "protest_respond", protest: id, response }]); setMsg(r.errors[0] ?? r.effects[0] ?? null); };
  return (
    <div className="space-y-3" data-testid="protests">
      <p className="text-xs text-ink-3">Protests grow if ignored. Above 60 they cost stability, approval and growth every month, and large ones spread to nearby regions.</p>
      {msg && <p className="rounded-sm border border-line-strong px-3 py-2 text-xs text-ink">{msg}</p>}
      {!list.length && <p className="text-sm text-ink-2">No protests right now.</p>}
      {list.map((p) => (
        <section key={p.id} className="rounded-sm border border-warn/50 p-2 text-xs">
          <div className="flex justify-between"><span className="font-medium text-ink">{placeName(p.pid)}: against {CAUSE_LABEL[p.cause]}</span><span className="tabular text-warn">size {p.size}/100</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-sm bg-raised"><div className={cx("h-full", p.size > 60 ? "bg-danger" : "bg-warn")} style={{ width: `${p.size}%` }} /></div>
          <div className="mt-0.5 text-ink-3">Since {formatDate(p.started)}</div>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            {(["talk", "concede", "police", "ignore"] as ProtestResponse[]).map((r) => (
              <button key={r} onClick={() => act(p.id, r)} data-testid={`protest-${r}`} className="rounded-sm border border-line-strong px-2 py-1 text-left hover:border-ink-3">
                <div className="font-medium text-ink">{{ talk: "Negotiate", concede: "Give in", police: "Send in the police", ignore: "Wait it out" }[r]}</div>
                <div className="text-ink-3">{responseView(w, p, r)}</div>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!!past.length && (
        <section>
          <h3 className="label mb-1">Recent</h3>
          <ul className="space-y-0.5 text-[11px] text-ink-3">{past.map((p) => <li key={p.id}>{formatDate(p.started)} · {placeName(p.pid)} · {CAUSE_LABEL[p.cause]} · {p.outcome ?? "ended"}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

// ---------- Notis och introduktion ----------

export function Notice() {
  const notice = useGame((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => useGame.setState({ notice: null }), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice) return null;
  return (
    <div role="status" data-testid="notice" className="fade-in pointer-events-auto absolute top-3 left-1/2 z-30 max-w-[92%] -translate-x-1/2 rounded-sm border border-line-strong bg-panel/95 px-3 py-1.5 text-xs text-ink shadow-overlay" onClick={() => useGame.setState({ notice: null })}>{notice}</div>
  );
}

const INTRO_KEY = "worldstate:intro-seen";
const STEPS = [
  ["You lead a country", "Time is paused. Start it with the play button or Space; the speed buttons go from 0.5x to 10x."],
  ["Give orders in your own words", "Write to your advisor – “Improve relations with Norway”, “Raise an army”, “Open the budget”. The engine checks what is possible and shows the consequences."],
  ["Money has consequences", "Armies, strikes, aid and deals cost money. The Treasury button shows how much room you have; an empty treasury makes everything harder."],
  ["Crises need decisions", "Supply crises, protests, elections, debt and peace talks open their own rooms where you work out a solution."],
  ["The world is simulated", "News, events and figures are simulated – not real news. Save often from the menu; the game also saves automatically."],
] as const;

export function Intro() {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => { try { if (!localStorage.getItem(INTRO_KEY)) setStep(0); } catch { /* ingen lagring */ } }, []);
  if (step === null || typeof document === "undefined") return null;
  const done = () => { try { localStorage.setItem(INTRO_KEY, "1"); } catch { /* ingen lagring */ } setStep(null); };
  const [title, text] = STEPS[step];
  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-3" data-testid="intro">
      <div className="fade-in w-full max-w-sm rounded-md border border-line-strong bg-panel p-4 shadow-overlay" role="dialog" aria-label="Introduction">
        <div className="label mb-1">Getting started · {step + 1}/{STEPS.length}</div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-1.5 text-sm text-ink-2">{text}</p>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" onClick={done}>Skip</Button>
          <Button variant="primary" onClick={() => (step + 1 < STEPS.length ? setStep(step + 1) : done())}>{step + 1 < STEPS.length ? "Next" : "Start playing"}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
