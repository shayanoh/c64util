import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { PALETTES, readLoadScreen } from '../src/readers/loadscreen.js';
import { DEFAULT_BAR } from '../src/args.js';
import { LoadScreen } from '../src/types/index.js';

const dir = await mkdtemp(join(tmpdir(), 'loadscreen-'));

// a picture of colour numbers, one per wide pixel
async function picture(
    name: string,
    colour: (x: number, y: number) => number,
    { width = 160, height = 200, palette = 0 } = {}
) {
    const wide = width === 320 ? 2 : 1;
    const rgb = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const c = colour(Math.floor(x / wide), y);
            rgb.set(PALETTES[palette][c], (y * width + x) * 3);
        }
    }
    const path = join(dir, name);
    await sharp(rgb, { raw: { width, height, channels: 3 } })
        .png()
        .toFile(path);
    return path;
}

// what the C64 would show at a wide pixel
function shown(s: LoadScreen, x: number, y: number): number {
    const cell = Math.floor(y / 8) * 40 + Math.floor(x / 4);
    const bits = (s.bitmap[cell * 8 + (y % 8)] >> (6 - (x % 4) * 2)) & 3;
    return [
        s.background,
        s.screen[cell] >> 4,
        s.screen[cell] & 15,
        s.color[cell]
    ][bits];
}

// at most 3 colours besides blue (6) in every cell
const art = (x: number, y: number) =>
    y >= 160 && y < 176 ? (x % 4 < 2 ? 11 : 6) : [6, 2, 5, 7][(x + y) % 4];

for (const [name, size] of [
    ['wide.png', { width: 160 }],
    ['doubled.png', { width: 320 }],
    ['colodore.png', { width: 320, palette: 1 }]
] as const) {
    test(`a C64 picture is kept exactly: ${name}`, async () => {
        const path = await picture(name, art, size);
        const { screen, warning } = await readLoadScreen(path, null);
        assert.equal(warning, undefined);
        for (let y = 0; y < 200; y++) {
            for (let x = 0; x < 160; x++) {
                assert.equal(shown(screen, x, y), art(x, y), `${x},${y}`);
            }
        }
    });
}

test('bar cells keep the todo colour in colour memory', async () => {
    const path = await picture('bar.png', art);
    const bar = { ...DEFAULT_BAR }; // rows 20-21, columns 2-37, todo 11
    const { screen, warning } = await readLoadScreen(path, bar);
    assert.equal(warning, undefined);
    for (let row = 20; row < 22; row++) {
        for (let col = 2; col < 38; col++) {
            assert.equal(screen.color[row * 40 + col], 11);
        }
    }
    assert.equal(shown(screen, 8, 160), 11);
});

test('too many colours in a cell: converted, with a warning', async () => {
    const path = await picture('busy.png', (x, y) =>
        x < 4 && y < 8 ? [1, 2, 3, 4, 5][(x + y) % 5] : 0
    );
    const { warning } = await readLoadScreen(path, null);
    assert.match(warning!, /1 cell/);
});

test('another size is converted, with a warning', async () => {
    const path = await picture('small.png', () => 6, {
        width: 100,
        height: 100
    });
    const { screen, warning } = await readLoadScreen(path, { ...DEFAULT_BAR });
    assert.match(warning!, /100x100/);
    assert.equal(screen.bitmap.length, 8000);
    assert.equal(screen.color[20 * 40 + 2], 11);
});

test('transparency and a missing file are refused', async () => {
    const path = join(dir, 'clear.png');
    await sharp({
        create: {
            width: 320,
            height: 200,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        }
    })
        .png()
        .toFile(path);
    await assert.rejects(readLoadScreen(path, null), /transparen/);
    await assert.rejects(readLoadScreen(join(dir, 'none.png'), null));
});

// colour of every pixel as the C64 would show it, as one array
const all = (s: LoadScreen) =>
    Array.from({ length: 160 * 200 }, (_, i) =>
        shown(s, i % 160, Math.floor(i / 160))
    );

test('a black todo colour is still the one in colour memory', async () => {
    const path = await picture('black.png', (x, y) =>
        y >= 160 && y < 176 && x % 4 < 2 ? 0 : 6
    );
    const bar = { ...DEFAULT_BAR, todo: 0 };
    const { screen, warning } = await readLoadScreen(path, bar);
    assert.equal(warning, undefined);
    const cell = 20 * 40 + 2;
    // the two bar pixels are bit pair 11
    assert.equal(screen.bitmap[cell * 8] >> 4, 0b1111);
});

test('a wide picture that must be converted still fills the screen', async () => {
    const path = await picture('wide-busy.png', (x, y) =>
        x < 4 && y < 8 ? [1, 2, 3, 4, 5][(x + y) % 5] : x >= 80 ? 2 : 6
    );
    const { screen, warning } = await readLoadScreen(path, null);
    assert.match(warning!, /cell/);
    assert.notEqual(shown(screen, 150, 100), shown(screen, 60, 100));
});

test('an opaque alpha channel changes nothing', async () => {
    const plain = await picture('photo.png', (x, y) => (x * y) % 16);
    const alpha = join(dir, 'photo-alpha.png');
    await sharp(plain).ensureAlpha().png().toFile(alpha);
    const a = await readLoadScreen(plain, null);
    const b = await readLoadScreen(alpha, null);
    assert.deepEqual(all(b.screen), all(a.screen));
});
