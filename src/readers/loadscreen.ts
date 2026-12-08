// A custom loading picture. A picture within the limits of the C64 multicolour
// bitmap is taken over pixel for pixel; anything else goes through the image
// quantizer.
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { BarOptions, LoadScreen } from '../types/index.js';
import { C64Bitmap, C64ImageQuantizer } from './c64_image_quantizer.js';

type Rgb = [number, number, number];

const rgb = (hex: string): Rgb =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

// the two palettes pictures are usually drawn with: the quantizer's, and Colodore
export const PALETTES: Rgb[][] = [
    '000000 ffffff 68372b 70a4b2 6f3d86 588d43 352879 b8c252 6f4f25 433900 9a6759 444444 6c6c6c 9ad284 6c5eb5 959595',
    '000000 ffffff 813338 75cec8 8e3c97 56ac4d 2e2c9b edf171 8e5029 553800 c46c71 4a4a4a 7b7b7b a9ff9f 706deb b2b2b2'
].map((line) => line.split(' ').map((hex) => rgb('#' + hex)));

const TOLERANCE = 8;

const near = (a: Rgb, b: Rgb) =>
    a.every((v, i) => Math.abs(v - b[i]) <= TOLERANCE);

// 160x200 colour numbers, or the reason the picture is not a C64 picture
async function colourNumbers(path: string): Promise<Uint8Array | string> {
    const { data, info } = await sharp(path)
        .toColourspace('srgb')
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 255) {
            throw new Error(`${path}: has transparent pixels`);
        }
    }
    const { width, height } = info;
    if (height !== 200 || (width !== 160 && width !== 320)) {
        return `it is ${width}x${height}, not 160x200 or 320x200`;
    }
    const step = width / 160;
    const pixel = (x: number, y: number) =>
        [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)] as Rgb;
    if (step === 2) {
        for (let y = 0; y < 200; y++) {
            for (let x = 0; x < 320; x += 2) {
                if (!near(pixel(x, y), pixel(x + 1, y))) {
                    return `pixels are not doubled, first at ${x},${y}`;
                }
            }
        }
    }
    for (const palette of PALETTES) {
        const numbers = new Uint8Array(160 * 200);
        let all = true;
        for (let i = 0; all && i < numbers.length; i++) {
            const colour = pixel((i % 160) * step, Math.floor(i / 160));
            const found = palette.findIndex((p) => near(p, colour));
            all = found >= 0;
            numbers[i] = found;
        }
        if (all) return numbers;
    }
    return 'it uses colours that are not in a C64 palette';
}

function inBar(bar: BarOptions | null, cell: number): boolean {
    if (!bar) return false;
    const col = cell % 40;
    const row = Math.floor(cell / 40);
    return (
        col >= bar.col &&
        col < bar.col + bar.width &&
        row >= bar.row &&
        row < bar.row + bar.height
    );
}

const emptyScreen = (background: number): LoadScreen => ({
    bitmap: Buffer.alloc(8000),
    screen: Buffer.alloc(1000),
    color: Buffer.alloc(1000),
    background
});

// The bitmap with this background, or how many cells have too many colours.
function exact(
    numbers: Uint8Array,
    bar: BarOptions | null,
    background: number
): LoadScreen | number {
    const result = emptyScreen(background);
    let bad = 0;
    for (let cell = 0; cell < 1000; cell++) {
        const x = (cell % 40) * 4;
        const y = Math.floor(cell / 40) * 8;
        const pixels = Array.from(
            { length: 32 },
            (_, i) => numbers[(y + (i >> 2)) * 160 + x + (i & 3)]
        );
        // colours for the bit pairs 01, 10 and 11 (11 is colour memory)
        const fixed = inBar(bar, cell) ? bar!.todo : undefined;
        const others = [...new Set(pixels)].filter(
            (c) => c !== background && c !== fixed
        );
        if (others.length > (fixed === undefined ? 3 : 2)) {
            bad++;
            continue;
        }
        const pens = [others[0] ?? 0, others[1] ?? 0, fixed ?? others[2] ?? 0];
        result.screen[cell] = (pens[0] << 4) | pens[1];
        result.color[cell] = pens[2];
        for (let line = 0; line < 8; line++) {
            let byte = 0;
            for (let p = 0; p < 4; p++) {
                const c = pixels[line * 4 + p];
                byte =
                    (byte << 2) |
                    (c === background
                        ? 0
                        : c === fixed
                          ? 3 // unused pens hold 0 too, so ask for this one first
                          : pens.indexOf(c) + 1);
            }
            result.bitmap[cell * 8 + line] = byte;
        }
    }
    return bad === 0 ? result : bad;
}

function fromQuantizer(picture: C64Bitmap, bar: BarOptions | null): LoadScreen {
    const result = emptyScreen(picture.background);
    picture.blocks.forEach((block, cell) => {
        const colors = [...block.colors];
        let pixels = block.pixels;
        if (inBar(bar, cell)) {
            // the todo colour must be the one in colour memory (bit pair 11)
            const at = colors.indexOf(bar!.todo, 1);
            if (at > 0 && at !== 3) {
                pixels = pixels.map((p) => (p === at ? 3 : p === 3 ? at : p));
                colors[at] = colors[3];
            }
            colors[3] = bar!.todo;
        }
        result.screen[cell] = (colors[1] << 4) | colors[2];
        result.color[cell] = colors[3];
        for (let line = 0; line < 8; line++) {
            let byte = 0;
            for (let p = 0; p < 4; p++) {
                byte = (byte << 2) | (pixels[line * 4 + p] & 3);
            }
            result.bitmap[cell * 8 + line] = byte;
        }
    });
    return result;
}

// The quantizer takes square pixels, so wide ones are doubled first.
async function quantize(path: string): Promise<C64Bitmap> {
    const { width, height } = await sharp(path).metadata();
    if (width !== 160) {
        return new C64ImageQuantizer(path, true).processImage();
    }
    const dir = await mkdtemp(join(tmpdir(), 'c64util-'));
    try {
        const doubled = join(dir, 'doubled.png');
        await sharp(path)
            .resize({ width: 320, height, fit: 'fill', kernel: 'nearest' })
            .png()
            .toFile(doubled);
        return await new C64ImageQuantizer(doubled, true).processImage();
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

export async function readLoadScreen(
    path: string,
    bar: BarOptions | null
): Promise<{ screen: LoadScreen; warning?: string }> {
    const numbers = await colourNumbers(path);
    let reason: string;
    if (typeof numbers === 'string') {
        reason = numbers;
    } else {
        let fewest = 1000;
        for (let background = 0; background < 16; background++) {
            if (bar && background === bar.todo) continue;
            const result = exact(numbers, bar, background);
            if (typeof result !== 'number') return { screen: result };
            fewest = Math.min(fewest, result);
        }
        reason =
            `${fewest} cell(s) have too many colours` +
            (bar ? ' (bar cells allow one fewer)' : '');
    }
    const picture = await quantize(path);
    if (bar && picture.background === bar.todo) {
        throw new Error(
            `${path}: the bar's todo colour is the picture's background; ` +
                'choose another with --bar-colors'
        );
    }
    return {
        screen: fromQuantizer(picture, bar),
        warning:
            `${path} is not kept exactly: ${reason}. ` +
            'It was converted with dithering.'
    };
}
