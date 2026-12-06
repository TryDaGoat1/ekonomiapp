// Research, kept to technologies plausible for 1450-1520.

export interface Tech {
  id: string;
  name: string;
  cat: "Military" | "Agriculture" | "Industry" | "Construction" | "Logistics" | "Administration" | "Medicine" | "Naval";
  cost: number; // research points
  req: string[];
  desc: string;
}

export const TECHS: Tech[] = [
  { id: "plate", name: "Plate Harness", cat: "Military", cost: 0, req: [], desc: "Full plate armour can be produced." },
  { id: "corning", name: "Corned Powder", cat: "Industry", cost: 0, req: [], desc: "Gunpowder can be produced from saltpetre, sulphur and charcoal." },
  { id: "handgonnes", name: "Handgonnes", cat: "Military", cost: 0, req: ["corning"], desc: "Early firearms can be produced." },
  { id: "bombards", name: "Wrought Bombards", cat: "Military", cost: 0, req: ["corning"], desc: "Bombards can be cast." },
  { id: "yew", name: "Seasoned Yew Staves", cat: "Military", cost: 600, req: [], desc: "+15% bow damage and range." },
  { id: "steel", name: "Steel Tempering", cat: "Industry", cost: 900, req: [], desc: "+10% equipment quality for new formations." },
  { id: "fluted", name: "Fluted Plate", cat: "Military", cost: 1400, req: ["plate", "steel"], desc: "Heavy armour protects 10% better." },
  { id: "arquebus", name: "Matchlock Arquebus", cat: "Military", cost: 2200, req: ["handgonnes", "steel"], desc: "+40% handgun accuracy, +20% range." },
  { id: "bronze", name: "Bronze Field Guns", cat: "Military", cost: 2400, req: ["bombards"], desc: "Cannons move 40% faster and fire 20% faster." },
  { id: "drill", name: "Drill Manuals", cat: "Military", cost: 1000, req: [], desc: "Training cap +10 and training 25% faster." },
  { id: "pikeDrill", name: "Pike Square Doctrine", cat: "Military", cost: 1300, req: ["drill"], desc: "Pikes +15% in melee and morale +5." },
  { id: "heavyPlough", name: "Heavy Plough", cat: "Agriculture", cost: 500, req: [], desc: "+8% farm output." },
  { id: "rotation", name: "Three-field Rotation", cat: "Agriculture", cost: 900, req: ["heavyPlough"], desc: "+10% farm output, smaller harvest swings." },
  { id: "drainage", name: "Field Drainage", cat: "Agriculture", cost: 1200, req: ["rotation"], desc: "+8% farm output, marsh regions farmable." },
  { id: "blastFurnace", name: "Blast Furnace", cat: "Industry", cost: 1100, req: [], desc: "+25% iron output." },
  { id: "waterwheel", name: "Water-powered Hammers", cat: "Industry", cost: 800, req: [], desc: "Workshops +20% productivity." },
  { id: "printing", name: "Printing Press", cat: "Administration", cost: 1500, req: [], desc: "Research +20%, stability +3." },
  { id: "bookkeeping", name: "Double-entry Bookkeeping", cat: "Administration", cost: 700, req: [], desc: "Administration costs -20%, tax +5%." },
  { id: "starFort", name: "Angled Bastions", cat: "Construction", cost: 2000, req: ["bombards"], desc: "Fortifications +40% wall strength." },
  { id: "masonry", name: "Improved Masonry", cat: "Construction", cost: 700, req: [], desc: "Construction 25% faster, stone walls stronger." },
  { id: "wagonFort", name: "Wagon Forts", cat: "Logistics", cost: 800, req: [], desc: "Logistics trains carry 30% more and defend better." },
  { id: "magazines", name: "Supply Magazines", cat: "Logistics", cost: 1100, req: ["wagonFort"], desc: "Supply range from depots +50%." },
  { id: "surgeons", name: "Field Surgeons", cat: "Medicine", cost: 900, req: [], desc: "20% of battle casualties recover as wounded." },
  { id: "quarantine", name: "Quarantine Laws", cat: "Medicine", cost: 1000, req: [], desc: "Disease outbreaks are half as deadly." },
  { id: "carrack", name: "Carrack Design", cat: "Naval", cost: 1200, req: [], desc: "Heavy warships can be built." },
  { id: "navalGuns", name: "Shipboard Guns", cat: "Naval", cost: 1800, req: ["carrack", "bombards"], desc: "Warships +40% combat strength." },
];

export const TECH_BY_ID: Record<string, Tech> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
