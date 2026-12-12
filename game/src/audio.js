// audio.js — tiny generated sound effects for The Inkbound Cartographer.
//
// One job: turn game events into short WebAudio bleeps. No audio files, no
// network — every sound is a couple of oscillators with an envelope, made
// on the spot. The context is created lazily on the first user gesture so
// browsers never block it, and everything is silent until then.

let ctx = null;
let enabled = true;

function ensureContext() {
  if (!enabled) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function setSoundEnabled(on) {
  enabled = on;
  if (!on && ctx) ctx.suspend();
  if (on) ensureContext();
}
export function soundEnabled() {
  return enabled;
}

/** One enveloped tone; `slideTo` glides the pitch for sweeps and thuds. */
function tone(freq, { type = 'sine', dur = 0.12, gain = 0.08, slideTo = null, delay = 0 } = {}) {
  const ac = ensureContext();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** Map a game event name to its sound. Unknown events stay silent. */
export function playSound(event) {
  if (!enabled) return;
  switch (event) {
    case 'step':
      tone(210 + Math.random() * 40, { type: 'triangle', dur: 0.05, gain: 0.025 });
      break;
    case 'wall':
      tone(120, { type: 'square', dur: 0.07, gain: 0.03, slideTo: 80 });
      break;
    case 'seal':
      tone(784, { dur: 0.14, gain: 0.07 });
      tone(1175, { dur: 0.2, gain: 0.07, delay: 0.09 });
      tone(1568, { dur: 0.26, gain: 0.05, delay: 0.18 });
      break;
    case 'trap':
      tone(320, { type: 'sawtooth', dur: 0.28, gain: 0.06, slideTo: 90 });
      break;
    case 'locked':
      tone(196, { type: 'square', dur: 0.12, gain: 0.04 });
      tone(185, { type: 'square', dur: 0.16, gain: 0.04, delay: 0.13 });
      break;
    case 'chalk':
      tone(1400, { type: 'triangle', dur: 0.06, gain: 0.03, slideTo: 900 });
      break;
    case 'thread':
      tone(523, { dur: 0.3, gain: 0.05, slideTo: 1046 });
      break;
    case 'flare':
      tone(392, { dur: 0.35, gain: 0.05, slideTo: 784 });
      tone(587, { dur: 0.3, gain: 0.04, delay: 0.08, slideTo: 1175 });
      break;
    case 'won':
      [523, 659, 784, 1046, 1318].forEach((f, i) =>
        tone(f, { dur: 0.32, gain: 0.07, delay: i * 0.11 }),
      );
      break;
    case 'click':
      tone(660, { type: 'triangle', dur: 0.05, gain: 0.035 });
      break;
    default:
      break;
  }
}
