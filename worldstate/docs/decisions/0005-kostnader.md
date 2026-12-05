# 0005 – Kostnader, bekräftelser och pauser

**Beslut:** Militära beslut (ny armé, flyganfall, spionage, mobilisering, fredsbud) har kostnader som växer vid
upprepning och visas i en bekräftelseruta före beslutet. Spelet pausar bara vid avgörande händelser för spelaren.

**Varför:** Spelaren kunde skapa obegränsat med arméer och spamma flyganfall, och spelet pausade vid varje strid.

**Hur:**
- `src/engine/costs.ts` räknar fram villkoren (`recruitTerms`, `strikeTerms` …) och texterna (`recruitView` …).
  Samma funktioner används av motorn (`ops.ts`) och av gränssnittet/rådgivaren, så visade följder är sanna.
- Användning lagras i `WorldState.usage` ("land:typ[:mål]" → datum); `migrate` sätter tomt objekt.
- Ny motoråtgärd `mobilize` ersätter rådgivarens fasta statistikändringar.
- Rådgivaren svarar med `confirm` och visar följderna; `/confirm` genomför.
- Paus: bara stora nyheter där spelaren är inblandad (krig mot oss, huvudstaden faller, kapitulation).
  Beslutssituationer visas i en ruta utan bakgrund.

**Begränsningar:** Kostnadernas storlek är spelvärden, uppskattade och balanserade med stickprov.
