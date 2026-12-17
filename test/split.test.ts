import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitAtSilences } from '../src/player/splitSilences.js';
import { C64FileInfo } from '../src/types/index.js';

const SEC = 985248;
const file = (rawCycles?: number[]): C64FileInfo => ({
    index: 1,
    type: 'PRG',
    name: 'LOADER',
    startAddr: 0x801,
    endAddr: 0x900,
    size: 255,
    data: Buffer.alloc(255),
    rawCycles
});

test('a file with no long silence is left alone', () => {
    const f = file([300, 400, SEC / 2, 300]);
    assert.deepEqual(splitAtSilences(f), [f]);
    const plain = file();
    assert.deepEqual(splitAtSilences(plain), [plain]);
});

test('cuts at silences, drops them, keeps the header on the first', () => {
    const parts = splitAtSilences(
        file([300, 400, 5 * SEC, 500, 600, 700, 3 * SEC, 800])
    );
    assert.deepEqual(
        parts.map((p) => p.rawCycles),
        [[300, 400], [500, 600, 700], [800]]
    );
    assert.equal(parts[0].name, 'LOADER');
    assert.ok(parts[0].data);
    assert.deepEqual(
        parts.slice(1).map((p) => [p.type, p.data, p.index]),
        [
            ['RawData', undefined, 2],
            ['RawData', undefined, 3]
        ]
    );
    assert.deepEqual(
        parts.map((p) => [p.section!.part, p.section!.of]),
        [
            [1, 3],
            [2, 3],
            [3, 3]
        ]
    );
    assert.equal(Math.round(parts[1].section!.startSeconds), 5);
    assert.equal(Math.round(parts[2].section!.startSeconds), 8);
});

test('silences at the ends or in a row make no empty parts', () => {
    const parts = splitAtSilences(file([3 * SEC, 300, 3 * SEC, 3 * SEC, 400]));
    assert.deepEqual(
        parts.map((p) => p.rawCycles),
        [[300], [400]]
    );
});

test('bad input is refused', () => {
    assert.throws(() => splitAtSilences(file([1]), 0));
    assert.throws(() => splitAtSilences(file([1]), NaN));
    assert.throws(() => splitAtSilences(undefined as never));
});
