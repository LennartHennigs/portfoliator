# MCP server for Portfoliator

An [MCP](https://modelcontextprotocol.io) server (stdio) that lets an LLM client such as Claude Code drive the headless
emulator (`tools/pofo-headless.mjs`): boot the real Portfolio ROM, type and press keys, read the screen, inspect registers
and memory, call interrupts, disassemble, and read or change the card in `A:`. One machine lives for the whole session, so
typed commands, memory and snapshots carry over from one call to the next.

It needs the ROM files in `rom/` (see the main README). The emulator code is untouched; the server only imports it.

```bash
cd tools/mcp && npm install
claude mcp add portfoliator -- node "$PWD/server.mjs"   # a new session then lists the tools
```

## Tools

| Tool | What it does |
| --- | --- |
| `pofo_boot` | Boot to the DIP-DOS prompt (under a second), optionally with a 128 KB FAT12 card image in `A:`. Saves the snapshot `boot`. |
| `pofo_screen`, `pofo_type`, `pofo_key`, `pofo_keys`, `pofo_wait_for`, `pofo_run` | Look at the 80x25 text screen, type, press keys (`pofo_keys` takes a whole sequence such as `["Atari+S","Down*5","Enter"]`), wait for text, let time pass. Most take `view`: `full`, `diff` (only changed rows) or `none`. |
| `pofo_regs`, `pofo_mem`, `pofo_poke`, `pofo_disasm`, `pofo_call_int` | CPU registers, memory hex dump and writes, 8086 disassembly (BIOS at `E000:0000`, application ROM at `C000:0000`), call an interrupt such as `INT 21h` and read AX BX CX DX. |
| `pofo_card` | List, read, put, delete files on the card in `A:` and set their attributes (`pofo_dump card` saves the whole image). Changes show up in the ROM at once. |
| `pofo_dump` | Write RAM, the system ROM or the card to `tmp/` (gitignored) with size and SHA-1. |
| `pofo_snapshot`, `pofo_restore` | Save and restore the whole machine state by name. |

Not included: the parallel interface (`HPC101`) is not attached, so the ROM's file-transfer server ("Waiting for connection")
cannot be reached from here.

Dumps of the ROM stay local: do not commit anything from `pofo_dump rom`.

## Plugins

`POFO_MCP_PLUGIN=/abs/path/plugin.mjs` loads one extra module at start-up. It is trusted code, like the command line that starts the server.
Its default export is called once, before the server connects, with:

| Field | What |
| --- | --- |
| `server`, `z` | the `McpServer` (add tools with `server.tool(...)`) and zod |
| `H` | `tools/pofo-headless.mjs` |
| `text`, `fail`, `need`, `hex`, `int` | the helpers the built-in tools use (`need()` returns an error result until `pofo_boot` has run) |
| `getCtx()` | the current `{ machine, cpu, ...}` or `null` |
| `beforeReset` | push a function `(machine, cpu)`: `pofo_boot` runs it after the card is inserted and before the reset, for example to attach an expansion card |
| `afterBoot` | push a function `(ctx)`: runs once the machine is at the DOS prompt; a plugin can keep its own state on `ctx` |

```js
// plugin.mjs: a tool that reports how often the machine was booted
export default ({ server, text, afterBoot }) => {
  let boots = 0;
  afterBoot.push(() => boots++);
  server.tool('boots', 'How many times pofo_boot ran.', {}, async () => text(String(boots)));
};
```

A plugin that throws while loading stops the server with a message on stderr.
