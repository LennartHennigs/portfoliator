// MCP server (stdio): drives the headless emulator, i.e. the real Portfolio ROM, for an LLM client (Claude Code, ...).
// One machine lives for the whole session: typed commands, memory and snapshots carry over from one call to the next.
// Needs the ROM files in rom/ (see README.md). Register, for example, with:
//   claude mcp add portfoliator -- node /abs/path/to/tools/mcp/server.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as H from '../pofo-headless.mjs';
import { runKeys, knownKey } from './keys.mjs';
import { lcdPng, startViewer } from './lcd-view.mjs';
import { setLanguage } from '../../js/ui/i18n.js';

// fat12 errors go through t(); i18n wants a DOM, so give it an empty one and ask for English.
globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
setLanguage('en', { save: false });

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../tmp');   // dumps; /tmp/ is gitignored
const { disasmRange } = await import('../../js/emu/disasm.js');
const fat12 = await import('../../js/ui/fat12.js');
const ATTR = { readonly: 0x01, hidden: 0x02, system: 0x04, archive: 0x20 };
const attrString = (a) => (a & 1 ? 'R' : '-') + (a & 2 ? 'H' : '-') + (a & 4 ? 'S' : '-') + (a & 0x20 ? 'A' : '-');

let ctx = null;                       // { machine, cpu }
const snapshots = new Map();
const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] });
const fail = (s) => ({ isError: true, content: [{ type: 'text', text: s }] });
const need = () => (ctx ? null : fail('no machine: call pofo_boot first'));
const num = z.union([z.number().int(), z.string().regex(/^(0x)?[0-9a-fA-F]+$/)]).transform((v) => (typeof v === 'number' ? v : parseInt(v, 16))).describe('number = decimal; string = hex, e.g. "21" or "0x21"');
const upTo = (max) => num.refine((v) => v >= 0 && v <= max, `must be 0..${max.toString(16).toUpperCase()}`);
const u16 = upTo(0xFFFF), addr20 = upTo(0xFFFFF);
const hex = (n, w = 4) => n.toString(16).toUpperCase().padStart(w, '0');
// What a screen-returning tool answers with: full (default, trailing blanks trimmed), diff (only the rows that changed since the last answer), none.
let lastScreen = [];
const view = z.enum(['full', 'diff', 'none']).optional().describe('full (default): trimmed screen; diff: only rows changed since the last answer; none: just "ok"');
const screen = (mode = 'full') => {
  const now = H.screen(ctx.machine).map((l) => l.replace(/\s+$/, '')); while (now.length && !now[now.length - 1]) now.pop();
  const prev = lastScreen; lastScreen = now;
  if (mode === 'none') return 'ok';
  if (mode === 'diff') { const out = []; for (let i = 0; i < Math.max(now.length, prev.length); i++) if (now[i] !== prev[i]) out.push(`${String(i + 1).padStart(2)}| ${now[i] ?? ''}`); return out.join('\n') || '(screen unchanged)'; }
  return now.join('\n') || '(blank)';
};
const mem = (addr, n) => Array.from({ length: n }, (_, i) => ctx.machine.read8((addr + i) & 0xFFFFF));

const int = (lo, hi) => z.number().int().min(lo).max(hi);
const server = new McpServer({ name: 'portfoliator', version: '0.2.0' });

// Plugin hooks (see README.md): functions run by pofo_boot, between H.boot() and machine.reset() and after ctx is set.
const beforeReset = [], afterBoot = [];
// viewStatus: push a function (ctx) -> { status?: string, lights?: [{ state: 'ok'|'bad'|'none', text }] }; pofo_view shows it.
const viewStatus = [];
const viewExtra = (c) => {
  const status = [], lights = [];
  for (const f of viewStatus) try { const r = f(c) || {}; if (r.status) status.push(r.status); lights.push(...(r.lights || [])); } catch { /* a plugin's status must not break the page */ }
  return { status: status.join(' \u00b7 '), lights };
};

server.tool('pofo_boot', 'Boot the real Portfolio ROM to the DIP-DOS prompt (under a second). card = path to a 128 KB FAT12 card image for A: (default: none). Snapshot "boot" is saved automatically: pofo_restore it instead of rebooting.',
  { card: z.string().optional(), writable: z.boolean().default(true).describe('card in A: accepts writes'), view },
  async ({ card, writable, view: v }) => {
    if (!H.romsAvailable()) return fail('ROM files missing in rom/ (see README.md)');
    if (card && !fs.existsSync(card)) return fail(`no card image ${card}`);
    const { machine, cpu } = H.boot();
    if (card) H.insertCard(machine, card, writable);
    for (const f of beforeReset) f(machine, cpu);   // e.g. attach an expansion card: it must be there before the reset
    machine.reset(); cpu.reset(); H.bootToPrompt(machine, cpu);
    ctx = { machine, cpu }; lastScreen = []; snapshots.set('boot', machine.snapshot());
    for (const f of afterBoot) f(ctx);
    return text(screen(v)); });

server.tool('pofo_screen', 'Current 80x25 text screen of the emulated Portfolio (the LCD shows a 40x8 window of it).', { view },
  async ({ view: v }) => need() || text(screen(v)));

server.tool('pofo_type', 'Type text on the Portfolio keyboard (\\n = Enter), then let it run 300 ms. Letters, digits, space and . , ; : - = / < > ? " only.',
  { text: z.string().max(500).regex(/^[A-Za-z0-9 .,;:\-=\/<>?"\n]*$/, 'unsupported character'), view },
  async ({ text: t, view: v }) => { const e = need(); if (e) return e; H.type(ctx.machine, ctx.cpu, t); H.run(ctx.machine, ctx.cpu, 300); return text(screen(v)); });

server.tool('pofo_key', 'Press one key by its KeyboardEvent code (Enter, KeyA, Digit1, Space, ArrowUp, Escape ...), optionally while holding a modifier (ControlLeft, ShiftLeft, AltLeft, Backquote = the Atari key, F1 = Fn).',
  { key: z.string(), hold: z.string().optional(), view },
  async ({ key, hold, view: v }) => { const e = need(); if (e) return e; for (const c of [key, hold]) if (c && !knownKey(c)) return fail(`unknown key '${c}'`); hold ? H.chord(ctx.machine, ctx.cpu, hold, key) : H.press(ctx.machine, ctx.cpu, key); H.run(ctx.machine, ctx.cpu, 300); return text(screen(v)); });

server.tool('pofo_keys', 'Play a whole key sequence in one call. Each entry is "Key", "Key*N" (repeat) or "Modifier+Key": Atari+S, Down*5, Enter, Esc, Fn+F, Ctrl+C, a, 7, Shift+Semicolon (aliases: Atari Fn Ctrl Shift Alt Enter Esc Space Up Down Left Right Tab Backspace Del; letters and digits; or any KeyboardEvent code). Example, the Setup menu: ["Atari+S"].',
  { keys: z.array(z.string()).min(1).max(200), view },
  async ({ keys, view: v }) => { const e = need(); if (e) return e; try { runKeys(H, ctx.machine, ctx.cpu, keys); } catch (err) { return fail(String(err.message)); } return text(screen(v)); });

server.tool('pofo_wait_for', 'Run the Portfolio in 50 ms steps until the text appears on the screen (case-insensitive), or maxMs of emulated time pass. Fails with the final screen on a timeout.',
  { text: z.string().min(1), maxMs: z.number().min(50).max(600000).default(5000), view },
  async ({ text: t, maxMs, view: v }) => { const e = need(); if (e) return e; const want = t.toLowerCase();
    for (let waited = 0; ; waited += 50) {
      if (H.screen(ctx.machine).join('\n').toLowerCase().includes(want)) return text(`found after ${waited} ms\n` + screen(v));
      if (waited >= maxMs) return fail(`'${t}' not on screen after ${maxMs} ms:\n` + screen('full'));
      H.run(ctx.machine, ctx.cpu, 50); } });

server.tool('pofo_run', 'Let the emulated Portfolio run for ms milliseconds of emulated time (about 45x faster than real time).',
  { ms: z.number().min(1).max(600000), view },
  async ({ ms, view: v }) => { const e = need(); if (e) return e; H.run(ctx.machine, ctx.cpu, ms); return text(screen(v)); });

server.tool('pofo_regs', 'CPU registers and instruction pointer.', {},
  async () => { const e = need(); if (e) return e; const { cpu } = ctx; const r = cpu.regs, s = cpu.sregs;
    return text(`AX=${hex(r[0])} CX=${hex(r[1])} DX=${hex(r[2])} BX=${hex(r[3])} SP=${hex(r[4])} BP=${hex(r[5])} SI=${hex(r[6])} DI=${hex(r[7])}\nES=${hex(s[0])} CS=${hex(s[1])} SS=${hex(s[2])} DS=${hex(s[3])} IP=${hex(cpu.ip)} halted=${cpu.halted} cycles=${cpu.cycles}`); });

server.tool('pofo_call_int', 'Call a ROM/BIOS/DOS interrupt the way a program would and return AX BX CX DX. Example: vector 0x21, ax 0x2A00 = DOS get date. The CPU is put back afterwards; memory and device changes stay.',
  { vector: upTo(0xFF), ax: u16.optional(), bx: u16.optional(), cx: u16.optional(), dx: u16.optional() },
  async ({ vector, ax = 0, bx = 0, cx = 0, dx = 0 }) => { const e = need(); if (e) return e; const saved = ctx.cpu.snapshot(); const r = H.callInterrupt(ctx.machine, ctx.cpu, vector, { ax, bx, cx, dx }); ctx.cpu.restore(saved);   // the stub halts the CPU; put it back where it was
    return text(`INT ${hex(vector, 2)}h -> AX=${hex(r.ax)} BX=${hex(r.bx)} CX=${hex(r.cx)} DX=${hex(r.dx)} halted=${r.halted}`); });

server.tool('pofo_mem', 'Hex dump of memory at a segment:offset (or a linear address with seg omitted).',
  { seg: u16.optional(), off: addr20, length: z.number().min(1).max(4096).default(256) },
  async ({ seg, off, length }) => { const e = need(); if (e) return e; const base = seg === undefined ? off : (seg << 4) + off; const b = mem(base, length); const lines = [];
    for (let i = 0; i < b.length; i += 16) { const row = b.slice(i, i + 16);
      lines.push(`${hex((base + i) & 0xFFFFF, 5)}  ${row.map((v) => hex(v, 2)).join(' ').padEnd(47)}  ${row.map((v) => (v >= 32 && v < 127 ? String.fromCharCode(v) : '.')).join('')}`); }
    return text(lines.join('\n')); });

server.tool('pofo_poke', 'Write bytes to RAM at a linear address.',
  { addr: addr20, bytes: z.array(z.number().int().min(0).max(255)).max(4096) },
  async ({ addr, bytes }) => { const e = need(); if (e) return e;
    const lost = bytes.reduce((n, v, i) => { const a = (addr + i) & 0xFFFFF; ctx.machine.write8(a, v); return n + (ctx.machine.read8(a) !== v); }, 0);   // ROM and unclaimed space drop writes
    return text(`wrote ${bytes.length - lost} of ${bytes.length} bytes at ${hex(addr, 5)}` + (lost ? `; ${lost} did not take (ROM or unmapped)` : '')); });

server.tool('pofo_disasm', 'Disassemble count instructions at seg:off (the ROM is mapped: BIOS at E000:0000, application ROM banked at C000:0000).',
  { seg: u16, off: u16, count: z.number().min(1).max(200).default(24) },
  async ({ seg, off, count }) => { const e = need(); if (e) return e; return text(disasmRange((a) => ctx.machine.read8(a), seg, off, count).map((l) => `${hex(l.seg)}:${hex(l.off)}  ${l.bytes.padEnd(18)} ${l.text}`).join('\n')); });

server.tool('pofo_card', 'Card in slot A:. list = files (with attributes R/H/S/A); read = one file as hex+text (pofo_dump card writes the whole image); put = create or replace a file (data = hex bytes or text = plain text; attrs = readonly/hidden/system/archive); attr = set exactly these attributes on an existing root file; delete = remove a file. put/attr/delete change the card the ROM sees, effective immediately.',
  { action: z.enum(['list', 'read', 'put', 'attr', 'delete']), name: z.string().optional(), path: z.string().optional(), data: z.string().regex(/^([0-9a-fA-F]{2})*$/).optional(), text: z.string().optional(), attrs: z.array(z.enum(['readonly', 'hidden', 'system', 'archive'])).optional() },
  async ({ action, name, path: p = '', data: hexData, text: plain, attrs }) => { const e = need(); if (e) return e; const card = ctx.machine.cardA;
    if (!card) return fail('no card in A:');
    if (action === 'list' && !fat12.dirExists(card.data, p)) return fail(`no directory ${p}`);
    if (action === 'list') return text(fat12.listFiles(card.data, p).map((f) => `${f.name.padEnd(14)} ${String(f.size).padStart(8)}  ${attrString(f.attr)}${f.isDirectory ? '  <DIR>' : ''}`).join('\n') || '(empty)');
    if (!name) return fail('name required');
    const entry = () => fat12.listFiles(card.data, p).find((x) => x.raw === fat12.toShortName(name));   // the name as DOS stores it (8.3)
    const setAttr = (list) => {                                           // root directory only: entry = rootStart + slot * 32
      if (p) throw new Error('attributes: root directory only');
      const f = entry(); if (!f) throw new Error('not found');
      const off = fat12.readBPB(card.data).rootStart + f.index * 32 + 11;
      card.data[off] = (card.data[off] & ~0x27) | list.reduce((a, k) => a | ATTR[k], 0); card.dirty = true; };
    try {
      if (action === 'put') {
        if ((hexData === undefined) === (plain === undefined)) return fail('put: give exactly one of data (hex) or text');
        if (plain !== undefined && /[^\x00-\xff]/.test(plain)) return fail('text: Latin-1 characters only; use data (hex) for anything else');
        if (p && attrs?.length) return fail('attributes: root directory only');
        const bytes = hexData !== undefined ? Uint8Array.from(Buffer.from(hexData, 'hex')) : new Uint8Array(Buffer.from(plain, 'latin1'));
        fat12.addFile(card.data, name, bytes, new Date(), p); if (attrs?.length) setAttr(attrs); card.dirty = true;
        return text(`${entry()?.name ?? name}: ${bytes.length} bytes${attrs?.length ? ' (' + attrs.join(', ') + ')' : ''}`); }
      if (action === 'attr') { setAttr(attrs ?? []); return text(`${name}: ${attrs?.join(', ') || 'no attributes'}`); }
      if (action === 'delete') { if (!fat12.deleteFile(card.data, name, p)) return fail('not found (a directory cannot be deleted here)'); card.dirty = true; return text(`deleted ${name}`); }
    } catch (err) { return fail(String(err.message)); }
    const bytes = fat12.readFile(card.data, name, p); if (!bytes) return fail('not found');
    return text(`${name}: ${bytes.length} bytes\n` + Buffer.from(bytes.slice(0, 512)).toString('hex').replace(/(..)/g, '$1 ').trim() + '\n' + Buffer.from(bytes.slice(0, 512)).toString('latin1').replace(/[^\x20-\x7e]/g, '.')); });

server.tool('pofo_dump', 'Write a binary dump to tmp/<file> and return size and SHA-1. what: ram (on-board RAM, includes the C: RAM disk and screen buffer), rom (the 256 KB system ROM as loaded: only the files you supplied), card.',
  { what: z.enum(['ram', 'rom', 'card']), file: z.string().optional() },
  async ({ what, file }) => { const e = need(); if (e) return e; const m = ctx.machine;
    const data = what === 'ram' ? m.ram : what === 'rom' ? m.sysRom : m.cardA?.data; if (!data) return fail('nothing to dump');
    fs.mkdirSync(OUT, { recursive: true }); const f = path.join(OUT, path.basename(file || `${what}.bin`)); fs.writeFileSync(f, data);
    return text(`${f}  ${data.length} bytes  sha1 ${crypto.createHash('sha1').update(data).digest('hex')}`); });

server.tool('pofo_snapshot', 'Save the whole machine state in memory under a name (restore it later instead of rebooting).', { name: z.string() },
  async ({ name }) => { const e = need(); if (e) return e; snapshots.set(name, ctx.machine.snapshot()); return text(`saved ${name} (${snapshots.size} in memory)`); });

server.tool('pofo_restore', 'Restore a state saved with pofo_snapshot.', { name: z.string(), view },
  async ({ name, view: v }) => { const e = need(); if (e) return e; const s = snapshots.get(name); if (!s) return fail(`no snapshot ${name}: ${[...snapshots.keys()].join(', ') || 'none saved'}`); ctx.machine.restore(s); return text(screen(v)); });

server.tool('pofo_lcd', 'Screenshot of the emulated 240x64 LCD as a PNG image (what the glass shows right now). scale = pixel size, default 4.',
  { scale: z.number().int().min(1).max(8).default(4) },
  async ({ scale }) => { const e = need(); if (e) return e; return { content: [{ type: 'image', data: lcdPng(ctx.machine, scale).toString('base64'), mimeType: 'image/png' }] }; });

server.tool('pofo_view', 'Start a localhost page that shows the emulated screen (LCD picture plus the text, in a modal, with a connection light and a link to a transcript of the screens) and open it in the browser (macOS `open`). By default the page only watches: the emulator moves only when a tool runs it. Its Interactive switch lets emulated time run in real time and sends your keys to the Portfolio; switched off it is read-only again. The URL carries a secret token. open=false only returns the URL.',
  { open: z.boolean().default(true) },
  async ({ open }) => text(`screen viewer: ${await startViewer(() => ctx, open, viewExtra)}`));

// Optional plugin: POFO_MCP_PLUGIN=/abs/path/plugin.mjs, default export (api) => void. Trusted code, like the command line.
if (process.env.POFO_MCP_PLUGIN) {
  try {
    const plugin = await import(pathToFileURL(path.resolve(process.env.POFO_MCP_PLUGIN)).href);
    await plugin.default({ server, z, H, text, fail, need, hex, int, getCtx: () => ctx, beforeReset, afterBoot, viewStatus });
  } catch (err) { console.error(`pofo MCP: plugin ${process.env.POFO_MCP_PLUGIN} failed: ${err.message}`); process.exit(1); }
}

await server.connect(new StdioServerTransport());
