import { cn } from "./cn";

interface MeterProps {
  /** 0–1 för faktiskt sparat/förbrukat */
  value: number;
  /** 0–1, valfri prognos- eller planmarkering */
  marker?: number;
  tone?: "accent" | "reserved" | "warning" | "critical";
  label: string;
  className?: string;
}

const tones = {
  accent: "bg-accent",
  reserved: "bg-reserved",
  warning: "bg-warning",
  critical: "bg-critical",
} as const;

const clamp = (n: number) => Math.min(Math.max(n, 0), 1);

/** Tunn förloppsstapel för sparmål och budgetar. */
export function Meter({ value, marker, tone = "accent", label, className }: MeterProps) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamp(value) * 100)}
      className={cn("relative h-1.5 w-full rounded-full bg-surface-2", className)}
    >
      <div className={cn("h-full rounded-full", tones[tone])} style={{ width: `${clamp(value) * 100}%` }} />
      {marker !== undefined && (
        <div
          aria-hidden
          className="absolute -top-1 h-3.5 w-px bg-ink-2"
          style={{ left: `${clamp(marker) * 100}%` }}
        />
      )}
    </div>
  );
}
