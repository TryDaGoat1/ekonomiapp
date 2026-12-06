# Speldesign

## Kärnloop
Tiden går (paus, 1×/2×/5×/10×) → världen genererar händelser och nyheter → spelaren ger
order i fritext → rådgivaren tolkar, bedömer genomförbarhet och föreslår åtgärder →
motorn validerar och verkställer, startar förhandlingar eller schemalägger → reaktioner.
Viktiga händelser pausar automatiskt (inställning).

## Länder
197 spelbara stater (FN-medlemmar + Vatikanen, Palestina, Taiwan, Kosovo). Egenskaper
i ett register (`STATS`): befolkning, BNP, tillväxt, inflation, arbetslöshet, skuld,
budget, handel, energi, stabilitet, stöd, demokrati, korruption, försvar, beredskap,
teknik. Kurerade 2024-värden för ~60 länder, regelbaserade uppskattningar för resten.

## Diplomati
Riktade relationer 0–100 med nivåer (Hostile … Integrated). Startvärden genereras av regler:
blocktillhörighet, avtal, grannskap, region, regimlikhet, småstatsasymmetri, lite brus,
plus ~150 kurerade par. Tak: utan avtal 69, allians 89, djup integration (t.ex. EU) 99,
100 kräver union. Relationer driver månatligen mot en baslinje.

## Avtal och förhandlingar
Avtal är riktiga poster (31 vid start: NATO, EU, CSTO, BRICS m.fl.). Förslag bedöms med en
intressemodell (relation, block, ekonomi, risker): ≥14 accepteras, 0–13 motbud, <0 avslag.
Förhandlingar tar tid (möten), motbud kostar spelaren något.

## Allianser och omröstningar
Allianser har en egen flik. Medlemmar kan föreslå beslut som röstas om i tio dagar:
krig och inval kräver konsensus (inga nej-röster), sanktioner och uteslutning två tredjedelar, övrigt enkel majoritet.
Röstning är frivillig; förslagen syns i Alliansfliken. Medlemmarna håller koll på vår ställning (anfallskrig,
nedröstade förslag, misstro, trovärdighet, sanktioner mot medlemmar): först en varning, sedan en omröstning om
uteslutning där vi inte får rösta.
Militära beslut bara i försvarsallianser. Datorstyrda medlemmar röstar efter relationer, hot, kärnvapen, demokrati och
egen krigsbörda – spelaren kan påverka genom att förbättra relationerna innan omröstningen stänger.
Datorstyrda stater med en gemensam, starkare fiende bildar regionala allianser och kan bjuda in spelaren.
Starka, odemokratiska stater ställer ultimatum mot fientliga grannar; vägran kan leda till krig.

## Arméer
Varje land har arméer vid sina största städer (flaggor på kartan). De flyttas provins för provins (2 dagar per steg,
8 dagar över havet), anfaller fientliga provinser och strider mot garnison och fientliga arméer. Ett slag pågår dag för dag tills en
sida bryts (moralen rasar) eller efter högst 45 dagar. Spelaren ser soldater, moral, erfarenhet, skick och
försörjning; utbildning, utrustning och befäl är dolda och bygger på landets stridsduglighet, rikedom och teknik.
Ockuperad mark tas tillbaka genom att gå dit. Arméer under generalstab sköts automatiskt. Kartan visar bara egna
arméer, främmande trupper på egen mark och länder man har insyn i (delad av en nära vän eller via spioner).

## Kostnader och konsekvenser
Militära beslut kostar på riktigt och blir dyrare vid upprepning (`src/engine/costs.ts`). Bekräftelserutan visar
exakt de följder motorn sedan drar. Högst två nya arméer per år; flyganfall tappar verkan efter fem på 30 dagar;
spionage mot samma land avslöjas lättare; mobilisering och fredsbud ger mindre för varje gång. Spelet pausar bara
när något avgörande händer oss.

## Provinser och krig
Världen består av ~3 150 provinser. Varje provins har en legal ägare och kan ockuperas. I krig erövrar sidorna
provinser längs fronten (eller via landstigning inom räckhåll). Takten beror på styrkeförhållande (militär förmåga,
beredskap, allierade, vapenstöd, omvärldens sympati), hållning och krigströtthet. Angrepp på kärnvapenmakters
hemland går mycket långsamt. Huvudstadens fall skakar landet; kapitulation när stora delar är ockuperade.
Vid fred behåller vinnaren ockuperade provinser; i vapenstillestånd blir fronten gräns. Tre års vapenvila följer.

## Nya stater
Självständighetsrörelser har stöd som påverkas av moderlandets stabilitet, krig och utländskt stöd. Demokratier
tillåter ofta folkomröstningar; auktoritära stater slår ned rörelser, vilket kan ge ensidig självständighet och krig.
Är spelaren moderland blir det ett beslut.

## Krig och kriser
Krigsförklaring kräver bekräftelse. Allierade med försvarsplikt ansluter om lojaliteten
räcker, annars tappar de trovärdighet. Demokratier sanktionerar angriparen.
Händelser: val, katastrofer, incidenter, ekonomiska chocker, protester, kupper, fredssamtal, försoningar,
handelsavtal, rymdbragder, fyndigheter, toppmöten, cyberattacker, regeringskriser, flyktingvågor, gränsstrider,
vapenaffärer och vapenprov. Ingen sjukdom/pandemi. Stora världshändelser som inte rör oss visas som en ruta utan paus,
högst en per 35 dagar; det som rör oss går till rådgivaren.

## Försörjningskriser
Spelaren har försörjningslinjer för olja, gas, spannmål och halvledare (andel av behovet per exportland).
Linjerna går som sjövägar genom sund. Ungefär 1–2 gånger per år (högst 3, minst 75 dagar emellan) stoppar ett land
exporten, ett sund stängs, skörden slår fel eller chipsfabriker stannar. Spelaren väljer: rida ut (dyrt, brist),
nödlager (60 dagar) eller krisrummet: lägga om försörjningen på kriskartan och förhandla i fri text med länder som
inte vill sälja. Varje land kan leverera en begränsad andel; länder värderar erbjudanden efter sina behov.
Brist ger följder varje månad. Allt ligger i `supply.ts`, `crises.ts` och `talks.ts`.

## Statskassan
Engångskostnader läggs på skulden och loggas (`treasury.ts`). Finansiellt utrymme 0–100 räknas fram ur skuld över
toleransen (startskulden eller ett tak efter rikedom), underskott, utgifter senaste halvåret, krig och inflation.
Lägre utrymme gör beslut dyrare och arméer mindre och sämre. Årsbudgeten (skatt, välfärd, försvar, investering)
röstas i parlamentet. Tom kassa i två månader ger skuldkris: besparingar och räddningslån (förhandlas i chatt) ska
täcka ett gap inom 150 dagar, annars betalningsinställelse.

## Fred, koalition och inrikes
Fredskonferensen (`peace.ts`) bedömer ett utkast (gränser, skadestånd, zoner, fångar) utifrån fronten och
krigströttheten; motbud efter avslag, högst fyra rundor. Koalitionen (`coalition.ts`) räknar varje allierads
engagemang; förfrågningar sliter, stöd höjer, för lågt engagemang leder till separatfred. Inrikes (`domestic.ts`):
valrörelse 90 dagar före val med teman, möten och debatt; protester som växer, sprids och besvaras.
Historik och andra länders skuldkriser i `history.ts`.

## Arméer och handel
Varje land har förutsättningar (`forces.ts`): hur stora arméer befolkningen räcker till och hur modern utrustning
industrin klarar. Spelaren väljer namn, storlek och utrustning; inget årstak men stigande kostnad och motstånd.
Utrustning i procent (1 enhet = 1 000 soldater), vapenlager, egen industri med årskapacitet och import.
Underhåll utöver försvarsbudgeten belastar skulden; avveckling i fred sparar och ger tillbaka utrustningen.
Strid (`combat.ts`): utrustning väger tyngst, sedan momentum, erfarenhet och moral; anfall från flera håll ger
bonus; åtta taktiker styr anfall, förluster, uthållighet och fart. Nyckeltal och ändringar: `readout.ts`.
Handel (`trade.ts`): exportkapacitet per vara, köpare med behov och betalningsvilja, direktförsäljning eller
förhandling (chatt + reglage). Betalning i pengar eller motprestationer; importerad utrustning hamnar i vapenlagret.

## Ingen spelifiering
Inga poäng, nivåer eller belöningar – bara konsekvenser i världen.
