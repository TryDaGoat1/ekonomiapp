// Granskningsrapport för startrelationer: `pnpm relations:report`.
import { test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { relationReport, getRelationPairsForReview } from "./relations-review";

test.skipIf(!process.env.REPORT)("relations report", () => {
  const w = createWorld("SWE", 1);
  const r = relationReport(w);
  console.log(JSON.stringify(r, null, 1));
  console.log(getRelationPairsForReview(w).join("\n"));
});
