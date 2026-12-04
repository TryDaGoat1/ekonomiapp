"use client";
import { useState } from "react";
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { Badge, PanelHeader, cx } from "@/ui/primitives";

type Filter = "all" | "major" | "ours";

export default function NewsPanel({ onCollapse, collapseIcon = "down" }: { onCollapse?: () => void; collapseIcon?: string }) {
  const g = useGame();
  useGame((s) => s.rev);
  const [f, setF] = useState<Filter>("all");
  const w = g.world!;
  const items = w.news.filter((n) => f === "all" || (f === "major" ? n.importance >= 2 : n.countries.includes(w.playerId))).slice(0, 120);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="news-panel">
      <PanelHeader onCollapse={onCollapse} collapseIcon={collapseIcon}
        title={<span className="flex items-center gap-2">{t("panel.news")} <Badge tone="warn">{t("app.simulated")}</Badge></span>}
        right={
          <div className="flex gap-1">
            {(["all", "major", "ours"] as Filter[]).map((x) => (
              <button key={x} onClick={() => setF(x)} className={cx("rounded-sm px-2 py-0.5 text-[11px] transition-colors duration-150", f === x ? "bg-raised text-ink" : "text-ink-3 hover:text-ink-2")}>{t(`news.${x}` as "news.all")}</button>
            ))}
          </div>
        } />
      <ul className="scroll-thin min-h-0 flex-1 divide-y divide-line/60 overflow-y-auto">
        {!items.length && <li className="p-3 text-sm text-ink-3">{t("news.empty")}</li>}
        {items.map((n) => (
          <li key={n.id}>
            <button onClick={() => g.openNews(n.id)} className="flex w-full items-baseline gap-3 px-3 py-1.5 text-left transition-colors duration-150 hover:bg-raised">
              <span className="tabular w-20 shrink-0 text-[11px] text-ink-3">{formatDate(n.date)}</span>
              <span className={cx("w-1.5 shrink-0 self-center rounded-full", n.importance === 3 ? "h-1.5 bg-danger" : n.importance === 2 ? "h-1.5 bg-warn" : "h-1 bg-line-strong")} />
              {n.breaking && <Badge tone="danger">Breaking</Badge>}
              <span className={cx("flex-1 truncate text-sm", n.importance >= 2 ? "text-ink" : "text-ink-2")}>{n.headline}</span>
              <span className="hidden text-[10px] text-ink-3 uppercase sm:block">{n.category}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
