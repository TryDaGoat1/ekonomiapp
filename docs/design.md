# Designsystem: Bläck och papper

Varma neutrala ytor, nästan svart text, tunna linjer i stället för skuggor och en
enda accentfärg. Siffrorna är huvudpersonen; färg används bara när den betyder något.
Levande referens: sidan `/design` i appen.

## Tre sätt att rita pengar
| Typ | Utseende |
| --- | --- |
| Verkliga pengar | Solid, text- eller accentfärg |
| Reserverat (sparmål) | Skiffer, snedstreckat i staplar (`.pattern-reserved`) |
| Prognos och planerat | Streckat eller kontur i grått, alltid märkt "uppskattning" |

## Färger
Definieras bara i `src/app/globals.css` (ljust och mörkt). Grönt för inkomst och rött
för utgift används inte: utgifter visas med minustecken i textfärg, inkomster med plus
i accentfärg, rött är reserverat för verkliga varningar (under buffert, fel).

## Typografi
Geist Sans, `tabular-nums` på alla belopp. Skala 12 / 14 / 16 / 20 / 28 / 40 px.
Öre visas mindre och dämpat efter kronorna i stora belopp.

## Former och rörelse
4 px-rutnät. Radie 6 px på knappar och fält, 10 px på paneler. 1 px linjer.
Inga skuggor utom menyer och dialoger. Ikoner: Lucide 1,5 px, 16 eller 20 px.
Animationer 120–200 ms, respekterar "minska rörelse".

## Diagram
1,5 px linjer, ingen gradient, axlar i `ink-3`. Exakt värde och datum i en fast rad
ovanför diagrammet så att fingret inte döljer det på mobilen.

## Navigering
Dator: vänsterspalt. Mobil: bottenfält med Översikt, Transaktioner, Lägg till,
Planera, Framtid. Insikter och Inställningar nås från spalten / Översikt.
