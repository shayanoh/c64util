; Unpacks one chunk of a compressed turbo tape (c64util -T).
; c64util sends this over tape, anywhere in the program's own memory, then for
; each chunk fills the buffer and points the loader's "jmp dataBlocks" here.
; Only relative branches, so it runs at any address. c64util patches the buffer
; address and computes the tape silence from this code's cycle counts
; (unpackCycles in src/writers/lzPacker.ts): change them together.
;
; Buffer: destination lo, hi, then
;   00              end
;   0nnnnnnn ...    n literals
;   10nnnnnn oo     copy n+2 from offset oo+1
;   11nnnnnn lo hi  copy n+3 from a 16 bit offset

* = $c000

.include "loader_symbols.inc"

; $61-$64 are free between blocks: the loader reloads them. $67-$68 belong to
; BASIC ($68 must stay 0, or SYS jumps to the wrong place): saved and restored.
SRC = ADDR_START_LOW
DST = ADDR_END_LOW
MATCH = $67

get     .macro
        lda (SRC),y
        inc SRC
        bne +
        inc SRC+1
+
        .endm

unpack:
; unhook first, so the loader is whole again whatever happens next
        lda #<loader_dataBlocks
        sta loader_blockDone+1
        lda #>loader_dataBlocks
        sta loader_blockDone+2
        lda MATCH
        pha
        lda MATCH+1
        pha

buffer_lo:
        lda #$00
        sta SRC
buffer_hi:
        lda #$00
        sta SRC+1
        ldy #$00
        #get
        sta DST
        #get
        sta DST+1

next:
        #get
        tax
        beq done
        bmi isMatch

literal:
        #get
        sta (DST),y
        inc DST
        bne +
        inc DST+1
+
        dex
        bne literal
        beq next

done:
        pla
        sta MATCH+1
        pla
        sta MATCH
        jmp loader_dataBlocks

isMatch:
        cmp #$c0
        bcs far
        and #$3f
        adc #$02                ; carry is clear
        tax
        #get                    ; offset-1: DST + ~oo is DST - (oo+1)
        eor #$ff
        clc
        adc DST
        sta MATCH
        lda DST+1
        adc #$ff
        sta MATCH+1
        bne copy                ; never page zero

far:
        and #$3f
        adc #$02                ; carry is set: n+3
        tax
        sec
        lda DST
        sbc (SRC),y
        sta MATCH
        inc SRC
        bne +
        inc SRC+1
+
        lda DST+1
        sbc (SRC),y
        sta MATCH+1
        inc SRC
        bne copy
        inc SRC+1

copy:
        lda (MATCH),y
        sta (DST),y
        inc MATCH
        bne +
        inc MATCH+1
+
        inc DST
        bne +
        inc DST+1
+
        dex
        bne copy
        beq next
