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

## Provinser, krig, rörelser, beslut
- `engine/provinces.ts` statisk provinsdata + ägande/ockupation (`provinceOwner`, `occupied`).
- `engine/war.ts` daglig krigsrunda, kapitulation, fred (`endWar`), eliminering av stater.
- `engine/separatism.ts` självständighetsrörelser och `declareIndependence` (nya länder läggs till i relationsmatrisen).
- `engine/dilemmas.ts` beslutssituationer; valen är vanliga motoråtgärder (`/choose id n`).
- `engine/armies.ts` arméer: placering vid städer, vägval (BFS över provinsgrannar), strid, reträtt, förstärkning, generalstab.
- `engine/ops.ts` spioneri, fredsförslag, arméorder, flyganfall, nya självständighetsrörelser (`customMovements`).
- `ai/memory.ts` samtalsminne (länder och ton i senaste meddelanden); `ai/mock/military.ts` militära order.
  Gränssnittet skickar direkta order som `/act {json}` (bara spelarens egna, vitlistade åtgärder).
- `engine/alliances.ts` omröstningar (`alliance_vote`, `vote_cast`, `processVotes`), AI-allianser, ultimatum, erbjudanden.
  Rådgivaren returnerar `open: "alliances"` för att byta flik; kommandon `/vote`, `/vote-propose`, `/alliance-create`.
- `ai/normalize.ts` stavfelsrättning, svenska → engelska, vardagliga fraser → kanoniska order.

## Karta
Natural Earth 1:10m admin 1 → ~3 150 provinser (`scripts/build-provinces.mjs`); gränser lagras per provinspar
och kust. Färger, ockupation (streckning), nationsgränser och frontlinjer sätts med MapLibre feature-state så att
bara ändrade provinser ritas om. Etikettglyfer ligger som base64-JSON (`wsglyph://`-protokoll)
eftersom artefaktvärden inte serverar `.pbf`.
