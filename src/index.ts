#!/usr/bin/env node

import { Args, InputSpec, parseArgs } from './args.js';
import chalk from 'chalk';
import { readFileSync } from 'fs';
import { stat } from 'fs/promises';
import { Reader } from './base/reader.js';
import { C64FileInfo, C64Info } from './types/index.js';
import { Writer } from './base/writer.js';
import { ReaderFactory } from './base/readerFactory.js';
import { WriterFactory } from './base/writerFactory.js';
import { readLoadScreen } from './readers/loadscreen.js';
import { selectFile } from './player/fileSelector.js';
import { playWavBuffer } from './player/audioPlayer.js';
import { PulseWriter } from './writers/pulseWriter.js';
import { splitAtSilences } from './player/splitSilences.js';
import { printReport } from './report.js';

function showFormats(): void {
    const FORMAT_INFO = [
        {
            type: 'T64 Reader',
            ext: '.t64',
            desc: 'Commodore 64 digitized tape image format'
        },
        { type: 'PRG Reader', ext: '.prg', desc: 'Commodore 64 raw program' },
        { type: 'P00 Reader', ext: '.p00', desc: 'Commodore 64 raw program' },

        {
            type: 'T64 Writer',
            ext: '.t64',
            desc: 'Commodore 64 digitized tape image format'
        },
        { type: 'WAV Writer', ext: '.wav', desc: '48kHz, 8-bit mono audio' },
        {
            type: 'TAP Writer',
            ext: '.wav',
            desc: 'Commodore 64 raw tape format'
        },
        { type: 'TXT Writer', ext: '.txt', desc: 'Pulse lengths in decimal' },
        { type: 'BIN Writer', ext: '.bin', desc: 'Raw binary (concatenated)' }
    ];

    const colWidths = [
        Math.max(...FORMAT_INFO.map((f) => f.type.length)),
        Math.max(...FORMAT_INFO.map((f) => f.ext.length)),
        Math.max(...FORMAT_INFO.map((f) => f.desc.length))
    ];

    console.log(chalk.bold.cyan('\nSupported Formats'));
    console.log(
        chalk.bold('─'.repeat(colWidths[0] + colWidths[1] + colWidths[2] + 7))
    );
    console.log(
        ' ' +
            chalk.bold('Type').padEnd(colWidths[0]) +
            '  ' +
            chalk.bold('Ext').padEnd(colWidths[1]) +
            '  ' +
            chalk.bold('Description')
    );
    console.log(
        chalk.bold('─'.repeat(colWidths[0] + colWidths[1] + colWidths[2] + 7))
    );

    FORMAT_INFO.forEach((f) => {
        console.log(
            ' ' +
                chalk.cyan(f.type).padEnd(colWidths[0]) +
                '  ' +
                chalk.yellow(f.ext).padEnd(colWidths[1]) +
                '  ' +
                chalk.white(f.desc)
        );
    });
    console.log(
        chalk.bold('─'.repeat(colWidths[0] + colWidths[1] + colWidths[2] + 7))
    );
}

const { version } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8')
) as { version: string };
const banner = chalk.bold.cyan(
    `\n📼 C64Util v${version} - Commodore 64 Tape Utility`
);

function fail(message: string): never {
    console.log(chalk.red('✗ Error: ') + message);
    process.exit(1);
}

let options: Args;
try {
    options = parseArgs(process.argv.slice(2));
} catch (err) {
    fail((err as Error).message + '\nUse --help to see usage.');
}

if (options.version) {
    console.log(version);
    process.exit(0);
}

if (options.formats) {
    showFormats();
    process.exit(0);
}

if (options.help) {
    console.log(
        banner +
            '\n\n' +
            chalk.bold('Usage:') +
            ' c64util -i <input> [options]\n\n' +
            chalk.bold('Options:') +
            '\n' +
            '  ' +
            chalk.yellow('-i, --input [file]') +
            '   Input file (required)\n' +
            '  ' +
            chalk.yellow('-e, --extended') +
            '       Use extended colors when converting photos to C64\n' +
            '  ' +
            chalk.yellow('-o, --output [file]') +
            '  Output file\n' +
            '  ' +
            chalk.yellow('-r, --rate [hz]') +
            '      Sample rate for WAV (default: 48000)\n' +
            '  ' +
            chalk.yellow('-t, --turbo') +
            '          Add turbo loader\n' +
            '  ' +
            chalk.yellow('-T, --turbo-compressed') +
            '  Turbo loader with compression\n' +
            '  ' +
            chalk.yellow('    --nographics') +
            '     Do not show graphics in turbo loader\n' +
            '  ' +
            chalk.yellow('    --nopreview') +
            '      Do not show image preview after quantization\n' +
            '  ' +
            chalk.yellow('-f, --files [mode]') +
            '   Files: auto (first), all, or number (default: auto)\n' +
            '  ' +
            chalk.yellow('-p, --play') +
            '           Interactive play mode: select and play programs\n' +
            '  ' +
            chalk.yellow('-F, --formats') +
            '        List supported formats\n' +
            '  ' +
            chalk.yellow('-h, --help') +
            '           Show this help text\n' +
            '  ' +
            chalk.yellow('-v, --version') +
            '        Show the version\n\n' +
            chalk.bold('Several inputs:') +
            ' repeat -i. -t, -T, -e, -f and the loader options\n' +
            '  below belong to the -i before them; before the first -i, to all.\n\n' +
            chalk.bold('Turbo loader options (with -t or -T):') +
            '\n' +
            '  --pure-data          Turbo data blocks only: no header or loader\n' +
            '  --jump <addr>        Start there after loading, instead of RUN\n' +
            '  --keepscreen         Leave the loading picture up (needs --jump)\n' +
            '  --loadscreen <image> Your own loading picture\n' +
            '  --bar-pos col,row    Progress bar position, in characters\n' +
            '  --bar-size w,h       Progress bar size, in characters\n' +
            '  --bar-colors a,b     Colours: still to load, loaded\n' +
            '  --noprogress         No progress bar in the picture\n\n' +
            chalk.bold('Examples:') +
            '\n' +
            chalk.yellow(' c64util -i game.t64') +
            '                      Display information about the input file\n' +
            chalk.yellow(' c64util -i game.t64 -o game.wav') +
            '          Convert all files in game.t64 to game.wav\n' +
            chalk.yellow(' c64util -i game.t64 -o game.wav -t') +
            '       Convert all files using turbo loader\n' +
            chalk.yellow(' c64util -i game.t64 -o game.wav -r 44100') +
            ' Convert all files with 44.1kHz sample rate\n' +
            chalk.yellow(' c64util -i game.t64 -o game.tap -f 1') +
            '     Convert first file to TAP format\n'
    );
    process.exit(0);
}

console.log(banner + '\n');

async function readInput(input: InputSpec): Promise<C64Info> {
    let reader: Reader;
    try {
        reader = ReaderFactory.getReader(input.path, {
            imageExtended: input.extended,
            imagePreview: options.preview
        });
    } catch (err) {
        fail('Failed to create reader: ' + (err as Error).message);
    }
    try {
        return await reader.read();
    } catch (err) {
        fail('Failed to read input file: ' + (err as Error).message);
    }
}

async function loadScreen(path: string, bar: InputSpec['bar']) {
    try {
        const { screen, warning } = await readLoadScreen(path, bar);
        if (warning) console.log(chalk.yellow('! ' + warning));
        return screen;
    } catch (err) {
        fail('Loading picture: ' + (err as Error).message);
    }
}

// the entries an input contributes, marked with its tape format
async function chosenFiles(
    input: InputSpec,
    info: C64Info,
    all: boolean
): Promise<C64FileInfo[]> {
    let files = info.files;
    if (input.files === 'auto') {
        if (!all) files = [files[0]];
    } else if (input.files !== 'all') {
        const index = Number(input.files);
        files = files.filter((f) => f.index == index);
        if (files.length === 0) {
            fail(
                `Invalid file index: ${input.files} ` +
                    `(must be 1-${info.files.length})`
            );
        }
    }
    if (!input.turbo) return files;
    const turbo = {
        graphics: input.graphics,
        compress: input.compress,
        pureData: input.pureData,
        jump: input.jump,
        keepScreen: input.keepScreen,
        restoreEnding: options.inputs.some((i) => i.jump !== undefined),
        screen: input.loadScreen
            ? await loadScreen(input.loadScreen, input.bar)
            : undefined,
        bar: input.bar
    };
    return files.map((file) => ({ ...file, turbo: { ...turbo } }));
}

function formatInfo(info: C64Info): void {
    const headers: Record<string, { title: string; icon: string }> = {
        T64: { title: 'T64 Tape Image', icon: '📼' },
        PRG: { title: 'PRG Program', icon: '💾' },
        D64: { title: 'D64 Disk Image', icon: '💿' },
        TAP: { title: 'TAP Tape Image', icon: '📼' },
        WAV: { title: 'WAV Audio', icon: '🔊' }
    };

    const header = headers[info.type] ?? { title: info.type, icon: '📄' };

    const sep = chalk.bold.cyan(
        '\n\n─────────────────────────────────────────────'
    );

    console.log(chalk.bold.cyan(`${header.icon} ${header.title} Information`));
    console.log(sep);
    console.log('');
    console.log(chalk.bold('  Version:') + '     ' + chalk.white(info.version));
    console.log(
        chalk.bold('  Entries:') +
            '     ' +
            chalk.white(`${info.usedEntries} of ${info.maxEntries} used`)
    );
    console.log(
        chalk.bold('  Description:') +
            ' ' +
            chalk.white(info.description || 'None')
    );
    console.log('');
    console.log(sep);
    console.log(chalk.bold('  Files found:'));
    console.log(
        chalk.bold('  ─────────────────────────────────────────────────')
    );

    info.files.forEach((f, i) => {
        const addrRange = `$${f.startAddr.toString(16).toUpperCase().padStart(4, '0')}-$${f.endAddr.toString(16).toUpperCase().padStart(4, '0')}`;
        let line =
            '  ' +
            chalk.cyan('#' + (i + 1)) +
            '  ' +
            chalk.yellow(f.type.padEnd(4)) +
            '  ' +
            chalk.green('"' + f.name + '"').padEnd(18) +
            '  ' +
            chalk.white(addrRange) +
            '  ' +
            chalk.gray('(' + f.size + ' bytes)');
        if (f.headerBytes && f.headerBytes.length > 0) {
            line += chalk.gray(' [header bytes: ' + f.headerBytes.length + ']');
        }
        if (f.rawCycles && f.rawCycles.length > 0) {
            line += chalk.gray(' [raw cycles: ' + f.rawCycles.length + ']');
        }
        console.log(line);
    });

    console.log('');
    console.log(sep);
    console.log(
        chalk.bold('  Total:') +
            ' ' +
            chalk.white(
                `${info.totalBytes} bytes across ${info.files.length} file(s)`
            )
    );
}

const inputs: { spec: InputSpec; info: C64Info }[] = [];
for (const spec of options.inputs) {
    const info = await readInput(spec);
    formatInfo(info);
    if (info.files.length == 0) {
        console.log(
            '\n' + chalk.yellow('! No programs found in input file, quitting.')
        );
        process.exit(1);
    }
    inputs.push({ spec, info });
}

if (options.play) {
    const files: C64FileInfo[] = [];
    for (const i of inputs) {
        for (const f of await chosenFiles(i.spec, i.info, true)) {
            files.push(...splitAtSilences(f));
        }
    }
    const type = inputs.length === 1 ? inputs[0].info.type : '';

    let selectedIndex = 0;
    while (true) {
        const selected = await selectFile(files, type, selectedIndex);
        if (!selected) {
            console.log('\n' + chalk.cyan('ℹ Exiting play mode.'));
            process.exit(0);
        }

        selectedIndex = selected.itemIndex;

        const writer = WriterFactory.getBufferWriter({
            wavSampleRate: options.rate
        });

        try {
            await writer.writeData([selected.file]);
            await writer.close();
        } catch (err) {
            const error = err as Error;
            console.log(
                '\n' + chalk.red('✗ Failed to convert: ') + error.message
            );
            continue;
        }

        const wavBuffer = writer.getOutputBuffer();
        const title = `"${selected.file.name}" (${selected.file.type})`;

        try {
            await playWavBuffer(wavBuffer, options.rate, title);
        } catch (err) {
            const error = err as Error;
            console.log(
                '\n' + chalk.red('✗ Failed to play audio: ') + error.message
            );
        }
    }
}

if (!options.output) {
    console.log('\n' + chalk.cyan('ℹ No output file specified, quitting.'));
    process.exit(0);
}

if (inputs.some((i) => i.spec.turbo) && !/\.(wav|tap)$/i.test(options.output)) {
    fail('-t/-T turbo needs a .wav or .tap output');
}

let writer: Writer;

try {
    writer = WriterFactory.getWriter(options.output, {
        wavSampleRate: options.rate
    });
} catch (err) {
    const error = err as Error;
    console.log(chalk.red('✗ Failed to get output writer: ') + error.message);
    process.exit(1);
}

const several = writer.supportsMultipleFiles();
const filesToWrite: C64FileInfo[] = [];
const written: { name: string; count: number }[] = [];
for (const i of inputs) {
    const files = await chosenFiles(i.spec, i.info, several);
    filesToWrite.push(...files);
    written.push({ name: i.spec.path, count: files.length });
}
if (!several && filesToWrite.length > 1) {
    fail('this output format holds only one program');
}

try {
    await writer.writeData(filesToWrite);
    const outputStat = await stat(options.output);
    const fileSize = outputStat.size;
    const sizeMB = (fileSize / (1024 * 1024)).toFixed(2);
    const sizeBytes = fileSize.toLocaleString();

    console.log(
        '\n' +
            chalk.green('✓ Successfully wrote to ') +
            chalk.bold(options.output)
    );
    console.log(
        '  ' +
            chalk.yellow('Size:') +
            ' ' +
            sizeBytes +
            ' bytes (' +
            sizeMB +
            ' MB)'
    );
    writer.printInfo();
    if (writer instanceof PulseWriter) printReport(writer, written);
} catch (err) {
    const error = err as Error;
    console.log('\n' + chalk.red('✗ Failed to write output: ') + error.message);
    process.exit(1);
}
