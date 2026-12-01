# Ekonomiapp – instruktioner för Claude

Privat ekonomiapp för en till några få inbjudna användare. Seriöst verktyg:
ingen spelifiering (inga levels, streaks, achievements eller belöningar).
Användaren skriver svenska; gränssnitt, kommentarer och dokumentation är på svenska.

Plan och beslut: se `docs/decisions/` och planen "Ekonomiapp – analys och plan".

## Stack
Next.js 15 (App Router) · TypeScript strict · Tailwind v4 med tokens · Supabase
(Postgres, Auth, RLS) · Vercel · Recharts · Zod · Vitest

## Struktur
- `src/app/(app)/`       inloggade sidor (Översikt, Transaktioner, Planera, Framtid, Insikter, Inställningar, Design)
- `src/app/login/`       inloggning med engångskod (endast inbjudna)
- `src/components/ui/`   designsystemets grundkomponenter, enda stället med stilbeslut
- `src/components/`      sammansatta komponenter per område (`charts/`, `shell/`)
- `src/lib/finance/`     ren ekonomisk logik, inga beroenden till UI eller databas
- `src/lib/supabase/`    Supabase-klienter och miljövariabler
- `src/lib/demo/`        fiktiv exempeldata (deterministisk)
- `supabase/migrations/` versionerade migreringar; `supabase/tests/` RLS-tester
- `docs/decisions/`      ett kort beslutsdokument per större beslut; `docs/design.md` designregler

## Ekonomiska regler (får aldrig brytas)
- Belopp är heltal i öre (`bigint` / `number`). Aldrig flyttal för pengar. Använd `parseAmount`, `formatSek`, `<Amount>`.
- Faktiskt saldo = bokförda, ej ersatta transaktioner eller bankens rapporterade saldo. Inget annat.
- Planerat, reserverat och prognos lagras separat och påverkar aldrig faktiskt saldo.
- Överföringar mellan egna konton (samma `transfer_group`) är varken inkomst eller utgift.
- Dagar och månader räknas i Europe/Stockholm (`toLocalDate`), lagring i UTC.
- Ny beräkning i `lib/finance` får tester innan den används.

## Säkerhet
- RLS på varje tabell. Ny tabell = policy + test i `supabase/tests/rls.sql` i samma ändring.
- Ägarskap säkras även med sammansatta främmande nycklar `(id, owner_id)`.
- Tjänstenyckeln bara i serverkod som kräver det, aldrig i klientkod eller `NEXT_PUBLIC_*`.
- Inga hemligheter i repot. Inga riktiga ekonomiuppgifter i utveckling eller tester.
- Ingen ekonomidata till externa AI- eller analystjänster.
- Ingen öppen registrering: `enable_signup = false`, `shouldCreateUser: false`.

## Designsystem (detaljer i docs/design.md)
- Bara tokens från `src/app/globals.css` (t.ex. `bg-surface`, `text-ink-2`, `border-line`). Ingen hex i komponenter.
- En accentfärg (Fjord). Skiffer = reserverat. Streckat grått = prognos. Rött bara för verkliga varningar.
- Radie 6 px (`rounded-sm`) och 10 px (`rounded-md`), 1 px linjer, inga skuggor utom överlägg, inga gradienter, inga emojis.
- Animationer 120–200 ms och bara funktionella.
- Belopp alltid via `<Amount>`. Varje vy kontrolleras i 390 px och 1280 px, ljust och mörkt.

## Arbetssätt
- Ändra inte fungerande funktioner utan anledning.
- Fråga Trygve innan beslut som påverkar arkitektur, datamodell eller design.
- Nytt beroende kräver motivering i `docs/decisions/`.
- Läs bara de filer som behövs. Börja här och i `docs/decisions/`.

## Kommandon
- `pnpm dev` – utvecklingsserver (demoläge utan `.env.local`)
- `pnpm test` – ekonomiska beräkningar (Vitest)
- `pnpm test:rls` – migreringar + behörighetstester mot tillfällig Postgres (kör inte som root)
- `pnpm typecheck`, `pnpm lint`, `pnpm build`
- `pnpm db:start`, `pnpm db:reset`, `pnpm db:types` – lokal Supabase (kräver Docker)
