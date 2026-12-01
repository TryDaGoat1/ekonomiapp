/**
 * All tid lagras i UTC, men dagar, veckor och månader räknas i svensk tid.
 * Datum utan tid representeras som "YYYY-MM-DD" (LocalDate).
 */
export const TIME_ZONE = "Europe/Stockholm";

export type LocalDate = string; // "YYYY-MM-DD"

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Vilket svenskt kalenderdatum ett ögonblick hör till. */
export function toLocalDate(instant: Date): LocalDate {
  return dateFormatter.format(instant);
}

export function monthKey(date: LocalDate): string {
  return date.slice(0, 7);
}

function parse(date: LocalDate): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError(`Ogiltigt datum: ${date}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function fromUtc(ms: number): LocalDate {
  return new Date(ms).toISOString().slice(0, 10);
}

function utc(date: LocalDate): number {
  const { y, m, d } = parse(date);
  return Date.UTC(y, m - 1, d);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromUtc(utc(date) + days * 86_400_000);
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Lägger till hela månader. Dagen kläms till månadens sista dag:
 * 2026-01-31 + 1 mån = 2026-02-28.
 */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const { y, m, d } = parse(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

/**
 * Antal hela månader från `from` till `to`, avrundat uppåt om det finns dagar över.
 * Används för "hur många sparmånader återstår".
 */
export function monthsUntil(from: LocalDate, to: LocalDate): number {
  if (to <= from) return 0;
  const a = parse(from);
  const b = parse(to);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  if (addMonths(from, months) < to) months += 1;
  if (addMonths(from, months - 1) >= to) months -= 1;
  return Math.max(months, 0);
}

export function startOfMonth(date: LocalDate): LocalDate {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { y, m } = parse(date);
  return `${date.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
}
