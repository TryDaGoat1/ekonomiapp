# 0001 – Beroenden

- **next / react**: samma stack som ekonomiappen; statisk export räcker för v0.1.
- **maplibre-gl**: öppen källkod, WebGL-karta med globprojektion, ingen kartleverantör/nyckel krävs.
- **topojson-client** (+ topojson-server vid bygge): kompakt geodata (~gränser delas mellan länder).
- **zustand**: liten global store utan boilerplate.
- **zod**: validerar AI-svar och åtgärder innan motorn verkställer dem.
- **geist**: typsnitt, självhostat via next/font.
- **flag-icons** (dev): SVG-flaggor kopieras vid databygge.
- **tailwindcss, vitest, typer**: utveckling.
Inga betalda tjänster används.
