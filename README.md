# Commodore 64 Utility (C64Util)

Convert Commodore 64 tape and disk images to audio files for loading on real
hardware, or use the interactive play mode to select and preview programs
directly through your computer's speakers — no conversion to disk required.

Using this utility you can convert games from popular formats to audio files
(WAV) so you can play them through Commodore's datassette and run the games on
the real device.

To connect the audio output of your computer to Commodore's datassette, you
should find the op-amp chip inside, and in my experience the best place would be
the v+ pin of the 3rd op-amp, and the gnd pin of the same chip.

In addition, you can convert between some popular file formats, including
**images** which can be loaded with a custom image viewer on the real c64.

There is preliminary support for reading WAV and TAP files and extracting
programs from them. Currently it is not tested with real WAV files, but TAP
files found on internet and the WAV output from this utility works fine.

## Hints

- If you are converting from D64, make sure the game is single-load, meaning it
  doesn't need to load additional files from the disk, otherwise it fails.
- If you are converting from T64, if the game is multi-load, you can convert all
  of it to a single wave file with kernal (slow) loader, but I suggest trying to
  convert the main part using turbo loader, and others using standard loader to
  another wave and playing it when required.

## Supported Formats

- **Read**: T64, PRG, D64, JPG, JPEG, PNG, WAV, TAP
- **Write**: T64, WAV, TAP, PRG

## Installation

The latest version is published in NPM repository.

You can install the latest version using `npm install -g c64util` or you can use
npx and easily run with `npx c64util`.

## Usage

### Convert to Audio File

```bash
c64util -i game.t64                       # Display info on input file
c64util -i game.t64 -o game.wav           # Convert to WAV
c64util -i game.t64 -o game.wav -r 44100  # Custom sample rate
c64util -i game.t64 -o game.wav -t        # Use turbo loader
c64util -i game.t64 -o game.wav -T        # Turbo loader with compression
c64util -i game.t64 -o game.wav -f 1      # First file only (1-based)
c64util -i game.t64 -o game.wav -f all    # All files
```

### Several programs on one tape

Repeat `-i`. `-t`, `-T`, `-e`, `-f` and the loader options below belong to the
`-i` before them; given before the first `-i`, they apply to all.

```bash
c64util -i intro.prg -t --jump 0x080D --keepscreen --loadscreen title.png \
        -i game.prg  -t --jump 0x080D --nographics -o game.tap
```

| Option                 | Does                                             |
| ---------------------- | ------------------------------------------------ |
| `--pure-data`          | turbo data blocks only: no header or loader      |
| `--jump <addr>`        | start there after loading, instead of typing RUN |
| `--keepscreen`         | leave the loading picture up (needs `--jump`)    |
| `--loadscreen <image>` | your own loading picture                         |
| `--bar-pos col,row`    | progress bar position, in characters             |
| `--bar-size w,h`       | progress bar size                                |
| `--bar-colors a,b`     | colours: still to load, loaded                   |
| `--noprogress`         | no progress bar in the picture                   |

A loading picture of 160x200 wide pixels (or 320x200 with doubled ones), in a
C64 palette, with one background and at most 3 more colours per 4x8 cell, is
kept pixel for pixel; anything else is converted, with a warning. The bar only
changes colour memory: draw its shape in the "still to load" colour, and use at
most 2 other colours besides the background in those cells.

A program that jumps back to `$0351` loads the next program on the tape, as long
as it leaves `$02A7-$03FF` alone, has switched off its interrupts, and shows a
screen you want to see meanwhile.

`--pure-data` leaves out the KERNAL header (with the file name) and the turbo
loader, so such a program only loads if the loader is already in memory and
running. The picture, progress bar and RUN or jump are still sent, as turbo
blocks.

Writing a TAP or WAV ends with a table of what each input costs on tape, in
seconds and C64 bytes (counted once, though the KERNAL format repeats them):
header and file name, turbo loader, program, screen extras (picture, bar, RUN),
and what `-T` saved compared to `-t`.

### Compressed turbo (`-T`)

`-T` (`--turbo-compressed`) is `-t` with the loading picture and the program
compressed; every loader option works with it. How much faster it is depends on
the program. Unpacking uses 1 KB inside the program's own memory (filled with
the real bytes at the end) and some zero page, which is left as `-t` would leave
it; nothing else changes compared to `-t`. A program too small for that is sent
as with `-t`.

Turbo tapes cannot be converted back to PRG: reading a TAP or WAV keeps the
turbo part as it is, so keep your originals.

### Convert from Audio File

```bash
c64util -i game.wav -o game.t64  # Convert to t64 for emulators
c64util -i game.wav -p           # Clean wav file and play it again interactively to load on your C64
c64util -i game.tap -p           # Play TAP interactively to load it on your C64
```

### Image Conversion

You can convert images to be loaded as a program on C64 and displayed on screen.

Images can be converted using normal 16-color palette, or extended 256-color
palette.

```bash
c64util -i image.jpg -o image.wav -e -t   # Convert image.jpg, using extended (256-color) palette, with turbo load
```

### Interactive Play Mode

Preview and load programs directly through your speakers without writing to
disk. Select a program from an interactive TUI, toggle between Kernal and Turbo
loader, and play — all in-memory.

```bash
c64util -i game.t64 -p                    # Enter play mode
c64util -i game.t64 -p -r 44100           # Play mode with custom sample rate
```

In play mode:

- **↑/↓** — Navigate programs
- **Enter** — Select and play (each row shows how many seconds it takes)
- **t** — Cycle Kernal, Turbo, Turbo (text mode), Compressed Turbo and
  Compressed Turbo (text mode)
- **q** — Return to file list (from player) or quit (from list)

Multiload tapes (a loader followed by data parts, with silences of 2 seconds or
more between them) are split at those silences in the list, as `part 2/5` and so
on. Play the first part, let your C64 load it, and start the next part when the
game asks for it. Converting with `-o` always keeps the whole tape.

### Convert Between Formats

```bash
c64util -i game.t64 -o game.tap           # Convert T64 to TAP
c64util -i game.t64 -o game.prg           # Convert T64 to PRG
c64util -i game.t64 -o output.t64         # Convert to T64
c64util -F                                # List supported formats
```

## Development

To read the source code or help the development, visit
[C64Util GitHub](https://github.com/shayanoh/c64util).

```bash
pnpm install        # Install dependencies
pnpm run build      # Build only
pnpm run start      # Run the built version
pnpm run dev        # Build and run
pnpm run clean      # Remove the dist/ folder
```

## Architecture

Extensible plugin-based design:

- `src/` - All source codes (TypeScript)
- `src/types/` - Type definitions
- `src/readers/` - Format readers
- `src/writers/` - Format writers
- `src/player/` - Interactive play mode TUI
- `src/base/` - Abstract base classes and factories
- `c64turbo/` - Turbo loader and image viewer in 64tass-compatible assembly
  (assemble with `npm run buildasm`; requires
  [64tass](https://tass64.sourceforge.net/) on `PATH`)
- `assets/` - Assembled turbo loader, unpacker, their labels and graphics
  screen, for use in `c64util -t` and `-T`
- `dist/` - Compiled JavaScript output
- `docs/` - Documentation for file formats

Add new formats by creating reader/writer classes inheriting from base classes.

## Resources

- TAP, T64, and more file specification acquired from:
  https://vice-emu.sourceforge.io/vice_17.html
- Detailed docs for file formats inside `docs/`
