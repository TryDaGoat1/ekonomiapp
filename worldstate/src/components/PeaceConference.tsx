"use client";
/**
 * Fredskonferensen: panelen bredvid konferenskartan. Spelaren ritar gränsen genom att klicka på provinser,
 * lägger till skadestånd, demilitariserade zoner och fångutväxling, ser fiendens bedömning live och lägger
 * fram förslaget. Avvisade förslag ger motbud. Allt ändras via motoråtgärder (store.perform).
 */
import { useEffect, useRef } from "react";
import { assess, describeDraft, frontDraft, isPrimary, mediators, negotiable, type Conference, type PeaceDraft } from "@/engine/peace";
import { sideOf, sides } from "@/engine/war";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, IconButton, cx } from "@/ui/primitives";

/** Klick på en provins i konferensläget: växla ägare (gräns) eller zon. */
export function togglePeaceProvince(pid: string) {
  const g = useGame.getState();
  const w = g.world, c = w?.conference;
  if (!w || !c || c.status !== "open") return;
  const war = w.wars.find((x) => x.id === c.war);
  if (!war || !negotiable(w, war, c.enemy).includes(pid)) { useGame.setState({ notice: "That province is not part of these talks" }); return; }
  const d: PeaceDraft = { ...c.draft, transfers: { ...c.draft.transfers }, dmz: [...c.draft.dmz] };
  if (g.peaceTool === "dmz") d.dmz = d.dmz.includes(pid) ? d.dmz.filter((x) => x !== pid) : [...d.dmz, pid];
  else if (d.transfers[pid]) delete d.transfers[pid];
  else {
    const s = sideOf(war, w.playerId) as 0 | 1;
    const ours = isPrimary(w, war) ? sides(war)[s] : [w.playerId];
    const owner = w.provinceOwner[pid] ?? "", occ = w.occupied[pid];
    d.transfers[pid] = ours.includes(owner) ? (occ && !ours.includes(occ) ? occ : c.enemy) : (occ && ours.includes(occ) ? occ : w.playerId);
  }
  const r = g.perform([{ type: "peace_draft", ...d }]);
  if (r.errors.length) useGame.setState({ notice: r.errors[0] });
}

const VERDICT = { accept: ["Likely to accept", "text-ok"], close: ["Close – a small step more", "text-warn"], far: ["Far apart", "text-danger"], insulting: ["Unacceptable to them", "text-danger"] } as const;

export function PeaceConference() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world;
  const c = w?.conference;
  const logRef = useRef<HTMLDivElement>(null);
  const n = c?.log.length ?? 0;
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [n]);
  if (!w || !c || !g.peaceOpen) return null;
  const war = w.wars.find((x) => x.id === c.war);
  const close = () => useGame.setState({ peaceOpen: false });
  const act = (a: unknown) => { const r = g.perform([a]); if (r.errors.length || r.effects.length) useGame.setState({ notice: r.errors[0] ?? r.effects[0] }); };
  const enemy = w.countries[c.enemy];
  const done = c.status !== "open" || !war;
  return (
    <div className="fade-in absolute inset-x-0 bottom-0 z-20 flex max-h-[62%] flex-col border-t border-line-strong bg-panel shadow-overlay lg:inset-y-0 lg:right-0 lg:left-auto lg:max-h-none lg:w-[380px] lg:border-t-0 lg:border-l" data-testid="peace-conference">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Flag code={enemy?.flag ?? null} name={enemy?.name ?? c.enemy} size={22} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">Peace conference with {enemy?.name}</div>
          <div className="text-[11px] text-ink-3">{c.mediator ? `Mediated by ${w.countries[c.mediator]?.name} · ` : ""}{war && !isPrimary(w, war) ? "Separate peace – our allies fight on · " : ""}round {c.rounds + 1}</div>
        </div>
        <IconButton icon="close" label="Close conference" onClick={close} className="h-7 w-7" />
      </div>
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {done ? <Result w={w} c={c} /> : <Draft w={w} c={c} act={act} />}
        <div ref={logRef} className="max-h-48 space-y-1.5 overflow-y-auto" data-testid="peace-log">
          {c.log.map((m, i) => (
            <div key={i} className={cx("rounded-md px-2.5 py-1.5 text-xs", m.who === "us" ? "ml-6 bg-accent-dim/60 text-ink" : m.who === "mediator" ? "border border-line text-ink-3 italic" : "mr-6 border border-line bg-raised text-ink-2")}>
              {m.who !== "us" && <span className="label mb-0.5 block">{m.who === "mediator" ? w.countries[c.mediator ?? ""]?.name ?? "Mediator" : enemy?.name}</span>}{m.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Result({ w, c }: { w: WorldState; c: Conference }) {
  return (
    <div className={cx("rounded-sm border px-3 py-2 text-sm", c.status === "signed" ? "border-ok/50" : "border-danger/50")}>
      {c.status === "signed" ? "The peace treaty is signed. The war is over." : `The talks have broken down.${c.closedUntil ? ` ${w.countries[c.enemy]?.name} will not return before ${c.closedUntil}.` : ""}`}
      <Button className="mt-2 !py-1 text-xs" onClick={() => useGame.setState({ peaceOpen: false })}>Back to the map</Button>
    </div>
  );
}

function Draft({ w, c, act }: { w: WorldState; c: Conference; act: (a: unknown) => void }) {
  const g = useGame();
  const a = assess(w, c);
  const pct = Math.max(0, Math.min(100, 50 + a.score * 2));
  const counter = c.counter ? assess(w, c, c.counter) : null;
  const set = (patch: Partial<PeaceDraft>) => act({ type: "peace_draft", ...c.draft, ...patch });
  const moved = Object.keys(c.draft.transfers).length;
  return (
    <>
      <p className="text-xs text-ink-2">Click provinces on the map to decide who gets them. Green goes to our side, orange to theirs. Switch tool to mark demilitarized zones.</p>
      <div className="flex overflow-hidden rounded-sm border border-line-strong text-xs" role="group" aria-label="Map tool">
        {(["border", "dmz"] as const).map((t) => (
          <button key={t} onClick={() => useGame.setState({ peaceTool: t })} aria-pressed={g.peaceTool === t}
            className={cx("flex-1 px-2 py-1.5 transition-colors duration-150", t === "dmz" && "border-l border-line-strong", g.peaceTool === t ? "bg-raised text-ink" : "text-ink-3 hover:text-ink-2")}>
            {t === "border" ? `Draw border (${moved})` : `Demilitarized zone (${c.draft.dmz.length})`}
          </button>
        ))}
      </div>
      <label className="block text-xs">
        <div className="flex justify-between"><span className="text-ink">Reparations for three years</span><span className="tabular">{c.draft.reparations > 0 ? `They pay ${c.draft.reparations}%` : c.draft.reparations < 0 ? `We pay ${-c.draft.reparations}%` : "None"} of GDP</span></div>
        <input type="range" min={-3} max={3} step={0.5} value={c.draft.reparations} aria-label="Reparations" onChange={(e) => set({ reparations: Number(e.target.value) })} className="mt-1 w-full accent-[var(--color-accent)]" />
      </label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={c.draft.pows} onChange={(e) => set({ pows: e.target.checked })} /> Exchange all prisoners of war</label>
      <section className="rounded-sm border border-line p-2" data-testid="peace-assessment">
        <div className="flex justify-between text-xs"><span className="text-ink-2">Their assessment</span><span className={cx("font-medium", VERDICT[a.verdict][1])}>{VERDICT[a.verdict][0]}</span></div>
        <div className="relative mt-1 h-2 overflow-hidden rounded-sm bg-raised">
          <div className={cx("h-full transition-[width] duration-200", a.verdict === "accept" ? "bg-ok" : a.verdict === "close" ? "bg-warn" : "bg-danger")} style={{ width: `${pct}%` }} />
          <div className="absolute inset-y-0 left-1/2 w-px bg-ink-3" />
        </div>
        <ul className="mt-1.5 space-y-0.5 text-[11px]">
          {[...a.factors].sort((x, y) => Math.abs(y.value) - Math.abs(x.value)).map((f) => (
            <li key={f.label} className="flex justify-between gap-2"><span className="text-ink-2">{f.label}</span><span className={cx("tabular", f.value > 0 ? "text-ok" : "text-danger")}>{f.value > 0 ? "+" : ""}{f.value}</span></li>
          ))}
        </ul>
      </section>
      <div className="flex flex-wrap gap-1.5">
        <Button variant="primary" className="!py-1 text-xs" onClick={() => act({ type: "peace_propose" })}>Propose this treaty</Button>
        <Button className="!py-1 text-xs" onClick={() => act({ type: "peace_draft", ...frontDraftFor(w, c) })}>Reset to front line</Button>
        <Button variant="ghost" className="!py-1 text-xs" onClick={() => { act({ type: "peace_leave" }); }}>Leave the talks</Button>
      </div>
      {c.counter && counter && (
        <section className="rounded-sm border border-warn/50 p-2 text-xs" data-testid="peace-counter">
          <div className="mb-1 flex items-center gap-2"><Badge tone="warn">Counter-proposal</Badge></div>
          <p className="text-ink-2">{describeDraft(w, c.counter).replace("We propose: ", "They propose: ")}</p>
          <div className="mt-1.5 flex gap-1.5">
            <Button className="!py-1 text-xs" onClick={() => act({ type: "peace_accept_counter" })}>Accept their terms</Button>
            <Button variant="ghost" className="!py-1 text-xs" onClick={() => act({ type: "peace_draft", ...c.counter })}>Edit from their proposal</Button>
          </div>
        </section>
      )}
    </>
  );
}

function frontDraftFor(w: WorldState, c: Conference): PeaceDraft {
  const war = w.wars.find((x) => x.id === c.war)!;
  return { ...frontDraft(w, war, c.enemy), pows: c.draft.pows };
}

/** Knappen i krigsfliken: öppna konferensen, med eller utan medlare. */
export function OpenConference({ w, enemy }: { w: WorldState; enemy: string }) {
  const g = useGame();
  const war = w.wars.find((x) => sideOf(x, w.playerId) >= 0 && sideOf(x, enemy) >= 0);
  if (!war) return null;
  const lead = sides(war)[sideOf(war, enemy) as 0 | 1][0];
  const open = w.conference?.status === "open" && w.conference.war === war.id;
  const go = (mediator?: string) => {
    const r = g.perform([{ type: "peace_open", enemy: lead, ...(mediator ? { mediator } : {}) }]);
    if (r.errors.length) useGame.setState({ notice: r.errors[0] });
    else useGame.setState({ peaceOpen: true, paused: true, peaceTool: "border", sheet: null });
  };
  const ms = mediators(w, war);
  return (
    <div className="space-y-1.5" data-testid="open-conference">
      <Button variant="primary" className="!py-1 text-xs" onClick={() => (open ? useGame.setState({ peaceOpen: true, paused: true, sheet: null }) : go())}>{open ? "Return to the peace conference" : `Peace conference with ${w.countries[lead]?.name}`}</Button>
      {!open && ms.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-ink-3">
          <span>With a mediator:</span>
          {ms.map((m) => <button key={m} onClick={() => go(m)} className="rounded-sm border border-line px-1.5 py-0.5 text-ink-2 hover:border-line-strong hover:text-ink">{w.countries[m]?.name}</button>)}
        </div>
      )}
    </div>
  );
}
