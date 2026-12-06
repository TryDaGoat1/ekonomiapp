# Asset list for better art

Everything is currently drawn procedurally (canvas) or as SVG paths in code, so the game works without any files. The list below says exactly what could be replaced, in which format and at which size, if better art is wanted. All of it is optional: the code can use an asset when it exists and keep the procedural version as a fallback.

## Map
| Asset | Format | Size | Replaces |
|---|---|---|---|
| Terrain textures: farmland, meadow, forest floor, hills, mountains, marsh, sand, snow | seamless PNG/WebP | 256×256, 2 variants each | `render/terrain.ts` colour noise |
| Sea texture with waves, plus a coast edge | seamless PNG | 256×256 | flat sea colour |
| Tree sprites: deciduous, conifer, scrub | PNG with alpha | 32×32, 3 variants each | circle trees |
| House and roof textures seen from above: townhouse, church, guildhall | PNG with alpha | 24–48 px | roof-coloured plots in `render/town.ts` |
| Castle, city wall, palisade, tower, bridge, camp | SVG or PNG | 64×64 icon + tileable wall segment 32×16 | lines and markers for structures |
| Compass rose and map cartouche | SVG | – | – (new decoration) |

## Units
| Asset | Format | Size | Replaces |
|---|---|---|---|
| Soldier seen from above per role (spear, pike, sword and shield, archer, crossbowman, handgunner, light and heavy cavalry, knight, artillery, wagon) | PNG sprite sheet | 8×8 and 16×16, 2 animation frames | dots at max zoom |
| Pictorial emblems for unit types, equipment and resources (two-tone, 48×48) | SVG, 48×48 viewBox | – | `render/emblems.ts` (exists, drawn in code) |
| Ship seen from above: cog, carrack, galley | PNG with alpha | 32×64 | fleet markers |

## Interface
| Asset | Format | Size | Replaces |
|---|---|---|---|
| Parchment texture for panels | seamless WebP | 512×512, < 60 kB | flat parchment colour |
| Dark wood texture for the top bar and sidebar | seamless WebP | 512×128 | flat wood colour |
| Brass corner ornaments for panels | SVG | 24×24 | – (new) |
| Heraldic charges (lion, eagle, fleur-de-lis, tower, cross variants, keys, crescent, stag, boar) | SVG, 100×100 viewBox, one colour | – | `render/flags.ts` CHARGES |
| Illustration for the main menu (map of Europe or a battle scene) | WebP | 1920×1080 + 800×1400 portrait | flat background |

## Sound (none at present)
| Asset | Format | Length |
|---|---|---|
| UI clicks (wood, paper, brass) | OGG | < 0.3 s, 3 variants |
| Battle ambience (melee, arrow volleys, cannon) | OGG, loop | 10–20 s |
| Music: calm map, war, battle | OGG, loop | 2–4 min |

Licence requirement: own work or CC0 / CC-BY with attribution in `docs/credits.md`.
