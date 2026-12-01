# 0002 Pengar som heltal i öre

**Beslut:** Alla belopp är heltal i öre: `bigint` i databasen, `number` (säkert heltal) i TypeScript.

**Varför:** Flyttal ger avrundningsfel (0,1 + 0,2). Öre som heltal gör summor exakta.

**Regler:** Tolka inmatning med `parseAmount`, visa med `<Amount>`/`formatSek`. Vid delning
(t.ex. 12 000 kr på 7 månader) används `splitEvenly` så att delarna summerar exakt, eller
avrundning uppåt för "behöver spara per månad". Datum utan tid är `YYYY-MM-DD` i svensk tid.
