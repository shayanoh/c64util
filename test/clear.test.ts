import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksFor } from './decode.js';
import { DEFAULT_BAR } from '../src/args.js';
import { TurboOptions } from '../src/types/index.js';
import { loadTurboAssets } from '../src/writers/turboLoader.js';

const base: TurboOptions = {
    graphics: true,
    keepScreen: false,
    bar: { ...DEFAULT_BAR }
};

// Just the 6502 instructions clear.asm uses. Returns cycles used.
function run(mem: Uint8Array, pc: number, stopAt: number): number {
    let a = 0;
    let x = 0;
    let y = 0;
    let cycles = 0;
    let n = false;
    let z = false;
    const flags = (v: number) => {
        z = (v & 0xff) === 0;
        n = (v & 0x80) !== 0;
        return v & 0xff;
    };
    const fetch = () => mem[pc++];
    const branch = (taken: boolean) => {
        const d = (fetch() << 24) >> 24;
        cycles += 2;
        if (taken) {
            pc += d;
            cycles++;
        }
    };
    while (pc !== stopAt) {
        const op = fetch();
        switch (op) {
            case 0xa9:
                a = flags(fetch());
                cycles += 2;
                break;
            case 0xa2:
                x = flags(fetch());
                cycles += 2;
                break;
            case 0xa0:
                y = flags(fetch());
                cycles += 2;
                break;
            case 0xa8:
                y = flags(a);
                cycles += 2;
                break;
            case 0xc8:
                y = flags(y + 1);
                cycles += 2;
                break;
            case 0x88:
                y = flags(y - 1);
                cycles += 2;
                break;
            case 0xe8:
                x = flags(x + 1);
                cycles += 2;
                break;
            case 0xe0: {
                const m = fetch();
                flags(x - m);
                cycles += 2;
                break;
            }
            case 0x85:
                mem[fetch()] = a;
                cycles += 3;
                break;
            case 0x86:
                mem[fetch()] = x;
                cycles += 3;
                break;
            case 0x8d: {
                const lo = fetch();
                mem[lo | (fetch() << 8)] = a;
                cycles += 4;
                break;
            }
            case 0x91: {
                const zp = fetch();
                mem[(mem[zp] | (mem[zp + 1] << 8)) + y] = a;
                cycles += 6;
                break;
            }
            case 0xd0:
                branch(!z);
                break;
            case 0x10:
                branch(!n);
                break;
            case 0x4c: {
                const lo = fetch();
                pc = lo | (fetch() << 8);
                cycles += 3;
                break;
            }
            default:
                throw new Error('unexpected opcode ' + op.toString(16));
        }
    }
    return cycles;
}

test('the picture is cleared first, in time, and the loader is left whole', async () => {
    const assets = await loadTurboAssets();
    const hook = assets.headerLabel('blockDone') + 1;
    const dataBlocks = assets.headerLabel('dataBlocks');
    const blocks = await blocksFor(base);
    const at = assets.clearAddr;

    const code = blocks.findIndex((b) => b.start === at);
    assert.deepEqual(blocks[code].data, [...assets.clear]);
    assert.deepEqual(blocks[code + 1], {
        start: hook,
        data: [at & 255, at >> 8]
    });
    // spaced out again, and before anything of the picture
    assert.deepEqual(blocks[code + 2], {
        start: at,
        data: Array(assets.clear.length).fill(0x20)
    });
    assert.ok(blocks.findIndex((b) => b.start === 0xe000) > code + 2);

    const mem = new Uint8Array(0x10000).fill(0xaa);
    mem.set(assets.clear, at);
    mem[hook] = at & 255;
    mem[hook + 1] = at >> 8;
    const cycles = run(mem, at, dataBlocks);

    assert.ok(mem.subarray(0xe000, 0xff40).every((v) => v === 0));
    assert.ok(mem.subarray(0xff40).every((v) => v === 0xaa)); // vectors too
    assert.ok(mem.subarray(0, 0xe000).filter((v) => v === 0).length < 0x100);
    assert.deepEqual(
        [mem[hook], mem[hook + 1]],
        [dataBlocks & 255, dataBlocks >> 8]
    );
    assert.ok(cycles <= 90000, 'cycles: ' + cycles); // CLEAR_CYCLES
});

test('no clearing without the loading picture', async () => {
    const assets = await loadTurboAssets();
    const blocks = await blocksFor({ ...base, graphics: false });
    // the text bar uses that line too
    const sent = blocks.filter((b) => b.data.length === assets.clear.length);
    assert.ok(sent.every((b) => b.data.some((v, i) => v !== assets.clear[i])));
});
