# Neon Lab

A retro-neon browser game for revising **UK KS3 maths**. Merge like terms, crack factor
locks, nail decimal rounding and learn your index laws — all wrapped in a synthwave
arcade shell.

Built with plain **HTML, CSS and vanilla JavaScript**. No build tools, no frameworks, no
dependencies — it runs straight from a static host like GitHub Pages.

## Play

Open `index.html` in any modern browser, or (if GitHub Pages is enabled) visit:

```
https://mrl832.github.io/Neon-lab/
```

## Features

- **Dark synthwave theme** — deep navy backdrop, cyan / magenta / lime neon accents and glow effects, monospace headings.
- **Mobile & desktop friendly** — responsive layout with large, snappy touch targets.
- **Five modes** with three difficulty levels each (Easy / Medium / Hard).
- **Combo scoring** — consecutive correct answers build a streak multiplier (up to ×5).
- **3 lives (hearts)** and a per-question countdown bar.
- **Procedural sound effects** via the Web Audio API — merge chime, correct ping, wrong buzz and a level-up chord, with a mute toggle.
- **High scores** saved per mode and difficulty in `localStorage`.
- **Game Over summary** showing final score, accuracy and any missed questions with the correct answer.

## Game modes

| Mode | Mechanic | What it rehearses |
|------|----------|-------------------|
| **Like Terms** | Tap two matching tiles to merge them (e.g. `3x + x → 4x`) | Collecting like terms; Hard adds negatives and 0-cancellation |
| **Powers** | Pick the card matching the target value/expression | Evaluating powers and the index laws (`x² × x³`, `x⁶ ÷ x²`, `n⁰ = 1`) |
| **Rounding** | Tap the correctly rounded value | Rounding to whole numbers / 1 d.p. / 2 d.p., incl. carry-over traps |
| **Factors** | Tap every factor of the target to crack the vault | Recognising factors and spotting near-factors |
| **Chaos Mix** | Randomly rotates all four modes | Mixed practice, with a bonus every 3 clears |

## Difficulty

- **Easy** — positive `x`, `y` and constants; squares and cubes; nearest whole & 1 d.p.; targets 12–28.
- **Medium** — adds `x²`/`y²` and coefficients up to 9; higher powers and multiplying like bases; 1 & 2 d.p.; targets 28–58.
- **Hard** — negative terms, zero and negative indices, dividing like bases; `.99` carry-over rounding traps; near-factor decoys and targets 62–99.

## Running locally

It's fully static. Either:

```bash
# 1. Just open the file
open index.html

# 2. Or serve it (any static server works)
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Project structure

```
.
├── index.html   # markup: title / game / summary screens + HUD
├── style.css    # synthwave theme, glow, responsive grids
└── game.js      # game logic: generators, rendering, sound, storage, flow
```

## Tweaking the questions

All question generation lives in clearly-commented sections of `game.js`:

- `genLikeTerms()` — Like Terms boards
- `genPowers()` — Powers & indices
- `genRounding()` — Rounding values and distractors
- `genFactors()` + `FACTOR_POOLS` — factor-lock targets

Each generator returns a question object (`prompt`, `choices` with exactly one correct
answer, and a layout), so pools and rules can be adjusted in one place.

## Tech

- Vanilla ES6+ JavaScript, no dependencies
- Web Audio API for sound
- `localStorage` for high scores
- CSS custom properties, grid and flexbox, `clamp()` for fluid sizing

## Licence

Released for personal / educational use.
