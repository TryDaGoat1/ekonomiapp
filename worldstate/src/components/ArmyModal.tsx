"use client";
/** Arméfönster: statistik, namnbyte och order (flytta via kartan, hållning, generalstab, dela, slå ihop, upplösa). */
import { useState } from "react";
import { armyDays, armyPower, enemies, frontProvinces, isIntel, placeName } from "@/engine/armies";
import { battlesFor, supplyOf, TACTICS, tacticOf } from "@/engine/combat";
import { equipOf, upkeepOf } from "@/engine/forces";
import { disbandTerms } from "@/engine/ops";
import { spyView, strikeView, type Terms } from "@/engine/costs";
import ConfirmAction, { type PendingAction } from "./ConfirmAction";
import { formatDate } from "@/engine/date";
import { capitalProvince, PROVINCE } from "@/engine/provinces";
import type { Army, Tactic } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, Meter, Modal } from "@/ui/primitives";

const STANCE_LABEL = { defend: "Defend (dig in)", attack: "Attack", hold: "Hold position" } as const;

export default function ArmyModal() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world;
  const a = w?.armies.find((x) => x.id === g.armyId);
  const [name, setName] = useState<string | null>(null);
  const [ask, setAsk] = useState<PendingAction | null>(null);
  if (!w || !a) return null;
  const c = w.countries[a.owner];
  const own = a.owner === w.playerId;
  const known = own || isIntel(w, w.playerId, a.owner);
  const close = () => { g.showArmy(null); setName(null); };
  const act = (label: string, action: Record<string, unknown>) => void g.send(`/act ${JSON.stringify({ label, action: { ...action } })}`);
  const war = w.wars.find((x) => [...x.attackers, ...x.defenders].includes(a.owner));
  const front = own && war ? frontProvinces(w, a.owner, war) : [];
  const nearestFront = front.sort((x, y) => d2(x, a.location) - d2(y, a.location))[0];
  const cap = capitalProvince(w, a.owner);
  const nearby = own ? w.armies.filter((x) => x.owner === a.owner && x !== a && (x.location === a.location || PROVINCE[a.location].n.includes(x.location))) : [];
  const dest = a.path?.length ? (a.target ?? a.path.at(-1)!).replace("~", "") : null;
  const enemy = !own && enemies(w, w.playerId, a.owner);
  const fight = a.battle ? battlesFor(w, a.owner).find((b) => b.pid === a.battle!.pid) : undefined;
  const outlook = fight ? (fight.attackers.includes(a) ? fight.odds : 1 - fight.odds) : null;
  const fatigue = a.fatigue ?? 0, supply = supplyOf(w, a);
  const confirm = (terms: Terms, label: string, action: Record<string, unknown>, button: string) => setAsk({ terms, confirm: button, run: () => act(label, action) });
  const approx = (v: number) => (v >= 100 ? Math.round(v / 50) * 50 : v >= 20 ? Math.round(v / 10) * 10 : Math.round(v));

  return (
    <Modal title={own ? "Army" : `${c?.name ?? a.owner} – army`} onClose={close}>
      <div className="space-y-4 p-4" data-testid="army-modal">
        <div className="flex items-center gap-3">
          <Flag code={c?.flag ?? null} name={c?.name ?? a.owner} size={32} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-semibold">{a.name}</div>
            <div className="text-xs text-ink-3">{c?.name} · at {placeName(a.location)}{PROVINCE[a.location] && placeName(a.location) !== PROVINCE[a.location].name ? ` (${PROVINCE[a.location].name})` : ""}</div>
          </div>
          {enemy ? <Badge tone="danger">Enemy</Badge> : own ? <Badge tone="accent">{a.auto ? "General staff" : "Our command"}</Badge> : null}
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <Stat k="Troops" v={known ? `${Math.round(a.size * 10) / 10}k` : `~${approx(a.size)}k (estimate)`} />
          <Stat k="Combat power" v={known ? String(Math.round(armyPower(w, a))) : "Unknown"} />
          <Stat k="Order" v={STANCE_LABEL[a.stance]} />
          <Stat k="Battles won / lost" v={`${a.record?.[0] ?? 0} / ${a.record?.[1] ?? 0}`} />
          <Stat k="Status" v={a.battle ? `In battle at ${placeName(a.battle.pid)} (day ${a.battle.day})` : dest ? `Moving to ${placeName(dest)} (${Math.max(1, armyDays(a))} d)` : (a.dug ?? 0) > 10 ? `Dug in (${a.dug} d)` : "Stationary"} />
          <Stat k="Raised" v={formatDate(a.created)} />
          {known && <Stat k="Condition" v={fatigue < 25 ? "Fresh" : fatigue < 60 ? "Tired" : "Exhausted"} />}
          {known && <Stat k="Supply" v={supply >= 80 ? "Good" : supply >= 55 ? "Strained" : "Poor"} />}
          {known && <Stat k="Equipped" v={`${Math.round(equipOf(w, a))}%`} />}
          {known && <Stat k="Tactic" v={tacticOf(a).label} />}
          {own && <Stat k="Upkeep" v={`$${(Math.round(upkeepOf(w, a) * 100) / 100).toFixed(2)} bn a year`} />}
        </dl>
        {known && (
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div><div className="mb-1 flex justify-between text-ink-3"><span>Morale</span><span className="tabular">{Math.round(a.morale)}</span></div><Meter value={a.morale} tone={a.morale < 30 ? "danger" : a.morale < 50 ? "warn" : "ok"} /></div>
            <div><div className="mb-1 flex justify-between text-ink-3"><span>Experience</span><span className="tabular">{Math.round(a.experience)}</span></div><Meter value={a.experience} tone="accent" /></div>
            <div><div className="mb-1 flex justify-between text-ink-3"><span>Equipment</span><span className="tabular">{Math.round(equipOf(w, a))}%</span></div><Meter value={equipOf(w, a)} tone={equipOf(w, a) < 25 ? "warn" : "accent"} /></div>
            <div><div className="mb-1 flex justify-between text-ink-3"><span>Momentum</span><span className="tabular">{Math.round(a.momentum ?? 50)}</span></div><Meter value={a.momentum ?? 50} tone={(a.momentum ?? 50) < 35 ? "warn" : "ok"} /></div>
          </div>
        )}
        {outlook !== null && known && (
          <p className="rounded-sm border border-line px-2 py-1.5 text-xs text-ink-2" data-testid="battle-outlook">
            Battle outlook: <span className={outlook >= 0.6 ? "text-ok" : outlook >= 0.4 ? "text-ink" : "!text-danger"}>{outlook >= 0.6 ? "favorable" : outlook >= 0.4 ? "even" : "unfavorable"}</span>. The fight goes on until one side breaks.
          </p>
        )}
        {!known && <p className="text-xs text-ink-3">Send spies to gather intelligence for exact figures.</p>}

        {own && (
          <>
            <div className="space-y-2 border-t border-line pt-3">
              <div className="label">Orders</div>
              <div className="flex flex-wrap gap-1.5">
                <Button variant="primary" className="!py-1 text-xs" onClick={() => g.startMove(a.id)}>Move (click map)</Button>
                {nearestFront && <Button className="!py-1 text-xs" onClick={() => act(`Send ${a.name} to the front`, { type: "army_move", army: a.id, to: nearestFront })}>To the front</Button>}
                {cap && cap !== a.location && <Button className="!py-1 text-xs" onClick={() => act(`Return ${a.name} to the capital`, { type: "army_move", army: a.id, to: cap })}>To the capital</Button>}
                {dest && <Button className="!py-1 text-xs" onClick={() => act(`Halt ${a.name}`, { type: "army_order", army: a.id, hold: true })}>{a.battle ? "Break off attack" : "Halt"}</Button>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(STANCE_LABEL) as Army["stance"][]).map((s) => (
                  <Button key={s} className="!py-1 text-xs" variant={a.stance === s ? "primary" : "default"} onClick={() => act(`${a.name}: ${STANCE_LABEL[s].toLowerCase()}`, { type: "army_order", army: a.id, stance: s })}>{STANCE_LABEL[s]}</Button>
                ))}
              </div>
              <label className="block text-xs text-ink-2">
                <span className="label">Tactic</span>
                <select aria-label="Tactic" data-testid="army-tactic" value={a.tactic ?? "balanced"} onChange={(e) => act(`${a.name}: ${TACTICS[e.target.value as Tactic].label.toLowerCase()}`, { type: "army_order", army: a.id, tactic: e.target.value })}
                  className="mt-1 w-full rounded-sm border border-line bg-bg px-2 py-1.5 text-sm text-ink outline-none focus:border-accent/60">
                  {(Object.keys(TACTICS) as Tactic[]).map((t) => <option key={t} value={t}>{TACTICS[t].label}{TACTICS[t].use !== "any" ? ` (${TACTICS[t].use})` : ""}</option>)}
                </select>
                <span className="mt-1 block text-ink-3">{tacticOf(a).text}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-ink-2">
                <input type="checkbox" checked={a.auto} onChange={(e) => act(`${a.name}: ${e.target.checked ? "general staff command" : "direct command"}`, { type: "army_order", army: a.id, auto: e.target.checked })} />
                Let the general staff command this army (moves to the front automatically)
              </label>
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <div className="label">Name</div>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name && name.trim() !== a.name) act(`Rename ${a.name} to ${name.trim()}`, { type: "army_order", army: a.id, name: name.trim() }); setName(null); }}>
                <input aria-label="Army name" value={name ?? a.name} onChange={(e) => setName(e.target.value)} maxLength={40}
                  className="min-w-0 flex-1 rounded-sm border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent/60" />
                <Button type="submit" className="!py-1 text-xs" disabled={!name || name.trim().length < 2 || name.trim() === a.name}>Rename</Button>
              </form>
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
              {a.size >= 4 && <Button className="!py-1 text-xs" onClick={() => act(`Split ${a.name}`, { type: "army_split", army: a.id })}>Split in two</Button>}
              {nearby.map((b) => <Button key={b.id} className="!py-1 text-xs" onClick={() => act(`Merge ${a.name} into ${b.name}`, { type: "army_merge", army: a.id, into: b.id })}>Merge into {b.name}</Button>)}
              <Button variant="ghost" className="!py-1 text-xs !text-danger" onClick={() => { const t = disbandTerms(w, a); if (window.confirm(`Disband ${a.name}?\n\n${t.units ? `${t.units} units of equipment return to the arsenal. ` : ""}Saves $${t.upkeep} bn a year. Approval ${t.approval >= 0 ? "+" : ""}${Math.round(t.approval * 10) / 10}${t.war ? " (we are at war – people will not like it)" : ""}.`)) { act(`Disband ${a.name}`, { type: "army_disband", army: a.id }); close(); } }}>Disband</Button>
            </div>
          </>
        )}
        {enemy && (
          <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
            <Button className="!py-1 text-xs" onClick={() => confirm(strikeView(w, w.playerId, a.owner), `Air strikes on ${c?.name}`, { type: "air_strike", from: w.playerId, to: a.owner }, "Launch strikes")}>Air strike</Button>
            <Button className="!py-1 text-xs" onClick={() => confirm(spyView(w, w.playerId, a.owner, "Sabotage"), `Sabotage ${c?.name}'s army`, { type: "spy_op", from: w.playerId, to: a.owner, op: "sabotage" }, "Order sabotage")}>Sabotage</Button>
            {!known && <Button className="!py-1 text-xs" onClick={() => confirm(spyView(w, w.playerId, a.owner, "Gather intelligence"), `Gather intelligence on ${c?.name}`, { type: "spy_op", from: w.playerId, to: a.owner, op: "intel" }, "Send spies")}>Gather intelligence</Button>}
          </div>
        )}
      </div>
      <ConfirmAction pending={ask} onClose={() => setAsk(null)} />
    </Modal>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-xs text-ink-3">{k}</dt><dd className="tabular text-ink">{v}</dd></div>;
}
const d2 = (p: string, q: string) => (PROVINCE[p].x - PROVINCE[q].x) ** 2 + (PROVINCE[p].y - PROVINCE[q].y) ** 2;
