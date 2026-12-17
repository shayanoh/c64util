import { readFile } from 'fs/promises';
import { C64FileInfo, LoadScreen, TurboOptions } from '../types/index.js';
import {
    TapePulseGenerator,
    TapePulseGeneratorOptions
} from './tapePulseGenerator.js';
import { TapePulseGeneratorKernal } from './tapePulseGeneratorKernal.js';
import { Chunk, chunks, packedPrefix } from './lzPacker.js';
import { loadTurboAssets, TurboAssets } from './turboLoader.js';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const PULSE_SHORT = 80;
const PULSE_LONG = 300;

const CLOCK_CYCLES = 985248;
const PLAIN_BLOCK = 512;
// unpacker and its buffer, inside the program's own memory (-T)
const WORKSPACE = 1024;

const SCREEN = 0x400;
const COLOR_RAM = 0xd800;
// where the loading picture goes
const PICTURE_SCREEN = 0xc800;
const PICTURE_BITMAP = 0xe000;
// worst case cycles of c64turbo/clear.asm (about 88000): change them together
const CLEAR_CYCLES = 90000;

type Range = [number, number]; // start, end (exclusive)

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];

// A part of memory to be filled: as it is, or packed
interface Piece {
    addr: number;
    data: Buffer;
    chunk?: Chunk;
    cost: number; // tape cycles
}

interface Workspace {
    unpacker: number; // address of the unpacker
    buffer: number;
    room: number;
}

// tape cycles of a turbo block: a 0 bit is a short pulse, a 1 bit a long one
function blockCost(data: Uint8Array) {
    const byteCost = (b: number) => {
        let cycles = 8 * PULSE_SHORT;
        for (; b > 0; b >>= 1) {
            if (b & 1) cycles += PULSE_LONG - PULSE_SHORT;
        }
        return cycles;
    };
    // pilot, countdown, type, addresses and checksum are about 36 bytes
    let cycles = 36 * byteCost(1);
    for (const b of data) cycles += byteCost(b);
    return cycles;
}

// Silence in which the C64 unpacks. If it is too short, the next block is lost
// without any error: keep a margin for badlines. Below 10 ms the WAV writer
// would make a pulse of it, not silence.
const silenceMs = (cycles: number) =>
    Math.max(11, Math.ceil((cycles * 1.12 + 1000) / (CLOCK_CYCLES / 1000)));

export class TapePulseGeneratorTurbo extends TapePulseGenerator {
    private turbo: TurboOptions;
    private assets!: TurboAssets;
    private loaded: Range[] = []; // program memory already filled
    private barFilled?: number; // undefined: the bar is not drawn yet
    constructor(options: TapePulseGeneratorOptions, turbo: TurboOptions) {
        super(options);
        const jump = turbo.jump;
        if (jump !== undefined && !(jump >= 0 && jump <= 0xffff)) {
            throw new Error('Invalid jump address: ' + jump);
        }
        this.turbo = turbo;
    }

    // Overwrites the loader's ending, after its sei, with a jump. Sent while
    // the loader is still reading blocks, so the code is not running yet.
    // The loader stays in memory between programs, so a later one without a
    // jump has to put the original ending back (jump undefined).
    private generateEndingPatch(jump?: number) {
        const { header, headerAddr, headerLabel } = this.assets;
        const addr = headerLabel('finish') + 1;
        const patch =
            jump === undefined
                ? header.subarray(addr - headerAddr, addr - headerAddr + 3)
                : Buffer.from([0x4c, jump & 0xff, jump >> 8]);
        this.generateTurboBuffer(addr, addr + patch.length, patch);
    }

    // Picks WORKSPACE bytes of the program's own memory, because anything else
    // may be in use. Of the possible places, the one that packs worst: it is
    // sent unpacked, last. null: no such place, so nothing gets packed.
    private findWorkspace(start: number, data: Buffer): Workspace | null {
        const end = start + data.length;
        const forbidden: Range[] = [
            [0, SCREEN], // zero page, stack, the loader
            [0xd000, 0xe000], // I/O
            [0xfffa, 0x10000], // vectors, the loader's interrupt
            ...(this.turbo.graphics
                ? ([
                      [PICTURE_SCREEN, PICTURE_SCREEN + 1000],
                      [PICTURE_BITMAP, PICTURE_BITMAP + 8000]
                  ] as Range[])
                : ([[SCREEN, SCREEN + 1000]] as Range[]))
        ];
        const candidates = [end - WORKSPACE, ...forbidden.map((r) => r[1])];
        for (let a = start; a < end; a += 256) candidates.push(a);
        const prefix = packedPrefix(data);
        const score = (a: number) =>
            prefix[a - start + WORKSPACE] - prefix[a - start];
        let best: number | undefined;
        for (const a of candidates) {
            const range: Range = [a, a + WORKSPACE];
            if (a < start || range[1] > end) continue;
            if (forbidden.some((f) => overlaps(f, range))) continue;
            if (best === undefined || score(a) > score(best)) best = a;
        }
        if (best === undefined) return null;
        const length = this.assets.unpacker.length;
        return {
            unpacker: best,
            buffer: best + length,
            room: WORKSPACE - length
        };
    }

    private sendUnpacker(workspace: Workspace) {
        const { unpackerAddr, unpackerLabel } = this.assets;
        const code = Buffer.from(this.assets.unpacker);
        // the operands of the two "lda #" that point at the buffer
        code[unpackerLabel('buffer_lo') - unpackerAddr + 1] =
            workspace.buffer & 0xff;
        code[unpackerLabel('buffer_hi') - unpackerAddr + 1] =
            workspace.buffer >> 8;
        const at = workspace.unpacker;
        this.generateTurboBuffer(at, at + code.length, code);
    }

    // The picture's bitmap is loaded over whatever was in memory: zero it
    // first, in a short routine run like the unpacker, so no garbage shows.
    // The routine sits on the last text screen line and is spaced out again.
    private sendClear() {
        const { clear, clearAddr, headerLabel } = this.assets;
        this.generateTurboBuffer(clearAddr, clearAddr + clear.length, clear);
        const operand = headerLabel('blockDone') + 1;
        this.generateTurboBuffer(
            operand,
            operand + 2,
            Buffer.from([clearAddr & 0xff, clearAddr >> 8])
        );
        this.sendPause(silenceMs(CLEAR_CYCLES));
        this.generateTurboBuffer(
            clearAddr,
            clearAddr + clear.length,
            Buffer.alloc(clear.length, 0x20)
        );
    }

    private hook(workspace: Workspace) {
        const to = workspace.unpacker;
        return Buffer.from([to & 0xff, to >> 8]);
    }

    private plainPieces(addr: number, data: Buffer): Piece[] {
        const pieces: Piece[] = [];
        for (let i = 0; i < data.length; i += PLAIN_BLOCK) {
            const part = data.subarray(i, i + PLAIN_BLOCK);
            pieces.push({ addr: addr + i, data: part, cost: blockCost(part) });
        }
        return pieces;
    }

    // chunks that would not save tape time stay as they are
    private packedPieces(
        addr: number,
        data: Buffer,
        workspace: Workspace
    ): Piece[] {
        const hookCost = blockCost(this.hook(workspace));
        return chunks(data, addr, workspace.room).flatMap((chunk) => {
            const part = data.subarray(
                chunk.addr - addr,
                chunk.addr - addr + chunk.length
            );
            const cost =
                blockCost(chunk.packed) +
                hookCost +
                (silenceMs(chunk.cycles) * CLOCK_CYCLES) / 1000;
            return cost < blockCost(part)
                ? [{ addr: chunk.addr, data: part, chunk, cost }]
                : this.plainPieces(chunk.addr, part);
        });
    }

    private programPieces(
        start: number,
        data: Buffer,
        workspace: Workspace | null
    ): Piece[] {
        if (!workspace) return this.plainPieces(start, data);
        const end = start + data.length;
        const from = workspace.unpacker;
        // the unpacker cannot fill these: low memory, I/O, and its own place
        const cuts = [SCREEN, 0xd000, 0xe000, from, from + WORKSPACE]
            .filter((c) => c > start && c < end)
            .concat(start, end)
            .sort((a, b) => a - b);
        const pieces: Piece[] = [];
        const last: Piece[] = [];
        for (let i = 0; i + 1 < cuts.length; i++) {
            const [a, b] = [cuts[i], cuts[i + 1]];
            const part = data.subarray(a - start, b - start);
            if (a >= from && a < from + WORKSPACE) {
                last.push(...this.plainPieces(a, part));
            } else if (a < SCREEN || (a >= 0xd000 && a < 0xe000)) {
                pieces.push(...this.plainPieces(a, part));
            } else {
                pieces.push(...this.packedPieces(a, part, workspace));
            }
        }
        return pieces.concat(last);
    }

    private sendPiece(piece: Piece, workspace: Workspace | null) {
        const { addr, data, chunk } = piece;
        if (!chunk || !workspace) {
            this.generateTurboBuffer(addr, addr + data.length, data);
            return;
        }
        const buffer = workspace.buffer;
        this.generateTurboBuffer(
            buffer,
            buffer + chunk.packed.length,
            chunk.packed
        );
        // makes the loader jump to the unpacker, which undoes this again
        const operand = this.assets.headerLabel('blockDone') + 1;
        this.generateTurboBuffer(operand, operand + 2, this.hook(workspace));
        this.sendPause(silenceMs(chunk.cycles));
    }

    private sendRegion(
        addr: number,
        data: Buffer,
        workspace: Workspace | null
    ) {
        const pieces = workspace
            ? this.packedPieces(addr, data, workspace)
            : [{ addr, data, cost: 0 }];
        for (const piece of pieces) this.sendPiece(piece, workspace);
    }

    async generatePulses(file: C64FileInfo): Promise<void> {
        if (file.rawCycles && file.rawCycles.length > 0) {
            throw new Error('Turbo loader does not support raw pulse data');
        }
        if (file.headerBytes && file.headerBytes.length > 0) {
            throw new Error('Turbo loader does not support header bytes');
        }
        if (!file.data || file.data.length == 0) {
            throw new Error('Turbo loader requires program data');
        }
        const totalSize = file.endAddr - file.startAddr;
        if (
            !(file.startAddr >= 0 && file.endAddr <= 0x10000) ||
            !(totalSize > 0 && totalSize <= file.data.length)
        ) {
            throw new Error('Turbo loader: bad load addresses');
        }
        this.assets = await loadTurboAssets();
        this.loaded = [];
        this.barFilled = undefined;

        if (this.turbo.pureData) {
            this.startSection('data');
        } else {
            await this.sendLoader(file.name);
            this.sendPause(500);
            this.startSection('data');
        }

        const data = file.data.subarray(0, totalSize);
        const workspace = this.turbo.compress
            ? this.findWorkspace(file.startAddr, data)
            : null;
        // first, so the unpacker's workspace may cover the clearing code
        if (this.turbo.graphics) this.sendClear();
        if (workspace) this.sendUnpacker(workspace);
        await this.sendProgram(file.startAddr, data, workspace);
    }

    // the KERNAL format part: header with the file name, then the turbo loader
    private async sendLoader(name: string) {
        const loaderCode = Buffer.from(this.assets.loader);
        // Patch average signal length in the code
        loaderCode.writeUInt16LE(
            Math.floor((PULSE_LONG + PULSE_SHORT) / 2),
            this.assets.loaderLabel('signal_length') - this.assets.loadAddr
        );
        const turboLoader: C64FileInfo = {
            index: 0,
            startAddr: this.assets.loadAddr,
            endAddr: this.assets.loadAddr + loaderCode.length,
            name,
            type: 'PRG',
            data: loaderCode,
            size: loaderCode.length,
            headerBytes: this.assets.header
        };

        const kernal = new TapePulseGeneratorKernal({
            pulseCallback: (cycles) => this.sendCustomPulse(cycles),
            // its data block is the turbo loader
            sectionCallback: (section) =>
                this.startSection(section === 'data' ? 'loader' : section),
            byteCallback: (bytes) => this.countBytes(bytes)
        });

        await kernal.generatePulses(turboLoader);
    }

    // everything sent in turbo format
    private async sendProgram(
        startAddr: number,
        data: Buffer,
        workspace: Workspace | null
    ) {
        const totalSize = data.length;
        const graphics = this.turbo.graphics;
        this.startSection('screen');
        if (graphics) await this.generateTurboGraphics(workspace);

        this.startProgress(totalSize);

        const pieces = this.programPieces(startAddr, data, workspace);
        const totalCost = pieces.reduce((sum, p) => sum + p.cost, 0);
        let sentCost = 0;
        let writtenBytes = 0;
        for (const piece of pieces) {
            this.startSection('data');
            this.sendPiece(piece, workspace);
            this.startSection('screen');
            this.loaded.push([piece.addr, piece.addr + piece.data.length]);
            sentCost += piece.cost;
            writtenBytes += piece.data.length;
            if (!graphics) {
                this.generateTurboTextProgress(sentCost / totalCost);
            } else {
                this.generateTurboGraphicsProgress(sentCost / totalCost);
            }
            this.updateProgress(writtenBytes, totalSize);
        }

        if (graphics && !this.turbo.keepScreen) {
            this.generateTurboGraphicsFinal();
        }
        if (this.turbo.jump === undefined) {
            this.generateTurboAutorun();
        }
        if (this.turbo.jump !== undefined || this.turbo.restoreEnding) {
            this.generateEndingPatch(this.turbo.jump);
        }

        this.generateTurboPilot();
        this.generateEncodedByte(0);

        this.sendPause(100);

        this.finishProgress();
    }

    private sendShortPulse() {
        this.sendCustomPulse(PULSE_SHORT);
    }
    private sendLongPulse() {
        this.sendCustomPulse(PULSE_LONG);
    }

    private generateTurboPilot() {
        for (let j = 0; j < 20; j++) {
            this.generateEncodedByte(0x01);
        }
        for (let j = 9; j >= 0; j--) {
            this.generateEncodedByte(j);
        }
    }
    private generateEncodedByte(byte: number): void {
        if (byte < 0 || byte > 255) {
            throw new Error('Invalid byte value: ' + byte);
        }

        for (let i = 0; i < 8; i++) {
            if (byte & (1 << i)) {
                this.sendLongPulse();
            } else {
                this.sendShortPulse();
            }
        }
    }

    private generateTurboPoke(addr: number, value: number) {
        const pokeBuffer = Buffer.alloc(1);
        pokeBuffer[0] = value;
        this.generateTurboBuffer(addr, addr + 1, pokeBuffer);
    }

    private generateTurboAutorun() {
        const runBuffer = Buffer.alloc(40, 0x20);
        var run = 'run';
        for (var i = 0; i < run.length; i++)
            runBuffer[i] = run.charCodeAt(i) - 'a'.charCodeAt(0) + 1;
        const lineNumber = 22;
        const scrAddress = 0x400 + lineNumber * 40;
        this.generateTurboBuffer(
            scrAddress,
            scrAddress + runBuffer.length,
            runBuffer
        );
        this.generateTurboPoke(0xd3, 0); //cursor column
        this.generateTurboPoke(0xd6, lineNumber - 2); //cursor row
        this.generateTurboPoke(0x277, 13); //keyboard buffer
        this.generateTurboPoke(0xc6, 1); //keyboard buffer length
    }

    private async readBuiltInScreen(): Promise<LoadScreen> {
        const scriptDir = dirname(fileURLToPath(import.meta.url));
        const assetDir = join(scriptDir, '../../assets');
        // Use in development:
        // const assetDir = join(scriptDir, '../../c64turbo');
        const image = await readFile(join(assetDir, 'loading.bin')); //Bitmap, Screen, Color
        return {
            bitmap: image.subarray(0, 8000),
            screen: image.subarray(8000, 9000),
            color: image.subarray(9000, 10000),
            background: 0
        };
    }

    private async generateTurboGraphics(workspace: Workspace | null) {
        const image = this.turbo.screen ?? (await this.readBuiltInScreen());

        this.sendRegion(COLOR_RAM, image.color.subarray(0, 1000), workspace);
        this.generateTurboPoke(0xd021, image.background);
        this.generateTurboPoke(0xdd00, 0);
        this.generateTurboPoke(0xd018, 0x2e); // 0010 1110 [0010] 2*1k = screen - [111x] * 15*1k = bitmap
        this.generateTurboPoke(0xd011, 0x3b);
        this.generateTurboPoke(0xd016, 0x18);
        this.sendRegion(
            PICTURE_SCREEN,
            image.screen.subarray(0, 1000),
            workspace
        );
        this.sendRegion(
            PICTURE_BITMAP,
            image.bitmap.subarray(0, 8000),
            workspace
        );
    }

    // sends cells of a bar line, unless the program has loaded there
    private barCells(addr: number, cells: Buffer) {
        const range: Range = [addr, addr + cells.length];
        if (cells.length === 0) return;
        if (this.loaded.some((l) => overlaps(l, range))) return;
        this.generateTurboBuffer(addr, range[1], cells);
    }

    // a bar is drawn in full once, then only the cells that became done
    private barLine(
        addr: number,
        filled: number,
        width: number,
        todo: number,
        done: number
    ) {
        const from = this.barFilled;
        if (from === undefined) {
            const cells = Buffer.alloc(width, todo);
            cells.fill(done, 0, filled);
            this.barCells(addr, cells);
        } else if (filled > from) {
            this.barCells(addr + from, Buffer.alloc(filled - from, done));
        }
    }

    private generateTurboTextProgress(percent: number) {
        const width = 40;
        const filled = Math.min(width, Math.floor(percent * width));
        const lastLine = 24 * 40;
        if (this.barFilled === undefined) {
            this.barCells(SCREEN + lastLine, Buffer.alloc(width, 0xa0));
        }
        this.barLine(COLOR_RAM + lastLine, filled, width, 0, 1);
        this.barFilled = filled;
    }

    private generateTurboGraphicsProgress(percent: number) {
        const bar = this.turbo.bar;
        if (!bar) return;
        const filled = Math.min(bar.width, Math.floor(percent * bar.width));
        const address = COLOR_RAM + bar.row * 40 + bar.col;
        for (let line = 0; line < bar.height; line++) {
            this.barLine(
                address + line * 40,
                filled,
                bar.width,
                bar.todo,
                bar.done
            );
        }
        this.barFilled = filled;
    }

    private generateTurboGraphicsFinal() {
        // Reset back to text mode and normal addresses
        this.generateTurboPoke(0xd011, 0x1b);
        this.generateTurboPoke(0xd016, 0x08);
        this.generateTurboPoke(0xdd00, 3);
        this.generateTurboPoke(0xd018, 0x15);

        // Reset background color
        this.generateTurboPoke(0xd020, 0x0e);

        // Reset screen color
        const colorFillLightBlue = Buffer.alloc(40 * 25, 0x0e);
        this.generateTurboBuffer(
            0xd800,
            0xd800 + colorFillLightBlue.length,
            colorFillLightBlue
        );

        //const screenFillSpace = Buffer.alloc(40 * 25, 0x20);
        //this.generateTurboBuffer(0x400, 0x400 + screenFillSpace.length, screenFillSpace);
    }
    private generateTurboBuffer(
        startAddr: number,
        endAddr: number,
        data: Buffer
    ) {
        const size = endAddr - startAddr;
        if (size != data.length) {
            throw new Error(
                `Invalid turbo buffer. Size from address: ${size}, Buffer size: ${data.length}`
            );
        }
        this.countBytes(data.length);
        this.generateTurboPilot();
        this.generateEncodedByte(2);
        this.generateEncodedByte(startAddr & 0xff);
        this.generateEncodedByte(startAddr >> 8);
        this.generateEncodedByte(endAddr & 0xff);
        this.generateEncodedByte(endAddr >> 8);
        var checksum = 0;
        for (let i = 0; i < data.length; i++) {
            this.generateEncodedByte(data[i]);
            checksum ^= data[i];
        }
        this.generateEncodedByte(checksum);
    }
}
