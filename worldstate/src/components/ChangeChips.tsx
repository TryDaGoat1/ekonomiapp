"use client";
/** Små "+/−"-markeringar under toppraden som visar vad det senaste beslutet gjorde med nyckeltalen. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useGame } from "@/store/game";
import { cx } from "@/ui/primitives";

const SHOW_MS = 6000;

export default function ChangeChips() {
  const ch = useGame((s) => s.changes);
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!ch) return;
    const t = setTimeout(() => setHidden(ch.id), SHOW_MS);
    return () => clearTimeout(t);
  }, [ch]);
  if (!ch || hidden === ch.id || typeof document === "undefined") return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-[56px] z-[60] flex justify-center px-2" aria-live="polite">
      <div key={ch.id} className="fade-in max-w-xl rounded-md border border-line-strong bg-panel px-2.5 py-1.5 shadow-overlay" data-testid="change-chips">
        {ch.label && <div className="mb-1 truncate text-[11px] text-ink-3">{ch.label}</div>}
        <div className="flex flex-wrap gap-1.5">
          {ch.items.map((c) => (
            <span key={c.key} title={`${c.from} → ${c.to}`}
              className={cx("tabular rounded-sm border px-1.5 py-0.5 text-[11px]", c.tone === "good" ? "border-ok/50 text-ok" : c.tone === "bad" ? "border-danger/50 text-danger" : "border-line-strong text-ink-2")}>
              {c.label} {c.delta} <span className="text-ink-3">→ {c.to}</span>
            </span>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
