import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Block, blocksFor } from './decode.js';
import { DEFAULT_BAR } from '../src/args.js';
import { C64FileInfo, TurboOptions } from '../src/types/index.js';
import { unpack } from '../src/writers/lzPacker.js';
import { loadTurboAssets } from '../src/writers/turboLoader.js';
import { TapePulseGeneratorTurbo } from '../src/writers/tapePulseGeneratorTurbo.js';
import { TapePulseDecoder } from '../src/readers/tapePulseDecoder.js';

const options = (graphics: boolean, compress: boolean): TurboOptions => ({
    graphics,
    compress,
    keepScreen: false,
    bar: { ...DEFAULT_BAR }
});

function file(start: number, length: number): C64FileInfo {
    // repetitive, with a part that does not pack
    let seed = 7;
    const data = Buffer.from(
        Array.from({ length }, (_, i) => {
            seed = (seed * 48271) % 0x7fffffff;
            return i % 5000 < 1500 ? (seed >> 8) & 0xff : (i >> 4) & 0x3f;
        })
    );
    return {
        index: 1,
        type: 'PRG',
        name: 'TEST',
        startAddr: start,
        endAddr: start + length,
        size: length,
        data
    };
}

// Plays the blocks into memory, running the unpacker where the loader would
async function load(blocks: Block[]) {
    const { headerLabel, unpacker, clearAddr } = await loadTurboAssets();
    const operand = headerLabel('blockDone') + 1;
    const memory = new Uint8Array(0x10000);
    const written = new Set<number>();
    let code = -1; // where the unpacker is
    let packed: number[] = [];
    let unpacked = 0;
    for (const [n, block] of blocks.entries()) {
        const { start, data } = block;
        if (start === operand && (data[0] | (data[1] << 8)) === clearAddr) {
            // clear.asm: zeroes the picture's bitmap (test/clear.test.ts)
            memory.fill(0, 0xe000, 0xff40);
            for (let i = 0xe000; i < 0xff40; i++) written.add(i);
            continue;
        }
        if (start === operand) {
            assert.equal(data[0] | (data[1] << 8), code, 'hook target');
            const before = memory.slice();
            unpack(Uint8Array.from(packed), memory);
            memory.forEach((v, i) => v !== before[i] && written.add(i));
            unpacked++;
            continue;
        }
        if (data.length === unpacker.length && data[0] === unpacker[0]) {
            code = start;
        }
        if (blocks[n + 1]?.start === operand) {
            packed = data; // into the buffer
        }
        data.forEach((v, i) => {
            memory[start + i] = v;
            written.add(start + i);
        });
    }
    return { memory, written, unpacked, code };
}

const cases: [string, boolean, number, number][] = [
    ['basic program, picture', true, 0x801, 20000],
    ['basic program, text screen', false, 0x801, 20000],
    ['through the text screen and I/O', false, 0x400, 0xe800 - 0x400],
    ['from low memory over the picture', true, 0x340, 0xff00 - 0x340],
    ['barely a workspace', true, 0x801, 1100]
];

for (const [name, graphics, start, length] of cases) {
    test('-T loads the same memory as -t: ' + name, async () => {
        const input = file(start, length);
        const plain = await load(
            await blocksFor(options(graphics, false), input)
        );
        const packed = await load(
            await blocksFor(options(graphics, true), input)
        );
        assert.ok(packed.code >= start, 'unpacker inside the program');
        assert.ok(packed.code + 1024 <= start + length);
        if (length > 2000) assert.ok(packed.unpacked > 0);
        // nothing outside what -t writes
        for (const addr of packed.written) {
            assert.ok(plain.written.has(addr), 'extra write ' + addr);
        }
        for (const addr of plain.written) {
            // colour RAM: the bar can differ only in when, not in the end
            assert.equal(
                packed.memory[addr],
                plain.memory[addr],
                'at $' + addr.toString(16)
            );
        }
    });
}

test('a program too small for the workspace is sent as with -t', async () => {
    const input = file(0x801, 1000);
    assert.deepEqual(
        await blocksFor(options(true, true), input),
        await blocksFor(options(true, false), input)
    );
});

test('the text bar never overwrites the program', async () => {
    const input = file(0x7c0, 3000);
    const { memory } = await load(
        await blocksFor(options(false, false), input)
    );
    assert.deepEqual(
        Buffer.from(memory.subarray(0x7c0, 0x7c0 + 3000)),
        input.data
    );
});

// reading a TAP back (to convert or play it) keeps the turbo pulses as they are
test('the tape reader keeps a -T stream whole', async () => {
    const pulses: number[] = [];
    await new TapePulseGeneratorTurbo(
        { pulseCallback: (c) => pulses.push(c) },
        options(true, true)
    ).generatePulses(file(0x801, 20000));
    const files = new TapePulseDecoder().decodeProgramsFromPulses(pulses);
    assert.equal(files.length, 1);
    const raw = files[0].rawCycles!;
    assert.ok(raw.length < pulses.length);
    assert.deepEqual(raw, pulses.slice(pulses.length - raw.length));
});
