# C64 Machine Code Custom Turbo Loader

This is a custom turbo loader that is used when creating TAPs or WAVs with
turbo.

To edit you can use any 6502 editor, or C64Studio to open the solution in this
directory. Sources are in [64tass](https://tass64.sourceforge.net/) compatible
format and can be assembled with 64tass using `npm run buildasm` from the repo
root (requires `64tass` on `PATH`). Listing files (`.lst`) are written next to
each `.asm` file.

## File Details

Due to lack of memory in C64 and the need to put code in tightly managed spaces
the code is split into two parts.

1. **loader_header**: This will be stored in tape header extra space that C64
   uses and will automatically load when C64 loads the file name from tape.
2. **loader**: This will be stored as data, to be loaded to $2a7 by C64 Kernal
   loader.
3. **unpacker**: Used by `-T`. Sent over tape into the program's own memory;
   unpacks one chunk each time the loader is pointed at it.
4. **clear**: Sent before the loading picture, to the last text screen line
   (`$07c0`). Zeroes the picture's bitmap (`$e000-$ff3f`) so no garbage shows
   while the picture loads. Run like the unpacker: the hook is pointed at it, it
   puts the jump back itself.
5. **loading.graphicscreen**: This is the turbo loader graphic screen.

## What depends on the loader

Check these when changing the loader. `pnpm run buildasm` writes `.lbl` files to
`assets/`, and c64util takes addresses from them (`src/writers/turboLoader.ts`).

| Depends on                     | Used by                                         |
| ------------------------------ | ----------------------------------------------- |
| label `signal_length`          | pulse threshold patched into the loader         |
| label `blockDone` (`jmp`)      | `-T` hook: its operand is overwritten           |
| label `finish` (`sei` first)   | `--jump` overwrites the 3 bytes after `sei`     |
| labels `buffer_lo`/`buffer_hi` | `-T` patches the unpacker's buffer address      |
| `loader_symbols.inc` constants | unpacker; `test/loader.test.ts` checks them     |
| `loader_irq`, `loader_reSync`  | header calls into the loader; tested too        |
| zero page `$61-$6b`            | loader; unpacker uses `$61-$64`, saves `$67-68` |
| `$01 = $05` while loading      | RAM everywhere but I/O: `-T` reads it back      |
| block format, pulse lengths    | `tapePulseGeneratorTurbo.ts`, `test/decode.ts`  |
| clear's loop timing            | `CLEAR_CYCLES` in `tapePulseGeneratorTurbo.ts`  |
| unpacker's loop timing         | `unpackCycles` in `lzPacker.ts` (silences)      |
| addresses `$02A7`, `$0351`     | README (jumping back for the next program)      |

## Development instructions

When developing you can change the `getLoaderCode()` in
`src/writers/tapePulseGeneratorTurbo.ts` to read the `.prg` files from this
folder. When development is done, run `npm run buildasm` to copy built `.prg`
files to `assets/` and change back the `getLoaderCode()` to normal.

The `loading.graphicscreen` file can also be edited with C64Studio, and the
resulting `loading.bin` file should also be in `assets/` directory.

# C64 Image Viewer

This is a custom image viewer that can rapidly display two different images,
therefor emulating a 256 color palette in c64.

## Development instructions

When developing you can change the `getViewerCode()` in `src/readers/image.ts`
to read the `.prg` files from this folder. When development is done, run
`npm run buildasm` and change back the `getViewerCode()` to normal.
