"use client";
import { formatDate } from "@/engine/date";
import { t } from "@/i18n";
import { useGame, type Speed } from "@/store/game";
import { fmtUsdBn } from "@/ui/format";
import { Flag, Icon, IconButton, cx } from "@/ui/primitives";
import { TreasuryButton } from "./Treasury";
import { HomeButton } from "./HomeAffairs";
import { TradeButton } from "./Trade";

const SPEEDS: Speed[] = [0.5, 1, 2, 5, 10];

export default function TopBar() {
  const { world: w, paused, speed, setPaused, setSpeed, setMenuOpen, flyTo } = useGame();
  useGame((s) => s.rev);
  if (!w) return null;
  const c = w.countries[w.playerId];
  const s = c.stats;
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <button onClick={() => flyTo(c.id)} className="flex min-w-0 items-center gap-2.5 text-left" title="Show on map">
        <Flag code={c.flag} name={c.name} size={26} />
        <div className="min-w-0">
          <div className="truncate text-sm leading-tight font-semibold">{c.name}</div>
          <div className="label hidden leading-tight sm:block">{t("app.title")}</div>
        </div>
      </button>
      <div className="mx-auto flex items-center gap-2">
        <div className="text-right">
          <div className="tabular text-sm leading-tight" data-testid="game-date">{formatDate(w.date)}</div>
          <div className={cx("text-[10px] leading-tight tracking-wide uppercase", paused ? "text-warn" : "text-ok")}>{paused ? t("time.paused") : `Running ${speed}x`}</div>
        </div>
        <button onClick={() => setPaused(!paused)} aria-label={paused ? t("time.play") : t("time.pause")} title={`${paused ? t("time.play") : t("time.pause")} (Space)`}
          className={cx("grid h-9 w-9 place-items-center rounded-sm border transition-colors duration-150", paused ? "border-accent/60 bg-accent-dim text-ink" : "border-line-strong bg-raised text-ink-2 hover:text-ink")}>
          <Icon name={paused ? "play" : "pause"} size={16} />
        </button>
        <div className="flex overflow-hidden rounded-sm border border-line-strong" role="group" aria-label="Game speed">
          {SPEEDS.map((v, i) => (
            <button key={v} onClick={() => setSpeed(v)} aria-pressed={speed === v} title={`Speed ${v}x (${i + 1})`}
              className={cx("tabular px-1.5 py-1.5 text-[11px] transition-colors duration-150 sm:px-2", i > 0 && "border-l border-line-strong", speed === v ? "bg-raised text-ink" : "text-ink-3 hover:text-ink-2", i > 2 && "hidden sm:block")}>
              {v}x
            </button>
          ))}
        </div>
      </div>
      <HomeButton />
      <TradeButton />
      <TreasuryButton />
      <dl className="hidden items-center gap-5 md:flex">
        <Kpi k="GDP" v={fmtUsdBn(s.gdp)} />
        <Kpi xl k="Growth" v={`${s.gdpGrowth.toFixed(1)}%`} tone={s.gdpGrowth < 0 ? "danger" : undefined} />
        <Kpi xl k="Inflation" v={`${s.inflation.toFixed(1)}%`} tone={s.inflation > 8 ? "warn" : undefined} />
        <Kpi k="Approval" v={String(Math.round(s.approval))} tone={s.approval < 35 ? "warn" : undefined} />
        <Kpi xl k="Stability" v={String(Math.round(s.stability))} tone={s.stability < 35 ? "danger" : undefined} />
      </dl>
      <IconButton icon="menu" label={t("panel.menu")} onClick={() => setMenuOpen(true)} className="hidden lg:grid" />
    </header>
  );
}

function Kpi({ k, v, tone, xl }: { k: string; v: string; tone?: "warn" | "danger"; xl?: boolean }) {
  return (
    <div className={cx("leading-tight", xl && "hidden xl:block")}>
      <dt className="text-[10px] tracking-wide text-ink-3 uppercase">{k}</dt>
      <dd className={cx("tabular text-sm", tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-ink")}>{v}</dd>
    </div>
  );
}
