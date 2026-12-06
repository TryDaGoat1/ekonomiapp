// Resources, equipment and production recipes.

export const RESOURCES = ["food", "wood", "iron", "stone", "charcoal", "leather", "horses", "cloth", "saltpetre", "sulphur", "gunpowder"] as const;
export type ResId = (typeof RESOURCES)[number];

export const EQUIPMENT = [
  "sword", "shield", "spear", "pike", "bow", "crossbow", "arrows", "bolts", "lightArmour", "heavyArmour", "helmet",
  "cavalryKit", "saddle", "handgun", "shot", "cannon", "cannonShot", "catapult", "trebuchet", "siegeKit", "wagon",
] as const;
export type EquipId = (typeof EQUIPMENT)[number];

export type ProdItem = EquipId | "charcoal" | "gunpowder";

export const RES_INFO: Record<ResId, { name: string; unit: string; price: number }> = {
  food: { name: "Food", unit: "t", price: 4 },
  wood: { name: "Wood", unit: "loads", price: 1 },
  iron: { name: "Iron", unit: "t", price: 6 },
  stone: { name: "Stone", unit: "loads", price: 1.5 },
  charcoal: { name: "Charcoal", unit: "loads", price: 2.5 },
  leather: { name: "Leather", unit: "bales", price: 4 },
  horses: { name: "Horses", unit: "head", price: 14 },
  cloth: { name: "Cloth", unit: "bolts", price: 5 },
  saltpetre: { name: "Saltpetre", unit: "casks", price: 8 },
  sulphur: { name: "Sulphur", unit: "casks", price: 6 },
  gunpowder: { name: "Gunpowder", unit: "casks", price: 14 },
};

export interface Recipe {
  gold: number;
  res: Partial<Record<ResId, number>>;
  labour: number; // workshop worker-days per item
  tech?: string; // research required
  batch?: number; // items produced per unit of the recipe (ammunition)
}

export const EQUIP_INFO: Record<EquipId, { name: string; plural: string; desc: string }> = {
  sword: { name: "Sword", plural: "Swords", desc: "Arming sword. Versatile melee weapon." },
  shield: { name: "Shield", plural: "Shields", desc: "Protects the front against blows and missiles." },
  spear: { name: "Spear", plural: "Spears", desc: "Cheap, effective against cavalry when braced." },
  pike: { name: "Pike", plural: "Pikes", desc: "Five-metre pike. Stops charges, weak on the flanks." },
  bow: { name: "Longbow", plural: "Longbows", desc: "Fast shooting, long range, needs ammunition." },
  crossbow: { name: "Crossbow", plural: "Crossbows", desc: "Slow but pierces armour. Easy to learn." },
  arrows: { name: "Sheaf of arrows", plural: "Sheaves of arrows", desc: "24 arrows. One sheaf per archer per load." },
  bolts: { name: "Case of bolts", plural: "Cases of bolts", desc: "20 crossbow bolts." },
  lightArmour: { name: "Gambeson", plural: "Gambesons & brigandines", desc: "Padded or riveted light armour." },
  heavyArmour: { name: "Plate harness", plural: "Plate harnesses", desc: "Full plate. Very strong, heavy and costly." },
  helmet: { name: "Helmet", plural: "Helmets", desc: "Sallet or kettle hat." },
  cavalryKit: { name: "Lance & barding", plural: "Lances & barding", desc: "Lance and horse protection for shock cavalry." },
  saddle: { name: "War saddle", plural: "War saddles", desc: "Required for every mounted soldier." },
  handgun: { name: "Handgonne", plural: "Handgonnes", desc: "Early firearm. Inaccurate, but frightening and armour-piercing." },
  shot: { name: "Powder & shot", plural: "Powder & shot", desc: "Charges for 20 handgonne shots." },
  cannon: { name: "Bombard", plural: "Bombards", desc: "Siege and field gun. Needs 8 crew and ammunition." },
  cannonShot: { name: "Round shot", plural: "Round shot", desc: "10 rounds of stone or iron shot with powder." },
  catapult: { name: "Mangonel", plural: "Mangonels", desc: "Torsion siege engine. Needs 10 crew." },
  trebuchet: { name: "Trebuchet", plural: "Trebuchets", desc: "Counterweight engine. Needs 20 crew, very slow." },
  siegeKit: { name: "Siege kit", plural: "Siege kits", desc: "Ladders, ram and mantlets for an assault." },
  wagon: { name: "Supply wagon", plural: "Supply wagons", desc: "Carries 2 t of supplies. Needs 2 horses." },
};

export const RECIPES: Record<ProdItem, Recipe> = {
  sword: { gold: 2, res: { iron: 2, charcoal: 1 }, labour: 6 },
  shield: { gold: 0.5, res: { wood: 2, leather: 0.5 }, labour: 2 },
  spear: { gold: 0.5, res: { wood: 1, iron: 0.5 }, labour: 1.5 },
  pike: { gold: 0.8, res: { wood: 2, iron: 0.6 }, labour: 2.5 },
  bow: { gold: 0.6, res: { wood: 1 }, labour: 3 },
  crossbow: { gold: 2, res: { wood: 1, iron: 1 }, labour: 8 },
  arrows: { gold: 0.2, res: { wood: 0.3, iron: 0.1 }, labour: 0.5 },
  bolts: { gold: 0.2, res: { wood: 0.25, iron: 0.15 }, labour: 0.5 },
  lightArmour: { gold: 2, res: { cloth: 2, leather: 1, iron: 0.5 }, labour: 8 },
  heavyArmour: { gold: 10, res: { iron: 6, charcoal: 4, leather: 1 }, labour: 40, tech: "plate" },
  helmet: { gold: 1, res: { iron: 1, charcoal: 0.5 }, labour: 4 },
  cavalryKit: { gold: 3, res: { wood: 1, leather: 2, iron: 1 }, labour: 10 },
  saddle: { gold: 1, res: { leather: 2, wood: 0.5 }, labour: 4 },
  handgun: { gold: 6, res: { iron: 3, charcoal: 2, wood: 0.5 }, labour: 15, tech: "handgonnes" },
  shot: { gold: 0.3, res: { gunpowder: 0.2, iron: 0.1 }, labour: 0.5 },
  cannon: { gold: 120, res: { iron: 40, charcoal: 30, wood: 5 }, labour: 300, tech: "bombards" },
  cannonShot: { gold: 2, res: { stone: 1, iron: 0.3, gunpowder: 1 }, labour: 2 },
  catapult: { gold: 40, res: { wood: 30, iron: 3, leather: 2 }, labour: 100 },
  trebuchet: { gold: 90, res: { wood: 80, iron: 6, stone: 5 }, labour: 300 },
  siegeKit: { gold: 6, res: { wood: 10, iron: 1 }, labour: 20 },
  wagon: { gold: 6, res: { wood: 6, iron: 1, leather: 1 }, labour: 12 },
  charcoal: { gold: 0.1, res: { wood: 2 }, labour: 0.5 },
  gunpowder: { gold: 0.5, res: { saltpetre: 0.75, sulphur: 0.25, charcoal: 0.25 }, labour: 1, tech: "corning" },
};

export const PROD_NAME = (i: ProdItem): string =>
  i === "charcoal" ? "Charcoal" : i === "gunpowder" ? "Gunpowder" : EQUIP_INFO[i].plural;

/** Market value of equipment: material value plus labour. */
export function equipValue(i: ProdItem): number {
  const r = RECIPES[i];
  let v = r.gold + r.labour * 0.08;
  for (const [k, n] of Object.entries(r.res)) v += RES_INFO[k as ResId].price * (n ?? 0);
  return v;
}
