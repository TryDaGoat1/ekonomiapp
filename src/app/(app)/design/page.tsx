import { Page, PageHeader } from "@/components/shell/PageHeader";
import { Amount, Badge, Button, Field, Meter, Panel } from "@/components/ui";
import { kr } from "@/lib/finance";

export const metadata = { title: "Designsystem" };

const COLORS = [
  ["bg", "Bakgrund"],
  ["surface", "Yta"],
  ["surface-2", "Yta 2"],
  ["line", "Linje"],
  ["ink", "Text"],
  ["ink-2", "Text 2"],
  ["ink-3", "Text 3"],
  ["accent", "Fjord, accent"],
  ["reserved", "Skiffer, reserverat"],
  ["forecast", "Prognos"],
  ["warning", "Varning"],
  ["critical", "Kritisk"],
] as const;

const TYPE = [
  ["text-display font-medium", "40 · Huvudsaldo"],
  ["text-xl font-medium tracking-tight", "28 · Stora siffror"],
  ["text-lg font-semibold tracking-tight", "20 · Sidrubrik"],
  ["text-base", "16 · Brödtext"],
  ["text-sm", "14 · Listor och etiketter"],
  ["text-xs", "12 · Metadata och axlar"],
] as const;

/** Levande referens för designsystemet. Allt här ska spegla docs/design.md. */
export default function DesignPage() {
  return (
    <Page>
      <PageHeader title="Designsystem" meta="Bläck och papper. En accentfärg, tunna linjer, siffrorna i centrum." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Tre sätt att rita pengar" className="lg:col-span-2">
          <div className="grid gap-6 sm:grid-cols-3">
            <div>
              <p className="text-sm text-ink-2">Verkliga pengar</p>
              <Amount value={kr(58826)} size="xl" />
              <div className="mt-3 h-2 rounded-full bg-accent" />
            </div>
            <div>
              <p className="text-sm text-ink-2">Reserverat för sparmål</p>
              <Amount value={kr(13600)} size="xl" tone="reserved" />
              <div className="pattern-reserved mt-3 h-2 rounded-full" />
            </div>
            <div>
              <p className="text-sm text-ink-2">Prognos, uppskattning</p>
              <Amount value={kr(52300)} size="xl" tone="forecast" />
              <div className="mt-3 h-2 rounded-full border border-dashed border-forecast" />
            </div>
          </div>
        </Panel>

        <Panel title="Färger">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {COLORS.map(([token, label]) => (
              <li key={token} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="h-8 w-8 shrink-0 rounded-sm border border-line"
                  style={{ background: `var(--c-${token})` }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{label}</span>
                  <span className="block font-mono text-xs text-ink-3">{token}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Typografi">
          <ul className="flex flex-col gap-3">
            {TYPE.map(([cls, label]) => (
              <li key={label} className="flex items-baseline justify-between gap-4 border-b border-line pb-3 last:border-0">
                <span className={`${cls} tabular-nums text-ink`}>12 480</span>
                <span className="text-xs text-ink-3">{label}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Belopp">
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-2">Utgift</dt><dd><Amount value={kr(-75)} /></dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">Inkomst</dt><dd><Amount value={kr(24500)} tone="signed" /></dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">Med öre</dt><dd><Amount value={123450} /></dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">Stort</dt><dd><Amount value={1248050} size="display" /></dd></div>
          </dl>
        </Panel>

        <Panel title="Knappar och fält">
          <div className="flex flex-wrap gap-2">
            <Button>Spara</Button>
            <Button variant="secondary">Avbryt</Button>
            <Button variant="ghost">Mer</Button>
            <Button variant="danger">Ta bort</Button>
            <Button size="sm" variant="secondary">Liten</Button>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Belopp" placeholder="0,00" inputMode="decimal" />
            <Field label="Butik" defaultValue="Kaffebaren" error="Exempel på felmeddelande" />
          </div>
        </Panel>

        <Panel title="Status och förlopp" className="lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            <Badge>Neutral</Badge>
            <Badge tone="accent">I fas</Badge>
            <Badge tone="reserved">Reserverat</Badge>
            <Badge tone="forecast">Uppskattning</Badge>
            <Badge tone="warning">Efter plan</Badge>
            <Badge tone="critical">Under buffert</Badge>
          </div>
          <div className="mt-5 grid gap-5 sm:grid-cols-3">
            <Meter value={0.3} marker={0.42} tone="reserved" label="Sparmål" />
            <Meter value={0.86} tone="warning" label="Budget nära taket" />
            <Meter value={1} tone="critical" label="Budget överskriden" />
          </div>
        </Panel>
      </div>
    </Page>
  );
}
