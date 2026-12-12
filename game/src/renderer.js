// renderer.js — every pixel of The Inkbound Cartographer.
//
// One job: draw a run state onto two canvases — the big parchment sheet
// (maze, inked trail, seals, golden gate, cartographer) and the HUD
// minimap that fills in as you chart. It reads state, never changes it.
// Palette: warm parchment corridors, deep navy-teal ink walls, a gold exit
// you can spot from across the room, and a coral player token.

import { WALL, keyOf } from './maze-generator.js';
import { exitUnlocked } from './game-state.js';

export const PALETTE = {
  parchment: '#f4e7c8',
  parchmentSeen: '#eeddab',
  parchmentVisited: '#f8efce',
  parchmentFog: '#c9c2a8',
  wall: '#16394e',
  wallFog: '#5d7484',
  wallEdge: '#0d2738',
  ink: '#1d7a8c',
  gold: '#e8b33c',
  goldBright: '#ffd968',
  coral: '#e4572e',
  blot: '#3a2b5c',
};

/** Fit the maze into a canvas: cell size + top-left origin, centred. */
export function mazeGeometry(canvas, maze) {
  const pad = 26;
  const cell = Math.floor(
    Math.min((canvas.width - pad * 2) / maze.cols, (canvas.height - pad * 2) / maze.rows),
  );
  return {
    cell,
    ox: Math.round((canvas.width - cell * maze.cols) / 2),
    oy: Math.round((canvas.height - cell * maze.rows) / 2),
  };
}

/** Which maze cell is under a canvas point? Null when outside the sheet. */
export function cellAtPoint(canvas, maze, px, py) {
  const g = mazeGeometry(canvas, maze);
  const x = Math.floor((px - g.ox) / g.cell);
  const y = Math.floor((py - g.oy) / g.cell);
  if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) return null;
  return { x, y };
}

// Deterministic per-cell hash so paper grain never shimmers between frames.
function grain(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawMaze(canvas, run, now) {
  const ctx = canvas.getContext('2d');
  const { maze } = run;
  const g = mazeGeometry(canvas, maze);
  const { cell, ox, oy } = g;

  // Screen shake after an ink blot.
  ctx.save();
  if (run.shakeMs > 0) {
    const s = run.shakeMs / 320;
    ctx.translate((Math.random() - 0.5) * 7 * s, (Math.random() - 0.5) * 7 * s);
  }

  // --- the sheet of parchment ---
  const sheet = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  sheet.addColorStop(0, '#efe0ba');
  sheet.addColorStop(0.55, '#f4e7c8');
  sheet.addColorStop(1, '#e9d5a4');
  ctx.fillStyle = sheet;
  ctx.fillRect(-12, -12, canvas.width + 24, canvas.height + 24);
  ctx.strokeStyle = 'rgba(120, 90, 40, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(ox - 12, oy - 12, cell * maze.cols + 24, cell * maze.rows + 24);
  ctx.strokeStyle = 'rgba(120, 90, 40, 0.18)';
  ctx.strokeRect(ox - 18, oy - 18, cell * maze.cols + 36, cell * maze.rows + 36);

  // --- floors: bright where charted, fogged where not ---
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const k = keyOf(maze, x, y);
      const px = ox + x * cell;
      const py = oy + y * cell;
      if (run.visited.has(k)) ctx.fillStyle = PALETTE.parchmentVisited;
      else if (run.seen.has(k)) ctx.fillStyle = PALETTE.parchmentSeen;
      else ctx.fillStyle = PALETTE.parchmentFog;
      ctx.fillRect(px, py, cell, cell);
      // Paper grain flecks, denser on charted ground.
      if (run.seen.has(k) && grain(x, y) > 0.55) {
        ctx.fillStyle = 'rgba(150, 115, 60, 0.16)';
        ctx.beginPath();
        ctx.arc(px + cell * (0.2 + grain(y, x) * 0.6), py + cell * (0.2 + grain(x + 9, y) * 0.6), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!run.seen.has(k)) {
        // Fog hatch: uncharted squares read as "not yet drawn".
        ctx.strokeStyle = 'rgba(70, 90, 105, 0.20)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + 3, py + cell - 3);
        ctx.lineTo(px + cell - 3, py + 3);
        ctx.stroke();
      }
    }
  }

  drawTrail(ctx, run, g);
  drawExit(ctx, run, g, now);
  drawSeals(ctx, run, g, now);
  drawTrapsAndChalk(ctx, run, g);
  drawWalls(ctx, run, g);
  drawThread(ctx, run, g, now);
  drawStartFlag(ctx, run, g);
  drawPlayer(ctx, run, g, now);
  drawParticles(ctx, run, g);
  drawFlare(ctx, run, g, now);

  // Vignette so the sheet feels lit by a lantern.
  const vig = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, canvas.height * 0.42,
    canvas.width / 2, canvas.height / 2, canvas.height * 0.95,
  );
  vig.addColorStop(0, 'rgba(40, 26, 8, 0)');
  vig.addColorStop(1, 'rgba(40, 26, 8, 0.28)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

/** The inked route: teal strokes joining every pair of visited neighbours. */
function drawTrail(ctx, run, g) {
  const { maze } = run;
  ctx.strokeStyle = 'rgba(29, 122, 140, 0.55)';
  ctx.lineWidth = Math.max(3, g.cell * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const k of run.visited) {
    const x = k % maze.cols;
    const y = Math.floor(k / maze.cols);
    const cx = g.ox + (x + 0.5) * g.cell;
    const cy = g.oy + (y + 0.5) * g.cell;
    if (run.visited.has(keyOf(maze, x + 1, y)) && x + 1 < maze.cols) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + g.cell, cy);
    }
    if (y + 1 < maze.rows && run.visited.has(keyOf(maze, x, y + 1))) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy + g.cell);
    }
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + 0.01, cy);
  }
  ctx.stroke();
}

function drawWalls(ctx, run, g) {
  const { maze } = run;
  const { cell, ox, oy } = g;
  const thick = Math.max(4, cell * 0.17);
  ctx.lineCap = 'round';
  // Two passes: soft shadow first, then the ink itself.
  for (const pass of [0, 1]) {
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const walls = maze.walls[keyOf(maze, x, y)];
        const charted = run.seen.has(keyOf(maze, x, y));
        const px = ox + x * cell;
        const py = oy + y * cell;
        if (pass === 0) {
          ctx.strokeStyle = 'rgba(60, 40, 10, 0.20)';
          ctx.lineWidth = thick + 2;
        } else {
          ctx.strokeStyle = charted ? PALETTE.wall : PALETTE.wallFog;
          ctx.lineWidth = thick;
        }
        const off = pass === 0 ? 2 : 0;
        ctx.beginPath();
        if (walls & WALL.N) { ctx.moveTo(px + off, py + off); ctx.lineTo(px + cell + off, py + off); }
        if (walls & WALL.W) { ctx.moveTo(px + off, py + off); ctx.lineTo(px + off, py + cell + off); }
        if (y === maze.rows - 1 && (walls & WALL.S)) { ctx.moveTo(px + off, py + cell + off); ctx.lineTo(px + cell + off, py + cell + off); }
        if (x === maze.cols - 1 && (walls & WALL.E)) { ctx.moveTo(px + cell + off, py + off); ctx.lineTo(px + cell + off, py + cell + off); }
        ctx.stroke();
      }
    }
  }
}

/** The golden gate: unmissable, labelled, locked until the seals are in. */
function drawExit(ctx, run, g, now) {
  const { maze } = run;
  const { cell, ox, oy } = g;
  const px = ox + maze.exit.x * cell;
  const py = oy + maze.exit.y * cell;
  const cx = px + cell / 2;
  const cy = py + cell / 2;
  const unlocked = exitUnlocked(run);
  const pulse = 0.5 + 0.5 * Math.sin(now / 380);

  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, cell * (1.5 + pulse * 0.35));
  glow.addColorStop(0, unlocked ? 'rgba(255, 217, 104, 0.85)' : 'rgba(232, 179, 60, 0.55)');
  glow.addColorStop(1, 'rgba(232, 179, 60, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - cell * 2, cy - cell * 2, cell * 4, cell * 4);

  const grad = ctx.createLinearGradient(px, py, px, py + cell);
  grad.addColorStop(0, PALETTE.goldBright);
  grad.addColorStop(1, '#c98f1d');
  ctx.fillStyle = grad;
  roundRect(ctx, px + 2, py + 2, cell - 4, cell - 4, 6);
  ctx.fill();
  ctx.strokeStyle = '#8a5f10';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Gate arch + bars, or an open doorway once unlocked.
  ctx.strokeStyle = '#7a5208';
  ctx.lineWidth = Math.max(2, cell * 0.07);
  ctx.beginPath();
  ctx.arc(cx, cy + cell * 0.18, cell * 0.27, Math.PI, 0);
  ctx.lineTo(cx + cell * 0.27, cy + cell * 0.38);
  ctx.moveTo(cx - cell * 0.27, cy + cell * 0.18);
  ctx.lineTo(cx - cell * 0.27, cy + cell * 0.38);
  ctx.stroke();
  if (!unlocked) {
    ctx.beginPath();
    for (const fx of [-0.14, 0, 0.14]) {
      ctx.moveTo(cx + cell * fx, cy - cell * 0.16);
      ctx.lineTo(cx + cell * fx, cy + cell * 0.36);
    }
    ctx.stroke();
    // Padlock.
    ctx.fillStyle = '#5c3f06';
    roundRect(ctx, cx - cell * 0.11, cy + cell * 0.02, cell * 0.22, cell * 0.2, 3);
    ctx.fill();
    ctx.strokeStyle = '#5c3f06';
    ctx.lineWidth = Math.max(2, cell * 0.05);
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.03, cell * 0.08, Math.PI, 0);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255, 255, 240, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.05, cell * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }

  // Label pill above the gate (below it when the gate hugs the top edge).
  const label = unlocked ? 'EXIT — OPEN' : 'EXIT';
  ctx.font = `bold ${Math.max(11, cell * 0.34)}px Georgia, serif`;
  const w = ctx.measureText(label).width + 14;
  const ly = maze.exit.y === 0 ? py + cell + 4 : py - 24;
  ctx.fillStyle = '#16394e';
  roundRect(ctx, cx - w / 2, ly, w, 20, 10);
  ctx.fill();
  ctx.fillStyle = PALETTE.goldBright;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, ly + 11);
}

/** Compass Seals: gold compass roses; a faint glint shows through fog. */
function drawSeals(ctx, run, g, now) {
  const { maze } = run;
  const { cell, ox, oy } = g;
  maze.seals.forEach((seal, i) => {
    if (run.sealsGot.has(i)) return;
    const cx = ox + (seal.x + 0.5) * cell;
    const cy = oy + (seal.y + 0.5) * cell;
    const charted = run.seen.has(keyOf(maze, seal.x, seal.y));
    const bob = Math.sin(now / 420 + i * 1.7) * cell * 0.04;
    ctx.save();
    ctx.globalAlpha = charted ? 1 : 0.45;
    const glow = ctx.createRadialGradient(cx, cy + bob, 1, cx, cy + bob, cell * 0.62);
    glow.addColorStop(0, 'rgba(255, 217, 104, 0.8)');
    glow.addColorStop(1, 'rgba(255, 217, 104, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - cell * 0.7, cy + bob - cell * 0.7, cell * 1.4, cell * 1.4);
    ctx.translate(cx, cy + bob);
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = '#8a5f10';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Compass star.
    ctx.fillStyle = '#16394e';
    ctx.beginPath();
    for (let p = 0; p < 8; p++) {
      const ang = (p * Math.PI) / 4 - Math.PI / 2;
      const r = p % 2 === 0 ? cell * 0.24 : cell * 0.09;
      const px = Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (p === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff7dd';
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.055, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

function drawTrapsAndChalk(ctx, run, g) {
  const { maze } = run;
  const { cell, ox, oy } = g;
  for (const k of maze.traps) {
    if (!run.seen.has(k)) continue; // blots only warn once charted
    const x = k % maze.cols;
    const y = Math.floor(k / maze.cols);
    const cx = ox + (x + 0.5) * cell;
    const cy = oy + (y + 0.5) * cell;
    const sprung = run.trapsSprung.has(k);
    ctx.save();
    ctx.globalAlpha = sprung ? 0.35 : 0.92;
    ctx.fillStyle = PALETTE.blot;
    ctx.beginPath();
    for (let p = 0; p < 9; p++) {
      const ang = (p / 9) * Math.PI * 2;
      const r = cell * (0.2 + grain(x + p, y) * 0.16);
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r * 0.82;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.quadraticCurveTo(cx + Math.cos(ang - 0.3) * r * 1.15, cy + Math.sin(ang - 0.3) * r, px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `bold ${Math.max(10, cell * 0.3)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!sprung) ctx.fillText('!', cx, cy + 1);
    ctx.restore();
  }
  // Chalk marks: a white ringed cross the player dropped on purpose.
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, cell * 0.07);
  ctx.lineCap = 'round';
  for (const k of run.chalk) {
    const x = k % maze.cols;
    const y = Math.floor(k / maze.cols);
    const cx = ox + (x + 0.5) * cell;
    const cy = oy + (y + 0.5) * cell;
    const r = cell * 0.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r);
    ctx.lineTo(cx + r, cy + r);
    ctx.moveTo(cx + r, cy - r);
    ctx.lineTo(cx - r, cy + r);
    ctx.stroke();
  }
}

/** The Thread of Ariadne: a glowing dashed rescue line. */
function drawThread(ctx, run, g, now) {
  if (!run.threadPath || now > run.threadUntil) return;
  const fade = Math.min(1, (run.threadUntil - now) / 700);
  ctx.save();
  ctx.globalAlpha = 0.9 * fade;
  ctx.strokeStyle = '#e4572e';
  ctx.lineWidth = Math.max(3, g.cell * 0.13);
  ctx.setLineDash([g.cell * 0.32, g.cell * 0.2]);
  ctx.lineDashOffset = -now / 28;
  ctx.lineCap = 'round';
  ctx.beginPath();
  run.threadPath.forEach((c, i) => {
    const cx = g.ox + (c.x + 0.5) * g.cell;
    const cy = g.oy + (c.y + 0.5) * g.cell;
    if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.restore();
}

function drawStartFlag(ctx, run, g) {
  const { maze } = run;
  const px = g.ox + maze.start.x * g.cell;
  const py = g.oy + maze.start.y * g.cell;
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(px + g.cell * 0.16, py + g.cell * 0.14, 3, g.cell * 0.55);
  ctx.beginPath();
  ctx.moveTo(px + g.cell * 0.16 + 3, py + g.cell * 0.14);
  ctx.lineTo(px + g.cell * 0.52, py + g.cell * 0.26);
  ctx.lineTo(px + g.cell * 0.16 + 3, py + g.cell * 0.38);
  ctx.closePath();
  ctx.fill();
  ctx.font = `bold ${Math.max(9, g.cell * 0.26)}px Georgia, serif`;
  ctx.fillStyle = '#0f4c5c';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('START', px + 4, py + g.cell - 2);
}

/** The cartographer: coral token, wide-brim hat, ink pot, facing tick. */
function drawPlayer(ctx, run, g, now) {
  const cx = g.ox + (run.renderPos.x + 0.5) * g.cell;
  const cy = g.oy + (run.renderPos.y + 0.5) * g.cell;
  const r = g.cell * 0.34;
  const bob = Math.sin(now / 240) * g.cell * 0.02;

  ctx.fillStyle = 'rgba(60, 40, 10, 0.3)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.95, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4 + bob, r * 0.2, cx, cy + bob, r * 1.15);
  body.addColorStop(0, '#ff8a5c');
  body.addColorStop(1, PALETTE.coral);
  ctx.fillStyle = body;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2.5, g.cell * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy + bob, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hat brim + crown.
  ctx.fillStyle = '#16394e';
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.42 + bob, r * 0.92, r * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.62 + bob, r * 0.52, r * 0.42, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = PALETTE.gold;
  ctx.fillRect(cx - r * 0.52, cy - r * 0.66 + bob, r * 1.04, r * 0.14);

  // Eyes looking the way you last stepped.
  const ex = run.facing.dx * r * 0.16;
  const ey = run.facing.dy * r * 0.12;
  ctx.fillStyle = '#ffffff';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * r * 0.34 + ex, cy + r * 0.08 + bob + ey, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#16394e';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * r * 0.34 + ex * 1.7, cy + r * 0.08 + bob + ey * 1.7, r * 0.085, 0, Math.PI * 2);
    ctx.fill();
  }
  // Smile.
  ctx.strokeStyle = '#7a2c12';
  ctx.lineWidth = Math.max(1.6, g.cell * 0.045);
  ctx.beginPath();
  ctx.arc(cx + ex, cy + r * 0.3 + bob, r * 0.3, 0.25, Math.PI - 0.25);
  ctx.stroke();
}

function drawParticles(ctx, run, g) {
  for (const p of run.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(g.ox + p.x * g.cell, g.oy + p.y * g.cell, p.size * g.cell, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawFlare(ctx, run, g, now) {
  if (!run.flareCell || now > run.flareUntil) return;
  const t = 1 - (run.flareUntil - now) / 1600;
  const cx = g.ox + (run.flareCell.x + 0.5) * g.cell;
  const cy = g.oy + (run.flareCell.y + 0.5) * g.cell;
  ctx.save();
  ctx.globalAlpha = 0.55 * (1 - t);
  ctx.strokeStyle = PALETTE.goldBright;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, g.cell * (0.5 + t * 4.2), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * The HUD minimap: only charted cells exist here, so it visibly fills in
 * as you explore. Gold square = the gate (a known landmark), gold dots =
 * seals you have glimpsed, coral dot = you.
 */
export function drawMinimap(canvas, run, now) {
  const ctx = canvas.getContext('2d');
  const { maze } = run;
  const pad = 8;
  const cell = Math.min((canvas.width - pad * 2) / maze.cols, (canvas.height - pad * 2) / maze.rows);
  const ox = (canvas.width - cell * maze.cols) / 2;
  const oy = (canvas.height - cell * maze.rows) / 2;

  ctx.fillStyle = '#10293b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const k = keyOf(maze, x, y);
      if (!run.seen.has(k)) continue;
      ctx.fillStyle = run.visited.has(k) ? '#2e8fa3' : '#e8d9ae';
      ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
  // Wall ticks on charted cells.
  ctx.strokeStyle = 'rgba(16, 41, 59, 0.85)';
  ctx.lineWidth = Math.max(1, cell * 0.16);
  ctx.beginPath();
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const k = keyOf(maze, x, y);
      if (!run.seen.has(k)) continue;
      const walls = maze.walls[k];
      const px = ox + x * cell;
      const py = oy + y * cell;
      if (walls & WALL.N) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (walls & WALL.W) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      if (walls & WALL.S) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
      if (walls & WALL.E) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
    }
  }
  ctx.stroke();

  // Chalk marks.
  ctx.fillStyle = '#ffffff';
  for (const k of run.chalk) {
    const x = k % maze.cols;
    const y = Math.floor(k / maze.cols);
    ctx.beginPath();
    ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, Math.max(1.6, cell * 0.2), 0, Math.PI * 2);
    ctx.fill();
  }
  // Glimpsed seals.
  maze.seals.forEach((seal, i) => {
    if (run.sealsGot.has(i)) return;
    if (!run.seen.has(keyOf(maze, seal.x, seal.y))) return;
    ctx.fillStyle = PALETTE.goldBright;
    ctx.strokeStyle = '#8a5f10';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(ox + (seal.x + 0.5) * cell, oy + (seal.y + 0.5) * cell, Math.max(2.6, cell * 0.34), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
  // The gate is always charted — everyone knows where the way out is.
  const ex = ox + maze.exit.x * cell;
  const ey = oy + maze.exit.y * cell;
  ctx.fillStyle = PALETTE.gold;
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 1.6;
  ctx.fillRect(ex - 1, ey - 1, cell + 2, cell + 2);
  ctx.strokeRect(ex - 1, ey - 1, cell + 2, cell + 2);
  // Start flag dot.
  ctx.fillStyle = '#7fd4e6';
  ctx.beginPath();
  ctx.arc(ox + (maze.start.x + 0.5) * cell, oy + (maze.start.y + 0.5) * cell, Math.max(2, cell * 0.26), 0, Math.PI * 2);
  ctx.fill();
  // You, with a soft pulse ring.
  const px = ox + (run.renderPos.x + 0.5) * cell;
  const py = oy + (run.renderPos.y + 0.5) * cell;
  ctx.strokeStyle = 'rgba(255, 138, 92, 0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(4, cell * 0.55) + Math.sin(now / 300) * 1.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = PALETTE.coral;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(px, py, Math.max(3, cell * 0.4), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
