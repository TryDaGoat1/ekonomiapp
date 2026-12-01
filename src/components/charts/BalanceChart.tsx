"use client";

import { useMemo, useState } from "react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { Amount } from "@/components/ui/Amount";
import { Segmented } from "@/components/ui/Segmented";
import { addDays, addMonths, type LocalDate } from "@/lib/finance/dates";
import type { Ore } from "@/lib/finance/money";

export interface ChartPoint {
  date: LocalDate;
  /** Verkligt saldo (öre). Saknas för framtida dagar. */
  actual?: Ore;
  /** Prognos (öre). Ritas alltid streckad. */
  forecast?: Ore;
}

type Period = "1v" | "1m" | "3m" | "1å" | "allt";

const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [
  { value: "1v", label: "1 v" },
  { value: "1m", label: "1 m" },
  { value: "3m", label: "3 m" },
  { value: "1å", label: "1 år" },
  { value: "allt", label: "Allt" },
];

const dateLong = new Intl.DateTimeFormat("sv-SE", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dateShort = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
const monthShort = new Intl.DateTimeFormat("sv-SE", { month: "short", timeZone: "UTC" });
const compactKr = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });

const asDate = (d: LocalDate) => new Date(`${d}T12:00:00Z`);

function periodStart(period: Period, today: LocalDate, first: LocalDate): LocalDate {
  switch (period) {
    case "1v":
      return addDays(today, -7);
    case "1m":
      return addMonths(today, -1);
    case "3m":
      return addMonths(today, -3);
    case "1å":
      return addMonths(today, -12);
    default:
      return first;
  }
}

interface Props {
  points: readonly ChartPoint[];
  today: LocalDate;
  /** Antal dagar prognos som visas efter idag. */
  forecastDays?: number;
}

/**
 * Saldodiagram. Verkligt saldo är en solid linje i accentfärg; prognosen är
 * streckad och grå och kan aldrig förväxlas med verkliga pengar. Exakt värde
 * och datum visas i en fast rad ovanför diagrammet, så att fingret på mobilen
 * inte döljer det.
 */
export function BalanceChart({ points, today, forecastDays = 14 }: Props) {
  const [period, setPeriod] = useState<Period>("3m");
  const [active, setActive] = useState<ChartPoint | null>(null);

  const data = useMemo(() => {
    const from = periodStart(period, today, points[0]?.date ?? today);
    const until = addDays(today, period === "1v" ? 7 : forecastDays);
    return points
      .filter((p) => p.date >= from && p.date <= until)
      .map((p) => ({ ...p, t: asDate(p.date).getTime() }));
  }, [points, period, today, forecastDays]);

  const current = data.findLast((p) => p.actual !== undefined);
  const shown = active ?? current;
  const first = data.find((p) => p.actual !== undefined);
  const change = current?.actual !== undefined && first?.actual !== undefined ? current.actual - first.actual : 0;
  const long = period === "1å" || period === "allt";

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div aria-live="polite" className="min-h-[3.25rem]">
          {shown && (
            <>
              <p className="text-xs text-ink-2">
                {dateLong.format(asDate(shown.date))}
                {shown.actual === undefined && " · uppskattning"}
              </p>
              <Amount
                value={(shown.actual ?? shown.forecast) as number}
                size="xl"
                tone={shown.actual === undefined ? "forecast" : "default"}
              />
            </>
          )}
        </div>
        <Segmented label="Period" options={PERIODS} value={period} onChange={setPeriod} />
      </div>
      {!active && (
        <p className="mt-1 text-xs text-ink-2">
          <Amount value={change} size="sm" tone="signed" /> under perioden
        </p>
      )}
      <div className="mt-4 h-56 select-none sm:h-64" onMouseLeave={() => setActive(null)} onTouchEnd={() => setActive(null)}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
            onMouseMove={(s) => {
              const i = typeof s?.activeTooltipIndex === "number" ? s.activeTooltipIndex : Number(s?.activeTooltipIndex);
              setActive(Number.isFinite(i) ? (data[i] ?? null) : null);
            }}
          >
            <CartesianGrid vertical={false} stroke="var(--c-line)" strokeDasharray="0" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t: number) => (long ? monthShort : dateShort).format(new Date(t))}
              tick={{ fill: "var(--c-ink-3)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              minTickGap={32}
            />
            <YAxis
              orientation="right"
              width={52}
              tickFormatter={(v: number) => `${compactKr.format(Math.round(v / 100_000))} tkr`}
              tick={{ fill: "var(--c-ink-3)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              domain={["auto", "auto"]}
            />
            <Tooltip cursor={{ stroke: "var(--c-ink-3)", strokeWidth: 1 }} content={() => null} />
            <Area
              dataKey="actual"
              type="monotone"
              stroke="none"
              fill="var(--c-accent)"
              fillOpacity={0.06}
              isAnimationActive={false}
              connectNulls={false}
            />
            <Line
              dataKey="actual"
              type="monotone"
              stroke="var(--c-accent)"
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3.5, fill: "var(--c-accent)", stroke: "var(--c-surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="forecast"
              type="monotone"
              stroke="var(--c-forecast)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 3.5, fill: "var(--c-forecast)", stroke: "var(--c-surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex gap-4 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-px w-4 bg-accent" style={{ height: 1.5 }} /> Verkligt saldo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-t-[1.5px] border-dashed border-forecast" /> Prognos, uppskattning
        </span>
      </div>
    </div>
  );
}
