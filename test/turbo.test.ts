import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Block, blocksFor } from './decode.js';
import { DEFAULT_BAR } from '../src/args.js';
import { TurboOptions } from '../src/types/index.js';

const base: TurboOptions = {
    graphics: true,
    keepScreen: false,
    bar: { ...DEFAULT_BAR }
};
const writes = (blocks: Block[], addr: number) =>
    blocks.filter((b) => b.start === addr);
const afterProgram = (blocks: Block[]) =>
    blocks.slice(
        blocks.findLastIndex((b) => b.start < 0x1000 && b.start >= 0x801)
    );

test('without a jump the loader types RUN', async () => {
    const blocks = await blocksFor(base);
    assert.equal(writes(blocks, 0x277).length, 1);
    assert.equal(writes(blocks, 0xc6).length, 1);
    assert.equal(writes(blocks, 0x3dd).length, 0);
});

test('a jump replaces the loader ending and the typed RUN', async () => {
    const blocks = await blocksFor({ ...base, jump: 0x080d });
    assert.deepEqual(blocks.at(-1), { start: 0x3dd, data: [0x4c, 0x0d, 0x08] });
    for (const addr of [0xc6, 0xd3, 0xd6, 0x277]) {
        assert.equal(writes(blocks, addr).length, 0);
    }
});

test('keepScreen leaves the video chip alone after loading', async () => {
    const kept = afterProgram(
        await blocksFor({ ...base, jump: 0x080d, keepScreen: true })
    );
    const reset = afterProgram(await blocksFor({ ...base, jump: 0x080d }));
    for (const addr of [0xd011, 0xd016, 0xdd00, 0xd018]) {
        assert.equal(writes(kept, addr).length, 0);
        assert.equal(writes(reset, addr).length, 1);
    }
});

test('a given picture is loaded with its background', async () => {
    const screen = {
        bitmap: Buffer.alloc(8000, 1),
        screen: Buffer.alloc(1000, 2),
        color: Buffer.alloc(1000, 3),
        background: 6
    };
    const blocks = await blocksFor({ ...base, screen });
    assert.deepEqual(writes(blocks, 0xe000)[0].data, [...screen.bitmap]);
    assert.deepEqual(writes(blocks, 0xc800)[0].data, [...screen.screen]);
    assert.deepEqual(writes(blocks, 0xd800)[0].data, [...screen.color]);
    assert.deepEqual(writes(blocks, 0xd021)[0].data, [6]);
});

test('the bar goes where it is asked for', async () => {
    const bar = { col: 4, row: 22, width: 32, height: 1, todo: 9, done: 7 };
    const blocks = await blocksFor({
        ...base,
        jump: 0x080d,
        keepScreen: true,
        bar
    });
    const colour = blocks.filter((b) => b.start > 0xd800 && b.start < 0xdc00);
    // drawn in full once, then only the cells that became done
    assert.equal(colour[0].start, 0xd800 + 884);
    assert.equal(colour[0].data.length, 32);
    const cells = colour.slice(1).flatMap((b) => b.data);
    assert.ok(colour.length > 1 && cells.length < 32);
    assert.ok(cells.every((c) => c === 7));
    const screen = new Map<number, number>();
    for (const b of colour) {
        b.data.forEach((v, i) => screen.set(b.start + i, v));
    }
    assert.deepEqual([...screen.values()], Array(32).fill(7));
});

test('no bar: colour memory is written once, with the picture', async () => {
    const blocks = await blocksFor({
        ...base,
        jump: 0x080d,
        keepScreen: true,
        bar: null
    });
    assert.equal(
        blocks.filter((b) => b.start >= 0xd800 && b.start < 0xdc00).length,
        1
    );
});

test('a bad jump address is refused', async () => {
    await assert.rejects(blocksFor({ ...base, jump: 0x10000 }));
});

test('a stage without a jump can undo an earlier one', async () => {
    const blocks = await blocksFor({ ...base, restoreEnding: true });
    // the ending as assembled: lda #$37, sta $01
    assert.deepEqual(blocks.at(-1), { start: 0x3dd, data: [0xa9, 0x37, 0x85] });
    assert.equal(writes(blocks, 0x277).length, 1);
});
