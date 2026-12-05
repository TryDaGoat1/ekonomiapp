"use client";
/** Beslutssituation: spelaren väljer ett av alternativen (verkställs av motorn). */
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { Button } from "@/ui/primitives";

export default function DilemmaModal() {
  const g = useGame();
  const w = g.world;
  const d = w?.dilemmas.find((x) => x.id === g.dilemmaId && x.status === "open");
  if (!w || !d || g.breaking.length) return null;
  const choose = async (i: number) => { g.showDilemma(null); await g.send(`/choose ${d.id} ${i}`); };
  return (
    // Ingen bakgrund och ingen paus: tiden går vidare medan spelaren funderar.
    <div className="pointer-events-none fixed inset-x-3 bottom-20 z-30 flex justify-end sm:inset-x-auto sm:right-4 sm:bottom-4" data-testid="dilemma">
      <div className="fade-in pointer-events-auto w-full max-w-md overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" role="dialog" aria-label={d.title}>
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className="label !text-warn">{t("dilemma.label")}</span>
          <span className="tabular text-xs text-ink-3">{t("dilemma.deadline")} {formatDate(d.expires)}</span>
        </div>
        <div className="scroll-thin max-h-[45vh] space-y-3 overflow-y-auto p-4">
          <h2 className="text-base leading-snug font-semibold text-ink">{d.title}</h2>
          <p className="text-sm leading-relaxed text-ink-2">{d.text}</p>
          <div className="space-y-2 pt-1">
            {d.options.map((o, i) => (
              <button key={i} onClick={() => void choose(i)} data-testid={`dilemma-option-${i}`}
                className="block w-full rounded-sm border border-line bg-raised px-3 py-2 text-left transition-colors duration-150 hover:border-accent hover:bg-accent/10">
                <span className="block text-sm font-medium text-ink">{o.label}</span>
                {o.hint && <span className="block text-xs text-ink-3">{o.hint}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end border-t border-line px-4 py-3">
          <Button variant="ghost" onClick={() => g.showDilemma(null)}>{t("dilemma.later")}</Button>
        </div>
      </div>
    </div>
  );
}
