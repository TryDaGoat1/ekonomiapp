# 0003 – Arméer på kartan

**Beslut:** Varje land får arméer (`WorldState.armies`) som står i en provins vid en stad och flyttas längs
provinsernas grannskap (sjövägen som reserv). Schema 3; `migrate` skapar arméer i gamla sparfiler.

**Varför:** Spelaren bad om levande krig med arméer ("Army 1, 2, 3") som syns som flaggor, kan döpas om och
flyttas med fritext ("move army 1 closer to the Russian border").

**Hur:**
- Städer kommer från Natural Earth 50m (`scripts/build-cities.mjs` → `src/data/generated/cities.json`, ~920 städer
  över 150 000 invånare eller huvudstäder). Inga nya beroenden.
- Startarméer placeras deterministiskt: huvudstaden först, sedan största städerna. Antal efter militär styrka (1–7).
  Truppmål efter befolkning, beredskap och styrka; i krig mobiliseras mer (försvararen mest).
- Strid: anfallande armé mot garnison + fientliga arméer i och intill provinsen; utfall efter styrka^1,5, försörjning
  (omringade framstötar försvagas) och förskansning. Den abstrakta frontmodellen finns kvar men viktas av arméer.
- Datorstyrda arméer och spelarens arméer under "generalstab" flyttas till fronten och anfaller när läget är gynnsamt.
- Spelarens arméer styrs direkt som standard. Ordrar via rådgivaren, arméfönstret eller krigsfliken – alltid som
  validerade motoråtgärder (`army_move`, `army_order`, `army_recruit`, `army_merge`, `army_split`, `army_disband`).

**Begränsningar:** Ingen logistik eller flotta som egna enheter; sjötransport tar 8 dagar per överfart.
Balansen bygger på stickprov (5–10 års simuleringar).
