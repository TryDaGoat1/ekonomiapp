// Game calendar: 365-day years, time counted in minutes from 1 January 1450.

export const MIN_PER_DAY = 1440;
export const START_YEAR = 1450;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LEN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const dayOf = (minute: number): number => Math.floor(minute / MIN_PER_DAY);
export const dayOfYear = (minute: number): number => dayOf(minute) % 365;
export const yearOf = (minute: number): number => START_YEAR + Math.floor(dayOf(minute) / 365);
export const hourOf = (minute: number): number => Math.floor((minute % MIN_PER_DAY) / 60);

export function monthOf(minute: number): { month: number; day: number } {
  let d = dayOfYear(minute);
  for (let m = 0; m < 12; m++) {
    if (d < LEN[m]) return { month: m, day: d + 1 };
    d -= LEN[m];
  }
  return { month: 11, day: 31 };
}

export const monthIndex = (minute: number): number => (yearOf(minute) - START_YEAR) * 12 + monthOf(minute).month;

export type Season = "Winter" | "Spring" | "Summer" | "Autumn";
export function seasonOf(minute: number): Season {
  const m = monthOf(minute).month;
  return m < 2 || m === 11 ? "Winter" : m < 5 ? "Spring" : m < 8 ? "Summer" : "Autumn";
}

export function fmtDate(minute: number, withTime = false): string {
  const { month, day } = monthOf(minute);
  const base = `${day} ${MONTHS[month]} ${yearOf(minute)}`;
  if (!withTime) return base;
  const h = hourOf(minute), mm = Math.floor(minute % 60);
  return `${base}, ${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export const shortMonth = (i: number): string => MONTHS[i % 12].slice(0, 3);

/** Share of the yearly harvest that comes in on this day of the year. */
export function harvestWeight(doy: number): number {
  // harvest from mid-July (196) to mid-October (288), peak in late August
  if (doy < 196 || doy > 288) return 0;
  const t = (doy - 196) / 92;
  return (Math.sin(t * Math.PI) * Math.PI) / 2 / 92;
}

/** 0 night .. 1 full daylight. */
export function daylight(minute: number): number {
  const doy = dayOfYear(minute);
  const len = 12 + 4 * Math.sin(((doy - 80) / 365) * Math.PI * 2); // day length hours
  const h = (minute % MIN_PER_DAY) / 60;
  const rise = 12 - len / 2, set = 12 + len / 2;
  if (h < rise - 1 || h > set + 1) return 0;
  if (h < rise + 1) return (h - (rise - 1)) / 2;
  if (h > set - 1) return (set + 1 - h) / 2;
  return 1;
}

export function fmtAge(minutes: number): string {
  const d = minutes / MIN_PER_DAY;
  if (d < 1) return `${Math.max(1, Math.round(minutes / 60))} h ago`;
  if (d < 60) return `${Math.round(d)} days ago`;
  return `${Math.round(d / 30)} months ago`;
}
