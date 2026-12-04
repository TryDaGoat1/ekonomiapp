"use client";
/** Stor världsnyhet (nytt land, storkrig, kapitulation …) som extra ruta ovanpå kartan. */
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { Button, Flag } from "@/ui/primitives";

export default function BreakingNews() {
  const g = useGame();
  const n = g.breaking[0];
  const w = g.world;
  if (!n || !w) return null;
  const countries = n.countries.map((id) => w.countries[id]).filter(Boolean);
  const show = () => {
    const first = countries[0];
    if (first) { g.flyTo(first.id); useGame.setState({ highlight: n.countries }); }
    g.setMapMode(n.category === "conflict" ? "conflicts" : "political");
    useGame.setState({ breaking: g.breaking.slice(1) });
  };
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 p-4" data-testid="breaking-news">
      <div className="fade-in w-full max-w-lg overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" role="dialog" aria-label={t("breaking.label")}>
        <div className="flex items-center justify-between border-b border-danger/40 bg-danger/10 px-4 py-2">
          <span className="label !text-danger">{t("breaking.label")}</span>
          <span className="tabular text-xs text-ink-3">{formatDate(n.date)}{g.breaking.length > 1 ? ` · 1 of ${g.breaking.length}` : ""}</span>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex gap-1.5">{countries.slice(0, 4).map((c) => <Flag key={c.id} code={c.flag} name={c.name} size={28} />)}</div>
          <h2 className="text-lg leading-snug font-semibold text-ink">{n.headline}</h2>
          <p className="text-sm leading-relaxed text-ink-2">{n.body}</p>
          {n.consequences.length > 0 && (
            <ul className="space-y-1 border-t border-line pt-3 text-xs text-ink-3">
              {n.consequences.slice(0, 4).map((c) => <li key={c}>– {c}</li>)}
            </ul>
          )}
          <p className="text-[11px] text-ink-3">{t("news.simulated")}</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <Button onClick={show}>{t("breaking.show")}</Button>
          <Button variant="primary" onClick={() => g.dismissBreaking()}>{t("breaking.continue")}</Button>
        </div>
      </div>
    </div>
  );
}
