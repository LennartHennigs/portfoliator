// Smoke test for pofo_lcd and pofo_view, through the SDK client over stdio:  node tools/mcp/check-view.mjs
// Needs the ROM files in rom/ and `npm install` in tools/mcp; skips without them. Exit code 0 = all checks passed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
if (!fs.existsSync(path.join(here, '../../rom/c101781-007.u3'))) { console.log('skip  needs the ROM files in rom/'); process.exit(0); }
let fails = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails++; };
const c = new Client({ name: 'check-view', version: '0' });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, 'server.mjs')] }));
const call = async (name, args = {}) => { try { const r = await c.callTool({ name, arguments: args }); return { err: !!r.isError, text: r.content[0].text, content: r.content }; } catch (e) { return { err: true, text: e.message }; } };

check((await call('pofo_lcd')).err, 'pofo_lcd before pofo_boot is an error');
await call('pofo_boot', { view: 'none' });
const lcd = await call('pofo_lcd', { scale: 2 });
const png = Buffer.from(lcd.content[0].data, 'base64');
check(lcd.content[0].type === 'image' && png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 480, 'pofo_lcd returns a PNG (480 px wide at scale 2)');

const url = (await call('pofo_view', { open: false })).text.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[\w-]+/)?.[0];
check(!!url, 'pofo_view returns the URL');
const base = url.split('?')[0].slice(0, -1), tok = url.split('?')[1];
const json = async (p) => (await fetch(`${base}${p}?${tok}`)).json();
const post = (p, b) => fetch(`${base}${p}?${tok}`, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.status);
check((await fetch(`${base}/screen.json`)).status === 403, 'no token, no data');
const shot = await json('/screen.json');
check(/c>|DIP/.test(shot.text) && shot.png.length > 100 && shot.live === false, 'screen.json has the text, the LCD picture, Interactive off');
check(await post('/key', { code: 'KeyQ' }) === 409, 'keys are refused while Interactive is off');
await post('/live', { on: true });
check((await json('/screen.json')).live === true, 'Interactive on');
await post('/key', { code: 'KeyV' }); await new Promise((r) => setTimeout(r, 600));
check((await json('/screen.json')).text.includes('v'), 'a key sent while Interactive reaches the Portfolio');
await post('/live', { on: false });
const log = await (await fetch(`${base}/transcript?${tok}`)).text();
check(/=== boot/.test(log), '/transcript lists the boot');
await c.close();
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
process.exit(fails ? 1 : 0);
