import { Writer } from '../base/writer.js';
import chalk from 'chalk';
import { C64FileInfo } from '../types/index.js';
import { open } from 'fs/promises';
import {
    TapePulseGenerator,
    TapePulseGeneratorOptions
} from './tapePulseGenerator.js';
import { TapePulseGeneratorTurbo } from './tapePulseGeneratorTurbo.js';
import { TapePulseGeneratorKernal } from './tapePulseGeneratorKernal.js';
import { WriterOptions } from '../base/writer.js';

const PAUSE_INTRA_FILE_MS = 5000;

export class TapWriter extends Writer {
    private totalBytes: number = 0;

    private pulseGeneratorOptions: TapePulseGeneratorOptions;
    constructor(filePath: string, options: WriterOptions = {}) {
        super(filePath, options);
        this.pulseGeneratorOptions = {
            pulseCallback: (cycles) => this.writePulse(cycles),
            progressStartCallback: (total: number) => {
                this.createProgressBar(
                    total,
                    `  ${chalk.cyan('Generating tape :current / :total bytes')} [:bar] :percent`
                );
            },
            progressCallback: (current: number, total: number) => {
                this.updateProgressAbsolute(current / total);
            },
            progressFinishCallback: () => {
                this.finishProgress();
            }
        };
    }

    // each file brings its own format
    private generatorFor(file: C64FileInfo): TapePulseGenerator {
        return file.turbo
            ? new TapePulseGeneratorTurbo(
                  this.pulseGeneratorOptions,
                  file.turbo
              )
            : new TapePulseGeneratorKernal(this.pulseGeneratorOptions);
    }

    private writePulse(cycles: number) {
        const tapValue = cycles / 8;
        if (tapValue <= 255) {
            const tapBuffer = Buffer.alloc(1, tapValue);
            this.write(tapBuffer);
            this.totalBytes += 1;
        } else {
            // long pulses are stored in cycles, not in units of 8 cycles
            const tapBuffer = Buffer.alloc(4, 0);
            tapBuffer.writeUIntLE(Math.min(Math.round(cycles), 0xffffff), 1, 3);
            this.write(tapBuffer);
            this.totalBytes += 4;
        }
    }

    supportsMultipleFiles(): boolean {
        return true;
    }

    async writeContent(files: C64FileInfo[]): Promise<void> {
        this.write(this.generateTapHeader(0)); // Placeholder header, will be overwritten later
        this.totalBytes = 0;
        for (let i = 0; i < files.length; i++) {
            const generator = this.generatorFor(files[i]);
            if (i > 0) {
                generator.sendPause(PAUSE_INTRA_FILE_MS);
            }

            await generator.generatePulses(files[i]);
        }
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
