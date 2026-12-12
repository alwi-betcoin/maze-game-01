// shots.js — deterministic screenshot states for The Inkbound Cartographer.
//
// One job: when the page is opened with ?shot=start|play|map|end&seed=N,
// put the run into a fixed, honest mid-game state by actually simulating
// the walk (same stepTo rules as real play), then freeze the clock at a
// display value. Screenshots therefore show the real game, not a mock-up,
// and the same seed always produces the same picture.

import { findPath, distanceField, keyOf, cellOf, openNeighbours } from './maze-generator.js';
import { stepTo, chartedPercent, exitUnlocked, revealAround } from './game-state.js';

export function parseShotQuery(search) {
  const params = new URLSearchParams(search);
  const shot = params.get('shot');
  if (!shot) return null;
  const seed = Number(params.get('seed')) || 1;
  return { shot, seed };
}

/**
 * Walk the true shortest route to a target, one real step at a time.
 * Unless the target IS the gate, route around it: stepping through an
 * unlocked exit mid-pose would flip the run to "won" before its time.
 */
function walkTo(run, target, now, maxSteps = Infinity) {
  const targetIsExit = target.x === run.maze.exit.x && target.y === run.maze.exit.y;
  const blocked = targetIsExit
    ? null
    : new Set([keyOf(run.maze, run.maze.exit.x, run.maze.exit.y)]);
  const path = findPath(run.maze, run.player, target, blocked);
  if (!path) return 0;
  let taken = 0;
  for (const cell of path.slice(1)) {
    if (taken >= maxSteps) break;
    stepTo(run, cell.x, cell.y, now);
    taken += 1;
  }
  return taken;
}

/**
 * Explore like a player would: keep heading for the nearest unvisited
 * cell until the charted percentage reaches the target. This inks a
 * believable trail instead of painting the map by fiat.
 */
function exploreUntil(run, targetPercent, now) {
  let guard = 0;
  while (chartedPercent(run) < targetPercent && guard < 240) {
    guard += 1;
    const dist = distanceField(run.maze, run.player);
    let nearest = null;
    let nearestDist = Infinity;
    for (const [k, d] of dist) {
      if (run.visited.has(k) || d === 0) continue;
      const cell = cellOf(run.maze, k);
      if (cell.x === run.maze.exit.x && cell.y === run.maze.exit.y) continue;
      if (d < nearestDist) {
        nearestDist = d;
        nearest = cell;
      }
    }
    if (!nearest) break;
    // Short hops, re-checking the percentage often, so one long trek
    // cannot overshoot the target charted amount by a whole wing.
    walkTo(run, nearest, now, 5);
  }
}

/** Collect the nearest remaining seal, `count` times over. */
function collectSeals(run, count, now) {
  for (let i = 0; i < count; i++) {
    const remaining = run.maze.seals.filter((_, idx) => !run.sealsGot.has(idx));
    if (remaining.length === 0) break;
    let best = null;
    let bestLen = Infinity;
    for (const seal of remaining) {
      const path = findPath(run.maze, run.player, seal);
      if (path && path.length < bestLen) {
        bestLen = path.length;
        best = seal;
      }
    }
    if (best) walkTo(run, best, now);
  }
}

/** Drop chalk on a few visited junctions, as a careful player would. */
function dropChalkAtJunctions(run, count) {
  const junctions = [...run.visited]
    .map((k) => cellOf(run.maze, k))
    .filter((c) => openNeighbours(run.maze, c.x, c.y).length >= 3);
  const stride = Math.max(1, Math.floor(junctions.length / Math.max(1, count)));
  for (let i = 0; i < junctions.length && run.chalk.size < count; i += stride) {
    const c = junctions[i];
    run.chalk.add(keyOf(run.maze, c.x, c.y));
    run.tools.chalk -= 1;
  }
}

function freeze(run, elapsedMs) {
  run.clockRunning = false;
  run.elapsedMs = elapsedMs;
  run.renderPos = { ...run.player };
  run.autoPath = [];
  run.particles = [];
  run.shakeMs = 0;
  run.message = '';
  run.messageUntil = 0;
}

/**
 * Apply a named shot state. `now` is the frozen render clock main.js will
 * keep using, so glows and the thread line hold still for the camera.
 * Returns which overlay the page should show: 'title' | 'none' | 'won'.
 */
export function applyShot(run, shot, now) {
  if (shot === 'start') {
    run.phase = 'title';
    freeze(run, 0);
    return 'title';
  }

  run.phase = 'playing';

  if (shot === 'play') {
    // Mid-run: two seals inked, half the sheet charted, thread glowing
    // toward the third seal, chalk dropped at junctions behind you.
    collectSeals(run, 2, now);
    exploreUntil(run, 52, now);
    const lastSeal = run.maze.seals.find((_, i) => !run.sealsGot.has(i));
    if (lastSeal) {
      const path = findPath(run.maze, run.player, lastSeal);
      if (path) walkTo(run, lastSeal, now, Math.floor(path.length * 0.45));
      run.threadPath = findPath(
        run.maze, run.player, lastSeal,
        new Set([keyOf(run.maze, run.maze.exit.x, run.maze.exit.y)]),
      );
      run.threadUntil = now + 4500;
      run.tools.thread -= 1;
    }
    dropChalkAtJunctions(run, 4);
    freeze(run, 83400); // 01:23.4 on the clock
    return 'none';
  }

  if (shot === 'map') {
    // Late run: every seal gathered, gate open, lantern flare just fired
    // and the thread lit toward the exit — the minimap nearly full.
    collectSeals(run, run.maze.seals.length, now);
    exploreUntil(run, 70, now);
    const path = findPath(run.maze, run.player, run.maze.exit);
    if (path && path.length > 10) {
      // Approach the gate but stop well short of stepping through it.
      walkTo(run, run.maze.exit, now, Math.min(Math.floor(path.length * 0.4), path.length - 5));
    }
    revealAround(run, run.player.x, run.player.y, 4);
    run.flareCell = { ...run.player };
    run.flareUntil = now + 900;
    run.tools.flare -= 1;
    if (exitUnlocked(run)) {
      run.threadPath = findPath(run.maze, run.player, run.maze.exit);
      run.threadUntil = now + 4500;
      run.tools.thread -= 1;
    }
    dropChalkAtJunctions(run, 5);
    freeze(run, 167200); // 02:47.2
    return 'none';
  }

  if (shot === 'end') {
    // Finished run behind the summary card: efficient route, gate reached.
    collectSeals(run, run.maze.seals.length, now);
    exploreUntil(run, 38, now);
    walkTo(run, run.maze.exit, now);
    dropChalkAtJunctions(run, 3);
    const wonMs = 192600; // 03:12.6
    freeze(run, wonMs);
    run.phase = 'won';
    run.wonAtMs = wonMs;
    return 'won';
  }

  freeze(run, 0);
  return 'none';
}
