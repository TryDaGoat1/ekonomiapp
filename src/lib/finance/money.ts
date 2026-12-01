/**
 * Pengar representeras alltid som heltal i öre. Aldrig flyttal.
 * Se docs/decisions/0002-pengar-som-ore.md.
 */
export type Ore = number;

export function assertOre(value: number): Ore {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Belopp måste vara ett heltal i öre, fick ${value}`);
  }
  return value;
}

/** Hela kronor till öre. Används för konstanter och testdata. */
export function kr(kronor: number): Ore {
  return assertOre(Math.round(kronor * 100));
}

/**
 * Tolkar inmatning som "1 234,50", "1234.5", "-75" eller "75 kr" till öre.
 * Returnerar null om texten inte är ett giltigt belopp.
 */
export function parseAmount(input: string): Ore | null {
  const cleaned = input
    .trim()
    .replace(/\s| | /g, "")
    .replace(/kr$/i, "")
    .replace(/^−/, "-");
  const match = /^(-?)(\d+)(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, sign, whole, frac = ""] = match;
  const ore = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(ore)) return null;
  return sign === "-" ? -ore : ore;
}

export function sum(values: readonly Ore[]): Ore {
  let total = 0;
  for (const v of values) total += v;
  return assertOre(total);
}

/**
 * Delar ett belopp i `parts` delar som tillsammans blir exakt `total`.
 * Resten fördelas med ett öre på de första delarna.
 * splitEvenly(1000, 3) => [334, 333, 333]
 */
export function splitEvenly(total: Ore, parts: number): Ore[] {
  if (!Number.isInteger(parts) || parts <= 0) {
    throw new RangeError("parts måste vara ett positivt heltal");
  }
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / parts);
  const remainder = abs - base * parts;
  return Array.from({ length: parts }, (_, i) => sign * (base + (i < remainder ? 1 : 0)));
}

/** Avrundar uppåt till närmaste hela krona (för "spara minst X kr/mån"). */
export function ceilToKrona(value: Ore): Ore {
  return Math.ceil(value / 100) * 100;
}

const groupFormatter = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });

export interface FormattedAmount {
  sign: "" | "−" | "+";
  kronor: string;
  ore: string;
}

/**
 * Delar upp ett belopp för visning: tecken, kronor med tusentalsavgränsning och öre.
 * Komponenten <Amount> sätter ihop delarna typografiskt.
 */
export function formatParts(value: Ore, opts: { showPlus?: boolean } = {}): FormattedAmount {
  const abs = Math.abs(value);
  const kronor = groupFormatter.format(Math.floor(abs / 100));
  const ore = String(abs % 100).padStart(2, "0");
  const sign = value < 0 ? "−" : value > 0 && opts.showPlus ? "+" : "";
  return { sign, kronor, ore };
}

/** Enkel textform, t.ex. "−1 234,50 kr" eller "1 234 kr" när öre är 0 och `compact`. */
export function formatSek(value: Ore, opts: { showPlus?: boolean; compact?: boolean } = {}): string {
  const { sign, kronor, ore } = formatParts(value, opts);
  const decimals = opts.compact && ore === "00" ? "" : `,${ore}`;
  return `${sign}${kronor}${decimals} kr`;
}
