# Droplet: The Doomsday Battle

[中文](BRIEF.md) | **English**

**V2** The Chinese and English films each run for 100 seconds, with separate eight-second end cards. All four compositions use 1920×1080 at 30 fps.

## What it's about

Adapted from the "Doomsday Battle" episode of Cixin Liu's *The Dark Forest* (the second book of *Remembrance of Earth's Past*): more than two thousand human stellar-class warships, lined up like a wall, are pierced one after another by a 3.5-metre, weaponless, mirror-smooth droplet.

**This is an unofficial fan adaptation**, unrelated to the author, the publishers or any film/TV adaptation. The plot and setting come from the novel; every image is designed here, not based on the animated series, the TV series or any other fan work. All captions are our own words; the film quotes the novel only once (one sentence, credited).

## Storyboard (100 s, no narration; captions + music + sound effects)

Captions below are translations of the Chinese cut. The English cut has its own wording, in `compositions/en.html`.

| Time | Picture | Caption |
| --- | --- | --- |
| 0–5.6 s | Flying along the belly of a warship: the hull passes overhead like a ceiling — deck after deck, rows of portholes, turrets; the whole fleet in the distance. | More than two thousand human stellar-class warships, lined up in a wall 100 ships long and 20 wide |
| 5.6–12 s | A double-ring ship outside the formation in silhouette, the Sun emerging from behind its hull. Title. | Droplet / The Doomsday Battle |
| 12–19 s | The droplet hangs in front of the fleet; the camera pushes in. | What they are here to intercept is a Trisolaran probe: 3.5 m long, shaped like a droplet |
| 19–26 s | Around to the other side: its mirror reflects the Milky Way, the Sun and the whole fleet. | Its surface is a perfect mirror, at a temperature close to absolute zero |
| 26–38 s | Magnifying the surface until the mirror fills the frame — still not a single bump. | Magnified ten million times, it is still perfectly smooth / Its particles are locked by the strong interaction, a hundred times stronger than the toughest material in the Solar System |
| 38–44.2 s | The droplet turns toward a corner of the formation. A ring lights up at its tail; it launches. | Then a ring of light appeared at its tail |
| 44.2–51 s | On the deck of the first ship, the *Infinite Frontier*, looking at the bridge; the droplet pierces it and a nuclear fireball engulfs the ship; the droplet goes through the column ship after ship. | It has no weapon. It just rams |
| 51–54.9 s | Along the side of the 23rd ship in the column: fire approaching, a silver streak through the fuel section below the hull number, heat spreading along the plate seams, then the blast. | At about 30 km per second, through one warship after another |
| 54.9–60.5 s | The chain of fire reaches the end of the column; the droplet turns back through a sharp angle and burns back along the next column. | The hundred ships of the first column were all destroyed within 1 minute 18 seconds |
| 60.5–70.5 s | The camera passes a turning ship and cuts overhead as fire climbs column by column; a laser beam is reflected off the droplet as a flash. Then riding with a fleeing warship as rows of fire catch up behind it, until it is pierced too. | Lasers were reflected; railguns only slowed it slightly |
| 70.5–76.4 s | Wide: the whole wall has burned down to a dark-red band of embers. | Twenty minutes later, more than a thousand warships had been destroyed |
| 76.4–81 s | Looking back along the *Bronze Age*, the *Quantum* a little farther off, the burning formation behind. The counter stops at 2. | Only two warships escaped |
| 81–91 s | Half a circle around the droplet: its mirror is full of fire. It turns to the Sun, its ring lights up, and it flies away. | The droplet is unharmed / It turns and flies toward the Sun |
| 91–100 s | Embers and the Sun. A quotation card, then title and source. | (quotation, credited to the novel) |

The separate end card credits the novel, explains how the picture and score were made and closes with the creator’s name.

Sources for every caption, number and ship name, and what was simplified, are in [SOURCES.en.md](SOURCES.en.md).

## How the picture was made

- **Five ship designs** share a propulsion section and central frame. The line, ring, split-bow, dock and twin-tower designs each have three levels of geometry for distant views, medium shots and close-ups.
- **Form shading beats detail shading**: neighboring plates differ very little in tone; light and dark come mostly from the turns of the form and shadows.
- **Lighting** uses separate sun shadows and ambient occlusion for each design. Cool bounce light separates the silhouettes. The camera ship gets a fresh shadow map after turning.
- **Weathering**: grime, wear, painted hull numbers, identification stripes.
- **Close cameras, backlit angles preferred**: flying under the belly, looking at the bridge from the deck, the dark side of the hull, hull-number close-ups.
- **Damage is painted on the hull**: a molten hole with a white-hot rim where it's pierced, heat spreading out along the plate seams — dark red, then orange, then white — and only then the fusion fireball.
- **2.39:1 widescreen**, with slight chromatic aberration, vignette, grain and a grade. Captions sit in the lower black bar.
- Science-fiction films were referenced only for technique (lighting, camera placement, conveying scale), never for any film's ship designs.

## Sound

- **Score** in `tools/score.py` opens with D–A–E on horn. Harp answers in reverse over the mirror shots. The first blasts come 0.75 seconds apart, followed by short strings grouped 3+3+2. In the aftermath the horn ends on F and the cello takes over.
- **Sound effects** combine synthetic resonance and noise with recorded gong and drum textures. Pitch, balance and treble change with distance during flybys.
  - Piercing: a rush of air, the impact, dozens of resonant modes of a metal hull, tearing, a low thud; then the wound vents, louder as it burns.
  - Explosion: the initial crack, the shock wave, rolling tails that decay at different rates per band, secondary blasts, crackling debris.
  - Distance follows the camera: each sound's level and muffling depend on how far the ship is from the camera; in the shots riding alongside a ship, real distances are used.
- `sound.py` contains a copy of the fleet algorithm (`fleet()`) using the same random generator and call order as `film.js`, to know where each ship is and when it is pierced. If you change the fleet layout, escape directions or piercing order in `film.js`, change it here too.

## Files

| Film | Entry file | Length | Sound |
| --- | --- | --- | --- |
| Chinese film | `index.html` | 100 s | `assets/sound.wav` |
| English film | `compositions/en.html` | 100 s | `assets/sound.wav` |
| Chinese end card | `compositions/end.html` | 8 s | `assets/end.wav` |
| English end card | `compositions/end-en.html` | 8 s | `assets/end.wav` |

- `film.js`: all the 3D. The two-thousand-plus warships share one shader; when each is pierced and explodes is computed once up front, and the shader only looks at time. Camera moves live in `SHOTS`; the last pass is a full-screen film look.
- Each frame is rendered several times and averaged (`SS` in `film.js`, default 8; a shot can set its own `ss` in `SHOTS`), with sample times spread across the exposure (1/60 s by default) (motion blur) and the image jittered by under a pixel (anti-aliasing). Render time multiplies by this number.
- `ship.js`: procedural warship geometry.
- `lookdev.js`: temporary cameras for inspecting models; normally `null` — confirm before rendering.
- The end-card background is the film's 91.6–97.2 s slowed to 0.7× (`data-t0`, `data-tk` on the canvas).
- `tools/stage.sh`: `check` and `snapshot` only see `index.html`; to check an entry in `compositions/`, this copies the project to a temp folder.

## Known limitations

- Chinese text uses the macOS system font PingFang (hence the `font_face_local_only` warning); other systems fall back to other fonts.
- GSAP loads from a CDN, so rendering needs network access.
- The first mix requires a connection to download pinned VSCO 2 instrument samples. See the README.
- Sound was checked by numbers and spectra only; the maker can't hear it.
