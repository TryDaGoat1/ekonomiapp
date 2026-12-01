import { formatParts, type Ore } from "@/lib/finance/money";
import { cn } from "./cn";

type Tone = "default" | "signed" | "muted" | "reserved" | "forecast";

interface AmountProps {
  value: Ore;
  /** display = stora siffran på startsidan */
  size?: "sm" | "base" | "lg" | "xl" | "display";
  /** signed: + i accentfärg för inkomster, − i textfärg för utgifter */
  tone?: Tone;
  /** Visa öre även när de är 00 */
  showOre?: boolean;
  className?: string;
}

const sizes = {
  sm: "text-sm",
  base: "text-base",
  lg: "text-lg",
  xl: "text-xl font-medium tracking-tight",
  display: "text-display font-medium",
} as const;

/**
 * Det enda sättet att visa belopp i appen. Tabulära siffror, öre i
 * mindre storlek som på ett kvitto, och ett riktigt minustecken.
 */
export function Amount({ value, size = "base", tone = "default", showOre, className }: AmountProps) {
  const { sign, kronor, ore } = formatParts(value, { showPlus: tone === "signed" });
  const toneClass =
    tone === "signed" && value > 0
      ? "text-accent"
      : tone === "muted"
        ? "text-ink-2"
        : tone === "reserved"
          ? "text-reserved"
          : tone === "forecast"
            ? "text-ink-2 italic"
            : "text-ink";
  const showDecimals = showOre || ore !== "00";
  const small = size === "display" || size === "xl";
  return (
    <span className={cn("tabular-nums whitespace-nowrap", sizes[size], toneClass, className)}>
      {sign}
      {kronor}
      {showDecimals && <span className={cn(small ? "text-[0.55em] text-ink-2 align-[0.55em]" : "")}>,{ore}</span>}
      <span className={cn("ml-[0.25em]", small ? "text-[0.5em] text-ink-2 font-normal" : "text-ink-2")}>kr</span>
    </span>
  );
}
