# WORLDSTATE – instruktioner för Claude

Geopolitisk strategisimulator i webbläsaren (dator + mobil). Spelaren styr ett land
och ger order i fritext till en rådgivare. **Motorn validerar allt** – AI:n får bara
föreslå strukturerade åtgärder. Spelspråk: engelska (via `src/i18n`). Dokumentation: svenska.

Läs först: `ARCHITECTURE.md`, `GAME_DESIGN.md`, `PROGRESS.md`.

## Regler (bryt aldrig)
- Speldata ändras bara via `applyAction`/`applyAll` i `src/engine/actions.ts` (Zod-validerade).
- AI-leverantörer returnerar `DecisionResponse` (`src/ai/types.ts`); de rör aldrig `WorldState`.
- Relationer 0–100 riktade; tak via avtal (inget avtal ≤69, allians ≤89, djup integration ≤99, 100 nästan omöjligt).
- All slump via `src/engine/rng.ts` (seedad, lagras i världen) – simuleringen ska vara deterministisk.
- Ny landsegenskap = ny post i `STATS` (`src/engine/stats.ts`) + standardvärde; `migrate` fyller gamla sparfiler.
- Nyheter är märkta som simulerade. Inga riktiga personer citeras.
- Inga API-nycklar i klient eller repo. Ingen betald tjänst utan att fråga Trygve.
- Nytt beroende kräver motivering i `docs/decisions/`.
- Påstå aldrig att något fungerar utan test (`pnpm test`, `pnpm e2e`).

## Kommandon
`pnpm dev` · `pnpm test` · `pnpm typecheck` · `pnpm build` · `pnpm e2e` (kräver server, `BASE_URL`)
· `pnpm data:build` (geodata, kräver `data-src/`) · `pnpm build:preview` (statisk förhandsvisning med relativa sökvägar)
