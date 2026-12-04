# Status

## Testat och fungerar (0.2)
- 40 enhetstester (motor, krig, provinser, självständighet, beslut, migrering, tolerant rådgivare) gröna; typkontroll ren; bygge OK.
- Webbläsartest på 1280 px och 390 px, även under undersökväg som förhandsvisningen: nytt spel → Sverige → sanktioner →
  allianssförslag → fritext med stavfel ("Improv our relationship with Canda") → krigsförklaring mot Ryssland →
  stora nyheter och beslut stängs → krigsläge visas → nyheter → omladdning → Fortsätt.
- Balansrapport (`pnpm sim:report`): krig rör sig över månader, inte dagar; Rysslands–Ukrainas krig slutar oftast i
  vapenvila inom 1–2 år; några nya krig och stora händelser per decennium.

## Inte testat / saknas
- Riktig AI-leverantör (bara gränssnitt + lokal rådgivare).
- Förhandsvisningen är testad lokalt under undersökväg, inte inne i claude.ai-visaren.
- Balansen bygger på stickprov; mer speltestning behövs. Provinsernas värde är en grov uppskattning (yta + städer).
