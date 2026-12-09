# Turbo compression (`-T`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Faster turbo tapes: packed with `-T`, cheaper progress bar with `-t`/`-T`.
**Architecture:** TypeScript LZ packer; a position independent 6502 unpacker
sent over tape, entered by patching the loader's `jmp dataBlocks`.
**Tech Stack:** TypeScript (ESM, `.js` imports), 64tass, node:test, VICE.
**Spec:** `docs/superpowers/specs/2026-12-09-turbo-compression-design.md`

## Global Constraints

- `loader.prg`, `loader_header.prg` stay byte-identical.
- Workspace: 1 KB inside the program's load range; zero page `$61-$64,$67,$68`.
- Prettier after every edit. No commits without the user's consent.

## Review Focus

1. Program smaller than 1 KB: sent as `-t`.
2. Program reaching into `$D000-$DFFF` or below `$0400`: those bytes plain.
3. Incompressible data: plain blocks, never slower.
4. Program over the bar's memory: never overwritten.
5. Silence under 10 ms is a square wave in WAV: minimum 11 ms.

### Task 1: Loader labels
**Files:** `c64turbo/loader.asm`, `loader_header.asm`, `loader_symbols.inc`,
`package.json` (buildasm script), create `src/writers/turboLoader.ts`, `test/loader.test.ts`.
**Produces:** `loadTurboAssets(): Promise<{loaderCode, headerCode, loadAddr, labels}>`;
`labels.loader|header|unpacker: (name) => number`, throwing on a missing name.
- [ ] Test: names repeated by hand in the sources equal the real labels.
- [ ] Add labels `signal_length`, `blockDone`; `--labels` in buildasm; read them in TS.
- [ ] `git diff --stat assets/*.prg` is empty; `pnpm test` passes.

### Task 2: Progress bar
**Files:** `src/writers/tapePulseGeneratorTurbo.ts`, `test/turbo.test.ts`.
- [ ] Test (graphics and text): first draw full, later blocks only newly done
  cells, final state all done, nothing drawn over loaded program bytes.
- [ ] Implement; tests pass.

### Task 3: Packer and unpacker
**Files:** create `src/writers/lzPacker.ts`, `c64turbo/unpacker.asm`, `test/packer.test.ts`.
**Produces:** `parse(data): Token[]`, `chunks(tokens, data, addr, room): Chunk[]`
(`Chunk {addr, length, packed (dst + tokens + 00), cycles}`),
`unpack(packed, memory: Uint8Array): void` (reference).
- [ ] Test: round trip (zeros, text, random, long literals), chunk size <= room.
- [ ] Implement; unpacker uses relative branches only; tests pass.

### Task 4: `-T`
**Files:** `src/args.ts`, `src/types/index.ts`, `src/index.ts`, generator,
`test/args.test.ts`, `test/turbo.test.ts`, `test/decode.ts`, READMEs.
**Produces:** `TurboOptions.compress?: boolean`, `InputSpec.compress: boolean`.
- [ ] Tests: `-T`/`-Te` parse; decoded `-T` tape rebuilds the same memory as
  `-t`; writes stay inside what `-t` writes; hook always followed by unpack;
  small program equals `-t`.
- [ ] Implement; help and READMEs; tests and build pass.

### Task 5: Verify
- [ ] VICE: `-T` game tape (graphics, `--nographics`) memory equals the input
  at entry; slowest unpack fits its silence; two-input tape; tape times.
- [ ] Self-review of the diff.
