import { describe, expect, it } from "vitest";
import { ceilToKrona, formatSek, kr, parseAmount, splitEvenly, sum } from "./money";

describe("parseAmount", () => {
  it.each([
    ["75", 7500],
    ["1 234,50", 123450],
    ["1234.5", 123450],
    ["-75", -7500],
    ["−75", -7500],
    ["75 kr", 7500],
    ["0,05", 5],
  ])("%s => %i öre", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234", "12,345", "1.2.3"])("avvisar %s", (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe("splitEvenly", () => {
  it("fördelar resten utan att tappa öre", () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(sum(splitEvenly(kr(12000), 7))).toBe(kr(12000));
    expect(sum(splitEvenly(-1001, 4))).toBe(-1001);
  });
});

describe("formatSek", () => {
  it("formaterar svenska belopp", () => {
    expect(formatSek(123450)).toBe("1 234,50 kr");
    expect(formatSek(-7500, { compact: true })).toBe("−75 kr");
    expect(formatSek(7500, { showPlus: true })).toBe("+75,00 kr");
  });
});

it("ceilToKrona", () => {
  expect(ceilToKrona(150001)).toBe(150100);
  expect(ceilToKrona(150000)).toBe(150000);
});

it("kr kastar inte bort öre i flyttal", () => {
  expect(kr(0.1 + 0.2)).toBe(30);
});
