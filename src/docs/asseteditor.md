# Asset Editor

The Asset Editor finds [asset headers](asset-headers.md) in your source — small JSON
descriptors inside comments — and turns the data block that follows into
an editable bitmap, tilemap, or palette. Edits are written straight back
into the source text, preserving the original number base and formatting
of each literal.

## Asset List

Open the **Asset Editor** from the sidebar to see every editable asset in
your project in one scrolling list. Assets are grouped by file — a heading
with the filename, then each asset underneath, in the order it appears in
the source.

Each asset shows a **line number** you can click to jump to that spot in
the code (and highlight it), the [Asset Header](asset-headers.md) as
written in the file, and the **editor** itself — a picture, a palette, or
a tilemap. If something is wrong with an asset, a red error message
appears in place of its editor.

Click an asset to start editing; the editor scrolls into view, and your
selection is saved in the address bar so you can bookmark or share it.
You don't need to understand the header format to edit graphics, but if
you want to add or change one, [Asset Headers](asset-headers.md) explains
it.

### Editing images

Assets with a width and height show a **grid of thumbnails** — one per
image. Click the one you want, and a large editor opens beside it.

To paint, pick a tool from the toolbar and drag on the image: **pencil**
(click-drag; starting on a pixel that's already the picked color erases it),
**line**, **rectangle** (outline or filled), **ellipse/circle**, **diamond**,
**flood fill** (click a region), **eyedropper** (click a pixel to pick its
color) and **select** (drag a rectangle, then use the copy/cut/paste buttons
to move the region). Shapes show a live preview while you drag and are
committed as one history step when you release the mouse.

Pick a color from the row of swatches below the image (each labelled with its
palette index).

The editor uses a Photoshop-like layout: a **vertical tool strip** on the left
of the canvas (pencil, line, rectangle outline/filled, ellipse, diamond,
flood fill, eyedropper, select — icon-only, one active at a time) and a
**horizontal action bar** above the canvas with icon-only buttons; every
button's meaning appears as a tooltip on mouse-over, so the bar stays
compact. The action bar wraps onto extra rows when the window is narrow, and
the rows always stay above the canvas, never over it.

The action bar groups:

- **Clipboard** — Copy / Cut / Paste. They act on the current selection if
  there is one, otherwise on the whole image. Copy and paste work between
  any two images in the session and keep the palette indices intact, so a
  tile copied from one asset still looks right in another even if the colors
  differ.
- **History** — Undo / Redo (also `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`).
- **Mirror** — horizontal / vertical flip.
- **Rotate / Move** — rotate 90°, or shift the image one pixel in any
  direction. Pixels shifted off the canvas are kept in an off-canvas buffer,
  so shifting back brings them back instead of losing them.
- **PNG file** — Import PNG… (load an image file: it is scaled to the image
  size and every pixel is snapped to the nearest palette color) and Export
  PNG (download the current image at native resolution). For SpritePad
  `.spd` files use the file explorer: opening a `.spd` shows the SpritePad
  viewer with its own `.bin`/source export buttons.
- **C64 sprite** (only for 24×21 sprite assets) — switch the decode mode
  between **Hi-res** (24×21, 1bpp) and **Multicolor** (12×21 double-width
  pixels, 2bpp; same 64 bytes, re-interpreted), **Copy bytes** (the 64 sprite
  bytes as a `.byte` block), **Insert at cursor** (writes the `.byte` block
  into the source file at the cursor), and a **load address** field that
  shows the sprite pointer value (`addr/64`) with warnings if the address is
  not 64-byte aligned or crosses a 16K VIC bank boundary, plus **Copy ptr**.

The thumbnail navigator is a **vertical, scrollable, collapsible accordion**
on the right of the canvas (toggle with the ▾ button), so it never eats the
drawing area. Every asset file's header row carries the "↗ lines" link that
jumps to the asset in the source. Below the canvas a **status bar** shows the
human-readable asset info for the currently selected image —
`sprite 2/4 · 12×21 logical → 24×21 px (aspect 2:1) · multicolor, 2bpp
double-width px · 64 B/sprite` — and updates when you pick another sprite or
switch decode mode. Thumbnails, editor canvas and emuscreen all use the same
`aspect` from the asset header (thumbnails set both width and height), so
proportions stay consistent: for C64 multicolor sprites `aspect:2` makes each
logical pixel double-width, exactly like the VIC does on screen (24×21
physical pixels).

### Editing palettes

Palettes are edited one color at a time. The palette appears as a small
table; click any cell to open a color picker. Small, indexed palettes show
a grid of swatches to choose from — hover over one to see its value and
hex color. Larger, direct-color palettes get color sliders instead. As you
change a color, the source code is updated right away.

If more than one palette in your project matches the image's color count,
a dropdown appears under the thumbnails.
Select a palette to preview it with your image.

### Viewing tilemaps

C64 CharPad map assets (`map:"charpad"`) are shown as view-only maps.
See [Asset Headers](asset-headers.md) for the header fields.

### Undo and redo

Use `Ctrl/Cmd+Z` to undo and `Ctrl/Cmd+Shift+Z` to redo your edits, or the
undo/redo buttons in the editor toolbar. Each stroke (a drag, a fill, a
transform, a paste) is one history step. The history starts fresh each time
you open the Asset Editor, so undo only affects the changes you've made in
this session.

### SpritePad files

Opening a `.spd` (SpritePad / SpritePad Pro, format v1-v5 and the legacy free
format) project file shows the **SpritePad viewer** instead of a hex dump:
every sprite rendered with its own color and hires/multicolor mode, the
shared background/multicolor colors, and the animation list. From its toolbar
you can download the raw `.bin` (63 data bytes per sprite), download
assembler/C source (64tass, ca65, DASM, ACME, XA, CC65/SDCC) with one label
per sprite, or save both into the workspace and add a `//#resource` line to
the main file.
