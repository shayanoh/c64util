import blessed from 'blessed';
import { C64FileInfo } from '../types/index.js';
import { DEFAULT_BAR } from '../args.js';

interface SelectResult {
    file: C64FileInfo; // with the chosen tape format
    itemIndex: number;
}

type Mode = 'kernal' | 'turbo' | 'text';

function givenMode(file: C64FileInfo): Mode {
    if (!file.turbo) return 'kernal';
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
    return { ...file, turbo: { ...turbo, graphics: mode === 'turbo' } };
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
    const boxWidth = 72;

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

    const indexDigits = files.length >= 100 ? 3 : files.length >= 10 ? 2 : 1;
    files.forEach((f, i) => {
        const addrRange = `$${f.startAddr.toString(16).toUpperCase().padStart(4, '0')}-$${f.endAddr.toString(16).toUpperCase().padStart(4, '0')}`;
        const namePadded = ('"' + f.name + '"').padEnd(18);
        let label = `#${(i + 1).toString().padStart(indexDigits, '0')}  ${f.type.padEnd(4)}  ${namePadded}  ${addrRange}  (${f.size} bytes)`;
        if (f.rawCycles && f.rawCycles.length > 0) {
            label += '{grey-fg} (+ raw){/grey-fg}';
        }
        list.add(label);
    });

    // null: each entry as the command line built it
    let override: Mode | null = null;

    function currentFile(): C64FileInfo {
        return inMode(files[list.selected as number], override);
    }

    function updateModeDisplay() {
        const names = {
            kernal: 'Kernal',
            turbo: '{red-fg}Turbo{/red-fg}',
            text: '{red-fg}Turbo{/red-fg} {green-fg}(Text Mode){/green-fg}'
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

    return new Promise((resolve) => {
        list.key(['enter'], () => {
            const selected = list.selected;
            if (selected !== null && selected >= 0 && selected < files.length) {
                const file = currentFile();
                screen.destroy();
                resolve({ file, itemIndex: selected as number });
            }
        });

        list.key(['t'], () => {
            const next = { kernal: 'turbo', turbo: 'text', text: 'kernal' };
            override = next[givenMode(currentFile())] as Mode;
            updateModeDisplay();
        });

        list.key(['escape', 'q', 'C-c'], () => {
            screen.destroy();
            resolve(null);
        });
    });
}
