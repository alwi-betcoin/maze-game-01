// maze-generator.js — seeded procedural mazes for The Inkbound Cartographer.
//
// One job: turn (level, seed) into a complete, solvable maze description —
// wall bitmasks per cell, a start, a locked exit gate, Compass Seals hidden
// at far dead ends, and ink-blot traps on tempting side corridors. It also
// owns the breadth-first solver every other module uses (thread hints,
// click-to-walk, the optimal-route yardstick for scoring).
//
// Wall bits per cell: N=1, E=2, S=4, W=8. A set bit means "wall present".

export const WALL = { N: 1, E: 2, S: 4, W: 8 };
export const DIRS = [
  { dx: 0, dy: -1, bit: WALL.N, opp: WALL.S, name: 'north' },
  { dx: 1, dy: 0, bit: WALL.E, opp: WALL.W, name: 'east' },
  { dx: 0, dy: 1, bit: WALL.S, opp: WALL.N, name: 'south' },
  { dx: -1, dy: 0, bit: WALL.W, opp: WALL.E, name: 'west' },
];

/** Deterministic PRNG (mulberry32): same seed, same maze, every machine. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function keyOf(maze, x, y) {
  return y * maze.cols + x;
}
export function cellOf(maze, key) {
  return { x: key % maze.cols, y: Math.floor(key / maze.cols) };
}
export function inBounds(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.cols && y < maze.rows;
}

/** Open neighbours of a cell (no wall between), as {x, y, dir} records. */
export function openNeighbours(maze, x, y) {
  const walls = maze.walls[keyOf(maze, x, y)];
  const out = [];
  for (const dir of DIRS) {
    const nx = x + dir.dx;
    const ny = y + dir.dy;
    if (inBounds(maze, nx, ny) && !(walls & dir.bit)) out.push({ x: nx, y: ny, dir });
  }
  return out;
}

export function canStep(maze, x, y, dir) {
  const nx = x + dir.dx;
  const ny = y + dir.dy;
  return inBounds(maze, nx, ny) && !(maze.walls[keyOf(maze, x, y)] & dir.bit);
}

/**
 * Breadth-first search from `from` to `to`.
 * Returns the cell list including both ends, or null when unreachable.
 * `blocked` is an optional Set of cell keys treated as impassable
 * (the locked exit gate uses this until every seal is collected).
 */
export function findPath(maze, from, to, blocked = null) {
  const startKey = keyOf(maze, from.x, from.y);
  const goalKey = keyOf(maze, to.x, to.y);
  if (startKey === goalKey) return [{ ...from }];
  const prev = new Map([[startKey, -1]]);
  const queue = [startKey];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const { x, y } = cellOf(maze, cur);
    for (const n of openNeighbours(maze, x, y)) {
      const nk = keyOf(maze, n.x, n.y);
      if (prev.has(nk)) continue;
      if (blocked && blocked.has(nk) && nk !== goalKey) continue;
      prev.set(nk, cur);
      if (nk === goalKey) {
        const path = [];
        for (let k = nk; k !== -1; k = prev.get(k)) path.push(cellOf(maze, k));
        return path.reverse();
      }
      queue.push(nk);
    }
  }
  return null;
}

/** BFS distance field from one cell: Map of cell key -> steps away. */
export function distanceField(maze, from) {
  const dist = new Map([[keyOf(maze, from.x, from.y), 0]]);
  const queue = [{ ...from }];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const d = dist.get(keyOf(maze, cur.x, cur.y));
    for (const n of openNeighbours(maze, cur.x, cur.y)) {
      const nk = keyOf(maze, n.x, n.y);
      if (!dist.has(nk)) {
        dist.set(nk, d + 1);
        queue.push({ x: n.x, y: n.y });
      }
    }
  }
  return dist;
}

/** Level recipe: bigger sheets, more seals and blots, fewer spare tools. */
export function levelRecipe(level) {
  const table = [
    null,
    { cols: 23, rows: 17, seals: 3, traps: 5, braid: 0.10, chalk: 12, thread: 3, flare: 2 },
    { cols: 27, rows: 19, seals: 3, traps: 7, braid: 0.08, chalk: 12, thread: 3, flare: 2 },
    { cols: 31, rows: 21, seals: 4, traps: 9, braid: 0.07, chalk: 14, thread: 3, flare: 3 },
    { cols: 35, rows: 23, seals: 4, traps: 12, braid: 0.06, chalk: 14, thread: 2, flare: 3 },
    { cols: 39, rows: 25, seals: 5, traps: 15, braid: 0.05, chalk: 16, thread: 2, flare: 3 },
  ];
  if (level < table.length) return { ...table[level] };
  const extra = level - (table.length - 1);
  return {
    cols: 39 + extra * 2, rows: 25 + extra, seals: 5, traps: 15 + extra * 2,
    braid: 0.05, chalk: 16, thread: 2, flare: 3,
  };
}

/**
 * Generate one maze. Recursive-backtracker carving gives long winding
 * corridors; a light "braid" pass then knocks out a few walls at dead ends
 * so there is usually a second way round — route choice is the game.
 */
export function generateMaze(level, seed) {
  const recipe = levelRecipe(level);
  const { cols, rows } = recipe;
  const rng = makeRng(seed * 2654435761 + level * 40503);
  const walls = new Uint8Array(cols * rows).fill(15);
  const maze = { cols, rows, walls, level, seed, recipe };

  // --- carve with an explicit stack (no recursion limit worries) ---
  const visited = new Uint8Array(cols * rows);
  const stack = [{ x: 0, y: 0 }];
  visited[0] = 1;
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((dir) => {
      const nx = cur.x + dir.dx;
      const ny = cur.y + dir.dy;
      return inBounds(maze, nx, ny) && !visited[keyOf(maze, nx, ny)];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const dir = options[Math.floor(rng() * options.length)];
    const nx = cur.x + dir.dx;
    const ny = cur.y + dir.dy;
    walls[keyOf(maze, cur.x, cur.y)] &= ~dir.bit;
    walls[keyOf(maze, nx, ny)] &= ~dir.opp;
    visited[keyOf(maze, nx, ny)] = 1;
    stack.push({ x: nx, y: ny });
  }

  // --- braid: open loops at some dead ends so wrong turns can recover ---
  const deadEnds = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (openNeighbours(maze, x, y).length === 1) deadEnds.push({ x, y });
    }
  }
  for (const cell of deadEnds) {
    if (rng() > recipe.braid) continue;
    const sealed = DIRS.filter((dir) => {
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      return inBounds(maze, nx, ny) && (walls[keyOf(maze, cell.x, cell.y)] & dir.bit);
    });
    if (sealed.length === 0) continue;
    const dir = sealed[Math.floor(rng() * sealed.length)];
    walls[keyOf(maze, cell.x, cell.y)] &= ~dir.bit;
    walls[keyOf(maze, cell.x + dir.dx, cell.y + dir.dy)] &= ~dir.opp;
  }

  // --- start bottom-left, exit the farthest reachable corner-ish cell ---
  maze.start = { x: 0, y: rows - 1 };
  const fromStart = distanceField(maze, maze.start);
  let exit = { x: cols - 1, y: 0 };
  let bestScore = -1;
  for (let y = 0; y < Math.ceil(rows / 3); y++) {
    for (let x = Math.floor((cols * 2) / 3); x < cols; x++) {
      const d = fromStart.get(keyOf(maze, x, y)) || 0;
      const score = d + rng() * 6;
      if (score > bestScore) {
        bestScore = score;
        exit = { x, y };
      }
    }
  }
  maze.exit = exit;

  // --- seals: dead ends far from start, spread apart from each other ---
  const solution = findPath(maze, maze.start, maze.exit) || [];
  const onSolution = new Set(solution.map((c) => keyOf(maze, c.x, c.y)));
  const candidates = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = keyOf(maze, x, y);
      if (k === keyOf(maze, maze.start.x, maze.start.y)) continue;
      if (k === keyOf(maze, exit.x, exit.y)) continue;
      const degree = openNeighbours(maze, x, y).length;
      const dist = fromStart.get(k) || 0;
      if (degree === 1 && dist > (cols + rows) / 3) candidates.push({ x, y, dist });
    }
  }
  candidates.sort((a, b) => b.dist - a.dist);
  maze.seals = [];
  for (const cand of candidates) {
    if (maze.seals.length >= recipe.seals) break;
    const spread = maze.seals.every(
      (s) => Math.abs(s.x - cand.x) + Math.abs(s.y - cand.y) >= Math.floor(cols / 3),
    );
    if (spread) maze.seals.push({ x: cand.x, y: cand.y });
  }
  // Fallback if the sheet was stingy with dead ends: farthest cells overall.
  if (maze.seals.length < recipe.seals) {
    const far = [...fromStart.entries()].sort((a, b) => b[1] - a[1]);
    for (const [k] of far) {
      if (maze.seals.length >= recipe.seals) break;
      const c = cellOf(maze, k);
      if (onSolution.has(k)) continue;
      if (maze.seals.some((s) => s.x === c.x && s.y === c.y)) continue;
      maze.seals.push(c);
    }
  }

  // --- ink blots: visible traps on side corridors, never on the solution,
  //     never under a seal, never beside the start (fair first steps). ---
  const sealKeys = new Set(maze.seals.map((s) => keyOf(maze, s.x, s.y)));
  const trapPool = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = keyOf(maze, x, y);
      if (onSolution.has(k) || sealKeys.has(k)) continue;
      if ((fromStart.get(k) || 0) < 6) continue;
      if (openNeighbours(maze, x, y).length >= 2) trapPool.push({ x, y });
    }
  }
  maze.traps = new Set();
  for (let i = 0; i < recipe.traps && trapPool.length > 0; i++) {
    const idx = Math.floor(rng() * trapPool.length);
    const cell = trapPool.splice(idx, 1)[0];
    maze.traps.add(keyOf(maze, cell.x, cell.y));
  }

  maze.solutionLength = solution.length - 1;
  maze.optimalSteps = optimalRouteLength(maze);
  return maze;
}

/**
 * Shortest possible run that collects every seal and then exits.
 * Exact: try every seal order (at most 5 seals = 120 orders of BFS hops).
 */
export function optimalRouteLength(maze) {
  const points = [maze.start, ...maze.seals, maze.exit];
  const hops = points.map((a) =>
    points.map((b) => {
      const path = findPath(maze, a, b);
      return path ? path.length - 1 : Infinity;
    }),
  );
  const sealIdx = maze.seals.map((_, i) => i + 1);
  let best = Infinity;
  const permute = (rest, last, total) => {
    if (total >= best) return;
    if (rest.length === 0) {
      best = Math.min(best, total + hops[last][points.length - 1]);
      return;
    }
    for (let i = 0; i < rest.length; i++) {
      const next = rest[i];
      permute(rest.filter((_, j) => j !== i), next, total + hops[last][next]);
    }
  };
  permute(sealIdx, 0, 0);
  return Number.isFinite(best) ? best : maze.solutionLength;
}
