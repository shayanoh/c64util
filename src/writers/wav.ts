import chalk from 'chalk';
import { open } from 'fs/promises';
import { WriterOptions } from '../base/writer.js';
import { PulseWriter } from './pulseWriter.js';

const BYTE_HIGH = 0xff;
const BYTE_MID = 0x80;
const BYTE_LOW = 0x00;

export class WavWriter extends PulseWriter {
    private sampleRate: number;
    private totalSamples: number = 0;

    constructor(filePath: string, options: WriterOptions = {}) {
        super(filePath, options, 'audio');
        this.sampleRate = options.wavSampleRate || 48000;
    }

    // 8 bit mono: a sample is a byte
    private pulseBytes(cycles: number) {
        return Math.round(this.clockSeconds(cycles) * this.sampleRate);
    }

    // as it plays, with the rounding to whole samples
    protected pulseSeconds(cycles: number) {
        return this.pulseBytes(cycles) / this.sampleRate;
    }

    protected writePulse(cycles: number) {
        const pulseSamples = this.pulseBytes(cycles);
        const halfSamples = Math.round(pulseSamples / 2);

        const pulseBuffer = Buffer.alloc(pulseSamples, BYTE_LOW);
        // If cycles is more than 10 milliseconds, it should be considered a pause,
        // otherwise it's a legitimate signal
        if (this.clockSeconds(cycles) > 0.01)
            pulseBuffer.fill(BYTE_MID, 0, pulseSamples);
        else pulseBuffer.fill(BYTE_HIGH, 0, halfSamples);
        this.write(pulseBuffer);
        this.totalSamples += pulseBuffer.length;
    }

    protected placeholderHeader(): Buffer {
        this.totalSamples = 0;
        return this.generateWavHeader(0);
    }

    async close(): Promise<void> {
        await super.close();
        if (this.bufferOnly) {
            const header = this.generateWavHeader(this.totalSamples);
            header.copy(this.outputBuffer, 0);
        } else {
            const buffer = this.generateWavHeader(this.totalSamples);
            const file = await open(this.filePath, 'r+');
            await file.write(buffer, 0, buffer.length, 0);
            await file.close();
        }
    }

    private generateWavHeader(dataSize: number): Buffer {
        const header = Buffer.alloc(44);

        header.write('RIFF', 0);
        header.writeUInt32LE(36 + dataSize, 4);
        header.write('WAVE', 8);

        header.write('fmt ', 12);
        header.writeUInt32LE(16, 16);
        header.writeUInt16LE(1, 20);
        header.writeUInt16LE(1, 22);
        header.writeUInt32LE(this.sampleRate, 24);
        header.writeUInt32LE(this.sampleRate, 28);
        header.writeUInt16LE(1, 32);
        header.writeUInt16LE(8, 34);

        header.write('data', 36);
        header.writeUInt32LE(dataSize, 40);

        return header;
    }

    printInfo(): void {
        const totalSamples = this.totalSamples;
        const sampleRate = this.sampleRate;
        const durationSeconds = totalSamples / sampleRate;
        const minutes = Math.floor(durationSeconds / 60);
        const seconds = Math.floor(durationSeconds % 60);
        const durationStr = minutes + ':' + seconds.toString().padStart(2, '0');

        console.log(
            chalk.cyan(' Audio:') +
                ' ' +
                durationStr +
                ' (' +
                this.totalSamples +
                ' samples)\n'
        );
    }
}
