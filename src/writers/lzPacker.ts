// Packer for c64turbo/unpacker.asm (format described there)

const MAX_LITERALS = 127;
const MAX_NEAR = 65; // 10nnnnnn: 2..65 bytes, offset up to 256
const MAX_FAR = 66; // 11nnnnnn: 3..66 bytes, offset up to 65535
const SEARCH_DEPTH = 200;

export interface Token {
    length: number; // unpacked bytes
    offset: number; // 0: literals
}

export interface Chunk {
    addr: number; // where it unpacks to
    length: number; // unpacked bytes
    packed: Buffer; // address, tokens, end mark: what goes into the buffer
    cycles: number; // worst case to unpack
}

const tokenSize = (t: Token) =>
    t.offset === 0 ? 1 + t.length : t.offset <= 256 && t.length <= 65 ? 2 : 3;

// Smallest packed size, by dynamic programming from the end
export function parse(data: Uint8Array): Token[] {
    const n = data.length;
    const near = new Array<Token>(n);
    const far = new Array<Token>(n);
    const head = new Int32Array(0x10000).fill(-1);
    const chain = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        near[i] = { length: 0, offset: 0 };
        far[i] = { length: 0, offset: 0 };
        if (i + 1 >= n) continue;
        const key = data[i] | (data[i + 1] << 8);
        let tries = SEARCH_DEPTH;
        for (let j = head[key]; j >= 0 && tries-- > 0; j = chain[j]) {
            const offset = i - j;
            if (offset > 0xffff) break;
            let length = 0;
            while (
                length < MAX_FAR &&
                i + length < n &&
                data[j + length] === data[i + length]
            ) {
                length++;
            }
            if (offset <= 256 && length > near[i].length) {
                near[i] = { length: Math.min(length, MAX_NEAR), offset };
            }
            if (length > far[i].length) far[i] = { length, offset };
        }
        chain[i] = head[key];
        head[key] = i;
    }

    const cost = new Float64Array(n + 1);
    const best = new Array<Token>(n);
    for (let i = n - 1; i >= 0; i--) {
        cost[i] = Infinity;
        const take = (token: Token) => {
            const total = tokenSize(token) + cost[i + token.length];
            if (total < cost[i]) {
                cost[i] = total;
                best[i] = token;
            }
        };
        for (let k = 1; k <= Math.min(MAX_LITERALS, n - i); k++) {
            take({ length: k, offset: 0 });
        }
        for (let k = 2; k <= near[i].length; k++) {
            take({ length: k, offset: near[i].offset });
        }
        for (let k = 3; k <= far[i].length; k++) {
            take({ length: k, offset: far[i].offset });
        }
    }
    const tokens: Token[] = [];
    for (let i = 0; i < n; i += best[i].length) tokens.push(best[i]);
    return tokens;
}

// Matches the loops in unpacker.asm: per call, per token, per byte
const unpackCycles = (tokens: number, bytes: number) =>
    180 + 75 * tokens + 34 * bytes;

// Cuts the parse of `data`, loaded at `addr`, into chunks of at most `room`
// packed bytes. Matches reach back into earlier chunks, already in memory.
export function chunks(data: Uint8Array, addr: number, room: number): Chunk[] {
    const smallest = 2 + 1 + MAX_LITERALS + 1;
    if (!(room >= smallest)) throw new Error('Unpack buffer too small');
    if (!(addr >= 0 && addr + data.length <= 0x10000)) {
        throw new Error('Packed data leaves memory');
    }
    const out: Chunk[] = [];
    let bytes: number[] = [];
    let start = 0;
    let at = 0;
    let tokens = 0;
    const flush = () => {
        if (at === start) return;
        const to = addr + start;
        out.push({
            addr: to,
            length: at - start,
            packed: Buffer.from([to & 0xff, to >> 8, ...bytes, 0]),
            cycles: unpackCycles(tokens, at - start)
        });
        bytes = [];
        tokens = 0;
        start = at;
    };
    for (const t of parse(data)) {
        if (2 + bytes.length + tokenSize(t) + 1 > room) flush();
        if (t.offset === 0) {
            bytes.push(t.length, ...data.subarray(at, at + t.length));
        } else if (tokenSize(t) === 2) {
            bytes.push(0x80 | (t.length - 2), t.offset - 1);
        } else {
            bytes.push(0xc0 | (t.length - 3), t.offset & 0xff, t.offset >> 8);
        }
        at += t.length;
        tokens++;
    }
    flush();
    return out;
}

// What the 6502 does, for checking
export function unpack(packed: Uint8Array, memory: Uint8Array): void {
    let src = 0;
    const get = () => {
        if (src >= packed.length) throw new Error('Packed data cut short');
        return packed[src++];
    };
    let dst = get();
    dst |= get() << 8;
    for (let token = get(); token !== 0; token = get()) {
        if (token < 0x80) {
            for (let i = 0; i < token; i++) memory[dst++] = get();
            continue;
        }
        let length = (token & 0x3f) + 2;
        let offset: number;
        if (token < 0xc0) {
            offset = get() + 1;
        } else {
            length++;
            offset = get();
            offset |= get() << 8;
        }
        for (let i = 0; i < length; i++, dst++) {
            memory[dst] = memory[dst - offset];
        }
    }
}

// prefix[i]: packed bytes spent on data[0..i), to see which parts pack badly
export function packedPrefix(data: Uint8Array): Float64Array {
    const prefix = new Float64Array(data.length + 1);
    let at = 0;
    for (const t of parse(data)) {
        const each = tokenSize(t) / t.length;
        for (let i = 0; i < t.length; i++, at++) {
            prefix[at + 1] = prefix[at] + each;
        }
    }
    return prefix;
}
