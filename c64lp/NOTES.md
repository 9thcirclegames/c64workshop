# c64lp — NOTES (Wave 2B working notes)

Gaps found while building the panels, and the changes proposed to close them.
Per the 2B.0 rule, chips library internals (`chips/chips/*.h`) are not modified;
the WASM glue (`chips/wasm/c64.c`) is this project's own code and may be extended.

## Gaps

1. **VIC view of memory — resolved without touching the WASM glue.** The VIC
   fetches RAM everywhere except the CHAR ROM windows ($1000-$1FFF, $9000-$9FFF);
   those bytes are readable from TS through `machine.biosarr` (offset 0x2000,
   see `chips/wasm/c64.c` desc and `BaseWASMMachine.allocateBIOS`). So
   `C64StateProvider.readMemory(addr, 'vic')` serves the VIC view from
   `saveState().ram` + `biosarr`; no `machine_vic_read` export needed.
2. **Probe events reach JS only per frame, not per tick.** `copyProbeData()`
   (`src/common/wasmplatform.ts:218`) copies the WASM probe buffer after
   `advanceFrame` returns, so a JS trap cannot see individual bus events during
   a run. Consequence for 2B.7: "stop when this address is written" is
   implemented post-hoc (scan the frame's probe buffer, then `History.seek` to
   the exact step), and `findLast` already covers "find the last write".
   A live per-tick watchpoint would need a hook inside the WASM tick loop.
3. **Probe buffer is capped and truncates silently.** `PROBE_BUFFER_MAX`
   (500k entries, `chips/wasm/probe.h`) — a frame is ~19.6k ticks with up to a
   few events each, so it fits, but a pathological frame would drop the tail
   without a flag. Also, once allocated, `logProbe` keeps writing (capped) on
   every tick even with no probe connected; panels must disconnect the probe
   when closed (`EmuCore.connectProbe(null)`).
4. **VIC internals (badline, sprite DMA, raster counter rc) live at struct
   offsets** in `m6569_t` (`chips/chips/m6569.h`), reachable via
   `getDebugStateOffset(3)` but not at stable named offsets from TS. 2B.0
   therefore marks them `source: 'unavailable'`; 2B.2 derives bad lines from
   probe `DMA_READ` events instead of struct offsets.
5. **No cartridge lines.** `chips/systems/c64.h` has no EXROM/GAME handling
   (only `c64_quickload`), so the 2B.1 memory map is $01-based only; cartridge
   ROM would show as RAM.
6. **Two C64 environments.** `c64` (Chips WASM: rewind, probe, raster, internals)
   vs `c64.vc64` (VirtualC64 iframe: bus peek/poke, CPU cycle counter -> derived
   raster position, native snapshots -> frame-granular rewind timeline; no bus
   probe, no chip internals / CPU registers — the WASM shim does not export them).
   `C64Capabilities` exposes the difference; panels degrade accordingly on vc64.

## Decisions

- i18n: `c64lp/i18n/` with `en` + `it` dictionaries, English fallback,
  `t(key, params)`; locale from `navigator.language`/`LANG`, overridable at
  runtime (the panels view has an EN/IT toggle).
- `snapshot(at)` seeks the core (the cursor *is* the machine position), and
  throws on non-rewindable cores; panels check `capabilities.rewind` first.
- Register explanations (`explain()`) are i18n strings shared with the tutor.
- Host abstraction: `C64StateProvider` takes a `C64CoreHost` (`c64lp/panels/host.ts`).
  `EmuCore` satisfies it structurally (CLI/DAP/headless get full rewind+probe);
  `platformHost()` adapts the web IDE's bare `platform`, which is frame-granular
  with no timeline — there the panels are live read-only views.
- UI wiring: `C64PanelsView` (`c64lp/panels/ui.ts`) registered as `#c64panels`
  in `src/ide/ui.ts` (toolbar button + `setCreateFunc`, both marked `// [c64lp]`),
  styles in `css/c64lp.css`. Refresh is rAF-driven through `provider.refresh()`,
  which is a no-op unless the timeline position moved (principle 5); the probe
  is attached only while the view is visible.

## Observed emulator behavior (matters for panel semantics)

- `EmuCore.write()` / `machine_mem_write` reach RAM only: the $01 CPU port and
  the I/O chips are handled inside the tick, so banking changes are tested via
  the pure functions (`cpuRegionsFromPort`, `vicBankFromCia2`), not via writes.
- Probe: one frame per `addLogBuffer` call, starting with `OP_FRAME`; the frame
  number is derived at delivery time (`now().frame - (step===0 ? 1 : 0)`).
  VIC register *reads* inside the VIC tick are not logged as bus reads; ack
  detection therefore relies on writes to $D019 and reads of the CIA ICRs.
- Probe cost: full decode of a frame is ~60-100k words — done once per frame
  and only while a probe-consuming panel is visible.

## Wave 3A foundation

- `c64lp/gfx.ts` is the shared render layer for 3A.1/3A.2 (and the 2B panels):
  live VIC state -> pixel buffers (0xRRGGBB). Re-exports the decoders from
  `panels/gfx.ts` and adds `renderTextScreen` (standard + ECM), `renderMcTextScreen`,
  `renderBitmapScreen`, `renderCharsetSheet`, `renderGlyph`, `renderSpritePixels`,
  `renderScreen` dispatch. Palette from `src/common/c64reference.ts`.
  Note: ECM repurposes screen-code bits 6-7 as the bg-color selector (64 glyphs);
  standard and multicolor text use the full 8-bit code.

## UX decisions (from hands-on testing)

- **Language applies live, no reload.** Root cause found: the served
  `gen/ui.js` bundle was stale (pre-`onLocaleChange`); rebuilt with
  `node scripts/build.mjs ui`. The chain is now Settings dialog →
  `saveSettings` + `applySettingsToAll` → `setLocale` → `onLocaleChange` →
  every open panel re-renders. Single option `settings.language`, no per-panel
  toggle.
- **Overlay alignment fixed.** The old map ignored the VIC visible window.
  Correct geometry (from `chips/m6569.h` + `systems/c64.h`): canvas x =
  (h_count − vis_x0=8) × 8, canvas y = v_count − vis_y0=24; sprite left edge
  at xpos + 40 px (`h_first = xpos/8 + 13`, sub-tick offset `xpos & 7`).
  In `c64lp/panels/overlay.ts`, unit-tested.
- **Overlay toggle moved to the emulator control bar** (`#emucontrols` button,
  `platform.c64lpOverlayOn` + context flag), not in the panel header.
- **Sidebar collapse:** `#sidebar_collapse` button in the Explorer header,
  toggles `body.sidebar-collapsed`.
- **`#mem_info` moved under the emulator screen** (inside the emulator column
  in index.html, `position: static`), no more floating div bottom-right.
- **Learning panels disaggregated into the Probes menu**: `#c64mem`,
  `#c64raster`, `#c64sprites`, `#c64screen`, `#c64sid`, `#c64cia`, `#c64watch`
  (one view per module, shared `C64PanelContext`), with strategic tooltips in
  `viewtips.ts`. The combined `#c64panels` window is gone. Screen/sprite views
  render real canvases via the shared `c64lp/gfx.ts` renderer; the raster view
  has a 312-line frame bar (IRQ/DMA/current markers).
- "Highlight current instruction" (the debug stop highlight in the
  editor/disassembly at the current PC) is not a settings toggle; it's the
  stopped-at line marker — described here so it's not mistaken for a setting.

## UX fixes (second hands-on pass)

- **mem_info styled like the rest** and kept as a tab under the emulator screen:
  monospace 11px, panel background, `pre-wrap`, links in theme color (was
  12pt green-on-dark with big padding and a drop shadow, floating fixed).
- **Links reliable:** click handling is delegated on the view root
  (`data-c64addr` / `data-c64pc`), so a re-render replacing nodes between
  mousedown and click can no longer eat the click.
- **One "Sonde" area:** a dedicated toolbar dropdown listing ALL sond views —
  stock probes (CRT/Memory/Scanline/Probe Log/Symbol/Call Graph) + the C64
  panels — instead of mixing them into the old Probes menu.
- **No surprise bars:** opening a C64 panel no longer force-enables the
  recorder (`_enableRecording` removed from the panel path), so the replay
  frame/step bars above the monitor and the debug-info tab don't pop up and
  persist; the user enables recording via the existing controls. Watchpoints
  show the capability warning when there's no recording.
- **Overlay toggle in the top toolbar** (`#toolbar`, `uitoolbar.add`,
  `#c64lp_overlay_toggle`), not in `#emucontrols` (which fades on blur and ate
  the click/focus). Hook `platform.c64lpOverlay` is registered eagerly, so the
  button works before any panel is opened; state lives on
  `platform.c64lpOverlayOn` + the shared `C64PanelContext.overlayOn`.
- **Perf:** the bus probe is attached only while a probe-consuming view
  (raster/SID/CIA/watch) is visible (`C64PanelContext.acquireProbe/releaseProbe`
  refcount), and `C64ProbeLog` decodes lazily — `addLogBuffer` only copies the
  raw words; decoding happens on `lastFrame` access. Render loop throttles to
  ~8/s while the machine runs, every step while paused. Remaining WASM-side
  cost (logProbe keeps writing into the capped 500k buffer after first use)
  needs an emscripten rebuild of `res/c64/c64.wasm` (no emcc in this env) —
  proposed `machine_set_probe_enabled` glue export, see gap list.
- **Stock probe views unified** with the panels via a shared `probeview` class
  (padding/font/background, pixelated canvases).
- Frame decode: one `addLogBuffer` = one full frame; `OP_FRAME` sits at the
  raster wrap, so absolute line numbers are derived from the scanline count
  before the marker.

## Content strategy decisions

1. **Single content source.** All user-facing strings of the learning surfaces
   (2B panels, warnings, `explain()`, hints) live only in `c64lp/i18n/{en,it}.ts`
   and are rendered through `t(key, params)`. `src/common/c64reference.ts`
   stays the data source for the (English) Reference view only — new content
   must not be duplicated there; if it ever needs translation, move the text
   into the dictionaries and let both consumers use `t()`.
2. **One language option for interface + content.** `settings.language`
   ('en' | 'it') is the only switch: persisted in localStorage, applied at boot
   (`c64lpSetLocale(loadSettings().language)` in ui.ts) and via
   `applySettingsToAll` → `setLocale`, which fires `onLocaleChange` so open
   panels re-render. There is deliberately no per-panel language toggle.
3. **Learning UX (progressive disclosure / guided mode) is parked.** The
   current panels show full tables at once; a guided, learner-shaped flow does
   not work well as-is and will be rethought as its own wave before building
   more on top of it.

## Resolved limits (follow-up)

- **Clickable addresses:** memory-map regions, VIC layout addresses and sprite
  data addresses in `#c64panels` open the `#memory` browser scrolled to the
  address (`projectWindows.createOrShow('#memory').scrollToAddress(...)`);
  screen cells open their screen-RAM address; PCs open the source line via
  `openLocationForPC`.
- **Frame overlay:** the panels view sets `platform.c64lpOverlay` (hook in
  `BasePlatform.updateVideoDebugger`, marked `// [c64lp]`); a checkbox in the
  panel header draws the current raster line/cycle and numbered sprite boxes
  (`c64lp/panels/overlay.ts`, same linear map as the emulator crosshair).
  Off = the callback returns immediately, zero cost per frame.
- Remaining known limit: on `c64.vc64` there is no bus probe and no chip
  internals / CPU registers (the WASM shim exports only peek/poke, the cycle
  counter, snapshots and sprite positions). Panels get registers via peek,
  raster from the cycle counter, and a frame-granular rewind from snapshots.

## Fixes after in-app testing

- **VirtualC64 D64 mount**: with the backend up, `/tools/c1541/rom` makes
  `checkHas1541ROM()` true, so disk-enabled examples took the D64 path and a
  failed `wasm_loadfile` mount threw, blocking every load. Now a failed mount
  falls back to direct PRG boot (`fallbackReason: 'mount_failed'`, notice in
  the output panel) — `res/vc64/runner.html`, `src/machine/vc64.ts`.
- **Rewind on Chips in the web IDE**: `platformHost` now takes the IDE's
  `StateRecorderImpl` (same timeline as the replay slider): `seek()` =
  `recorder.loadFrame(frame, step)`, `supportsRewind` when a recorder + loadState
  exist. Panels no longer show the "cannot rewind" warning on `c64`.
- **Sprite overlay geometry**: sprite X is in VIC pixels (8 per cycle) with a
  13-cycle (104 px) pipeline offset (`h_first = xpos/8 + 13` in m6569), so
  `spriteBox` maps `x = (sprX + 104) * canvasW / 504`; Y is 1:1 raster lines
  minus the 14-line top offset, as the crosshair. Test updated.
- **Language**: global `language: en|it` in EditorSettings, selector in the
  Settings modal (Editor tab, "Interface"), persisted in localStorage, applied
  at boot and via `applySettingsToAll` → `c64lp/i18n.setLocale`; panels re-render
  through `onLocaleChange`. Scope note: the Wave 2B panels and all c64lp strings
  are bilingual; the rest of the IDE chrome is still hardcoded English — a full
  string sweep is a separate pass.

## UX round 2 (after in-app testing)

- **Overlay geometry corrected** to the VIC's real visible-window mapping
  (`chips/systems/c64.h`: vis_x=64px → 8 cycles, vis_y=24, canvas 392x272 1:1,
  8 px/cycle; sprite left edge = sprX + 104 pipeline px − 64 = sprX + 40):
  `c64lp/panels/overlay.ts` now maps cycle→`(c−8)*8`, line→`L−24`,
  sprite→`(sprX+40, sprY−24, 24x21)`. (The pre-existing raster crosshair in
  `getRasterCanvasPosition` uses an approximate map; left untouched.)
- **Panel organization**: intro line + one learning hint per section
  (`hint.*` i18n keys), so each panel says what to look at.
- **No fake-screen block**: the 40x25 screen grid renders on the normal panel
  background (`.c64lp-screen` transparent, thin border); no z-index/position
  overlays anywhere in `css/c64lp.css` — the panel is a regular docked window.
- **Probes vs Learning separation**: dedicated `tools-group-c64` toolbar group
  with its own icon/tooltip; new help page `src/docs/c64panels.md` (linked from
  the button tooltip) with a table Probes (raw traces/profilers) vs C64 Panels
  (decoded state); "Highlight Executed Lines" stays under Probes as a profiler.
- Opening `#c64panels` auto-starts the recorder (`_enableRecording`) so the
  timeline/rewind the panels rely on exists; `platformHost.now()` uses the
  recorder counters while recording, else `platform.frameCount` (fixes frozen
  content/overlay when recording was off).

## UX round 3 (after in-app testing)

- **Single "Sonde" menu**: the old "Probes" dropdown was merged into one
  `tools-group-sonde` menu — stock 8bitworkshop probes, then the C64 learning
  panels, then the profiling actions (Analyze CPU Timing, Highlight Executed
  Lines). Button id kept as `probesMenuButton` so `syncNavigationState` still
  highlights it when any probe view is active. The menu is enabled also on
  `c64.vc64` (panels degrade via capabilities even without `startProbing`).
  "Highlight Executed Lines" = colors source lines by execution heat over
  recent frames via the probe (`SourceEditor.tracingEnabled`).
- **Overlay hook fixed**: the `c64lpOverlay` hook was being assigned inside
  the view-registration block, but `startPlatform()` (`ui.ts`) recreates the
  global `platform` *after* that block ran, so the hook landed on a stale
  platform object and never fired. Now the `C64PanelContext` is module-level
  (`getC64Ctx()`, lazy, bound to the *current* platform) and the hook is
  installed in `startPlatform()` immediately after `platform = new
  PLATFORMS[...]`, resetting `c64lpCtx` on platform switch. The toolbar toggle
  (`#c64lp_overlay_toggle`, top toolbar above the emuscreen) only flips
  `platform.c64lpOverlayOn`; `updateVideoDebugger` calls the hook every frame
  and the hook no-ops when off (zero cost).

## UX round 4 (after in-app testing)

- **Rewind restored**: the rewind timeline only exists while the StateRecorder
  is attached (`platform.setRecorder`, i.e. "recording"). Wave 2B panels used
  to auto-enable it; removing that made Chips C64 stop rewinding and the
  panels show their "cannot rewind" warning. Now `toggleToolView()` calls
  `_enableRecording()` when a sonde view is opened (stock probes via
  `PROBE_VIEW_IDS` or any `#c64*` panel) on platforms with `setRecorder`, so
  rewind/seek and the debug-info work out of the box again.
- **"Stato interno" sond panel** (`#c64state`, first entry in the Sonde menu):
  the machine's own debug categories (`getDebugCategories()` = CPU, ZPRAM,
  Stack, PLA, CIA, VIC, SID) rendered as a proper docked panel with clickable
  category tabs and styled `<pre>` output (`c64lp/panels/ui.ts` `C64StatePanel`,
  hooks `debugCategories/debugInfo/saveState` wired in `getC64Ctx()`), instead
  of the raw `mem_info` text blob. i18n keys `panel.state.title`, `hint.state`,
  `cap.state.off` (en/it); CSS `.c64lp-tabs/.c64lp-tab/.c64lp-debuginfo`.
  Test: `testc64view.ts` "internal-state view ..." (49 passing total).
- **Highlight Executed Lines** (answered to user): a profiler action, not a
  view — toggles `SourceEditor.tracingEnabled`; while on, the bus probe records
  executed PCs and the source editor tints lines by execution heat over recent
  frames, so hot paths are visible at a glance.

## UX round 5

- **mem_info suppressed on C64**: `showDebugInfo()` now returns early (and
  hides `#mem_info`) when `platform_id` starts with `c64`. The blob under the
  emulator screen read the exact same data as the Sonde panel —
  `platform.getDebugInfo(category, state)` with categories
  CPU/ZPRAM/Stack/PLA/CIA/VIC/SID from `src/machine/c64.ts` — so nothing is
  lost; the "Stato interno" panel (#c64state) shows it live instead. Other
  platforms keep the stock mem_info behavior.

## UX round 6 — dead-code cleanup (fork is C64-only)

- Verified `PLATFORMS` in this fork registers only `c64`, `c64.wasm`,
  `c64.vc64` (`src/platform/_index.ts`, `src/platform/c64.ts`), so the
  "other platforms keep stock mem_info" branch was dead. Removed it:
  `showDebugInfo()` now unconditionally does nothing (internal state lives in
  Sonde → "Stato interno" `#c64state`, same `getDebugInfo` data), the
  `#mem_info`/`#mem_info_msg` markup is gone from `index.html`, all
  `mem_info` CSS rules removed from `css/ui.css`, and `hideDebugInfo()` plus
  the now-unused `lastDebugInfo`/`debugCategory` vars and the
  `highlightDifferences` import were cleaned out of `ui.ts`.

## urust toolchain — REMOVED

The urust (Rust subset for 6502 / rs8) wiring was removed entirely: the
compiler source (github.com/sehugg/urust) is not public and the binary was
never shipped, so the toolchain could not run here anyway. Removed: the
`urust` entry in `TOOL_META` + `URUST_*` helpers, `src/common/urustmods.ts`,
`scripts/urustmods.mjs` + the `gen-urustmods` npm script, worker glue
(`src/worker/tools/urust.ts`, `urustparse.ts`, workertools registration),
`.rs`→urust tool selection, rs8 fingerprint detection, the "rust" workspace
language + urust starter template, rs8 header-view listing hook
(`headerWindowForListing`/`headerWindowFor`), error-topic doc links
(`urustErrorDocURL` in IDE/CLI/extension), `.rs`→rust editor style in search,
the VS Code extension's rust-analyzer setup + `8bws-rust` grammar/language
(rustanalyzer.ts, rustsyntax.ts, package.json contributions, tmtokenize),
tests (testurust, testrustlang + rust cases in detect/toolselect/presetfilter/
sourcevars/steplines/listingfiles/listinglocation/workspacedialogs), docs
(toolchains.md, build-directives.md, debugtree.md, extension README/docs),
and the README compiler link. The generic wasm-existence check in
`toolchainProvidesTool()` stays (protects any tool whose binary is absent).

npm test: 1127 passing / 0 failing.

## Sprite editor improvements (paint tools + history + SpritePad .spd)

- **Paint tools** (`src/ide/painttools.ts`, pure + tested): pencil (existing),
  line, rectangle outline/filled, ellipse/circle, diamond, flood fill,
  eyedropper, rectangular select with region copy/cut/paste. Wired into
  `PixEditor` (`src/ide/pixeleditor.ts`): shape tools get a live
  snapshot-restore preview while dragging and commit as ONE history step on
  mouseup; art-bit columns are never touched by shapes/fill/selection.
- **History**: undo/redo buttons added to the pixel-editor toolbar (in addition
  to the global mod+z / mod+shift+z), wired via new optional
  `EditorContext.undo/redo` implemented by `AssetEditorView`
  (projectWindows.undoStep/redoStep).
- **SpritePad import**: `parseSpd` in `src/common/contract` rewritten to the
  full v1-v5 + legacy layout (cross-checked vs vs64 rclib + real files):
  v1 9-byte header, v2 16-byte (u16 counts + tile dims), v3 u8 counts-1,
  v4/v5 + overlay distances, per-sprite flags byte (color/mc/2X/2Y/overlay),
  best-effort animation trailer. Tests per version + real fixtures
  (test/fixtures/spd: pacman, Io, Armalyte, Antiriad).
- **c64lp/spd.ts**: sprite->RGBA pixels via the shared 2B.3 `decodeSprite`,
  `.bin` export (63B/sprite), assembler/C export (64tass/ca65/dasm/acme/xa/
  cc65) with per-sprite labels + combined 64B blocks. Tested (testc64spd).
- **IDE**: opening a `.spd` project file shows `SpdView`
  (`src/ide/views/spdview.ts`): header info + color swatches, sprite grid
  rendered with per-sprite color/mode, animation list (click to highlight
  frames), export .bin / source (syntax+label), "Save into project" writes
  .bin + source and adds `//#resource "<name>.bin"` to the main file.

npm test: 1142 passing / 0 failing.

## Sprite editor toolbar: labeled groups, no canvas overlap, import/export buttons

- `Toolbar.label()` (src/ide/toolbar.ts) adds a small text label inside a
  button group; the pixel-editor toolbar now reads Tools | Select | History |
  Transform | Image | File instead of one long row.
- Layout hardening (css/ui.css): `div.asset_editor > * { flex-shrink: 0 }` and
  the toolbar spans the full width (`align-self: stretch; width: 100%`), so
  when the bar wraps on a narrow window its rows can never be squeezed or
  painted over the drawing canvas. `div.asset_editor`/`div.asset_dual` got
  `min-width: 0`/`max-width: 100%` so the column shrinks with the window.
- New **File** group in the pixel editor with visible buttons (previously only
  reachable indirectly): Import image (PNG file picker; scaled nearest-neighbor
  to the image size, each pixel snapped to the nearest palette color, art-bit
  columns untouched, committed as one history step) and Export PNG (native
  resolution, real palette colors, named image_NN.png per thumbnail).
  file-saver is lazy-required so Node tests importing pixeleditor don't crash.

## Sprite editor rework: tool strip, dedup clipboard, off-canvas buffer, C64 extras

- Layout (Photoshop-like): vertical icon-only tool strip on the left of the
  canvas (`.pix_tools`), horizontal action bar on top with labeled groups of
  icon+text buttons (`.pix_topbar`, new `Toolbar.addLabeled()`), palette below
  the canvas (`.pix_canvascol`). Wrapped action-bar rows can no longer overlap
  the canvas (children flex-shrink:0, topbar full width).
- Icons: all pixel-editor toolbar icons mapped to lucide glyphs in icons.ts
  (Slash/Square/Circle/Diamond/PaintBucket/Pipette/Scan/Scissors/Import/Upload,
  RotateCw, FlipHorizontal2/Vertical2 for mirror H/V); rect-fill icon filled
  via CSS. Mirror buttons are labeled H/V.
- Clipboard dedup: single Clipboard group (Copy/Cut/Paste) that acts on the
  selection if present, else on the whole image (copySmart/cutSmart/pasteSmart).
- Off-canvas buffer: `translate()` now stores pixels pushed off the canvas in
  the offscreen map keyed by off-canvas position, so shifting back restores
  them (previously they were lost).
- Thumbnail inventory capped (`.asset_gridwrap`: max-width 42%, max-height
  65vh, scrollable) so it doesn't eat the canvas area.
- C64 sprite group (only when fmt is 24x21 1bpp or 12x21 2bpp — same 64-byte
  layout): Hi-res/Multicolor decode toggle (`CharmapEditor.setSpriteMode`
  swaps Mapper.fmt + Palettizer.ncolors and rebuilds), Copy bytes / Insert at
  cursor (`.byte` block into the owning source file via the node chain's
  ProjectWindows — no ui.ts import, keeps Node tests safe), load-address field
  computing the sprite pointer (addr>>6) with 64-alignment and 16K VIC-bank
  crossing warnings + Copy ptr.
- Import/Export PNG buttons explicitly labeled "PNG file" group, scoped vs.
  the .spd import/export in the SpritePad file view (file explorer).

## Toolbar compaction + mirror icon fix (follow-up)

- Mirror H/V icons were swapped: lucide names flippers by axis, so
  FlipVertical2 draws the left/right arrows (horizontal mirror) and
  FlipHorizontal2 the up/down ones. Mappings swapped in icons.ts.
- Action bar compacted: Mirror + Rotate/Move merged into one "Transform"
  group, "Load addr" moved inside the "C64 sprite" group -> 5 groups total
  (Clipboard, History, Transform, PNG file, C64 sprite), smaller paddings.
- Inventory is now a horizontal filmstrip ABOVE the editor
  (.asset_dual_col: column layout, .asset_grid flex-wrap, <br> hidden,
  max-height 18vh, scrollable), so the editor gets the full window width and
  the action bar packs into ~2 rows instead of one row per group.

## Toolbar: group labels removed (tooltips only)

- The static text labels in the pixel-editor action bar made it span one row
  per group; removed all bar.label() calls (Toolbar.label() deleted too).
  Group names live in the buttons' title tooltips; the action bar now packs
  into 1-2 rows. The sprite-pointer result next to the load-address input
  keeps a small inline readout (.pix_ptr).

## Action bar: icon-only buttons

- Removed also the per-button text captions (addLabeled deleted): the pixel
  editor action bar is now icon-only like the tool strip; command names and
  details live in the title tooltips. Distinct icons per action to avoid
  ambiguity: Undo2/Redo2 (glyphicon-undo/redo), FileCode2 for "copy bytes",
  LogIn for "insert at cursor", Tag for "copy ptr", outline vs filled Square
  for Hi-res vs Multicolor mode. The load-address input + ptr readout stay.

## Sprite editor: status bar under canvas, header cleanup, aspect coherence

- The raw asset header JSON ("↗ 20-57 /*{w:12,...}*/") no longer sits above
  the inventory; asset blocks keep only the ↗ lines jump-to-source link.
- New status bar under the canvas (.pix_status, PixEditor.updateStatus):
  "sprite i/N · WxH logical -> physW×H px (aspect a:1) · hi-res/multicolor ·
  N B/sprite · ↗ source lines x-y" (link jumps to source). Updates on sprite
  selection and on mode switch (setSpriteMode rebuilds the editor).
- aspect verified: header parse keeps aspect, editor canvas math gives
  24x21 physical for w:12 aspect:2 (checked by replicating the computation);
  thumbnails (ImageChooser) now apply the same aspect, so filmstrip, editor
  canvas and emuscreen agree.

## Sprite editor follow-ups: aspect coherence, single jump link, right-side thumbnail accordion

- Thumbnails were stretched by aspect in width only (height stayed auto ->
  12:21 backing ratio); now height is set explicitly (h*cscale), so thumbs
  are 24:21 physical like the editor canvas (384x336 for w:12 aspect:2) and
  the emuscreen (VIC doubles multicolor pixels -> 24x21 screen px).
- Jump-to-source "↗ lines" link now lives only in the asset FILE header row
  (next to the file name); removed from the editor status bar and from a
  separate snippet row. Raw header JSON no longer shown above the editor.
- Thumbnail navigator is a vertical scrollable collapsible accordion on the
  RIGHT of the canvas (.asset_gridwrap order:2, max-height 75vh, column flex,
  ▾/▸ toggle button), not a horizontal filmstrip above the fold.
- Status bar under the canvas keeps: sprite i/N, logical->physical size with
  aspect, decode mode, B/sprite.

## Editor canvas matches emuscreen aspect (physical backing); accordion inside the panel

- Viewer got aspectX: the canvas BACKING store is physically aspectX times
  wider (24x21 for a 12x21 multicolor sprite) and blit() expands each logical
  pixel to aspectX SQUARE physical pixels via a temp canvas + drawImage
  (no smoothing). Editor canvas and thumbnails now render square pixels like
  the VIC on the emuscreen, instead of CSS-stretching a 12-wide backing (which
  gave 2:1 fat pixels). Mouse coords still map via logical displayWidth.
- Thumbnail accordion moved INSIDE the gray editor panel: .asset_gridwrap is a
  child of .asset_editor, detached/re-attached by makeEditable() into pix_body
  as the right column (order:3, width 64px, max-height 70vh, scrollable,
  ▾/▸ collapse toggle). pix_body is nowrap so it never wraps below the fold.

## Fix: canvas/accordion disappeared after moving gridwrap inside aeditor

- Root cause: .asset_gridwrap was created INSIDE the (hidden) .asset_editor,
  so before the first thumbnail click both thumbs and editor were invisible,
  and on later clicks aeditor.children('.asset_gridwrap') no longer matched
  (it had been moved into .pix_body), so aeditor.empty() wiped the accordion.
- Fix: gridwrap is created in .asset_dual (visible pre-click); makeEditable
  detaches CharmapEditor.thumbsEl (wherever it currently lives) and re-appends
  it into .pix_body as the right-hand accordion. Verified with a jsdom smoke
  test: pre-click thumbs visible, post-click pix_body = tools|canvascol|gridwrap,
  editor canvas 24x21 backing / 384x336 CSS, accordion survives repeated clicks.
- CSS: base .asset_gridwrap = compact wrapping strip; .pix_body .asset_gridwrap
  = vertical scrollable accordion (width 64px, max-height 70vh, column flex).

## Stable sprite-editor layout: panel always visible, vertical accordion from the start, C64 buttons in the palette row, responsive canvas

- CharmapEditor.updateRight now builds the gray panel ONCE and keeps it
  visible: pix_topbar | pix_body(pix_tools | pix_canvascol(placeholder) |
  asset_gridwrap). The thumbnail accordion is vertical inside pix_body from
  the start (right of the canvas area). makeEditable only fills canvascol
  (canvas+palette row+status) and rebuilds the toolbar buttons.
- The "technical" C64 sprite buttons (Hi-res/Multicolor, Copy bytes, Insert at
  cursor, load addr + ptr, Copy ptr) moved from the top action bar into the
  palette row under the canvas (.pix_palrow), so the top bar has only
  Clipboard/History/Transform/PNG and never wraps onto many rows.
- Canvas is responsive like the emuscreen: style width = preferred size,
  max-width:100%, height:auto -> when the panel narrows the sprite zooms out
  (pixels get smaller) instead of overflowing. Backing store is physical
  (24x21), so the ratio stays correct at any zoom.
- Verified with jsdom smoke test: pre-click panel visible with placeholder +
  4 thumbs in accordion; post-click canvas 24x21/384px; palrow has swatches +
  C64 toolbar; status bar updates per sprite; stable across repeated clicks.

## Off-canvas buffer rework: virtual plane with absolute coordinates

- translate() now treats the offscreen buffer as a virtual plane: existing
  offscreen pixels shift with the image (absolute coords), and canvas pixels
  pushed off are stored at their new absolute position. Verified by simulation:
  multiple consecutive shifts in any direction restore the original exactly
  (before, repeated shifts overwrote the single buffered row -> "first row
  copied onto the incoming row").
- rotate() now buffers source pixels whose forward-rotated position falls off
  the canvas, so they are kept in the buffer and read back via getPixel on the
  inverse rotation (best effort; on a non-square canvas 90deg rotation cannot
  be a perfect bijection, but undo history still restores exactly since each
  transform commits one step).
- offscreen changed from Map to a plain record ({ "x,y": value }) to match the
  bracket access used everywhere.

## Toolbar riorganizzata in aree tematiche (sx -> dx)

- Blocco **Editor** (tools-group-editors): solo i pulsanti editor sorgenti /
  sprite editor (altri editor in futuro).
- Nuova **sub-toolbar IDE** (tools-group-ide) dentro la barra: toggle numeri
  di riga, toggle colonna disassemblato/cicli (spostati dal vecchio gruppo
  code), + nuovi controlli indentazione: select larghezza indent (2/4/8 sp,
  `setTabSizeSetting`) e toggle spazi/tab (`toggleTabsToSpacesSetting`),
  entrambi in settings.ts e applicati a tutti gli editor via i compartment
  esistenti; syncNavigationState aggiorna anche questi controlli.
- Blocco **Debug** (tools-group-debug): disasm/mem/memmap/vram/breakpoints/
  debugtree + la dropdown **Sonde** spostata dentro questa pill.
- Blocco **Cerca** (tools-group-search): solo la lente (mod+shift+f),
  immediately left of the right-pane block (margin-left:auto of util).
- Blocco **right pane** (tools-group-util) invariato a fondo dx.
- La barra degli strumenti tematica (#tools_bar in .workspace-subheader) è ora una
  sub-bar DENTRO il body del workspace (#workspace, sopra #workspace_main), non più
  nello header top (#controls_top). CSS: flex:0 0 auto + border-bottom.
- Harness/IDE: paseo.json aggiunge lo script "dev" (make dev); nuovo vibe.json con
  la stessa mappa target make -> action; .vscode/tasks.json (tracciato via !.vscode/tasks.json
  in .gitignore) + task "🚀 up" con runOn:folderOpen in c64workshop.code-workspace per
  avviare lo stack all'apertura del workspace.
- Split toolbar: PRIMARIA (#tools_bar nello header #controls_top) = cambio vista
  (editors | debug+Sonde | lente cerca | right-pane emu/pannelli). SECONDARIA
  (#ide_tools_bar dentro #workspace sopra #workspace_main) = solo comandi interni
  all'editor: numeri di riga, gutter asm/cicli, indentazione (tab size + tabs/spaces).
- La toolbar secondaria (#ide_subheader/#ide_tools_bar) è contestuale: visibile
  solo quando il contenuto attivo è l'editor sorgente (isFileOrHeader in
  syncNavigationState); nascosta per sonde, sprite editor, disasm e altre viste.
- Coerenza visiva: UNA presentazione condivisa (.panel-subheader in theme.css) per
  le toolbar secondarie interne di TUTTI i pannelli: barra scura 39px, label
  uppercase, stessi pulsanti/pill/stati attivi. Ide bar (#ide_subheader), sprite
  editor (pix_topbar, flush in cima al pannello grigio, label "Sprite") e teste dei
  pannelli sonde (c64lp-head, flush in cima alla colonna, titolo come label + chip
  piattaforma + azioni pertinenti via hook toolbarActions/onToolbarAction con event
  delegation). Raster e Sprites espongono il toggle overlay (i18n panel.action.overlay),
  sincronizzato con platform.c64lpOverlayOn e col pulsante #c64lp_overlay_toggle
  (callback C64PanelContext.overlayToggle).
- La toolbar secondaria è UNO slot condiviso nel body (#ide_subheader con label
  #subheader_label + #ide_tools_bar + #panel_tools_bar), stessa posizione e
  stile per ogni pannello (modello = barra IDE). syncNavigationState sceglie il
  contenuto: editor sorgente -> controlli IDE; view PanelToolbarProvider
  (interfaccia in baseviews.ts) -> label + comandi pertinenti della view;
  qualsiasi altra vista tool (#disasm, #memory, ...) -> barra standard col
  titolo da viewTip(). Lo sprite editor NON ha più la toolbar nel canvas grigio:
  pixTopbar è un holder nascosto parcheggiato nel pannello e spostato nello slot
  dalla AssetEditorView (evento c64lp:panel-toolbar-dirty al cambio asset).
  I pannelli sonde implementano PanelToolbarProvider (buildPanelToolbar con
  listener diretti + sync stati in render; titolo = label, chip piattaforma,
  azioni pertinenti tipo toggle overlay).
- Fix toolbar sprite editor sparita: cureditnode è ridotto al nodo leftmost
  (Mapper) in setCurrentEditor, quindi buildPanelToolbar ora risale la catena
  .right fino al nodo editor (CharmapEditor) che possiede l'holder pixTopbar;
  updateRight, che ricrea l'holder a ogni rebuild del pannello, emette
  c64lp:panel-toolbar-dirty per far rifare lo refill dello slot.
