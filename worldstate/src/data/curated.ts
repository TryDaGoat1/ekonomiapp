/**
 * Kurerade startdata för scenariot "World 2026" (startdatum 2026-01-01).
 *
 * VIKTIGT: Detta är uppskattade spelvärden, inte officiell statistik.
 * - BNP/befolkning för större ekonomier: avrundade uppskattningar för 2024 (IMF/FN-nivå).
 *   Övriga länder använder Natural Earth-baslinjen (2019) och markeras "baseline".
 * - Statsskick, demokratinivå, västorientering och relationsjusteringar är spelbedömningar.
 * Kompakta strängformat används för att hålla filen granskbar.
 */

const table = (s: string) =>
  s.trim().split(/\s*;\s*|\n/).filter(Boolean).map((r) => r.trim().split(/\s+/));

const numMap = (s: string) =>
  Object.fromEntries(table(s).map(([k, v]) => [k, Number(v)])) as Record<string, number>;

const list = (s: string) => s.trim().split(/\s+/);

/** BNP 2024, miljarder USD (avrundat). */
export const GDP_2024 = numMap(`
USA 29180; CHN 18750; DEU 4710; JPN 4030; IND 3910; GBR 3640; FRA 3160; ITA 2380; CAN 2240; BRA 2170;
RUS 2160; KOR 1870; MEX 1850; AUS 1800; ESP 1730; IDN 1400; TUR 1320; NLD 1230; SAU 1100; CHE 940;
POL 910; TWN 780; BEL 660; ARG 640; SWE 610; IRL 550; SGP 550; ARE 540; ISR 540; THA 530; AUT 520;
NOR 480; VNM 480; PHL 470; BGD 450; MYS 420; DNK 410; COL 420; ZAF 400; IRN 400; EGY 390; PAK 370;
ROU 380; CZE 340; CHL 330; PRT 310; FIN 300; KAZ 290; PER 290; IRQ 270; NZL 260; DZA 260; GRC 250;
NGA 250; QAT 220; HUN 220; UKR 190; KWT 160; MAR 150; ETH 140; SVK 140; ECU 125; KEN 120; VEN 100;
PSE 18; SSD 7
`);

/** Befolkning 2024, miljoner (avrundat). */
export const POP_2024 = numMap(`
CHN 1410; IND 1450; USA 340; IDN 283; PAK 251; NGA 232; BRA 212; BGD 173; RUS 144; ETH 130; MEX 131;
JPN 124; EGY 116; PHL 116; COD 109; VNM 101; IRN 91; TUR 86; DEU 84; THA 72; GBR 69; FRA 68; TZA 68;
ZAF 63; ITA 59; KEN 56; MMR 54; COL 53; KOR 51.7; SDN 50; UGA 50; ESP 48.6; DZA 47; ARG 46; IRQ 46;
AFG 42; CAN 41; POL 36.6; MAR 37.5; UKR 33; SAU 33; PER 34; AUS 27; TWN 23.4; NLD 18; SWE 10.6;
ISR 10; CHE 9; DNK 6; NOR 5.6; FIN 5.6; PSE 5.5; SSD 11.9
`);

export type GovernmentType =
  | "presidential_republic" | "parliamentary_republic" | "semi_presidential"
  | "constitutional_monarchy" | "absolute_monarchy" | "one_party_state"
  | "military_junta" | "theocracy" | "transitional";

const GOV_LISTS: Partial<Record<GovernmentType, string>> = {
  constitutional_monarchy:
    "GBR CAN AUS NZL JAM BHS BLZ ATG KNA LCA VCT GRD PNG SLB TUV SWE NOR DNK NLD BEL ESP LUX LIE MCO AND JPN THA KHM MYS BTN MAR JOR KWT BHR LSO TON",
  absolute_monarchy: "SAU OMN BRN SWZ QAT ARE VAT",
  one_party_state: "CHN VNM LAO PRK CUB ERI",
  military_junta: "MLI BFA NER GIN MMR SDN",
  theocracy: "IRN AFG",
  transitional: "SYR LBY HTI YEM SSD",
  parliamentary_republic:
    "DEU ITA AUT IND ISR GRC IRL CZE SVK HUN EST LVA ALB MKD BGR HRV SVN MLT ISL FIN PAK BGD NPL IRQ ETH TTO DMA BRB MUS VUT FJI SMR UNK ARM GEO MDA LBN NRU BWA ZAF SGP SOM SRB MNE BIH",
  semi_presidential: "FRA RUS UKR PRT POL ROU LTU TWN EGY DZA TLS CPV STP MNG TUN LKA",
};
const EUROPE_DEFAULT: GovernmentType = "parliamentary_republic";

export function governmentFor(id: string, region: string): GovernmentType {
  for (const [type, ids] of Object.entries(GOV_LISTS)) if (ids!.split(" ").includes(id)) return type as GovernmentType;
  return region === "Europe" ? EUROPE_DEFAULT : "presidential_republic";
}

/** Demokratinivå 0–100 (spelbedömning i nivå med etablerade index). */
const DEMOCRACY_TIERS: [number, string][] = [
  [88, "NOR NZL SWE ISL FIN DNK IRL CHE NLD LUX"],
  [82, "TWN DEU CAN AUS URY JPN CRI AUT GBR GRC MUS KOR FRA ESP CZE EST PRT AND LIE SMR MCO"],
  [72, "USA ITA BEL MLT SVN ISR LTU LVA POL SVK CYP CHL CPV BWA JAM TTO PAN"],
  [64, "IND BRA IDN ZAF ARG COL PHL HRV BGR ROU MNG MYS GHA NAM SUR TLS LKA DOM ALB MKD MNE PRY PER GUY LSO SGP BRB BHS"],
  [60, "HUN THA SRB ECU MEX"],
  [48, "UKR GEO ARM MDA BIH BGD NPL KEN TZA ZMB MWI SEN MDG LBR SLE MAR TUN BTN BOL HND GTM SLV KGZ LBN NGA CIV BEN GMB UNK FJI PNG"],
  [38, "TUR PAK JOR KWT"],
  [22, "RUS BLR IRN SAU ARE QAT OMN BHR EGY IRQ DZA MRT AZE KAZ UZB VEN NIC RWA BDI ETH CMR GAB COG ZWE MOZ AGO TGO DJI GNQ"],
  [12, "CHN PRK SYR AFG MMR CUB VNM LAO KHM TKM TJK ERI SDN SSD TCD CAF COD MLI BFA NER GIN LBY YEM HTI SWZ BRN"],
  [30, "VAT PSE SOM"],
];
export function democracyFor(id: string): number | undefined {
  for (const [v, ids] of DEMOCRACY_TIERS) if (ids.split(" ").includes(id)) return v;
  return undefined;
}

/** Orientering mot västblocket, -1 (motståndare) till 1 (kärna). Spelbedömning. */
export const WEST_ALIGNMENT = numMap(`
USA 1; GBR 1; CAN 0.95; AUS 0.95; NZL 0.9;
FRA 0.9; DEU 0.9; ITA 0.85; ESP 0.85; PRT 0.85; NLD 0.92; BEL 0.88; LUX 0.88; DNK 0.92; NOR 0.92; ISL 0.88;
SWE 0.92; FIN 0.92; EST 0.95; LVA 0.95; LTU 0.95; POL 0.95; CZE 0.85; ROU 0.88; BGR 0.75; HRV 0.82; SVN 0.82;
GRC 0.78; ALB 0.85; MNE 0.78; MKD 0.75; HUN 0.5; SVK 0.55; TUR 0.35; AUT 0.75; IRL 0.8; MLT 0.72; CYP 0.72;
CHE 0.75; LIE 0.75; MCO 0.75; AND 0.75; SMR 0.7; VAT 0.5;
JPN 0.92; KOR 0.85; TWN 0.85; ISR 0.8; UKR 0.85; MDA 0.65; GEO 0.25; ARM 0.3; AZE 0; BIH 0.4; SRB -0.1; UNK 0.85;
PHL 0.65; SGP 0.4; THA 0.2; VNM -0.1; IDN 0.05; MYS 0; KHM -0.4; LAO -0.4; MMR -0.6; TLS 0.4; BRN 0.1;
IND 0.25; PAK -0.15; BGD 0.1; LKA 0; NPL 0; BTN 0.2; MDV 0.1; AFG -0.6; MNG 0.2;
KAZ -0.1; UZB -0.1; KGZ -0.4; TJK -0.5; TKM -0.3;
CHN -0.7; RUS -0.95; BLR -0.9; IRN -0.95; PRK -1;
SAU 0.3; ARE 0.35; QAT 0.35; KWT 0.4; BHR 0.45; OMN 0.25; JOR 0.55; EGY 0.15; IRQ -0.1; SYR 0; LBN 0.1; PSE -0.1; YEM 0.1;
MAR 0.55; DZA -0.3; TUN 0; LBY -0.1; SDN -0.3; ERI -0.6; ETH 0; KEN 0.4; GHA 0.3; NGA 0.15; ZAF -0.15;
MLI -0.6; BFA -0.6; NER -0.6; CAF -0.5; ZWE -0.4; RWA 0.2; UGA -0.1; TZA 0; SEN 0.2; CIV 0.3;
MEX 0.45; COL 0.5; CHL 0.55; ARG 0.75; PER 0.45; ECU 0.55; PAN 0.5; CRI 0.6; URY 0.5; PRY 0.6; GTM 0.5;
DOM 0.55; JAM 0.5; BRA 0.1; BOL 0.2; CUB -0.8; VEN -0.85; NIC -0.8; HND 0.3; SLV 0.5; GUY 0.6
`);
export function westAlignmentFor(id: string, region: string): number {
  if (id in WEST_ALIGNMENT) return WEST_ALIGNMENT[id];
  if (region === "Oceania") return 0.55;
  if (region === "Americas") return 0.45;
  if (region === "Africa") return 0.05;
  return 0.1;
}

export const INFLATION = numMap(`ARG 30; TUR 33; IRN 40; VEN 150; ZWE 30; SDN 80; EGY 15; NGA 20; RUS 8; ETH 15; LBN 15; SSD 90; MMR 25; UKR 12; PAK 5; USA 2.9; GBR 3.5; JPN 2.8; CHN 0.2; IND 3; BRA 5; DEU 2.2`);
export const DEBT = numMap(`JPN 235; USA 121; ITA 135; GRC 150; FRA 113; GBR 101; CAN 107; BEL 104; ESP 101; DEU 63; CHN 90; IND 82; BRA 87; RUS 20; SAU 28; NOR 42; SGP 175; LBN 160; ARG 85; EGY 90; SWE 33; KOR 54; AUS 50`);
export const UNEMPLOYMENT = numMap(`ESP 10.5; ZAF 32; GRC 9; TUR 8.5; IRN 9; USA 4.3; DEU 3.5; JPN 2.5; CHN 5.1; IND 4.5; SWE 8.5; FRA 7.5; ITA 6.5; BRA 6.5; RUS 2.5; POL 3; GBR 4.8`);
export const GROWTH = numMap(`USA 2; CHN 4.6; IND 6.4; DEU 0.2; JPN 0.6; GBR 1.2; FRA 0.8; ITA 0.6; RUS 1; BRA 2.2; ARG 4; TUR 3; UKR 2; SAU 3.5; POL 3.2; ESP 2.5`);
export const DEFENSE_PCT = numMap(`USA 3.4; RUS 7; CHN 1.7; IND 2.3; SAU 7; ISR 8.8; UKR 34; POL 4.2; GBR 2.3; FRA 2.1; DEU 2.1; JPN 1.4; KOR 2.6; TUR 1.5; PAK 2.7; IRN 2; PRK 20; DZA 8; EST 3.4; LVA 3.2; LTU 3; GRC 3.1; SWE 2.4; FIN 2.4; NOR 2.2; DNK 2.4; TWN 2.5; ARM 5; AZE 5; MAR 4; EGY 1.2; ARE 5; QAT 4; OMN 5.5; KWT 5`);
export const TECH = numMap(`USA 98; CHN 85; JPN 92; KOR 92; DEU 90; TWN 92; ISR 90; GBR 88; FRA 87; SWE 88; FIN 88; CHE 90; NLD 89; SGP 90; RUS 70; IND 60; IRN 50; PRK 35; UKR 60; TUR 62; BRA 55`);
export const STABILITY = numMap(`AFG 25; SDN 10; SSD 15; YEM 12; SYR 25; LBY 25; HTI 10; SOM 20; MLI 25; BFA 22; NER 30; MMR 15; UKR 45; RUS 55; COD 22; CAF 20; ETH 35; LBN 35; IRQ 40; PSE 15; VEN 30; NIC 40; IRN 35; PAK 40; NGA 40; CHE 92; NOR 90; DNK 90; SWE 85; FIN 88; JPN 85; SGP 90; ISL 92`);
export const NUCLEAR = list("USA RUS CHN GBR FRA IND PAK PRK ISR");

/** Nästa ordinarie nationella val (uppskattat där osäkert). */
export const NEXT_ELECTION: Record<string, string> = {
  HUN: "2026-04-12", PER: "2026-04-12", COL: "2026-05-31", SWE: "2026-09-13", BRA: "2026-10-04",
  ISR: "2026-10-27", USA: "2026-11-03", FRA: "2027-04-11", KOR: "2030-06-03", DEU: "2029-03-01",
  GBR: "2029-05-01", JPN: "2028-07-01", IND: "2029-04-15", CAN: "2029-10-15", AUS: "2028-05-01",
  ITA: "2027-09-01", ESP: "2027-07-01", POL: "2027-10-01", MEX: "2030-06-02", ARG: "2027-10-24",
  RUS: "2026-09-20", TUR: "2028-05-14", NOR: "2029-09-10", DNK: "2026-10-31", FIN: "2027-04-18",
};

export type TreatyType = "defense" | "political" | "economic" | "integration" | "organization";
export interface TreatySeed {
  id: string; name: string; short: string; type: TreatyType;
  /** 0 = ingen effekt på relationstak, 1 = tillåter 70–89, 2 = tillåter 90–99, 3 = tillåter 100 */
  capTier: 0 | 1 | 2 | 3;
  founded: string; members: string; hub?: string; obligations: string[];
}

const AFRICA_AU = "DZA AGO BEN BWA BFA BDI CPV CMR CAF TCD COM COD COG CIV DJI EGY GNQ ERI SWZ ETH GAB GMB GHA GIN GNB KEN LSO LBR LBY MDG MWI MLI MRT MUS MAR MOZ NAM NER NGA RWA STP SEN SYC SLE SOM ZAF SSD SDN TZA TGO TUN UGA ZMB ZWE";
const EU = "AUT BEL BGR HRV CYP CZE DNK EST FIN FRA DEU GRC HUN IRL ITA LVA LTU LUX MLT NLD POL PRT ROU SVK SVN ESP SWE";

export const TREATIES: TreatySeed[] = [
  { id: "nato", name: "North Atlantic Treaty Organization", short: "NATO", type: "defense", capTier: 1, founded: "1949-04-04",
    members: "USA CAN GBR FRA DEU ITA ESP PRT NLD BEL LUX DNK NOR ISL GRC TUR POL CZE SVK HUN ROU BGR EST LVA LTU SVN HRV ALB MNE MKD FIN SWE",
    obligations: ["mutual_defense", "military_coordination"] },
  { id: "eu", name: "European Union", short: "EU", type: "integration", capTier: 2, founded: "1993-11-01", members: EU,
    obligations: ["single_market", "customs_union", "political_coordination", "free_movement"] },
  { id: "union_state", name: "Union State of Russia and Belarus", short: "Union State", type: "integration", capTier: 2, founded: "1999-12-08",
    members: "RUS BLR", obligations: ["mutual_defense", "political_coordination", "customs_union"] },
  { id: "csto", name: "Collective Security Treaty Organization", short: "CSTO", type: "defense", capTier: 1, founded: "1992-05-15",
    members: "RUS BLR KAZ KGZ TJK", obligations: ["mutual_defense"] },
  { id: "eaeu", name: "Eurasian Economic Union", short: "EAEU", type: "economic", capTier: 1, founded: "2015-01-01",
    members: "RUS BLR KAZ KGZ ARM", obligations: ["customs_union", "single_market"] },
  { id: "gcc", name: "Gulf Cooperation Council", short: "GCC", type: "political", capTier: 1, founded: "1981-05-25",
    members: "SAU ARE QAT KWT BHR OMN", obligations: ["political_coordination", "economic_cooperation"] },
  { id: "asean", name: "Association of Southeast Asian Nations", short: "ASEAN", type: "political", capTier: 1, founded: "1967-08-08",
    members: "IDN MYS PHL SGP THA VNM BRN KHM LAO MMR TLS", obligations: ["political_coordination", "free_trade"] },
  { id: "au", name: "African Union", short: "AU", type: "organization", capTier: 0, founded: "2002-07-09", members: AFRICA_AU,
    obligations: ["political_coordination"] },
  { id: "arab_league", name: "Arab League", short: "Arab League", type: "organization", capTier: 0, founded: "1945-03-22",
    members: "DZA BHR COM DJI EGY IRQ JOR KWT LBN LBY MRT MAR OMN PSE QAT SAU SOM SDN SYR TUN ARE YEM", obligations: ["political_coordination"] },
  { id: "sco", name: "Shanghai Cooperation Organisation", short: "SCO", type: "organization", capTier: 0, founded: "2001-06-15",
    members: "CHN RUS IND PAK KAZ KGZ TJK UZB IRN BLR", obligations: ["security_cooperation"] },
  { id: "brics", name: "BRICS", short: "BRICS", type: "organization", capTier: 0, founded: "2009-06-16",
    members: "BRA RUS IND CHN ZAF EGY ETH IRN ARE IDN", obligations: ["economic_cooperation"] },
  { id: "mercosur", name: "Southern Common Market", short: "Mercosur", type: "economic", capTier: 1, founded: "1991-03-26",
    members: "ARG BRA PRY URY BOL", obligations: ["customs_union"] },
  { id: "usmca", name: "United States–Mexico–Canada Agreement", short: "USMCA", type: "economic", capTier: 1, founded: "2020-07-01",
    members: "USA CAN MEX", obligations: ["free_trade"] },
  { id: "ecowas", name: "Economic Community of West African States", short: "ECOWAS", type: "economic", capTier: 1, founded: "1975-05-28",
    members: "BEN CPV CIV GMB GHA GIN GNB LBR NGA SEN SLE TGO", obligations: ["free_trade", "free_movement"] },
  { id: "aes", name: "Alliance of Sahel States", short: "AES", type: "defense", capTier: 1, founded: "2023-09-16",
    members: "MLI BFA NER", obligations: ["mutual_defense", "political_coordination"] },
  { id: "alba", name: "Bolivarian Alliance for the Americas", short: "ALBA", type: "organization", capTier: 0, founded: "2004-12-14",
    members: "VEN CUB NIC ATG DMA GRD KNA LCA VCT", obligations: ["political_coordination"] },
  { id: "opec", name: "Organization of the Petroleum Exporting Countries", short: "OPEC", type: "organization", capTier: 0, founded: "1960-09-14",
    members: "DZA COG GNQ GAB IRN IRQ KWT LBY NGA SAU ARE VEN", obligations: ["economic_cooperation"] },
  { id: "five_eyes", name: "Five Eyes", short: "Five Eyes", type: "political", capTier: 1, founded: "1946-03-05",
    members: "USA GBR CAN AUS NZL", obligations: ["intelligence_sharing"] },
  { id: "aukus", name: "AUKUS", short: "AUKUS", type: "defense", capTier: 1, founded: "2021-09-15",
    members: "AUS GBR USA", obligations: ["military_coordination"] },
  { id: "anzus", name: "ANZUS Treaty", short: "ANZUS", type: "defense", capTier: 1, founded: "1952-04-29",
    members: "AUS NZL USA", obligations: ["mutual_defense"] },
  { id: "us_jpn", name: "US–Japan Security Treaty", short: "US–Japan", type: "defense", capTier: 1, founded: "1960-06-23",
    members: "USA JPN", obligations: ["mutual_defense"] },
  { id: "us_kor", name: "US–ROK Mutual Defense Treaty", short: "US–ROK", type: "defense", capTier: 1, founded: "1953-10-01",
    members: "USA KOR", obligations: ["mutual_defense"] },
  { id: "us_phl", name: "US–Philippines Mutual Defense Treaty", short: "US–PHL", type: "defense", capTier: 1, founded: "1951-08-30",
    members: "USA PHL", obligations: ["mutual_defense"] },
  { id: "cofa", name: "Compacts of Free Association", short: "COFA", type: "defense", capTier: 1, founded: "1986-11-03",
    members: "USA FSM MHL PLW", hub: "USA", obligations: ["mutual_defense", "economic_cooperation"] },
  { id: "us_mnna", name: "US Major Non-NATO Ally designation", short: "MNNA", type: "political", capTier: 1, founded: "1989-01-01",
    members: "USA ARG AUS BHR BRA COL EGY ISR JPN JOR KEN KWT MAR NZL PAK PHL QAT KOR THA TUN TWN", hub: "USA",
    obligations: ["military_coordination"] },
  { id: "cn_prk", name: "Sino-North Korean Mutual Aid and Cooperation Treaty", short: "CN–DPRK", type: "defense", capTier: 1, founded: "1961-07-11",
    members: "CHN PRK", obligations: ["mutual_defense"] },
  { id: "ru_prk", name: "Russia–DPRK Comprehensive Strategic Partnership", short: "RU–DPRK", type: "defense", capTier: 1, founded: "2024-06-19",
    members: "RUS PRK", obligations: ["mutual_defense"] },
  { id: "cn_ru", name: "Sino-Russian Treaty of Good-Neighborliness", short: "CN–RU", type: "political", capTier: 1, founded: "2001-07-16",
    members: "CHN RUS", obligations: ["political_coordination"] },
  { id: "sa_pak", name: "Saudi–Pakistan Strategic Mutual Defense Agreement", short: "SA–PAK", type: "defense", capTier: 1, founded: "2025-09-17",
    members: "SAU PAK", obligations: ["mutual_defense"] },
  { id: "tr_aze", name: "Shusha Declaration (Türkiye–Azerbaijan)", short: "Shusha", type: "defense", capTier: 1, founded: "2021-06-15",
    members: "TUR AZE", obligations: ["mutual_defense"] },
  { id: "in_btn", name: "India–Bhutan Friendship Treaty", short: "IN–BT", type: "political", capTier: 1, founded: "2007-02-08",
    members: "IND BTN", obligations: ["political_coordination"] },
];

/** Sanktioner vid start: avsändare → mål (förenklat). */
const WEST_SANCTIONERS = `USA GBR CAN JPN AUS NZL CHE NOR ${EU}`;
export const SANCTIONS: [string, string][] = [
  ...list(WEST_SANCTIONERS).flatMap((s) => [[s, "RUS"], [s, "BLR"], [s, "PRK"]] as [string, string][]),
  ...list(`USA GBR CAN ${EU}`).map((s) => [s, "IRN"] as [string, string]),
  ["USA", "CUB"], ["USA", "VEN"], ["USA", "NIC"],
  ...list("RUS").flatMap((s) => list(`USA GBR CAN JPN AUS ${EU}`).map((t) => [s, t] as [string, string])),
];

/** Pågående krig vid start. */
export const WARS = [
  { id: "war_ru_ua", name: "Russo-Ukrainian War", attackers: ["RUS"], defenders: ["UKR"], started: "2022-02-24", intensity: 80 },
];

/**
 * Riktade relationsjusteringar: "A B a→b b→a". Sätter värdet direkt (efter regelbaserad generering).
 * Grundas på kända allianser, konflikter och diplomatiska förhållanden kring 2025.
 */
export const RELATION_OVERRIDES = table(`
USA RUS 18 15; USA CHN 28 25; USA IRN 6 4; USA PRK 5 3; USA CUB 18 12; USA VEN 12 10; USA NIC 25 18;
USA ISR 85 88; USA GBR 85 84; USA CAN 72 62; USA MEX 55 52; USA JPN 82 84; USA KOR 80 82; USA TWN 72 85;
USA UKR 62 68; USA IND 58 56; USA SAU 66 64; USA DNK 62 56; USA FRA 74 70; USA DEU 76 74; USA POL 82 86;
USA ZAF 35 40; USA BRA 45 42; USA PAK 45 45; USA AFG 15 18; USA SYR 40 50; USA COL 42 45; USA EGY 60 58;
USA TUR 58 50; USA VNM 52 55; USA PHL 74 76; USA AUS 82 82; USA ARG 72 80; USA QAT 65 66; USA ARE 64 66;
CHN RUS 78 76; CHN PRK 66 72; CHN PAK 68 68; CHN IND 32 30; CHN JPN 30 28; CHN TWN 8 15; CHN KOR 45 42;
CHN VNM 50 45; CHN PHL 25 22; CHN AUS 40 35; CHN KHM 68 69; CHN LAO 66 68; CHN MMR 58 55; CHN IRN 62 66;
CHN ZAF 60 62; CHN BRA 60 58; CHN SRB 64 66; CHN HUN 60 64; CHN LTU 22 20; CHN CZE 38 35; CHN GBR 38 35;
CHN DEU 48 45; CHN FRA 46 44; CHN SAU 58 60; CHN ARE 60 62; CHN EGY 58 60; CHN MNG 55 50; CHN KAZ 60 58;
RUS UKR 3 2; RUS BLR 88 85; RUS PRK 72 75; RUS IRN 66 64; RUS POL 10 8; RUS LTU 8 6; RUS LVA 8 7;
RUS EST 8 6; RUS FIN 15 12; RUS SWE 15 12; RUS GBR 12 10; RUS DEU 22 20; RUS FRA 20 18; RUS GEO 30 25;
RUS MDA 25 22; RUS ARM 45 38; RUS AZE 40 35; RUS KAZ 66 62; RUS TUR 50 48; RUS IND 66 64; RUS SRB 62 66;
RUS HUN 45 50; RUS SYR 45 30; RUS VEN 66 69; RUS CUB 64 68; RUS NIC 60 65; RUS CAF 64 68; RUS MLI 66 69;
RUS BFA 64 66; RUS NER 60 62; RUS JPN 20 18; RUS KOR 30 25; RUS ISR 42 38; RUS SAU 55 54; RUS ARE 60 58;
RUS EGY 56 56; RUS DZA 64 62; RUS ZAF 58 60; RUS BRA 52 50; RUS CAN 12 10; RUS USA 15 18;
ISR IRN 2 2; ISR PSE 5 4; ISR LBN 8 6; ISR SYR 22 20; ISR TUR 18 15; ISR EGY 45 42; ISR JOR 40 30;
ISR ARE 52 46; ISR BHR 48 44; ISR MAR 50 45; ISR SAU 32 25; ISR QAT 25 20; ISR YEM 5 5; ISR ZAF 25 20;
IRN SAU 38 36; IRN ARE 40 38; IRN IRQ 66 60; IRN SYR 25 15; IRN LBN 55 50; IRN AFG 40 38; IRN PAK 45 45;
IRN YEM 25 22; IRN AZE 35 30; IRN GBR 15 12; SAU QAT 60 60; SAU ARE 66 66; SAU YEM 48 50;
TUR SYR 66 69; TUR GRC 45 40; TUR CYP 15 10; TUR ARM 30 25; TUR AZE 85 88; ARM AZE 28 26;
EGY ETH 25 22; EGY SDN 60 58; ETH ERI 22 18; DZA MAR 12 14; SDN ARE 25 20; SDN SSD 40 40; COD RWA 12 15;
SOM ETH 40 38; IND PAK 10 10; IND BGD 45 40; IND NPL 60 58; IND LKA 62 60; IND AFG 35 40; IND MDV 50 48;
IND BTN 82 85; IND JPN 68 66; IND ISR 66 66; IND FRA 68 66; IND CAN 30 28; JPN KOR 58 55; JPN PRK 5 5;
KOR PRK 12 6; JPN AUS 68 68; PAK AFG 25 22; PAK BGD 50 52; THA KHM 25 22; VEN GUY 15 10; VEN COL 40 40;
CUB VEN 68 68; ARG GBR 35 40; BRA ARG 50 48; SRB UNK 5 8; GRC MKD 55 52; HUN UKR 30 32; POL UKR 66 68;
GBR FRA 72 70; FRA DEU 88 88; DEU POL 74 72; SWE FIN 92 92; NOR SWE 88 88; DNK SWE 90 90; DNK NOR 88 88;
FIN EST 88 88; UKR MDA 66 66; GBR IRL 70 68; ESP GBR 62 60; GBR UKR 72 80; FRA UKR 70 76; DEU UKR 72 78
`).map(([a, b, ab, ba]) => ({ a, b, ab: Number(ab), ba: Number(ba) }));
