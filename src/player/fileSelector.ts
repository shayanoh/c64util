import blessed from 'blessed';
import { C64FileInfo } from '../types/index.js';
import { DEFAULT_BAR } from '../args.js';
import { tapeSeconds } from './tapeSeconds.js';

interface SelectResult {
    file: C64FileInfo; // with the chosen tape format
    itemIndex: number;
}

type Mode = 'kernal' | 'turbo' | 'text' | 'packed' | 'packedText';

// kept between visits to the list: the file, then the mode it is sent in
const lengths = new WeakMap<C64FileInfo, Map<string, number>>();

function givenMode(file: C64FileInfo): Mode {
    if (!file.turbo) return 'kernal';
    if (file.turbo.compress)
        return file.turbo.graphics ? 'packed' : 'packedText';
    return file.turbo.graphics ? 'turbo' : 'text';
}

function inMode(file: C64FileInfo, mode: Mode | null): C64FileInfo {
    // recorded pulses can only be played back as they are
    if (mode === null || file.rawCycles) return file;
    if (mode === 'kernal') return { ...file, turbo: undefined };
    const turbo = file.turbo ?? {
        graphics: true,
        keepScreen: false,
        bar: { ...DEFAULT_BAR }
    };
    return {
        ...file,
        turbo: {
            ...turbo,
            graphics: mode === 'turbo' || mode === 'packed',
            compress: mode === 'packed' || mode === 'packedText'
        }
    };
}

function clock(seconds: number): string {
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

export async function selectFile(
    files: C64FileInfo[],
    inputType: string,
    selectedItemIndex: number = 0
): Promise<SelectResult | null> {
    await new Promise((r) => setTimeout(r, 50));
    process.stdout.write('\x1b[2J\x1b[H');

    const screen = blessed.screen({
        smartCSR: true,
        fullUnicode: true,
        dockBorders: true
    });

    const boxHeight = Math.min(files.length + 9, 21);
    const boxWidth = 78;

    const box = blessed.box({
        parent: screen,
        top: 'center',
        left: 'center',
        width: boxWidth,
        height: boxHeight,
        border: { type: 'line' },
        style: { border: { fg: 'cyan' } }
    });

    let headerText = '';
    if (inputType === 'T64') {
        headerText = 'T64 Tape Image';
    } else if (inputType === 'PRG') {
        headerText = 'PRG File';
    } else if (inputType === 'D64') {
        headerText = 'D64 Disk Image';
    } else {
        headerText = 'Input File';
    }

    blessed.text({
        parent: box,
        top: 0,
        left: 2,
        tags: true,
        content: `{yellow-fg}${headerText}{/yellow-fg}`
    });

    blessed.text({
        parent: box,
        top: 1,
        left: 2,
        tags: true,
        content: '{white-fg}Select a program to play:{/white-fg}'
    });

    const modeText = blessed.text({
        parent: box,
        top: 2,
        left: 2,
        tags: true,
        content: '{white-fg}Mode: Kernal (t: toggle){/white-fg}'
    });

    const listHeight = Math.min(files.length + 2, boxHeight - 7);
    const list = blessed.list({
        parent: box,
        top: 4,
        left: 2,
        width: '100%-4',
        height: listHeight,
        border: { type: 'line' },
        style: {
            border: { fg: 'gray' },
            selected: { bg: 'cyan', fg: 'black' },
            item: { fg: 'white' }
        },
        tags: true,
        keys: true,
        mouse: true
    });

    blessed.text({
        parent: box,
        bottom: 0,
        left: 2,
        tags: true,
        content:
            '{gray-fg}up/down: navigate  enter: play  t: turbo  q: quit{/gray-fg}'
    });

    // null: each entry as the command line built it
    let override: Mode | null = null;

    const indexDigits = files.length >= 100 ? 3 : files.length >= 10 ? 2 : 1;
    const seconds = (i: number) => {
        const value = lengths.get(files[i])?.get(override ?? 'given');
        return value === undefined ? '… s' : `${Math.round(value)} s`;
    };
    const labelOf = (i: number) => {
        const f = files[i];
        const num = `#${(i + 1).toString().padStart(indexDigits, '0')}`;
        if (f.section) {
            const s = f.section;
            return (
                `${num}  part ${s.part}/${s.of}  ` +
                (f.name ? `"${f.name}"  ` : '') +
                `at ${clock(s.startSeconds)}  (${seconds(i)})`
            );
        }
        const addrRange = `$${f.startAddr.toString(16).toUpperCase().padStart(4, '0')}-$${f.endAddr.toString(16).toUpperCase().padStart(4, '0')}`;
        const namePadded = ('"' + f.name + '"').padEnd(18);
        let label = `${num}  ${f.type.padEnd(4)}  ${namePadded}  ${addrRange}  (${f.size} bytes, ${seconds(i)})`;
        if (f.rawCycles && f.rawCycles.length > 0) {
            label += '{grey-fg} (+ raw){/grey-fg}';
        }
        return label;
    };
    // setItems keeps the selected row when the count is the same
    const refresh = () => list.setItems(files.map((_, i) => labelOf(i)));
    refresh();

    function currentFile(): C64FileInfo {
        return inMode(files[list.selected as number], override);
    }

    // the lengths come in one by one, so the list shows at once
    let closed = false;
    let round = 0;
    async function measure() {
        const mine = ++round;
        for (let i = 0; i < files.length; i++) {
            const key = override ?? 'given';
            const known = lengths.get(files[i]) ?? new Map<string, number>();
            lengths.set(files[i], known);
            if (known.has(key)) continue;
            try {
                known.set(key, await tapeSeconds(inMode(files[i], override)));
            } catch {
                known.set(key, 0);
            }
            if (closed || mine !== round) return;
            refresh();
            screen.render();
            await new Promise((r) => setImmediate(r));
        }
    }

    function updateModeDisplay() {
        const turbo = '{red-fg}Turbo{/red-fg}';
        const packed = '{red-fg}Compressed Turbo{/red-fg}';
        const text = ' {green-fg}(Text Mode){/green-fg}';
        const names = {
            kernal: 'Kernal',
            turbo,
            text: turbo + text,
            packed,
            packedText: packed + text
        };
        modeText.setContent(
            `{white-fg}Mode:{/white-fg} ${names[givenMode(currentFile())]} ` +
                '{white-fg}(t: toggle){/white-fg}'
        );
        screen.render();
    }

    list.focus();
    list.select(selectedItemIndex);
    updateModeDisplay();
    list.on('select item', updateModeDisplay);
    void measure();

    return new Promise((resolve) => {
        list.key(['enter'], () => {
            const selected = list.selected;
            if (selected !== null && selected >= 0 && selected < files.length) {
                const file = currentFile();
                closed = true;
                screen.destroy();
                resolve({ file, itemIndex: selected as number });
            }
        });

        list.key(['t'], () => {
            const next = {
                kernal: 'turbo',
                turbo: 'text',
                text: 'packed',
                packed: 'packedText',
                packedText: 'kernal'
            };
            override = next[givenMode(currentFile())] as Mode;
            refresh();
            updateModeDisplay();
            void measure();
        });

        list.key(['escape', 'q', 'C-c'], () => {
            closed = true;
            screen.destroy();
            resolve(null);
        });
    });
}
