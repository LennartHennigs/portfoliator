// The emulated LCD as a PNG, and a small localhost page that shows it (pofo_lcd, pofo_view in server.mjs): the LCD picture,
// the text screen, a connection light, an Interactive switch (real-time clock + your keyboard) and a transcript of the screens.
// Plugins add status text and lights through the viewStatus hook.
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import * as H from '../pofo-headless.mjs';

const W = 240, H_PX = 64;
const BG = [168, 184, 150], FG = [28, 38, 28];            // greenish glass, dark pixels

const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
};

/** One LCD frame (240x64, 0/1) scaled up, as a PNG. */
export function lcdPng(machine, scale = 4) {
  const px = new Uint8Array(W * H_PX);
  machine.lcd.render(px); machine.lcd.render(px);          // twice: the cursor blink needs a settled frame
  const w = W * scale, h = H_PX * scale, row = 1 + w * 3, raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = px[Math.floor(y / scale) * W + Math.floor(x / scale)] ? FG : BG, o = y * row + 1 + x * 3;
    raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const PAGE = `<!doctype html><meta charset=utf-8><title>Portfolio screen</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1c1e1b;font:14px system-ui}
.modal{background:#2b2e29;border:1px solid #555;border-radius:12px;padding:18px;box-shadow:0 20px 60px #000a;max-width:min(96vw,1000px)}
img{width:100%;image-rendering:pixelated;border-radius:6px;display:block}
pre{margin:12px 0 0;padding:10px;background:#a8b896;color:#1c261c;border-radius:6px;overflow:auto;max-height:40vh;font:13px/1.15 ui-monospace,Menlo,monospace}
.bar{color:#9a9;margin-top:10px;display:flex;justify-content:space-between;gap:12px;align-items:center}
label{color:#cdd;cursor:pointer}.live{outline:2px solid #6c6;outline-offset:6px}
#light{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;background:#e55;box-shadow:0 0 6px #e55}
#light.ok,.dot.ok{background:#5d5;box-shadow:0 0 6px #5d5}#light.wait{background:#eb4;box-shadow:0 0 6px #eb4}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 8px 0 18px;background:#e55;box-shadow:0 0 6px #e55}
.dot.none{background:#666;box-shadow:none}
.modal.gone{opacity:.45;filter:grayscale(1)}
</style><div class=modal><img id=lcd alt="LCD"><pre id=txt>…</pre><div class=bar><span><i id=light></i><span id=st></span><span id=lights></span></span><a id=tr target=_blank style="color:#9cc">transcript</a><label><input type=checkbox id=live> Interactive</label></div></div>
<script>
const T=location.search;const post=(p,b)=>fetch(p+T,{method:'POST',body:JSON.stringify(b)});
const live=document.getElementById('live');document.getElementById('tr').href='/transcript'+T;
live.onchange=()=>{post('/live',{on:live.checked});live.blur();};   // blur: keys must not stay with the checkbox
addEventListener('keydown',e=>{if(!live.checked||e.metaKey)return;e.preventDefault();
 if(['ControlLeft','ControlRight','ShiftLeft','ShiftRight','AltLeft','AltRight'].includes(e.code))return;
 post('/key',{code:e.code,mod:e.ctrlKey?'ControlLeft':e.altKey?'AltLeft':e.shiftKey?'ShiftLeft':''});});
async function tick(){try{const r=await fetch('/screen.json'+T);const j=await r.json();
 document.getElementById('txt').textContent=j.text||'(no machine: call pofo_boot)';
 const light=document.getElementById('light'),m=document.querySelector('.modal');m.classList.remove('gone');
 light.className=j.text?'ok':'wait';
 document.getElementById('st').textContent=j.text?(j.status||'connected'):'no machine yet: call pofo_boot';
 lastOk=Date.now();
 const ls=document.getElementById('lights');ls.textContent='';for(const l of j.lights||[]){const d=document.createElement('i');d.className='dot '+(l.state==='ok'?'ok':l.state==='bad'?'':'none');ls.append(d,l.text||'');}
 document.querySelector('.modal').classList.toggle('live',!!j.live);if(document.activeElement!==live)live.checked=!!j.live;
 if(j.png)document.getElementById('lcd').src='data:image/png;base64,'+j.png;}catch(e){gone();}}
let lastOk=0;
function gone(){document.getElementById('light').className='';document.getElementById('lights').textContent='';document.querySelector('.modal').classList.add('gone');
 document.getElementById('st').textContent='DISCONNECTED: the emulator server is gone (last seen '+(lastOk?new Date(lastOk).toLocaleTimeString():'never')+')';}
tick();setInterval(tick,500);
</script>`;

// Transcript: the text screen whenever new content appeared, newest first, capped. Sampled 5x a second (and each interactive tick).
// The emulator runs synchronously inside a tool call, so screens that come and go within one pofo_run are not seen.
// A frame is kept when (1) the screen has not changed for two samples (so typing, repaints and scrolling in progress
// collapse into the screen they end on) and (2) it shows a line the previous kept frame did not have. The line the
// cursor is on (the last one) may still be growing: it only counts when it is not an extension or shortening of the
// previous last line. Page percentages like "--More--(8%)" count as the same line.
const FRAMES = 500, frames = []; let lastLines = null, lastLast = '', lastMachine = null, prevText = null, stable = 0;
const norm = (l) => l.trimEnd().replace(/\(\d+%\)/g, '(%)');
const linesOf = (t) => new Set(t.split('\n').map(norm).filter(Boolean));
const sample = (ctx) => {
  const t = H.screen(ctx.machine).join('\n'), at = new Date().toISOString().slice(11, 23);
  if (ctx.machine !== lastMachine) { lastMachine = ctx.machine; lastLines = null; prevText = null; frames.push({ at, text: null }); }   // a new boot
  if (t !== prevText) { prevText = t; stable = 0; return; }
  if (++stable !== 2) return;                                    // act once, when the screen has settled
  const all = [...linesOf(t)], last = all[all.length - 1] || '', done = all.slice(0, -1);
  if (lastLines && !done.some((l) => !lastLines.has(l)) && (lastLines.has(last) || last.startsWith(lastLast) || lastLast.startsWith(last))) return;
  lastLines = new Set(all); lastLast = last; frames.push({ at, text: t });
  if (frames.length > FRAMES) frames.shift();
};
const transcript = (last) => frames.map((f, i) => f.text === null ? `=== boot ${f.at} ===` : `--- frame ${i + 1}  ${f.at} ---\n${f.text}`).slice(-last).reverse().join('\n\n') + '\n';

let server = null, url = null, liveTimer = null, recTimer = null;
const token = crypto.randomUUID();          // any other page open in the browser could otherwise POST keys to us
const setLive = (getCtx, on) => {
  if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  if (on) { liveTimer = setInterval(() => { const c = getCtx(); if (c) try { H.run(c.machine, c.cpu, 50); sample(c); } catch {} }, 50); liveTimer.unref(); }   // emulated time runs in real time
};
// getExtra(ctx) -> { status?: string, lights?: [{ state: 'ok'|'bad'|'none', text }] } merges what plugins report.
export function startViewer(getCtx, open = true, getExtra = () => ({})) {
  const done = () => { if (open) execFile('open', [url], () => {}); return url; };
  if (server) return Promise.resolve(done());
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.searchParams.get('t') !== token && u.pathname !== '/') { res.writeHead(403); res.end(); return; }
      if (req.method === 'POST') {
        let body = ''; req.on('data', (d) => { body += d; if (body.length > 1000) req.destroy(); });
        req.on('end', () => {
          let j = {}; try { j = JSON.parse(body); } catch {}
          const ctx = getCtx(); let code = 200;
          if (u.pathname === '/live') setLive(getCtx, !!j.on);
          else if (u.pathname === '/key' && ctx && liveTimer && /^[A-Za-z0-9]{1,20}$/.test(j.code || '')) {
            try { if (j.mod) H.chord(ctx.machine, ctx.cpu, j.mod, j.code); else H.press(ctx.machine, ctx.cpu, j.code); } catch { code = 400; }
          } else code = 409;                         // keys only count while Interactive is on
          res.writeHead(code); res.end();
        });
        return;
      }
      if (u.pathname === '/transcript') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end(transcript(Math.min(+u.searchParams.get('last') || FRAMES, FRAMES)));
      } else if (u.pathname === '/screen.json') {
        const ctx = getCtx();
        const body = ctx ? { text: H.screen(ctx.machine).join('\n'), png: lcdPng(ctx.machine, 1).toString('base64'), live: !!liveTimer, ...getExtra(ctx) } : {};
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body));
      } else if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); }
      else { res.writeHead(404); res.end(); }
    });
    recTimer = setInterval(() => { const c = getCtx(); if (c) try { sample(c); } catch {} }, 200); recTimer.unref();
    server.listen(0, '127.0.0.1', () => { server.unref(); url = `http://127.0.0.1:${server.address().port}/?t=${token}`; resolve(done()); });
  });
}
