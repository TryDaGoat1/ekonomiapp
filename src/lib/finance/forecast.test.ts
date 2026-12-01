import { expect, it } from "vitest";
import { simpleForecast, typicalDailySpend } from "./forecast";
import { kr } from "./money";

it("prognosen lägger planerade poster på rätt dag och drar rörliga utgifter", () => {
  const f = simpleForecast(
    kr(1000),
    [
      { date: "2026-12-03", amount: kr(500), status: "planned" },
      { date: "2026-12-02", amount: kr(-100), status: "skipped" },
    ],
    kr(10),
    "2026-12-01",
    3,
  );
  expect(f.map((p) => p.balance)).toEqual([kr(1000), kr(990), kr(1480), kr(1470)]);
});

it("typiskt dagsutfall är medianen", () => {
  expect(typicalDailySpend([kr(-10), kr(-20), kr(-1000)])).toBe(kr(20));
  expect(typicalDailySpend([])).toBe(0);
});
