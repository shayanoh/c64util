import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { TapWriter } from '../src/writers/tap.js';
import { TapePulseDecoder } from '../src/readers/tapePulseDecoder.js';

// TAP v1: short pulses in units of 8 cycles, long ones in exact cycles
test('a pause keeps its length in a TAP', async () => {
    const path = join(tmpdir(), `c64util-pause-${process.pid}.tap`);
    const writer = new TapWriter(path);
    const pulses = [80, 296, 10837, 2000000];
    await writer.open();
    await writer.writeContent([]); // the header
    for (const p of pulses) {
        (writer as unknown as { writePulse(c: number): void }).writePulse(p);
    }
    await writer.close();
    const tap = await readFile(path);
    await rm(path);
    assert.deepEqual(
        [...tap.subarray(20)],
        [10, 37, 0, 0x55, 0x2a, 0, 0, 0x80, 0x84, 0x1e]
    );
    assert.deepEqual(new TapePulseDecoder().readTapPulses(tap), pulses);
});
