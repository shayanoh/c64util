import { open } from 'fs/promises';
import { WriterOptions } from '../base/writer.js';
import { PulseWriter } from './pulseWriter.js';

export class TapWriter extends PulseWriter {
    private totalBytes: number = 0;

    constructor(filePath: string, options: WriterOptions = {}) {
        super(filePath, options, 'tape');
    }

    // long pulses take 4 bytes, the others 1
    private pulseBytes(cycles: number) {
        return cycles / 8 <= 255 ? 1 : 4;
    }

    protected pulseSeconds(cycles: number) {
        return this.clockSeconds(cycles);
    }

    protected writePulse(cycles: number) {
        const size = this.pulseBytes(cycles);
        if (size === 1) {
            this.write(Buffer.alloc(1, cycles / 8));
        } else {
            // long pulses are stored in cycles, not in units of 8 cycles
            const tapBuffer = Buffer.alloc(4, 0);
            tapBuffer.writeUIntLE(Math.min(Math.round(cycles), 0xffffff), 1, 3);
            this.write(tapBuffer);
        }
        this.totalBytes += size;
    }

    protected placeholderHeader(): Buffer {
        this.totalBytes = 0;
        return this.generateTapHeader(0);
    }

    async close(): Promise<void> {
        await super.close();

        const buffer = this.generateTapHeader(this.totalBytes);
        const file = await open(this.filePath, 'r+');
        await file.write(buffer, 0, buffer.length, 0);
        await file.close();
    }

    private generateTapHeader(dataSize: number): Buffer {
        const header = Buffer.alloc(20, 0);
        header.write('C64-TAPE-RAW', 0, 'ascii');
        header.writeUInt8(1, 12);
        header.writeUInt32LE(dataSize, 16);
        return header;
    }
}
