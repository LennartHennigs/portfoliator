// Key sequences for the emulated Portfolio: "Atari+S", "Down*5", "Enter", "Shift+Semicolon", "a" ... (one list, one call).
// Used by server.mjs (pofo_keys).
const ALIAS = { atari: 'Backquote', fn: 'F1', ctrl: 'ControlLeft', shift: 'ShiftLeft', alt: 'AltLeft', enter: 'Enter', esc: 'Escape', space: 'Space',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', tab: 'Tab', backspace: 'Backspace', del: 'Delete' };
const code = (k) => ALIAS[k.toLowerCase()] ?? (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : /^\d$/.test(k) ? 'Digit' + k : k);

/** "Atari+S" -> {hold:'Backquote', key:'KeyS', n:1};  "Down*5" -> {key:'ArrowDown', n:5}. One modifier at most. */
export function parseKey(spec) {
  const m = /^(.+?)(?:\*(\d+))?$/.exec(spec.trim());
  if (!m) throw new Error(`bad key spec '${spec}'`);
  const parts = m[1].split('+'), key = code(parts.pop());
  if (parts.length > 1) throw new Error(`'${spec}': one modifier at most`);
  return { hold: parts[0] ? code(parts[0]) : null, key, n: m[2] ? Number(m[2]) : 1 };
}

/** Plays the keys; a chord gets 300 ms for the menu it opens, the whole sequence 'settleMs' at the end. */
export function runKeys(H, machine, cpu, specs, settleMs = 300) {
  for (const spec of specs) {
    const { hold, key, n } = parseKey(spec);
    for (let i = 0; i < n; i++) { hold ? H.chord(machine, cpu, hold, key) : H.press(machine, cpu, key); if (hold) H.run(machine, cpu, 300); }
  }
  H.run(machine, cpu, settleMs);
}

