import {
  addDays,
  addMonths,
  kr,
  type Account,
  type BookedTransaction,
  type GoalInput,
  type LocalDate,
  type PlannedItem,
} from "@/lib/finance";

/**
 * Fiktiv exempeldata. Används tills databasen är kopplad och i designsidan.
 * Deterministisk (samma utdata för samma datum) och relativ till idag.
 * Innehåller aldrig verkliga uppgifter.
 */

export interface DemoTransaction extends BookedTransaction {
  id: string;
  merchant: string;
  category: string;
  necessity: "necessary" | "optional" | "unclassified";
}

export interface DemoGoal extends GoalInput {
  id: string;
  name: string;
}

export interface DemoPlanned extends PlannedItem {
  id: string;
  title: string;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dayOfMonth = (d: LocalDate) => Number(d.slice(8, 10));
const weekday = (d: LocalDate) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = söndag

export function demoData(today: LocalDate) {
  const start = addMonths(today, -13);
  const random = rng(42);
  const accounts: Account[] = [
    { id: "lon", kind: "everyday", openingBalance: kr(6200), openingDate: start },
    { id: "spar", kind: "savings", openingBalance: kr(31000), openingDate: start },
  ];
  const txs: DemoTransaction[] = [];
  let n = 0;
  const add = (
    date: LocalDate,
    amount: number,
    merchant: string,
    category: string,
    necessity: DemoTransaction["necessity"],
    accountId = "lon",
  ) => {
    txs.push({ id: `t${n++}`, accountId, amount: kr(amount), date, status: "booked", merchant, category, necessity });
  };

  for (let d = addDays(start, 1); d <= today; d = addDays(d, 1)) {
    const dom = dayOfMonth(d);
    const wd = weekday(d);
    if (dom === 25) add(d, 24500, "Arbetsgivaren AB", "Lön", "necessary");
    if (dom === 1) add(d, -8900, "Bostadsbolaget", "Boende", "necessary");
    if (dom === 5) add(d, -129, "Musiktjänst", "Abonnemang", "optional");
    if (dom === 12) add(d, d >= addMonths(today, -4) ? -179 : -149, "Streamingtjänst", "Abonnemang", "optional");
    if (dom === 27) add(d, -399, "Gymmet", "Hälsa", "optional");
    if (dom === 15) add(d, -450, "Försäkringsbolaget", "Försäkring", "necessary");
    if (dom === 28) add(d, -620, "Elbolaget", "Boende", "necessary");
    if (dom === 26) {
      add(d, -3000, "Överföring till sparkonto", "Överföring", "necessary");
      add(d, 3000, "Överföring från lönekonto", "Överföring", "necessary", "spar");
    }
    if ([1, 3, 5].includes(wd)) add(d, -75, "Kaffebaren", "Café", "optional");
    if (random() < 0.5) add(d, -Math.round(150 + random() * 600), random() < 0.6 ? "Matbutiken" : "Stormarknaden", "Mat", "necessary");
    if (random() < 0.12) add(d, -Math.round(150 + random() * 900), "Restaurang", "Nöje", "optional");
    if (random() < 0.07) add(d, -Math.round(40 + random() * 160), "Kiosken", "Småköp", "unclassified");
    if (random() < 0.05) add(d, -Math.round(200 + random() * 1300), "Webbutik", "Kläder", "optional");
    if (random() < 0.09) add(d, -Math.round(30 + random() * 60), "Kollektivtrafik", "Transport", "necessary");
  }

  const next = (dom: number) => {
    let d = today;
    while (dayOfMonth(d) !== dom || d === today) d = addDays(d, 1);
    return d;
  };

  const planned: DemoPlanned[] = [
    { id: "p1", title: "Försäkring", date: next(15), amount: kr(-450), status: "planned" },
    { id: "p2", title: "Streamingtjänst", date: next(12), amount: kr(-179), status: "planned" },
    { id: "p3", title: "Musiktjänst", date: next(5), amount: kr(-129), status: "planned" },
    { id: "p4", title: "Lön", date: next(25), amount: kr(24500), status: "planned" },
    { id: "p5", title: "Gymmet", date: next(27), amount: kr(-399), status: "planned" },
    { id: "p6", title: "Elräkning", date: next(28), amount: kr(-620), status: "planned" },
    { id: "p7", title: "Present till syster", date: addDays(today, 9), amount: kr(-600), status: "planned" },
  ].sort((a, b) => a.date.localeCompare(b.date)) as DemoPlanned[];

  const goals: DemoGoal[] = [
    {
      id: "g1",
      name: "Ny laptop",
      target: kr(15000),
      saved: kr(4500),
      targetDate: addMonths(today, 7),
      monthlyPlan: kr(1500),
      planStart: { date: addMonths(today, -1), saved: kr(3000) },
    },
    { id: "g2", name: "Resa till Japan", target: kr(30000), saved: kr(8200), monthlyPlan: kr(1000) },
    {
      id: "g3",
      name: "Vinterjacka",
      target: kr(3200),
      saved: kr(900),
      targetDate: addMonths(today, 1),
      monthlyPlan: kr(800),
    },
  ];

  return { accounts, transactions: txs, planned, goals, buffer: kr(5000), start };
}
