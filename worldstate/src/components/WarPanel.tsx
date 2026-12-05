"use client";
/** Krigsfliken (syns bara i krig): läge, arméer, strategi, fred, spioner, flyg, rekrytering och allierad hjälp. */
import { useState } from "react";
import { playerAlliances } from "@/engine/alliances";
import { armyDays, frontProvinces, isIntel, placeName } from "@/engine/armies";
import { battlesFor } from "@/engine/combat";
import { MAX_NEW_ARMIES_PER_YEAR, mobilizeView, peaceView, recruitView, spyView, strikeView, usage, type Terms } from "@/engine/costs";
import ConfirmAction, { type PendingAction } from "./ConfirmAction";
import Coalition from "./Coalition";
import { OpenConference } from "./PeaceConference";
import { formatDate } from "@/engine/date";
import { PEACE_TERMS, peaceAppraisal, SPY_OPS, type PeaceTerms, type SpyOp } from "@/engine/ops";
import { sideOf, sidePower, warScore } from "@/engine/war";
import type { War, WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, Meter, cx } from "@/ui/primitives";

export default function WarPanel() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world!;
  const wars = w.wars.filter((x) => sideOf(x, w.playerId) >= 0);
  if (!wars.length) return <p className="p-3 text-sm text-ink-3">We are at peace.</p>;
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto" data-testid="war-panel">
      {wars.map((war) => <WarCard key={war.id} w={w} war={war} />)}
    </div>
  );
}

function WarCard({ w, war }: { w: WorldState; war: War }) {
  const g = useGame();
  const p = w.playerId;
  const side = sideOf(war, p) as 0 | 1;
  const foes = side === 0 ? war.defenders : war.attackers;
  const friends = (side === 0 ? war.attackers : war.defenders).filter((x) => x !== p);
  const [enemy, setEnemy] = useState(foes[0]);
  const E = w.countries[enemy] ? enemy : foes[0];
  const act = (label: string, action: Record<string, unknown>) => void g.send(`/act ${JSON.stringify({ label, action })}`);
  const [ask, setAsk] = useState<PendingAction | null>(null);
  const confirm = (terms: Terms, label: string, action: Record<string, unknown>, button: string) => setAsk({ terms, confirm: button, run: () => act(label, action) });
  const recruits = usage(w, p, "recruit", 365), strikes = usage(w, p, "strike", 30);
  const score = warScore(w, war) * (side === 0 ? 1 : -1);
  const ratio = sidePower(w, war, side) / Math.max(1, sidePower(w, war, (1 - side) as 0 | 1));
  const exUs = war.exhaustion?.[side] ?? 0, exThem = war.exhaustion?.[1 - side] ?? 0;
  const stance = war.stance?.[p] ?? "normal";
  const mine = w.armies.filter((a) => a.owner === p);
  const theirs = w.armies.filter((a) => foes.includes(a.owner));
  const intel = isIntel(w, p, E);
  const front = frontProvinces(w, p, war);
  const held = Object.entries(w.occupied).filter(([pid, c]) => c === p || (friends.includes(c) && foes.includes(w.provinceOwner[pid] ?? ""))).length;
  const lost = Object.entries(w.occupied).filter(([pid, c]) => w.provinceOwner[pid] === p && foes.includes(c)).length;
  const alliances = playerAlliances(w).filter((t) => t.type === "defense" && !t.members.includes(E));
  const openVote = (tid: string) => (w.votes ?? []).some((v) => v.status === "open" && v.treatyId === tid && v.kind === "war" && v.target === E);
  const battles = battlesFor(w, p).filter((b) => [...b.attackers, ...b.defenders].some((x) => foes.includes(x.owner)) || foes.includes(w.occupied[b.pid] ?? ""));
  const news = w.news.filter((n) => n.category === "conflict" && n.countries.some((c) => foes.includes(c)) && n.countries.includes(p)).slice(0, 5);

  return (
    <div className="space-y-4 border-b border-line p-3" data-testid="war-card">
      <div>
        <div className="flex items-start gap-2">
          <h3 className="flex-1 font-medium">{war.name}</h3>
          <Badge tone="danger">Since {formatDate(war.started)}</Badge>
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {foes.map((f) => (
            <button key={f} onClick={() => setEnemy(f)} className={cx("flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px]", f === E ? "border-danger text-ink" : "border-line text-ink-2")}>
              <Flag code={w.countries[f]?.flag ?? null} name={w.countries[f]?.name ?? f} size={12} />{w.countries[f]?.name}
            </button>
          ))}
        </div>
        {!!friends.length && <div className="mt-1 text-xs text-ink-3">Allies in the war: {friends.map((f) => w.countries[f]?.name).join(", ")}</div>}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <Row k="War score" v={`${score > 0 ? "+" : ""}${score}`} tone={score > 0 ? "ok" : score < 0 ? "danger" : undefined} />
        <Row k="Strength ratio" v={ratio.toFixed(2)} tone={ratio >= 1 ? "ok" : "danger"} />
        <Row k="Enemy land we hold" v={String(held)} />
        <Row k="Our land occupied" v={String(lost)} tone={lost ? "danger" : undefined} />
        <Row k="Casualties (both sides)" v={`${Math.round(war.casualties ?? 0)}k`} />
        <Row k="Front provinces" v={String(front.length)} />
      </dl>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div><div className="mb-1 flex justify-between text-ink-3"><span>Our exhaustion</span><span className="tabular">{Math.round(exUs)}</span></div><Meter value={exUs} tone={exUs > 70 ? "danger" : exUs > 40 ? "warn" : "accent"} /></div>
        <div><div className="mb-1 flex justify-between text-ink-3"><span>Their exhaustion</span><span className="tabular">{Math.round(exThem)}</span></div><Meter value={exThem} tone="accent" /></div>
      </div>

      <Section title="Strategy">
        {(["offensive", "normal", "defensive"] as const).map((s) => (
          <Button key={s} className="!py-1 text-xs" variant={stance === s ? "primary" : "default"} onClick={() => act(`War strategy: ${s}`, { type: "war_stance", country: p, stance: s })}>{s[0].toUpperCase() + s.slice(1)}</Button>
        ))}
        <Button className="!py-1 text-xs" onClick={() => void g.send(`/act ${JSON.stringify({ label: "All armies under general staff command", actions: mine.map((a) => ({ type: "army_order", army: a.id, auto: true })) })}`)}>All armies to general staff</Button>
      </Section>

      {!!battles.length && (
        <div>
          <div className="label mb-1.5">Battles</div>
          <ul className="space-y-1" data-testid="battle-list">
            {battles.map((b) => {
              const ours = b.attackers.some((x) => x.owner === p || friends.includes(x.owner));
              const odds = ours ? b.odds : 1 - b.odds;
              const lead = [...b.attackers, ...b.defenders].find((x) => x.owner === p);
              return (
                <li key={b.pid}>
                  <button disabled={!lead} onClick={() => lead && g.showArmy(lead.id)} className="flex w-full items-center gap-2 rounded-sm border border-line px-2 py-1.5 text-left text-xs enabled:hover:border-line-strong">
                    <span className="min-w-0 flex-1 truncate text-ink"><span className="font-medium">{placeName(b.pid)}</span> <span className="text-ink-3">· {ours ? "we attack" : "we defend"} · day {b.day}</span></span>
                    <span className={cx("shrink-0", odds >= 0.6 ? "text-ok" : odds >= 0.4 ? "text-ink-2" : "!text-danger")}>{odds >= 0.6 ? "Favorable" : odds >= 0.4 ? "Even" : "Unfavorable"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div>
        <div className="label mb-1.5">Our armies</div>
        <ul className="space-y-1">
          {mine.map((a) => (
            <li key={a.id}>
              <button onClick={() => g.showArmy(a.id)} className="flex w-full items-center gap-2 rounded-sm border border-line px-2 py-1.5 text-left text-xs hover:border-line-strong" data-testid="war-army">
                <span className="font-medium text-ink">{a.name}</span>
                <span className="tabular text-ink-2">{Math.round(a.size)}k</span>
                <span className="min-w-0 flex-1 truncate text-ink-3">{a.battle ? `fighting at ${placeName(a.battle.pid)} (day ${a.battle.day})` : a.path?.length ? `→ ${placeName((a.target ?? a.path.at(-1)!).replace("~", ""))} (${armyDays(a)} d)` : placeName(a.location)}</span>
                <span className={cx("tabular", a.morale < 35 ? "!text-danger" : "text-ink-3")}>m{Math.round(a.morale)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Button className="!py-1 text-xs" onClick={() => confirm(recruitView(w, p), "Raise a new army", { type: "army_recruit", country: p }, "Raise army")}>Raise new army ({recruits}/{MAX_NEW_ARMIES_PER_YEAR} this year)</Button>
          <Button className="!py-1 text-xs" onClick={() => confirm(mobilizeView(w, p), "Mobilize the reserves", { type: "mobilize", country: p }, "Mobilize")}>Mobilize reserves</Button>
        </div>
      </div>

      <div>
        <div className="label mb-1.5">Enemy forces</div>
        <p className="text-xs text-ink-2">
          {theirs.length} armies{intel ? `, ${Math.round(theirs.filter((a) => a.owner === E).reduce((s, a) => s + a.size, 0))}k troops (${w.countries[E]?.name}, intelligence)` : " – exact strength unknown"}.
          {" "}{theirs.filter((a) => a.owner === E).sort((a, b) => b.size - a.size).slice(0, 3).map((a) => `${a.name} near ${placeName(a.location)}`).join("; ")}
        </p>
      </div>

      <Coalition w={w} war={war} />

      <Section title="Military operations">
        <Button className="!py-1 text-xs" onClick={() => confirm(strikeView(w, p, E), `Air strikes on ${w.countries[E]?.name}`, { type: "air_strike", from: p, to: E }, "Launch strikes")}>Air strike{strikes ? ` (${strikes} in 30 d)` : ""}</Button>
        <Button className="!py-1 text-xs" onClick={() => void g.send("Ask for military help")}>Request military help</Button>
        {alliances.map((t) => (
          <Button key={t.id} className="!py-1 text-xs" disabled={openVote(t.id)} onClick={() => act(`Ask ${t.short} to join the war`, { type: "alliance_vote", treatyId: t.id, proposer: p, kind: "war", target: E })}>
            {openVote(t.id) ? `${t.short} vote open` : `Call on ${t.short} for help`}
          </Button>
        ))}
      </Section>

      <Section title="Intelligence and covert action">
        {(["intel", "sabotage", "propaganda", "unrest", "cyber"] as SpyOp[]).map((op) => (
          <Button key={op} className="!py-1 text-xs" title={SPY_OPS[op].desc} onClick={() => confirm(spyView(w, p, E, SPY_OPS[op].label), `${SPY_OPS[op].label}: ${w.countries[E]?.name}`, { type: "spy_op", from: p, to: E, op }, "Order operation")}>{SPY_OPS[op].label}</Button>
        ))}
      </Section>

      <div>
        <div className="label mb-1.5">Peace</div>
        <OpenConference w={w} enemy={E} />
        <div className="mt-2 mb-1 text-[11px] text-ink-3">Or send a quick offer:</div>
        <ul className="space-y-1">
          {(Object.keys(PEACE_TERMS) as PeaceTerms[]).map((k) => {
            const ap = peaceAppraisal(w, war, p, k);
            const odds = ap.score >= 5 ? "Likely accepted" : ap.score >= -5 ? "Uncertain" : "Likely rejected";
            return (
              <li key={k}>
                <button className="flex w-full items-start gap-2 rounded-sm border border-line px-2 py-1.5 text-left text-xs hover:border-accent" data-testid={`peace-${k}`}
                  onClick={() => confirm(peaceView(w, p, E, PEACE_TERMS[k].label, odds), `Offer ${w.countries[E]?.name}: ${PEACE_TERMS[k].label.toLowerCase()}`, { type: "peace_offer", from: p, to: E, terms: k }, "Send offer")}>
                  <span className="flex-1"><span className="block text-ink">{PEACE_TERMS[k].label}</span><span className="text-ink-3">{PEACE_TERMS[k].desc}</span></span>
                  <span className={cx("shrink-0", ap.score >= 5 ? "text-ok" : ap.score >= -5 ? "text-ink-2" : "!text-danger")}>{odds}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {!!news.length && (
        <div>
          <div className="label mb-1.5">From the front</div>
          <ul className="space-y-1 text-xs">{news.map((n) => <li key={n.id} className="text-ink-2"><span className="tabular text-ink-3">{formatDate(n.date)}</span> {n.headline}</li>)}</ul>
        </div>
      )}
      <ConfirmAction pending={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><div className="label mb-1.5">{title}</div><div className="flex flex-wrap gap-1.5">{children}</div></div>;
}
function Row({ k, v, tone }: { k: string; v: string; tone?: "ok" | "danger" }) {
  return <div className="flex justify-between gap-2"><dt className="text-ink-3">{k}</dt><dd className={cx("tabular", tone === "ok" ? "text-ok" : tone === "danger" ? "!text-danger" : "text-ink-2")}>{v}</dd></div>;
}
