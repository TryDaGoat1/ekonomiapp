/** Datumhjälpare. Speldatum lagras som "YYYY-MM-DD" och räknas i UTC för att undvika tidszonsfel. */
import type { ISODate } from "./types";

const DAY = 86400000;
export const toTime = (d: ISODate) => Date.parse(d + "T00:00:00Z");
export const fromTime = (t: number): ISODate => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: ISODate, n: number): ISODate => fromTime(toTime(d) + n * DAY);
export const daysBetween = (a: ISODate, b: ISODate) => Math.round((toTime(b) - toTime(a)) / DAY);
export const dayOfMonth = (d: ISODate) => Number(d.slice(8, 10));
export const monthOf = (d: ISODate) => Number(d.slice(5, 7));

export function formatDate(d: ISODate, locale = "en-GB"): string {
  return new Date(toTime(d)).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
