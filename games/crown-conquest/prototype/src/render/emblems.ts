// Pictorial emblems for equipment, unit types and technologies: small two-tone
// SVG drawings on a 48×48 grid, used on cards in production, the army and the
// research tree. Plain shapes, no gradients, readable at 28–64 px.

const C = {
  steel: "#c9ccce", steelD: "#6b7177", wood: "#9a6a38", woodD: "#5e3d1d", leather: "#8a5a30", brass: "#d2aa4e",
  cloth: "#d9c79c", red: "#a8382e", blue: "#3d5f8f", ink: "#241a10", powder: "#3a3632", horse: "#8b6a4a", horseD: "#5a4330",
  stone: "#a39d90", green: "#5d7f3e", fire: "#e0913a", white: "#efe7d2",
};
const S = `stroke="${C.ink}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;

// ------------------------------------------------------------------ parts
const sword = (t = "") => `<g ${t}><path d="M33 6l4 1 1 4-17 17-5-5z" fill="${C.steel}" ${S}/><path d="M33 7L18 22" stroke="${C.steelD}" stroke-width="1"/><path d="M12 22l9 9-2 2-9-9z" fill="${C.brass}" ${S}/><path d="M14 30l-4 4 3 3 4-4z" fill="${C.leather}" ${S}/><circle cx="9" cy="38" r="2.6" fill="${C.brass}" ${S}/></g>`;
const shield = (t = "", f = C.red, d = C.white) => `<g ${t}><path d="M24 6l14 4v10c0 10-6 17-14 21-8-4-14-11-14-21V10z" fill="${f}" ${S}/><path d="M24 6v35M10 18h28" stroke="${d}" stroke-width="3" opacity=".85"/><path d="M24 6l14 4v10c0 10-6 17-14 21-8-4-14-11-14-21V10z" fill="none" ${S}/></g>`;
const spear = (t = "") => `<g ${t}><path d="M8 42L36 14" stroke="${C.woodD}" stroke-width="5" stroke-linecap="round"/><path d="M8 42L36 14" stroke="${C.wood}" stroke-width="2.6" stroke-linecap="round"/><path d="M34 16l2-9 6-1-1 6-9 2z" fill="${C.steel}" ${S}/></g>`;
const pike = (t = "") => `<g ${t}><path d="M5 45L40 10" stroke="${C.woodD}" stroke-width="4" stroke-linecap="round"/><path d="M5 45L40 10" stroke="${C.wood}" stroke-width="2" stroke-linecap="round"/><path d="M39 11l3-7 3 3-6 4z" fill="${C.steel}" ${S}/><path d="M35 15l3 3" stroke="${C.red}" stroke-width="3"/></g>`;
const bow = (t = "") => `<g ${t}><path d="M12 5c16 3 28 15 31 31" fill="none" stroke="${C.woodD}" stroke-width="4.5" stroke-linecap="round"/><path d="M12 5c16 3 28 15 31 31" fill="none" stroke="${C.wood}" stroke-width="2.2" stroke-linecap="round"/><path d="M12 5l31 31" stroke="${C.cloth}" stroke-width="1.2"/><path d="M8 40l22-22" stroke="${C.ink}" stroke-width="1.6"/><path d="M30 18l-4 0 4-4z" fill="${C.steel}" ${S}/><path d="M8 40l-3-1 1 4 3-1" fill="${C.white}" ${S}/></g>`;
const crossbow = (t = "") => `<g ${t}><path d="M22 10h4v32l-2 3-2-3z" fill="${C.wood}" ${S}/><path d="M7 16c6-5 28-5 34 0" fill="none" stroke="${C.steelD}" stroke-width="4.5" stroke-linecap="round"/><path d="M7 16c6-5 28-5 34 0" fill="none" stroke="${C.steel}" stroke-width="2.2" stroke-linecap="round"/><path d="M7 16l17 7 17-7" fill="none" stroke="${C.cloth}" stroke-width="1.2"/><path d="M22 30h4v4h-4z" fill="${C.steelD}" ${S}/></g>`;
const arrow = (x: number, rot: number) => `<g transform="translate(${x} 0) rotate(${rot} 24 24)"><path d="M24 6v34" stroke="${C.wood}" stroke-width="2.2"/><path d="M24 3l-3 6h6z" fill="${C.steel}" ${S}/><path d="M24 34l-4 6h8z" fill="${C.white}" ${S}/></g>`;
const helmet = (t = "") => `<g ${t}><path d="M9 30c0-12 7-20 15-20s15 8 15 20z" fill="${C.steel}" ${S}/><path d="M5 30h38l-4 5H9z" fill="${C.steelD}" ${S}/><path d="M24 10v20" stroke="${C.steelD}" stroke-width="2"/></g>`;
const gambeson = (t = "") => `<g ${t}><path d="M15 8l9 4 9-4 9 8-5 6v20H11V22l-5-6z" fill="${C.cloth}" ${S}/><path d="M11 22h26M11 29h26M11 36h26M19 12v30M29 12v30" stroke="${C.leather}" stroke-width="1.1" opacity=".8"/></g>`;
const cuirass = (t = "") => `<g ${t}><path d="M13 9l11 3 11-3 6 6-4 8v19H11V23l-4-8z" fill="${C.steel}" ${S}/><path d="M24 12v30" stroke="${C.steelD}" stroke-width="1.6"/><path d="M11 32h26M11 37h26" stroke="${C.steelD}" stroke-width="1.4"/><path d="M15 17c3 4 15 4 18 0" fill="none" stroke="${C.white}" stroke-width="1.4"/></g>`;
const lance = (t = "") => `<g ${t}><path d="M6 44L40 8" stroke="${C.woodD}" stroke-width="5" stroke-linecap="round"/><path d="M6 44L40 8" stroke="${C.wood}" stroke-width="2.6" stroke-linecap="round"/><path d="M40 8l3-4 1 5z" fill="${C.steel}" ${S}/><path d="M33 15l9-1-3 6-3-3z" fill="${C.red}" ${S}/><path d="M11 33l6 6-3 3-6-6z" fill="${C.steel}" ${S}/></g>`;
const saddle = (t = "") => `<g ${t}><path d="M8 22c4-3 8-3 10 0h12c2-3 6-3 10 0l-2 10H10z" fill="${C.leather}" ${S}/><path d="M16 32v8M32 32v8" stroke="${C.ink}" stroke-width="1.6"/><rect x="13" y="38" width="6" height="4" fill="${C.steel}" ${S}/><rect x="29" y="38" width="6" height="4" fill="${C.steel}" ${S}/></g>`;
const handgun = (t = "") => `<g ${t}><path d="M4 22h28l3-2h8v6h-8l-3 2H16l-5 12H5l4-12H4z" fill="${C.wood}" ${S}/><path d="M14 19h29v4H14z" fill="${C.steelD}" ${S}/><path d="M19 17v2" stroke="${C.ink}" stroke-width="2"/></g>`;
const shot = (t = "") => `<g ${t}><path d="M11 14h14l2 6v18c0 3-3 4-9 4s-9-1-9-4V20z" fill="${C.leather}" ${S}/><path d="M14 10h8v4h-8z" fill="${C.wood}" ${S}/><circle cx="33" cy="34" r="4" fill="${C.steelD}" ${S}/><circle cx="39" cy="40" r="4" fill="${C.steelD}" ${S}/><circle cx="31" cy="42" r="3.5" fill="${C.steelD}" ${S}/></g>`;
const cannon = (t = "") => `<g ${t}><path d="M5 25l30-11 6 7-30 11z" fill="${C.steelD}" ${S}/><path d="M35 14l6 7" stroke="${C.ink}" stroke-width="3"/><path d="M14 22l4 9M23 18l4 10" stroke="${C.steel}" stroke-width="1.6"/><path d="M8 32h26l4 6H6z" fill="${C.wood}" ${S}/><circle cx="14" cy="38" r="6" fill="${C.wood}" ${S}/><circle cx="14" cy="38" r="1.8" fill="${C.ink}"/><circle cx="32" cy="38" r="6" fill="${C.wood}" ${S}/><circle cx="32" cy="38" r="1.8" fill="${C.ink}"/></g>`;
const balls = (t = "") => `<g ${t}><circle cx="16" cy="36" r="7" fill="${C.stone}" ${S}/><circle cx="32" cy="36" r="7" fill="${C.stone}" ${S}/><circle cx="24" cy="24" r="7" fill="${C.stone}" ${S}/><path d="M13 33a3 3 0 013-3M29 33a3 3 0 013-3M21 21a3 3 0 013-3" stroke="${C.white}" stroke-width="1.4" fill="none"/></g>`;
const catapult = (t = "") => `<g ${t}><path d="M6 38h36" stroke="${C.woodD}" stroke-width="4" stroke-linecap="round"/><path d="M14 38l8-14 8 14" fill="none" stroke="${C.wood}" stroke-width="3"/><path d="M22 24L38 9" stroke="${C.wood}" stroke-width="3.2" stroke-linecap="round"/><path d="M35 6c4-1 7 2 6 6l-5-1z" fill="${C.leather}" ${S}/><circle cx="12" cy="40" r="4" fill="${C.wood}" ${S}/><circle cx="34" cy="40" r="4" fill="${C.wood}" ${S}/></g>`;
const trebuchet = (t = "") => `<g ${t}><path d="M6 42h36" stroke="${C.woodD}" stroke-width="4" stroke-linecap="round"/><path d="M12 42l12-26 12 26" fill="none" stroke="${C.wood}" stroke-width="3"/><path d="M8 8l30 18" stroke="${C.wood}" stroke-width="3" stroke-linecap="round"/><rect x="32" y="25" width="10" height="9" fill="${C.stone}" ${S}/><path d="M8 8l-2 10" stroke="${C.cloth}" stroke-width="1.4"/><circle cx="6" cy="20" r="2.5" fill="${C.stone}" ${S}/></g>`;
const ladder = (t = "") => `<g ${t}><path d="M12 44L22 6M26 44L36 6" stroke="${C.wood}" stroke-width="3" stroke-linecap="round"/><path d="M14 36h14M16 28h14M18 20h14M20 12h14" stroke="${C.woodD}" stroke-width="2.2"/></g>`;
const wagon = (t = "") => `<g ${t}><path d="M6 30h32v6H6z" fill="${C.wood}" ${S}/><path d="M8 30c0-12 6-16 14-16s14 4 14 16z" fill="${C.cloth}" ${S}/><path d="M15 16v14M22 14v16M29 16v14" stroke="${C.leather}" stroke-width="1.2"/><path d="M38 33h6" stroke="${C.woodD}" stroke-width="2.2"/><circle cx="13" cy="38" r="5.5" fill="${C.wood}" ${S}/><circle cx="31" cy="38" r="5.5" fill="${C.wood}" ${S}/><circle cx="13" cy="38" r="1.6" fill="${C.ink}"/><circle cx="31" cy="38" r="1.6" fill="${C.ink}"/></g>`;
const barrel = (t = "", band = C.steelD) => `<g ${t}><path d="M14 8h20c3 5 3 27 0 32H14c-3-5-3-27 0-32z" fill="${C.wood}" ${S}/><path d="M12 15h24M12 33h24" stroke="${band}" stroke-width="2.6"/><path d="M20 8c-1 10-1 22 0 32M28 8c1 10 1 22 0 32" stroke="${C.woodD}" stroke-width="1"/></g>`;
const charcoal = (t = "") => `<g ${t}><path d="M6 40l6-10 7 3 5-9 7 5 6-6 6 17z" fill="${C.powder}" ${S}/><path d="M14 33l3 1M27 30l3 2M35 34l2 1" stroke="#6d6660" stroke-width="1.4"/><path d="M24 20c-2-4 2-6 0-11M31 22c-1-3 2-4 1-8" stroke="${C.fire}" stroke-width="1.6" fill="none"/></g>`;
const horse = (t = "", f = C.horse) => `<g ${t}><path d="M14 44l2-12c-4-3-6-8-4-13l9-7 3-6 3 5 6 2 7 10-3 3-6-3-2 4 4 6v11z" fill="${f}" ${S}/><path d="M21 12c3 2 4 6 3 10" stroke="${C.horseD}" stroke-width="2" fill="none"/><circle cx="30" cy="12" r="1.3" fill="${C.ink}"/></g>`;
const ship = (t = "") => `<g ${t}><path d="M5 30h38l-6 10H11z" fill="${C.wood}" ${S}/><path d="M24 6v24" stroke="${C.woodD}" stroke-width="2.4"/><path d="M24 8c9 2 12 8 12 17H24z" fill="${C.white}" ${S}/><path d="M24 10c-7 2-10 8-10 15h10z" fill="${C.cloth}" ${S}/><path d="M24 6l7 2-7 2z" fill="${C.red}" ${S}/></g>`;
const eye = (t = "") => `<g ${t}><path d="M4 24s8-12 20-12 20 12 20 12-8 12-20 12S4 24 4 24z" fill="${C.white}" ${S}/><circle cx="24" cy="24" r="7" fill="${C.blue}" ${S}/><circle cx="24" cy="24" r="2.6" fill="${C.ink}"/></g>`;
const pitchfork = (t = "") => `<g ${t}><path d="M10 44L32 14" stroke="${C.wood}" stroke-width="3" stroke-linecap="round"/><path d="M28 10l8 8M26 8l4 4 4-8M30 12l6-2M32 14l8-2" fill="none" stroke="${C.steelD}" stroke-width="2.2" stroke-linecap="round"/></g>`;
const book = (t = "") => `<g ${t}><path d="M6 12c7-2 13-1 18 3 5-4 11-5 18-3v26c-7-2-13-1-18 3-5-4-11-5-18-3z" fill="${C.white}" ${S}/><path d="M24 15v26" stroke="${C.ink}" stroke-width="1.4"/><path d="M10 19c4-1 7 0 10 1M10 25c4-1 7 0 10 1M28 20c3-1 6-2 10-1M28 26c3-1 6-2 10-1" stroke="${C.steelD}" stroke-width="1.2"/></g>`;
const anvil = (t = "") => `<g ${t}><path d="M6 16h28c0 4 4 6 9 6-3 4-9 5-13 5l-2 6h5v6H15v-6h5l-2-6c-6 0-12-4-12-11z" fill="${C.steelD}" ${S}/><path d="M30 7l-6 6" stroke="${C.wood}" stroke-width="3" stroke-linecap="round"/><path d="M26 4l8 8-3 3-8-8z" fill="${C.steel}" ${S}/></g>`;
const wheat = (t = "") => `<g ${t}><path d="M24 44V12" stroke="${C.green}" stroke-width="2.2"/>${[14, 20, 26, 32].map((y) => `<path d="M24 ${y}c-6-1-8-5-8-8 4 0 7 3 8 8zM24 ${y}c6-1 8-5 8-8-4 0-7 3-8 8z" fill="${C.brass}" ${S}/>`).join("")}</g>`;
const ingot = (t = "") => `<g ${t}><path d="M8 30l6-10h22l6 10z" fill="${C.steelD}" ${S}/><path d="M8 30h34v8H8z" fill="${C.steelD}" ${S}/><path d="M14 20l-6 10M36 20l6 10" stroke="${C.ink}" stroke-width="1.4"/><path d="M16 24h18" stroke="${C.steel}" stroke-width="1.6"/></g>`;
const gear = (t = "") => `<g ${t}><path d="M24 8l3 5 6-2 1 6 6 1-2 6 5 3-5 3 2 6-6 1-1 6-6-2-3 5-3-5-6 2-1-6-6-1 2-6-5-3 5-3-2-6 6-1 1-6 6 2z" fill="${C.wood}" ${S}/><circle cx="24" cy="24" r="6" fill="${C.cloth}" ${S}/></g>`;
const coin = (t = "") => `<g ${t}><circle cx="20" cy="26" r="13" fill="${C.brass}" ${S}/><circle cx="20" cy="26" r="9" fill="none" stroke="${C.woodD}" stroke-width="1.2"/><circle cx="31" cy="18" r="11" fill="${C.brass}" ${S}/><path d="M31 12v12M27 16h8" stroke="${C.woodD}" stroke-width="1.6"/></g>`;
const people = (t = "") => `<g ${t}><circle cx="17" cy="16" r="6" fill="${C.cloth}" ${S}/><path d="M6 42c0-10 5-16 11-16s11 6 11 16z" fill="${C.blue}" ${S}/><circle cx="32" cy="18" r="5.5" fill="${C.cloth}" ${S}/><path d="M22 42c1-9 5-14 10-14s10 5 10 14z" fill="${C.red}" ${S}/></g>`;
const wall = (t = "") => `<g ${t}><path d="M6 18h6v-6h6v6h6v-6h6v6h6v-6h6v30H6z" fill="${C.stone}" ${S}/><path d="M6 26h36M6 34h36M14 18v8M26 18v8M38 18v8M20 26v8M32 26v8M14 34v8M26 34v8M38 34v8" stroke="${C.steelD}" stroke-width="1.1"/></g>`;
const castle = (t = "") => `<g ${t}><path d="M6 20h5v-5h4v5h4v-5h4V42H6z" fill="${C.stone}" ${S}/><path d="M25 42V14h4v-5h4v5h4v-5h4v33z" fill="${C.stone}" ${S}/><path d="M19 42v-8a4 4 0 018 0v8" fill="${C.woodD}" ${S}/><path d="M33 9V3l6 2-6 2" fill="${C.red}" ${S}/></g>`;
const drill = (t = "") => `<g ${t}>${[10, 20, 30, 40].map((x) => `<path d="M${x} 42V22" stroke="${C.wood}" stroke-width="2"/><circle cx="${x}" cy="18" r="3" fill="${C.steel}" ${S}/>`).join("")}<path d="M6 44h38" stroke="${C.ink}" stroke-width="1.6"/><path d="M6 10h20l-4 4 4 4H6z" fill="${C.red}" ${S}/></g>`;
const supply = (t = "") => `<g ${t}>${barrel('transform="translate(-8 4) scale(.7)"')}<path d="M24 22h18v20H24z" fill="${C.cloth}" ${S}/><path d="M24 28h18M33 22v20" stroke="${C.leather}" stroke-width="1.4"/><path d="M8 42h36" stroke="${C.ink}" stroke-width="1.6"/></g>`;
const surgeon = (t = "") => `<g ${t}><path d="M10 14h28v26H10z" fill="${C.white}" ${S}/><path d="M24 18v18M15 27h18" stroke="${C.red}" stroke-width="5"/></g>`;
const horses = (t = "") => horse(t);

// ------------------------------------------------------------------ registry
const sc = (s: number, x: number, y: number) => `transform="translate(${x} ${y}) scale(${s})"`;

const ART: Record<string, string> = {
  // equipment
  sword: sword(), shield: shield(), spear: spear(), pike: pike(), bow: bow(), crossbow: crossbow(),
  arrows: arrow(-8, -8) + arrow(0, 0) + arrow(8, 8), bolts: `<g ${sc(0.8, 5, 6)}>${arrow(-6, 0)}${arrow(6, 0)}</g><path d="M8 38h32v6H8z" fill="${C.wood}" ${S}/>`,
  lightArmour: gambeson(), heavyArmour: cuirass(), helmet: helmet(), cavalryKit: lance(), saddle: saddle(),
  handgun: handgun(), shot: shot(), cannon: cannon(), cannonShot: balls(), catapult: catapult(), trebuchet: trebuchet(),
  siegeKit: ladder(), wagon: wagon(), charcoal: charcoal(), gunpowder: barrel("", C.red) + `<path d="M24 8V2" stroke="${C.fire}" stroke-width="2"/>`,
  // resources and themes
  horses: horses(), ship: ship(), eye: eye(), book: book(), anvil: anvil(), food: wheat(), iron: ingot(), gear: gear(), coin: coin(),
  people: people(), wall: wall(), castle: castle(), drill: drill(), supply: supply(), surgeon: surgeon(),
  knight: horse(sc(0.9, 0, 4), C.white) + lance(sc(0.75, 10, 0)),
  carrack: ship(),
  // unit types (roles)
  swordInfantry: sword(sc(1, 0, 0)),
  shieldInfantry: shield(sc(0.82, 10, 8), C.blue) + sword(sc(0.8, 0, 0)),
  spearmen: shield(sc(0.72, 0, 13), C.red) + spear(sc(1, 2, 0)),
  pikemen: pike() + pike(sc(1, -6, 4)),
  archers: bow(),
  crossbowmen: crossbow(),
  handgunners: handgun(sc(1, 0, 4)),
  lightCavalry: horse(sc(0.92, -2, 3)) + sword(sc(0.55, 24, 0)),
  heavyCavalry: horse(sc(0.92, -2, 3), C.steelD) + cuirass(sc(0.45, 26, 0)),
  knights: horse(sc(0.92, -2, 3), C.white) + lance(sc(0.75, 12, 0)),
  mountedArchers: horse(sc(0.92, -2, 3)) + bow(sc(0.55, 22, 0)),
  scouts: horse(sc(0.92, -2, 3)) + eye(sc(0.45, 26, 0)),
  artillery: cannon(),
  siegeEngineers: trebuchet(),
  logistics: wagon(),
  levy: pitchfork(),
  militia: pitchfork(),
  naval: ship(),
};

/** Inline SVG of an emblem. Unknown names fall back to a plain shield. */
export function emblem(name: string, size = 40, cls = ""): string {
  const art = ART[name] ?? ART.shield;
  return `<svg class="em ${cls}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${art}</svg>`;
}

export const hasEmblem = (name: string): boolean => name in ART;
