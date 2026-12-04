"use client";
/** Krigsläge för ett land: motståndare, krigsläge, utmattning, ockupation och snabbkommandon. */
import { t } from "@/i18n";
import { occupationShare, provincesOwnedBy } from "@/engine/provinces";
import { sideOf, sidePower, warScore } from "@/engine/war";
import type { WorldState } from "@/engine/types";
import { useGame } from "@/store/game";
import { Button, Meter } from "@/ui/primitives";

export default function WarStatus({ w, id }: { w: WorldState; id: string }) {
  const send = useGame((s) => s.send);
  const wars = w.wars.filter((x) => sideOf(x, id) >= 0);
  if (!wars.length) return null;
  const isPlayer = id === w.playerId;
  const occ = occupationShare(w, id);
  return (
    <div className="space-y-3 border-b border-line bg-danger/5 p-3" data-testid="war-status">
      <div className="label !text-danger">{t("war.title")}</div>
      {wars.map((war) => {
        const side = sideOf(war, id) as 0 | 1;
        const enemies = (side === 0 ? war.defenders : war.attackers).map((e) => w.countries[e]?.name ?? e);
        const score = warScore(w, war) * (side === 0 ? 1 : -1);
        const ratio = sidePower(w, war, side) / Math.max(1, sidePower(w, war, (1 - side) as 0 | 1));
        const ex = war.exhaustion?.[side] ?? 0;
        const stance = war.stance?.[(side === 0 ? war.attackers : war.defenders)[0]] ?? "normal";
        return (
          <div key={war.id} className="space-y-1.5 text-xs">
            <div className="text-sm text-ink">{war.name}</div>
            <div className="text-ink-3">vs {enemies.slice(0, 4).join(", ")}{enemies.length > 4 ? ` +${enemies.length - 4}` : ""}</div>
            <div className="flex justify-between"><span className="text-ink-3">{t("war.score")}</span><span className={score > 0 ? "tabular text-ok" : score < 0 ? "tabular text-danger" : "tabular text-ink-2"}>{score > 0 ? "+" : ""}{score}</span></div>
            <div className="flex justify-between"><span className="text-ink-3">Strength ratio</span><span className="tabular text-ink-2">{ratio.toFixed(2)} · {stance}</span></div>
            <div><div className="flex justify-between"><span className="text-ink-3">{t("war.exhaustion")}</span><span className="tabular text-ink-2">{Math.round(ex)}</span></div><Meter value={ex} tone={ex > 70 ? "danger" : ex > 40 ? "warn" : "accent"} /></div>
            <div className="flex justify-between"><span className="text-ink-3">{t("war.casualties")}</span><span className="tabular text-ink-2">{Math.round(war.casualties ?? 0)}k</span></div>
            {isPlayer && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button className="!py-1 text-xs" onClick={() => void send("Launch an offensive")}>Offensive</Button>
                <Button className="!py-1 text-xs" onClick={() => void send("Adopt a defensive posture")}>Defensive</Button>
                <Button className="!py-1 text-xs" onClick={() => void send(`Propose peace to ${enemies[0]}`)}>Seek peace</Button>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex justify-between text-xs"><span className="text-ink-3">{t("war.occupied")}</span><span className="tabular text-ink-2">{Math.round(occ * 100)}% · {provincesOwnedBy(w, id).length} provinces</span></div>
    </div>
  );
}
