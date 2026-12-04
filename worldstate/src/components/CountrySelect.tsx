"use client";
import { useMemo, useState } from "react";
import { t } from "@/i18n";
import MapView from "@/map/MapView";
import { militaryStrength, gdpPerCapita } from "@/engine/stats";
import { treatiesOf } from "@/engine/relations";
import type { CountryState } from "@/engine/types";
import { useGame } from "@/store/game";
import { fmtPop, fmtUsdBn, govLabel } from "@/ui/format";
import { Badge, Button, Flag, Icon, cx } from "@/ui/primitives";
import { getPreviewWorld } from "./previewWorld";

export function profileOf(c: CountryState): { label: string; tone: "accent" | "ok" | "warn" | "danger" } {
  if (c.stats.gdp > 3000 || militaryStrength(c.stats, c.nuclear) > 85) return { label: "Great power", tone: "accent" };
  if (c.stats.stability < 30) return { label: "Fragile state", tone: "danger" };
  if (c.stats.gdp > 500) return { label: "Regional power", tone: "ok" };
  if (c.stats.population < 2) return { label: "Small state", tone: "warn" };
  return { label: "Middle state", tone: "ok" };
}

export default function CountrySelect() {
  const { setScreen, newGame } = useGame();
  const w = getPreviewWorld();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [fly, setFly] = useState<string | null>(null);
  const list = useMemo(() => Object.values(w.countries).filter((c) => c.alive && c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [w, q]);
  const c = sel ? w.countries[sel] : null;
  const choose = (id: string | null, flyTo = false) => { setSel(id); if (flyTo) setFly(id); };

  return (
    <main className="flex h-dvh flex-col bg-bg lg:flex-row">
      <div className="relative min-h-0 flex-1">
        <MapView world={w} rev={0} mode="political" focus={sel ?? "USA"} perspective="them" selected={sel} onSelect={(id) => choose(id)} flyTo={fly} />
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
          <Button variant="default" onClick={() => setScreen("menu")}><Icon name="left" size={14} />{t("menu.back")}</Button>
          <div className="hidden rounded-sm border border-line bg-panel/90 px-3 py-1.5 text-xs text-ink-2 sm:block">{t("select.hint")}</div>
        </div>
      </div>
      <aside className="flex max-h-[52dvh] shrink-0 flex-col border-t border-line bg-panel lg:max-h-none lg:w-[380px] lg:border-t-0 lg:border-l">
        <div className="border-b border-line p-4">
          <div className="label">{t("select.title")}</div>
          {c ? (
            <div className="fade-in mt-3" key={c.id}>
              <div className="flex items-center gap-3">
                <Flag code={c.flag} name={c.name} size={36} />
                <div className="min-w-0">
                  <div className="truncate text-lg font-semibold">{c.name}</div>
                  <div className="text-xs text-ink-3">{govLabel(c.government)} · {c.capital}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={profileOf(c).tone}>{profileOf(c).label}</Badge>
                {c.nuclear && <Badge tone="warn">Nuclear power</Badge>}
                {treatiesOf(w, c.id).filter((x) => x.capTier > 0 && !x.hub).slice(0, 3).map((x) => <Badge key={x.id}>{x.short}</Badge>)}
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <Fact k="GDP" v={fmtUsdBn(c.stats.gdp)} />
                <Fact k="Population" v={fmtPop(c.stats.population)} />
                <Fact k="Per capita" v={`$${Math.round(gdpPerCapita(c.stats) / 100) / 10}k`} />
                <Fact k="Stability" v={String(Math.round(c.stats.stability))} />
                <Fact k="Approval" v={String(Math.round(c.stats.approval))} />
                <Fact k="Military" v={String(militaryStrength(c.stats, c.nuclear))} />
              </dl>
              <Button variant="primary" className="mt-4 w-full py-2.5" onClick={() => newGame(c.id)}>{t("select.begin")}</Button>
            </div>
          ) : <p className="mt-2 text-sm text-ink-3">{t("select.hint")}</p>}
        </div>
        <div className="flex items-center gap-2 border-b border-line px-4 py-2">
          <Icon name="search" size={14} className="text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("select.search")} aria-label={t("select.search")}
            className="w-full bg-transparent py-1 text-sm outline-none placeholder:text-ink-3" />
        </div>
        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto" data-testid="country-list">
          {list.map((x) => (
            <li key={x.id}>
              <button onClick={() => choose(x.id, true)} className={cx("flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors duration-150 hover:bg-raised", x.id === sel && "bg-raised")}>
                <Flag code={x.flag} name={x.name} />
                <span className="flex-1 truncate">{x.name}</span>
                <span className="tabular text-xs text-ink-3">{fmtUsdBn(x.stats.gdp)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </main>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return <div className="rounded-sm border border-line px-2 py-1.5"><dt className="text-[10px] text-ink-3 uppercase">{k}</dt><dd className="tabular text-ink">{v}</dd></div>;
}
