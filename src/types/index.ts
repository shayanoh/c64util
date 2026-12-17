export type CbmFileType =
    'DEL' | 'SEQ' | 'PRG' | 'USR' | 'REL' | 'UNK' | 'RawData';
export type C64FileType = 'T64' | 'PRG' | 'D64' | 'TAP' | 'WAV';
export interface C64Info {
    type: C64FileType;
    version: string;
    description: string;
    maxEntries: number;
    usedEntries: number;
    files: C64FileInfo[];
    totalBytes: number;
}

export interface BarOptions {
    col: number;
    row: number;
    width: number;
    height: number;
    todo: number; // colour of the part still to load
    done: number;
}

export interface LoadScreen {
    bitmap: Buffer; // 8000
    screen: Buffer; // 1000
    color: Buffer; // 1000
    background: number;
}

export interface TurboOptions {
    graphics: boolean; // false: text screen with a bar in the bottom line
    compress?: boolean; // pack the picture and the program (-T)
    pureData?: boolean; // leave out the KERNAL header and the loader
    jump?: number; // start here after loading instead of typing RUN
    keepScreen: boolean; // leave the loading picture up
    restoreEnding?: boolean; // an earlier program on this tape jumps
    screen?: LoadScreen; // undefined: the built in picture
    bar: BarOptions | null; // null: no bar in the picture
}

export interface C64FileInfo {
    turbo?: TurboOptions; // undefined: KERNAL tape format
    index: number;
    type: CbmFileType;
    name: string;
    startAddr: number;
    endAddr: number;
    size: number;
    data?: Buffer;
    headerBytes?: Buffer;
    rawCycles?: number[];
    // a piece of a tape cut at its silences, by the player
    section?: { part: number; of: number; startSeconds: number };
}
