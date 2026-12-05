"use client";
/**
 * Ny armé: spelaren väljer namn, antal soldater och utrustning. Kostnad och följder räknas av motorn
 * (recruitView) och uppdateras direkt; landets förutsättningar avgör hur stort och hur modernt det kan bli.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { recruitTerms, recruitView } from "@/engine/costs";
import { EQUIP, arsenalOf, type EquipLevel } from "@/engine/forces";
import { useGame } from "@/store/game";
import { Button, Modal, cx } from "@/ui/primitives";

export default function Recruit() {
  const open = useGame((s) => s.recruit);
  const w = useGame((s) => s.world);
  useGame((s) => s.rev);
  if (!open || !w || typeof document === "undefined") return null;
  return createPortal(<RecruitForm key={w.date} />, document.body);
}

function RecruitForm() {
  const g = useGame();
  const w = g.world!;
  const p = w.playerId;
  const base = recruitTerms(w, p);
  const [name, setName] = useState("");
  const [size, setSize] = useState(Math.round(base.size * 10) / 10);
  const [level, setLevel] = useState<EquipLevel>(base.level);
  const [error, setError] = useState<string | null>(null);
  const t = recruitTerms(w, p, { size, level });
  const view = recruitView(w, p, { size, level });
  const d = t.doctrine;
  const stock = arsenalOf(w, p);
  const close = () => useGame.setState({ recruit: false });
  const step = t.maxSize > 50 ? 1 : 0.5;
  const raise = () => {
    const r = g.perform([{ type: "army_recruit", country: p, size, level, ...(name.trim() ? { name: name.trim() } : {}) }]);
    if (r.errors.length) setError(r.errors[0]);
    else useGame.setState({ recruit: false, notice: r.effects[0] ?? "Army raised" });
  };
  return (
    <Modal title="Raise a new army" onClose={close} wide>
      <div className="space-y-4 p-4" data-testid="recruit">
        <p className="text-xs text-ink-2"><span className="text-ink">{w.countries[p].name}:</span> {d.summary}. We can make up to {EQUIP[d.maxEquip].label.toLowerCase()} equipment ourselves{stock ? `; ${Math.round(stock)}k sets of imported modern equipment in the arsenal` : ""}.</p>
        <label className="block text-xs">
          <span className="label mb-1 block">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="Automatic (for example “Army 5”)" aria-label="Army name"
            className="w-full rounded-sm border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none" />
        </label>
        <label className="block text-xs">
          <div className="flex justify-between"><span className="label">Soldiers</span><span className="tabular text-ink">{Math.round(size * 10) / 10}k <span className="text-ink-3">of max {t.maxSize}k</span></span></div>
          <input type="range" min={1} max={t.maxSize} step={step} value={Math.min(size, t.maxSize)} aria-label="Soldiers (thousands)" onChange={(e) => setSize(Number(e.target.value))} className="mt-1 w-full accent-[var(--color-accent)]" />
        </label>
        <fieldset>
          <legend className="label mb-1">Equipment</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {EQUIP.map((e, i) => {
              const lv = i as EquipLevel;
              const imported = lv > d.maxEquip;
              const ok = !imported || stock >= size;
              const per = recruitTerms(w, p, { size, level: lv });
              return (
                <button key={e.label} onClick={() => setLevel(lv)} aria-pressed={level === lv} disabled={!ok} data-testid={`equip-${lv}`}
                  className={cx("rounded-sm border px-2 py-1.5 text-left text-xs transition-colors duration-150 disabled:opacity-45", level === lv ? "border-accent bg-accent-dim/40" : "border-line-strong hover:border-ink-3")}>
                  <div className="flex justify-between gap-2"><span className="font-medium text-ink">{e.label}</span><span className="tabular text-ink-2">${Math.round(per.costBn * 10) / 10} bn</span></div>
                  <div className="text-ink-3">{e.text}</div>
                  {imported && <div className={ok ? "text-ink-2" : "text-warn"}>{ok ? "Uses imported equipment from the arsenal" : `Needs imported equipment – buy it through trade (have ${Math.round(stock)}k)`}</div>}
                </button>
              );
            })}
          </div>
        </fieldset>
        {view.blocked && <p className="rounded-sm border border-danger/50 px-3 py-2 text-sm text-ink">{view.blocked}</p>}
        {!view.blocked && view.warning && <p className="rounded-sm border border-warn/50 px-3 py-2 text-sm text-ink">{view.warning}</p>}
        <ul className="space-y-1.5 text-sm" data-testid="recruit-consequences">
          {view.consequences.map((c) => (
            <li key={c.text} className="flex gap-2">
              <span className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", c.tone === "bad" ? "bg-danger" : c.tone === "warn" ? "bg-warn" : "bg-ink-3")} />
              <span className={c.tone === "info" ? "text-ink-3" : "text-ink-2"}>{c.text}</span>
            </li>
          ))}
        </ul>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!!view.blocked} onClick={raise}>Raise army</Button>
        </div>
      </div>
    </Modal>
  );
}
