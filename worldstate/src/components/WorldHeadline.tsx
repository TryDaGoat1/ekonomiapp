"use client";
/** Stor världsnyhet (ny allians, nytt krig, toppmöte …) som ruta överst. Pausar inte och försvinner av sig själv. */
import { useEffect } from "react";
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame } from "@/store/game";
import { Button, Flag } from "@/ui/primitives";

const SHOW_MS = 14000;

export default function WorldHeadline() {
  const n = useGame((g) => g.headline);
  const w = useGame((g) => g.world);
  useEffect(() => {
    if (!n) return;
    const id = setTimeout(() => useGame.setState({ headline: null }), SHOW_MS);
    return () => clearTimeout(id);
  }, [n]);
  if (!n || !w) return null;
  const countries = n.countries.map((id) => w.countries[id]).filter(Boolean);
  const close = () => useGame.setState({ headline: null });
  const show = () => {
    const g = useGame.getState();
    if (countries[0]) g.flyTo(countries[0].id);
    g.setMapMode(n.category === "conflict" ? "conflicts" : "political");
    useGame.setState({ highlight: n.countries, headline: null });
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-30 flex justify-center px-3">
      <div className="fade-in pointer-events-auto w-full max-w-md overflow-hidden rounded-md border border-line-strong bg-panel shadow-overlay" role="status" data-testid="world-headline">
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
          <span className="label">{t("headline.label")}</span>
          <span className="tabular text-xs text-ink-3">{formatDate(n.date)}</span>
        </div>
        <div className="flex gap-3 p-3">
          <div className="flex shrink-0 flex-col gap-1">{countries.slice(0, 2).map((c) => <Flag key={c.id} code={c.flag} name={c.name} size={24} />)}</div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm leading-snug font-semibold text-ink">{n.headline}</h2>
            <p className="line-clamp-2 text-xs text-ink-2">{n.body}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
          <span className="text-[11px] text-ink-3">{t("news.simulated")}</span>
          <div className="flex shrink-0 gap-2 whitespace-nowrap">
            <Button onClick={show}>{t("breaking.show")}</Button>
            <Button variant="ghost" onClick={close}>{t("headline.dismiss")}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
