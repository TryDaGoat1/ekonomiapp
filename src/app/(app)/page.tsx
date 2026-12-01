import { BalanceChart, type ChartPoint } from "@/components/charts/BalanceChart";
import { Page, PageHeader } from "@/components/shell/PageHeader";
import { Amount, Badge, Meter, Panel } from "@/components/ui";
import { demoData } from "@/lib/demo/data";
import {
  addDays,
  balanceSeries,
  habitCost,
  monthKey,
  overview,
  planGoal,
  simpleForecast,
  sum,
  toLocalDate,
  typicalDailySpend,
  type GoalStatus,
} from "@/lib/finance";

export const dynamic = "force-dynamic";

const fmtDay = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtLong = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const fmtMonth = new Intl.DateTimeFormat("sv-SE", { month: "long", timeZone: "UTC" });
const d = (s: string) => new Date(`${s}T12:00:00Z`);

const FIXED = new Set(["Lön", "Boende", "Abonnemang", "Hälsa", "Försäkring", "Överföring"]);

const STATUS: Record<GoalStatus, { label: string; tone: "accent" | "warning" | "neutral" | "critical" }> = {
  done: { label: "Klart", tone: "accent" },
  on_track: { label: "I fas", tone: "accent" },
  behind: { label: "Efter plan", tone: "warning" },
  no_plan: { label: "Ingen plan", tone: "neutral" },
  no_deadline: { label: "Inget slutdatum", tone: "neutral" },
  overdue: { label: "Passerat datum", tone: "critical" },
};

export default function OverviewPage() {
  const today = toLocalDate(new Date());
  const demo = demoData(today);
  const goalPlans = demo.goals.map((g) => ({ goal: g, plan: planGoal(g, today) }));

  const o = overview({
    today,
    accounts: demo.accounts,
    transactions: demo.transactions,
    goalReservations: demo.goals.map((g) => g.saved),
    planned: demo.planned,
    buffer: demo.buffer,
  });

  // Saldo bakåt och en enkel prognos framåt
  const history = balanceSeries(demo.accounts, demo.transactions, demo.start, today);
  const from90 = addDays(today, -90);
  const variableByDay = new Map<string, number>();
  for (const t of demo.transactions) {
    if (t.date < from90 || t.amount > 0 || FIXED.has(t.category)) continue;
    variableByDay.set(t.date, (variableByDay.get(t.date) ?? 0) + t.amount);
  }
  const daily = Array.from({ length: 90 }, (_, i) => variableByDay.get(addDays(from90, i)) ?? 0);
  const forecast = simpleForecast(o.actual, demo.planned, typicalDailySpend(daily), today, 30);
  const points: ChartPoint[] = [
    ...history.slice(0, -1).map((p) => ({ date: p.date, actual: p.balance })),
    { date: today, actual: o.actual, forecast: o.actual },
    ...forecast.slice(1).map((p) => ({ date: p.date, forecast: p.balance })),
  ];

  // Den här månaden, överföringar räknas inte
  const month = monthKey(today);
  const thisMonth = demo.transactions.filter((t) => monthKey(t.date) === month && t.category !== "Överföring");
  const income = sum(thisMonth.filter((t) => t.amount > 0).map((t) => t.amount));
  const expenses = -sum(thisMonth.filter((t) => t.amount < 0).map((t) => t.amount));

  // En konkret insikt: kaffevanan
  const coffee = demo.transactions.filter((t) => t.merchant === "Kaffebaren" && t.date > addDays(today, -56));
  const perWeek = coffee.length / 8;
  const coffeeCost = habitCost(coffee[0]?.amount ? -coffee[0].amount : 0, perWeek);

  const upcoming = demo.planned.filter((p) => p.date <= addDays(today, 14));

  return (
    <Page>
      <PageHeader
        title="Översikt"
        meta={
          <span className="inline-flex items-center gap-2">
            <span className="first-letter:uppercase">{fmtLong.format(d(today))}</span>
            <Badge>Exempeldata</Badge>
          </span>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <p className="text-sm text-ink-2">
            Fritt att använda till {o.nextIncome ? `lönen ${fmtDay.format(d(o.periodEnd))}` : fmtDay.format(d(o.periodEnd))}
          </p>
          <Amount value={o.freeToSpend} size="display" className="mt-1 block" />
          <p className="mt-2 text-sm text-ink-2">
            Ungefär <Amount value={Math.floor(o.perDay / 100) * 100} size="sm" className="text-ink" /> per dag i {o.daysLeft} dagar
          </p>
        </Panel>

        <Panel className="lg:col-span-2" title="Saldo">
          <BalanceChart points={points} today={today} />
        </Panel>

        <Panel title="Så räknas det" className="lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <dl className="divide-y divide-line text-sm">
            <Row label="Faktiskt saldo" value={<Amount value={o.actual} />} />
            <Row label="Reserverat för sparmål" value={<Amount value={-o.reserved} tone="reserved" />} />
            <Row strong label="Tillgängligt" value={<Amount value={o.available} />} />
            <Row label="Planerat före lön" value={<Amount value={-o.plannedExpensesInPeriod} tone="muted" />} />
            <Row label="Buffert" value={<Amount value={-o.buffer} tone="muted" />} />
            <Row strong label="Fritt att använda" value={<Amount value={o.freeToSpend} />} />
          </dl>
          <p className="mt-4 text-xs text-ink-3">
            Planerade inkomster räknas aldrig in förrän de har kommit. Sparmål är reservationer i appen och flyttar inga
            pengar.
          </p>

          <div className="mt-6 border-t border-line pt-4">
            <h2 className="text-sm font-medium text-ink-2 first-letter:uppercase">{fmtMonth.format(d(today))}</h2>
            <dl className="mt-2 divide-y divide-line text-sm">
              <Row label="Inkomster" value={<Amount value={income} tone="signed" />} />
              <Row label="Utgifter" value={<Amount value={-expenses} />} />
              <Row strong label="Resultat" value={<Amount value={income - expenses} tone="signed" />} />
            </dl>
          </div>
        </Panel>

        <Panel title="Kommande 14 dagar" flush>
          <ul className="divide-y divide-line">
            {upcoming.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">{p.title}</p>
                  <p className="text-xs text-ink-3">{fmtDay.format(d(p.date))}</p>
                </div>
                <Amount value={p.amount} size="sm" tone={p.amount > 0 ? "signed" : "default"} />
              </li>
            ))}
            {upcoming.length === 0 && <li className="px-5 py-4 text-sm text-ink-3">Inget planerat.</li>}
          </ul>
        </Panel>

        <Panel title="Sparmål" flush>
          <ul className="divide-y divide-line">
            {goalPlans.map(({ goal, plan }) => (
              <li key={goal.id} className="px-5 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-sm text-ink">{goal.name}</p>
                  <Badge tone={STATUS[plan.status].tone}>{STATUS[plan.status].label}</Badge>
                </div>
                <Meter
                  className="mt-2.5"
                  tone="reserved"
                  value={goal.saved / goal.target}
                  label={`${goal.name}: sparat av målbelopp`}
                />
                <p className="mt-2 flex justify-between text-xs text-ink-2">
                  <span>
                    <Amount value={goal.saved} size="sm" tone="reserved" className="text-xs" /> av{" "}
                    <Amount value={goal.target} size="sm" className="text-xs" />
                  </span>
                  <span>
                    {plan.requiredPerMonth !== null ? (
                      <>
                        <Amount value={plan.requiredPerMonth} size="sm" className="text-xs" />
                        /mån behövs
                      </>
                    ) : plan.projectedDate ? (
                      <>klart ca {fmtDay.format(d(plan.projectedDate))}</>
                    ) : null}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Insikt">
          <p className="text-base text-ink">
            Du köper kaffe på Kaffebaren ungefär {perWeek.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} gånger i
            veckan.
          </p>
          <p className="mt-2 text-sm text-ink-2">
            Fortsätter vanan motsvarar det <Amount value={coffeeCost.perMonth} size="sm" className="text-ink" /> i månaden
            och <Amount value={coffeeCost.perYear} size="sm" className="text-ink" /> per år.
          </p>
          <div className="mt-4 flex gap-2 text-xs">
            <button type="button" className="rounded-sm border border-line px-2.5 py-1.5 text-ink-2 hover:text-ink">
              Viktigt för mig
            </button>
            <button type="button" className="rounded-sm px-2.5 py-1.5 text-ink-3 hover:text-ink">
              Dölj
            </button>
          </div>
        </Panel>
      </div>
    </Page>
  );
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between py-2.5 ${strong ? "font-medium" : ""}`}>
      <dt className={strong ? "text-ink" : "text-ink-2"}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
