import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTurboAssets } from '../src/writers/turboLoader.js';

test('addresses the assembly sources repeat by hand are still right', async () => {
    const a = await loadTurboAssets();
    const { loaderLabel: l, headerLabel: h, unpackerLabel: u } = a;
    assert.equal(h('loader_irq'), l('irq_handler'));
    assert.equal(h('loader_reSync'), l('reSync'));
    assert.equal(l('waitForByteRoutine'), h('waitForByte'));
    assert.equal(h('loader_signal'), l('signal_length'));
    assert.equal(u('loader_dataBlocks'), h('dataBlocks'));
    assert.equal(u('loader_blockDone'), h('blockDone'));
});

test('the hook and the ending are what c64util patches', async () => {
    const a = await loadTurboAssets();
    const at = (name: string) => a.headerLabel(name) - a.headerAddr;
    const jump = a.header.subarray(at('blockDone'), at('blockDone') + 3);
    assert.equal(jump[0], 0x4c);
    assert.equal(jump.readUInt16LE(1), a.headerLabel('dataBlocks'));
    assert.equal(a.header[at('finish')], 0x78); // sei, kept by --jump
});
