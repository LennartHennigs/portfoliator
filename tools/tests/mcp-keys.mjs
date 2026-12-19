// MCP server: the key-spec parser (tools/mcp/keys.mjs). No emulator, no SDK needed.
import { parseKey, runKeys } from '../mcp/keys.mjs';

let fails = 0;
const check = (n, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const throws = (f) => { try { f(); return false; } catch { return true; } };

check('Atari+S', same(parseKey('Atari+S'), { hold: 'Backquote', key: 'KeyS', n: 1 }));
check('Down*5', same(parseKey('Down*5'), { hold: null, key: 'ArrowDown', n: 5 }));
check('digit', same(parseKey('7'), { hold: null, key: 'Digit7', n: 1 }));
check('raw code', same(parseKey('Shift+Semicolon'), { hold: 'ShiftLeft', key: 'Semicolon', n: 1 }));
check('two modifiers throw', throws(() => parseKey('Ctrl+Shift+A')));
check('repeat over 200 throws', throws(() => parseKey('Down*201')));

check('unknown modifier throws', throws(() => parseKey('Shft+A')));
check('names of Object.prototype members are not aliases', throws(() => parseKey('constructor')) && /unknown key 'constructor'/.test((() => { try { parseKey('constructor'); } catch (e) { return e.message; } })()));
check('unknown key throws', throws(() => parseKey('Shift+bogus')));
{
  let played = 0;
  try { runKeys({ press() { played++; }, chord() {}, run() {} }, null, null, ['Down', 'bogus']); } catch { /* expected */ }
  check('whole list is checked before any key is played', played === 0);
}
check('total presses are capped', throws(() => runKeys({ press() {}, chord() {}, run() {} }, null, null, ['Down*150', 'Up*150'])));

process.exit(fails ? 1 : 0);
