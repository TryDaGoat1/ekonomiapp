"use client";
/**
 * Husknappens militärflik: översikt över arméer, utrustning och underhåll, köp och import av
 * utrustning, nya arméer med två reglage (soldater och utrustningsgrad) och avveckling.
 * Allt ändras via motoråtgärder (store.perform).
 */
import { useState } from "react";
import { placeName } from "@/engine/armies";
import { TACTICS, tacticOf } from "@/engine/combat";
import { recruitTerms, recruitView } from "@/engine/costs";
import { arsenalOf, doctrine, equipOf, importOffers, industryLeft, upkeepOf, upkeepView } from "@/engine/forces";
import { disbandTerms } from "@/engine/ops";
import type { Army, Tactic, WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Meter, cx } from "@/ui/primitives";

const r1 = (v: number) => Math.round(v * 10) / 10;
const money = (v: number) => `$${v < 10 ? r1(v).toFixed(1) : Math.round(v)} bn`;

function run(actions: unknown[]) {
  const r = useGame.getState().perform(actions);
  useGame.setState({ notice: r.errors[0] ?? r.effects[0] ?? null });
  return r.errors.length === 0;
}

export default function HomeMilitary({ w }: { w: WorldState }) {
  const p = w.playerId;
  const u = upkeepView(w);
  const d = doctrine(w, p);
  const mine = w.armies.filter((a) => a.owner === p);
  return (
    <div className="space-y-4 text-xs" data-testid="home-military">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card k="Soldiers" v={`${u.soldiers}k`} sub={`${u.armies} armies`} />
        <Card k="Equipped" v={`${u.avgEquip}%`} sub={`typical for us: ${d.typical}%`} tone={u.avgEquip < 30 ? "warn" : undefined} />
        <Card k="Arsenal" v={`${Math.round(arsenalOf(w, p))} units`} sub="1 unit equips 1,000 soldiers" testid="arsenal-units" />
        <Card k="Industry left" v={`${Math.round(industryLeft(w, p))} units`} sub={`of ${d.industry} a year`} />
      </div>
      <div className="rounded-sm border border-line p-2.5">
        <div className="mb-1 flex justify-between"><span className="label">Upkeep per year</span><span className="tabular text-ink">{money(u.total)}</span></div>
        <Meter value={u.covered > 0 ? Math.min(100, (u.covered / Math.max(0.01, u.total)) * 100) : 0} tone={u.extra > 0 ? "warn" : "ok"} />
        <p className="mt-1.5 text-ink-2">
          The defense budget covers {money(u.covered)}.{" "}
          {u.extra > 0.05 ? <span className="text-warn">The remaining {money(u.extra)} a year is added to the debt every month.</span>
            : u.extra < -0.05 ? <span className="text-ok">We spend {money(-u.extra)} less than budgeted – the savings reduce the debt.</span> : "Upkeep matches the budget."}
          {" "}{d.summary}.
        </p>
      </div>
      <Equipment w={w} />
      <NewArmy w={w} />
      <section>
        <div className="label mb-1.5">Our armies</div>
        <ul className="divide-y divide-line rounded-sm border border-line" data-testid="military-armies">
          {mine.map((a) => <ArmyRow key={a.id} w={w} a={a} />)}
          {!mine.length && <li className="p-2 text-ink-3">No armies. Raise one above.</li>}
        </ul>
      </section>
    </div>
  );
}

function Card({ k, v, sub, tone, testid }: { k: string; v: string; sub?: string; tone?: "warn"; testid?: string }) {
  return (
    <div className="rounded-sm border border-line p-2">
      <div className="text-[10px] tracking-wide text-ink-3 uppercase">{k}</div>
      <div className={cx("tabular text-base", tone === "warn" ? "text-warn" : "text-ink")} data-testid={testid}>{v}</div>
      {sub && <div className="text-[11px] text-ink-3">{sub}</div>}
    </div>
  );
}

function Slider({ label, value, min, max, step = 1, fmt, onChange }: { label: string; value: number; min: number; max: number; step?: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between"><span className="text-ink">{label}</span><span className="tabular">{fmt(value)}</span></div>
      <input type="range" min={min} max={Math.max(min, max)} step={step} value={Math.min(Math.max(min, max), Math.max(min, value))} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-[var(--color-accent)]" />
    </label>
  );
}

// ---------- Utrustning ----------

function Equipment({ w }: { w: WorldState }) {
  const p = w.playerId, d = doctrine(w, p);
  const left = Math.floor(industryLeft(w, p));
  const offers = importOffers(w, p);
  const open = offers.filter((o) => !o.blocked);
  const [buy, setBuy] = useState(Math.min(10, left));
  const [from, setFrom] = useState<string | null>(null);
  const [imp, setImp] = useState(5);
  const sel = open.find((o) => o.from === from) ?? open[0];
  const maxImp = sel ? Math.floor(sel.max) : 0;
  const n = Math.min(imp, maxImp);
  return (
    <section className="space-y-3 rounded-sm border border-line p-2.5">
      <div className="label">Buy equipment for the arsenal</div>
      {left >= 1 ? (
        <div className="space-y-1.5">
          <Slider label="From our own industry" value={Math.min(buy, left)} min={1} max={left} fmt={(v) => `${v} units · ${money(v * d.unitPrice)}`} onChange={setBuy} />
          <Button className="!py-1 text-xs" onClick={() => run([{ type: "equip_buy", country: p, units: Math.min(buy, left) }])}>Order {Math.min(buy, left)} units</Button>
        </div>
      ) : <p className="text-ink-3">Our own industry has nothing left to deliver this year{d.industry ? "" : " – we have no arms industry to speak of"}. Import instead.</p>}
      {sel ? (
        <div className="space-y-1.5 border-t border-line pt-2.5">
          <label className="block">
            <span className="text-ink">Import from</span>
            <select aria-label="Import from" value={sel.from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-sm border border-line bg-bg px-2 py-1.5 text-sm text-ink outline-none focus:border-accent/60">
              {open.map((o) => <option key={o.from} value={o.from}>{w.countries[o.from].name} – ${(o.price * 1000).toFixed(0)} m per unit, up to {Math.floor(o.max)}</option>)}
            </select>
          </label>
          {maxImp >= 1 && <Slider label="Units to import" value={n} min={1} max={maxImp} fmt={(v) => `${v} units · ${money(v * sel.price)}`} onChange={setImp} />}
          <Button className="!py-1 text-xs" disabled={maxImp < 1} onClick={() => run([{ type: "equip_import", country: p, from: sel.from, units: n }])}>Import {n} units</Button>
          <p className="text-ink-3">The seller likes us a bit more; its enemies, and ours in war, notice.</p>
        </div>
      ) : <p className="border-t border-line pt-2.5 text-ink-3">No country is willing to sell us equipment right now (relations below 50, sanctions or war).</p>}
      {offers.some((o) => o.blocked) && (
        <details className="text-ink-3"><summary className="cursor-pointer">Who will not sell to us</summary>
          <ul className="mt-1 space-y-0.5">{offers.filter((o) => o.blocked).slice(0, 12).map((o) => <li key={o.from}>{w.countries[o.from].name}: {o.blocked}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

// ---------- Ny armé ----------

function NewArmy({ w }: { w: WorldState }) {
  const p = w.playerId;
  const base = recruitTerms(w, p);
  const [size, setSize] = useState(Math.round(base.def));
  const [equip, setEquip] = useState(base.equip);
  const [name, setName] = useState("");
  const max = Math.max(1, Math.floor(base.maxSize));
  const s = Math.min(size, max);
  const t = recruitTerms(w, p, { size: s, equip });
  const view = recruitView(w, p, { size: s, equip });
  const enough = Math.floor(((t.available) / Math.max(1, s)) * 100);
  return (
    <section className="space-y-2.5 rounded-sm border border-line p-2.5" data-testid="recruit">
      <div className="label">Raise a new army</div>
      <label className="block">
        <span className="text-ink">Army name</span>
        <input aria-label="Army name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Optional"
          className="mt-1 w-full rounded-sm border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent/60" />
      </label>
      <Slider label="Soldiers" value={s} min={1} max={max} fmt={(v) => `${v}k`} onChange={setSize} />
      <Slider label="Equipment" value={equip} min={0} max={100} fmt={(v) => `${v}%`} onChange={setEquip} />
      <p className="text-ink-3">
        Needs {Math.round(t.units)} units: {Math.round(t.fromStock)} from the arsenal, {Math.round(t.fromIndustry)} bought new from our industry.
        {" "}Equipment for at most {Math.max(0, Math.min(100, enough))}% at this size.
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card k="Cost now" v={money(t.costBn)} sub={`soldiers ${money(t.soldiersBn)} · gear ${money(t.equipBn)}`} />
        <Card k="Upkeep" v={`${money(t.upkeep)}/yr`} />
        <Card k="Approval" v={`−${r1(t.approval)}`} tone="warn" />
        <Card k="Growth" v={`−${r1(t.growth)}`} tone="warn" />
      </dl>
      {view.warning && <p className="text-warn">{view.warning}</p>}
      <details className="text-ink-2" data-testid="recruit-consequences">
        <summary className="cursor-pointer text-ink-3">All consequences</summary>
        <ul className="mt-1 space-y-0.5">{view.consequences.map((c, i) => <li key={i} className={c.tone === "bad" ? "text-ink" : c.tone === "warn" ? "text-warn" : "text-ink-3"}>{c.text}</li>)}</ul>
      </details>
      {t.blocked && <p className="!text-danger" data-testid="recruit-blocked">{t.blocked}</p>}
      <Button variant="primary" className="!py-1 text-xs" disabled={!!t.blocked} onClick={() => { if (run([{ type: "army_recruit", country: p, size: s, equip, ...(name.trim() ? { name: name.trim() } : {}) }])) setName(""); }}>
        Raise {s}k soldiers, {equip}% equipped
      </Button>
    </section>
  );
}

// ---------- Arméer ----------

function ArmyRow({ w, a }: { w: WorldState; a: Army }) {
  const [ask, setAsk] = useState(false);
  const t = disbandTerms(w, a);
  const e = equipOf(w, a);
  return (
    <li className="space-y-1.5 p-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button className="min-w-0 flex-1 truncate text-left text-sm text-ink hover:underline" onClick={() => useGame.setState({ armyId: a.id, home: null })}>{a.name}</button>
        <span className="tabular">{r1(a.size)}k</span>
        <span className={cx("tabular", e < 25 ? "text-warn" : "text-ink-2")}>{Math.round(e)}% equipped</span>
        <span className="tabular text-ink-3">{money(upkeepOf(w, a))}/yr</span>
        {a.battle && <Badge tone="danger">In battle</Badge>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-ink-3">
        <span>{placeName(a.location)}</span>
        <select aria-label={`Tactic for ${a.name}`} value={a.tactic ?? "balanced"} onChange={(ev) => run([{ type: "army_order", army: a.id, tactic: ev.target.value as Tactic }])}
          className="rounded-sm border border-line bg-bg px-1.5 py-1 text-xs text-ink outline-none focus:border-accent/60" title={tacticOf(a).text}>
          {(Object.keys(TACTICS) as Tactic[]).map((k) => <option key={k} value={k}>{TACTICS[k].label}</option>)}
        </select>
        {!ask ? <Button variant="ghost" className="!py-1 text-xs" disabled={!!a.battle} onClick={() => setAsk(true)}>Disband</Button> : (
          <span className="flex flex-wrap items-center gap-2">
            <span className={t.war ? "text-warn" : "text-ink-2"}>
              {t.units ? `${t.units} units back to the arsenal · ` : ""}saves {money(t.upkeep)}/yr · approval {t.approval >= 0 ? "+" : ""}{r1(t.approval)}
            </span>
            <Button className="!py-1 text-xs" onClick={() => { run([{ type: "army_disband", army: a.id }]); setAsk(false); }}>Confirm</Button>
            <Button variant="ghost" className="!py-1 text-xs" onClick={() => setAsk(false)}>Cancel</Button>
          </span>
        )}
      </div>
    </li>
  );
}
