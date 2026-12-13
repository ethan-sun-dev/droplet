# droplet · Droplet: The Doomsday Battle

[中文](README.md) | **English**

**V2 is a 100-second 3D science-fiction short.** Code renders each frame and plays the original score using recorded orchestral instruments.

Adapted from the "Doomsday Battle" episode of Cixin Liu's *The Dark Forest*: more than two thousand human stellar-class warships, lined up like a wall, are pierced one after another by a 3.5-metre, weaponless, mirror-smooth droplet.

> Code is MIT, original content is CC BY 4.0; commercial use is allowed. **But the novel's story, setting and names are not covered**: this is an unofficial fan adaptation, and permission for the source work is your responsibility before you publish or commercially use a rendered video. See [License](#license).

## The film

- The 2,015 ships use five designs. A double-ring ship emerges in silhouette after the opening flyby. The first ship hit has a twin-tower bridge. Later close-ups reveal an open dock, a split bow and banks of cooling fins.
- The droplet is a mirror reflecting the Milky Way, the Sun and the whole fleet; where it pierces a ship there is a white-hot molten hole, heat spreading along the plate seams before the fusion fireball.
- Close-ups layer synthesized hull resonance with recordings of scraped metal and drum skins. The mix adjusts level, panning and high-frequency attenuation as the camera and fire front move.
- Every caption, number and ship name was checked against the novel; see [SOURCES.en.md](SOURCES.en.md). Storyboard and methods: [BRIEF.en.md](BRIEF.en.md).

## Render it yourself

Neither the rendered films nor the music clips are in the repository; generate them yourself.

**You need:**

- Node.js 22.19 or newer, FFmpeg
- Python 3.10 or later
- Network access while rendering (HyperFrames downloads a headless Chrome on first run; GSAP loads from a CDN)
- The Chinese text uses the macOS system font PingFang. Windows and Linux can render too, but Chinese text falls back to other fonts.

**Steps:**

```bash
git clone https://github.com/ethan-sun-dev/droplet.git
cd droplet
python3 -m venv .venv
source .venv/bin/activate

# 1. Install audio dependencies
pip install -r requirements.txt

# 2. Render the score and effects. The first run caches about 85 MB of instrument samples.
python tools/sound.py
python tools/end_sound.py

# 3. Check and preview (scrub the timeline in the browser)
npm run check
npm run dev

# 4. Render to out/
npm run render:zh         # Chinese film 1920×1080, 100 s
npm run render:en         # English film
npm run render:end        # Chinese end card (also render:end-en)
```

The V2 score lives in `tools/score.py`. The first mix downloads a pinned set of CC0 samples to `tools/clips/` from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE). If you have the earlier MusicGen clips, run `DROPLET_SCORE=musicgen python tools/sound.py` to use them in the film.

The film runs for 3,000 frames. The renderer averages eight samples per frame by default, with sixteen for the opening flyby and twelve for the shot tracking the fire front.

## Layout

```
index.html          Chinese film entry: canvas plus captions, ship-name tags, counter
compositions/       English film en.html, Chinese end card end.html, English end card end-en.html
film.js             all the 3D: fleet, droplet, shot list, piercing and explosions, film look
ship.js             procedural warships
lookdev.js          temporary cameras for inspecting models (normally null)
tools/
  score.py          V2 score, orchestral sample cache and coda
  music.py          legacy MusicGen clip generator
  sound.py          synthesize effects, assemble music, mix → assets/sound.wav
  end_sound.py      end-card sound → assets/end.wav
  stage.sh          check entries in compositions/
assets/vendor/three/  three.js r170 (MIT)
BRIEF.md            what the film is and how it was made (English: BRIEF.en.md)
SOURCES.md          where every claim comes from in the novel, things not to say, simplifications (English: SOURCES.en.md)
```

Code comments are in Chinese.

## Changing it with AI

The film was made together with AI coding tools. To have an AI help you change it, have it read [AGENTS.en.md](AGENTS.en.md) first (Chinese: [AGENTS.md](AGENTS.md)): project conventions, known HyperFrames pitfalls and how to check, usable with any model.

## Tools used

- [HyperFrames](https://hyperframes.heygen.com): renders HTML to video frame by frame (pinned at 0.10.18)
- [three.js](https://threejs.org): 3D (r170, MIT license, bundled)
- [GSAP](https://gsap.com): caption and layout animation
- [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) supplies CC0 instrument samples recorded by Sam Gossner and Simon Dalzell and edited by Elan Hickler.
- numpy, scipy, soundfile: synthesis and mixing

## License

- **Code**: [MIT](LICENSE)
- **Original content** (docs, storyboard, captions written for this film, original visual designs): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Not covered**:
  - The novel's story, setting, names and the one sentence quoted from it belong to the novel's rights holders. This is an unofficial fan adaptation, unrelated to and not authorized by the author, the publishers or any film/TV adaptation.
  - Music clips generated with MusicGen (not in the repository). The model weights are licensed CC BY-NC 4.0; check the terms before use.
  - Third-party files keep their own licenses (three.js: MIT).

See [LICENSE](LICENSE).
