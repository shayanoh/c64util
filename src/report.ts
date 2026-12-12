// The table printed after writing a tape: what each input costs.
import chalk from 'chalk';
import {
    emptySections,
    emptySpan,
    FileReport,
    PulseWriter,
    Sections,
    Span
} from './writers/pulseWriter.js';

const PARTS = [
    ['header', 'header + filename'],
    ['loader', 'turbo loader'],
    ['data', 'program'],
    ['screen', 'screen, bar, run']
] as const;

function add(to: Span, span: Span) {
    to.seconds += span.seconds;
    to.bytes += span.bytes;
}

const total = (s: Sections): Span => {
    const sum = emptySpan();
    for (const [key] of PARTS) add(sum, s[key]);
    return sum;
};

function line(label: string, span: Span) {
    return (
        '    ' +
        label.padEnd(20) +
        (span.seconds.toFixed(2) + ' s').padStart(12) +
        (span.bytes ? span.bytes.toLocaleString() + ' bytes' : '').padStart(20)
    );
}

// inputs: the name of each, and how many programs of the report are its own
export function printReport(
    writer: PulseWriter,
    inputs: { name: string; count: number }[]
) {
    const counted = inputs.reduce((sum, i) => sum + i.count, 0);
    if (counted !== writer.report.length) {
        throw new Error('Report does not match the programs written');
    }
    const all = emptySpan();
    let first = 0;
    console.log(chalk.bold.cyan('\nTape usage'));
    for (const input of inputs) {
        const files: FileReport[] = writer.report.slice(
            first,
            (first += input.count)
        );
        const used = emptySections();
        const plain = emptySections();
        let compressed = false;
        for (const file of files) {
            compressed ||= file.plain !== undefined;
            for (const [key] of PARTS) {
                add(used[key], file.sections[key]);
                add(plain[key], (file.plain ?? file.sections)[key]);
            }
        }
        console.log(
            chalk.bold(`\n  ${input.name}`) +
                (files.length > 1 ? ` (${files.length} programs)` : '')
        );
        for (const [key, label] of PARTS) {
            if (used[key].seconds > 0) console.log(line(label, used[key]));
        }
        const sum = total(used);
        add(all, sum);
        console.log(chalk.bold(line('total', sum)));
        if (compressed) {
            const before = total(plain);
            const saved = {
                seconds: before.seconds - sum.seconds,
                bytes: before.bytes - sum.bytes
            };
            console.log(line('without -T', before));
            // packing data that does not compress can cost a little
            console.log(chalk.green(line('saved by -T', saved)));
        }
    }
    if (writer.gaps.seconds > 0) {
        add(all, writer.gaps);
        console.log('\n' + line('pauses between', writer.gaps));
    }
    console.log(chalk.bold(line('whole tape', all)) + '\n');
}
