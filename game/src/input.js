// input.js — keyboard and mouse for The Inkbound Cartographer.
//
// One job: translate raw events into intentions ("step north", "walk to
// that cell", "drop chalk") and hand them to callbacks main.js supplies.
// It knows nothing about scoring or drawing, so controls can change
// without touching the rules.

import { cellAtPoint } from './renderer.js';

const KEY_DIRS = {
  ArrowUp: { dx: 0, dy: -1 }, KeyW: { dx: 0, dy: -1 },
  ArrowRight: { dx: 1, dy: 0 }, KeyD: { dx: 1, dy: 0 },
  ArrowDown: { dx: 0, dy: 1 }, KeyS: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 }, KeyA: { dx: -1, dy: 0 },
};

const KEY_ACTIONS = {
  KeyC: 'chalk',
  KeyT: 'thread',
  KeyF: 'flare',
  KeyP: 'pause',
  KeyR: 'restart',
  KeyM: 'sound',
  Enter: 'confirm',
  Space: 'confirm',
  Escape: 'pause',
};

/**
 * Wire up controls.
 * handlers: { onStep(dx,dy), onWalkTo(cell), onAction(name), getMaze() }
 * Held movement keys repeat through the browser's own key-repeat, which
 * main.js smooths into the step animation queue.
 */
export function attachInput(canvas, handlers) {
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const dir = KEY_DIRS[event.code];
    if (dir) {
      event.preventDefault();
      handlers.onStep(dir.dx, dir.dy);
      return;
    }
    const action = KEY_ACTIONS[event.code];
    if (action) {
      if (event.code === 'Space') event.preventDefault();
      handlers.onAction(action);
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (event.clientX - rect.left) * scaleX;
    const py = (event.clientY - rect.top) * scaleY;
    const cell = cellAtPoint(canvas, handlers.getMaze(), px, py);
    if (cell) handlers.onWalkTo(cell);
  });

  // Hover cursor: a pointer over charted ground invites a click-to-walk.
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (canvas.width / rect.width);
    const py = (event.clientY - rect.top) * (canvas.height / rect.height);
    const cell = cellAtPoint(canvas, handlers.getMaze(), px, py);
    canvas.style.cursor = cell && handlers.isCharted(cell) ? 'pointer' : 'default';
  });
}

/** On-screen D-pad + tool buttons share the same intention callbacks. */
export function attachButtons(root, handlers) {
  root.querySelectorAll('[data-step]').forEach((button) => {
    const [dx, dy] = button.dataset.step.split(',').map(Number);
    button.addEventListener('click', () => handlers.onStep(dx, dy));
  });
  root.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => handlers.onAction(button.dataset.action));
  });
}
