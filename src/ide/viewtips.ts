export interface ViewTip {
  title: string;
  summary: string;
  topic: string;
}

// Short, practical hints; the linked Help page carries the full explanation.
const TOOL_TIPS: { [id: string]: ViewTip } = {
  '#disasm': { title: 'Disassembly', summary: 'Follow machine instructions around the program counter.', topic: 'disasm' },
  '#memory': { title: 'Memory Browser', summary: 'Inspect CPU memory in hexadecimal.', topic: 'memory' },
  '#memmap': { title: 'Memory Map', summary: 'See where code, data and symbols live in memory.', topic: 'memmap' },
  '#vram': { title: 'VRAM Browser', summary: 'Inspect the video memory exposed by the emulator.', topic: 'index' },
  '#memprobe': { title: 'Memory Probe', summary: 'See which memory addresses are read and written.', topic: 'memprobe' },
  '#crtprobe': { title: 'CRT Probe', summary: 'See CPU activity at each position of the screen raster.', topic: 'crtprobe' },
  '#probelog': { title: 'Probe Log', summary: 'Trace CPU, memory and I/O events over a frame.', topic: 'probelog' },
  '#scanlineio': { title: 'Scanline I/O', summary: 'Inspect I/O activity by screen scanline.', topic: 'scanlineio' },
  '#symbols': { title: 'Symbol Profiler', summary: 'Compare memory activity for program symbols.', topic: 'symbols' },
  '#callgraph': { title: 'Call Graph', summary: 'Explore function calls and their CPU time.', topic: 'callgraph' },
  '#debugtree': { title: 'Debug Tree', summary: 'Inspect the emulator state as a tree.', topic: 'debugtree' },
  // [c64lp] Wave 2B learning panels suite — decoded machine state, one view per
  // module, nested in the Probes menu (the raw event traces/profilers above are
  // the undecoded counterparts)
  '#c64state': { title: 'C64 Internal State', summary: 'The machine\'s own debug state by category — CPU registers, zero page, stack, PLA banking, CIA, VIC, SID — live, as a proper panel instead of the raw debug-info blob.', topic: 'debugtree' },
  '#c64mem': { title: 'C64 Memory & Banking', summary: 'What the CPU sees vs what the VIC-II sees right now: $01 banking map, VIC bank, screen/charset/bitmap/sprite addresses, with warnings (e.g. charset in CHAR ROM).', topic: 'memmap' },
  '#c64raster': { title: 'C64 Raster & Timing', summary: 'Where we are inside the PAL frame: current raster line/cycle, compare line, IRQ and bad-line markers per frame; PAL 312 lines x 63 cycles.', topic: 'probelog' },
  '#c64sprites': { title: 'C64 Sprites', summary: 'The 8 sprites as the VIC sees them: position (incl. X bit 9), color, multicolor, expansion, priority, data address, rendered previews and $D01E/$D01F collisions.', topic: 'memprobe' },
  '#c64screen': { title: 'C64 Screen / Charset / Bitmap', summary: 'The decoded background graphics: graphics mode from $D011/$D016, rendered screen canvas, charset and color RAM, click a cell for its addresses.', topic: 'memmap' },
  '#c64sid': { title: 'C64 SID', summary: 'What is playing: 3 voices with frequency in Hz and nearest note, waveform, gate, ADSR, filter/volume, and the last frame\'s SID writes with source PC links.', topic: 'probelog' },
  '#c64cia': { title: 'C64 CIA & Interrupts', summary: 'Who raised the interrupt and where it goes: CIA1/CIA2 timers and ICR, IRQ/NMI/BRK vectors, per-frame IRQ lines, and the "IRQ not acknowledged" warning.', topic: 'probelog' },
  '#c64watch': { title: 'C64 Watchpoints', summary: 'Stop when an address is read/written ("run until hit") or find the last access in the recording ("find last"), with the exact instruction parked.', topic: 'breakpoints' },
  '#breakpoints': { title: 'Breakpoints', summary: 'Add, enable and edit execution stops.', topic: 'breakpoints' },
  '#asseteditor': { title: 'Asset Editor', summary: 'Edit graphics and palettes described in your source.', topic: 'asseteditor' },
  '#artifacts': { title: 'Build Artifacts', summary: 'Inspect generated .prg, .d64 BAM/directory, debug symbols and download outputs.', topic: 'toolchains' },
  '#reference': { title: 'C64 Reference', summary: 'Browse 6502 opcodes, assembler directives, VIC-II/SID/CIA registers, KERNAL routines, colors and PETSCII.', topic: 'index' },
  '#help': { title: 'Wiki & Docs', summary: 'Browse the IDE manual and Commodore 64 development guides in the right pane.', topic: 'index' },
};

export function viewTip(id: string, mainPath?: string, isBinary = false): ViewTip {
  if (TOOL_TIPS[id]) return TOOL_TIPS[id];
  if (id?.startsWith('#help/')) return TOOL_TIPS['#help'];
  if (id?.startsWith('#reference/')) return TOOL_TIPS['#reference'];
  if (id?.startsWith('#headerview/')) {
    return { title: 'Toolchain header', summary: 'Read-only header supplied by the selected toolchain.', topic: 'editor' };
  }
  if (id?.endsWith('.lst')) {
    return { title: 'Build listing', summary: 'Inspect generated assembly and its source locations.', topic: 'editor' };
  }
  if (isBinary) return { title: 'Binary file', summary: 'Inspect the bytes of this project file.', topic: 'editor' };
  if (id === mainPath) return { title: 'Main source', summary: 'Edit the main file; changes are saved in the current workspace.', topic: 'editor' };
  return { title: 'Project file', summary: 'Open and edit a file loaded in the current project.', topic: 'editor' };
}
