// Military roles, weapon statistics and formation shapes.

export type Weapon = "sword" | "spear" | "pike" | "bow" | "crossbow" | "handgun" | "none";
export type Armour = "none" | "light" | "heavy";
export type GunType = "cannon" | "catapult" | "trebuchet";

export interface Kit {
  weapon: Weapon;
  shield: boolean;
  armour: Armour;
  helmet: boolean;
  mounted: boolean; // horse + saddle
  lance: boolean; // cavalryKit
}

export type Role =
  | "swordInfantry" | "shieldInfantry" | "spearmen" | "pikemen" | "archers" | "crossbowmen" | "handgunners"
  | "lightCavalry" | "heavyCavalry" | "mountedArchers" | "knights" | "scouts"
  | "artillery" | "siegeEngineers" | "logistics" | "levy" | "militia" | "naval";

export const ROLE_INFO: Record<Role, { name: string; short: string; icon: string }> = {
  swordInfantry: { name: "Sword Infantry", short: "SWD", icon: "sword" },
  shieldInfantry: { name: "Shield Infantry", short: "SHD", icon: "shield" },
  spearmen: { name: "Spearmen", short: "SPR", icon: "spear" },
  pikemen: { name: "Pikemen", short: "PIK", icon: "pike" },
  archers: { name: "Archers", short: "ARC", icon: "bow" },
  crossbowmen: { name: "Crossbowmen", short: "XBW", icon: "crossbow" },
  handgunners: { name: "Handgunners", short: "GUN", icon: "handgun" },
  lightCavalry: { name: "Light Cavalry", short: "LCV", icon: "horse" },
  heavyCavalry: { name: "Heavy Cavalry", short: "HCV", icon: "horse" },
  mountedArchers: { name: "Mounted Archers", short: "HAR", icon: "horsebow" },
  knights: { name: "Knights", short: "KNT", icon: "knight" },
  scouts: { name: "Scouts", short: "SCT", icon: "eye" },
  artillery: { name: "Artillery Crew", short: "ART", icon: "cannon" },
  siegeEngineers: { name: "Siege Engineers", short: "SGE", icon: "trebuchet" },
  logistics: { name: "Logistics Train", short: "LOG", icon: "wagon" },
  levy: { name: "Unarmed Levy", short: "LVY", icon: "levy" },
  militia: { name: "Rebels", short: "REB", icon: "levy" },
  naval: { name: "Naval Crew", short: "NAV", icon: "ship" },
};

export const CREW_PER_GUN: Record<GunType, number> = { cannon: 8, catapult: 10, trebuchet: 20 };

/** Role is derived from equipment, so the player composes units freely. */
export function deriveRole(k: Kit, guns: number, gunType: GunType | null, wagons: number): Role {
  if (guns > 0 && gunType) return gunType === "cannon" ? "artillery" : "siegeEngineers";
  if (wagons > 0) return "logistics";
  if (k.mounted) {
    if (k.weapon === "bow" || k.weapon === "crossbow") return "mountedArchers";
    if (k.lance && k.armour === "heavy" && k.helmet && k.shield) return "knights";
    if (k.lance && k.armour === "heavy") return "heavyCavalry";
    if (k.lance || k.weapon === "sword" || k.weapon === "spear") return k.armour === "heavy" ? "heavyCavalry" : "lightCavalry";
    return "scouts";
  }
  switch (k.weapon) {
    case "bow": return "archers";
    case "crossbow": return "crossbowmen";
    case "handgun": return "handgunners";
    case "pike": return "pikemen";
    case "spear": return "spearmen";
    case "sword": return k.shield && k.armour !== "none" ? "shieldInfantry" : "swordInfantry";
    default: return "levy";
  }
}

export interface WeaponStats {
  melee: number; // melee attack
  pen: number; // armour penetration 0..1
  antiCav: number; // multiplier vs cavalry attacking its front
  range: number; // km, 0 for melee only
  rate: number; // shots per minute per soldier
  dmg: number; // lethality per hit
  shock: number; // morale effect multiplier
  ammoPerShot: number; // fraction of an ammunition unit per shot
}

export const WEAPONS: Record<Weapon, WeaponStats> = {
  sword: { melee: 1.0, pen: 0.55, antiCav: 0.9, range: 0, rate: 0, dmg: 0, shock: 1, ammoPerShot: 0 },
  spear: { melee: 0.85, pen: 0.45, antiCav: 2.0, range: 0, rate: 0, dmg: 0, shock: 1, ammoPerShot: 0 },
  pike: { melee: 0.8, pen: 0.5, antiCav: 2.8, range: 0, rate: 0, dmg: 0, shock: 1, ammoPerShot: 0 },
  bow: { melee: 0.45, pen: 0.3, antiCav: 0.6, range: 0.23, rate: 6, dmg: 1.0, shock: 1, ammoPerShot: 1 / 24 },
  crossbow: { melee: 0.45, pen: 0.7, antiCav: 0.6, range: 0.26, rate: 2, dmg: 1.3, shock: 1.1, ammoPerShot: 1 / 20 },
  handgun: { melee: 0.5, pen: 0.85, antiCav: 0.6, range: 0.12, rate: 1, dmg: 1.6, shock: 1.8, ammoPerShot: 1 / 20 },
  none: { melee: 0.3, pen: 0.2, antiCav: 0.4, range: 0, rate: 0, dmg: 0, shock: 1, ammoPerShot: 0 },
};

export const GUNS: Record<GunType, { range: number; rate: number; dmg: number; wall: number; shock: number; speed: number }> = {
  cannon: { range: 1.0, rate: 0.25, dmg: 6, wall: 6, shock: 3, speed: 0.45 },
  catapult: { range: 0.3, rate: 0.5, dmg: 2.5, wall: 2, shock: 1.5, speed: 0.4 },
  trebuchet: { range: 0.4, rate: 0.15, dmg: 4, wall: 9, shock: 2, speed: 0.2 },
};

export const ARMOUR_VALUE: Record<Armour, number> = { none: 0, light: 0.35, heavy: 0.7 };

export type Shape = "line" | "shieldWall" | "square" | "spearWall" | "wedge" | "loose" | "column" | "skirmish";

export const SHAPES: Record<Shape, { name: string; depth: number; spacing: number; speed: number; front: number; flank: number; ranged: number; charge: number; desc: string }> = {
  line: { name: "Standard line", depth: 4, spacing: 1.1, speed: 1, front: 1, flank: 1, ranged: 1, charge: 1, desc: "Balanced. Good frontage for fighting and shooting." },
  shieldWall: { name: "Shield wall", depth: 4, spacing: 0.8, speed: 0.55, front: 1.45, flank: 0.9, ranged: 0.55, charge: 0.6, desc: "Tight shields. Strong front and missile cover, slow. Needs shields." },
  square: { name: "Defensive square", depth: 12, spacing: 1, speed: 0.4, front: 1.15, flank: 1.6, ranged: 1.3, charge: 0.3, desc: "Faces every direction. No flanks, but vulnerable to missiles." },
  spearWall: { name: "Spear formation", depth: 6, spacing: 0.9, speed: 0.6, front: 1.25, flank: 0.85, ranged: 1, charge: 0.4, desc: "Braced spears or pikes. Devastating to frontal cavalry charges." },
  wedge: { name: "Cavalry wedge", depth: 8, spacing: 1.6, speed: 1.05, front: 0.95, flank: 0.85, ranged: 1.1, charge: 1.35, desc: "Concentrated charge that breaks lines." },
  loose: { name: "Loose formation", depth: 3, spacing: 2.4, speed: 1.1, front: 0.75, flank: 0.9, ranged: 0.5, charge: 0.8, desc: "Spread out. Halves missile casualties, weak in melee." },
  column: { name: "Column", depth: 20, spacing: 1, speed: 1.3, front: 0.6, flank: 0.6, ranged: 1.4, charge: 0.7, desc: "Fast marching order. Very vulnerable if attacked." },
  skirmish: { name: "Skirmish screen", depth: 2, spacing: 3, speed: 1.15, front: 0.6, flank: 0.9, ranged: 0.4, charge: 0.6, desc: "Thin screen for archers and scouts. Avoids melee." },
};

export const isCavalry = (r: Role): boolean => r === "lightCavalry" || r === "heavyCavalry" || r === "knights" || r === "mountedArchers" || r === "scouts";
export const isRanged = (r: Role): boolean => r === "archers" || r === "crossbowmen" || r === "handgunners" || r === "mountedArchers" || r === "artillery" || r === "siegeEngineers";

/** Base movement in km/h at tactical pace and km/day on campaign. */
export function baseSpeed(role: Role): { tactical: number; march: number } {
  if (role === "scouts" || role === "lightCavalry" || role === "mountedArchers") return { tactical: 11, march: 40 };
  if (role === "heavyCavalry" || role === "knights") return { tactical: 9, march: 32 };
  if (role === "artillery") return { tactical: 2, march: 11 };
  if (role === "siegeEngineers") return { tactical: 1.6, march: 9 };
  if (role === "logistics") return { tactical: 3, march: 18 };
  return { tactical: 4, march: 22 };
}
