// Serwer MCP: wtyczka (POFO_MCP_PLUGIN) - haki beforeReset / afterBoot i błąd przy ładowaniu.
// Potrzebuje rom/ i `npm install` w tools/mcp; bez nich zestaw się pomija.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as H from '../pofo-headless.mjs';

const mcp = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../mcp');
const server = path.join(mcp, 'server.mjs');
let fails = 0;
const check = (n, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); if (!ok) fails++; };

if (!H.romsAvailable() || !fs.existsSync(path.join(mcp, 'node_modules'))) { console.log('SKIP  brak rom/ albo npm install w tools/mcp'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pofo-plugin-'));
const plugin = path.join(tmp, 'plugin.mjs');
fs.writeFileSync(plugin, `export default ({ server, z, text, need, getCtx, beforeReset, afterBoot }) => {
  const log = [];
  beforeReset.push((machine, cpu) => log.push(machine && cpu ? 'before' : 'bad'));
  afterBoot.push((ctx) => { ctx.mark = 'x'; log.push('after'); });
  server.tool('plugin_log', 'test', {}, async () => need() || text(log.join(',') + ' mark=' + getCtx().mark));
};`);

const { Client } = await import(path.join(mcp, 'node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'));
const { StdioClientTransport } = await import(path.join(mcp, 'node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js'));
const c = new Client({ name: 'test', version: '0' });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [server], env: { ...process.env, POFO_MCP_PLUGIN: plugin } }));
const call = async (name, args = {}) => (await c.callTool({ name, arguments: args })).content[0].text;

check('narzędzie wtyczki jest na liście', (await c.listTools()).tools.some((t) => t.name === 'plugin_log'));
check('przed pofo_boot narzędzie wtyczki zgłasza brak maszyny', /pofo_boot/.test(await call('plugin_log')));
await call('pofo_boot');
check('beforeReset przed afterBoot, ctx dostępny', (await call('plugin_log')) === 'before,after mark=x');
await call('pofo_boot');
check('każdy pofo_boot uruchamia oba haki', (await call('plugin_log')) === 'before,after,before,after mark=x');
await c.close();

const bad = spawnSync(process.execPath, [server], { env: { ...process.env, POFO_MCP_PLUGIN: path.join(tmp, 'nie-ma.mjs') }, encoding: 'utf8', timeout: 20000 });
check('zła wtyczka kończy serwer z komunikatem', bad.status === 1 && /plugin .* failed/.test(bad.stderr));

fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
