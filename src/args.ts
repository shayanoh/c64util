// Command line parsing. Options that describe an input belong to the -i before
// them; those before the first -i apply to every input.
import { BarOptions } from './types/index.js';

export interface InputSpec {
    path: string;
    files: string;
    extended: boolean;
    turbo: boolean;
    compress: boolean;
    pureData: boolean; // turbo blocks only: no header, filename or loader
    graphics: boolean;
    jump?: number;
    keepScreen: boolean;
    loadScreen?: string;
    bar: BarOptions | null;
}

export interface Args {
    output?: string;
    play: boolean;
    rate: number;
    preview: boolean;
    formats: boolean;
    help: boolean;
    version: boolean;
    inputs: InputSpec[];
}

export const DEFAULT_BAR: BarOptions = {
    col: 2,
    row: 20,
    width: 36,
    height: 2,
    todo: 11,
    done: 1
};

interface Pending extends InputSpec {
    barSet: boolean;
    noProgress: boolean;
}

function defaults(): Pending {
    return {
        path: '',
        files: 'auto',
        extended: false,
        turbo: false,
        compress: false,
        pureData: false,
        graphics: true,
        keepScreen: false,
        bar: { ...DEFAULT_BAR },
        barSet: false,
        noProgress: false
    };
}

function number(text: string, option: string, min: number, max: number) {
    const value = /^(0x[0-9a-f]+|\d+)$/i.test(text) ? Number(text) : NaN;
    if (!(value >= min && value <= max)) {
        throw new Error(
            `${option}: "${text}" is not a number from ${min} to ${max}`
        );
    }
    return value;
}

function pair(text: string, option: string, max: [number, number], min = 0) {
    const parts = text.split(',');
    if (parts.length !== 2) {
        throw new Error(`${option}: expected two numbers, like 4,22`);
    }
    return parts.map((p, i) => number(p, option, min, max[i]));
}

// "-te" is two flags, "-r44100" and "--rate=44100" are an option and its value
function split(argv: string[]): string[] {
    return argv.flatMap((arg) => {
        if (/^-[tTepFhv]{2,}$/.test(arg)) {
            return [...arg.slice(1)].map((c) => '-' + c);
        }
        const joined =
            /^(--[a-z-]+)=(.*)$/.exec(arg) ?? /^(-[iorf])(.+)$/.exec(arg);
        return joined ? [joined[1], joined[2]] : [arg];
    });
}

export function parseArgs(argv: string[]): Args {
    const args: Args = {
        play: false,
        rate: 48000,
        preview: true,
        formats: false,
        help: false,
        version: false,
        inputs: []
    };
    const common = defaults();
    const inputs: Pending[] = [];
    const words = split(argv);

    for (let i = 0; i < words.length; i++) {
        const option = words[i];
        const value = () => {
            const next = words[++i];
            if (next === undefined || next === '' || next.startsWith('-')) {
                throw new Error(`${option} needs a value`);
            }
            return next;
        };
        const input = inputs.at(-1) ?? common;
        switch (option) {
            case '-i':
            case '--input':
                inputs.push({
                    ...common,
                    bar: common.bar && { ...common.bar },
                    path: value()
                });
                break;
            case '-o':
            case '--output':
                args.output = value();
                break;
            case '-r':
            case '--rate':
                args.rate = number(value(), option, 8000, 384000);
                break;
            case '-p':
            case '--play':
                args.play = true;
                break;
            case '--nopreview':
                args.preview = false;
                break;
            case '-F':
            case '--formats':
                args.formats = true;
                break;
            case '-h':
            case '--help':
                args.help = true;
                break;
            case '-v':
            case '--version':
                args.version = true;
                break;
            case '-t':
            case '--turbo':
                input.turbo = true;
                break;
            case '-T':
            case '--turbo-compressed':
                input.turbo = true;
                input.compress = true;
                break;
            case '--pure-data':
                input.pureData = true;
                break;
            case '-e':
            case '--extended':
                input.extended = true;
                break;
            case '-f':
            case '--files':
                input.files = value();
                break;
            case '--nographics':
                input.graphics = false;
                break;
            case '--keepscreen':
                input.keepScreen = true;
                break;
            case '--noprogress':
                input.noProgress = true;
                break;
            case '--jump':
                input.jump = number(value(), option, 0, 0xffff);
                break;
            case '--loadscreen':
                input.loadScreen = value();
                break;
            case '--bar-pos': {
                const [col, row] = pair(value(), option, [39, 24]);
                Object.assign(input.bar!, { col, row });
                input.barSet = true;
                break;
            }
            case '--bar-size': {
                const [width, height] = pair(value(), option, [40, 25], 1);
                Object.assign(input.bar!, { width, height });
                input.barSet = true;
                break;
            }
            case '--bar-colors': {
                const [todo, done] = pair(value(), option, [15, 15]);
                Object.assign(input.bar!, { todo, done });
                input.barSet = true;
                break;
            }
            default:
                throw new Error(`unknown option: ${option}`);
        }
    }

    args.help ||= argv.length === 0;
    if (args.help || args.formats || args.version) return args;

    if (inputs.length === 0) throw new Error('no input: use -i <file>');
    if (args.play && args.output) {
        throw new Error('-p/--play and -o/--output are mutually exclusive');
    }
    args.inputs = inputs.map((pending) => {
        const { barSet, noProgress, ...input } = pending;
        const name = input.path;
        if (args.play && input.files !== 'auto') {
            throw new Error('-p/--play and -f/--files are mutually exclusive');
        }
        const turboOnly =
            input.jump !== undefined ||
            input.keepScreen ||
            input.loadScreen !== undefined ||
            input.pureData ||
            barSet ||
            noProgress;
        if (turboOnly && !input.turbo) {
            throw new Error(`${name}: turbo loader options need -t or -T`);
        }
        if (input.keepScreen && input.jump === undefined) {
            throw new Error(`${name}: --keepscreen needs --jump`);
        }
        if (!input.graphics && (input.loadScreen || barSet || noProgress)) {
            throw new Error(
                `${name}: --nographics has no loading picture or picture bar`
            );
        }
        const bar = input.bar!;
        if (bar.col + bar.width > 40 || bar.row + bar.height > 25) {
            throw new Error(`${name}: the progress bar leaves the screen`);
        }
        return { ...input, bar: noProgress ? null : bar };
    });
    return args;
}
