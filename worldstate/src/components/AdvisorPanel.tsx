"use client";
import { useEffect, useRef, useState } from "react";
import { getProvider } from "@/ai/service";
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import type { ChatMessage } from "@/engine/types";
import { useGame, type AdvisorTab as Tab } from "@/store/game";
import AlliancesPanel from "./AlliancesPanel";
import WarPanel from "./WarPanel";
import { Badge, Button, Icon, Meter, PanelHeader, Tabs, cx } from "@/ui/primitives";

const SUGGESTIONS = [
  "What is our situation?",
  "Make a state visit to Japan",
  "Invest in renewable energy",
  "Impose sanctions on Russia",
  "Propose a defense alliance with Norway and Finland",
  "Show our alliance",
];
const VERDICT_TONE: Record<string, "accent" | "ok" | "warn" | "danger" | "default"> = {
  executed: "ok", scheduled: "accent", negotiating: "accent", rejected: "danger", clarify: "warn", confirm: "warn", briefing: "default",
};

export default function AdvisorPanel({ onCollapse, collapseIcon = "right" }: { onCollapse?: () => void; collapseIcon?: string }) {
  const g = useGame();
  useGame((s) => s.rev);
  const tab = g.advisorTab, setTab = g.setAdvisorTab;
  const w = g.world!;
  const open = w.negotiations.filter((n) => (n.status === "open" || n.status === "countered") && [n.proposer, ...n.parties].includes(w.playerId));
  const atWar = w.wars.some((x) => x.attackers.includes(w.playerId) || x.defenders.includes(w.playerId));
  const pendingVotes = (w.votes ?? []).filter((v) => v.status === "open" && !v.votes[w.playerId] && v.target !== w.playerId && w.treaties.find((x) => x.id === v.treatyId)?.members.includes(w.playerId)).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="advisor-panel">
      <PanelHeader title={t("panel.advisor")} onCollapse={onCollapse} collapseIcon={collapseIcon}
        right={<span className="text-[10px] text-ink-3" title="Free offline engine; external AI can be connected later">{getProvider().label}</span>} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: "chat", label: t("tab.chat") }, { id: "talks", label: t("tab.talks"), badge: open.length }, { id: "alliances", label: t("tab.alliances"), badge: pendingVotes }, ...(atWar ? [{ id: "war" as Tab, label: t("tab.war") }] : []), { id: "agenda", label: t("tab.agenda") }]} />
      {tab === "chat" && <Chat />}
      {tab === "talks" && <Talks />}
      {tab === "alliances" && <AlliancesPanel />}
      {tab === "war" && (atWar ? <WarPanel /> : <Chat />)}
      {tab === "agenda" && <Agenda />}
    </div>
  );
}

function Chat() {
  const g = useGame();
  const w = g.world!;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const n = w.chat.length;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [n, g.busy]);
  const send = (s: string) => { if (!s.trim()) return; setText(""); void g.send(s); };
  return (
    <>
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto p-3" data-testid="chat-log">
        {w.chat.length <= 1 && <p className="text-xs leading-relaxed text-ink-3">{t("advisor.empty")}</p>}
        {w.chat.map((m) => <Message key={m.id} m={m} onChoice={send} />)}
        {g.busy && <div className="text-xs text-ink-3">{t("advisor.thinking")}</div>}
        <div ref={end} />
      </div>
      {w.chat.length <= 2 && (
        <div className="scroll-thin flex gap-1.5 overflow-x-auto px-3 pb-2">
          {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="shrink-0 rounded-sm border border-line px-2 py-1 text-[11px] text-ink-2 hover:border-line-strong hover:text-ink">{s}</button>)}
        </div>
      )}
      <form className="flex shrink-0 items-end gap-2 border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={t("advisor.placeholder")} aria-label="Decision"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
          className="min-h-[44px] flex-1 resize-none rounded-sm border border-line bg-bg px-2.5 py-2 text-sm outline-none placeholder:text-ink-3 focus:border-accent/60" />
        <Button type="submit" variant="primary" disabled={!text.trim() || g.busy} className="h-[44px] w-[44px] !px-0" title={t("advisor.send")}><Icon name="send" /></Button>
      </form>
    </>
  );
}

function Message({ m, onChoice }: { m: ChatMessage; onChoice: (c: string) => void }) {
  const g = useGame();
  if (m.role === "player") return <div className="fade-in ml-8 rounded-md border border-accent/30 bg-accent-dim/40 px-3 py-2 text-sm">{m.text}</div>;
  if (m.role === "system" && !m.meta?.newsId) return <div className="fade-in text-xs text-ink-3 italic">{m.text}</div>;
  const meta = m.meta ?? {};
  return (
    <div className={cx("fade-in rounded-md border px-3 py-2.5 text-sm", m.role === "foreign" ? "border-warn/30 bg-warn/5" : m.meta?.newsId ? "border-line-strong bg-raised" : "border-line bg-bg/40")}>
      <div className="mb-1 flex items-center gap-2">
        <span className="label">{meta.speaker ?? (m.role === "foreign" ? "Foreign government" : "Advisor")}</span>
        <span className="text-[10px] text-ink-3">{formatDate(m.date)}</span>
        {meta.verdict && <span className="ml-auto"><Badge tone={VERDICT_TONE[meta.verdict]}>{meta.verdict}</Badge></span>}
      </div>
      {meta.newsId ? (
        <button className="text-left hover:underline" onClick={() => g.openNews(meta.newsId!)}>{m.text}</button>
      ) : <p className="leading-relaxed text-ink">{m.text}</p>}
      {meta.feasibility !== undefined && meta.verdict !== "clarify" && (
        <div className="mt-2"><div className="mb-1 flex justify-between text-[11px] text-ink-3"><span>Assessed feasibility</span><span className="tabular">{Math.round(meta.feasibility)}%</span></div><Meter value={meta.feasibility} /></div>
      )}
      {!!meta.risks?.length && <ul className="mt-2 space-y-0.5 text-xs text-warn">{meta.risks.map((r) => <li key={r}>▲ {r}</li>)}</ul>}
      {!!meta.advisors?.length && (
        <div className="mt-2 space-y-1 border-t border-line pt-2">
          {meta.advisors.map((a) => <p key={a.role} className="text-xs text-ink-2"><span className="text-ink-3">{a.role}:</span> {a.view}</p>)}
        </div>
      )}
      {!!meta.effects?.length && (
        <details className="mt-2 text-xs text-ink-3">
          <summary className="cursor-pointer select-none hover:text-ink-2">Changes ({meta.effects.length})</summary>
          <ul className="mt-1 space-y-0.5">{meta.effects.map((e, i) => <li key={i} className="tabular">{e}</li>)}</ul>
        </details>
      )}
      {!!meta.choices?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">{meta.choices.map((c) => <Button key={c.command} onClick={() => onChoice(c.command)} className="!px-2 !py-1 text-xs">{c.label}</Button>)}</div>
      )}
    </div>
  );
}

function Talks() {
  const w = useGame().world!;
  const send = useGame((s) => s.send);
  const list = w.negotiations.filter((n) => [n.proposer, ...n.parties].includes(w.playerId) || n.terms.mediator === w.playerId).slice().reverse();
  if (!list.length) return <p className="p-3 text-sm text-ink-3">{t("talks.empty")}</p>;
  return (
    <ul className="scroll-thin min-h-0 flex-1 divide-y divide-line overflow-y-auto">
      {list.map((n) => (
        <li key={n.id} className="p-3 text-sm">
          <div className="flex items-start gap-2">
            <div className="flex-1 font-medium">{n.title}</div>
            <Badge tone={n.status === "accepted" ? "ok" : n.status === "rejected" ? "danger" : n.status === "countered" ? "warn" : "accent"}>{n.status}</Badge>
          </div>
          <div className="mt-0.5 text-xs text-ink-3">{n.parties.map((p) => w.countries[p]?.name ?? p).join(", ")}{n.nextMeeting && ` · next meeting ${formatDate(n.nextMeeting)}`}</div>
          <ol className="mt-2 space-y-0.5 border-l border-line pl-2 text-xs text-ink-2">
            {n.history.map((h, i) => <li key={i}><span className="text-ink-3">{formatDate(h.date)} · {w.countries[h.party]?.name ?? h.party}:</span> {h.text}</li>)}
          </ol>
          {n.status === "countered" && n.proposer === w.playerId && (
            <div className="mt-2 flex gap-1.5">
              <Button className="!py-1 text-xs" variant="primary" onClick={() => void send(`/accept-counter ${n.id}`)}>Accept terms</Button>
              <Button className="!py-1 text-xs" onClick={() => void send(`/reject-counter ${n.id}`)}>Reject</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Agenda() {
  const g = useGame();
  const w = g.world!;
  const open = w.dilemmas.filter((d) => d.status === "open");
  const items = [
    ...w.scheduled.filter((e) => e.status === "pending").map((e) => ({ date: e.due, text: e.title })),
    ...w.negotiations.filter((n) => n.status === "open" && n.nextMeeting && [n.proposer, ...n.parties].includes(w.playerId)).map((n) => ({ date: n.nextMeeting!, text: `Meeting: ${n.title}` })),
    ...Object.values(w.countries).filter((c) => c.alive && c.nextElection && (c.id === w.playerId || c.stats.gdp > 1000)).map((c) => ({ date: c.nextElection!, text: `Election in ${c.name}` })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 40);
  if (!items.length && !open.length) return <p className="p-3 text-sm text-ink-3">{t("agenda.empty")}</p>;
  return (
    <ul className="scroll-thin min-h-0 flex-1 divide-y divide-line overflow-y-auto" data-testid="agenda">
      {open.map((d) => (
        <li key={d.id} className="px-3 py-2 text-sm">
          <button className="w-full text-left" onClick={() => g.showDilemma(d.id)}>
            <span className="label !text-warn">{t("dilemma.label")}</span>
            <span className="block text-ink">{d.title}</span>
            <span className="tabular block text-xs text-ink-3">{t("dilemma.deadline")} {formatDate(d.expires)}</span>
          </button>
        </li>
      ))}
      {items.map((x, i) => <li key={i} className="flex gap-3 px-3 py-2 text-sm"><span className="tabular w-24 shrink-0 text-xs text-ink-3">{formatDate(x.date)}</span><span className="text-ink-2">{x.text}</span></li>)}
    </ul>
  );
}
