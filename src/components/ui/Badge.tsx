import type { ReactNode } from "react";
import { cn } from "./cn";

type Tone = "neutral" | "accent" | "reserved" | "forecast" | "warning" | "critical";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  accent: "bg-accent-soft text-accent",
  reserved: "bg-reserved-soft text-reserved",
  forecast: "border border-dashed border-forecast text-ink-2",
  warning: "bg-warning-soft text-warning",
  critical: "bg-critical-soft text-critical",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 items-center rounded-sm px-1.5 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}
