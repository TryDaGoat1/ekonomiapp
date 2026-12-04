# WORLDSTATE

Realistisk geopolitisk strategisimulator i webbläsaren. Välj ett av 197 länder, ge order
i fritext till din rådgivare och se världen reagera. Version 0.1 – spelbar prototyp.

## Kom igång
```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # motor-, AI- och sparfilstester
pnpm build        # statisk export till out/
```

## Spela
- **Ny spel** → välj land → skriv order i rådgivarpanelen, t.ex.
  `Impose sanctions on Venezuela`, `Propose a defence alliance with Japan`, `Brief me on China`.
- Mellanslag pausar, `1`–`4` byter hastighet. Kartlägen nere till vänster.
- Farliga beslut (krig, union) kräver `/confirm …`. Motbud besvaras i fliken *Talks*.
- Autosparning sker lokalt i webbläsaren; manuell sparning via menyn.

## Publicering (Vercel, gratisnivå)
1. Importera repot i Vercel. 2. *Root Directory* = `worldstate`. 3. Framework: Next.js – inga
miljövariabler behövs (spelet kör den lokala mock-AI:n). Kostar inget på Hobby-nivån.

Data: Natural Earth (public domain), mledoze/countries (ODbL), flag-icons (MIT),
Open Sans-glyfer (Apache 2.0). Nyheter och händelser i spelet är simulerade.
