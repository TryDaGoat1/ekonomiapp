"use client";
import { useState } from "react";
import { t } from "@/i18n";
import { MAP_MODES, type LegendItem } from "@/map/modes";
import { useGame } from "@/store/game";
import { cx } from "@/ui/primitives";

export default function MapModeBar({ legend }: { legend: LegendItem[] }) {
  const g = useGame();
  const [showLegend, setShowLegend] = useState(() => typeof window === "undefined" || window.innerWidth >= 1024);
  const w = g.world!;
  const focus = w.countries[g.focus ?? w.playerId];
  return (
    <>
      <div className="scroll-thin absolute inset-x-0 top-0 z-10 flex gap-1 overflow-x-auto p-2" role="toolbar" aria-label={t("map.mode")}>
        {MAP_MODES.map((m) => (
          <button key={m.id} onClick={() => { g.setMapMode(m.id); if (m.id === "diplomatic" && !g.focus) g.setFocus(w.playerId); }}
            className={cx("shrink-0 rounded-sm border px-2.5 py-1 text-xs backdrop-blur transition-colors duration-150", g.mapMode === m.id ? "border-accent/60 bg-accent-dim/80 text-ink" : "border-line bg-panel/80 text-ink-2 hover:text-ink")}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="absolute bottom-3 left-3 z-10 max-w-[230px] rounded-sm border border-line bg-panel/90 text-xs backdrop-blur" data-testid="legend">
        <button onClick={() => setShowLegend(!showLegend)} className="flex w-full items-center justify-between gap-3 px-2.5 py-1.5">
          <span className="label">{MAP_MODES.find((m) => m.id === g.mapMode)?.label}</span><span className="text-ink-3">{showLegend ? "–" : "+"}</span>
        </button>
        {showLegend && (
          <div className="space-y-1 border-t border-line px-2.5 py-2">
            {g.mapMode === "diplomatic" && focus && (
              <div className="mb-2 space-y-1.5">
                <div className="text-ink-2">Relations {g.perspective === "them" ? "toward" : "of"} <span className="text-ink">{focus.name}</span></div>
                <div className="flex overflow-hidden rounded-sm border border-line">
                  {(["them", "us"] as const).map((p) => (
                    <button key={p} onClick={() => g.setPerspective(p)} className={cx("flex-1 px-2 py-0.5 text-[11px]", g.perspective === p ? "bg-raised text-ink" : "text-ink-3")}>
                      {p === "them" ? "Others' view" : `${focus.name}'s view`}
                    </button>
                  ))}
                </div>
                {focus.id !== w.playerId && <button className="text-[11px] text-accent hover:underline" onClick={() => g.setFocus(w.playerId)}>Reset to {w.countries[w.playerId].name}</button>}
                <div className="text-[11px] text-ink-3">Click a country to inspect its relations.</div>
              </div>
            )}
            {legend.map((l) => (
              <div key={l.label} className="flex items-center gap-2"><span className="h-2.5 w-3.5 shrink-0 rounded-[2px]" style={{ background: l.hatch ? `repeating-linear-gradient(45deg, ${l.color} 0 2px, transparent 2px 5px)` : l.color }} /><span className="text-ink-2">{l.label}</span></div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
