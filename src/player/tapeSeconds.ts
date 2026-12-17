import { C64FileInfo } from '../types/index.js';
import { TapePulseGeneratorKernal } from '../writers/tapePulseGeneratorKernal.js';
import { TapePulseGeneratorTurbo } from '../writers/tapePulseGeneratorTurbo.js';
import { TapePulseDecoder } from '../readers/tapePulseDecoder.js';

/** How long the file plays when sent to the tape, without writing anything. */
export async function tapeSeconds(file: C64FileInfo): Promise<number> {
    if (!file) throw new Error('tapeSeconds: no file given');
    let cycles = 0;
    const options = { pulseCallback: (c: number) => (cycles += c) };
    const generator = file.turbo
        ? new TapePulseGeneratorTurbo(options, file.turbo)
        : new TapePulseGeneratorKernal(options);
    await generator.generatePulses(file);
    return cycles / TapePulseDecoder.CLOCK_CYCLES;
}
