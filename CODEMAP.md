# CASTAWAY — code map

Open **`island_world.html`** in a browser (double-click works; no server needed).
Keep the `engine/` and `presets/` folders next to it.

## Folders

| Folder | What |
|---|---|
| `engine/` | The game engine: `three.min.js` (three.js r128), `css/game.css`, `js/*.js` (the game code, mapped below), `native/` (C kernels and their built output) |
| `presets/` | Data, not code: `presets.js` (graphics and island presets picked in the settings panel), `models/` (mob models) |
| `beta/` | Stand-alone test arenas and sandboxes (`*_arena.html`, `build_sandbox.html`, `_v.html`) |
| `env/` | Build-only toolchains (C compiler, Python venv) — fetched by scripts, never committed (`env/README.md`) |
| `desktop/` | Electron wrapper |
| `tools/` | Check and build scripts |
| `docs/` | Design notes, development logs, graphics-engine research |

The game used to be one 2.3 MB HTML file. It is now split into a stylesheet and
a set of script files that are loaded **in the order below**. They are plain scripts
(not ES modules) on purpose: modules do not load from `file://`, and plain scripts
share one global scope, so nothing had to be rewritten to split them.

The single-file version from before the split is in git history (commit `8ec7546` and earlier).
To get one file again, run `python3 tools/build_single.py` (writes `island_world_single.html`).

## Files

| File | What lives there |
|---|---|
| `engine/css/game.css` | All styling: HUD, panels (inventory, crafting, box, settings), camcorder overlay, start screen, touch buttons |
| `engine/js/00-core.js` | Error banner, seeded random + noise, grid size, the global terrain fields `F`, biome table, resource table, island parameters `P` |
| `engine/js/10-worldgen.js` | Island generation: uplift → thermal erosion → droplet erosion → rivers → slope/distance fields → climate → biome classification → resource placement → seabed relief (`shapeSeabed`, runs last so land and saves are unaffected); `heightAt()` and friends. Terrain version 2 (`P.tv`): `terrainFeatures()` carves fjords, valleys, terraces, sea cliffs, ranges and mesas after erosion; `caveSites()` picks cave sites and moves metal ores into them |
| `engine/js/12-native.js` | Loads the **C erosion kernels** (WebAssembly) and routes `thermal` / `hydraulic` / `smoothTerrain` to them; `nativeVerify()` checks they give bit-identical islands to the JavaScript versions. Source: `engine/native/erosion.c`, build: `sh engine/native/build.sh` | `engine/native/light.c` adds two once-per-load grid passes: sky openness for the terrain light map (`cw_tlit_open`, used by `tlitBuild`) and the underground base height (`cw_under_base`, used by `underSites`); both match the JavaScript fallbacks exactly.
| `engine/js/14-plateau.js` | **Terrain version 11 — the plateau island** (`P.tv>=11`, new islands): `genPlateau` replaces `genBase`+erosion — a mountain spine across the island (`plSpine`), stacked mushroom-cap shelves at tiers 7/16/27/39 m each with one biome (`PLAT.list`, `PLAT.id`), a crown plateau with the central lake, lake-fed rivers that fall shelf to shelf (`plRivers` → `PLAT.drops` → `plFalls` in 36-falls.js), talus ramps (`plRamps`), coastal cliff headlands; `classifyPlateau`; after `underSites`: `plAfterUnder` (reach map `PLAT.reach`, ores moved into cave rooms `plOres` with `p.ug`, crawler dens as ghost caves `plDens`), loot caches and lookout cairns (`plCachePlan`/`plCacheBuild`, `updatePlateau`, `plMapDraw`), range peaks (`plGeoRange`, called by `geoLandforms`). | Old saves (tv ≤ 10) never touch this file. New seed-driven work uses its own `mulberry32(seed^const)`. Underground ore keeps its cave-floor `p.y` (buildProps must not overwrite it) and renders in `propUG`. |
| `engine/js/data-native-wasm.js` | The compiled WebAssembly as base64 (generated — do not edit) |
| `engine/js/20-terrain.js` | Tree limb/leaf instancing data, bark, **ground shader** (per-biome textures, gravel), **rock material**, terrain chunks + LOD, sea/river water |
| `engine/js/data-ground-textures.js` | Eight real photo textures (sand, grass, two forest floors, rock, pebbles, mud, dry soil) embedded as base64. Not meant to be read |
| `engine/js/data-rock-textures.js` | Six rock/cliff photos and their normal maps (rock face, layered sandstone, cracked boulder, mossy rock, seaside rock, lichen rock) embedded as base64 (`ROCK_JPG` · `ROCK_NRM`). Not meant to be read |
| `engine/js/22-ground-textures.js` | Loads those photos into one array texture, builds the noise texture, and holds the **photo-based ground shader** (+ shoreline wet band and foam) |
| `engine/js/24-shapes.js` | Smooth shape toolkit shared by land plants and sea life: tubes (branches, roots, coral), lumpy blobs (stones), bending fronds (seaweed, ferns, palms), lathe shapes, leaf cards, and the part merger |
| `engine/js/30-props.js` | Distance tiers and tile culling, far trees, `buildProps()` (grass, trees, rocks, mounds), scattered gravel stones (`RUBBLE`), berries, supply ship |
| `engine/js/31-cave10.js` | Terrain-version-10 caves (data + 0.5 m grid · surface-nets rock shell · cave-map texture · queries `cv10Tick`/`cv10Q`/`cv10Force`/`cv10Views`): cave kind by local rock (`cv10Kind`), layout of mouths / passages / rooms (`cv10Layout`), the floor-and-ceiling volume function `cv10Field` (+ `cv10Zones`, `cv10Stats`), cave-ore fix (`cv10OreFix`) | Names start with `cv10`/`CV10`. Used only when `P.tv>=10`; `caveSites` calls `caveSites10` (10-worldgen.js). Design: `docs/notes/caves.md`. |
| `engine/js/31-cave10deco.js` | Decor for terrain-version-10 caves (hooks `CV10.onBuild`/`onDrop`): per-kind stalactites/straws/stalagmites/columns/curtains/flowstone/rimstone pools/glow-worms/glowing mushrooms (karst), lava teeth/roots/rubble/flakes (lava), angular rubble (talus), slabs/salt (shelter), entrance vines/ferns/moss/rubble. Time-sliced generator (`cv10DecoRun`/`cv10DecoFlush`), merged into ≤5 draws as children of `rec.mesh`; pickables in `CV10.picks`; blocking bodies in `rec.cols`. |
| `engine/js/31-cave10mat.js` | Rock-shell material for terrain-version-10 caves (fills the `CV10.mat` hook; one Lambert material + shader per kind): tri-planar CC0 cave photos from `data-cave-textures.js` (`CAVE_JPG` · `CAVE_NRM` — not meant to be read) plus per-kind patterns (karst flowstone drapes, lava flow-line bands / per-cave calcite / ropy floor, granite lichen, sandstone strata and water streaks), floors, entrance moss, ground-colour rim, torch-facing wet sheen. Writes `vCv10Sky`/`vCv10Deep` so envPatch takes the `CV10_MESH` path. Precompiled in `precompPlan` |
| `engine/js/31-cave10flow.js` | 3D flowstone overlay for limestone (karst) caves, terrain version 10+ (old saves too — drawing only, no collision, no picks): seeps at joint × bedding lines → flows traced over the built shell → shell triangles subdivided k×k and lifted along the normal by a thickness field (edges buried 1.5 cm). Amount and colour class come from the surface biome above the cave (`cvfsSoil`). Lambert + `envPatch`, pixel torch, per-channel wrap, edge transmission, translucent 5–15 cm edge. Also writes shell `aFc` (wet halo; 1 only where all surrounding triangles are fully covered) and decoration `aFo` (flowstone coat on stalactites/stalagmites). Own hashes only — never touches deco RNG, picks or shell geometry. Test hooks `cvfsStats` · `cvfsSet` · `cvfsFlush`. No end-of-line `//` comments (they ate code four times). |
| `engine/js/32-caves.js` | Caves: boulder-dome chambers (1–3 linked rooms) built on steep slopes, with glowworm points on the ceiling, glowing mushrooms on the floor and a faint pooled light per room | Each cave rock records its true shape (`caveSolid`) for the eye guard, and wall rocks block the body by their real outline.
| `engine/js/33-crags.js` | Cliff rocks (collision follows the drawn shape — `cragSpan` / `cragFloor`: low rocks are walkable, tall ones are walls): on steep cells, huge rock clusters grown fractally (chained main rocks → smaller rocks → smaller still, sizes vary), each rock with its own shade; merged per 320 m tile and built as the player approaches, coarse shapes and a plain material far away |
| `engine/js/34-coast.js` | Coast features (terrain v5): sea stacks and sea arches (built from cliff-rock blobs, so they share their photo material, LOD and collision), columnar basalt (hex prism walls with stepped tops — `coastFloor` / `coastSolid` feed floors, the eye guard and climbing) |
| `engine/js/35-geo.js` | Geothermal area in fumarole zones (terrain v5): prismatic hot springs, mud pots, geysers with eruptions and steam, travertine terraces · scalding (`GEOT` — note `GEO` is already taken by 64-dex.js) |
| `engine/js/36-falls.js` | Waterfalls where a river drops more than 4 m to its next cell (terrain v5): white-water sheet, plunge pool, mist, leaping salmon (`fallsNear` lets the rod catch salmon) | Terrain v7 instead carves **reservoir falls** (`fallsCarve`): at a river head, a plunge pool, a cliff step and an upper lake (10–32 m higher); the step gets a layered rock wall (`fallsCrags`, called from `cragSites`) and the water drops straight in front of it (`fallsBuildRes`).
| `engine/js/40-light.js` | `LIGHT`: who casts/receives shadows, sun shadow box, point/spot shadow budget, `renderFrame()` |
| `engine/js/41-terrain-light.js` | Island-wide light data in one texture: terrain sun shadow (heightfield sweep, redone in slices as the sun moves), sky openness (ambient occlusion from the horizon in eight directions), forest canopy cover, and the micro-relief mask. Read by every lit material through `envPatch` |
| `engine/js/45-sky.js` | Time of day, moon, sun, clouds, weather, rain, cloud shadows + wind, atmospheric sky, and the light tints (orange/violet at sunset and dawn, blue under the moon) |
| `engine/js/46-camcorder.js` | **Camcorder view**: the world is drawn to a small 480-line picture and shown through a tape/lens shader (colour bleed, grain, scan lines, sunset/moonlight grading, underwater look); battery and the hand charger |
| `engine/js/50-items.js` | The `ITEMS` table, inventory + worn slots, drag and drop (incl. trash slot), bare-hand harvesting, eating, **drinking (must look at water)**, quick slots |
| `engine/js/55-craft.js` | The `RECIPES` table, material counting, stations, crafting progress, crafting window |
| `engine/js/60-stations.js` | Hearth, furnace, grindstone, anvil, water wheel, dynamo; storage (basket, chest, **trash can**) and **name tags**; **pushing stations** (hold F); shared container logic |
| `engine/js/62-build.js` | House building (foundation, wall, roof, doors; four tiers incl. brick; walls and post frames stand on bare ground via a hidden `ghost` base, roofs need support there), build mode, **levelling with cement** (`PADS` — a foundation needs a pad under it), campfire → hearth upgrade, fire effects, **torch** / oil lamp / electric lamp |
| `engine/js/64-dex.js` | Item and mineral dictionary (item entries carry the details the bag no longer shows; search box; `dexShow` jumps to one item), the box window, the grindstone window |
| `engine/js/70-weapons.js` | Melee hit test, held-item models (`WEAPON_FX`: spears, swords, axes, harpoons, torch …) |
| `engine/js/data-sentinel-mesh.js` | One 1.3 MB line of mesh data (helmet model). Not meant to be read |
| `engine/js/72-gear.js` | Armour, helmets, clothes, packs modelled in body coordinates (icons + worn look) |
| `engine/js/73-photo.js` | **Shared CC0 photo textures** (`ITEM_TEX` from `data-item-textures.js`): `photoTex(kind)` (one THREE.Texture per photo), `photoPatch(m,kind,o)` (Lambert/Phong patch — triplanar in object space, no UVs; tints toward the material colour by `o.tint`; normal map faked as sun-facing brightness within 30 m, like `rockDetailPatch`; WebGL2 only; program key `ph`), `photoLambert(colour,kind,o)`. Used by building tiers (`BPHOTO` in 62-build.js), stations, chests/baskets/bins, the supply ship hull, plateau crates/towers and temple woodwork. Field rocks already use the game's rock photos and are untouched. |
| `engine/js/73-item-meshes.js` | **User meshes for held items** — decodes `ITEM_MESH` (`data-item-meshes.js`, base64 — do not read; built by `node tools/item-mesh.mjs` from STLs listed in `tools/item-meshes.json`) and wraps `WEAPON_FX[id]` so the hand view and the bag icon use the user mesh. grip/muzzle/rest come from the in-code model; `flash`/`warhead` are moved over and `tip` becomes an empty. One mesh per material so `emberClad` still finds the steel parts (untextured ones only). **Photo textures**: `data-item-textures.js` (`ITEM_TEX` — CC0 ambientCG photos as data URLs, built by `node tools/item-tex.mjs`; do not read) gives each material kind (wood/stone/rope/steel/gunmetal/polymer/olive) a colour + normal map; UVs are box-projected from item-space position on the per-vertex axis baked by `item-mesh.mjs`. Off switch: `ITEMMESH.on=false`. |
| `engine/js/74-icons-guns.js` | Item icon rendering, held food models, swing animation (keyframe table `WKEY[style][variant]`, combo variants `ATK.v`), melee hit resolved at the blade's impact frame (`ATK.pend` → `meleeResolve` — wider cone, hit-stop, camera kick `ATK.kick`), guns, grenade, scope, rocket, net fishing, left-click (`useHeld`) |
| `engine/js/80-player.js` | Mob power table (`MOBS` — power + per-species constant `c`; daily weight `mobWeight` = c × `mobFit(power, day)`; `rollSpawns` picks by weight among affordable species and subtracts power until nothing fits), first-person player (walking, **swimming**, stamina, hunger, health), developer mode (`DEV` — ` key: fly, no damage, needs stay full), lunge (Space tap), cliff climbing (`WALL` · `wallTick` — hold Space at a cliff, costs stamina), eye guard (`eyeHit` — the camera never enters rock or ground), synthesized audio, footsteps |
| `engine/js/82-hud.js` | Minimap and map pins (`MAPPINS` — M opens the big map with a free cursor; pins show on the compass and are saved), HUD (look prompt, bars), performance window (F3), benchmark |
| `engine/js/90-init.js` | Fog/shadow shader patches, shader precompile, `initThree()`, `generateWorld()` (the generation sequence) |
| `engine/js/91-title.js` | The opening-screen art on one canvas: stencil CASTAWAY banner drawn from strokes, the receding crawl, and the crack — rendered flat in black and white, bent onto a curved screen, then split into red/green/blue. Also the opening text (words appear one at a time with a beep) and the glowing 착륙 button; restarts skip straight to the button |
| `engine/js/92-save.js` | `snapshot()` / `restore()`, yes/no dialog, save slots (1–3, auto, previous-game backup), autosave |
| `engine/js/94-input.js` | Keyboard, mouse, touch, opening/closing windows, pause, settings panel |
| `engine/js/95-flora.js` | Plants that grow in **groves**: each ~80 m patch of a biome gets one community (jungle, bamboo grove, birch stand, pine wood, mangrove swamp, palm grove, flower field …). Ten tree types with trunks you collide with, five kinds of undergrowth, and what you can pick from them (vines, bamboo, coconuts, bananas, mushrooms) |
| `engine/js/95-giants.js` | Old-growth giants (30–40 m) whose buttress roots are walkable ground (`giantRootAt`, used by `floorAt`) |
| `engine/js/96-sea.js` | Coral reefs (7 forms), anemones, kelp, starfish, seabed boulders, clams/oysters/urchins, fish schools (harpoon + net), and the **far-from-shore panic** |
| `engine/js/96-underworld.js` | **Underground world** (terrain v7): caverns and winding tunnels ~40 m under the island as two heightfields (floor and ceiling — `underQ`), drawn in 48 m tiles near the player only while underground; rope pits in surface caves (`underRopeTick`); darkness, glow decor, bats, cave fish, olms, crickets, webs, giant centipedes; underground map. Player physics switch to it through `PL.under` (floorAt · walkable · eyeHit · solidAt · waterAt) |
| `engine/js/96-dishes.js` | Dishes: sub-tags for sea food (finfish / shellfish / crust / cephalo / meat), 20 recipes in the '요리' column (soups in pots, steamed, skewers, smoked, basalt-slab grilling, hot-spring cooking via the `spring` station) and their held/icon shapes (`dish`) |
| `engine/js/96-reef.js` | 40 more sea creatures: 21 swimmers appended to `FISH_SP`, 14 seabed pickups, 5 drifters (jellyfish sting, octopus, squid, cuttlefish, sea turtle), their items/cooking/recipes, coral polyp shading. Wraps `seaScatter` |
| `engine/js/66-decay.js` | Food spoilage (per-slot age, `rot` hours per item, rotten food, flies around containers and the player) and rain putting out unsheltered fires (`fireShelter`, `fireRain`) |
| `engine/js/98-dew.js` | Dew: droplet meshes on leaves within 3.2 m (dielectric shading — Fresnel, sun glint, refracted-light crescent); the dew amount itself is `TERR_U.uDew` (set in `41-terrain-light.js`) and drives leaf/grass sparkle in `envPatch` and the ground shader |
| `98-music.js` | Per-terrain music — 12 procedural jazz songs (`MU_SONGS`: caves ×3, canyon, conifer, drylands, jungle, coast, mountains, cliff, wetland, underwater) chosen by `musicRegion`, weather variants (`musicWx`: dry = higher/straighter, rain = lower/slower). Instruments are rendered sample buffers (additive piano, Karplus-Strong bass/guitar/fretless, modal xylophone, synthesized drum kit) plus subtractive horns (`muHorn`: trumpet/alto/tenor/trombone with formants, breath, scoops, vibrato). Jukebox in settings (`pJuke`/`pJukeW` → `musicJuke`); `muWarm` pre-renders samples; `MUS.off` pauses the scheduler for offline tests |
| `engine/js/98-savanna.js` | Dense golden savanna grass around the player (`SAV`, smooth-terrain islands, SCRUB / dry MEADOW): instanced tufts in three LOD rings (20/50/110 m), wind-wave vertex shader, rebuilt over several frames (`savJob`), pickable (`FLORA_PICK.savgrass`). |
| `engine/js/98-surface.js` | Hides everything above ground while the player is fully inside the underground world: `SURF.when` (conditions), `surfTick` (decides `SURF.hide`), `surfMask`/`surfUnmask` (turn `visible` off only while `renderFrame` draws the scene, then restore), `surfList` (finds surface meshes). `99-main.js` skips draw-only updates while hidden. |
| `engine/js/96-foam.js` | Sea-foam pattern texture (`foamTex` — tileable bubble-film network + clumps, rank-equalised so a coverage value maps straight to a threshold). The foam itself is drawn by the water shader (`waterMat`, 20-terrain.js) on the sea surface: swash edge, shoreward breaking bands, lace, cliff-base wash — so it can only appear where water is |
| `engine/js/97-temples.js` | **Temples** (terrain v8): a stepped jungle temple at the island's middle (site picked near the land centroid, ground flattened before resources are placed — `templeLandSite`) and a Greek-style sunken temple on a 30–45 m ledge at a trench edge (`templeSeaSite`, after `shapeSeabed`). Stone blocks are oriented boxes for collision (`templeFloor` / `templeSolid`, called first from `coastFloor` / `coastSolid`). Chests and urns are one-time picks in `TEMPLE.picks` (FLORA_PICK `tchest`/`turn` · `once` · `loot` → `templeLoot` · saved as `temples`). Platinum rings come only from the sea temple on v8. Also `thinOpenRocks` (thins outcrops/pebbles in flat open ground) and `yieldK` (more yield high up, on steep ground, in caves/underground and deep water) |
| `engine/js/97-wildlife.js` | Bird flocks, nests with eggs, beehives with honey, the slingshot, tree climbing, and ambient insects (butterflies, fireflies, dragonflies, bees) |
| `engine/js/97-mob-rigs.js` | **Monster bodies**, ported from the arenas: the crawler module (`CRW`, `makeCrawler`/`placeCrawler`/`stepCrawler` — crawler_arena verbatim except `SIZE` 1.0 and ground height via `crwGround`), the shared gargoyle rig block (`GARG_J` … `gargDraw`; temporaries renamed `_gaV`/`_gaM` to avoid 72-gear.js — `tools/garg-rig.mjs` does NOT update this copy), and GLB parsers `parseGLB_garg`/`parseGLB_mob`. Model data lives in `data-mob-crawler.js` / `data-mob-gargoyle.js` / `data-mob-mimic.js` (base64 — do not read). Also the **Arctos (bear) shared rig block** from bear_arena, verbatim but wrapped in a function that rebinds the arena settings `P`/`Q` to `BEAR_P`/`BEAR_Q` (main-game `P` is the island params) and exports only `bearBody`/`bearDraw`/`bearHitCaps`/`BEAR_CX`/`BEAR_CAPR` — `tools/bear-rig.mjs` DOES update this copy. Data: `data-mob-bear.js` (`BEAR_GLB`, vertex colours), `data-mob-wyvern.js` (`WYV_GLB`, fireball `WYV_FB_GLB`). |
| `engine/js/97-mobs.js` | **Monsters** (terrain v8, global `MON` — `MOBS` is the day-spawn table in 80-player.js). Lairs (`mobsSites` — caves beside lush forest, made lightless via `c.dark`), pooled bodies (`mobsBuild`: 2 crawlers, 6 gargoyles, 3 skinwalkers), daily power-level roster (`mobRoster` — `rollSpawns(day, seeded rnd, powerBudget×MON.k)` from 80-player.js; per-species weight = constant `c` × `mobFit(power, day)`; held species eat budget but never spawn; habitats `mobHabitat`; crawlers (power 20) each get a free cave lair), spawner that dresses nearby roster entries in pooled bodies and writes position/hp back on despawn (`mobSpawner`), AIs (`crawlTick` sleep/roam/hunt/return · `gargTick` wander/chase/prep/dash/stun · `mimTick` wander/chase/spawn/stun with two hands `mimHand` grab/whip and spiderlings — same as mimic_arena), hit proxies registered in `CREATURES` (`mobProxy` — getters into the body; one hit per body per frame), damage/flinch with no knockback (`mobDamage`), camera shake (`mobCamera`), separation (`mobSeparate`), synthesized cries (`mobVoice`), lootable corpses (`MON.picks` → `FLORA_PICK.mobloot`), lair-forest yield bonus (`mobLairBonus` → `yieldK`). **Arctos** (`bearMake`/`bearSpawn`/`bearTick` — bear_arena `updateB` verbatim: wander → 4-legged chase at run×1.3 → rearing slam (`BEAR_P`/`BEAR_Q`) → stun; conifer/scrub/rock biomes; 11 hit spheres from the bone capsules). |
| `engine/js/97-sheep.js` | **Sheep** (rigged from a Meshy FBX by `tools/sheep/rig.py`; model in `data-mob-sheep.js`). Herds of 3–5 in meadow/scrub around the player, graze/walk/alert/flee (whole herd panics when one is hit or charged), procedural diagonal-pair gait, head/ear/tail motion, bleat (`mobVoice('baa')`), corpse loot (mutton 2 · wool 3) and live shearing (`FLORA_PICK.sheepshear`, `live` picks — empty hand + a blade carried, every 2 game days). Adds items `meat_mutton`, `wool`, `bandage_wool` and recipes `cord_wool`, `bandage_wool`. Independent of the monster-count setting and terrain version; called from `mobsBuild`/`updateMobs`. |
| `engine/js/97-animals.js` · `data-animal-meshes.js` · `data-animal-coats.js` · `data-animal-clips.js` | **Wildlife** — cow · deer (doe/stag) · boar (+piglets) · wild sheep · hare · pheasant · frog · lizard · shark. User STLs rigged by `tools/animals/rig.py` (straightened rest pose, geodesic voxel weights, two LODs); per-species coats (61 species, colours sampled from CC photos by `tools/animals/coats.py`, markings painted at load from bone regions); keyframed clip tables from `tools/animals/clips.mjs` blended by speed and perturbed per animal/stride. At most 7 edible land animals around the player; 2-min respawn cooldown per kind after a kill. Data files are base64/tables — don't read. |
| `engine/js/97-wyvern.js` | **Ashscale wyvern** — wyvern_arena wrapped in a factory (`wyvMake(S)` — one instance with its own state/bones; shared model `wyvShared`; pool `WYVS` of two; exports `wyvBuild`/`wyvReset`/`wyvTick`) so its short globals (`W`, `BONE`, `bone`, `rotBone`, `REST`…) do not clash. The pose block is verbatim (`tools/wyv-sync.mjs` updates it). Where and how many come from the daily power-level roster (`mobRoster` in 97-mobs.js); circles its roster spot; dive, fireball, claw/bite solved on the real bones, swell-and-explode death, loot. Hit spheres sampled every 1 m along the bone capsules (72 proxies in `CREATURES`). Buildings are not targeted yet. |
| `engine/js/98-bag.js` | The full-screen **bag screen**: inventory (icon · name · count) + selected-item panel (actions, quick slots, what you can make right now, buttons to the dictionary / the craft tree) + crafting |
| `engine/js/98-player-body.js` | **Player body + third person** — decodes `PLAYER_MESH` (`data-player-mesh.js`, base64 — do not read; built by `node tools/player-mesh.mjs` from the user's Meshy FBX `meshes/player/Player1.fbx`): 17 bones, 3 materials (black shiny trousers, white fabric shirt, white cartoon skin) plus a black back-face outline. Poses are built from target directions each frame (`pbTarget` → `pbApply`; walk/run phase from distance, crouch-walk, kneel, roll on dash, jump, swim, climb, punches, gun aim, chop, eat, torch); held item follows the right hand (`pbHold`). `punch(side)` (P/O) reuses `meleeResolve` with a `FIST` weapon. Third-person camera moves only while rendering (`tpvBegin`/`tpvEnd`, called from `renderFrame` in 45-sky.js) — all game logic still reads the first-person `camera`. Toggle `view` (K), saved in `castaway.view`. |
| `engine/js/98-bots.js` | **AI players** imitating future multiplayer users (`BOTS`, default 6, `?bots=N` 0–16). Each bot is a `pbMakeBody` body driven by its own state (`pbState`) — tasks: walk/run (occasional roll), walk to a forest trunk (`FLORA.*.cols`) and chop, walk to a rock prop and mine, gather (kneel), eat, hop, shadow-box, look around with a gun, torch at night, turn and wave when the player comes within 7 m. Visual only: never changes the world, not saved, not in `CREATURES`. Kept around the player (respawn behind the player past 420 m; frozen and hidden past 260 m); shadows receive-only; outline off past 60 m, name tag (`makeTagSprite`) off past 45 m. Group `BOTS.group` is in `surfList`. |
| `engine/js/99-main.js` | The frame loop (`loop()`), and the five calls at the very end that start the game |

## Things added on 2026-10-13 (short map)

- **World scale** — `GCELL` / `setWorldScale` in `00-core.js`, `worldRescale` in `10-worldgen.js`. Islands are generated at 1.92 km
  and scaled uniformly (`P.ws` 1–6; new islands use 6 = 11.5 km); `CELL`, `WORLD`, `HALF` are variables now.
  `island_world.html?ws=2` starts with a smaller island (the CI smoke test uses it).
- **Terrain version** — `P.tv` in `00-core.js`. 2 adds the carved landforms, caves and cliff rocks; 3 adds sub-cell ground relief
  (`RELIEF` in `10-worldgen.js` — `heightAt()` returns it); 4 adds sea trenches (`seaTrenches` — canyons out of fjord mouths and rifts across the shelf). Saves without it load as 1 and regenerate the exact old island.; 5 adds per-biome slope limits (`biomeSlopes`), coastal salt marsh, coast features (34-coast.js), geothermal features (35-geo.js) and waterfalls (36-falls.js); 6 moves ores into caves (`oreToCaves` — only bog iron stays in the marsh), turns the leftover surface ores and some lowland granite into basalt / limestone (`karst`) / sandstone by local geology (`surfaceRocks`), and rejects cave sites where the hillside rises into a room (`bulge` in `caveSites`); 7 adds the reservoir waterfalls (36-falls.js) and the underground world (96-underworld.js)
  Anything that changes what the seed produces must sit behind this flag.
- **Near-field ground** — `terrainPatch` / `TPATCH` in `20-terrain.js`: a 0.75 m grid within 46 m of the camera, placed by the vertex
  shader from the elevation texture plus the relief (the same surface `heightAt()` returns); the base terrain discards that disc.
- **Ground lighting** — the ground shader (`gndTerrainFrag` in `22-ground-textures.js`) recomputes the sun term per pixel from relief
  and photo-texture normals, with canopy shade, wetness and a specular sheen. Height-dependent haze is in the fog chunk (`90-init.js`);
  the camcorder pass (`46-camcorder.js`) renders to a half-float target and rolls highlights off above 0.8.
- **Level of detail and automatic quality** — `updateTileVis`, `QUAL` in `30-props.js`; oak/fir pick a level per tree by distance (`TL`, `tlEval`/`tlRepack`/`tlThin` — own limbs within 45 m, then the tree's own thinned limbs/leaves, picture beyond 125 m).
- **Bag screen** — `98-bag.js` (two tabs, tooltips, recipe detail), `drawInv` / `invChip` in `50-items.js` (categories, pockets),
  `drawCraft` / `craftEdges` in `55-craft.js` (skill tree).
- **Everything is interactable** — `FLORA_PICK` (`95-flora.js`), `SEA_PICK` (`96-sea.js`), `RUBBLE.picks` (`30-props.js`).
- **Presets** — `presets/presets.js` (graphics and island presets shown in the settings panel).
- **Research and measurements** — `docs/graphics-engines.md`.

## Rules of thumb when editing

- **Load order matters.** A file may *call* functions from any other file at run time,
  but code that runs immediately while a file loads can only use things from files above it.
  New systems are easiest to add as a new file just above `99-main.js`.
- **Do not change what world generation draws from the seed** (`10-worldgen.js`,
  and the resource table order in `00-core.js`). Saves store only what changed on top of a
  world rebuilt from the seed. New world content should use its own random stream — see how
  `96-sea.js` and `RUBBLE` place things from a hash of the grid cell instead.
- Per-frame work goes through `loop()` in `99-main.js`. While the inventory, crafting,
  or dictionary is open, the world part of the loop is skipped (`uiHold()`).
- After editing, `node --check engine/js/<file>.js` catches syntax errors before you open the browser.
- When testing through a local server, use `python3 tools/serve.py` (it tells the browser never to cache).
  With the plain `python3 -m http.server` the browser keeps old `.js` files and an edit can look like it did nothing.
- In three.js r128 one material has one shader. Do not share a material between an `InstancedMesh` and a plain `Mesh`,
  and give every `InstancedMesh` that shares a material an instance colour (`setColorAt`) — otherwise drawing crashes.

## C / WebAssembly — not done yet

No C code is in the game and no compiler has been installed. What was measured instead (Apple M1):

| Opening the game (building an island) | Before | Now |
|---|---|---|
| First load | 9.4 s | 4.6 s |
| Re-rolling an island | — | 2.7 s |
| Memory after loading | 588 MB | about 240 MB |

The time came from JavaScript that did not need to run at all: every tree's branches and leaves (3.2 million
instances) were built up front, and are now built per 64 m tile only when you walk near it; rock shapes used
`Math.hypot` in their inner loops. What is left of island generation is erosion and rivers (about 1.3 s) plus
clouds (0.5 s). That 1.3 s is the only part a C port could shorten, and a port has to give bit-identical islands
(saves rebuild the island from its seed) and be embedded as base64 (`.wasm` cannot be fetched from `file://`).

## Where the frame time goes (measured on this Apple M1, F3 panel)

| Part | Time per frame |
|---|---|
| All game logic in JavaScript (sky, weather, light bookkeeping, world, player, HUD) | about 0.25 ms |
| three.js submitting ~390 draw calls (before the new plants were added) | about 5 ms |
| Everything else | the GPU running pixel shaders |

So the lag is pixel-shader cost, not JavaScript speed. The fix that mattered was replacing the ground
shader's procedural noise (dozens of noise evaluations per pixel) with texture lookups of real photos.
The camcorder view now draws the world at 480 lines instead of the full window, which cuts that pixel work to a fraction.
If it is still slow: Tab → **캠코더** 360줄, then lower **그림자** (shadows) and **시야** (view distance).

## Third-party code and images

- `engine/three.min.js` — three.js r128, MIT licence.
- Ground and rock photos in `engine/js/data-ground-textures.js` and `engine/js/data-rock-textures.js` — from Poly Haven (polyhaven.com), all **CC0**
  (public domain): `sand_01`, `leafy_grass`, `forest_leaves_02`, `forrest_ground_01`, `rock_boulder_dry`,
  `ganges_river_pebbles`, `brown_mud_03`, `coral_gravel`. Downscaled to 512 px.
- Cave photos in `engine/js/data-cave-textures.js` — ambientCG (ambientcg.com), all **CC0**: `Rock017`, `Rock047`, `Rock028`, `Rock052`, `Rock036`, `Ground051`. Downscaled to 512 px.
- Ideas (not code) taken from the engines in `graphics/`: zone-based flocking from
  three.js's `webgl_gpgpu_birds` example (MIT) for fish schools; fbm colour mixing from
  Babylon.js's procedural grass texture (Apache-2.0) for biome ground textures; stepped
  "toon" light bands, as in Godot's toon diffuse mode (MIT), for rocks.
- Nothing was copied from `examples/` (two of those are decompilations of commercial
  Nintendo games; the others are a Unity patch tool and a small JavaFX game).
