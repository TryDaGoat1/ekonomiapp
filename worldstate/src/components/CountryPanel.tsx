"use client";
import { isIntel, placeName } from "@/engine/armies";
import { useState } from "react";
import { t } from "@/i18n";
import { formatDate } from "@/engine/date";
import { getRelation, hasSanction, isAtWar, relationLevel, treatiesOf } from "@/engine/relations";
import { STATS, defenseBudgetUsdBn, gdpPerCapita, militaryStrength, type StatCategory } from "@/engine/stats";
import { RELATION_COLORS } from "@/map/modes";
import { useGame } from "@/store/game";
import { fmtStat, fmtUsdBn, govLabel } from "@/ui/format";
import { Badge, Button, Flag, Meter, PanelHeader, Tabs, cx } from "@/ui/primitives";
import { profileOf } from "./CountrySelect";
import WarStatus from "./WarStatus";
import { arsenalOf, doctrine } from "@/engine/forces";

import { allMovements, parentOf } from "@/engine/separatism";

type Tab = "overview" | "economy" | "politics" | "military" | "diplomacy";

export default function CountryPanel({ onCollapse, collapseIcon }: { onCollapse?: () => void; collapseIcon?: string }) {
  const g = useGame();
  useGame((s) => s.rev);
  const [tab, setTab] = useState<Tab>("overview");
  const w = g.world!;
  const id = g.selected && w.countries[g.selected]?.alive ? g.selected : w.playerId;
  const c = w.countries[id];
  const isPlayer = id === w.playerId;
  const s = c.stats;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="country-panel">
      <PanelHeader title={isPlayer ? t("country.you") : t("panel.country")} onCollapse={onCollapse} collapseIcon={collapseIcon}
        right={!isPlayer ? <button className="text-[11px] text-accent hover:underline" onClick={() => g.select(w.playerId)}>Back to {w.countries[w.playerId].name}</button> : undefined} />
      <div className="flex items-start gap-3 border-b border-line p-3">
        <Flag code={c.flag} name={c.name} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold" data-testid="country-name">{c.name}</h2>
          <div className="truncate text-xs text-ink-3">{c.officialName}</div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <Badge tone={profileOf(c).tone}>{profileOf(c).label}</Badge>
            {c.nuclear && <Badge tone="warn">Nuclear</Badge>}
            {isAtWar(w, c.id) && <Badge tone="danger">At war</Badge>}
            {c.dataQuality === "baseline" && <Badge>{t("country.estimated")}</Badge>}
          </div>
        </div>
      </div>
      {!isPlayer && <RelationBox />}
      <WarStatus w={w} id={id} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: "overview", label: t("tab.overview") }, { id: "economy", label: t("tab.economy") }, { id: "politics", label: t("tab.politics") },
        { id: "military", label: t("tab.military") }, { id: "diplomacy", label: t("tab.diplomacy") },
      ]} />
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3 text-sm">
        {tab === "overview" && (
          <dl className="space-y-0">
            <Row k="Capital" v={c.capital || "—"} />
            <Row k="Government" v={govLabel(c.government)} />
            <Row k="Population" v={fmtStat("population", s.population)} />
            <Row k="GDP" v={fmtUsdBn(s.gdp)} />
            <Row k="GDP per capita" v={`$${Math.round(gdpPerCapita(s)).toLocaleString("en-US")}`} />
            <Row k="Currency" v={c.currency ? `${c.currency.name} (${c.currency.code})` : "—"} />
            <Row k="Languages" v={c.languages.slice(0, 3).join(", ") || "—"} />
            <Row k="Region" v={c.subregion || c.region} />
            <Row k="Next election" v={c.nextElection ? formatDate(c.nextElection) : "Not scheduled"} />
            <Row k="Credibility" v={String(Math.round(c.credibility))} />
            {c.notes.map((n) => <p key={n} className="pt-2 text-xs text-ink-3">{n}</p>)}
          </dl>
        )}
        {(tab === "economy" || tab === "politics" || tab === "military") && <StatList cat={tab} />}
        {tab === "politics" && allMovements(w).some((m) => parentOf(w, m) === id && w.movements[m.id]?.status !== "independent") && (
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <div className="label">Independence movements</div>
            {allMovements(w).filter((m) => parentOf(w, m) === id && w.movements[m.id]?.status !== "independent").map((m) => (
              <div key={m.id} className="text-xs">
                <div className="flex justify-between"><span className="text-ink-2">{m.name}</span><span className="tabular text-ink-3">{Math.round(w.movements[m.id].support)}% · {w.movements[m.id].status}</span></div>
                <Meter value={w.movements[m.id].support} tone={w.movements[m.id].support > 50 ? "warn" : "accent"} />
              </div>
            ))}
          </div>
        )}
        {tab === "military" && (
          <dl className="mt-1">
            <Row k="Defense budget" v={fmtUsdBn(defenseBudgetUsdBn(s))} />
            <Row k="Strength index" v={String(militaryStrength(s, c.nuclear))} />
            <Row k="Defense alliances" v={treatiesOf(w, c.id).filter((x) => x.obligations.includes("mutual_defense")).map((x) => x.short).join(", ") || "None"} />
          </dl>
        )}
        {tab === "military" && (
          <div className="mt-3 border-t border-line pt-3" data-testid="army-list">
            <div className="label mb-1.5">Armies</div>
            <ul className="space-y-1">
              {w.armies.filter((a) => a.owner === c.id).map((a) => {
                const known = c.id === w.playerId || isIntel(w, w.playerId, c.id);
                return (
                  <li key={a.id}>
                    <button onClick={() => g.showArmy(a.id)} className="flex w-full items-center gap-2 rounded-sm px-1 py-1 text-left text-xs hover:bg-raised">
                      <span className="font-medium text-ink">{a.name}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-3">{placeName(a.location)}{a.path?.length ? " (moving)" : ""}</span>
                      <span className="tabular text-ink-2">{known ? `${Math.round(a.size)}k` : "?"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {c.id === w.playerId && (
              <div className="mt-2">
                <p className="mb-1.5 text-[11px] text-ink-2">{doctrine(w, c.id).summary}.{arsenalOf(w, c.id) ? ` Arsenal: ${Math.round(arsenalOf(w, c.id))}k sets of imported equipment.` : ""}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Button className="!py-1 text-xs" onClick={() => useGame.setState({ recruit: true, paused: true })}>Raise new army</Button>
                  <Button variant="ghost" className="!py-1 text-xs" onClick={() => useGame.setState({ tradeView: { good: "weapons", tab: "market" }, paused: true })}>Arms trade</Button>
                </div>
              </div>
            )}
            {c.id === w.playerId && <p className="mt-1.5 text-[11px] text-ink-3">Click an army – or its flag on the map – to rename it or give orders. You can also tell the advisor, e.g. "Move Army 1 to the capital".</p>}
          </div>
        )}
        {tab === "diplomacy" && <Diplomacy />}
        <p className="mt-4 text-[11px] leading-relaxed text-ink-3">Values are estimates for gameplay, not official statistics.</p>
      </div>
    </div>
  );

  function StatList({ cat }: { cat: Exclude<Tab, "overview" | "diplomacy"> }) {
    const cats: Record<string, StatCategory[]> = { economy: ["economy"], politics: ["politics", "society"], military: ["military"] };
    return (
      <dl>
        {STATS.filter((d) => cats[cat].includes(d.category) && d.id !== "population" && d.id !== "gdp").map((d) => (
          <div key={d.id} className="border-b border-line/60 py-1.5" title={d.source}>
            <div className="flex justify-between"><dt className="text-ink-2">{d.label}</dt><dd className="tabular">{fmtStat(d.id, s[d.id])}</dd></div>
            {d.format === "index" && <div className="mt-1"><Meter value={d.higherIsBetter === false ? 100 - s[d.id] : s[d.id]} /></div>}
          </div>
        ))}
      </dl>
    );
  }

  function RelationBox() {
    const them = getRelation(w, c.id, w.playerId), us = getRelation(w, w.playerId, c.id);
    return (
      <div className="grid grid-cols-2 gap-2 border-b border-line p-3" data-testid="relation-box">
        {[[t("country.relationTo"), them], [t("country.relationFrom"), us]].map(([label, v]) => {
          const lvl = relationLevel(v as number);
          return (
            <div key={label as string} className="rounded-sm border border-line p-2">
              <div className="text-[10px] text-ink-3 uppercase">{label}</div>
              <div className="flex items-baseline gap-2">
                <span className="tabular text-xl">{Math.round(v as number)}</span>
                <span className="text-xs" style={{ color: RELATION_COLORS[lvl.id] === "#46505d" ? undefined : RELATION_COLORS[lvl.id] }}>{lvl.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function Diplomacy() {
    const others = w.relationIds.filter((o) => o !== c.id).map((o) => ({ id: o, v: getRelation(w, c.id, o) })).sort((a, b) => b.v - a.v);
    const list = (xs: typeof others) => xs.map((x) => (
      <li key={x.id}>
        <button onClick={() => g.flyTo(x.id)} className="flex w-full items-center gap-2 py-1 text-left hover:text-ink">
          <Flag code={w.countries[x.id].flag} name={w.countries[x.id].name} size={16} />
          <span className="flex-1 truncate text-ink-2">{w.countries[x.id].name}</span>
          <span className="tabular text-xs">{Math.round(x.v)}</span>
        </button>
      </li>
    ));
    const sanctions = w.sanctions.filter((x) => x.endsWith(">" + c.id)).length;
    return (
      <div className="space-y-4">
        <Button variant="primary" className="w-full" onClick={() => { g.setMapMode("diplomatic"); g.setFocus(c.id); g.setPerspective("them"); }}>{t("country.showRelations")}</Button>
        <section>
          <div className="label mb-1.5">{t("country.treaties")}</div>
          <div className="flex flex-wrap gap-1">{treatiesOf(w, c.id).map((x) => <span key={x.id} title={x.name}><Badge tone={x.capTier >= 2 ? "accent" : "default"}>{x.short}</Badge></span>)}</div>
          {sanctions > 0 && <p className="mt-2 text-xs text-warn">Under sanctions from {sanctions} {sanctions === 1 ? "country" : "countries"}.</p>}
          {!isPlayer && hasSanction(w, w.playerId, c.id) && <p className="mt-1 text-xs text-warn">You sanction {c.name}.</p>}
        </section>
        <section><div className="label mb-1">{t("country.allies")}</div><ul>{list(others.slice(0, 6))}</ul></section>
        <section><div className="label mb-1">{t("country.rivals")}</div><ul>{list(others.slice(-6).reverse())}</ul></section>
      </div>
    );
  }
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3 border-b border-line/60 py-1.5"><dt className="text-ink-2">{k}</dt><dd className={cx("text-right")}>{v}</dd></div>;
}
