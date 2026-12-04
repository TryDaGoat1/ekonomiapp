/** Föreslagna svar på världshändelser – blir fritextkommandon till rådgivaren. */
import { getRelation } from "@/engine/relations";
import type { NewsItem, WorldState } from "@/engine/types";

export function newsChoices(w: WorldState, n: NewsItem): { label: string; command: string }[] | undefined {
  const others = n.countries.filter((c) => c !== w.playerId && w.countries[c]?.alive);
  if (!others.length) return undefined;
  const a = w.countries[others[0]], b = others[1] ? w.countries[others[1]] : null;
  switch (n.category) {
    case "disaster":
      return [{ label: `Send aid to ${a.name}`, command: `Send humanitarian aid to ${a.name}` }];
    case "conflict":
      return b ? [
        { label: `Condemn ${a.name}`, command: `Condemn ${a.name}` },
        { label: "Offer mediation", command: `Mediate between ${a.name} and ${b.name}` },
        { label: `Sanction ${a.name}`, command: `Impose sanctions on ${a.name}` },
      ] : undefined;
    case "election":
      return [{ label: "Congratulate", command: `Congratulate and reach out to the new government of ${a.name}` }];
    case "politics":
      return n.headline.includes("seizes power") ? [{ label: `Condemn the coup`, command: `Condemn ${a.name}` }] : undefined;
    case "diplomacy":
      if (n.countries.includes(w.playerId) && getRelation(w, a.id, w.playerId) < 40)
        return [{ label: "Seek dialogue", command: `Seek dialogue with ${a.name}` }, { label: `Condemn ${a.name}`, command: `Condemn ${a.name}` }];
      return undefined;
    default:
      return undefined;
  }
}
