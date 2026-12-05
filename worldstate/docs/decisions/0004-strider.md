# 0004 – Slag, dolda värden och hjälpförfrågningar

**Beslut:** Strider avgörs i utdragna slag (`src/engine/combat.ts`) i stället för en daglig slumpchans.
Hjälp och arméinsyn begärs med motoråtgärderna `request_aid` och `request_intel` (`src/engine/aid.ts`).

**Varför:** Spelaren ville kunna ta tillbaka ockuperad mark genom att gå dit och låta trupperna strida tills
någon vinner, med många faktorer bakom (moral, skicklighet, antal, rikedom, hur länge man krigat, anfall/försvar)
utan att spelet blir svårt. Rådgivaren skulle också förstå "Ask the EU for military help".

**Hur:**
- Armé: nya valfria fält `training`, `cmd`, `fatigue`, `aid`, `battle`; världen `garrisons`, `aidAsked`.
  `migrate` fyller i dolda värden (deterministiskt från armé-id, ingen slump förbrukas).
- Stridsvärde = soldater × utbildning × erfarenhet × moral × trötthet × försörjning × befäl × utrustning.
  Försvar ×1,3 och mer med förskansning, stad och hemmaplan. Daglig förlust ~0,4 % × styrkekvot^0,75;
  moral sjunker med förlusterna. Bruten sida (moral < 22) retirerar; anfallaren tar provinsen när inga
  försvarare och ingen garnison finns kvar.
- Stridsduglighet per land är en spelvärdestabell (`TROOP_SKILL`), inte officiell statistik.
- Hjälpvilja: relation + avtal − närhet till fienden − fruktan för fienden − nyligen tillfrågad. Samma funktion
  används av rådgivaren (förhandsbesked) och motorn (utfall), så svaret stämmer.
- Gränssnittet visar bara ord (skick, försörjning, läge), aldrig de dolda siffrorna.

**Begränsningar:** Balansen bygger på stickprov. Ingen terräng utöver städer. Länder som skickar trupper går med
i hela kriget.
