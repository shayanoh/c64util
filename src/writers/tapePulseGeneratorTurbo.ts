import { readFile } from 'fs/promises';
import { C64FileInfo, LoadScreen, TurboOptions } from '../types/index.js';
import {
    TapePulseGenerator,
    TapePulseGeneratorOptions
} from './tapePulseGenerator.js';
import { TapePulseGeneratorKernal } from './tapePulseGeneratorKernal.js';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const PULSE_SHORT = 80;
const PULSE_LONG = 300;

// The end of the loader (loader_header.asm, "finish"): sei, lda #$37, sta $01
const FINISH_CODE = Buffer.from([0x78, 0xa9, 0x37, 0x85, 0x01]);

export class TapePulseGeneratorTurbo extends TapePulseGenerator {
    private turbo: TurboOptions;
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
    private generateEndingPatch(headerCode: Buffer, jump?: number) {
        const at = headerCode.indexOf(FINISH_CODE, 2);
        if (at < 0) {
            throw new Error('Loader ending not found: cannot add a jump');
        }
        const addr = headerCode.readUInt16LE(0) + at - 2 + 1;
        const patch =
            jump === undefined
                ? FINISH_CODE.subarray(1, 4)
                : Buffer.from([0x4c, jump & 0xff, jump >> 8]);
        this.generateTurboBuffer(addr, addr + patch.length, patch);
    }

    private async getLoaderCode(): Promise<{
        loaderCode: Buffer;
        loaderHeaderCode: Buffer;
    }> {
        const scriptDir = dirname(fileURLToPath(import.meta.url));
        const assetDir = join(scriptDir, '../../assets');
        // Use in development:
        // const assetDir = join(scriptDir, '../../c64turbo');
        const loaderHeaderCode = await readFile(
            join(assetDir, 'loader_header.prg')
        );
        const loaderCode = await readFile(join(assetDir, 'loader.prg'));

        // Patch average signal length in the code
        const averageSignal = Math.floor((PULSE_LONG + PULSE_SHORT) / 2);
        loaderCode[2] = averageSignal & 0xff;
        loaderCode[3] = (averageSignal >> 8) & 0xff;

        return { loaderCode, loaderHeaderCode };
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
        const { loaderCode, loaderHeaderCode } = await this.getLoaderCode();
        const turboLoader: C64FileInfo = {
            index: 0,
            startAddr: 0x2a7,
            endAddr: 0x2a7 + loaderCode.length - 2,
            name: file.name,
            type: 'PRG',
            data: loaderCode.subarray(2, loaderCode.length),
            size: loaderCode.length - 2,
            headerBytes: loaderHeaderCode.subarray(2, loaderHeaderCode.length)
        };

        const kernal = new TapePulseGeneratorKernal({
            pulseCallback: (cycles) => this.sendCustomPulse(cycles)
        });

        await kernal.generatePulses(turboLoader);

        this.sendPause(500);

        const graphics = this.turbo.graphics;
        if (graphics) await this.generateTurboGraphics();

        this.startProgress(file.data.length);

        var writtenBytes = 0;
        const chunkLength = 512;
        const totalSize = file.endAddr - file.startAddr;
        while (writtenBytes < totalSize) {
            const bytesToWrite = Math.min(
                chunkLength,
                totalSize - writtenBytes
            );
            const newStartAddr = file.startAddr + writtenBytes;
            const newEndAddr = newStartAddr + bytesToWrite;
            this.generateTurboBuffer(
                newStartAddr,
                newEndAddr,
                file.data.subarray(writtenBytes, writtenBytes + bytesToWrite)
            );
            writtenBytes += bytesToWrite;
            if (!graphics) {
                this.generateTurboTextProgress(
                    writtenBytes / totalSize,
                    newEndAddr
                );
            } else {
                this.generateTurboGraphicsProgress(
                    writtenBytes / totalSize,
                    newEndAddr
                );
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
            this.generateEndingPatch(loaderHeaderCode, this.turbo.jump);
        }

        this.generateTurboPilot();
        this.generateEncodedByte(0);

        this.sendPause(100);

        this.updateProgress(totalSize, totalSize);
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

    private async generateTurboGraphics() {
        const image = this.turbo.screen ?? (await this.readBuiltInScreen());
        const bitmapLen = 8000;
        const screenLen = 1000;
        const colorLen = 1000;

        const screenAddr = 0xc800;
        const bitmapAddr = 0xe000;
        const colorAddr = 0xd800;

        this.generateTurboBuffer(colorAddr, colorAddr + colorLen, image.color);
        this.generateTurboPoke(0xd021, image.background);
        this.generateTurboPoke(0xdd00, 0);
        this.generateTurboPoke(0xd018, 0x2e); // 0010 1110 [0010] 2*1k = screen - [111x] * 15*1k = bitmap
        this.generateTurboPoke(0xd011, 0x3b);
        this.generateTurboPoke(0xd016, 0x18);
        this.generateTurboBuffer(
            screenAddr,
            screenAddr + screenLen,
            image.screen
        );
        this.generateTurboBuffer(
            bitmapAddr,
            bitmapAddr + bitmapLen,
            image.bitmap
        );
    }

    private generateTurboTextProgress(
        percent: number,
        loaderWrittenAddress: number
    ) {
        if (loaderWrittenAddress > 0xd800) return;
        const width = 40;
        const filledWidth = Math.floor(percent * width);
        const buffer = Buffer.alloc(40);

        const lastLineOffset = 24 * 40;
        const screenAddr = 0x400;
        const colorAddr = 0xd800;

        buffer.fill(0xa0);
        this.generateTurboBuffer(
            screenAddr + lastLineOffset,
            screenAddr + lastLineOffset + buffer.length,
            buffer
        );
        buffer.fill(0);
        buffer.fill(1, 0, filledWidth);
        this.generateTurboBuffer(
            colorAddr + lastLineOffset,
            colorAddr + lastLineOffset + buffer.length,
            buffer
        );
    }
    private generateTurboGraphicsProgress(
        percent: number,
        loaderWrittenAddress: number
    ) {
        const bar = this.turbo.bar;
        if (!bar) return;
        const filled = Math.floor(percent * bar.width);
        const colorBuf = Buffer.alloc(bar.width, bar.todo);
        colorBuf.fill(bar.done, 0, filled);

        const address = 0xd800 + bar.row * 40 + bar.col;

        // If loader has written program data over out graphics, do not corrupt it.
        if (loaderWrittenAddress >= address) return;

        for (let line = 0; line < bar.height; line++) {
            const start = address + line * 40;
            this.generateTurboBuffer(start, start + bar.width, colorBuf);
        }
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
