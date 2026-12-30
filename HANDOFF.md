# Angus Angling: handoff

Last updated: 2026-12-30, after the sound upgrade (branch `sound-upgrade`). Before it: mobile rendering fixes, Arcade/Realistic fights, star drag and debrief tips (r7, r8), and PRs #1 to #3 (visuals, lure scale, locations, lure detail).

Live site: https://six81-dev.github.io/angus-angling/ (GitHub Actions deploys every push to `main`)

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type check + production build
```

## Status

| Area | State |
| --- | --- |
| Boat (matched to the real Lowe) | Done |
| Six fish species | Done |
| Lures | True to scale with the fish; two small lures added (marabou jig, inline spinner). Worm rig rebuilt; bucktail, jig and spinner have real hair strands |
| Bite size | Done: fish ignore lures too big for their mouth |
| Locations | Done: each has its own banks, landmarks, water and riverbed |
| Water, sky, underwater light | Done |
| Trees, banks, distant hills | Done |
| Sound | Done: recorded clips, live reel and drag, ambience per location and weather, volume sliders. **Mix not yet judged by ear** |
| Fights | Arcade and Realistic modes, star drag, debrief tips. Research behind it is in `RESEARCH_FIGHT_BEHAVIOR.md` |
| Post-processing and quality scaling | Done, **not yet checked on real hardware** |
| Bridge, town, lighthouse, cathedral | First pass done: weathered steel and gussets, brick and clapboard buildings, lighthouse siding and windows, cathedral window surrounds |

## Check first

- [ ] Listen to the sound mix on phone speakers and on headphones. It was checked by recording the game's output and reading levels and spectrograms, not by ear.
- [ ] Frame rate on a real PC and a real phone. All testing so far used software rendering, where a full-quality frame took about 4-5x as long as before the overhaul. A graphics card will behave differently.
- [ ] Automatic quality scaling on a slow device (see Performance).
- [ ] Bite rates by hand. In a small simulation (6 casts per lure at two locations) every lure got bites; bucktail and inline spinner were slowest, about 1 cast in 3.
- [ ] Underwater camera. It sits much closer now so the smaller lures can be seen.
- [ ] A catch played by hand. The scripted run held line tension steady, drained the fish's stamina and forced the jump.
- [ ] Portrait layout on a phone.

## Where things live

| File | What it does |
| --- | --- |
| `src/game/world/FishAnatomy.ts` | Fish body, jaw, eyes and fins, built in code |
| `src/game/data/fishAnatomy.json` | Fish profiles and landmarks, shared by the mesh and the skin bake |
| `src/game/world/FishSystem.ts` | Fish assembly, fin layouts, AI and fight behaviour |
| `src/game/data/spots.ts` | Everything that differs between locations (`scene` on each spot) |
| `src/game/data/lures.ts` | Lures, including real length and bite size |
| `src/game/data/biteSize.ts` | Which fish can take which lure |
| `src/game/world/Landmarks.ts` | Town buildings, farm, dam, park |
| `src/game/world/SurfaceDetail.ts` | Steel, clapboard, concrete and shingle textures |
| `src/game/audio/SoundEngine.ts` | All playback: volumes, surface muffling, reel, drag, lure and fight sounds |
| `src/game/audio/SoundBank.ts` | List of clips, and loading |
| `src/game/audio/ambience.ts` | What you hear at each location and in each weather |
| `src/game/world/LoweBoat.ts` | The boat |
| `src/game/world/LureRenderer.ts` | Lures, fishing line and line wake |
| `src/game/world/Environment.ts` | Water, riverbed, banks, bridge, landmarks, weather, splashes |
| `src/game/world/WaterOptics.ts` | Underwater absorption and caustics, added to standard materials |
| `src/game/world/PlanarReflection.ts` | Mirrored render used by the water |
| `src/game/world/SkyShader.ts` | Sky and clouds |
| `src/game/world/Foliage.ts` | Trees, bushes, reeds, distant ridges |
| `src/game/render/GradePass.ts` | Sun shafts, colour grade, vignette, grain |
| `src/game/render/mergeStatic.ts` | Merges unmoving meshes that share a material |

## Locations

| Spot | Look |
| --- | --- |
| Walking Bridge | Teal water, bridge ahead, town and lighthouse behind |
| Nashwaak Confluence | Clear green shallows, gravel bars, reeds, farm on the far bank |
| Mactaquac Tailrace | Fast blue water with foam streaks, dam and spillway, spruce valley, big boulders |
| The Green | Amber, silty water, rows of elms, park wall and path, cathedral |

To change one, edit its `scene` in `spots.ts`. `Environment.applySpot()` applies it.

## Lure and fish scale

- Fish and lures share one scale: real inches x 0.0254 x 1.25. Set a lure's size with `lengthIn`; don't scale the model by hand.
- `biteIn` is the part a fish has to fit in its mouth, so a worm rig can be long but still easy to eat.
- `biteFit()` returns 0 to 1 and multiplies the fish's interest. The mouth sizes per species are tuned by feel, not measured. Example: an 8" perch ignores the crankbait, bucktail, jerkbait and swimbait, and takes the jig or worm rig.
- `createHairClump()` makes hair and feather tufts. Use it with single-sided materials that have `vertexColors: true`.
- The worm is one skinned mesh with ten bones (`buildWorm()`). Its relaxed curl is `WORM_REST`, and the wriggle is added on top.
- New lures reuse an existing lure's behaviour through `family`.

## Sound

- Clips were made with ElevenLabs (about 370 credits). Raw files and their prompts are in `scripts/source/audio/`. After changing one, run `python3 scripts/prepare_audio.py` (needs ffmpeg and numpy), which trims, levels and pads them into `public/audio/`.
- The reel, drag and line strain are synthesized in code so they follow the player. Most other sounds have a synthesized stand-in that plays if a clip hasn't loaded.
- Each sound plays on a bus (`air`, `water`, `gear`, `ui`, `ambience`, `depths`). `applySurface()` sets how each one changes when the camera goes under.
- To add a clip: put the raw file in `scripts/source/audio/`, run the script, add it to `CLIPS`. Loops also need the exact length the script prints.
- Only the current location's ambience loads, to save memory on phones.
- Volume and mute are saved under `angus-angling-sound`, separate from the catch log.

## Things that will bite you

- **Materials with `userData.metresPerTile`** need `applyWorldUVs(root)` run on their group, or the texture stretches.
- **Changing weather or spot resets the haze colours.** `applyWeather()` restores the underwater set if the camera is submerged; keep that call last.

- **The bow points to +Z, so starboard is -X.** The console and the navigation light colours depend on this.
- **Changed `fishAnatomy.json`?** Re-run the fish bake, or the painted eyes, lips and gills won't line up with the mesh.
- **`mergeStatic` removes the original meshes.** Any new moving part on the boat must go in the `keep` list at the end of the `LoweBoat` constructor.
- **New submerged objects** need `enableWaterOptics(object)` to get caustics and depth colour.
- **`getWaterWaveHeight()` and the `wave()` function in the water shader are meant to match.** Change one, change both. The shader's first wave also scales with current speed, so they already differ slightly.
- **`getRiverbedHeight()` drives everything on the bed and banks:** terrain, trees, water depth, collisions and sonar.
- **In shaders,** clamp the base before `pow()` and keep `smoothstep()` limits in ascending order. Both caused visible bugs, including large black areas when bloom spread a bad pixel.
- **Judge custom shaders through the full post-processing chain.** Rendered directly they look far too dark, because tone mapping happens in `OutputPass`.

## Regenerating textures

```sh
pip install numpy opencv-python-headless
python3 scripts/bake_fish_textures.py          # fish skins, normals, fins
python3 scripts/bake_environment_textures.py   # water normals, caustics, leaves
```

Source photos are in `scripts/source/`. The outputs in `public/textures/` are committed, so a normal build doesn't need Python.

## Performance

`GameEngine.governQuality()` steps down when frames average over 25 ms for about 1.5 s. It never steps back up during a session. Touch devices start at level 1.

| Level | Pixel ratio cap | Extra scale | Reflection |
| --- | --- | --- | --- |
| 0 | 2 | 1.00 | every frame, 50% size |
| 1 | 1.5 | 0.92 | every frame, 40% size |
| 2 | 1.2 | 0.82 | every 2nd frame, 35% size, antialiasing off |
| 3 | 1 | 0.72 | every 3rd frame, 30% size, antialiasing off |

In software rendering, level 3 took a bit over a quarter of the time of level 0. If it's still too slow, the first things to try are fish triangle count (about 9,000 each), fewer reeds and trees, and a smaller shadow map.

## Decisions

- The boat's real registration number is left off because the repo is public.
- The trolling motor stays deployed, although the reference photo shows it stowed.
- The small bow seat was removed because the real boat doesn't have one.
- River banks were lowered from steep hills to a rolling terrace, closer to the real Fredericton riverfront.
- The season is mid-October. Tree colours are the palettes in `rebuildShorelines()`.

## Next ideas

1. Landed fish: hold it in hands or a net instead of floating above the deck
2. Cathedral: tracery, buttresses, more roof detail
3. Bridge: visible rivets, better deck
4. Fish level of detail at a distance, to save triangles
5. Ospreys: the birds are still very simple
