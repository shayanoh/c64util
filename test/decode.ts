// Test helper: turns the turbo pulses of one program back into the blocks the
// C64 loader would store.
import { TapePulseGeneratorTurbo } from '../src/writers/tapePulseGeneratorTurbo.js';
import { C64FileInfo, TurboOptions } from '../src/types/index.js';
import assert from 'node:assert/strict';

export interface Block {
    start: number;
    data: number[];
}

export function decode(pulses: number[]): Block[] {
    // the loader reads a long pulse as 1, least significant bit first; the
    // KERNAL part is all long, so it never matches the pilot
    const bits = pulses.map((p) => (p > 190 ? 1 : 0));
    const blocks: Block[] = [];
    let at = 0;
    const byte = () => {
        let value = 0;
        for (let i = 0; i < 8; i++) value |= (bits[at++] ?? 0) << i;
        return value;
    };
    const syncAt = (i: number) => {
        const from = at;
        at = i;
        const found = byte() === 1;
        at = from;
        return found;
    };
    while (at < bits.length - 8) {
        if (!syncAt(at)) {
            at++;
            continue;
        }
        let value = byte();
        while (value === 1) value = byte();
        let countdown = 9;
        while (countdown >= 0 && value === countdown) {
            if (countdown-- > 0) value = byte();
        }
        if (countdown >= 0) continue;
        if (byte() === 0) break; // end of the program
        const start = byte() | (byte() << 8);
        const end = byte() | (byte() << 8);
        const data: number[] = [];
        let checksum = 0;
        for (let a = start; a < end; a++) {
            const b = byte();
            data.push(b);
            checksum ^= b;
        }
        assert.equal(byte(), checksum, 'block checksum');
        blocks.push({ start, data });
    }
    return blocks;
}

export function program(): C64FileInfo {
    const data = Buffer.from(Array.from({ length: 700 }, (_, i) => i & 0xff));
    return {
        index: 1,
        type: 'PRG',
        name: 'TEST',
        startAddr: 0x801,
        endAddr: 0x801 + data.length,
        size: data.length,
        data
    };
}

export async function blocksFor(
    turbo: TurboOptions,
    file: C64FileInfo = program()
): Promise<Block[]> {
    const pulses: number[] = [];
    const generator = new TapePulseGeneratorTurbo(
        { pulseCallback: (c) => pulses.push(c) },
        turbo
    );
    await generator.generatePulses(file);
    return decode(pulses);
}
