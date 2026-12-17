import { C64FileInfo } from '../types/index.js';
import { TapePulseDecoder } from '../readers/tapePulseDecoder.js';

export const MIN_SILENCE_SECONDS = 2;

/**
 * Cut recorded pulses at every silence of minSeconds or more, as a multiload
 * tape is stopped there. The first part keeps the file's own header, the
 * others are raw data. The silence itself is dropped: the player adds its own.
 * A file with no such silence comes back as it is.
 */
export function splitAtSilences(
    file: C64FileInfo,
    minSeconds: number = MIN_SILENCE_SECONDS
): C64FileInfo[] {
    if (!file) throw new Error('splitAtSilences: no file given');
    if (!(Number.isFinite(minSeconds) && minSeconds > 0)) {
        throw new Error(`splitAtSilences: bad length "${minSeconds}"`);
    }
    const pulses = file.rawCycles;
    if (!pulses || pulses.length === 0) return [file];

    const clock = TapePulseDecoder.CLOCK_CYCLES;
    const parts: { from: number; to: number; cycles: number }[] = [];
    let from = 0;
    let at = 0;
    let cycles = 0;
    const close = (to: number, gap: number) => {
        if (to > from) parts.push({ from, to, cycles: at });
        at += cycles + gap;
        cycles = 0;
    };
    pulses.forEach((pulse, i) => {
        if (pulse >= minSeconds * clock) {
            close(i, pulse);
            from = i + 1;
        } else {
            cycles += pulse;
        }
    });
    close(pulses.length, 0);
    if (parts.length < 2) return [file];

    return parts.map((p, i) => {
        const slice = pulses.slice(p.from, p.to);
        const base = i === 0 ? file : rawFile(file, i);
        return {
            ...base,
            rawCycles: slice,
            section: {
                part: i + 1,
                of: parts.length,
                startSeconds: p.cycles / clock
            }
        };
    });
}

function rawFile(file: C64FileInfo, i: number): C64FileInfo {
    return {
        index: file.index + i,
        type: 'RawData',
        name: '',
        startAddr: 0,
        endAddr: 0,
        size: 0
    };
}
