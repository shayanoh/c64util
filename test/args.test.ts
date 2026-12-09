import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../src/args.js';

const parse = (line: string) => parseArgs(line.split(' '));

test('each input keeps the options after it', () => {
    const a = parse(
        '-i intro.prg -t --jump 0x080D --keepscreen ' +
            '-i game.prg -t --jump 2061 --nographics -o game.tap'
    );
    assert.equal(a.output, 'game.tap');
    assert.equal(a.inputs.length, 2);
    const [intro, game] = a.inputs;
    assert.deepEqual(
        [intro.path, intro.turbo, intro.jump, intro.keepScreen, intro.graphics],
        ['intro.prg', true, 2061, true, true]
    );
    assert.deepEqual(
        [game.path, game.turbo, game.jump, game.keepScreen, game.graphics],
        ['game.prg', true, 2061, false, false]
    );
});

test('options before the first input apply to all', () => {
    const a = parse('-t -i a.prg -i b.prg -f 2 -o x.wav');
    assert.deepEqual(
        a.inputs.map((i) => [i.turbo, i.files]),
        [
            [true, 'auto'],
            [true, '2']
        ]
    );
});

test('run options may stand anywhere; defaults', () => {
    const a = parse('-r 44100 -i a.prg --nopreview -p');
    assert.deepEqual([a.rate, a.preview, a.play], [44100, false, true]);
    assert.deepEqual(a.inputs[0].bar, {
        col: 2,
        row: 20,
        width: 36,
        height: 2,
        todo: 11,
        done: 1
    });
    assert.equal(parse('-i a.prg').rate, 48000);
});

test('forms the old parser accepted', () => {
    const a = parse('-te -i a.png --rate=22050 -o x.wav');
    assert.deepEqual(
        [a.inputs[0].turbo, a.inputs[0].extended, a.rate],
        [true, true, 22050]
    );
});

test('bar options', () => {
    const a = parse(
        '-i a.prg -t --bar-pos 4,22 --bar-size 32,1 --bar-colors 9,7'
    );
    assert.deepEqual(a.inputs[0].bar, {
        col: 4,
        row: 22,
        width: 32,
        height: 1,
        todo: 9,
        done: 7
    });
    assert.equal(parse('-i a.prg -t --noprogress').inputs[0].bar, null);
});

test('help and formats need no input', () => {
    assert.equal(parse('-h').help, true);
    assert.equal(parse('-F').formats, true);
    assert.equal(parseArgs([]).help, true);
});

for (const line of [
    '-i a.prg -t --jump',
    '-i a.prg --jump -t',
    '-i',
    '-i a.prg -o',
    '-i a.prg -t --jump 70000',
    '-i a.prg -t --jump 12abc',
    '-i a.prg -r 0',
    '-i a.prg -t --bar-pos 40,0',
    '-i a.prg -t --bar-pos 4',
    '-i a.prg -t --bar-pos 30,20 --bar-size 11,1',
    '-i a.prg -t --bar-size 4,6',
    '-i a.prg -t --bar-colors 16,1',
    '-i a.prg --jump 2061',
    '-i a.prg -t --keepscreen',
    '-i a.prg -t --nographics --loadscreen p.png',
    '-i a.prg -t --nographics --bar-pos 1,1',
    '-i a.prg --noprogress',
    '-i a.prg --bogus',
    'a.prg',
    '-o x.wav',
    '-i a.prg -o x.wav -p',
    '-i a.prg -f 2 -p'
]) {
    test(`rejects: ${line}`, () => {
        assert.throws(() => parse(line));
    });
}

test('-T is turbo with compression, also combined', () => {
    const a = parse('-i a.prg -T --nographics -i b.prg -t -i c.prg -Te');
    assert.deepEqual(
        a.inputs.map((i) => [i.turbo, i.compress, i.extended]),
        [
            [true, true, false],
            [true, false, false],
            [true, true, true]
        ]
    );
});
