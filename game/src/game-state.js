// game-state.js — one run of The Inkbound Cartographer, as plain data.
//
// One job: own everything that changes while you play (where you stand, what
// you have charted, the clock, the step counter, seals, tools, score) and
// the rules for changing it. Rendering and input read this state; they never
// invent their own copy of the truth.

import { generateMaze, findPath, keyOf, cellOf, openNeighbours } from './maze-generator.js';

export const TRAP_TIME_PENALTY_MS = 5000;
export const THREAD_SCORE_COST = 150;
export const TRAP_SCORE_COST = 250;

export function createRun(level, seed) {
  const maze = generateMaze(level, seed);
  const run = {
    level,
    seed,
    maze,
    phase: 'title', // title | playing | paused | won
    player: { x: maze.start.x, y: maze.start.y },
    // Smooth pixel position (in cell units) chasing the logical cell.
    renderPos: { x: maze.start.x, y: maze.start.y },
    facing: { dx: 1, dy: 0 },
    visited: new Set(), // cells actually stepped on — the inked trail
    seen: new Set(), // cells charted on the map (visited + glimpsed)
    chalk: new Set(), // player-dropped markers
    sealsGot: new Set(), // indices into maze.seals
    trapsSprung: new Set(),
    steps: 0,
    backtracks: 0,
    elapsedMs: 0,
    clockRunning: false,
    tools: {
      chalk: maze.recipe.chalk,
      thread: maze.recipe.thread,
      flare: maze.recipe.flare,
    },
    threadPath: null, // cells lit by the Thread of Ariadne, while active
    threadUntil: 0, // performance.now() deadline for the thread glow
    flareUntil: 0,
    flareCell: null,
    autoPath: [], // queued click-to-walk cells
    message: '',
    messageUntil: 0,
    particles: [],
    shakeMs: 0,
    wonAtMs: 0,
    grade: '',
  };
  revealAround(run, maze.start.x, maze.start.y, 1);
  run.visited.add(keyOf(maze, maze.start.x, maze.start.y));
  return run;
}

/** Chart every cell within `radius` (Chebyshev) of a point. */
export function revealAround(run, cx, cy, radius) {
  const { maze } = run;
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (x >= 0 && y >= 0 && x < maze.cols && y < maze.rows) {
        run.seen.add(keyOf(maze, x, y));
      }
    }
  }
}

export function chartedPercent(run) {
  return Math.round((run.seen.size / (run.maze.cols * run.maze.rows)) * 100);
}

export function exitUnlocked(run) {
  return run.sealsGot.size >= run.maze.seals.length;
}

export function say(run, text, now, holdMs = 2600) {
  run.message = text;
  run.messageUntil = now + holdMs;
}

/**
 * Move the player one cell. Returns an event string the caller can turn
 * into sound/particles: 'step' | 'seal' | 'trap' | 'locked' | 'won' | 'wall'.
 */
export function stepTo(run, nx, ny, now) {
  const { maze } = run;
  const fromKey = keyOf(maze, run.player.x, run.player.y);
  const toKey = keyOf(maze, nx, ny);
  const legal = openNeighbours(maze, run.player.x, run.player.y).some(
    (n) => n.x === nx && n.y === ny,
  );
  if (!legal) return 'wall';

  const isExit = nx === maze.exit.x && ny === maze.exit.y;
  if (isExit && !exitUnlocked(run)) {
    say(run, `The gate is sealed — ${maze.seals.length - run.sealsGot.size} Compass Seal(s) still missing.`, now);
    return 'locked';
  }

  run.facing = { dx: nx - run.player.x, dy: ny - run.player.y };
  run.player = { x: nx, y: ny };
  run.steps += 1;
  run.clockRunning = true;
  if (run.visited.has(toKey) && toKey !== fromKey) run.backtracks += 1;
  run.visited.add(toKey);
  revealAround(run, nx, ny, 1);

  const sealIndex = maze.seals.findIndex((s) => s.x === nx && s.y === ny);
  if (sealIndex >= 0 && !run.sealsGot.has(sealIndex)) {
    run.sealsGot.add(sealIndex);
    burst(run, nx, ny, '#e8b33c', 26);
    if (exitUnlocked(run)) {
      say(run, 'Every seal gathered — the golden gate swings open!', now, 3400);
    } else {
      say(run, `Compass Seal ${run.sealsGot.size} of ${maze.seals.length} inked in.`, now);
    }
    return 'seal';
  }

  if (maze.traps.has(toKey) && !run.trapsSprung.has(toKey)) {
    run.trapsSprung.add(toKey);
    run.elapsedMs += TRAP_TIME_PENALTY_MS;
    run.shakeMs = 320;
    burst(run, nx, ny, '#3a2b5c', 20);
    say(run, 'Ink blot! +5s while you wipe the page clean.', now);
    return 'trap';
  }

  if (isExit && exitUnlocked(run)) {
    run.phase = 'won';
    run.clockRunning = false;
    run.wonAtMs = run.elapsedMs;
    run.grade = gradeFor(run);
    burst(run, nx, ny, '#ffd968', 60);
    return 'won';
  }
  return 'step';
}

/** Drop or lift a chalk mark on the current cell. Returns true if changed. */
export function toggleChalk(run, now) {
  const k = keyOf(run.maze, run.player.x, run.player.y);
  if (run.chalk.has(k)) {
    run.chalk.delete(k);
    run.tools.chalk += 1;
    say(run, 'Chalk mark rubbed out.', now, 1400);
    return true;
  }
  if (run.tools.chalk <= 0) {
    say(run, 'Out of chalk — lift an old mark to reuse it.', now);
    return false;
  }
  run.chalk.add(k);
  run.tools.chalk -= 1;
  say(run, `Chalk mark dropped (${run.tools.chalk} left).`, now, 1400);
  return true;
}

/**
 * Thread of Ariadne: light the true route to the nearest missing seal
 * (or the exit once unlocked) for a few seconds. Costs score, so it is a
 * rescue line, not a sat-nav.
 */
export function useThread(run, now) {
  if (run.tools.thread <= 0) {
    say(run, 'The thread spool is empty.', now);
    return false;
  }
  const targets = exitUnlocked(run)
    ? [run.maze.exit]
    : run.maze.seals.filter((_, i) => !run.sealsGot.has(i));
  let best = null;
  for (const target of targets) {
    const path = findPath(run.maze, run.player, target);
    if (path && (!best || path.length < best.length)) best = path;
  }
  if (!best) return false;
  run.tools.thread -= 1;
  run.threadPath = best;
  run.threadUntil = now + 4500;
  say(run, `The thread glows toward ${exitUnlocked(run) ? 'the gate' : 'a seal'} (−${THREAD_SCORE_COST} score).`, now);
  return true;
}

/** Lantern flare: chart a wide radius around you on the map at once. */
export function useFlare(run, now) {
  if (run.tools.flare <= 0) {
    say(run, 'No lantern oil left.', now);
    return false;
  }
  run.tools.flare -= 1;
  run.flareCell = { ...run.player };
  run.flareUntil = now + 1600;
  revealAround(run, run.player.x, run.player.y, 4);
  say(run, 'Lantern flare — the surrounding sheet is charted.', now);
  return true;
}

/**
 * Live score, exactly as printed in the HUD so there are no surprises:
 *   10,000 base
 *   + 500 per seal, + 20 per % charted
 *   − 10 per second, − 15 per step, − 250 per ink blot, − 150 per thread
 */
export function scoreFor(run) {
  const seconds = Math.floor(run.elapsedMs / 1000);
  const threadsUsed = run.maze.recipe.thread - run.tools.thread;
  const raw =
    10000 +
    run.sealsGot.size * 500 +
    chartedPercent(run) * 20 -
    seconds * 10 -
    run.steps * 15 -
    run.trapsSprung.size * TRAP_SCORE_COST -
    threadsUsed * THREAD_SCORE_COST;
  return Math.max(0, raw);
}

/** Letter grade from route efficiency against the optimal seal route. */
export function gradeFor(run) {
  const ratio = run.steps / Math.max(1, run.maze.optimalSteps);
  if (ratio <= 1.15 && run.trapsSprung.size === 0) return 'S';
  if (ratio <= 1.45) return 'A';
  if (ratio <= 1.9) return 'B';
  if (ratio <= 2.6) return 'C';
  return 'D';
}

export function formatTime(ms) {
  const totalTenths = Math.floor(ms / 100);
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

/** Simple particle burst in cell coordinates; renderer animates them. */
export function burst(run, cx, cy, colour, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 2.2;
    run.particles.push({
      x: cx + 0.5, y: cy + 0.5,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.8,
      life: 1, decay: 0.9 + Math.random() * 0.9, colour,
      size: 0.05 + Math.random() * 0.09,
    });
  }
}

export function tickParticles(run, dtSeconds) {
  run.particles = run.particles.filter((p) => {
    p.life -= p.decay * dtSeconds;
    p.x += p.vx * dtSeconds;
    p.y += p.vy * dtSeconds;
    p.vy += 3.2 * dtSeconds;
    return p.life > 0;
  });
}

/** Best (fastest) finished time per level, kept in localStorage. */
export function loadBest(level) {
  try {
    const raw = window.localStorage.getItem(`inkbound-best-${level}`);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}
export function saveBest(level, ms) {
  try {
    const prev = loadBest(level);
    if (prev === null || ms < prev) {
      window.localStorage.setItem(`inkbound-best-${level}`, String(Math.round(ms)));
      return true;
    }
  } catch { /* private mode: best times are a nicety, not a requirement */ }
  return false;
}

export { keyOf, cellOf };
