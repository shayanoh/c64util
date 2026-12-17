; Zeroes the loading picture's bitmap ($e000-$ff3f) before the picture comes.
; In multicolor mode a zero bitmap shows only the background colour, so no
; garbage is seen while the real bitmap is loading over it.
; c64util sends this over tape to the last text screen line, points the
; loader's "jmp dataBlocks" at it (like the unpacker), and waits
; clearCycles (src/writers/tapePulseGeneratorTurbo.ts) for it to finish: change
; them together. Uses $61, $62, which are free between blocks.

* = $07c0

.include "loader_symbols.inc"

clear:
; unhook first, so the loader is whole again whatever happens next
        lda #<loader_dataBlocks
        sta loader_blockDone+1
        lda #>loader_dataBlocks
        sta loader_blockDone+2

        lda #$00
        tay
        sta ADDR_START_LOW
        ldx #$e0
page:
        stx ADDR_START_HIGH
fill:
        sta (ADDR_START_LOW),y
        iny
        bne fill
        inx
        cpx #$ff                ; $ff00-$ff3f is the last 64 bytes of the bitmap
        bne page

        stx ADDR_START_HIGH
        ldy #$3f
last:
        sta (ADDR_START_LOW),y
        dey
        bpl last

        jmp loader_dataBlocks
