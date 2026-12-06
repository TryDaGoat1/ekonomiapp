// Number formatting for the interface.

export function fmt(n: number, digits = 0): string {
  if (!isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 10_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (a >= 100_000) return `${Math.round(n / 1000)}k`;
  return group(n, digits);
}

export function fmtFull(n: number): string {
  return group(Math.round(n), 0);
}

function group(n: number, digits: number): string {
  const neg = n < 0;
  const m = Math.pow(10, digits);
  const r = Math.round(Math.abs(n) * m) / m;
  const [i, d] = String(r).split(".");
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + g + (d && digits > 0 ? "." + d : "");
}

export function signed(n: number, digits = 0): string {
  return (n >= 0 ? "+" : "−") + fmt(Math.abs(n), digits);
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
