# Feature status

Legend: **Verified** = tested in the browser (Playwright, Chromium) or covered by a unit test.
**Implemented** = the code exists and compiles, but has not been tested in its own right in the browser.
**Incomplete** = it works, with known gaps. **Planned** = not built.

## Verified
- Main menu (Continue, New, Load, Settings, Tutorial, Campaign Statistics, About) at 1280 px and 390 px.
- New campaign: historical realm list with search, difficulty, campaign name; the game starts in about 1 s (world generation 0.9–1.3 s).
- Autosave and Continue after a page reload (same date, same realm).
- Top bar with resources and time controls. Pause, normal, fast and very fast speeds (very fast ≈ 1 game day per second on the strategic map).
- Zoomable map from the whole of Europe down to individual houses (up to 8000 px/km). Fully zoomed out, the whole map is visible inside a brass frame on a dark table; closer in, the camera never leaves the map.
- Two-finger pinch zoom on touch screens (tested with real multi-touch events in an iPhone 13 profile: the map zooms, the page does not). Two-finger gestures are kept from the browser so the page does not zoom instead.
- Smooth zooming: terrain tiles are painted by Web Workers (main-thread fallback), only what is on screen is drawn, and borders are split into chunks. Measured in headless Chromium: 43–60 fps at every zoom level (before: 8–17 fps when zoomed in), at most 8 ms of drawing per frame.
- Towns at their historical 1450 size (urban population ÷ density: London ≈ 45,000 people, about 1.6 km across; Stockholm ≈ 6,000, about 0.7 km). Each town has its own irregular, winding wall with real thickness (≈ 5 m), towers and gates. It also has streets from the gates to the market, house plots along the streets, a church or cathedral, a citadel in capitals and castles, a moat at walled cities, suburbs along the approach roads, and quays and boats where a river crosses the town. Ports get a harbour basin, a quay, piers and moored ships. House plots are laid out a few milliseconds per frame, so a large city never stalls the map.
- Research tree: branches as rows, decades as columns, with connectors. Nodes show Known, In progress, Queued, Available and Locked. The detail panel shows what the technology unlocks and what it requires; a locked technology says "You need to research X and Y first" and can queue the whole path. Research queue.
- Locked production: weapons, armour, guns and siege engines that need research are visible but greyed with a lock. Tapping one says which research is missing and links to it in the tree. The simulation refuses orders for locked items. Realms start with historical head starts (e.g. England with longbows and lances, Burgundy with bombards, the Swiss with pikes).
- Production as a picture grid by category (melee, missile, armour, cavalry, artillery and siege, supply). Lines show an icon, progress and ETA, and buttons for priority, pause, repeat and cancel.
- Creating a formation in three steps: choose a unit card (locked cards say which research is missing), set size and quarters, then an equipment checklist (have / need) with "Produce", "Research" or "Buy" next to anything missing. Custom equipment is tucked behind a button.
- Formation panel: orders grouped as Move, Fight and Stance (rarer orders under "More orders"); morale, training, fatigue, supplies and ammunition as bars; full statistics on request.
- Interface restyle: dark command-table panels, section headers, picture icons (emblems) for every unit type, piece of equipment and resource, and grouped side navigation (Realm, War, Crown).
- Mobile (390 px): a second top row with every resource, a bottom navigation with Military, Production, Research, Kingdom and More (a tile grid of all sections), and a full-height research tree.
- Starting armies are spread out: the guard stays in the capital, and the other companies are quartered in frontier strongholds (England: London, Calais, Dublin, Newcastle and Bordeaux).
- Sieges: intact town walls keep enemy troops out (they cannot walk in until the walls are breached below 35%). A besieged town has walls and food bars, a daily surrender chance that grows with hunger, breaches and time, "Demand surrender" once a day, and "Storm the breach" / "Escalade" (escalade needs siege kits and three times the garrison; troops with the Siege order assault a breach on their own). Siege guns wear down walls over a day or two instead of hours. A garrison that gives up becomes prisoners.
- Captured towns: war levy (about double the tax, happiness falls daily), plunder (gold and goods; a tenth of the people die or flee; once a year) and burning (plunders first, then destroys walls, most houses and people; the ruins are drawn charred for two years). Both anger the former owner and every other realm.
- Peace table in Diplomacy: annex the whole realm, or pick towns and castles (those you occupy are cheap, the rest costly), vassalage, reparations now and tribute for five years. A bar compares your demands with your leverage (war score, their war exhaustion, the balance of armies and, above all, holding their capital).
- Capital captured → peace talks open at once: annex everything, set terms at the treaty table, or fight on. An AI that takes the player's capital dictates terms the same way. Annexation hands over all towns, the treasury and stores and ends the realm.
- Recruiting, creating a formation from recruits and equipment, selecting formations (click, box select).
- Orders: right-click move, right-drag line order for several formations.
- Tactical battle: contact triggers a battle and the clock switches to battle time; the game pauses on battle start (setting); casualties, morale, routing, battle end with a winner and a notification.
- Mobile at 390 px: compact top bar (scrolls sideways, tap to expand), bottom navigation, sections as sheets.
- Unit tests: war (annexation refused until the capital falls, then accepted; occupied towns cost less than unoccupied ones; annexation ends the realm; storming needs a breach or siege kits; a starving, breached garrison surrenders as prisoners; plunder once a year and burning; road raiders keep to roads and cross-country raiders avoid them), the research tree (prerequisites in earlier tiers, no cycles, locked items, the research path, the queue), a full simulated year without breaking invariants (no negative stocks, populations or men), deterministic world generation, all settlements on land, pathfinding (Paris → Vienna by land, no land path London → Paris).
- `tsc --noEmit` and `vite build` pass.

## Implemented (not separately browser-tested)
- AI invasions: a realm a month into a war detaches up to one to three raiding parties (light and mounted troops first, at most a third of its army) against towns behind the front. About two in three follow the roads; the rest go cross-country, preferring forest and avoiding roads. Raiders take open towns, plunder the countryside (food and coin) and move on; walled towns they cannot take are left to the main army. Covered by a pathing unit test and seen in the one-year simulation, but not watched play by play in the browser.
- Defending with works: towers (0.45 km), forts, castles, camps and watchtowers shoot at enemies in range; troops fighting on their own ground near their own works get +15%; walls and palisades block and must be broken; watchtowers, towers and forts report enemy columns entering their sight ("on the road", "through the forest", distance to the nearest town).
- **Kingdom:** overview, capital, settlements, wars, stability.
- **Population:** classes, growth, migration and organic settlement growth, food consumption, happiness and its causes.
- **Manpower:** service-rate laws, emergency measures (levy, conscription), recruits awaiting equipment.
- **Economy:** taxes and policies with previews and delay, monthly ledger, debt instead of game over (credit limit, interest, effects at excessive debt).
- **Production:** workshops, labour; raw materials food, wood, iron and stone.
- **Trade:** market buying and selling, trade partners (not with enemies at war).
- **Military:**
  - formation templates;
  - split, merge, reinforce and disband formations;
  - training and drill in quarters, training cap from buildings and technology;
  - supply carried and supply from your own settlements;
  - ammunition;
  - commanders with skill and traits.
- **Orders:** move, attack, charge, defend, hold, fortify, patrol, retreat, regroup, pursue, follow, guard, siege, garrison, face. Formation shapes and fire modes.
- **Combat factors:** terrain, slope, weather and mud, fatigue, flanks and rear, charge bonus, armour against weapon, entrenchment.
- **Battle reports:** factors, casualties, ammunition and a replay drawn from snapshots.
- **Sieges and capture:** surrender chance, occupation, control of regions, moving the capital, a kingdom being eliminated.
- **Construction:** walls, palisades, towers, roads, bridges and camps placed on the map (point to point, chained).
- **Naval:** shipbuilding, fleets, embarking and disembarking.
- **Diplomacy:** relations; proposals (alliance, defensive alliance, non-aggression, military access, trade agreements, purchase and sale, peace with ceded settlements, gold and vassalage, ceasefire, tribute, vassalage, prisoner exchange) with an AI verdict preview; declaring war; war score.
- **AI:** personalities (aggressive, defensive, expansionist, mercantile, cautious), economy, recruitment, war decisions, tactical AI in battle, rebels.
- **Research effects:** techniques such as couched lances, steel crossbows and stud farms that change combat and prices (in the simulation, not measured in battle).
- **Intelligence:** fog of war per observer (formations, settlements, towers), estimates of the enemy's strength with uncertainty (±) and the age of each observation.
- **Weather and seasons:** rain, snow, mud and reduced visibility.
- **Events:** event choices with consequences, logged in the chronicle.
- **Reports:** notifications with category filters, battles, chronicle, statistics graphs.
- **Map modes:** political, terrain, resources, population, trade, intelligence, supply, control.
- **Tutorial:** 8 interactive steps.
- **Saves:** several slots plus autosave; campaign statistics across games.
- **Custom realm:** your own name, colour, flag (division and charge) and starting settlement.

## Incomplete / known limitations
- **Save size:** about 0.5 MB of JSON per save, so roughly 4–5 slots fit in the browser's localStorage. Saving reports an error when it is full. Planned: compression or IndexedDB.
- **Balance:** combat, the economy and the AI are untuned. In the test battle, 2,600 English soldiers broke against 3,850 French in about 2.5 game hours, which is plausible but untested in other scenarios.
- **Label collision:** formation labels can overlap when several formations stand close together at middle zoom.
- **Camera:** does not follow a battle automatically; you click the notification to fly there.
- **Tests:** 8 unit tests cover the simulation and the research tree. The battle, siege and diplomacy logic lacks its own tests.
- **Mobile:** the long-press order menu, pinch zoom and the FAB box select are implemented but only checked in emulation, not on a physical device.
- **Performance:** not measured on weak phones; the simulation has a budget of 14 ms per frame and slows down rather than lags.

## Planned
- Shipbuilding directly in harbour towns (harbours are drawn; ships are still built at shipyards).
- The size of towns following their population over time (today it is the size in 1450).
- Smarter AI army coordination (concentrating several armies, flanking at the operational level).
- Battle replay with scrubbing and speed.
- Better art (see `assets.md`) and sound.
- Save compression and export/import to file.
