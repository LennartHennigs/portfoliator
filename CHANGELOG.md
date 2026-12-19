# Changelog

*(Polish version: [CHANGELOG-PL.MD](CHANGELOG-PL.MD).)*

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). An entry
is marked by a version number, by the date the change reached the main branch, and
by the short commit hash. The hash arrives one entry late, because a commit cannot
know its own.

## Unreleased

### Added

- **An MCP server that drives the headless emulator** (`tools/mcp/`). An LLM client such as
  Claude Code can boot the real ROM, type and press keys, read the screen, inspect registers
  and memory, call interrupts, and read or change the card in `A:`, which makes it possible
  to automate tests of the ROM and of card images. See `tools/mcp/README.md`.
  A plugin (`POFO_MCP_PLUGIN`) can add tools and attach an expansion card before the reset.

### Changed

- **The modem proxy checks which page is asking.** `tools/ws-tcp-proxy.mjs` lets in
  only `https://portfoliator.atari.org.pl`, `localhost` and `127.0.0.1`, so a web page
  you happen to have open can no longer reach your `--allow` targets. If you host
  Portfoliator elsewhere, add the address with `--origin`.

### Fixed

- A card image file larger than 16 MB is refused instead of loaded, and "Add file" refuses a
  file bigger than the card's free space before reading it.
- A damaged file entry that claims a size of several GB no longer makes the card panel
  allocate that much memory.

## 1.05 — 2026-12-18

### Fixed

- **256 KB cards made here work with `UPDATE.COM`.** A 256 KB card created in the card
  panel stopped the Portfolio the first time it was used with `UPDATE.COM` loaded:
  `UPDATE.COM` printed `Set:01 Got:F6` and the machine hung. After every access to a card
  larger than 128 KB, `UPDATE.COM` checks that each page carries its own number, which
  the ROM's `FORMAT` writes at the start of every page after the first. The panel left
  that sector blank. It now writes the number, and adds it to 256 KB cards made by
  earlier versions as soon as the page loads them. That sector never holds data.
- **The card panel reads and writes 256 KB cards the way a Portfolio with `UPDATE.COM`
  does.** DIP-DOS lays out the second half of a 256 KB card in one of two ways. Without
  `UPDATE.COM`, its own driver and the BIOS count the card's geometry differently:
  the last sector of the first half, `1FE00h`, is never used, and of the 256 000 bytes
  `CHKDSK` reports only 255 488 can be reached. `UPDATE.COM` corrects the arithmetic, and
  all 256 000 bytes are used. Past the middle of the card the two layouts are one sector
  apart. The panel knew only the first, so a file past the middle of a card written with
  `UPDATE.COM` downloaded with its data 512 bytes out of place. In the same way, a file
  added from the panel read wrong on a Portfolio running `UPDATE.COM`. The emulated
  Portfolio was right all along: it runs the ROM, and `UPDATE.COM`, as they are. Thanks
  to x86vet, who reported the misplaced sector and pointed to `UPDATE.COM`.
- **Sound comes back after the computer has slept.** On a Mac, in Safari and in Chrome,
  closing the lid could leave the emulator silent, and switching sound off and on in the
  settings did not help; only reloading the page did. After sleep the browser can leave
  the page's audio stopped, running with a clock that no longer moves, or running
  normally by every sign while nothing reaches the speaker, and the emulator kept
  playing through it. It now notices that the computer has slept and starts the audio
  afresh, at once or, where the browser wants a gesture first, at the next key press or
  click. Switching sound off and on in the settings always starts it afresh as well.
  Thanks to szymonu, who reported it and tested the fix, and to Marek Pająk, who tested
  it on a Mac as well.

### Added

- **A Card written with UPDATE.COM box** under every 256 KB card in the card panel,
  for both slots. It tells the panel which of the two layouts the card is in.
  - A new card starts with it clear.
  - A card image loaded from a file sets it from what is on the card, wherever that
    gives the answer. A note under the box says what the card looks like.
  - The setting is kept with the card, in the browser and in saved states.
  - When the emulated Portfolio has `UPDATE.COM` loaded and the box is clear, or the
    other way round, the card panel and the status bar say so.

### Note for users

- Cards stored before 1.05 come back with the box clear, which is how the panel read
  them until now. If yours was written on a Portfolio that loads `UPDATE.COM`, tick
  the box; the note under it tells which layout the card looks to be in. Changing the
  box moves nothing on the card, only the way the panel reads it.
- The project does not ship `UPDATE.COM`.

## 1.04 — 2026-12-06 — `03d2c78`

### Added

- **A second HPC-104, for 636 KB of memory.** The card panel's HPC-104 section has a new
  switch, **Second HPC-104 (memory only)**: a second module with its switch at position 2,
  whose 256 KB sits right after the first module's. After a **Cold start** the BIOS counts
  636 KB, `CHKDSK` reports 651,264 bytes of memory instead of 389,120, and drive `C:` grows
  from 94,208 to 158,720 bytes. Only the module's memory is emulated: drive `B:` stays on
  the first module, because how two card slots would share the bus is not known. The
  second module's memory is kept in the browser and in saved states like the first's;
  states saved by earlier versions load without it.
- **`tools/memtest.com`, a memory test for the HPC-104 modules.** A 1,107-byte DOS program
  that checks the modules' memory from the Portfolio's own processor, from `1F000h` up to
  where the BIOS stops counting, without destroying it: drive `C:` lives in that memory,
  so every byte is saved first and put back afterwards. It first writes a number into
  every kilobyte and reads them back only once all of them are written, which catches a
  module answering for someone else's addresses. Then it runs March C-, 55h/AAh and
  address-in-address on every byte. It prints the first failing address with what was
  written and what came back. With two modules it takes about 74 seconds of Portfolio
  time, 37 with one. It runs on a real Portfolio too.
- **Subdirectories on memory cards.** The card panel has a **New directory…** button.
  Clicking a directory's name goes into it, and `..` or a step of the path above the list
  goes back up. **Add files…**, **download** and **delete** work in the directory the
  list shows, so files no longer have to go into the root, which holds only 32, 64 or
  128 entries depending on the card. A subdirectory grows by a cluster whenever it fills.
  **Delete** next to a directory removes it with everything in it, after saying how many
  files and directories that is. Directories made here have the same layout as those
  made by DIP-DOS's own `MD`. Checked both ways on the emulated machine: DIP-DOS lists,
  reads, checks and removes them with `DIR`, `TYPE`, `CHKDSK` and `RD`, and the panel
  reads back what DIP-DOS's `MD` and `COPY` wrote.

### Fixed

- **Switching the HPC-104 off and on again no longer loses its memory.** The emulator
  forgot the module's memory when the module was switched off, and switching it back on
  brought back the memory as it was when the page was loaded, or zeros. That copy then
  replaced the one kept in the browser at the next save. Drive `C:` lives in that memory
  once the module has been counted, so its files went with it.
- **The file count on the card panel counts files only.** It used to include
  directories and the volume label.

## 1.03 — 2026-11-29 — `48b908f`

### Fixed

- **Ctrl-Alt-Del no longer waits up to two minutes and no longer resets the clock.**
  The BIOS tells its restarts apart by bit 7 of port `8051h`, which marks the ASIC as
  initialised: the BIOS sets it itself at boot, and only the reset button or a loss of
  power clears it. The emulator, following MAME, took that bit from its own wake-up
  latch, so Ctrl-Alt-Del went the way of the reset button: the BIOS waited for the next
  clock tick, which at the slow rate can be up to 128 seconds away, and then set the time
  back to midnight. Measured here, the date prompt came up after 102 seconds. It now
  comes up straight away and the clock runs on. A program that restarts the machine by
  jumping to `FFFF:0000` now gets the software cold start it gets on a Portfolio, not a
  warm restart.
- **Bit 3 of port `8050h` holds off the clock's NMI.** The BIOS clears it while it reads
  the time and on its way to OFF mode, so that the NMI cannot change the time halfway
  through; `CLI` does not stop an NMI. The emulator read that bit as the switch for the
  expansion port's interrupt and let the NMI through regardless, so a read of the time
  could, rarely, come out one tick wrong. A clock NMI that comes while the bit is clear
  now waits and is taken when the bit is set again. The expansion port's interrupt is no
  longer masked by that bit: on the board it bypasses the ASIC.
- **Ports `8050h` and `8051h` read back what was written.** Reading `8050h` returned the
  pending interrupts, as in MAME, and the ROM writes that value back after changing a bit,
  which could switch the keyboard interrupt off for a moment. In `8051h`, bit 1 is the
  card size and not a switch to an external ROM: after the BIOS wrote `82h` at boot, the
  application ROM window read as zeroes until the next write.

All three come from x86vet's book *Undocumented Atari Portfolio — Technical Reference
Supplement* (2025), and each was checked against the ROM's code. They have not been
checked on a Portfolio. Saved states from earlier versions load as they are.

## 1.02 — 2026-11-20 — `fb3b254`

### Added

- **Recording.** A new **Recording** button on the toolbar saves the emulator's picture
  and sound to a video file straight from the page, with no screen-capture software. The
  frame is either the screen in its case or the screen alone, at the panel's own
  resolution with the dot grid, contrast and inertia exactly as shown, and without the
  cursor or any of the page around it. While recording, the button shows the elapsed time
  and a click on it ends the recording and downloads the file: WebM in Chrome, Edge and
  Firefox, MP4 in Safari. Sound is recorded as heard, and can be switched on halfway
  through. The zoom is locked while a recording runs.

### Fixed

- **The Portfolio's clock is the NMI, and the Diary's alarms ring.** The clock tick was
  raised as a maskable interrupt with vector `08h`, as in MAME; on a Portfolio it is the
  non-maskable one. The ROM's NMI handler calls `INT 08h` itself and then does what
  `INT 08h` does not: it rings a due alarm, counts down to the automatic power-off and
  calls `INT 1Ch`. All of that used to be skipped, so a Diary alarm never sounded — and
  since the BIOS leaves that maskable interrupt disabled, the time at the prompt mostly
  stood still: five minutes of `TIME` came out as three, and in the page, where the clock
  box also started cleared, the time barely moved at all. Now the time keeps step with
  the machine, and an alarm set in the Diary rings, shows its window with the entry, and
  does so even with the machine switched off — it switches itself on, as the hardware
  does. At the slow clock rate an alarm rings at the tick that finds it within the next
  70 seconds, up to a minute early or late; that is the ROM's own arithmetic. Thanks to
  the forum user who pointed this out, along with the next three items.
- **Ports `8040h` and `8041h`.** `8040h` reads the number of 2 Hz ticks since the last
  clock NMI, which the BIOS adds to the time it keeps in memory; `8041h` has two bits,
  saying whether the machine came on for a key or for the clock, and reading it
  acknowledges the NMI. Both used to be read as one 16-bit counter.
- **The clock keeps going in OFF mode.** Every 128 seconds it wakes the BIOS for a few
  milliseconds to move the time on and look at the alarm, then the machine goes back
  off; the page stays dark throughout. Up to 1.00 the time stopped while the machine
  was off.
- **Pulling a card out mid-read raises `INT 15h`.** Taking the card out of slot `A:`
  while the BIOS is reading it now ends the read with `Data error reading drive A:`,
  through the ROM's own handler, instead of the read carrying on from a card that is
  no longer there. At the prompt nothing happens, as before. Slot `B:` does not raise it.
- **The Inspector's port log could not be seen working.** With the window open no key
  reached the Portfolio, and a machine waiting at the prompt touches no port, so the log
  only ever said that there had been no accesses. Keys now go to the Portfolio with the
  Inspector open, except while the cursor stands in one of its text fields; `Esc` closes
  the window. The first line of the log no longer shows a negative number of cycles.
- **Raw ROM images shorter than a card.** A ROM extension like the one in the Atari
  technical handbook is a few hundred bytes. Loaded through *Load image…*, it used to
  repeat every few hundred bytes across the card window, so a program reading past its end
  found its own start again. Such an image is now padded with `FFh` up to the chip it would
  be burnt into (32, 64, 128 or 256 KB), which is what unprogrammed EPROM space reads as. A
  short card already stored in the browser is padded when the page loads. The card dialog
  now names such a card as a ROM extension with its signature word, instead of reporting an
  unrecognised format.

### Changed

- **The automatic power-off is the BIOS's.** It used to be modelled as a timer in the
  ASIC; the countdown is in fact in the ROM's NMI handler, and it ends in OFF mode, the
  same one the `OFF` command enters. Nothing changes in how it looks — the screen goes
  dark after 128–256 seconds without a key and any key brings the session back — but
  the setting is now called **System → Automatic power-off**, its longer options are
  stated correctly (about 6–9 and 15–17 minutes), and the clock goes on running while
  the machine is off. **System → Portfolio clock**, formerly *System clock tick*, stops
  the whole clock, the time and the alarms included. It is now ticked by default.

### Note for users

- The clock box used to start cleared, and most saved settings carry that without anyone
  having chosen it, so the earlier choice is not carried over: the clock starts ticked.
  Clear it again if you really want the time to stand still.
- A state snapshot saved with 1.00 loads as before. A machine saved while it
  was asleep comes back awake, at the prompt. The clock and power-off settings are the
  page's current ones, not those saved in the snapshot.

## 1.00 — 2026-11-11 — `9d72f4f`

The first public release.

### Added

- **An Atari Portfolio in the browser.** Plain JavaScript and ES modules, no build step
  and no server-side code: the original ROM boots to the DIP-DOS 2.11 prompt, with the
  built-in applications, the keyboard, auto-repeat, sound and power management (standby,
  the OFF command, a cold start). The ROM files are your own; they are read on your
  machine and remembered in the browser.
- **A CPU counted clock by clock.** The 8088 core is a port of the one in MartyPC, checked
  against SingleStepTests recordings and against several hundred timings measured on a real
  Portfolio, which the test suite holds as references.
- **The screen as the panel shows it.** The HD61830 controller with its timing, the
  contrast register, the panel's inertia with a choice of four rise shapes, the dot grid,
  and case artwork at four zoom levels.
- **Memory cards.** Cards in slot A: - created, loaded, downloaded and edited file by file
  from the page - and a second slot B: with the HPC-104 memory expansion. A card can be a
  ROM extension or boot the machine.
- **An EPROM card page** (`eprom.html`), which builds a 128 KB to 1 MB image for the
  programmer from files and folders, one bank of 128 KB per drive, in the layout of the
  Atari ST converter the cards were made with.
- **The expansion port.** The HPC-101 parallel interface with printing to a file and the
  Portfolio's file transfer protocol, and the HPC-102 serial interface - a terminal, a real
  RS-232 port through Web Serial, a virtual modem with tone dialling, and a null-modem link
  between two browser tabs.
- **Machine state.** Three snapshot slots in the browser and a `.pofostate` file, carrying
  the whole machine - the CPU midway through an instruction, the screen, the cards, the
  fitted hardware - while the battery-backed memory with drive C: saves itself.
- **An inspector** with registers, disassembly, memory, a port log, breakpoints on
  addresses and ports, and stepping; and a view of `PERMDATA.DAT`, what the Portfolio
  remembers about itself.
- **Polish and English**, switched live, with questions and notices in the page's own
  dialog, dates always written YYYY-MM-DD and numbers always with a decimal point.
- **A test suite** run from Node (`node tools/run-tests.mjs`), with the emulator core
  available headless in `tools/pofo-headless.mjs`.
