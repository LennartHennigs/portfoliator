// Podkatalogi na obrazach kart.
//
// Okno karty pokazywało tylko katalog główny, a pliki dało się dokładać wyłącznie
// tam — z jego sztywnym limitem 32, 64 albo 128 pozycji. Od 1.04 js/ui/fat12.js
// zakłada katalogi, wchodzi do nich i zapisuje w nich pliki.
//
// Dowodem nie jest tu zgodność z naszym własnym czytnikiem, tylko z ROM-em. Zestaw
// sprawdza więc obie strony naraz:
//
//   1. sam zapis: wpisy "." i "..", łańcuch FAT, katalog rosnący o klaster,
//      brak miejsca, który nie zostawia karty w pół drogi, usuwanie z zawartością;
//   2. katalogi założone u nas czyta DIP-DOS (DIR, TYPE, CHKDSK, RD), a katalog
//      założony przez DIP-DOS-owe MD i plik skopiowany tam przez COPY czyta nasz
//      czytnik — i katalog z MD ma co do bajta ten sam układ co nasz.

import { boot, run, press, chord, type, screen, bootToPrompt, romsAvailable } from '../pofo-headless.mjs';
import {
  formatCard, readBPB, listFiles, addFile, readFile, deleteFile,
  makeDir, deleteDir, dirExists, countTree, freeSpace, readPath,
} from '../../js/ui/fat12.js';

let fails = 0;
const check = (n, ok, d = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`);
  if (!ok) fails++;
};

const WHEN = new Date(2026, 10, 29, 12, 0, 0);
const text = (s) => new TextEncoder().encode(s);
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const names = (img, path) => listFiles(img, path).map((e) => e.name).sort().join(',');

/** Ciąg, w którym żaden blok 512 B nie powtarza innego. */
function pattern(n, seed = 0x7E4D) {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x ^= (x << 7) & 0xFFFF; x ^= x >> 9; x ^= (x << 8) & 0xFFFF;
    out[i] = x & 0xFF;
  }
  return out;
}

/** Wpis katalogu (32 B) pod danym przesunięciem obrazu. */
const entry = (img, off) => ({
  raw: String.fromCharCode(...img.subarray(off, off + 11)),
  attr: img[off + 11],
  cluster: img[off + 26] | (img[off + 27] << 8),
  size: img[off + 28] | (img[off + 29] << 8) | (img[off + 30] << 16) | (img[off + 31] << 24),
});

function fatEntry(img, bpb, c) {
  const off = bpb.fatStart + c + (c >> 1);
  const w = img[off] | (img[off + 1] << 8);
  return (c & 1) ? (w >> 4) : (w & 0xFFF);
}

/** Przesunięcie klastra w obrazie, z kilobajtową przerwą kart 256 KB. */
function clusterAt(bpb, img, c) {
  const flat = (bpb.dataStartSector + (c - 2) * bpb.sectorsPerCluster) * bpb.sectorSize;
  const gap = img.length > 0x20000 ? 1024 : 0;
  return flat + gap * Math.floor((flat + bpb.sectorSize) / 0x20000);
}

// ---- 1. sam zapis ------------------------------------------------------------

{
  const img = formatCard(131072);
  const bpb = readBPB(img);
  const free0 = freeSpace(img);

  check('makeDir zwraca nazwę 8.3', makeDir(img, 'gry', '', WHEN) === 'GRY');
  const root = listFiles(img);
  const gry = root.find((e) => e.name === 'GRY');
  check('w katalogu głównym jest GRY jako katalog', !!gry && gry.isDirectory && gry.size === 0);
  check('katalog zajął dokładnie jeden klaster', freeSpace(img) === free0 - bpb.clusterSize);
  check('klaster katalogu jest końcem łańcucha', gry && fatEntry(img, bpb, gry.cluster) === 0xFFF);

  const base = clusterAt(bpb, img, gry.cluster);
  const dot = entry(img, base), dotdot = entry(img, base + 32);
  check('pierwszy wpis to "." wskazujący na sam katalog',
        dot.raw === '.          ' && dot.attr === 0x10 && dot.cluster === gry.cluster);
  check('drugi wpis to ".." wskazujący na katalog główny (0)',
        dotdot.raw === '..         ' && dotdot.attr === 0x10 && dotdot.cluster === 0);
  check('reszta klastra wyzerowana', img.subarray(base + 64, base + bpb.clusterSize).every((b) => b === 0));
  check('listFiles katalogu nie pokazuje "." ani ".."', listFiles(img, 'GRY').length === 0);
  check('dirExists widzi GRY, nie widzi BRAK', dirExists(img, 'GRY') && !dirExists(img, 'BRAK'));

  makeDir(img, 'PLANSZE', 'GRY', WHEN);
  const pl = listFiles(img, 'GRY').find((e) => e.name === 'PLANSZE');
  const plBase = clusterAt(bpb, img, pl.cluster);
  check('zagnieżdżony katalog: ".." wskazuje na klaster rodzica',
        entry(img, plBase + 32).cluster === gry.cluster);

  const dane = pattern(1500);
  addFile(img, 'poziom1.dat', dane, WHEN, 'GRY\\PLANSZE');
  addFile(img, 'README.TXT', text('w katalogu glownym'), WHEN);
  check('plik w GRY\\PLANSZE czyta się z powrotem', same(readFile(img, 'POZIOM1.DAT', 'GRY\\PLANSZE'), dane));
  check('ukośnik zwykły działa jak odwrotny', same(readFile(img, 'POZIOM1.DAT', 'GRY/PLANSZE'), dane));
  check('readPath dochodzi do tego samego pliku', same(readPath(img, 'GRY/PLANSZE/POZIOM1.DAT'), dane));
  check('katalog główny bez zmian poza nowymi pozycjami', names(img, '') === 'GRY,README.TXT');
  check('stare wywołania bez ścieżki dalej działają na katalogu głównym',
        same(readFile(img, 'README.TXT'), text('w katalogu glownym')));
  check('plik z podkatalogu nie wycieka do katalogu głównego', readFile(img, 'POZIOM1.DAT') === null);

  // Podmiana pliku o tej samej nazwie zwalnia stary łańcuch.
  const before = freeSpace(img);
  addFile(img, 'POZIOM1.DAT', pattern(200, 0x1234), WHEN, 'GRY\\PLANSZE');
  check('podmiana pliku w podkatalogu oddaje stare klastry',
        freeSpace(img) === before + 2 * bpb.clusterSize, `${before} -> ${freeSpace(img)}`);
  check('podmieniony plik ma nową treść', same(readFile(img, 'POZIOM1.DAT', 'GRY\\PLANSZE'), pattern(200, 0x1234)));

  // Kolizje nazw.
  let err = '';
  try { makeDir(img, 'gry', '', WHEN); } catch (e) { err = e.message; }
  check('drugi katalog o tej samej nazwie jest odrzucony', /zajęta/.test(err), err);
  err = '';
  try { makeDir(img, 'readme.txt', '', WHEN); } catch (e) { err = e.message; }
  check('katalog o nazwie istniejącego pliku jest odrzucony', /zajęta/.test(err), err);
  err = '';
  try { addFile(img, 'GRY', text('x'), WHEN); } catch (e) { err = e.message; }
  check('plik o nazwie istniejącego katalogu jest odrzucony', /katalog o nazwie GRY/.test(err), err);
  check('deleteFile nie usuwa katalogu', deleteFile(img, 'GRY') === false && dirExists(img, 'GRY'));
  for (const bad of ['', '   ', '.', '..']) {
    err = '';
    try { makeDir(img, bad, '', WHEN); } catch (e) { err = e.message; }
    check(`pusta albo kropkowa nazwa „${bad}” jest odrzucona`, /Podaj nazwę/.test(err), err);
  }
  err = '';
  try { addFile(img, 'X.TXT', text('x'), WHEN, 'NIEMA'); } catch (e) { err = e.message; }
  check('zapis do nieistniejącego katalogu zgłasza błąd', /nie ma katalogu NIEMA/.test(err), err);

  // Liczenie i usuwanie z zawartością.
  const tree = countTree(img, 'GRY');
  check('countTree liczy całe poddrzewo', tree.files === 1 && tree.dirs === 1, JSON.stringify(tree));
  check('deleteFile w podkatalogu', deleteFile(img, 'POZIOM1.DAT', 'GRY\\PLANSZE') &&
        listFiles(img, 'GRY\\PLANSZE').length === 0);
  addFile(img, 'A.BIN', pattern(3000), WHEN, 'GRY\\PLANSZE');
  addFile(img, 'B.BIN', pattern(700), WHEN, 'GRY');
  check('deleteDir usuwa katalog razem z zawartością', deleteDir(img, 'GRY') && !dirExists(img, 'GRY'));
  check('po deleteDir wolne miejsce wraca co do bajta (zostaje tylko README)',
        freeSpace(img) === free0 - bpb.clusterSize, `${freeSpace(img)} wobec ${free0 - bpb.clusterSize}`);
  check('deleteDir na nieistniejącym katalogu daje false', deleteDir(img, 'GRY') === false);
}

// Katalog rosnący o klaster: karta 32 KB ma klaster 128 B, czyli 4 wpisy.
{
  const img = formatCard(32768);
  const bpb = readBPB(img);
  makeDir(img, 'DUZY', '', WHEN);
  const files = [];
  for (let i = 0; i < 10; i++) {
    const data = text(`plik numer ${i}\r\n`);
    files.push(data);
    addFile(img, `P${i}.TXT`, data, WHEN, 'DUZY');
  }
  const dir = listFiles(img).find((e) => e.name === 'DUZY');
  let chain = 0;
  for (let c = dir.cluster; c >= 2 && c < 0xFF8; c = fatEntry(img, bpb, c)) chain++;
  check('katalog z 12 wpisami (". .." + 10) urósł do 3 klastrów', chain === 3, `${chain} klastrów`);
  check('wszystkie 10 plików widać na liście', listFiles(img, 'DUZY').length === 10);
  check('każdy plik czyta się z powrotem',
        files.every((d, i) => same(readFile(img, `P${i}.TXT`, 'DUZY'), d)));

  // Brak miejsca nie zostawia karty w pół drogi.
  const big = pattern(freeSpace(img) + 1);
  const snapshot = img.slice();
  let err = '';
  try { addFile(img, 'ZADUZY.BIN', big, WHEN, 'DUZY'); } catch (e) { err = e.message; }
  check('za duży plik jest odrzucony', /Za mało miejsca/.test(err), err);
  check('a karta zostaje bajt w bajt taka jak przed próbą', same(img, snapshot));

  // Katalog główny 32 KB ma 32 pozycje: makeDir na pełnym katalogu głównym.
  const full = formatCard(32768);
  for (let i = 0; i < 32; i++) addFile(full, `R${i}.TXT`, text('x'), WHEN);
  const before = full.slice();
  err = '';
  try { makeDir(full, 'NOWY', '', WHEN); } catch (e) { err = e.message; }
  check('makeDir na pełnym katalogu głównym zgłasza limit', /limit 32/.test(err), err);
  check('i niczego nie zmienia', same(full, before));
}

// Karta 256 KB: katalog i plik za granicą strony, czyli za kilobajtową przerwą.
{
  const img = formatCard(262144);
  const bpb = readBPB(img);
  addFile(img, 'FILLER.BIN', pattern(140000), WHEN);
  makeDir(img, 'DALEKO', '', WHEN);
  const dir = listFiles(img).find((e) => e.name === 'DALEKO');
  const at = clusterAt(bpb, img, dir.cluster);
  check('katalog leży na drugiej stronie karty', at > 0x20000, '0x' + at.toString(16));
  const data = pattern(5000, 0x5151);
  addFile(img, 'DANE.BIN', data, WHEN, 'DALEKO');
  check('plik w tym katalogu czyta się z powrotem', same(readFile(img, 'DANE.BIN', 'DALEKO'), data));
}

// Uszkodzony wpis: rozmiar 4 GB nie może dać tablicy większej niż karta.
{
  const img = formatCard(131072);
  addFile(img, 'ZLY.TXT', text('abc'), WHEN, '');
  const off = readBPB(img).rootStart + listFiles(img, '').find((e) => e.name === 'ZLY.TXT').index * 32;
  img.fill(0xFF, off + 28, off + 32);
  const got = readFile(img, 'ZLY.TXT', '');
  check('rozmiar 4 GB we wpisie nie daje tablicy większej niż karta', !!got && got.length <= img.length, `${got && got.length} B`);
  const viaPath = (() => { try { return readPath(img, 'ZLY.TXT'); } catch (e) { return e; } })();
  check('to samo przez readPath (rozmiar nie robi się ujemny)', viaPath instanceof Uint8Array && viaPath.length <= img.length, String(viaPath && viaPath.length));
}

// ---- 2. zgodność z DIP-DOS-em ----------------------------------------------

if (!romsAvailable()) {
  console.log('POMINIĘTE (część 2) — brak plików ROM w rom/ (patrz README)');
  process.exit(fails ? 1 : 0);
}

/** Wpisuje polecenie DOS-u; ukośnik odwrotny ma na klawiaturze własny klawisz. */
function command(machine, cpu, line, ms = 2500) {
  for (const ch of line) {
    if (ch === '\\') press(machine, cpu, 'Backslash');
    else type(machine, cpu, ch);
  }
  press(machine, cpu, 'Enter');
  run(machine, cpu, ms);
}

/** Ekran od ostatniego wystąpienia polecenia do końca. */
function after(machine, marker) {
  const lines = screen(machine);
  let i = lines.length - 1;
  while (i >= 0 && !lines[i].toUpperCase().includes(marker.toUpperCase())) i--;
  return lines.slice(Math.max(0, i)).join('\n');
}

/** Liczba plików z wiersza podsumowania DIR, na wypadek gdyby lista się przewinęła. */
const fileCount = (s) => { const m = /(\d+)\s+File/i.exec(s); return m ? Number(m[1]) : -1; };

{
  // Karta zrobiona u nas: dwa poziomy, pusty katalog i katalog rosnący.
  const card = formatCard(32768);
  makeDir(card, 'GRY', '', WHEN);
  makeDir(card, 'PLANSZE', 'GRY', WHEN);
  makeDir(card, 'PUSTY', '', WHEN);
  makeDir(card, 'DUZY', '', WHEN);
  addFile(card, 'HELLO.TXT', text('AHOJ Z PODKATALOGU\r\n'), WHEN, 'GRY\\PLANSZE');
  addFile(card, 'SRC.TXT', text('KOPIA PRZEZ COPY\r\n'), WHEN);
  for (let i = 0; i < 10; i++) addFile(card, `P${i}.TXT`, text(`${i}\r\n`), WHEN, 'DUZY');

  const { machine, cpu } = boot();
  machine.insertCardA(card, true);
  machine.reset(); cpu.reset();
  bootToPrompt(machine, cpu);

  command(machine, cpu, 'DIR A:\\GRY');
  let s = after(machine, 'DIR A:');
  check('DIP-DOS: DIR A:\\GRY pokazuje PLANSZE jako <DIR>', /PLANSZE\s+<DIR>/i.test(s), s.replace(/\n/g, ' | '));

  command(machine, cpu, 'TYPE A:\\GRY\\PLANSZE\\HELLO.TXT');
  s = after(machine, 'TYPE A:');
  check('DIP-DOS: TYPE czyta plik dwa poziomy w głąb', /AHOJ Z PODKATALOGU/.test(s), s.replace(/\n/g, ' | '));

  command(machine, cpu, 'DIR A:\\DUZY', 4000);
  s = after(machine, 'File');
  // DIP-DOS wlicza do „Files” także "." i "..", stąd 10 + 2 (przy GRY: „3 Files”).
  check('DIP-DOS: DIR katalogu na 3 klastrach widzi wszystkie 10 plików (+ "." i "..")',
        fileCount(screen(machine).join('\n')) === 12, s.replace(/\n/g, ' | '));

  command(machine, cpu, 'CHKDSK A:', 4000);
  s = after(machine, 'CHKDSK A:');
  check('DIP-DOS: CHKDSK A: nie zgłasza błędów',
        /bytes total disk capacity/i.test(s) && !/error|lost|invalid|cross|chain|not/i.test(s),
        s.replace(/\n/g, ' | '));

  command(machine, cpu, 'RD A:\\PUSTY');
  command(machine, cpu, 'MD A:\\NOWY');
  command(machine, cpu, 'COPY A:\\SRC.TXT A:\\NOWY', 3000);
  s = after(machine, 'COPY A:');
  check('DIP-DOS: COPY do katalogu z MD przechodzi', /1 File/i.test(s), s.replace(/\n/g, ' | '));

  const back = machine.cardA.data;
  check('RD usunął nasz pusty katalog (DOS uznał go za pusty i poprawny)', !dirExists(back, 'PUSTY'));
  check('nasz czytnik widzi katalog NOWY z MD', dirExists(back, 'NOWY'));
  check('i plik skopiowany tam przez COPY, z tą samą treścią',
        same(readFile(back, 'SRC.TXT', 'NOWY'), text('KOPIA PRZEZ COPY\r\n')));
  check('nasze katalogi przetrwały pracę DOS-u na karcie',
        names(back, 'GRY') === 'PLANSZE' && listFiles(back, 'DUZY').length === 10);

  // Układ katalogu z MD wobec naszego: "." i ".." co do pola, bez znaczników czasu.
  const bpb = readBPB(back);
  const nowy = listFiles(back).find((e) => e.name === 'NOWY');
  const gry = listFiles(back).find((e) => e.name === 'GRY');
  const strip = (b) => { const c = b.slice(); c.fill(0, 22, 26); return c; };
  const theirs = back.subarray(clusterAt(bpb, back, nowy.cluster), clusterAt(bpb, back, nowy.cluster) + 64);
  const tdot = strip(theirs.subarray(0, 32)), tdd = strip(theirs.subarray(32, 64));
  const mine = formatCard(32768);
  makeDir(mine, 'NOWY', '', WHEN);
  const mb = readBPB(mine);
  const myDir = listFiles(mine).find((e) => e.name === 'NOWY');
  const mineBytes = mine.subarray(clusterAt(mb, mine, myDir.cluster), clusterAt(mb, mine, myDir.cluster) + 64);
  const mdot = strip(mineBytes.subarray(0, 32)), mdd = strip(mineBytes.subarray(32, 64));
  // Numer klastra zależy od tego, co już leży na karcie, więc porównujemy go osobno.
  tdot.fill(0, 26, 28); mdot.fill(0, 26, 28);
  check('wpis "." z MD ma ten sam układ co nasz', same(tdot, mdot),
        `MD: ${[...tdot].map((b) => b.toString(16)).join(' ')}`);
  check('wpis ".." z MD ma ten sam układ co nasz', same(tdd, mdd),
        `MD: ${[...tdd].map((b) => b.toString(16)).join(' ')}`);
  check('"." z MD wskazuje na sam katalog', entry(theirs, 0).cluster === nowy.cluster);
  check('wpis w rodzicu ma te same atrybuty co nasz', nowy.attr === gry.attr && nowy.size === 0,
        `MD ${nowy.attr.toString(16)}, nasz ${gry.attr.toString(16)}`);
  const rest = back.subarray(clusterAt(bpb, back, nowy.cluster) + 96, clusterAt(bpb, back, nowy.cluster) + bpb.clusterSize);
  check('MD też zeruje resztę klastra (za "." "..", i za skopiowanym plikiem)', rest.every((b) => b === 0));
}

process.exit(fails ? 1 : 0);
