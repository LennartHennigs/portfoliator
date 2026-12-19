// Key sequences for the emulated Portfolio: "Atari+S", "Down*5", "Enter", "Shift+Semicolon", "a" ... (one list, one call).
// Used by server.mjs (pofo_keys).
import { DEFAULT_KEYMAP } from '../../js/emu/keyboard.js';

// null prototype: 'constructor' must not be an alias
const ALIAS = Object.assign(Object.create(null), { atari: 'Backquote', fn: 'F1', ctrl: 'ControlLeft', shift: 'ShiftLeft', alt: 'AltLeft', enter: 'Enter', esc: 'Escape', space: 'Space',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', tab: 'Tab', backspace: 'Backspace', del: 'Delete' });
const code = (k) => ALIAS[k.toLowerCase()] ?? (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : /^\d$/.test(k) ? 'Digit' + k : k);

export const knownKey = (c) => Object.hasOwn(DEFAULT_KEYMAP, c);   // DEFAULT_KEYMAP is a plain object: 'constructor' would pass a plain lookup
export const MAX_PRESSES = 200;   // per call, so a typo cannot keep the server busy for minutes

/** "Atari+S" -> {hold:'Backquote', key:'KeyS', n:1};  "Down*5" -> {key:'ArrowDown', n:5}. One modifier at most. */
export function parseKey(spec) {
  const m = /^(.+?)(?:\*(\d+))?$/.exec(spec.trim());
  if (!m) throw new Error(`bad key spec '${spec}'`);
  const parts = m[1].split('+'), key = code(parts.pop());
  if (parts.length > 1) throw new Error(`'${spec}': one modifier at most`);
  const n = m[2] ? Number(m[2]) : 1;
  if (n > MAX_PRESSES) throw new Error(`'${spec}': repeat ${MAX_PRESSES} at most`);
  const hold = parts[0] ? code(parts[0]) : null;
  for (const c of [hold, key]) if (c !== null && !knownKey(c)) throw new Error(`'${spec}': unknown key '${c}'`);
  return { hold, key, n };
}

/** Plays the keys; a chord gets 300 ms for the menu it opens, the whole sequence 'settleMs' at the end. */
export function runKeys(H, machine, cpu, specs, settleMs = 300) {
  const keys = specs.map(parseKey);   // all of them first: a bad entry must not leave the earlier ones played
  if (keys.reduce((a, k) => a + k.n, 0) > MAX_PRESSES) throw new Error(`more than ${MAX_PRESSES} key presses in one call`);
  for (const { hold, key, n } of keys) {
    for (let i = 0; i < n; i++) { hold ? H.chord(machine, cpu, hold, key) : H.press(machine, cpu, key); if (hold) H.run(machine, cpu, 300); }
  }
  H.run(machine, cpu, settleMs);
}
