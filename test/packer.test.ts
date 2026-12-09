import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunks, unpack } from '../src/writers/lzPacker.js';

let seed = 1;
const random = (n: number) =>
    Buffer.from(
        Array.from({ length: n }, () => {
            seed = (seed * 48271) % 0x7fffffff;
            return (seed >> 8) & 0xff;
        })
    );

const cases: Record<string, Buffer> = {
    zeros: Buffer.alloc(20000),
    text: Buffer.from('load"*",8,1 ready. '.repeat(500)),
    random: random(5000),
    mixed: Buffer.concat([random(300), Buffer.alloc(900, 7), random(300)]),
    farMatches: (() => {
        const part = random(700);
        return Buffer.concat([part, random(3000), part]);
    })(),
    one: Buffer.from([42]),
    empty: Buffer.alloc(0)
};

for (const [name, data] of Object.entries(cases)) {
    test('round trip: ' + name, () => {
        const memory = new Uint8Array(0x10000);
        let next = 0x0801;
        for (const c of chunks(data, 0x0801, 900)) {
            assert.ok(c.packed.length <= 900);
            assert.equal(c.addr, next);
            next += c.length;
            unpack(c.packed, memory);
        }
        assert.equal(next, 0x0801 + data.length);
        assert.deepEqual(Buffer.from(memory.subarray(0x0801, next)), data);
    });
}

test('runs get small', () => {
    const size = chunks(cases.zeros, 0x0801, 900).reduce(
        (n, c) => n + c.packed.length,
        0
    );
    assert.ok(size < 1000, String(size));
});
