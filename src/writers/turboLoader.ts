// The assembled turbo loader and its label files: the one place c64util learns
// loader addresses from.
import { readFile } from 'fs/promises';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

// Use '../../c64turbo' in development
const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '../../assets');

export type Labels = (name: string) => number;

export interface TurboAssets {
    loader: Buffer; // without the load address
    loadAddr: number;
    header: Buffer; // without the load address
    headerAddr: number;
    unpacker: Buffer; // without the load address
    unpackerAddr: number; // where it was assembled; it runs anywhere
    clear: Buffer; // zeroes the loading picture's bitmap; without load address
    clearAddr: number; // where it must run
    loaderLabel: Labels;
    headerLabel: Labels;
    unpackerLabel: Labels;
}

async function labels(file: string): Promise<Labels> {
    const text = await readFile(join(ASSETS, file), 'utf8');
    const map = new Map<string, number>();
    for (const line of text.split('\n')) {
        const m = /^(\w+)\s*=\s*(\$[0-9a-f]+|\d+)\s*$/i.exec(line);
        if (m) map.set(m[1], Number(m[2].replace('$', '0x')));
    }
    return (name) => {
        const value = map.get(name);
        if (value === undefined) {
            throw new Error(`${file}: no label "${name}" (run buildasm)`);
        }
        return value;
    };
}

async function prg(file: string): Promise<[number, Buffer]> {
    const data = await readFile(join(ASSETS, file));
    return [data.readUInt16LE(0), data.subarray(2)];
}

export async function loadTurboAssets(): Promise<TurboAssets> {
    const [loadAddr, loader] = await prg('loader.prg');
    const [headerAddr, header] = await prg('loader_header.prg');
    const [unpackerAddr, unpacker] = await prg('unpacker.prg');
    const [clearAddr, clear] = await prg('clear.prg');
    return {
        loader,
        loadAddr,
        header,
        headerAddr,
        unpacker,
        unpackerAddr,
        clear,
        clearAddr,
        loaderLabel: await labels('loader.lbl'),
        headerLabel: await labels('loader_header.lbl'),
        unpackerLabel: await labels('unpacker.lbl')
    };
}
