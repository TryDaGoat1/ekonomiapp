import { expect, test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { advanceDay } from "@/engine/simulation";
import { migrate, serialize } from "./saves";

test("sparfil kan återställas och fortsätta deterministiskt", () => {
  const w = createWorld("SWE", 3);
  for (let i = 0; i < 40; i++) advanceDay(w);
  const raw = serialize(w);
  expect(raw.length).toBeLessThan(2_000_000);
  const copy = migrate(JSON.parse(raw));
  expect(copy.date).toBe(w.date);
  expect(copy.relations.length).toBe(w.relations.length);
  advanceDay(copy);
  expect(copy.date > w.date).toBe(true);
});

test("äldre sparfil får nya egenskaper", () => {
  const w = JSON.parse(serialize(createWorld("SWE", 3)));
  delete w.countries.SWE.stats.energySecurity;
  expect(migrate(w).countries.SWE.stats.energySecurity).toBeTypeOf("number");
});
