// Karta 256 KB: dwa układy woluminu na stronach i nagłówek strony.
//
// Karta większa niż 128-kilobajtowe okno w mapie procesora jest stronicowana:
// numer strony wpisany pod 0Ah okna wybiera, które 128 KB widać. Gdzie na tych
// stronach lądują sektory woluminu, zależy od tego, czy w pamięci siedzi
// UPDATE.COM, bo ROM liczy to na dwa sposoby:
//
//   - BIOS (INT 13h) ma 256 sektorów na stronie 0 i po 255 na następnych, od
//     drugiego sektora strony; cylindry liczy w górę: 511 / 16 = 32, czyli 256
//     sektorów na głowicę (E000:0DEA);
//   - sterownik DIP-DOS-u dzieli 511 sektorów na 2 głowice w dół, po 255
//     (FF00:03E4), więc sektor wolumenu 255 wysyła jako głowicę 1, sektor 1 -
//     a to dla BIOS-u sektor 256, strona 1 pod 200h.
//
// Bez UPDATE.COM ("rom") sektor 1FE00h stoi więc pusty, a sektor wolumenu 510
// wychodzi jako głowica 2, której BIOS nie przyjmuje. UPDATE.COM 1.10 przejmuje
// INT 13h i przelicza po swojemu, więc z nim ("update") sektor N wolumenu to
// sektor N BIOS-u. Od sektora 255 układy różnią się o jeden sektor.
//
// UPDATE.COM po każdym dostępie do stronicowanej karty sprawdza też bajt 7Dh
// strony: FORMAT z ROM-u zostawia na początku każdej strony po pierwszej
// nagłówek "DM" ... "P" i numer strony. Bez niego UPDATE.COM pisze
// "Set:01 Got:F6" i zatrzymuje maszynę.
//
// Zestaw sprawdza oba układy w fat12.js i zgodność każdego z ROM-em: odczyt
// sektorów przez INT 25h i kopiowanie pliku przez granicę stron poleceniem COPY.
// Części z UPDATE.COM potrzebują pliku tools/UPDATE.COM, którego projekt nie
// rozpowszechnia; bez niego są pomijane.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot, run, bootToPrompt, callInterrupt, type, screen, romsAvailable } from '../pofo-headless.mjs';
import {
  formatCard, readBPB, addFile, readFile, listFiles, ensurePageHeaders, detectLayout,
} from '../../js/ui/fat12.js';

const UPDATE_COM = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'UPDATE.COM');

let fails = 0;
const check = (n, ok, d = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`);
  if (!ok) fails++;
};

/** Ciąg, w którym żaden blok 512 B nie powtarza innego. */
function wzorzec(n, seed = 0x7E4D) {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x ^= (x << 7) & 0xFFFF; x ^= x >> 9; x ^= (x << 8) & 0xFFFF;
    out[i] = x & 0xFF;
  }
  return out;
}

const rowne = (a, ai, b, bi, n) => {
  for (let i = 0; i < n; i++) if (a[ai + i] !== b[bi + i]) return false;
  return true;
};
const roznice = (a, b) => {
  let n = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++;
  return n;
};
const tylkoF6 = (img, od, n) => img.subarray(od, od + n).every((v) => v === 0xF6);

const PAGE = 0x20000;
const UKLADY = { rom: {}, update: { update: true } };
const DATE = new Date(2026, 0, 1);

/** Pierwszy sektor wolumenu, na którym zaczyna się plik. */
function pierwszySektor(img, name, opts) {
  const bpb = readBPB(img, opts);
  const e = listFiles(img, '', opts).find((f) => f.name === name);
  return e ? bpb.dataStartSector + (e.cluster - 2) * bpb.sectorsPerCluster : -1;
}

// ---- 1. obraz z panelu ------------------------------------------------------

{
  const img = formatCard(262144);
  check('nagłówek strony 1: "DM" pod 0h, "P" i 01 pod 7Ch-7Dh, reszta sektora zerami',
    img[PAGE] === 0x44 && img[PAGE + 1] === 0x4D && img[PAGE + 0x7C] === 0x50 && img[PAGE + 0x7D] === 1 &&
    img.subarray(PAGE + 2, PAGE + 0x7C).every((v) => v === 0) &&
    img.subarray(PAGE + 0x7E, PAGE + 512).every((v) => v === 0));
  check('sektor 1FE00h zostaje wypełnieniem FORMAT-u (F6h)', tylkoF6(img, PAGE - 512, 512));
  check('karta 256 KB: 499 klastrów bez UPDATE.COM', readBPB(img).clusterCount === 499,
        String(readBPB(img).clusterCount));
  check('karta 256 KB: 500 klastrów z UPDATE.COM', readBPB(img, UKLADY.update).clusterCount === 500,
        String(readBPB(img, UKLADY.update).clusterCount));
  check('pusta karta: układu nie da się (i nie trzeba) rozpoznać', detectLayout(img) === null);

  const maly = formatCard(131072);
  check('karta 128 KB nie dostaje nagłówka i ma ten sam wolumin w obu układach',
    !ensurePageHeaders(maly) && readBPB(maly, UKLADY.update).clusterCount === readBPB(maly).clusterCount &&
    readBPB(maly).clusterCount === 246, String(readBPB(maly).clusterCount));
}

// Plik od pierwszego sektora danych do końca karty, w danym układzie. Sektor N
// wolumenu niesie wtedy fragment pliku od (N - start) * 512.
function pelnaKarta(opts) {
  const img = formatCard(262144);
  const bpb = readBPB(img, opts);
  const dane = wzorzec(bpb.clusterCount * bpb.clusterSize);
  addFile(img, 'FULL.BIN', dane, DATE, '', opts);
  return { img, dane, start: pierwszySektor(img, 'FULL.BIN', opts) };
}

{
  const r = pelnaKarta(UKLADY.rom);
  check('bez UPDATE.COM sektor 254 leży pod 1FC00h', rowne(r.img, 0x1FC00, r.dane, (254 - r.start) * 512, 512));
  check('bez UPDATE.COM sektor 255 leży na stronie 1 pod 200h', rowne(r.img, PAGE + 0x200, r.dane, (255 - r.start) * 512, 512));
  check('bez UPDATE.COM sektor 509 leży na końcu karty', rowne(r.img, 2 * PAGE - 512, r.dane, (509 - r.start) * 512, 512));
  check('bez UPDATE.COM sektor 1FE00h zostaje pusty', tylkoF6(r.img, PAGE - 512, 512));
  check('nagłówek strony przetrwał zapis pliku', r.img[PAGE] === 0x44 && r.img[PAGE + 0x7D] === 1);
  check('rozpoznany układ: bez UPDATE.COM', detectLayout(r.img) === 'rom', String(detectLayout(r.img)));
  check('panel czyta plik bez zmian', roznice(readFile(r.img, 'FULL.BIN', '', UKLADY.rom), r.dane) === 0);

  const u = pelnaKarta(UKLADY.update);
  check('z UPDATE.COM sektor 255 leży pod 1FE00h', rowne(u.img, PAGE - 512, u.dane, (255 - u.start) * 512, 512));
  check('z UPDATE.COM sektor 256 leży na stronie 1 pod 200h', rowne(u.img, PAGE + 0x200, u.dane, (256 - u.start) * 512, 512));
  check('z UPDATE.COM sektor 510 leży na końcu karty', rowne(u.img, 2 * PAGE - 512, u.dane, (510 - u.start) * 512, 512));
  check('nagłówek strony przetrwał zapis pliku', u.img[PAGE] === 0x44 && u.img[PAGE + 0x7D] === 1);
  check('rozpoznany układ: z UPDATE.COM', detectLayout(u.img) === 'update', String(detectLayout(u.img)));
  check('panel czyta plik bez zmian', roznice(readFile(u.img, 'FULL.BIN', '', UKLADY.update), u.dane) === 0);
  check('ten sam plik w złym układzie wychodzi przesunięty',
    roznice(readFile(u.img, 'FULL.BIN', '', UKLADY.rom).subarray(0, 499 * 512), u.dane.subarray(0, 499 * 512)) > 0);
}

{
  // Karta 256 KB z panelu sprzed 1.05: sektor z rejestrem strony wypełniony F6h.
  const stara = formatCard(262144);
  stara.fill(0xF6, PAGE, PAGE + 512);
  check('stara karta z panelu dostaje nagłówek strony', ensurePageHeaders(stara) &&
    rowne(stara, PAGE, formatCard(262144), PAGE, 512));
  check('drugi raz nic się nie zmienia', !ensurePageHeaders(stara));

  const obca = formatCard(262144);
  obca.fill(0x00, PAGE, PAGE + 512);
  obca[PAGE + 5] = 0x77;
  check('sektor, który nie jest wypełnieniem F6h, zostaje nietknięty', !ensurePageHeaders(obca) && obca[PAGE] === 0);

  const rom = new Uint8Array(262144).fill(0xFF);
  check('obraz bez systemu plików zostaje nietknięty', !ensurePageHeaders(rom) && rom.every((v) => v === 0xFF));
}

// ---- 2. ROM ------------------------------------------------------------------

if (!romsAvailable()) {
  console.log('POMINIĘTE (część z ROM-em) — brak plików ROM w rom/ (patrz README)');
  process.exit(fails ? 1 : 0);
}
const updateCom = fs.existsSync(UPDATE_COM) ? new Uint8Array(fs.readFileSync(UPDATE_COM)) : null;

/** Uruchamia maszynę z kartą w slocie A:, opcjonalnie z UPDATE.COM w pamięci. */
function maszyna(img, zUpdate) {
  const { machine, cpu } = boot();
  bootToPrompt(machine, cpu);
  machine.insertCardA(img, true);
  run(machine, cpu, 300);
  if (zUpdate) {
    type(machine, cpu, 'a:update\n');
    run(machine, cpu, 3000);
  }
  return { machine, cpu };
}

const wektor13 = (machine) => {
  const w = (a) => machine.read8(a) | (machine.read8(a + 1) << 8);
  return (w(0x4E) << 4) + w(0x4C);
};

// Bufor w lustrze pamięci ekranu, powyżej 1920 bajtów trybu graficznego —
// obszaru, którego DOS przy wierszu poleceń nie rusza.
const SEG = 0xB000, OFS = 0x800, DS = 3;
function sektorPrzezDOS(machine, cpu, nr) {
  for (let i = 0; i < 512; i++) machine.write8((SEG << 4) + OFS + i, 0xEE);
  cpu.sregs[DS] = SEG;
  const r = callInterrupt(machine, cpu, 0x25, { ax: 0x0000, cx: 1, dx: nr, bx: OFS });
  if (!r.halted) return null;
  const buf = new Uint8Array(512);
  for (let i = 0; i < 512; i++) buf[i] = machine.read8((SEG << 4) + OFS + i);
  return buf;
}

{
  // FORMAT z ROM-u na czystej karcie i formatCard() dają ten sam obraz.
  const czysta = new Uint8Array(262144);
  const { machine, cpu } = boot();
  bootToPrompt(machine, cpu);
  machine.insertCardA(czysta, true);
  run(machine, cpu, 300);
  type(machine, cpu, 'format a:\n');
  run(machine, cpu, 3000);
  type(machine, cpu, 'y');
  for (let i = 0; i < 40 && !screen(machine).some((l) => l.includes('Format another')); i++) run(machine, cpu, 1000);
  const n = roznice(czysta, formatCard(262144));
  check('obraz z panelu jest bajt w bajt taki jak po FORMAT z ROM-u', n === 0, n ? `${n} bajtów różnych` : '');
}

for (const [uklad, opts] of Object.entries(UKLADY)) {
  const zUpdate = uklad === 'update';
  if (zUpdate && !updateCom) {
    console.log('POMINIĘTE (część z UPDATE.COM) — brak pliku tools/UPDATE.COM');
    continue;
  }
  const nazwa = zUpdate ? 'z UPDATE.COM' : 'bez UPDATE.COM';

  // Odczyt sektorów przez INT 25h z karty zapisanej w panelu w tym układzie.
  {
    const img = formatCard(262144);
    if (zUpdate) addFile(img, 'UPDATE.COM', updateCom, DATE, '', opts);
    const bpb = readBPB(img, opts);
    const wolne = bpb.clusterCount - (zUpdate ? Math.ceil(updateCom.length / 512) : 0);
    const dane = wzorzec(wolne * bpb.clusterSize);
    addFile(img, 'FULL.BIN', dane, DATE, '', opts);
    const start = pierwszySektor(img, 'FULL.BIN', opts);

    const { machine, cpu } = maszyna(img, zUpdate);
    if (zUpdate) {
      const v = wektor13(machine);
      check(`${nazwa}: INT 13h wskazuje do RAM-u (na tym opiera się ostrzeżenie na stronie)`, v > 0 && v < 0xA0000,
            v.toString(16));
    } else {
      check(`${nazwa}: INT 13h zostaje w ROM-ie (E000:0B20)`, wektor13(machine) === 0xE0B20, wektor13(machine).toString(16));
    }

    const sektory = zUpdate ? [254, 255, 256, 509, 510] : [254, 255, 256, 509];
    for (const nr of sektory) {
      const buf = sektorPrzezDOS(machine, cpu, nr);
      if (!buf) { check(`${nazwa}: ROM oddaje sektor ${nr}`, false, 'usługa nie wróciła'); continue; }
      const ok = rowne(buf, 0, dane, (nr - start) * 512, 512);
      check(`${nazwa}: ROM czyta sektor ${nr} stamtąd, gdzie go zapisał panel`, ok,
            ok ? '' : `dostaliśmy ${Buffer.from(buf.slice(0, 8)).toString('hex')}`);
    }
    if (!zUpdate) {
      const buf = sektorPrzezDOS(machine, cpu, 510);
      check(`${nazwa}: sektora 510 ROM nie oddaje (głowica 2)`, !!buf && buf.every((v) => v === 0xEE));
    }
  }

  // DIP-DOS kopiuje plik przez granicę stron; panel ma go odczytać.
  {
    const img = formatCard(262144);
    if (zUpdate) addFile(img, 'UPDATE.COM', updateCom, DATE, '', opts);
    const bpb = readBPB(img, opts);
    // Wypełniacz do sektora 200, źródło w 200-229, kopia od 230 przez granicę.
    const zajete = zUpdate ? Math.ceil(updateCom.length / 512) : 0;
    const wypelniacz = wzorzec((200 - bpb.dataStartSector - zajete) * 512, 0x1111);
    addFile(img, 'FILLER.BIN', wypelniacz, DATE, '', opts);
    const zrodlo = wzorzec(29 * 512 + 100, 0x2222);
    addFile(img, 'SRC.BIN', zrodlo, DATE, '', opts);

    const { machine, cpu } = maszyna(img, zUpdate);
    type(machine, cpu, 'copy a:src.bin a:dst.bin\n');
    for (let i = 0; i < 20 && !screen(machine).some((l) => l.includes('copied')); i++) run(machine, cpu, 1000);
    run(machine, cpu, 500);
    const ekran = screen(machine);
    check(`${nazwa}: COPY kończy się "1 File copied"`, ekran.some((l) => l.includes('1 File copied')),
          ekran.slice(-3).join(' | '));

    const od = pierwszySektor(img, 'DST.BIN', opts);
    check(`${nazwa}: kopia zaczyna się przed sektorem 255 i przechodzi przez granicę stron`,
          od > 0 && od < 255 && od + 30 > 256, String(od));
    const kopia = readFile(img, 'DST.BIN', '', opts);
    const n = kopia ? roznice(kopia, zrodlo) : -1;
    check(`${nazwa}: panel czyta kopię zrobioną przez DIP-DOS bez zmian`, n === 0, n < 0 ? 'brak pliku' : `${n} bajtów różnych`);
    const drugi = readFile(img, 'DST.BIN', '', zUpdate ? UKLADY.rom : UKLADY.update);
    check(`${nazwa}: w drugim układzie ta sama kopia wychodzi przesunięta`, !!drugi && roznice(drugi, zrodlo) > 0);
    check(`${nazwa}: rozpoznany układ zgadza się z tym, czym pisał DIP-DOS`, detectLayout(img) === uklad,
          String(detectLayout(img)));
    check(`${nazwa}: nagłówek strony nienaruszony`, img[PAGE] === 0x44 && img[PAGE + 0x7D] === 1);
  }
}

{
  // Karta mieszcząca się w oknie nie ma żadnej przerwy.
  const maly = formatCard(131072);
  const b2 = readBPB(maly);
  const dane = wzorzec((256 - b2.dataStartSector) * b2.sectorSize);
  addFile(maly, 'PLIK.BIN', dane, DATE);
  check('na karcie 128 KB sektor 255 leży płasko pod 1FE00h', rowne(maly, 0x1FE00, dane, dane.length - 512, 512));
}

process.exit(fails ? 1 : 0);
