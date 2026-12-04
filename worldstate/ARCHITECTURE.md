# Arkitektur

Next.js 15 (App Router, statisk export) · React 19 · TypeScript strict · Tailwind v4 ·
Zustand · Zod · MapLibre GL (globprojektion) · Vitest · Playwright (e2e).

```
src/engine/   ren spelmotor, inga UI-beroenden (types, stats, relations, relationGen,
              scenario, actions, interest, negotiations, economy, events, simulation, rng, date)
src/ai/       leverantörsoberoende AI-lager: entities → context → provider.decide → Zod → applyAll
src/ai/mock/  lokal regelbaserad rådgivare (ingen nätverkstrafik)
src/storage/  SaveStorage-gränssnitt (localStorage), serialisering, migrering
src/store/    Zustand-store (spelstatus, tid, UI-tillstånd)
src/map/      MapLibre-vy, kartlägen, geodata-laddning
src/components/ skärmar och paneler; src/ui/ grundkomponenter
src/data/     kurerad data + genererade JSON-filer (scripts/build-data.mjs)
src/i18n/     strängar (engelska)
```

## Dataflöde för en order
1. `findCountries`/`findTreaties` hittar entiteter. 2. `buildContext` gör ett kompakt
sammandrag. 3. `provider.decide` returnerar `DecisionResponse`. 4. Zod validerar.
5. `applyAll` verkställer `EngineAction`s; `startNegotiation` öppnar samtal.
6. Resultatet loggas i chatten. AI:n kan aldrig skriva direkt i världen.

## Riktig AI-leverantör (ej implementerad)
Ska köras i en serverrutt (nyckel bara på servern) som returnerar samma `DecisionResponse`.
Statisk export har ingen server, så det kräver Vercel-funktioner – beslut tas med Trygve.

## Simulering
`advanceDay` kör schemalagda händelser, dagliga världshändelser, förhandlingar och
månatlig ekonomi/relationsdrift. All slump via seedad mulberry32 i `WorldState`.

## Karta
Natural Earth 1:50m → 242 territorier med ägare; gränser lagras per par så interna gränser
döljs vid sammanslagning. Etikettglyfer ligger som base64-JSON (`wsglyph://`-protokoll)
eftersom artefaktvärden inte serverar `.pbf`.
