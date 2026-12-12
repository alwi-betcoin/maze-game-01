# maze-game-01

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/alwi-betcoin/maze-game-01/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/alwi-betcoin/maze-game-01/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

## The Inkbound Cartographer

A living-ink labyrinth redraws itself every run, and you are the
cartographer sent to chart it. Explore a procedurally generated maze on a
sheet of parchment: your inked trail and the HUD minimap fill in as you go,
gold **Compass Seals** hide at far dead ends, and the golden **EXIT gate**
stays padlocked until every seal is gathered. Every run is timed and
step-counted, wrong turns cost you, and each level is a bigger sheet with
more seals and more ink blots.

### How to play

- **Move** with WASD / arrow keys, the on-screen D-pad, or **click** any
  charted square to auto-walk there.
- Gather all Compass Seals (3 on level 1, more later), then escape through
  the EXIT gate. The objective pill at the top always states the next job.
- The **minimap** only shows ground you have charted — watch the
  "% charted" bar fill as you explore. Fog-hatched squares are uncharted.
- **Ink blots** (dark splats, once charted) cost **+5 seconds** and 250
  score if stepped on. Backtracking inflates your step count.
- Finish a sheet for a summary card: time, steps vs. the optimal seal
  route, % charted, score, and an S/A/B/C/D grade. Best times per level
  are kept in `localStorage`.

### Tools (they change your route, not just your score)

| Tool | Key | Effect |
| --- | --- | --- |
| Chalk mark | `C` | Drop/lift a white marker at junctions so you never loop twice. Limited supply, reusable. |
| Thread of Ariadne | `T` | Lights the true route to the nearest missing seal (or the open gate) for a few seconds. Costs 150 score per use. |
| Lantern flare | `F` | Charts a wide radius around you on the map at once — great before committing to a fork. |

Pause with `P`, restart the sheet with `R`, mute with `M`. Sound effects
are generated with WebAudio — no audio files.

### Scoring

Printed in the HUD, no surprises:

```
score = 10,000 base
      + 500 per seal + 20 per % charted
      − 10 per second − 15 per step
      − 250 per ink blot − 150 per thread use
```

The grade compares your steps against the exact optimal route that
collects every seal and exits (computed by trying every seal order).

### Running it

Static files only, no build step, no network requests. Serve `game/`
with any static server, e.g. `node serve.ts`, then open the page.
Deterministic screenshot poses: `?shot=start&seed=1`, `?shot=play&seed=1`,
`?shot=map&seed=1`, `?shot=end&seed=1`.

### Source layout (`game/src/`)

- `maze-generator.js` — seeded RNG, recursive-backtracker maze with braid
  loops, seal/trap placement, BFS solver, optimal-route calculation.
- `game-state.js` — run state and rules: movement, charting, tools, score.
- `renderer.js` — parchment sheet, ink trail, golden gate, minimap.
- `input.js` — keyboard / mouse / buttons as intentions.
- `audio.js` — generated WebAudio bleeps.
- `shots.js` — deterministic screenshot states, simulated honestly.
- `main.js` — boot, clock, movement smoothing, HUD wiring, level flow.
