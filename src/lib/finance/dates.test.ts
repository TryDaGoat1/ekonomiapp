import { describe, expect, it } from "vitest";
import { addMonths, monthsUntil, toLocalDate, endOfMonth } from "./dates";

describe("toLocalDate", () => {
  it("räknar dag i svensk tid, inte UTC", () => {
    // 23:30 UTC den 31 jan är 00:30 den 1 feb i Stockholm
    expect(toLocalDate(new Date("2026-01-31T23:30:00Z"))).toBe("2026-02-01");
    // sommartid: 22:30 UTC den 30 juni är 00:30 den 1 juli
    expect(toLocalDate(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
  });
});

describe("addMonths", () => {
  it("klämmer till månadens sista dag", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });
});

describe("monthsUntil", () => {
  it("räknar påbörjade månader", () => {
    expect(monthsUntil("2026-12-01", "2027-08-01")).toBe(8);
    expect(monthsUntil("2026-12-01", "2027-08-02")).toBe(9);
    expect(monthsUntil("2026-12-01", "2026-12-01")).toBe(0);
    expect(monthsUntil("2026-12-01", "2026-12-20")).toBe(1);
  });
});

it("endOfMonth", () => {
  expect(endOfMonth("2027-02-10")).toBe("2027-02-28");
});
