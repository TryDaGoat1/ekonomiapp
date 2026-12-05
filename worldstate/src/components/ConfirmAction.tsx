"use client";
/** Bekräftelseruta för kostsamma militära beslut: visar de verkliga följderna (från motorn) innan beslutet tas. */
import { createPortal } from "react-dom";
import type { Terms } from "@/engine/costs";
import { Button, Modal, cx } from "@/ui/primitives";

export interface PendingAction { terms: Terms; confirm: string; run: () => void }

export default function ConfirmAction({ pending, onClose }: { pending: PendingAction | null; onClose: () => void }) {
  if (!pending || typeof document === "undefined") return null;
  const { terms } = pending;
  // Portal: rutan ska ligga över allt, även när den öppnas inifrån en panel eller ett annat fönster.
  return createPortal(
    <Modal title={terms.title} onClose={onClose}>
      <div className="space-y-3 p-4" data-testid="confirm-action">
        <p className="text-sm font-medium text-ink">{terms.question}</p>
        {terms.blocked && <p className="rounded-sm border border-danger/50 px-3 py-2 text-sm text-ink" data-testid="confirm-blocked">{terms.blocked}</p>}
        {!terms.blocked && terms.warning && <p className="rounded-sm border border-warn/50 px-3 py-2 text-sm text-ink">{terms.warning}</p>}
        <ul className="space-y-1.5 text-sm">
          {terms.consequences.map((c) => (
            <li key={c.text} className="flex gap-2">
              <span className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", c.tone === "bad" ? "bg-danger" : c.tone === "warn" ? "bg-warn" : "bg-ink-3")} />
              <span className={c.tone === "info" ? "text-ink-3" : "text-ink-2"}>{c.text}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!!terms.blocked} onClick={() => { pending.run(); onClose(); }}>{pending.confirm}</Button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
