// What the TAP and WAV writers share: running a generator for each program, and
// counting what every part of it costs on tape.
import chalk from 'chalk';
import { Writer, WriterOptions } from '../base/writer.js';
import { C64FileInfo } from '../types/index.js';
import {
    TapePulseGenerator,
    TapePulseGeneratorOptions,
    TapeSection
} from './tapePulseGenerator.js';
import { TapePulseGeneratorKernal } from './tapePulseGeneratorKernal.js';
import { TapePulseGeneratorTurbo } from './tapePulseGeneratorTurbo.js';

const CLOCK_CYCLES = 985248;
const PAUSE_INTRA_FILE_MS = 5000;

export interface Span {
    seconds: number;
    bytes: number; // C64 bytes
}

export type Sections = Record<TapeSection, Span>;

export interface FileReport {
    sections: Sections;
    plain?: Sections; // -T only: the same program sent with -t
}

export const emptySpan = (): Span => ({ seconds: 0, bytes: 0 });

export const emptySections = (): Sections => ({
    header: emptySpan(),
    loader: emptySpan(),
    screen: emptySpan(),
    data: emptySpan()
});

export abstract class PulseWriter extends Writer {
    // one entry for each program written
    readonly report: FileReport[] = [];
    // the pauses between programs
    readonly gaps: Span = emptySpan();
    private current: Span = this.gaps;

    constructor(
        filePath: string,
        options: WriterOptions,
        private what: string // for the progress bar
    ) {
        super(filePath, options);
    }

    protected abstract writePulse(cycles: number): void;
    protected abstract pulseSeconds(cycles: number): number;
    // overwritten with the real sizes on close
    protected abstract placeholderHeader(): Buffer;

    protected clockSeconds(cycles: number) {
        return cycles / CLOCK_CYCLES;
    }

    // each file brings its own format
    private generatorFor(
        file: C64FileInfo,
        options: TapePulseGeneratorOptions
    ): TapePulseGenerator {
        return file.turbo
            ? new TapePulseGeneratorTurbo(options, file.turbo)
            : new TapePulseGeneratorKernal(options);
    }

    private options(sections: Sections): TapePulseGeneratorOptions {
        return {
            pulseCallback: (cycles) => {
                this.current.seconds += this.pulseSeconds(cycles);
                this.writePulse(cycles);
            },
            sectionCallback: (section) => (this.current = sections[section]),
            byteCallback: (bytes) => (this.current.bytes += bytes),
            progressStartCallback: (total) => {
                this.createProgressBar(
                    total,
                    `  ${chalk.cyan(`Generating ${this.what} :current / :total bytes`)} [:bar] :percent`
                );
            },
            progressCallback: (current, total) => {
                this.updateProgressAbsolute(current / total);
            },
            progressFinishCallback: () => this.finishProgress()
        };
    }

    // counts what the program would take uncompressed, writing nothing
    private async measurePlain(file: C64FileInfo): Promise<Sections> {
        const sections = emptySections();
        let current = sections.data;
        const plain = { ...file, turbo: { ...file.turbo!, compress: false } };
        await this.generatorFor(plain, {
            pulseCallback: (cycles) =>
                (current.seconds += this.pulseSeconds(cycles)),
            sectionCallback: (section) => (current = sections[section]),
            byteCallback: (bytes) => (current.bytes += bytes)
        }).generatePulses(plain);
        return sections;
    }

    supportsMultipleFiles(): boolean {
        return true;
    }

    async writeContent(files: C64FileInfo[]): Promise<void> {
        this.write(this.placeholderHeader());
        this.report.length = 0;
        Object.assign(this.gaps, emptySpan());
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const sections = emptySections();
            const generator = this.generatorFor(file, this.options(sections));
            this.current = this.gaps;
            if (i > 0) generator.sendPause(PAUSE_INTRA_FILE_MS);
            // raw pulses without a data block count as data
            this.current = sections.data;
            await generator.generatePulses(file);
            this.report.push({
                sections,
                plain: file.turbo?.compress
                    ? await this.measurePlain(file)
                    : undefined
            });
        }
    }
}
