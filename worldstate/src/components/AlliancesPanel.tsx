"use client";
/** Alliansfliken i rådgivarpanelen: spelarens allianser, omröstningar, förslag och nya allianser. */
import { useMemo, useState } from "react";
import { playerAlliances, RULE_LABEL, standing, tally, VOTE_INFO, VOTE_KINDS } from "@/engine/alliances";
import { formatDate } from "@/engine/date";
import { getRelation } from "@/engine/relations";
import type { AllianceVote, Treaty, VoteKind, WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, cx } from "@/ui/primitives";

const field = "w-full rounded-sm border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent/60";
const TYPE_LABEL: Record<string, string> = { defense: "Defense", economic: "Economic", political: "Political", integration: "Integration", organization: "Organization" };

export default function AlliancesPanel() {
  const g = useGame();
  useGame((s) => s.rev);
  const w = g.world!;
  const mine = playerAlliances(w);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const t = mine.find((x) => x.id === sel) ?? mine[0];
  const lastAdvisor = [...w.chat].reverse().find((m) => m.role === "advisor" || m.role === "system");
  const invites = w.dilemmas.filter((d) => d.status === "open" && d.id.startsWith("dl_invite_"));
  const others = w.treaties.filter((x) => x.active && !x.hub && !x.members.includes(w.playerId) && x.members.length >= 2)
    .sort((a, b) => Number(!!b.leader) - Number(!!a.leader) || b.founded.localeCompare(a.founded) || b.members.length - a.members.length).slice(0, 14);

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto" data-testid="alliances-panel">
      {lastAdvisor && w.chat.length > 1 && (
        <div className="border-b border-line px-3 py-2 text-xs text-ink-2">
          <span className="text-ink-3">{lastAdvisor.meta?.speaker ?? "Advisor"}: </span>{lastAdvisor.text.slice(0, 220)}{lastAdvisor.text.length > 220 ? "…" : ""}
          <button className="ml-1 text-accent hover:underline" onClick={() => g.setAdvisorTab("chat")}>Open chat</button>
          {!!lastAdvisor.meta?.choices?.length && lastAdvisor.meta.verdict === "confirm" && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">{lastAdvisor.meta.choices.map((c) => <Button key={c.command} className="!px-2 !py-0.5 text-xs" onClick={() => void g.send(c.command)}>{c.label}</Button>)}</div>
          )}
        </div>
      )}
      {invites.map((d) => (
        <button key={d.id} onClick={() => g.showDilemma(d.id)} className="block w-full border-b border-line px-3 py-2 text-left text-sm hover:bg-raised">
          <span className="label !text-warn">Invitation</span><span className="block">{d.title}</span>
        </button>
      ))}

      <section className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="label">Our alliances</h3>
          <Button className="!px-2 !py-1 text-xs" onClick={() => setCreating(!creating)}>{creating ? "Cancel" : "Found new alliance"}</Button>
        </div>
        {creating && <CreateForm w={w} onDone={() => setCreating(false)} />}
        {!mine.length && !creating && <p className="text-sm text-ink-3">We are not a member of any alliance. Found one, or accept an invitation.</p>}
        {mine.length > 1 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {mine.map((x) => (
              <button key={x.id} onClick={() => setSel(x.id)} className={cx("rounded-sm border px-2 py-0.5 text-xs", x.id === t?.id ? "border-accent text-ink" : "border-line text-ink-2 hover:border-line-strong")}>{x.short}</button>
            ))}
          </div>
        )}
        {t && <AllianceDetail w={w} t={t} />}
      </section>

      {!!others.length && (
        <section className="border-t border-line p-3">
          <h3 className="label mb-2">Other alliances</h3>
          <ul className="space-y-1.5">
            {others.map((x) => (
              <li key={x.id} className="text-sm">
                <span className="font-medium">{x.short}</span> <span className="text-ink-2">{x.name}</span>
                <span className="block text-xs text-ink-3">{TYPE_LABEL[x.type] ?? x.type} · {x.members.length} members{x.leader ? ` · led by ${w.countries[x.leader]?.name}` : ""} · since {x.founded.slice(0, 4)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function AllianceDetail({ w, t }: { w: WorldState; t: Treaty }) {
  const send = useGame((s) => s.send);
  const votes = (w.votes ?? []).filter((v) => v.treatyId === t.id).slice().reverse();
  const open = votes.filter((v) => v.status === "open");
  const closed = votes.filter((v) => v.status !== "open").slice(0, 6);
  const [proposing, setProposing] = useState(false);
  const [allMembers, setAllMembers] = useState(false);
  const shown = allMembers ? t.members : t.members.slice(0, 10);
  return (
    <div className="rounded-md border border-line" data-testid="alliance-detail">
      <div className="border-b border-line p-2.5">
        <div className="flex items-start gap-2">
          <div className="flex-1"><span className="font-medium">{t.name}</span> <span className="text-ink-3">({t.short})</span></div>
          <Badge tone="accent">{TYPE_LABEL[t.type] ?? t.type}</Badge>
        </div>
        <div className="mt-0.5 text-xs text-ink-3">
          {t.members.length} members · founded {t.founded.slice(0, 4)}{t.leader ? ` · led by ${w.countries[t.leader]?.name}` : ""}{t.obligations.includes("mutual_defense") ? " · mutual defense" : ""}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {shown.map((m) => (
            <span key={m} title={`${w.countries[m]?.name} – relations ${Math.round(getRelation(w, m, w.playerId))}`} className={cx("flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px]", m === w.playerId ? "border-accent text-ink" : "border-line text-ink-2")}>
              <Flag code={w.countries[m]?.flag ?? null} name={w.countries[m]?.name ?? m} size={12} />{w.countries[m]?.name}
            </span>
          ))}
          {t.members.length > 10 && <button className="px-1 text-[11px] text-accent hover:underline" onClick={() => setAllMembers(!allMembers)}>{allMembers ? "Show fewer" : `+${t.members.length - 10} more`}</button>}
        </div>
      </div>
      <Standing w={w} t={t} />
      <div className="p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <h4 className="label">Votes</h4>
          <Button className="!px-2 !py-1 text-xs" variant={proposing ? "default" : "primary"} onClick={() => setProposing(!proposing)}>{proposing ? "Cancel" : "Propose a vote"}</Button>
        </div>
        {proposing && <ProposeForm w={w} t={t} onDone={() => setProposing(false)} />}
        {!open.length && !closed.length && !proposing && <p className="text-xs text-ink-3">No votes yet. Propose collective sanctions, joint military action, new members and more.</p>}
        <ul className="space-y-2">
          {open.map((v) => <VoteCard key={v.id} w={w} v={v} onVote={(c) => void send(`/vote ${v.id} ${c}`)} />)}
          {closed.map((v) => <VoteCard key={v.id} w={w} v={v} />)}
        </ul>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line p-2.5 text-xs">
        {w.scheduled.some((e) => e.status === "pending" && e.title.includes(`leaves ${t.short}`))
          ? <span className="text-warn">Withdrawal from {t.short} pending: {formatDate(w.scheduled.find((e) => e.status === "pending" && e.title.includes(`leaves ${t.short}`))!.due)}</span>
          : <><span className="text-ink-3">Membership is voluntary; leaving harms relations with the members.</span>
            <Button variant="ghost" className="shrink-0 !py-1 text-xs !text-danger" onClick={() => void send(`Leave the ${t.name}`)}>Leave {t.short}</Button></>}
      </div>
    </div>
  );
}

function VoteCard({ w, v, onVote }: { w: WorldState; v: AllianceVote; onVote?: (c: "yes" | "no" | "abstain") => void }) {
  const r = tally(w, v);
  const mine = v.votes[w.playerId];
  const [more, setMore] = useState(false);
  const total = Math.max(1, r.members.length);
  return (
    <li className="rounded-sm border border-line p-2 text-sm" data-testid="vote-card">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <span className="font-medium">{VOTE_INFO[v.kind].label}</span> – {w.countries[v.target]?.name ?? v.target}
          <span className="block text-xs text-ink-3">Proposed by {w.countries[v.proposer]?.name} · {RULE_LABEL[v.rule]} · {v.status === "open" ? `closes ${formatDate(v.closes)}` : formatDate(v.closes)}</span>
        </div>
        <Badge tone={v.status === "passed" ? "ok" : v.status === "failed" ? "danger" : "accent"}>{v.status}</Badge>
      </div>
      <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-sm bg-raised" aria-label={`${r.yes} yes, ${r.no} no, ${r.abstain} abstain`}>
        <div className="bg-ok" style={{ width: `${(r.yes / total) * 100}%` }} />
        <div className="bg-danger" style={{ width: `${(r.no / total) * 100}%` }} />
        <div className="bg-ink-3/40" style={{ width: `${(r.abstain / total) * 100}%` }} />
      </div>
      <div className="tabular mt-1 text-xs text-ink-2">{r.yes} yes · {r.no} no · {r.abstain} abstain{r.pending ? ` · ${r.pending} pending` : ""}{v.status === "open" ? (r.passes ? " · currently passing" : " · currently failing") : ""}</div>
      {v.outcome && <div className="mt-0.5 text-xs text-ink-3">{v.outcome}</div>}
      <button className="mt-1 text-xs text-accent hover:underline" onClick={() => setMore(!more)}>{more ? "Hide positions" : "Member positions"}</button>
      {more && (
        <ul className="mt-1 space-y-0.5 text-xs">
          {r.members.map((m) => (
            <li key={m} className="flex gap-2">
              <span className={cx("w-14 shrink-0", v.votes[m] === "yes" ? "text-ok" : v.votes[m] === "no" ? "!text-danger" : "text-ink-3")}>{v.votes[m] ?? "pending"}</span>
              <span className="text-ink-2">{w.countries[m]?.name}{v.reasons[m] ? <span className="text-ink-3"> – {v.reasons[m]}</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
      {v.status === "open" && v.target === w.playerId && <p className="mt-2 text-xs text-warn">This vote is about us – we are not allowed to vote.</p>}
      {onVote && v.status === "open" && v.target !== w.playerId && (
        <div className="mt-2 flex items-center gap-1.5">
          <span className="text-xs text-ink-3">{mine ? `Our vote: ${mine}` : "Our vote:"}</span>
          {(["yes", "no", "abstain"] as const).map((c) => (
            <Button key={c} className="!px-2 !py-0.5 text-xs" variant={mine === c ? "primary" : "default"} onClick={() => onVote(c)}>{c[0].toUpperCase() + c.slice(1)}</Button>
          ))}
        </div>
      )}
    </li>
  );
}

function ProposeForm({ w, t, onDone }: { w: WorldState; t: Treaty; onDone: () => void }) {
  const send = useGame((s) => s.send);
  const selected = useGame((s) => s.selected);
  const [kind, setKind] = useState<VoteKind>("sanction");
  const info = VOTE_INFO[kind];
  const targets = useMemo(() => Object.values(w.countries)
    .filter((c) => c.alive && c.id !== w.playerId && (info.target === "any" || (info.target === "member") === t.members.includes(c.id)))
    .sort((a, b) => a.name.localeCompare(b.name)), [w, t, info.target]);
  const [target, setTarget] = useState<string>("");
  const tgt = targets.some((c) => c.id === target) ? target : targets.some((c) => c.id === selected) ? selected! : targets[0]?.id ?? "";
  return (
    <div className="mb-2 space-y-2 rounded-sm border border-line p-2" data-testid="propose-vote">
      <label className="block text-xs text-ink-3">Motion
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value as VoteKind)} aria-label="Motion">
          {VOTE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </label>
      <label className="block text-xs text-ink-3">Target
        <select className={field} value={tgt} onChange={(e) => setTarget(e.target.value)} aria-label="Target">
          {targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <p className="text-xs text-ink-3">Requires: {RULE_LABEL[kind === "war" || kind === "expel" || kind === "invite" ? "consensus" : kind === "sanction" ? "two_thirds" : "majority"].toLowerCase()}. Voting lasts 10 days.</p>
      <Button variant="primary" className="w-full !py-1 text-xs" disabled={!tgt} onClick={() => { void send(`/vote-propose ${t.id} ${kind} ${tgt}`); onDone(); }}>Table the motion</Button>
    </div>
  );
}

function CreateForm({ w, onDone }: { w: WorldState; onDone: () => void }) {
  const send = useGame((s) => s.send);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [type, setType] = useState("defense");
  const [q, setQ] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const auto = name.split(/[\s-]+/).filter((x) => x && !/^(of|and|the|for)$/i.test(x)).map((x) => x[0]).join("").toUpperCase().slice(0, 8);
  const abbr = short || auto;
  const candidates = Object.values(w.countries).filter((c) => c.alive && c.id !== w.playerId && !members.includes(c.id) && (!q || c.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => getRelation(w, b.id, w.playerId) - getRelation(w, a.id, w.playerId)).slice(0, 8);
  const ok = name.trim().length >= 3 && abbr.length >= 2 && members.length > 0;
  return (
    <div className="mb-3 space-y-2 rounded-md border border-line p-2.5" data-testid="create-alliance">
      <label className="block text-xs text-ink-3">Name
        <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="African Defence Alliance" maxLength={70} aria-label="Alliance name" />
      </label>
      <div className="flex gap-2">
        <label className="block w-28 text-xs text-ink-3">Abbreviation
          <input className={field} value={short} onChange={(e) => setShort(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} placeholder={auto || "ADA"} maxLength={8} aria-label="Abbreviation" />
        </label>
        <label className="block flex-1 text-xs text-ink-3">Type
          <select className={field} value={type} onChange={(e) => setType(e.target.value)} aria-label="Alliance type">
            <option value="defense">Defense (mutual defense)</option>
            <option value="economic">Economic (free trade)</option>
            <option value="political">Political (coordination)</option>
          </select>
        </label>
      </div>
      <div className="text-xs text-ink-3">Invite founding members</div>
      {!!members.length && (
        <div className="flex flex-wrap gap-1">
          {members.map((m) => <button key={m} onClick={() => setMembers(members.filter((x) => x !== m))} className="rounded-sm border border-accent px-1.5 py-0.5 text-[11px]">{w.countries[m].name} ×</button>)}
        </div>
      )}
      <input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search countries" aria-label="Search countries" />
      <ul className="max-h-36 overflow-y-auto text-sm">
        {candidates.map((c) => (
          <li key={c.id}>
            <button className="flex w-full items-center gap-2 px-1 py-1 text-left hover:bg-raised" onClick={() => { setMembers([...members, c.id].slice(0, 20)); setQ(""); }}>
              <Flag code={c.flag} name={c.name} size={14} /><span className="flex-1">{c.name}</span><span className="tabular text-xs text-ink-3">{Math.round(getRelation(w, c.id, w.playerId))}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="primary" className="w-full !py-1 text-xs" disabled={!ok}
        onClick={() => { void send(`/alliance-create ${JSON.stringify({ name: name.trim(), short: abbr, type, members })}`); onDone(); }}>
        Send invitations{abbr ? ` to found the ${abbr}` : ""}
      </Button>
    </div>
  );
}

/** Hur medlemmarna ser på oss. Vid dålig ställning kan de rösta om att utesluta oss. */
function Standing({ w, t }: { w: WorldState; t: Treaty }) {
  if (t.leader === w.playerId) return null;
  const st = standing(w, t, w.playerId);
  const label = st.level === "good" ? "Good" : st.level === "strained" ? "Strained" : "At risk of expulsion";
  return (
    <div className="border-b border-line px-2.5 py-2 text-xs" data-testid="alliance-standing">
      <span className="text-ink-3">Our standing: </span>
      <span className={st.level === "good" ? "text-ink-2" : st.level === "strained" ? "text-warn" : "!text-danger"}>{label}</span>
      {st.level !== "good" && st.reasons.length > 0 && <span className="block text-ink-3">{st.reasons.slice(0, 3).join(" · ")}</span>}
    </div>
  );
}
