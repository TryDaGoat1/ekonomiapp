// Research tree, kept to technologies plausible for 1450–1520.
// Each technology sits in a branch (row) and a tier (column). Equipment and ships
// named in `unlocks` cannot be produced until the technology is known.

import type { ProdItem } from "./goods";

export type Branch = "infantry" | "ranged" | "cavalry" | "gunpowder" | "siege" | "logistics" | "economy" | "state" | "naval";

export const BRANCHES: { id: Branch; name: string; icon: string }[] = [
  { id: "infantry", name: "Infantry", icon: "shield" },
  { id: "ranged", name: "Archery", icon: "bow" },
  { id: "cavalry", name: "Cavalry", icon: "horse" },
  { id: "gunpowder", name: "Gunpowder", icon: "cannon" },
  { id: "siege", name: "Siegecraft", icon: "castle" },
  { id: "logistics", name: "Logistics", icon: "wagon" },
  { id: "economy", name: "Economy", icon: "anvil" },
  { id: "state", name: "Statecraft", icon: "scroll" },
  { id: "naval", name: "Navy", icon: "ship" },
];

/** Column headings: tier 0 is what every realm knows in 1450. */
export const TIERS = ["Known", "1450s", "1460s", "1470s", "1480s+"];

export interface Tech {
  id: string;
  name: string;
  branch: Branch;
  tier: number;
  cost: number; // research points
  req: string[];
  unlocks?: (ProdItem | "carrack")[];
  desc: string; // effect in one sentence
  icon: string; // emblem shown on the node
}

export const TECHS: Tech[] = [
  // infantry
  { id: "smithing", name: "Village Smithies", branch: "infantry", tier: 0, cost: 0, req: [], unlocks: ["sword", "spear", "shield", "helmet"], desc: "Swords, spears, shields and helmets.", icon: "sword" },
  { id: "gambeson", name: "Quilted Armour", branch: "infantry", tier: 0, cost: 0, req: [], unlocks: ["lightArmour"], desc: "Gambesons and brigandines.", icon: "lightArmour" },
  { id: "pikes", name: "Pike Making", branch: "infantry", tier: 1, cost: 320, req: ["smithing"], unlocks: ["pike"], desc: "Five-metre pikes that stop cavalry.", icon: "pike" },
  { id: "drill", name: "Drill Manuals", branch: "infantry", tier: 1, cost: 380, req: ["smithing"], desc: "Training cap +10 and training 25% faster.", icon: "drill" },
  { id: "plate", name: "Plate Harness", branch: "infantry", tier: 2, cost: 700, req: ["gambeson", "smithing"], unlocks: ["heavyArmour"], desc: "Full plate armour for men-at-arms and knights.", icon: "heavyArmour" },
  { id: "pikeDrill", name: "Pike Square Doctrine", branch: "infantry", tier: 2, cost: 650, req: ["pikes", "drill"], desc: "Pikes +15% in melee.", icon: "pike" },
  { id: "steel", name: "Steel Tempering", branch: "infantry", tier: 3, cost: 1000, req: ["plate"], desc: "+10% equipment quality for new formations.", icon: "anvil" },
  { id: "fluted", name: "Fluted Plate", branch: "infantry", tier: 4, cost: 1500, req: ["steel"], desc: "Plate armour protects 10% better.", icon: "heavyArmour" },
  // ranged
  { id: "bowyers", name: "Bowyers' Guild", branch: "ranged", tier: 0, cost: 0, req: [], unlocks: ["bow", "arrows"], desc: "Longbows and sheaves of arrows.", icon: "bow" },
  { id: "crossbows", name: "Crossbow Workshops", branch: "ranged", tier: 1, cost: 340, req: ["bowyers"], unlocks: ["crossbow", "bolts"], desc: "Armour-piercing crossbows and bolts.", icon: "crossbow" },
  { id: "yew", name: "Seasoned Yew Staves", branch: "ranged", tier: 2, cost: 600, req: ["bowyers"], desc: "+15% bow damage and range.", icon: "bow" },
  { id: "windlass", name: "Steel Crossbows", branch: "ranged", tier: 4, cost: 950, req: ["crossbows", "steel"], desc: "+20% crossbow damage.", icon: "crossbow" },
  // cavalry
  { id: "tack", name: "War Saddles", branch: "cavalry", tier: 0, cost: 0, req: [], unlocks: ["saddle"], desc: "Saddles for mounted troops.", icon: "saddle" },
  { id: "lances", name: "Lance and Barding", branch: "cavalry", tier: 1, cost: 360, req: ["tack"], unlocks: ["cavalryKit"], desc: "Lances and horse armour for shock cavalry.", icon: "cavalryKit" },
  { id: "couched", name: "Couched Lance Charge", branch: "cavalry", tier: 2, cost: 700, req: ["lances"], desc: "Cavalry charges hit 15% harder.", icon: "knight" },
  { id: "studs", name: "Royal Stud Farms", branch: "cavalry", tier: 3, cost: 900, req: ["tack"], desc: "Horses in the market cost 25% less.", icon: "horses" },
  // gunpowder
  { id: "corning", name: "Corned Powder", branch: "gunpowder", tier: 1, cost: 420, req: [], unlocks: ["gunpowder"], desc: "Gunpowder from saltpetre, sulphur and charcoal.", icon: "gunpowder" },
  { id: "handgonnes", name: "Handgonnes", branch: "gunpowder", tier: 2, cost: 650, req: ["corning"], unlocks: ["handgun", "shot"], desc: "Early firearms and powder-and-shot.", icon: "handgun" },
  { id: "bombards", name: "Wrought Bombards", branch: "gunpowder", tier: 2, cost: 800, req: ["corning"], unlocks: ["cannon", "cannonShot"], desc: "Bombards and round shot.", icon: "cannon" },
  { id: "arquebus", name: "Matchlock Arquebus", branch: "gunpowder", tier: 3, cost: 1200, req: ["handgonnes"], desc: "+40% handgun accuracy, +20% range.", icon: "handgun" },
  { id: "bronze", name: "Bronze Field Guns", branch: "gunpowder", tier: 4, cost: 1600, req: ["bombards"], desc: "Cannons move 40% faster and fire 20% faster.", icon: "cannon" },
  // siege
  { id: "ladders", name: "Siege Ladders", branch: "siege", tier: 0, cost: 0, req: [], unlocks: ["siegeKit"], desc: "Ladders, rams and mantlets for assaults.", icon: "siegeKit" },
  { id: "torsion", name: "Mangonels", branch: "siege", tier: 1, cost: 330, req: ["ladders"], unlocks: ["catapult"], desc: "Torsion engines that batter walls.", icon: "catapult" },
  { id: "masonry", name: "Improved Masonry", branch: "siege", tier: 1, cost: 400, req: [], desc: "Construction 25% faster.", icon: "wall" },
  { id: "trebuchets", name: "Counterweight Trebuchets", branch: "siege", tier: 2, cost: 650, req: ["torsion"], unlocks: ["trebuchet"], desc: "Heavy engines that bring down stone walls.", icon: "trebuchet" },
  { id: "starFort", name: "Angled Bastions", branch: "siege", tier: 4, cost: 1500, req: ["bombards", "masonry"], desc: "Fortifications take 30% less damage.", icon: "castle" },
  // logistics
  { id: "carts", name: "Supply Carts", branch: "logistics", tier: 0, cost: 0, req: [], unlocks: ["wagon"], desc: "Wagons that carry supplies for the army.", icon: "wagon" },
  { id: "wagonFort", name: "Wagon Forts", branch: "logistics", tier: 1, cost: 400, req: ["carts"], desc: "Supply trains carry 30% more.", icon: "wagon" },
  { id: "magazines", name: "Supply Magazines", branch: "logistics", tier: 2, cost: 650, req: ["wagonFort"], desc: "Supply range from depots +50%.", icon: "supply" },
  { id: "surgeons", name: "Field Surgeons", branch: "logistics", tier: 3, cost: 900, req: ["magazines"], desc: "20% of battle casualties recover.", icon: "surgeon" },
  // economy
  { id: "charcoalBurning", name: "Charcoal Burning", branch: "economy", tier: 0, cost: 0, req: [], unlocks: ["charcoal"], desc: "Charcoal for forges.", icon: "charcoal" },
  { id: "heavyPlough", name: "Heavy Plough", branch: "economy", tier: 1, cost: 350, req: [], desc: "+8% farm output.", icon: "food" },
  { id: "waterwheel", name: "Water-powered Hammers", branch: "economy", tier: 1, cost: 450, req: ["charcoalBurning"], desc: "Workshops +20% productivity.", icon: "gear" },
  { id: "rotation", name: "Three-field Rotation", branch: "economy", tier: 2, cost: 600, req: ["heavyPlough"], desc: "+10% farm output.", icon: "food" },
  { id: "blastFurnace", name: "Blast Furnace", branch: "economy", tier: 2, cost: 700, req: ["waterwheel"], desc: "+25% iron output.", icon: "iron" },
  { id: "drainage", name: "Field Drainage", branch: "economy", tier: 3, cost: 900, req: ["rotation"], desc: "+8% farm output.", icon: "food" },
  // statecraft
  { id: "bookkeeping", name: "Double-entry Bookkeeping", branch: "state", tier: 1, cost: 400, req: [], desc: "Administration −20%, tax +5%.", icon: "coin" },
  { id: "quarantine", name: "Quarantine Laws", branch: "state", tier: 2, cost: 550, req: [], desc: "Disease outbreaks are half as deadly.", icon: "people" },
  { id: "printing", name: "Printing Press", branch: "state", tier: 3, cost: 1100, req: ["bookkeeping"], desc: "Research +20%, stability +3.", icon: "book" },
  // navy
  { id: "carrack", name: "Carrack Design", branch: "naval", tier: 2, cost: 700, req: [], unlocks: ["carrack"], desc: "Heavy warships can be built.", icon: "ship" },
  { id: "navalGuns", name: "Shipboard Guns", branch: "naval", tier: 3, cost: 1100, req: ["carrack", "bombards"], desc: "Warships +40% combat strength.", icon: "cannon" },
];

export const TECH_BY_ID: Record<string, Tech> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

/** Everything every realm knows in 1450. */
export const START_TECHS: string[] = TECHS.filter((t) => t.tier === 0).map((t) => t.id);

/** Technology that unlocks an item, if any. */
const UNLOCKED_BY: Record<string, string> = {};
for (const t of TECHS) for (const u of t.unlocks ?? []) UNLOCKED_BY[u] = t.id;
export const unlockTech = (item: string): Tech | undefined => TECH_BY_ID[UNLOCKED_BY[item]];

/** Technologies still missing on the way to `id`, in research order (prerequisites first). */
export function missingChain(known: string[], id: string): Tech[] {
  const out: Tech[] = [];
  const seen = new Set<string>();
  const visit = (x: string): void => {
    if (seen.has(x) || known.includes(x)) return;
    seen.add(x);
    const t = TECH_BY_ID[x];
    if (!t) return;
    for (const r of t.req) visit(r);
    out.push(t);
  };
  visit(id);
  return out;
}

/** True when an item can be produced: either nothing unlocks it or that technology is known. */
export const itemUnlocked = (known: string[], item: string): boolean => {
  const t = UNLOCKED_BY[item];
  return !t || known.includes(t);
};
