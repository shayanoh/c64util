# Compressed turbo (`-T`) and a cheaper progress bar

## Intent

Make turbo tapes load faster, for any program. The loader's assembled code
does not change.

Not goals: the best possible ratio, a new tape encoding, any change in what
`-t` does besides the progress bar.

## Approaches

- Exomizer self-extracting file: no code, but unpacks only after loading, so
  it cannot pack the loading picture, and needs a native binary. Rejected.
- Bit-based format (ZX0-like): about 10% smaller than byte-based, but slower
  and a bigger unpacker. Rejected.
- **Own byte-based LZ, unpacked chunk by chunk. Chosen.**

## `-T`, `--turbo-compressed`

Per input, like `-t`; every turbo option works with it. Add `T` to the
combined-flag pattern in `split()` (`src/args.ts`). Update help and README.
The loading picture (bitmap, screen, colour) and the program are packed.

### Format

    00                end of chunk
    0nnnnnnn          n literals (1..127)
    10nnnnnn oo       copy n+2 bytes from offset oo+1
    11nnnnnn lo hi    copy n+3 bytes from a 16-bit offset

A chunk is as many source bytes as fit the buffer once packed, so the
per-chunk cost (hook block, pilots, silence) is paid rarely. The first two
bytes in the buffer are the destination. A chunk that is not faster than a
plain block, hook and silence included, is sent plain. Matches may reach into earlier chunks of the same region (program,
bitmap, screen, colour), never into other regions, the workspace or I/O.
Colour RAM keeps 4 bits per byte, which is all colour needs.

### On tape

1. Once per file, as a plain block: the unpacker into the workspace. Then the
   picture chunks, the program chunks, and last the plain workspace bytes.
2. Per chunk: packed bytes into the buffer; then a 2-byte block that
   overwrites the operand of the loader's `jmp dataBlocks`; then silence
   long enough to unpack. Too short a silence loses the next block without any
   error, so it is computed from the real unpacker's cycle counts for that
   chunk, plus a margin for badlines (the screen is on).
3. The loader jumps into the unpacker. **The unpacker first puts the jump
   back**, unpacks, and jumps to `dataBlocks`. So the loader is unpatched
   after every chunk, and nothing is left to undo at the end.

The unpacker uses `$61-$64`, `$67`, `$68` as pointers (`$67`, `$68` are
BASIC's: saved and restored), uses only relative
branches (runs at any address; the buffer's address is patched by c64util) and
leaves `$01`, the CIA and the IRQ variables alone.

### Workspace

The loader is also used while another program is running, so c64util never
borrows memory the input does not write. The workspace is 1 KB (unpacker and
buffer, no alignment needed) **inside the program's own load range**. Those
1 KB are sent plain after the last packed chunk, over the dead unpacker. The
same workspace serves the loading picture, which is sent before the program.
Zero page `$61-$64`, `$67`, `$68` is the one exception.

The 1 KB must not touch I/O (`$D000-$DFFF`), the loader, or anything sent or
shown while loading (loading picture memory, the text screen). Among the
places that qualify, prefer the one that compresses worst.

If the program has no such place (smaller than 1 KB, in practice), the whole
file, picture included, is sent as with `-t`.

## Progress bar (`-t` and `-T`, graphics and `--nographics`)

Draw it in full once, then send only the cells that changed, and nothing when
none did. The text bar sends its characters once. Under `-T` progress follows
bytes on tape. A bar is not drawn where the program has loaded; this also
fixes the text bar overwriting `$07C0-$07E7` of a program that loads there.

## Loader dependencies

- `buildasm` also writes label files (`64tass --labels`) to `assets/`.
  c64util reads every loader address from them: the hook operand,
  `dataBlocks`, the ending that `--jump` patches, the signal length slot.
  The load address comes from the `.prg` header. `assets` is already in
  `package.json` `files`, so the label files ship to npm users. No addresses or code
  patterns in TypeScript or tests.
- New labels in the `.asm` files add no bytes: `loader.prg` and
  `loader_header.prg` must stay byte-identical.
- A test checks what the two sources currently repeat by hand (`loader_irq`,
  `loader_reSync`, `waitForByteRoutine`) against the labels.
- `c64turbo/README.md` gets a "what depends on the loader" list: labels,
  zero page, memory ranges, `$01` setup, block format and pulse lengths.

## Checks

- Round trip: a TypeScript reference unpacker over the decoded tape blocks
  gives the same memory image as `-t`.
- `-t` blocks are the same as before, apart from the bar blocks.
- VICE stopwatch: the slowest chunk unpacks within its silence.
- Bar: the decoded tape ends with every cell in the done colour.
- VICE: `-T` tapes of the game (with and without `--nographics`), a two-input
  tape, and a program too small to compress. Fill memory with a pattern first:
  nothing outside what `-t` writes may change, except the zero page above.
  Compare memory with the input
  and measure load times against `-t`.

## Left to the builder

File layout, unpacker code, packer search strategy, the silence margin.
