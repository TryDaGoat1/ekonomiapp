"use client";
/**
 * Koalitionen i krigsfliken: varje allierad med styrka, vad de håller, engagemang och pågående
 * operation. Spelaren kan be om anfall eller försvar av en provins (väljs på kartan) och skicka stöd.
 */
import { useState } from "react";
import { placeName } from "@/engine/armies";
import { coalitionView, supportTerms, OP_DAYS } from "@/engine/coalition";
import type { Terms } from "@/engine/costs";
import { formatDate } from "@/engine/date";
import type { War, WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Badge, Button, Flag, Meter } from "@/ui/primitives";
import ConfirmAction, { type PendingAction } from "./ConfirmAction";

const MOOD = { committed: ["Committed", "ok"], wavering: ["Wavering", "warn"], "wants out": ["Wants out", "danger"] } as const;

export default function Coalition({ w, war }: { w: WorldState; war: War }) {
  const g = useGame();
  const [ask, setAsk] = useState<PendingAction | null>(null);
  const list = coalitionView(w, war);
  if (!list.length) return null;
  const pick = (ally: string, kind: "attack" | "defend") => useGame.setState((s) => ({ coalitionPick: { ally, kind, back: s.sheet }, sheet: null, paused: true }));
  const support = (ally: string) => {
    const t = supportTerms(w, ally);
    const name = w.countries[ally]?.name ?? ally;
    const terms: Terms = {
      title: `Support ${name}`, question: `Send money and weapons to ${name}?`,
      blocked: t.again ? `Our support to ${name} is still arriving.` : undefined,
      consequences: [
        { text: `Costs about ${t.costPct}% of GDP`, tone: "bad" },
        { text: "Their commitment rises for 90 days; their armies get better equipment and morale", tone: "info" },
        { text: "Relations with them improve", tone: "info" },
        ...(t.fiscal.room.level !== "healthy" ? [{ text: `Our treasury is ${t.fiscal.room.level} – it costs more than usual`, tone: "warn" as const }] : []),
      ],
    };
    setAsk({ terms, confirm: "Send support", run: () => { const r = g.perform([{ type: "ally_support", ally }]); useGame.setState({ notice: r.errors[0] ?? r.effects[0] ?? null }); } });
  };
  return (
    <div data-testid="coalition">
      <div className="label mb-1.5">Coalition</div>
      <ul className="space-y-1.5">
        {list.map((v) => {
          const c = w.countries[v.id];
          const [label, tone] = MOOD[v.mood];
          return (
            <li key={v.id} className="rounded-sm border border-line p-2 text-xs">
              <div className="flex items-center gap-2">
                <Flag code={c.flag} name={c.name} size={18} />
                <span className="flex-1 font-medium text-ink">{c.name}</span>
                <Badge tone={tone}>{label}</Badge>
              </div>
              <div className="mt-1 flex gap-3 text-ink-3"><span>{v.troops}k troops · {v.armies} armies</span><span>holds {v.holds} province{v.holds === 1 ? "" : "s"}</span></div>
              <div className="mt-1 flex items-center gap-2"><span className="w-24 shrink-0 text-ink-3">Commitment {v.commitment}</span><div className="flex-1"><Meter value={v.commitment} /></div></div>
              {!!v.reasons.length && <div className="mt-0.5 text-[11px] text-ink-3">{v.reasons.join(" · ")}</div>}
              {v.op && <div className="mt-1 text-[11px] text-accent">Operation: {v.op.kind === "attack" ? "attacking" : "defending"} {placeName(v.op.pid)} until {formatDate(v.op.until)}</div>}
              <div className="mt-1.5 flex flex-wrap gap-1">
                <Button className="!px-2 !py-0.5 text-[11px]" onClick={() => pick(v.id, "attack")}>Ask to attack…</Button>
                <Button className="!px-2 !py-0.5 text-[11px]" onClick={() => pick(v.id, "defend")}>Ask to defend…</Button>
                <Button className="!px-2 !py-0.5 text-[11px]" onClick={() => support(v.id)}>Send support</Button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-[11px] text-ink-3">Operations last {OP_DAYS} days. Each request wears on their patience; support keeps them in the fight.</p>
      <ConfirmAction pending={ask} onClose={() => setAsk(null)} />
    </div>
  );
}
