"use client";
/**
 * Försörjningskriser i gränssnittet:
 * - CrisisPrompt: rutan när krisen bryter ut (tre vägar med följder).
 * - CrisisBanner: påminnelse överst på kartan medan krisen pågår.
 * - CrisisRoom: krisrummet bredvid kriskartan – lägg om försörjningen, andel för andel.
 * - NegotiationChat: förhandla med ett land i fri text eller med förslag.
 * Allt ändras via motoråtgärder (store.perform).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activeCrisis, monthlyImpact, type Crisis } from "@/engine/crises";
import { formatDate } from "@/engine/date";
import { hasSanction } from "@/engine/relations";
import { STAT_BY_ID } from "@/engine/stats";
import { CHOKEPOINTS, RESOURCE_LABEL, coverage, dealOf, priceIndex, suppliers, type Resource, type SupplierView } from "@/engine/supply";
import { topDesire } from "@/engine/talks";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, IconButton, cx } from "@/ui/primitives";

const fmt = (stat: string, d: number) => `${STAT_BY_ID[stat]?.label ?? stat} ${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(stat === "budgetBalance" || stat === "inflation" || stat === "gdpGrowth" ? 2 : 1)}`;
const bad = (stat: string, d: number) => (STAT_BY_ID[stat]?.higherIsBetter === false ? d > 0 : d < 0);

function Impact({ w, c, choice }: { w: WorldState; c: Crisis; choice?: Crisis["choice"] }) {
  const list = monthlyImpact(w, choice ? { ...c, choice, reserveUntil: undefined } : c);
  if (!list.length) return <p className="text-xs text-ok">No monthly damage at the current supply.</p>;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
      {list.map((x) => <li key={x.stat} className={bad(x.stat, x.delta) ? "text-danger" : "text-ink-2"}>{fmt(x.stat, x.delta)}</li>)}
      <li className="text-ink-3">per month</li>
    </ul>
  );
}

function Coverage({ w, r }: { w: WorldState; r: Resource }) {
  const cov = coverage(w, r);
  return (
    <div>
      <div className="flex justify-between text-xs"><span className="text-ink-2">{RESOURCE_LABEL[r]} covered</span><span className={cx("tabular font-medium", cov >= 100 ? "text-ok" : cov >= 70 ? "text-warn" : "text-danger")}>{cov}% of 100%</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-sm bg-raised"><div className={cx("h-full transition-[width] duration-200", cov >= 100 ? "bg-ok" : cov >= 70 ? "bg-warn" : "bg-danger")} style={{ width: `${cov}%` }} /></div>
    </div>
  );
}

/** Rutan när en kris bryter ut. */
export function CrisisPrompt() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world;
  const c = w?.crises?.find((x) => x.id === g.crisisPrompt && x.status !== "ended");
  if (!w || !c || typeof document === "undefined") return null;
  const choose = (option: "ride" | "reserves" | "reroute") => {
    g.perform([{ type: "crisis_choose", crisis: c.id, option }]);
    useGame.setState({ crisisPrompt: null, paused: true, crisisRoom: option === "reroute" ? { id: c.id, resource: c.resources[0] } : null, sheet: null });
  };
  const chips = c.resources.includes("chips");
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" data-testid="crisis-prompt">
      <div className="fade-in flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-md border border-danger/50 bg-panel shadow-overlay" role="dialog" aria-label="Crisis">
        <div className="flex items-center justify-between border-b border-danger/40 bg-danger/10 px-4 py-2">
          <span className="label !text-danger">Crisis</span>
          <span className="tabular text-xs text-ink-3">{formatDate(c.started)}</span>
        </div>
        <div className="scroll-thin space-y-3 overflow-y-auto p-4">
          <h2 className="text-lg leading-snug font-semibold text-ink">{c.title}</h2>
          <p className="text-sm leading-relaxed text-ink-2">{c.text}</p>
          <div className="space-y-2 rounded-sm border border-line p-3">{c.resources.map((r) => <Coverage key={r} w={w} r={r} />)}</div>
          <div className="space-y-2">
            <button onClick={() => choose("reroute")} className="block w-full rounded-sm border border-accent/60 bg-accent-dim/40 px-3 py-2.5 text-left hover:border-accent" data-testid="crisis-reroute">
              <span className="block text-sm font-medium text-ink">Find new suppliers</span>
              <span className="block text-xs text-ink-2">Open the crisis room: redraw supply routes on the map, buy from other countries and negotiate with those who refuse. The game stays paused.</span>
            </button>
            <button onClick={() => choose("reserves")} className="block w-full rounded-sm border border-line px-3 py-2.5 text-left hover:border-line-strong">
              <span className="block text-sm font-medium text-ink">{chips ? "Subsidize industry" : "Release emergency reserves"}</span>
              <span className="block text-xs text-ink-2">No shortages for {chips ? 45 : 60} days, costs 0.4% of GDP. Buys time – the problem remains afterwards.</span>
            </button>
            <button onClick={() => choose("ride")} className="block w-full rounded-sm border border-line px-3 py-2.5 text-left hover:border-line-strong">
              <span className="block text-sm font-medium text-ink">Ride it out on the spot market</span>
              <span className="mb-1 block text-xs text-ink-2">Keep buying wherever possible at crisis prices. Easiest – and the most expensive:</span>
              <Impact w={w} c={c} choice="ride" />
            </button>
          </div>
          <p className="text-[11px] text-ink-3">Simulated event – not real news.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Påminnelse överst på kartan. */
export function CrisisBanner() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world;
  const c = w ? activeCrisis(w) : undefined;
  if (!w || !c || g.crisisRoom || g.crisisPrompt || c.status === "choice") return null;
  const covs = c.resources.map((r) => `${RESOURCE_LABEL[r]} ${coverage(w, r)}%`).join(" · ");
  return (
    <div className="pointer-events-none absolute inset-x-0 top-12 z-10 flex justify-center px-2">
      <button onClick={() => useGame.setState({ crisisRoom: { id: c.id, resource: c.resources[0] }, paused: true, sheet: null })}
        className="pointer-events-auto flex max-w-full items-center gap-2 rounded-sm border border-danger/50 bg-panel/95 px-3 py-1.5 text-xs shadow-overlay hover:border-danger" data-testid="crisis-banner">
        <span className={cx("h-2 w-2 shrink-0 rounded-full", c.status === "resolved" ? "bg-ok" : "bg-danger")} />
        <span className="truncate text-ink">{c.title}</span>
        <span className="tabular shrink-0 text-ink-2">{covs}</span>
        <span className="shrink-0 text-accent">Crisis room</span>
      </button>
    </div>
  );
}

const WILLING: Record<SupplierView["willing"], { label: string; tone: "ok" | "warn" | "danger" | "default" }> = {
  willing: { label: "Will sell", tone: "ok" }, talks: { label: "Needs talks", tone: "warn" }, refuses: { label: "Refuses", tone: "danger" }, cut: { label: "Cut off", tone: "danger" },
};

/** Krisrummet bredvid kriskartan. */
export function CrisisRoom() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world;
  const room = g.crisisRoom;
  const c = w?.crises?.find((x) => x.id === room?.id);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (g.selected) listRef.current?.querySelector(`[data-sup="${g.selected}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [g.selected]);
  if (!w || !room || !c) return null;
  const r = room.resource;
  const lines = w.supply?.[r] ?? [];
  const all = suppliers(w, r);
  const mine = lines.map((l) => ({ l, s: all.find((x) => x.id === l.from)! })).filter((x) => x.s);
  const rank = { willing: 0, talks: 1, refuses: 2, cut: 3 };
  const others = all.filter((s) => !lines.some((l) => l.from === s.id)).sort((a, b) => Number(b.id === g.selected) - Number(a.id === g.selected) || rank[a.willing] - rank[b.willing] || b.maxShare - a.maxShare);
  const set = (from: string, share: number) => {
    const res = g.perform([{ type: "supply_set", resource: r, from, share }]);
    setMsg(res.errors.length ? { text: res.errors[0], error: true } : { text: res.effects[0] ?? "", error: false });
  };
  const close = () => useGame.setState({ crisisRoom: null, selected: w.playerId });
  const routeText = (s: SupplierView) => s.route.via.length ? `via ${s.route.via.map((x) => CHOKEPOINTS[x].name.replace(/^(Strait of|Cape of) /, "")).join(", ")}` : "overland / direct";
  return (
    <div className="fade-in absolute inset-x-0 bottom-0 z-20 flex max-h-[62%] flex-col border-t border-line-strong bg-panel shadow-overlay lg:inset-y-0 lg:right-0 lg:left-auto lg:max-h-none lg:w-[380px] lg:border-t-0 lg:border-l" data-testid="crisis-room">
      <div className="flex items-start gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <span className="label !text-danger">Crisis room</span>
          <h2 className="truncate text-sm font-semibold text-ink">{c.title}</h2>
        </div>
        <IconButton icon="close" label="Close crisis room" onClick={close} className="h-7 w-7" />
      </div>
      {c.resources.length > 1 && (
        <div className="flex gap-1 border-b border-line px-3 py-1.5">
          {c.resources.map((x) => <button key={x} onClick={() => useGame.setState({ crisisRoom: { id: c.id, resource: x } })} className={cx("rounded-sm px-2 py-1 text-xs", x === r ? "bg-raised text-ink" : "text-ink-3 hover:text-ink")}>{RESOURCE_LABEL[x]}</button>)}
        </div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto" ref={listRef}>
        <div className="space-y-2 border-b border-line p-3">
          <Coverage w={w} r={r} />
          <div className="flex justify-between text-xs text-ink-3"><span>Average price</span><span className="tabular">{priceIndex(w, r)} (normal 100)</span></div>
          <Impact w={w} c={c} />
          {c.reserveUntil && c.reserveUntil > w.date && <p className="text-xs text-ink-2">Emergency reserves cover shortages until {formatDate(c.reserveUntil)}.</p>}
          <p className="text-[11px] text-ink-3">Get back to 100%: drop suppliers that are cut off, buy more from those willing (5% steps), and negotiate with the rest. Click a country on the map to see its route.</p>
          {msg && <p className={cx("rounded-sm border px-2 py-1 text-xs", msg.error ? "border-danger/50 text-ink" : "border-line text-ink-2")} data-testid="crisis-msg">{msg.text}</p>}
        </div>
        <section className="border-b border-line p-3">
          <h3 className="label mb-2">Our supply</h3>
          {!mine.length && <p className="text-xs text-ink-3">No suppliers.</p>}
          <ul className="space-y-1.5">
            {mine.map(({ l, s }) => (
              <li key={l.from} data-sup={l.from} className={cx("rounded-sm border px-2 py-1.5", s.willing === "cut" ? "border-danger/50" : "border-line", g.selected === l.from && "ring-1 ring-accent")}>
                <div className="flex items-center gap-2 text-sm">
                  <Flag code={w.countries[l.from]?.flag ?? null} name={w.countries[l.from]?.name ?? l.from} size={16} />
                  <button className="min-w-0 flex-1 truncate text-left" onClick={() => g.select(l.from)}>{w.countries[l.from]?.name}</button>
                  <Button className="!px-1.5 !py-0 text-xs" disabled={l.share <= 5} onClick={() => set(l.from, l.share - 5)} title="5% less">−</Button>
                  <span className={cx("tabular w-10 text-center text-sm", s.willing === "cut" && "text-danger line-through")}>{l.share}%</span>
                  <Button className="!px-1.5 !py-0 text-xs" disabled={s.willing === "cut"} onClick={() => set(l.from, l.share + 5)} title="5% more">+</Button>
                  <IconButton icon="close" label={`Drop ${w.countries[l.from]?.name}`} onClick={() => set(l.from, 0)} className="h-6 w-6" />
                </div>
                <div className="mt-0.5 flex justify-between gap-2 text-[11px] text-ink-3">
                  <span className={s.willing === "cut" ? "text-danger" : ""}>{s.willing === "cut" ? s.reason : `${routeText(s)} · price ${s.price}`}</span>
                  <span className="shrink-0">max {s.maxShare}%{dealOf(w, r, l.from) ? " · contract" : ""}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="p-3">
          <h3 className="label mb-2">Other suppliers</h3>
          <ul className="space-y-1.5">
            {others.map((s) => {
              const free = 100 - coverage(w, r);
              const name = w.countries[s.id]?.name ?? s.id;
              const embargoTalk = c.kind === "embargo" && c.blockedCountries.includes(s.id);
              return (
                <li key={s.id} data-sup={s.id} className={cx("rounded-sm border border-line px-2 py-1.5", g.selected === s.id && "ring-1 ring-accent")}>
                  <div className="flex items-center gap-2 text-sm">
                    <Flag code={w.countries[s.id]?.flag ?? null} name={name} size={16} />
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => g.select(s.id)}>{name}</button>
                    <Badge tone={WILLING[s.willing].tone}>{WILLING[s.willing].label}</Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-3">{s.willing === "cut" ? <span className="text-danger">{s.reason}</span> : <>up to {s.maxShare}% · price {s.price} · {routeText(s)}{s.willing !== "willing" ? ` · ${s.reason.toLowerCase()}` : ""}</>}</div>
                  <div className="mt-1 flex gap-1.5">
                    {s.willing === "willing" && <Button className="!px-2 !py-0.5 text-xs" variant="primary" disabled={free <= 0} onClick={() => set(s.id, Math.max(5, Math.min(s.maxShare, free)))}>{free > 0 ? `Buy ${Math.max(5, Math.min(s.maxShare, free))}%` : "Need is covered"}</Button>}
                    {(s.willing === "talks" || s.willing === "refuses" || embargoTalk) && (
                      <Button className="!px-2 !py-0.5 text-xs" onClick={() => useGame.setState({ talk: { crisis: c.id, partner: s.id, resource: r } })}>{embargoTalk ? "Negotiate an exemption" : "Negotiate"}</Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
        <span className="text-[11px] text-ink-3">The game is paused while you work.</span>
        <Button variant="primary" className="!py-1 text-xs" onClick={() => { close(); useGame.setState({ paused: false }); }}>Done – resume</Button>
      </div>
    </div>
  );
}

const SUGGESTIONS: { label: string; text: string; when?: (w: WorldState, them: string) => boolean }[] = [
  { label: "+10% price", text: "We pay 10% more." },
  { label: "+25% price", text: "We pay 25% more." },
  { label: "5-year contract", text: "We sign a 5-year contract." },
  { label: "Invest $3 bn", text: "We invest 3 billion in your industry." },
  { label: "Lift sanctions", text: "We lift our sanctions.", when: (w, them) => hasSanction(w, w.playerId, them) },
  { label: "Political support", text: "We support you politically." },
  { label: "Sell them weapons", text: "We can sell you weapons." },
  { label: "Sell them grain", text: "We sell you grain." },
  { label: "Technology", text: "We offer technology cooperation." },
  { label: "Negotiation rights", text: "You get the right to negotiate with us on fishing and port access." },
  { label: "Ask for 10% more", text: "We want 10% more supply from you." },
];

/** Förhandlingsfönstret. */
export function NegotiationChat() {
  const g = useGame();
  useGame((s) => s.rev);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const w = g.world;
  const tk = g.talk;
  const c = w?.crises?.find((x) => x.id === tk?.crisis);
  const state = c && tk ? c.talks[tk.partner] : undefined;
  const logLen = state?.log.length ?? 0;
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [logLen]);
  const desire = useMemo(() => (w && tk ? topDesire(w, w.playerId, tk.partner) : ""), [w, tk]);
  if (!w || !tk || !c || typeof document === "undefined") return null;
  const them = w.countries[tk.partner];
  const send = (t: string) => {
    if (!t.trim()) return;
    const r = g.perform([{ type: "supply_talk", crisis: c.id, partner: tk.partner, resource: tk.resource, text: t }]);
    setError(r.errors[0] ?? null);
    if (!r.errors.length) setText("");
  };
  const close = () => useGame.setState({ talk: null });
  const closed = !!state?.closedUntil && state.closedUntil > w.date;
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={close}>
      <div className="fade-in flex h-[min(640px,92dvh)] w-full max-w-lg flex-col overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Talks with ${them.name}`} data-testid="negotiation">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Flag code={them.flag} name={them.name} size={22} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">Talks with {them.name}</div>
            <div className="text-[11px] text-ink-3">{RESOURCE_LABEL[tk.resource]} · they mainly want {desire}</div>
          </div>
          <IconButton icon="close" label="Close talks" onClick={close} className="h-7 w-7" />
        </div>
        <div ref={logRef} className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-3" data-testid="negotiation-log">
          <p className="text-xs text-ink-3">Write an offer in your own words – price, contract length, investment, sanctions, support, what we can sell them – or use the suggestions below. Each rejected round tests their patience.</p>
          {(state?.log ?? []).map((m, i) => (
            <div key={i} className={cx("max-w-[85%] rounded-md px-3 py-2 text-sm", m.who === "us" ? "ml-auto bg-accent-dim/60 text-ink" : "border border-line bg-raised text-ink-2")}>
              {m.who === "them" && <span className="label mb-0.5 block">{them.name}</span>}{m.text}
            </div>
          ))}
          {state?.done && (
            <div className="rounded-sm border border-ok/50 px-3 py-2 text-sm text-ink">
              Deal reached. {them.name} can now be added in the crisis room.
              <Button variant="primary" className="mt-2 !py-1 text-xs" onClick={() => { close(); g.select(tk.partner); }}>Back to the crisis room</Button>
            </div>
          )}
        </div>
        {!state?.done && (
          <div className="border-t border-line p-2">
            <div className="mb-2 flex flex-wrap gap-1">
              {SUGGESTIONS.filter((s) => !s.when || s.when(w, tk.partner)).map((s) => (
                <button key={s.label} onClick={() => setText((t) => (t ? `${t.trim()} ` : "") + s.text)} className="rounded-sm border border-line px-2 py-0.5 text-[11px] text-ink-2 hover:border-line-strong hover:text-ink">{s.label}</button>
              ))}
            </div>
            {error && <p className="mb-1 text-xs text-danger">{error}</p>}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <input aria-label="Offer" disabled={closed} value={text} onChange={(e) => setText(e.target.value)} placeholder={closed ? `They will not talk until ${formatDate(state!.closedUntil!)}` : "e.g. “You get 20% more and a 5-year contract”"}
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
