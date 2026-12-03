# Asset Header

An **asset header** is a tiny note to the [Asset Editor](asseteditor.md)
that tells it what a block of data means. It is just a JSON object inside
a comment, sitting right above the bytes:

```c
/*{w:8,h:8,bpp:1,count:2,brev:1}*/
const byte tiles[] = { ... };
```

The Asset Editor scans that comment and reads the JSON inside.
It then knows how to convert the bytes inside the array to and from an image.

For example, the above comment represents two images, 8x8 pixels, 1 bit per pixel, most significant bit on the left.

## Header syntax

A header is a comment containing a single JSON object, immediately
followed by a data block. The block ends at the next closing delimiter,
which depends on the language:

| Language | Header | Data block ends at |
| --- | --- | --- |
| C / C++ | `/*{w:8,h:8}*/` | `;` |
| Assembly | `;;{w:8,h:8};;` | `;;` |
| Rust (`.rs`) | `/*{w:8,h:8}*/` or `//{w:8,h:8}` | the array's closing `]` |

**Each number needs a radix prefix.**
It recognizes `0xNN`, `$NN`, `#$NN`, `%0101`, `0b0101`, `8'hNN`, `8'b0101`,
and assembler `hex aabbcc…` statements.
It remembers the notation you used and writes each number back the same way.
It does *not* recognize **plain decimal** numbers, so for example `{24,60,126,…}` will be skipped.

Examples:
```c
/*{w:8,h:8,bpp:1,count:2,brev:1}*/
const byte tiles[] = {
  0xff,0x81,0x81,0x81,0x81,0x81,0x81,0xff,
  0x18,0x3c,0x7e,0xff,0xff,0x7e,0x3c,0x18,
};
```

```asm
;;{w:8,h:8,count:1,brev:1,flip:1};;
PlayerGfx:
       .byte $18,$3c,$7e,$ff
       hex ff7e3c18
;;
```

```rust
// {w:8,h:8,bpp:1,count:2,brev:1}
static TILES: [u8; 16] = [
  0xff,0x81,0x81,0x81,0x81,0x81,0x81,0xff,
  0x18,0x3c,0x7e,0xff,0xff,0x7e,0x3c,0x18,
];
```

In a `.rs` file the header may be a `/*…*/` comment or a `//…` line
comment. The data block is the array literal after the `=`; its closing
`]` ends the block, so the `;` inside a type like `[u8; 16]` is harmless.

The JSON parser isn't strict, so you don't have to "quote" keys --
`w:8` and `"w":8` mean the same thing.
String *values* still need their quotes, though: `pal:"c64"`, `comp:"rletag"`.

### Gotchas

- **The first `;` wins.** In C the block ends at the very next semicolon,
  so the array declaration must be the only statement between the header
  and that `;`. Anything else and the editor reads the wrong data.
- Keys are case-sensitive and must be alphabetic.
- A malformed header is reported inline in the Asset Editor tab, rather
  than being silently ignored.

### Read binary files with `#embed`

If the data block contains an `#embed` directive, the bytes are read
from that file instead of from the source text:

```c
/*{w:24,h:21,bpp:1,brev:1,wpimg:64,count:1}*/
const char sprite[] = {
#embed "sprite.bin"
};
```

### Overlapping arrays

The scanner decides where a data block ends from how the header starts,
not from the language of the file. In C, a `/*{…}*/` header always ends at
the next `;`; in assembly a `;;{…};;` header always ends at the next `;;`;
in Rust it ends at the array literal's closing `]`.

So in an assembly file you can't stack two `;;` headers — the second one
looks like the end of the first. But you *can* drop a `/*{…}*/` header in
the middle of a byte block; it will read up to the next `;`.

Overlapping headers let the editor show the same data in more than one way.
Just remember that any `;` inside a C block will cut that block short.

## Field reference

### Image fields

These describe a bitmap or character set. Only `w` and `h` are required —
everything else falls back to a sensible default.

| Field | Default | Description |
| --- | --- | --- |
| `w` | *required* | Width in pixels |
| `h` | *required* | Height in pixels |
| `count` | `1` | Number of images |
| `bpp` | `1` | Bits per pixel |
| `np` | `1` | Number of bitplanes (colors = 2<sup>bpp&dot;np</sup>) |
| `bpw` | `8` | Bits per word (8, 16, 32) |
| `sl` | `ceil(w*bpp/bpw)` | Words per scanline (stride) |
| `wpimg` | `sl*h` | Words per image (for padding) |
| `pofs` | `sl*h*count` | Distance between bitplanes, in words |
| `skip` | `0` | Words to skip at the start of the whole block |
| `brev` | `false` | MSB is the leftmost pixel |
| `flip` | `false` | Data is stored bottom row first |
| `il` | `false` | Interleave images row by row |
| `remap` | — | Bit permutation applied to the word offset |
| `reindex` | — | Per-column word/bit table |
| `aspect` | `1` | Pixel aspect ratio for display only |
| `palname` | — | Preferred palette name for preview |
| `comp` | — | `"rletag"` = RLE-compressed block |
| `map` | — | `"charpad"` = C64 CharPad map, `"tilemap"` = generic tile map; not a bitmap |
| `xform` | — | CSS transform. Parsed and stored but currently inert |

### Palette fields

A block with `pal` and no `w`/`h` describes a palette instead of an image.

| Field | Default | Description |
| --- | --- | --- |
| `pal` | — | Palette decoding, see below |
| `n` | — | Advisory entry count — the real count comes from the data |
| `name` | `"Palette N"` | Display name in the bitmap editor's palette dropdown |

`pal` is either:

- **A number** like `332` or `444` — the three digits are channel bit
  widths, applied **from the low bits upward**. A positive value puts red
  lowest (`pal:332` = RGB332, red in bits 0–2); a **negative** value puts
  blue lowest (`pal:-332` = blue in bits 0–2, red in the top 2 bits).
  The picker's color space is `1 << (sum of digits)` entries, which is why
  `pal:444` is a 4096-color chooser regardless of how many entries the
  block holds.
- **A name**: `"c64"` for the C64 palette.
  An unknown name reports an error.

Bitmaps pick up their colors from palette blocks **anywhere in the current
project**, matched by entry count — a 4-color bitmap offers every 4-entry
palette in a dropdown.
Projects fall back to a default palette when no palette block matches.

`bpw` applies to palette blocks too — set it when the source stores palette
entries in words wider than 8 bits.

### Palette names

Give a palette a `name` in its header to label it in that dropdown, and
name a bitmap's preferred entry with `palname` so it opens with the matching
palette:

```c
/*{pal:"c64",name:"C64 colors"}*/
const unsigned char PALETTE[] = { ... };
/*{w:24,h:21,bpp:1,palname:"C64 colors"}*/
const unsigned char sprite[] = { ... };
```

Unnamed palettes are numbered in source order (`Palette 1`, `Palette 2`, …).

## Bit order and planes

Two questions decide how the bits turn into pixels.

**Where do bits start?** `brev:1` means **MSB is the leftmost pixel**.
Without it, the LSB is leftmost.

**How are colors decided?** Most formats use one of these two:

- **`bpp:N`** — the bits of one pixel are adjacent within a word. `bpp:4`
  packs two 16-color pixels per byte.
- **`np:N`** — the bits of one pixel live in N separate words, `pofs`
  apart. Plane `p` supplies bits `p*bpp`.

## The address model

Everything except the special modes below is described by one addressing
formula:

```
bpw        = bpw   ?? 8                      // bits per word
sl         = sl    ?? ceil(w * bpp / bpw)    // words per scanline
wpimg      = wpimg ?? sl * h                 // words per image
pofs       = pofs  ?? sl * h * count         // distance between bitplanes
rowstride  = sl                              // (see il: below)

for each image n, for each row y:
    yp    = flip ? h-1-y : y
    ofs0  = n*wpimg + yp*rowstride
    shift = 0
    for each column x:
        ofs = remap(ofs0)                       // bit permutation
        for each plane p:
            word  = data[ofs + p*pofs + skip]
            bits  = brev ? word >> (bpw-shift-bpp) : word >> shift
            color |= (bits & ((1<<bpp)-1)) << (p*bpp)
        shift += bpp
        if shift >= bpw:                        // move to next word in the row
            ofs0 += 1
            shift = 0
```

A few things to note:

1. **`remap` is applied to `ofs0` inside the `x` loop**, after the
   byte-advance. It therefore sees the byte index *within* a row as well
   as the row and image index — which lets you describe
   multi-tile-wide sprites.
2. **`skip` is added last**, after `remap` and after the plane offset. It
   offsets the whole block, not each image.
3. **`pofs` defaults to "one plane block after another"**
   (`sl*h*count`). Set it explicitly for anything interleaved.
4. Total colors per pixel = `1 << (bpp * np)`.

### `il` — row interleaving

`il:1` stores all `count` images as one wide block, row by row: `wpimg`
becomes `sl`, and `rowstride` becomes `sl*count`. Useful for character
sets stored as a single wide strip.

## `remap` — matching hardware tile layouts

`remap` permutes the **bits of the word offset**.
It is useful for handling bitmaps in a
different order than row-major, or for rearranging sprite tiles.

Entry `i` of the array says which destination bit source bit `i` becomes:

```
remap(ofs)  =  OR over i of:  bit i of ofs  →  bit remap[i] of result
```

A **negative** entry `-n` maps source bit `i` to destination bit `n-1`
**and inverts it** — use it when the hardware stores the halves in the
opposite order.

### `remap` must be a bijection

In other words, if you do it in reverse, you get the original order back.

The size check computes the required data length as `max over n,i of
remap(n*wpimg + i)` for `i` in `[0, wpimg)`, plus one. If your remap
isn't a permutation of that range, the maximum comes out wrong and you
get a spurious *"Expected N values, found M"* error.

## `reindex`

`reindex` throws out the shift/advance logic and replaces it with a plain
per-column table. For column `x`, `reindex[x % len]` is a **bit index
within the row**: `>> 3` gives the word offset added to the row base, `&
7` gives the bit position (still subject to `brev`). Entry `15` therefore
means word 1, bit 7. Because it drives the offset directly, the automatic
`ofs0 += 1` advance is disabled.

It exists for data where pixel order within a row is not linear.

## Special modes

### `comp:"rletag"`

The block is RLE-compressed: the first byte is the tag, a literal byte
sets the current value, and a tag byte is followed by a repeat count
(count 0 = end). Decompression happens before decoding, so the editor
shows the expanded image. Currently, these asset blocks are view-only.

### `map:"tilemap"`

The block is a `w`×`h` grid of tile indices (one value per cell, `w`/`h` in
**tiles**), shown as a read-only preview using the project's tile bitmaps.
Any tile bitmap block with at least as many tiles as the highest index in
the map is used.

```c
/*{w:20,h:12,map:"tilemap"}*/
const unsigned char tilemap[12][20] = { ... };
```

### `map:"charpad"`

A C64 CharPad map: `w`×`h` tile indices, each tile `tw`×`th` chars. `chars`,
`tiles` and `colors` name the charset, tileset and colour arrays; `colorby`
is `"tile"` (default) or `"char"`, `mc:0` selects hires, and `bg`, `mca`,
`mcb` are the screen and shared multicolor colors.
See `presets/c64/level2-data.c`. Currently view-only.

## Validation

Before it creates an editor, the Asset Editor counts the parsed words
(these are bytes when `bpw` is 8) and checks them against the format:

```
required = max(remap(n*wpimg + i))  +  planeExtent  +  1  +  skip
planeExtent = (np-1)*pofs, or 0 if that is smaller than wpimg
```

The `planeExtent` rule distinguishes interleaved planes from planes stored
in separate blocks: the former are already inside each image block, while
the latter add their extent at the end.

A mismatch shows as **"Expected N value(s), found M"** in the Asset
Editor tab. When that happens, check things in this order:

1. **`found 0`** — the literals have no radix prefix, or the data block
   ended early at a stray `;`.
2. `count` — the most common culprit otherwise.
3. `wpimg` — hardware often pads (C64 sprites are 24×21 bits in 64
   bytes).
4. `remap` — is it a bijection over `[0, wpimg)`?
5. `pofs` — interleaved planes need it set explicitly.

## Cookbook

Some recipes you can copy and paste:

| Asset | Header |
| --- | --- |
| C64 hires sprite | `/*{w:24,h:21,bpp:1,brev:1,wpimg:64,aspect:1,count:3}*/` |
| C64 multicolor sprite | `/*{w:12,h:21,bpp:2,brev:1,wpimg:64,count:4,aspect:2}*/` |
| C64 palette | `/*{pal:"c64"}*/` |
