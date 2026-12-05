"use client";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import MapView from "@/map/MapView";
import type { LegendItem } from "@/map/modes";
import { useGame } from "@/store/game";
import { Icon, IconButton, cx } from "@/ui/primitives";
import AdvisorPanel from "./AdvisorPanel";
import BreakingNews from "./BreakingNews";
import WorldHeadline from "./WorldHeadline";
import { CrisisBanner, CrisisPrompt, CrisisRoom, NegotiationChat } from "./Crisis";
import { SpendToast, Treasury } from "./Treasury";
import { PeaceConference, togglePeaceProvince } from "./PeaceConference";
import { peaceMapData } from "@/map/peaceMap";
import HomeAffairs, { Intro, Notice } from "./HomeAffairs";
import Recruit from "./Recruit";
import Trade from "./Trade";
import { crisisMapData } from "@/map/crisisMap";
import { loadSettings } from "./SettingsForm";
import DilemmaModal from "./DilemmaModal";
import ArmyModal from "./ArmyModal";
import CountryPanel from "./CountryPanel";
import GameMenu from "./GameMenu";
import MapModeBar from "./MapModeBar";
import NewsDetail from "./NewsDetail";
import NewsPanel from "./NewsPanel";
import TopBar from "./TopBar";

// Millisekunder per speldag. 1x och 2x är medvetet lugna; 0,5x för den som vill ha extra tid.
const INTERVAL: Record<number, number> = { 0.5: 3000, 1: 1600, 2: 800, 5: 250, 10: 100 };

function useGameLoop() {
  const paused = useGame((s) => s.paused), speed = useGame((s) => s.speed), tick = useGame((s) => s.tick);
  useEffect(() => { useGame.setState({ projection: loadSettings().projection }); }, []);
  useEffect(() => {
    if (paused) return;
    const id = setInterval(tick, INTERVAL[speed]);
    return () => clearInterval(id);
  }, [paused, speed, tick]);
  // Tiden stannar och spelet sparas när fliken döljs eller stängs.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") useGame.getState().setPaused(true); };
    const onUnload = () => void useGame.getState().saveGame("Autosave", true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onUnload);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onUnload); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      const g = useGame.getState();
      if (e.code === "Space") { e.preventDefault(); g.setPaused(!g.paused); }
      const sp = ({ Digit1: 0.5, Digit2: 1, Digit3: 2, Digit4: 5, Digit5: 10 } as const)[e.code as "Digit1"];
      if (sp) g.setSpeed(sp);
      if (e.code === "Escape") {
        if (g.coalitionPick) return useGame.setState({ coalitionPick: null });
        g.setMenuOpen(!g.menuOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export default function GameScreen() {
  useGameLoop();
  const g = useGame();
  const [legend, setLegend] = useState<LegendItem[]>([]);
  const w = g.world;
  const room = g.crisisRoom;
  const roomCrisis = room ? w?.crises?.find((c) => c.id === room.id) : undefined;
  const crisisMap = w && room && roomCrisis ? crisisMapData(w, roomCrisis, room.resource, g.selected)
    : w && g.peaceOpen && w.conference ? peaceMapData(w, w.conference) : null;
  const side = !!room || g.peaceOpen;
  const pick = g.coalitionPick;
  const pickHint = g.peaceOpen && w?.conference?.status === "open" ? (g.peaceTool === "dmz" ? "Click provinces to add or remove a demilitarized zone" : "Click provinces to decide who gets them")
    : pick && w ? `Click the province ${w.countries[pick.ally]?.name} should ${pick.kind} (Esc to cancel)` : null;
  const onPick = (pid: string) => {
    if (g.peaceOpen) return togglePeaceProvince(pid);
    if (pick) {
      const r = g.perform([{ type: "coalition_op", ally: pick.ally, kind: pick.kind, province: pid }]);
      useGame.setState({ coalitionPick: null, sheet: pick.back ?? null, notice: r.errors[0] ?? r.effects[0] ?? null });
      return;
    }
    g.pickProvince(pid);
  };
  if (!w) return null;
  const sheetTitle = { country: t("panel.country"), advisor: t("panel.advisor"), news: t("panel.news"), menu: t("panel.menu") };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        {g.panels.left && !side ? (
          <aside className="hidden w-[320px] shrink-0 flex-col border-r border-line bg-panel lg:flex"><CountryPanel onCollapse={() => g.togglePanel("left")} /></aside>
        ) : <Rail side="left" label={t("panel.country")} icon="flag" onClick={() => g.togglePanel("left")} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <MapView world={w} rev={g.rev} projection={g.projection} crisis={crisisMap} mode={g.mapMode} focus={g.focus ?? w.playerId} perspective={g.perspective}
              selected={g.selected} highlight={g.highlight} onSelect={(id) => { g.select(id); if (id && g.mapMode === "diplomatic") g.setFocus(id); }}
              flyTo={g.fly?.id} flyKey={g.fly?.n} onLegend={setLegend}
              onArmy={g.showArmy} armyId={g.armyId} moveArmy={g.moveArmy} onProvincePick={onPick} pickHint={pickHint}
              onProtest={() => useGame.setState({ home: "protests", paused: true })} />
            {!crisisMap && <MapModeBar legend={legend} />}
            {crisisMap && <MapModeBar legend={crisisMap.legend} />}
            <CrisisBanner />
            <CrisisRoom />
            <SpendToast />
            <PeaceConference />
            <Notice />
          </div>
          {g.panels.bottom ? (
            <section className="hidden h-[210px] shrink-0 flex-col border-t border-line bg-panel lg:flex"><NewsPanel onCollapse={() => g.togglePanel("bottom")} /></section>
          ) : (
            <button onClick={() => g.togglePanel("bottom")} className="hidden h-8 shrink-0 items-center gap-2 border-t border-line bg-panel px-3 text-left text-xs text-ink-2 hover:text-ink lg:flex">
              <Icon name="up" size={14} /><span className="label">{t("panel.news")}</span><span className="truncate">{w.news[0]?.headline}</span>
            </button>
          )}
        </div>
        {g.panels.right && !side ? (
          <aside className="hidden w-[380px] shrink-0 flex-col border-l border-line bg-panel lg:flex"><AdvisorPanel onCollapse={() => g.togglePanel("right")} /></aside>
        ) : <Rail side="right" label={t("panel.advisor")} icon="chat" onClick={() => g.togglePanel("right")} badge={g.unread} />}
      </div>

      {/* Mobil: flikrad och paneler som blad över kartan */}
      <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Panels">
        {(["country", "advisor", "news", "menu"] as const).map((s) => (
          <button key={s} onClick={() => (s === "menu" ? g.setMenuOpen(true) : g.setSheet(g.sheet === s ? null : s))}
            className={cx("relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] tracking-wide uppercase transition-colors duration-150", g.sheet === s ? "text-accent" : "text-ink-3")}>
            <Icon name={{ country: "flag", advisor: "chat", news: "news", menu: "menu" }[s]} size={18} />
            {sheetTitle[s]}
            {s === "advisor" && g.unread > 0 && g.sheet !== "advisor" && <span className="absolute top-1 right-[calc(50%-18px)] h-2 w-2 rounded-full bg-accent" />}
          </button>
        ))}
      </nav>
      {g.sheet && g.sheet !== "menu" && (
        <div className="fixed inset-x-0 top-[52px] bottom-[calc(52px+env(safe-area-inset-bottom))] z-30 flex flex-col lg:hidden">
          <button aria-label="Close panel" className="h-[18%] shrink-0 bg-black/30" onClick={() => g.setSheet(null)} />
          <div className="fade-in flex min-h-0 flex-1 flex-col rounded-t-md border-t border-line-strong bg-panel shadow-overlay">
            {g.sheet === "country" && <CountryPanel onCollapse={() => g.setSheet(null)} collapseIcon="down" />}
            {g.sheet === "advisor" && <AdvisorPanel onCollapse={() => g.setSheet(null)} collapseIcon="down" />}
            {g.sheet === "news" && <NewsPanel onCollapse={() => g.setSheet(null)} collapseIcon="down" />}
          </div>
        </div>
      )}
      {g.newsDetail && <NewsDetail />}
      <WorldHeadline />
      <CrisisPrompt />
      <NegotiationChat />
      <BreakingNews />
      {!side && !g.crisisPrompt && !g.treasury && !g.home && !g.recruit && !g.tradeView && <DilemmaModal />}
      <HomeAffairs />
      <Recruit />
      <Trade />
      <Intro />
      <Treasury />
      <ArmyModal />
      {g.menuOpen && <GameMenu />}
    </div>
  );
}

function Rail({ side, label, icon, onClick, badge }: { side: "left" | "right"; label: string; icon: string; onClick: () => void; badge?: number }) {
  return (
    <div className={cx("hidden w-10 shrink-0 flex-col items-center gap-2 bg-panel py-2 lg:flex", side === "left" ? "border-r border-line" : "border-l border-line")}>
      <IconButton icon={side === "left" ? "right" : "left"} label={`Open ${label}`} onClick={onClick} />
      <IconButton icon={icon} label={label} onClick={onClick} badge={badge} />
    </div>
  );
}
