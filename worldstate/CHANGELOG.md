# Ändringslogg

## 0.12.0 – 2026-12-06
- **Siffror som syns.** Varje beslut visar direkt vad det gjorde: små markeringar under toppraden, t.ex.
  "GDP +$1.1 bn → $612 bn", "Arsenal +10", "Approval −2.9" (grönt = bra, rött = dåligt). BNP och stöd syns i
  toppraden även på mellanstora skärmar.
- **Husknappen har två nya flikar.** *Overview*: alla nyckeltal med ändring sedan förra månaden, statskassans flöden
  per år (budgetsaldo, exportintäkter, arméunderhåll utöver budgeten, netto), vad som drar åt olika håll och en
  logg över vad varje beslut ändrade. *Military*: soldater, utrustningsgrad, vapenlager, industrins kapacitet och
  underhåll; köp utrustning från egen industri eller importera; ny armé med två reglage; lista med taktik och
  avveckling. Militärknapparna i landpanelen är borttagna.
- **Utrustning i procent** (0–100 %). 1 enhet utrustar 1 000 soldater. Utrustningen tas ur vapenlagret; det som
  fattas köps av den egna industrin (begränsad kapacitet per år). Utrustningen väger mycket tungt i strid: 15 000
  välutrustade finländare med momentum och erfarenhet slår 120 000 ryssar med nästan ingen utrustning. Utrustning
  slits i strid. Inkallade i krig får utrustning ur lagret; utan lager sjunker graden.
- **Underhåll**: löner och slitage per armé. Försvarsbudgeten täcker det vanliga; resten läggs på skulden varje
  månad. Att avveckla en armé i fredstid sparar pengar, höjer stödet och ger tillbaka utrustningen (det som inte
  förstörts). I krig sänker avveckling stöd och stabilitet. Spelarens arméer växer inte av sig själva i fred.
- **Momentum** (segrar höjer, nederlag sänker) och **anfall från flera håll**: varje extra riktning +20 % (högst
  +50 %) och hårdare tryck på försvararnas moral.
- **Taktiker** per armé: Balanced, All-out assault (slutar inte förrän provinsen är tagen eller armén nästan är
  utslagen), Cautious advance, Blitz (snabb och stark de första dagarna), Siege (långsamt, få förluster, nöter ner
  försvaret), Hold, Fortify (gräver ner sig snabbare) och Elastic defense (ger efter men kostar anfallaren mycket).
- Exportavtal höjer BNP direkt (och sänker den när avtalet upphör eller bryts).

## 0.11.0 – 2026-12-05
- **Arméer kan alltid sättas upp.** Taket på två per år är borta. I stället kostar varje ny armé inom tolv
  månader 35 % mer och väcker mer motstånd: stödet och stabiliteten sjunker mer, grannarna blir oroliga och i
  fredstid sjunker relationen till alla länder. Fler än två på ett år ger en världsnyhet. Arbetskraften kan ta slut.
- **Anpassa armén**: namn, antal soldater och utrustning (gevär och lastbilar, enkel, standard, modern). Valen styr
  priset och hur armén klarar sig i strid. Kostnad och följder visas direkt.
- **Olika förutsättningar per land**: folkrika och fattigare länder (Nigeria, Pakistan, Indien, Ryssland) kan sätta
  upp mycket stora men sämre utrustade arméer och soldaterna kostar lite; rika högteknologiska länder (Sverige,
  Israel, USA) små men moderna. Länder med egen vapenindustri får billigare utrustning. Modern utrustning över den
  egna nivån kräver importerad utrustning ur **vapenlagret**.
- **Handel** (ny knapp i toppraden): sälj olja, gas, spannmål, halvledare, metaller och mineraler, industrivaror
  och militär utrustning. Marknaden visar köpare med behov och ungefärligt pris. Sälj direkt eller förhandla i chatt
  (fri text på svenska eller engelska) och med reglage för volym, pris, längd och betalning. Motbud som i krisrummet;
  efter fyra rundor eller ett orimligt bud bryter köparen.
- **Betalning**: pengar till statskassan eller motprestationer – deras militära utrustning (till vapenlagret),
  teknik, politiskt stöd, hävda sanktioner eller deras råvaror (lägre inflation). Vapen till ett land i krig gör
  dess fiender arga. Avtal löper i 1–10 år, upphör vid krig och sanktioner och kan brytas (kostar förtroende).
- Rådgivaren förstår "Sell oil to India", "Sälj vapen" och öppnar handeln.

## 0.10.0 – 2026-12-05
- **Fredskonferens med gränsdragning på kartan.** Öppnas från krigsfliken, med eller utan medlare (neutrala länder
  med goda relationer till båda sidor). Kartan zoomar in på de provinser som kan förhandlas; spelaren klickar för
  att flytta gränsen (grönt till oss, orange till dem) och markerar demilitariserade zoner (gula ränder). Dessutom
  skadestånd i tre år (−3 till +3 % av BNP) och fångutväxling. Motpartens bedömning visas live med skäl:
  fronten, krigströtthet, förluster, krav bortom fronten, skadestånd, zoner och avvisade rundor. Avvisade förslag
  ger motbud; efter fyra rundor stängs förhandlingen i 45 dagar. Fred ger vapenvila i tre år (fem med zon).
  Arméer kan inte gå genom en demilitariserad zon. Fred utan huvudallierade blir separatfred (kostar förtroende).
- **Koalitionskrig.** Krigsfliken visar varje allierad: trupper, vad de håller, engagemang 0–100 med skäl
  (relation, försvarsavtal, krigströtthet, egen mark ockuperad, för många förfrågningar, vårt stöd). Be en
  allierad anfalla eller försvara en provins genom att klicka på kartan (40 dagar), eller skicka pengar och vapen
  (höjer engagemanget i 90 dagar, kostar enligt statskassan). Allierade med lågt engagemang varnar först och kan
  sedan lämna kriget. Allierades arméer och fiender intill dem syns på kartan.
- **Valrörelse** (demokratier, 90 dagar före valet): välj två teman där regeringen har resultat att visa, håll
  upp till fyra möten (inte där folk protesterar) och svara i en tv-debatt de sista 30 dagarna. En opinionsmätning
  visar chansen och vad som påverkar den. Valet avgörs av den.
- **Protester** kan uppstå av besparingar, priser, korruption, krig eller valfusk. De syns som orange cirklar på
  kartan och växer om de ignoreras; stora protester kostar stabilitet, stöd och tillväxt och kan sprida sig.
  Svar: förhandla, ge efter, polis eller vänta.
- **Historik**: inrikesfönstret (ny knapp i toppraden) visar månadsdiagram över BNP, tillväxt, skuld, finansiellt
  utrymme, stöd, stabilitet, inflation och militär styrka.
- **Andra länders skuldkriser**: datorstyrda länder med tom kassa sparar, får räddningslån av en rik vän eller
  ställer in betalningarna. Är spelaren en rik vän får spelaren frågan om räddningslån.
- **Rådgivaren förstår budget och statskassa** ("How are our public finances?", "Open the budget") och kan öppna
  fredskonferensen.
- **Kort introduktion** i fem steg för nya spelare (kan hoppas över).
- Balans: protester dämpas efter ett halvår och högst tre åt gången.

## 0.9.0 – 2026-12-05
- **Pengar får följder.** Engångskostnader (nya arméer, flyganfall, spionage, mobilisering, bistånd, investeringar,
  krisförhandlingar, krigskostnader) läggs på statsskulden och syns i en **kostnadslogg** och som en kort notis med
  belopp i dollar. Tidigare blev varje engångskostnad av misstag ett permanent årligt underskott.
- **Statskassan** (knappen i toppraden): finansiellt utrymme 0–100 med förklaring (skuld över vad marknaderna tål,
  underskott, nyliga utgifter, krig, inflation). Fyra lägen: god, ansträngd, pressad och tom.
- **Ont om pengar gör allt svårare**: allt kostar 25 %–120 % mer, nya arméer blir upp till 70 % mindre med sämre
  utbildning, moral och utrustning, flyganfall saknar precisionsvapen, mobilisering ger mindre beredskap och
  spioner lyckas sämre. Bekräftelserutan visar det innan man bestämmer sig.
- **Militära beslut kostar förtroende**: en ny armé i fredstid oroar grannarna (relationer −2), flyganfall som
  angripare kostar trovärdighet.
- **Årsbudget**: skatter, välfärd, försvar och investeringar med reglage (procent av BNP). Följderna visas direkt och
  parlamentet röstar; stödet beror på regeringens popularitet, hur smärtsam budgeten är och underskottet. Man kan
  köpa stöd med regionala pengar eller göra det till en förtroendeomröstning (stor förlust om den faller).
  Diktaturer beslutar själva men förlorar stabilitet på impopulära budgetar. En budget per tio månader.
- **Skuldkris**: är kassan tom två månader i rad slutar marknaderna låna ut. Spelaren måste täcka ett
  finansieringsgap inom 150 dagar genom att välja besparingar (moms, välfärd, löner, investeringar, försvar,
  skatt på rika, privatisering, bistånd – var och en med egna följder) och förhandla om räddningslån i chatt med
  rika länder (ränta, reformer, politiskt stöd, marknadstillträde, militärbas). Annars – eller frivilligt –
  betalningsinställelse: skulden skrivs ned 30 % men ekonomin, stödet och trovärdigheten rasar och ingen lånar ut på tre år.
- Krisavtal med pristillägg kostar varje månad så länge kontraktet löper.

## 0.8.0 – 2026-12-05
- **Stora försörjningskriser** (oftast 1–2 per år, högst 3): ett land stoppar exporten (embargo), ett sund stängs
  (Hormuz, Bab el-Mandeb, Suez, Bosporen, Taiwansundet …), missväxt hos spannmålsexportörer eller stopp i
  chipsfabriker. Gäller olja, naturgas, spannmål och halvledare – det landet själv exporterar drabbas inte.
- **Tre vägar** när krisen bryter ut (spelet pausar): rida ut stormen på spotmarknaden (enklast och dyrast –
  följderna visas i siffror), nödlager/industristöd (köper 45–60 dagar) eller **krisrummet**.
- **Krisrummet och kriskartan**: världen blir grå, vi är blå, länder som inte kan leverera röda och möjliga
  leverantörer blågröna och blinkande. Våra försörjningslinjer ritas som sjövägar genom sunden; avklippta linjer
  är röda och streckade. Klicka på ett land för att se dess väg. Lägg om försörjningen i 5-procentssteg: släpp
  avklippta leverantörer, köp mer av villiga (varje land kan bara leverera en viss andel, mindre ju större vi är)
  och förhandla med resten. Pris och månatliga följder uppdateras direkt.
- **Förhandlingar**: ett chattfönster med landet. Skriv fritt på svenska eller engelska (”Ni får 20 % mer betalt
  och ett 5-årigt kontrakt”) eller klicka på förslag: högre pris, kontraktslängd, investeringar, hävda sanktioner,
  politiskt stöd, vapen, spannmål, teknik, förhandlingsrättigheter eller mer volym. Länderna vill olika saker
  (fattiga vill ha pengar, rika långa kontrakt och stöd, sanktionerade att sanktionerna hävs) och svarar med motbud.
  För många nej och de bryter samtalen i 60 dagar. Man kan också förhandla sig undan ett embargo.
- Avtal gäller i flera år; att bryta dem kostar relationer och trovärdighet. Brist ger inflation, lägre tillväxt,
  missnöje och instabilitet varje månad tills behovet är täckt eller krisen är över.

## 0.7.1 – 2026-12-05
- **Mörkare karta igen**: mellan 0.6 och 0.7, närmare det mörka – dämpade landsfärger, mörkblått hav, ljusa etiketter.
- **Arméernas vägar syns alltid**: förflyttning är blå men blir grön om den går över ett blått land (t.ex. vårt eget);
  anfall är rött men blir svart över röda länder. Vägen har en kontrastkant och målet markeras med en ring.
- **Årskrönika**: på nyårsdagen sammanfattar rådgivaren året – nya krig, fredsslut, allianser, de största
  händelserna och hur vårt land utvecklats (BNP, stöd, stabilitet, trovärdighet, plats bland världens ekonomier och
  militärmakter).

## 0.7.0 – 2026-12-05
- **Uteslutning ur allianser**: medlemmarna följer hur vi sköter oss (anfallskrig – värst mot en medlem –,
  nedröstade förslag, misstroende medlemmar, låg trovärdighet, sanktioner mot medlemmar). Ställningen visas i
  Alliansfliken. Vid dålig ställning varnar de först; fortsätter det röstar de om att utesluta oss
  (två tredjedelar). Vi får inte rösta i vår egen sak.
- **Frivilliga omröstningar**: andras förslag dyker inte längre upp i chatten med knappar; de syns i Alliansfliken
  (med en siffra på fliken) och man röstar om man vill.
- **Tidstakt**: 0,5x är nytt; 1x och 2x går långsammare (3,0 / 1,6 / 0,8 s per dag vid 0,5x / 1x / 2x).
- **Stora händelser**: pandemin är borttagen. Nya: historiska försoningar, jättelika handelsavtal, rymdbragder,
  fyndigheter, stormaktstoppmöten, cyberattacker, regeringskriser, flyktingvågor, gränsstrider, vapenaffärer,
  vapenprov och mästerskap, samt globala skeenden (oljechock, finanskris, högkonjunktur, matkris, klimatavtal).
  Nya allianser och nya krig visas som en världsnyhetsruta överst som inte pausar och försvinner av sig själv –
  högst en ruta per 35 speldagar.
- **Mer att göra**: åtta nya beslutssituationer (medling, utländsk bas, uppköp av kritisk infrastruktur,
  katastrofhjälp, fängslad medborgare, asyl, toppmöte, handelspartnerskap) och val dyker upp ungefär dubbelt så ofta.
- **Karta**: ljusa, färgstarka länder, ljusblått hav och mörka etiketter. Ny inställning: glob (standard) eller
  platt karta – sparas i webbläsaren.

## 0.6.0 – 2026-12-05
- **Färre pauser**: spelet pausar bara när något avgörande händer oss (krig mot oss, huvudstaden faller). Strider,
  nyheter och beslut pausar inte; beslutssituationer visas i en ruta i hörnet medan tiden går.
- **Allt har ett pris**: ny armé, flyganfall, spionage, mobilisering och fredsbud öppnar en bekräftelseruta med de
  verkliga följderna (samma siffror som motorn drar): kostnad i BNP, skuld, tillväxt, folkets stöd, stabilitet,
  beredskap, risk för civila offer och avslöjande.
  - Högst 2 nya arméer per år; den andra kostar mer och gör folket argare. Rekryter är oerfarna.
  - Flyganfall: efter 5 på 30 dagar sjunker verkan kraftigt, förråden töms och fienden enas.
  - Mobilisering ger mindre andra gången; upprepade fredsbud ser svaga ut och sänker oddsen.
  - Rådgivaren frågar också om bekräftelse när samma order ges i chatten.
- **Ockupation på kartan**: grön streckning = mark vi har tagit, röd = vår mark i fiendehand, grå = andras krig.

## 0.5.0 – 2026-12-05
- **Nytt stridssystem**: slag pågår dag för dag tills en sida bryts. Utfallet beror på soldater, moral och
  erfarenhet (synliga) och på dolda värden: utbildning (efter ländernas verkliga stridsduglighet), utrustning
  (rikedom, teknik, slitage av långt krig, vapenhjälp), befälets skicklighet, trötthet, försörjningslinjer,
  förskansning, städer och hemmaplan. Försvar är starkare än anfall; befrielse av egen mark ger ett tillägg.
- **Ta tillbaka mark**: skicka en armé till en ockuperad provins – den marscherar dit (även genom fiendehållen mark)
  och slåss mot de trupper som står där tills någon vinner.
- **Be om hjälp**: "Ask the EU for military help", "Ask Poland for weapons", "Request troops from the US" (svenska
  fungerar också). Länderna svarar efter relationer, avtal och risk: trupper (går med i kriget), vapen eller
  underrättelser – eller nej. Knapp i krigsfliken.
- **Arméinsyn**: kartan visar bara egna arméer och främmande trupper på eget territorium. Be en nära vän
  ("Can Norway show us their troops?") eller skicka spioner för att se andras.
- Krigsfliken visar pågående slag med läget (gynnsamt/jämnt/ogynnsamt); arméfönstret visar skick och försörjning.

## 0.4.1 – 2026-12-05
- Arméernas flaggor sitter nu fast på kartan när kameran rör sig (tidigare släpade de efter p.g.a. en CSS-övergång
  på samma `transform` som MapLibre använder för placering). Kontrolleras i e2e under panorering.
- Kartan visar bara egna arméer, allierades (försvars- eller integrationsavtal) och främmande trupper på eget territorium.

## 0.4.0 – 2026-12-05
- **Arméer**: alla länder har arméer ("Army 1, 2, 3 …") vid sina största städer, med landets flagga på kartan.
  Klicka på en armé för statistik (trupper, moral, erfarenhet, strider), namnbyte och order: flytta genom att klicka
  på kartan, till fronten, till huvudstaden, försvara/anfalla/hålla, generalstab, dela, slå ihop, upplösa, rekrytera.
  Arméer strider om provinser, förlorar moral, gräver ned sig, retirerar och kan omringas. Marschvägar ritas på kartan.
- **Krigsfliken** (syns bara i krig): krigsläge, utmattning, egna och fientliga arméer, strategi, flyganfall,
  be alliansen om hjälp, spioner (underrättelser, sabotage, propaganda, oroligheter, cyberattack) och fredsförslag
  (vit fred, vapenvila på nuvarande linjer, kräva land, erbjuda eftergifter) med bedömning av fiendens svar.
- **Lämna allians**: knapp i alliansfliken och fritext ("Leave our alliance") med bekräftelse och uppsägningstid.
- **Rådgivaren** minns samtalet: "dem/them" syftar på landet ni pratade om, "and Syria too" upprepar förra ordern,
  och en order som strider mot samtalet (t.ex. bättre relationer med ett land ni krigar mot) ger en kontrollfråga om
  felskrivning. Nya order: arméer ("move army 1 closer to the Russian border", "flytta armé 2 närmare ryska gränsen",
  "rename army 1 to …"), spioner, flyganfall, fredsvillkor och stöd till självständighet för valfri region
  ("Support independence for Texas", "eastern Ukraine").
- Datorstyrda länder spionerar och gör cyberattacker mot varandra och mot spelaren; något fler krig.

## 0.3.0 – 2026-12-05
- **Allianser får en egen flik** i rådgivarpanelen: medlemmar, omröstningar med röstknappar, medlemmarnas
  ståndpunkter med motivering, formulär för att föreslå omröstningar och för att grunda en egen allians
  (namn, förkortning, typ, inbjudna grundare), inbjudningar och övriga världens allianser.
- **Omröstningar** i allianser: kollektiva sanktioner (två tredjedelar), gemensamt krig, inval och uteslutning
  (konsensus), militärövning, biståndspaket, fördömande och krav på vapenvila (enkel majoritet). Tio dagars röstning;
  datorstyrda medlemmar röstar efter egna intressen. Antagna beslut verkställs (alla sanktionerar, ja-röstare går i krig …).
- **Rådgivaren** förstår allianser: "Ask our alliance to sanction Iran", "Föreslå att vår allians ska invadera …",
  "Create an alliance called the African Defence Alliance (ADA) with Kenya" – och öppnar alliansfliken.
- **Datorstyrda länder** bildar egna allianser med realistiska namn (t.ex. "Balkan Security Pact", "Moscow Pact"),
  bjuder in spelaren, föreslår egna omröstningar, ställer ultimatum (häva sanktioner, lämna allians, avträda provins)
  som kan sluta i krig – även mot spelaren – och föreslår försvarspakter och frihandelsavtal till spelaren.

## 0.2.0 – 2026-12-04
- **Provinser**: kartan består av ~3 150 provinser (Natural Earth admin 1, sammanslagna). Ägande och ockupation per provins.
- **Krig med fronter**: provinser erövras över land eller genom landstigning, flyg-/robotanfall och sjöslag, krigströtthet,
  förluster, huvudstäder som faller, kapitulation, annektering och vapenstillestånd längs fronten. Frontlinjer och
  streckade ockuperade områden på kartan. Krigsläge i landspanelen med knappar för offensiv/defensiv/fred.
- **Nya stater**: 15 självständighetsrörelser (Skottland, Katalonien, Kurdistan, Grönland …) med stöd som förändras,
  folkomröstningar, ensidiga självständighetsförklaringar och självständighetskrig. Länder kan också upphöra att existera.
- **Stora världsnyheter** visas som egen ruta (nytt land, storkrig, kapitulation, NATO-/EU-utvidgning, revolution, globala kriser).
- **Beslutssituationer** för spelaren (flyktingar, strejk, spioneri, vapenförfrågan, fredsanbud, folkomröstningskrav …).
- **Rådgivaren**: tål stavfel, förstår vardagliga och svenska formuleringar, gissar avsikt i stället för att be om
  förtydligande, och gör fria idéer till nationella initiativ. Nya order: offensiv, defensiv, mobilisering, vapenstöd,
  stöd till självständighet.
- Fler datorstyrda krig (med vapenvila i tre år efter fred), NATO-/EU-anslutningar, revolutioner och globala chocker.
- Sparfiler migreras automatiskt (schema 2).

## 0.1.0 – 2026-12-04
- Första spelbara versionen: motor, relationsgenerering, avtal, förhandlingar, händelser,
  ekonomi, mock-AI, sparsystem, MapLibre-karta med sju lägen, mobilanpassat gränssnitt.
- Statisk förhandsvisning (`pnpm build:preview`).
