import { getAllOpcodes, getDirectivesForTool, OpcodeInfo } from "./lsp/knowledge6502";
import { getAllC64HardwareEntries, C64HardwareEntry } from "./lsp/c64memory";
import {
  C64_IO_COMMENTARIES,
  C64_KERNAL_API_DATA,
  C64_MEMORY_MAP_DATA,
  OPCODE_6502_REF,
  ReferenceCommentary,
} from "./c64refdata";

export type { ReferenceCommentary };

export interface ReferenceDetailField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface ReferenceTableRow {
  cells: string[];
  insertText?: string;
}

export interface ReferenceItem {
  id: string;
  sectionId: string;
  code: string;         // e.g. "LDA", "$D020", "$FFD2", "POKE", "0 ($00)"
  title: string;        // e.g. "VIC_BORDERCOLOR — Border Color"
  badge: string;        // e.g. "VIC-II", "6502", "KERNAL", "BASIC"
  subFilter?: string;   // optional sub-category key
  summary: string;
  insertText?: string;  // text inserted into the active editor on double-click
  fields?: ReferenceDetailField[];
  tableHeaders?: string[];
  tableRows?: ReferenceTableRow[];
  commentaries?: ReferenceCommentary[];
  snippet?: string;
  colorHex?: string;    // for color palette swatches
}

export interface ReferenceSubFilter {
  id: string;
  label: string;
}

export interface ReferenceSection {
  id: string;
  title: string;
  group: "CPU & Assembly" | "Hardware & Memory" | "ROM & BASIC" | "Video & Tables" | "Debugging";
  description: string;
  subFilterLabel?: string;
  subFilters?: ReferenceSubFilter[];
  items: ReferenceItem[];
}

export interface C64ColorSpec {
  index: number;
  hexCode: string;
  name: string;
  rgbHex: string;
  petsciiKey: string;
  petsciiCode: string;
  pairNote: string;
}

export const C64_COLOR_PALETTE: C64ColorSpec[] = [
  { index: 0,  hexCode: "$00", name: "Black",       rgbHex: "#000000", petsciiKey: "Ctrl+1", petsciiCode: "$90 (144)", pairNote: "Standard background color" },
  { index: 1,  hexCode: "$01", name: "White",       rgbHex: "#FFFFFF", petsciiKey: "Ctrl+2", petsciiCode: "$05 (5)",   pairNote: "High contrast foreground" },
  { index: 2,  hexCode: "$02", name: "Red",         rgbHex: "#813338", petsciiKey: "Ctrl+3", petsciiCode: "$1C (28)",  pairNote: "Pairs with Light Red (10)" },
  { index: 3,  hexCode: "$03", name: "Cyan",        rgbHex: "#75CEC8", petsciiKey: "Ctrl+4", petsciiCode: "$9F (159)", pairNote: "Complements Red / Orange" },
  { index: 4,  hexCode: "$04", name: "Purple",      rgbHex: "#8E3C97", petsciiKey: "Ctrl+5", petsciiCode: "$9C (156)", pairNote: "Mid-luminance accent" },
  { index: 5,  hexCode: "$05", name: "Green",       rgbHex: "#56AC4D", petsciiKey: "Ctrl+6", petsciiCode: "$1E (30)",  pairNote: "Pairs with Light Green (13)" },
  { index: 6,  hexCode: "$06", name: "Blue",        rgbHex: "#2E2C9B", petsciiKey: "Ctrl+7", petsciiCode: "$1F (31)",  pairNote: "Default C64 screen background" },
  { index: 7,  hexCode: "$07", name: "Yellow",      rgbHex: "#EDF171", petsciiKey: "Ctrl+8", petsciiCode: "$9E (158)", pairNote: "High luminance highlight" },
  { index: 8,  hexCode: "$08", name: "Orange",      rgbHex: "#8E5029", petsciiKey: "C=+1",   petsciiCode: "$81 (129)", pairNote: "Mid-dark warm tone" },
  { index: 9,  hexCode: "$09", name: "Brown",       rgbHex: "#553800", petsciiKey: "C=+2",   petsciiCode: "$95 (149)", pairNote: "Darkest chromatic shade" },
  { index: 10, hexCode: "$0A", name: "Light Red",   rgbHex: "#C46C71", petsciiKey: "C=+3",   petsciiCode: "$96 (150)", pairNote: "Highlight for Red (2)" },
  { index: 11, hexCode: "$0B", name: "Dark Grey",   rgbHex: "#4A4A4A", petsciiKey: "C=+4",   petsciiCode: "$97 (151)", pairNote: "Grey ramp 1/3 (darkest)" },
  { index: 12, hexCode: "$0C", name: "Medium Grey", rgbHex: "#7B7B7B", petsciiKey: "C=+5",   petsciiCode: "$98 (152)", pairNote: "Grey ramp 2/3 (neutral)" },
  { index: 13, hexCode: "$0D", name: "Light Green", rgbHex: "#A9FF9F", petsciiKey: "C=+6",   petsciiCode: "$99 (153)", pairNote: "Highlight for Green (5)" },
  { index: 14, hexCode: "$0E", name: "Light Blue",  rgbHex: "#706DEB", petsciiKey: "C=+7",   petsciiCode: "$9A (154)", pairNote: "Default C64 border & text color" },
  { index: 15, hexCode: "$0F", name: "Light Grey",  rgbHex: "#B2B2B2", petsciiKey: "C=+8",   petsciiCode: "$9B (155)", pairNote: "Grey ramp 3/3 (lightest)" },
];

const REGISTER_BITFIELDS: Record<number, { bits: string; name: string; desc: string }[]> = {
  0x0001: [
    { bits: "0", name: "LORAM", desc: "1 = BASIC ROM visible at $A000-$BFFF (if HIRAM=1); 0 = RAM" },
    { bits: "1", name: "HIRAM", desc: "1 = KERNAL ROM visible at $E000-$FFFF; 0 = RAM" },
    { bits: "2", name: "CHAREN", desc: "1 = I/O registers at $D000-$DFFF; 0 = Character ROM" },
  ],
  0xd011: [
    { bits: "0-2", name: "YSCROLL", desc: "Vertical smooth scroll offset in pixels (0-7, default 3)" },
    { bits: "3", name: "RSEL", desc: "Row select: 1 = 25 rows (200 px), 0 = 24 rows (192 px)" },
    { bits: "4", name: "DEN", desc: "Display Enable: 1 = screen on, 0 = blanked to border color" },
    { bits: "5", name: "BMM", desc: "Bitmap Mode: 1 = 320x200 / 160x200 bitmap, 0 = character mode" },
    { bits: "6", name: "ECM", desc: "Extended Background Color Mode (4 background colors, 64 chars)" },
    { bits: "7", name: "RST8", desc: "Bit 8 (MSB) of current raster line ($D012 holds bits 0-7)" },
  ],
  0xd015: [
    { bits: "0-7", name: "SPR0..SPR7", desc: "Individual visibility enable bit for Sprites 0 through 7" },
  ],
  0xd016: [
    { bits: "0-2", name: "XSCROLL", desc: "Horizontal smooth scroll offset in pixels (0-7)" },
    { bits: "3", name: "CSEL", desc: "Column select: 1 = 40 columns (320 px), 0 = 38 columns (304 px)" },
    { bits: "4", name: "MCM", desc: "Multicolor Mode: 1 = 4-color double-width pixels, 0 = hi-res" },
    { bits: "5", name: "RES", desc: "Reset bit (always set to 0 in normal operation)" },
  ],
  0xd018: [
    { bits: "1-3", name: "CB11-CB13", desc: "Character generator / bitmap base offset inside active 16 KB VIC bank (value * $0800)" },
    { bits: "4-7", name: "VM10-VM13", desc: "Screen Matrix RAM offset inside active 16 KB VIC bank (value * $0400)" },
  ],
  0xd019: [
    { bits: "0", name: "IRST", desc: "Raster compare interrupt latch (write 1 to acknowledge)" },
    { bits: "1", name: "IMBC", desc: "Sprite-to-background collision latch" },
    { bits: "2", name: "IMMC", desc: "Sprite-to-sprite collision latch" },
    { bits: "3", name: "ILP", desc: "Light pen trigger latch" },
    { bits: "7", name: "IRQ", desc: "1 when any enabled VIC-II interrupt is currently pulling /IRQ low" },
  ],
  0xd01a: [
    { bits: "0", name: "ERST", desc: "Enable Raster IRQ compare at line in $D012 + $D011.7" },
    { bits: "1", name: "EMBC", desc: "Enable Sprite-Background collision IRQ" },
    { bits: "2", name: "EMMC", desc: "Enable Sprite-Sprite collision IRQ" },
    { bits: "3", name: "ELP", desc: "Enable Light Pen IRQ" },
  ],
  0xd404: [
    { bits: "0", name: "GATE", desc: "1 = start Attack/Decay/Sustain phase; 0 = start Release phase" },
    { bits: "1", name: "SYNC", desc: "Hard-synchronize oscillator 1 with oscillator 3" },
    { bits: "2", name: "RING", desc: "Ring-modulate triangle waveform with oscillator 3" },
    { bits: "3", name: "TEST", desc: "Reset and lock oscillator phase while set to 1" },
    { bits: "4", name: "TRI", desc: "Triangle waveform select" },
    { bits: "5", name: "SAW", desc: "Sawtooth waveform select" },
    { bits: "6", name: "PULSE", desc: "Pulse waveform select (duty cycle in $D402-$D403)" },
    { bits: "7", name: "NOISE", desc: "Pseudo-random noise generator select" },
  ],
  0xd418: [
    { bits: "0-3", name: "VOL", desc: "Master output volume (0 = silent .. 15 = maximum)" },
    { bits: "4", name: "LP", desc: "Enable Low-Pass filter output" },
    { bits: "5", name: "BP", desc: "Enable Band-Pass filter output" },
    { bits: "6", name: "HP", desc: "Enable High-Pass filter output" },
    { bits: "7", name: "3OFF", desc: "Disconnect Voice 3 audio output (useful for modulation/random numbers)" },
  ],
  0xdc00: [
    { bits: "0-3", name: "JOY2_DIR", desc: "Joystick Port 2 directions (active low: 0=Up, 1=Down, 2=Left, 3=Right)" },
    { bits: "4", name: "JOY2_FIRE", desc: "Joystick Port 2 Fire button (active low: 0 = pressed)" },
    { bits: "0-7", name: "KEY_COL", desc: "Keyboard matrix column strobe output" },
  ],
  0xdd00: [
    { bits: "0-1", name: "VIC_BANK", desc: "VIC-II 16 KB bank select (inverted: %11=$0000, %10=$4000, %01=$8000, %00=$C000)" },
    { bits: "3-5", name: "IEC_OUT", desc: "Serial IEC bus ATN / CLK / DATA output lines" },
    { bits: "6-7", name: "IEC_IN", desc: "Serial IEC bus CLK / DATA input lines" },
  ],
};

function formatHex16(n: number): string {
  return "$" + n.toString(16).toUpperCase().padStart(4, "0");
}

function bitmaskForBitsSpec(bits: string): string {
  const m = String(bits || "").match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return "";
  const lo = parseInt(m[1], 10);
  const hi = m[2] != null ? parseInt(m[2], 10) : lo;
  if (lo < 0 || hi > 7 || lo > hi) return "";
  let mask = 0;
  for (let b = lo; b <= hi; b++) {
    mask |= 1 << b;
  }
  return "#%" + mask.toString(2).padStart(8, "0");
}

function buildOpcodeSection(): ReferenceSection {
  const opcodes: OpcodeInfo[] = getAllOpcodes(true);
  const items: ReferenceItem[] = opcodes.map((op) => {
    const isIllegal = Boolean(op.illegal);
    const meta = OPCODE_6502_REF[op.mnemonic.toUpperCase()];
    const modeRows = op.modes.length
      ? op.modes.map((m) => ({
          cells: [
            m.mode,
            (meta && meta.modeOpcodes[m.mode]) || "—",
            m.syntax,
            String(m.bytes),
            m.cycles,
          ],
          insertText: m.syntax.toLowerCase(),
        }))
      : (meta && meta.undocModes
          ? meta.undocModes.map((um) => ({
              cells: [um.mode, um.opcode, um.syntax, String(um.bytes), um.cycles],
              insertText: um.syntax.toLowerCase(),
            }))
          : undefined);
    const firstSyntax = op.modes.length > 0
      ? op.modes[0].syntax
      : (meta && meta.undocModes && meta.undocModes.length > 0 ? meta.undocModes[0].syntax : op.mnemonic);
    const isImpliedOnly = op.modes.length === 1 && op.modes[0].mode === "Implied";
    const defaultInsert = isImpliedOnly
      ? op.mnemonic.toLowerCase()
      : `${op.mnemonic.toLowerCase()} `;
    const fields: ReferenceDetailField[] = [
      { label: "Status Flags (NV-BDIZC)", value: meta ? `${meta.flagPattern} (${op.flags || "-"})` : (op.flags || "-"), mono: true },
      { label: "Operation", value: meta ? meta.operation : op.title, mono: true },
    ];
    const commentaries: ReferenceCommentary[] | undefined = meta && meta.manualNote
      ? [
          {
            sourceId: "mos",
            sourceName: isIllegal ? "mist64 / C64ref 6510" : "MOS MCS6500 Manual",
            citation: isIllegal ? "Michael Steil (pagetable.com/c64ref/6502)" : "MOS MCS6500 Programming Manual (1976)",
            body: meta.manualNote,
          },
        ]
      : undefined;

    return {
      id: `op:${op.mnemonic.toLowerCase()}`,
      sectionId: "opcodes-6502",
      code: op.mnemonic,
      title: op.title,
      badge: isIllegal ? "Undoc 6510" : "6502",
      subFilter: isIllegal ? "illegal" : "official",
      summary: op.summary,
      insertText: defaultInsert,
      fields,
      tableHeaders: modeRows && modeRows.length ? ["Addressing Mode", "Opcode", "Syntax", "Bytes", "Cycles"] : undefined,
      tableRows: modeRows,
      commentaries,
      snippet: firstSyntax,
    };
  });

  return {
    id: "opcodes-6502",
    title: "6502 & 6510 Opcodes",
    group: "CPU & Assembly",
    description: "MOS 6502/6510 instruction set with hex opcodes, operation formulas, status flags, cycle counts and MCS6500 manual notes.",
    subFilterLabel: "Instruction Set",
    subFilters: [
      { id: "all", label: `All Opcodes (${items.length})` },
      { id: "official", label: "Official 6502 (56)" },
      { id: "illegal", label: "Undocumented 6510 (21)" },
    ],
    items,
  };
}

function buildDirectivesSection(): ReferenceSection {
  const dialects: { id: string; label: string }[] = [
    { id: "64tass", label: "64tass" },
    { id: "ca65", label: "ca65 (cc65)" },
    { id: "acme", label: "ACME" },
    { id: "dasm", label: "DASM" },
    { id: "xa", label: "XA" },
  ];

  const items: ReferenceItem[] = [];
  for (const d of dialects) {
    const list = getDirectivesForTool(d.id);
    for (const dir of list) {
      items.push({
        id: `dir:${d.id}:${dir.name}`,
        sectionId: "asm-directives",
        code: dir.name,
        title: `${d.label} Directive`,
        badge: d.id,
        subFilter: d.id,
        summary: dir.summary,
        insertText: `${dir.name} `,
        fields: [
          { label: "Assembler", value: d.label },
          { label: "Syntax", value: dir.syntax || dir.name, mono: true },
        ],
        snippet: dir.name,
      });
    }
  }

  return {
    id: "asm-directives",
    title: "Assembler Directives",
    group: "CPU & Assembly",
    description: "Pseudo-ops, macros, segment directives and preprocessor commands across all C64 assemblers.",
    subFilterLabel: "Assembler Dialect",
    subFilters: [
      { id: "all", label: "All Dialects" },
      ...dialects,
    ],
    items,
  };
}

function buildMemoryMapSection(): ReferenceSection {
  const byAddrKey = new Map<string, ReferenceItem>();

  // 1. Populate full Zero Page, Stack, Work RAM, Vectors, RAM & ROM map from mist64/c64ref
  for (const row of C64_MEMORY_MAP_DATA) {
    const addrRange = row.endAddr != null
      ? `${formatHex16(row.addr)}-${formatHex16(row.endAddr)}`
      : formatHex16(row.addr);
    const decRange = row.endAddr != null
      ? `${row.addr}-${row.endAddr}`
      : `${row.addr}`;
    const bitfields = REGISTER_BITFIELDS[row.addr];
    const commentaries: ReferenceCommentary[] = [];

    if (row.staNote) {
      commentaries.push({
        sourceId: "sta",
        sourceName: "Joe Forster / STA",
        citation: "C64 Memory Map (sta.c64.org)",
        body: row.staNote,
      });
    }
    if (row.prgTitle) {
      commentaries.push({
        sourceId: "prg",
        sourceName: "Programmer's Reference Guide",
        citation: "C64 Programmer's Reference Guide (1982)",
        body: row.prgTitle,
      });
    }
    if (row.srcNote) {
      commentaries.push({
        sourceId: "src",
        sourceName: "MS BASIC / CBM KERNAL Source",
        citation: "Original M6502 BASIC & C64 KERNAL 901227-03",
        body: row.srcNote,
      });
    }
    if (row.mapc64Note) {
      commentaries.push({
        sourceId: "mapc64",
        sourceName: "Mapping the Commodore 64",
        citation: "Sheldon Leemon (COMPUTE! Books, 1984)",
        body: row.mapc64Note,
      });
    }
    if (row.jbNote) {
      commentaries.push({
        sourceId: "jb",
        sourceName: "Jim Butterfield",
        citation: "COMPUTE! Issue #29 (Oct 1982)",
        body: row.jbNote,
      });
    }

    const fields: ReferenceDetailField[] = [
      { label: "Address (Hex)", value: addrRange, mono: true },
      { label: "Address (Dec)", value: decRange, mono: true },
      { label: "Region", value: row.region },
    ];
    if (row.defaultVal) {
      fields.push({ label: "Default", value: row.defaultVal, mono: true });
    }

    byAddrKey.set(formatHex16(row.addr), {
      id: `mem:${formatHex16(row.addr)}`,
      sectionId: "memory-map",
      code: addrRange,
      title: `${row.symbol} — ${row.prgTitle}`,
      badge: row.region,
      subFilter: row.region,
      summary: row.staNote || row.prgTitle,
      insertText: formatHex16(row.addr),
      fields,
      tableHeaders: bitfields ? ["Bits", "Bit Name", "Function"] : undefined,
      tableRows: bitfields
        ? bitfields.map((b) => ({
            cells: [b.bits, b.name, b.desc],
            insertText: bitmaskForBitsSpec(b.bits) || formatHex16(row.addr),
          }))
        : undefined,
      commentaries: commentaries.length ? commentaries : undefined,
      snippet: `lda ${formatHex16(row.addr)} ; ${row.symbol}`,
    });
  }

  // 2. Merge VIC-II, SID, Color RAM, CIA 1, CIA 2 and KERNAL hardware entries + mist64/c64ref I/O commentaries
  const hwEntries: C64HardwareEntry[] = getAllC64HardwareEntries();
  for (const e of hwEntries) {
    const key = formatHex16(e.addr);
    const existing = byAddrKey.get(key);
    const ioMeta = C64_IO_COMMENTARIES[e.addr];
    const addrRange = e.endAddr != null
      ? `${formatHex16(e.addr)}-${formatHex16(e.endAddr)}`
      : formatHex16(e.addr);
    const decRange = e.endAddr != null
      ? `${e.addr}-${e.endAddr}`
      : `${e.addr}`;
    const bitfields = REGISTER_BITFIELDS[e.addr];

    if (existing) {
      // Preserve rich multi-source commentaries while keeping canonical symbolsearchable in title
      if (!existing.title.includes(e.name)) {
        existing.title = `${e.name} (${existing.title})`;
      }
      continue;
    }

    const commentaries: ReferenceCommentary[] = [];
    if (ioMeta?.prgNote) {
      commentaries.push({
        sourceId: "prg",
        sourceName: "Programmer's Reference Guide",
        citation: "C64 I/O Map (C64PRG10)",
        body: ioMeta.prgNote,
      });
    }
    if (ioMeta?.mapc64Note) {
      commentaries.push({
        sourceId: "mapc64",
        sourceName: "Mapping the Commodore 64",
        citation: "Sheldon Leemon (MAPC64)",
        body: ioMeta.mapc64Note,
      });
    }

    const fields: ReferenceDetailField[] = [
      { label: "Address (Hex)", value: addrRange, mono: true },
      { label: "Address (Dec)", value: decRange, mono: true },
      { label: "Subsystem", value: e.chip },
    ];
    if (ioMeta?.defaultVal) {
      fields.push({ label: "Default", value: ioMeta.defaultVal, mono: true });
    }

    byAddrKey.set(key, {
      id: `mem:${key}`,
      sectionId: "memory-map",
      code: addrRange,
      title: e.name,
      badge: e.chip,
      subFilter: e.chip,
      summary: ioMeta?.prgNote ? `${e.description} ${ioMeta.prgNote}` : e.description,
      insertText: key,
      fields,
      tableHeaders: bitfields ? ["Bits", "Bit Name", "Function"] : undefined,
      tableRows: bitfields
        ? bitfields.map((b) => ({
            cells: [b.bits, b.name, b.desc],
            insertText: bitmaskForBitsSpec(b.bits) || key,
          }))
        : undefined,
      commentaries: commentaries.length ? commentaries : undefined,
      snippet: `lda ${key} ; ${e.name}`,
    });
  }

  const items = Array.from(byAddrKey.values()).sort((a, b) => a.id.localeCompare(b.id));

  return {
    id: "memory-map",
    title: "C64 Memory Map & Registers",
    group: "Hardware & Memory",
    description: "Complete $0000-$FFFF C64 memory map with multi-source commentary (STA, PRG, MS/CBM Source, Mapping the C64, Jim Butterfield).",
    subFilterLabel: "Chip / Region",
    subFilters: [
      { id: "all", label: `All Regions (${items.length})` },
      { id: "CPU", label: "CPU Port ($0000-$0001)" },
      { id: "ZP", label: "Zero Page ($0002-$00FF)" },
      { id: "STACK", label: "Hardware Stack ($0100-$01FF)" },
      { id: "WORK", label: "OS & BASIC Work RAM ($0200-$02FF)" },
      { id: "VECTORS", label: "RAM Vectors & Tape Buffer ($0300-$03FF)" },
      { id: "RAM", label: "Screen, BASIC & Upper RAM ($0400-$CFFF)" },
      { id: "VIC-II", label: "VIC-II Video ($D000-$D02E)" },
      { id: "SID", label: "SID Audio ($D400-$D41C)" },
      { id: "COLOR", label: "Color RAM ($D800-$DBE7)" },
      { id: "CIA1", label: "CIA 1 I/O & IRQ ($DC00-$DC0F)" },
      { id: "CIA2", label: "CIA 2 Bank & NMI ($DD00-$DD0F)" },
      { id: "IO", label: "Expansion I/O 1 & 2 ($DE00-$DFFF)" },
      { id: "ROM", label: "BASIC & KERNAL ROM ($A000 / $E000)" },
      { id: "KERNAL", label: "KERNAL Jump Table ($FF81-$FFFF)" },
    ],
    items,
  };
}

function buildKernalSection(): ReferenceSection {
  return {
    id: "kernal-rom",
    title: "KERNAL ROM Routines",
    group: "ROM & BASIC",
    description: "All 39 standard C64 KERNAL API jump table entries ($FF81-$FFF3) with STA, PRG and Mapping the C64 commentaries.",
    subFilterLabel: "Routine Group",
    subFilters: [
      { id: "all", label: `All Routines (${C64_KERNAL_API_DATA.length})` },
      { id: "screen", label: "Screen & Keyboard" },
      { id: "io", label: "High-Level File I/O" },
      { id: "serial", label: "Low-Level IEC Serial Bus" },
      { id: "memory", label: "Memory & Vectors" },
      { id: "system", label: "System & Clocks" },
    ],
    items: C64_KERNAL_API_DATA.map((k) => {
      const commentaries: ReferenceCommentary[] = [
        {
          sourceId: "sta",
          sourceName: "Joe Forster / STA",
          citation: "C64 Standard KERNAL Functions",
          body: k.staSummary,
        },
      ];
      if (k.prgNote) {
        commentaries.push({
          sourceId: "prg",
          sourceName: "Programmer's Reference Guide",
          citation: "C64 Programmer's Reference Guide",
          body: k.prgNote,
        });
      }
      if (k.mapc64Note) {
        commentaries.push({
          sourceId: "mapc64",
          sourceName: "Mapping the Commodore 64",
          citation: "Sheldon Leemon (1984)",
          body: k.mapc64Note,
        });
      }

      const fields: ReferenceDetailField[] = [
        { label: "Jump Table", value: `${formatHex16(k.addr)} (SYS ${k.addr})`, mono: true },
        { label: "ROM Implementation", value: k.realAddr, mono: true },
        { label: "Input", value: k.input, mono: true },
        { label: "Output", value: k.output, mono: true },
        { label: "Registers Modified", value: k.regs, mono: true },
      ];
      if (k.prep) {
        fields.push({ label: "Prerequisites", value: k.prep, mono: true });
      }
      if (k.stack) {
        fields.push({ label: "Stack Usage", value: k.stack, mono: true });
      }

      const displayName = k.alias ? `${k.name} / ${k.alias}` : k.name;
      return {
        id: `kernal:${k.name.toLowerCase()}`,
        sectionId: "kernal-rom",
        code: `${formatHex16(k.addr)} ${k.name}`,
        title: `${displayName} (${k.addr})`,
        badge: k.catLabel,
        subFilter: k.cat,
        summary: k.staSummary,
        insertText: `jsr ${formatHex16(k.addr).toLowerCase()}`,
        fields,
        commentaries,
        snippet: k.example,
      };
    }),
  };
}

interface BasicSpec {
  keyword: string;
  token: string;
  cat: "mem" | "io" | "flow" | "fn";
  catLabel: string;
  syntax: string;
  summary: string;
  example: string;
}

const BASIC_SPECS: BasicSpec[] = [
  { keyword: "POKE",   token: "$97", cat: "mem",  catLabel: "Memory & Sys", syntax: "POKE address, value", summary: "Write an 8-bit value (0-255) to a 16-bit memory address (0-65535).", example: "10 POKE 53280,0: POKE 53281,0" },
  { keyword: "PEEK",   token: "$C2", cat: "mem",  catLabel: "Memory & Sys", syntax: "PEEK(address)", summary: "Read the 8-bit byte stored at a 16-bit memory address (0-65535).", example: "10 IF (PEEK(56320) AND 16)=0 THEN PRINT \"FIRE!\"" },
  { keyword: "SYS",    token: "$9E", cat: "mem",  catLabel: "Memory & Sys", syntax: "SYS address", summary: "Call a 6502 machine-language subroutine at the specified address.", example: "10 SYS 2064" },
  { keyword: "WAIT",   token: "$92", cat: "mem",  catLabel: "Memory & Sys", syntax: "WAIT address, mask [, invert]", summary: "Halt BASIC execution until ((PEEK(address) XOR invert) AND mask) is non-zero.", example: "10 WAIT 53266, 128" },
  { keyword: "PRINT",  token: "$99", cat: "io",   catLabel: "I/O & Screen", syntax: "PRINT [expr [; | , expr]...]", summary: "Output text, numbers or PETSCII control characters to the screen.", example: "10 PRINT CHR$(147);\"HELLO C64!\"" },
  { keyword: "GET",    token: "$A1", cat: "io",   catLabel: "I/O & Screen", syntax: "GET var$", summary: "Read a single keystroke from the keyboard buffer without waiting.", example: "10 GET A$: IF A$=\"\" THEN 10" },
  { keyword: "INPUT",  token: "$85", cat: "io",   catLabel: "I/O & Screen", syntax: "INPUT [\"prompt\";] var", summary: "Prompt the user and read a line of input from the keyboard.", example: "10 INPUT \"PLAYER NAME\"; N$" },
  { keyword: "LOAD",   token: "$93", cat: "io",   catLabel: "I/O & Screen", syntax: "LOAD \"filename\" [, device [, 1]]", summary: "Load a program from disk (device 8) or tape (device 1) into memory.", example: "LOAD \"*\",8,1" },
  { keyword: "SAVE",   token: "$94", cat: "io",   catLabel: "I/O & Screen", syntax: "SAVE \"filename\", device", summary: "Save the current BASIC program to disk or tape.", example: "SAVE \"GAME\",8" },
  { keyword: "OPEN",   token: "$9F", cat: "io",   catLabel: "I/O & Screen", syntax: "OPEN lfn, device [, sa [, \"name\"]]", summary: "Open a logical I/O channel to a disk drive, printer or RS-232 port.", example: "10 OPEN 15,8,15,\"I0:\": CLOSE 15" },
  { keyword: "FOR",    token: "$81", cat: "flow", catLabel: "Flow Control", syntax: "FOR var = start TO end [STEP s]", summary: "Start a counted loop closed by NEXT.", example: "10 FOR I=0 TO 39: POKE 1024+I,1: NEXT I" },
  { keyword: "IF",     token: "$8B", cat: "flow", catLabel: "Flow Control", syntax: "IF condition THEN statement | line", summary: "Evaluate a condition and branch or execute statements when non-zero.", example: "10 IF X>319 THEN X=0" },
  { keyword: "GOSUB",  token: "$8D", cat: "flow", catLabel: "Flow Control", syntax: "GOSUB line", summary: "Call a BASIC subroutine at the target line number; return with RETURN ($8E).", example: "10 GOSUB 1000" },
  { keyword: "DATA",   token: "$83", cat: "mem",  catLabel: "Memory & Sys", syntax: "DATA val1, val2, ...", summary: "Store constant values read sequentially via READ ($87) and reset via RESTORE ($8C).", example: "100 DATA 169,0,141,32,208,96" },
  { keyword: "CHR$",   token: "$C7", cat: "fn",   catLabel: "Functions",    syntax: "CHR$(code)", summary: "Return a 1-character string for the given PETSCII code (0-255).", example: "PRINT CHR$(147) : REM CLEAR SCREEN" },
  { keyword: "ASC",    token: "$C6", cat: "fn",   catLabel: "Functions",    syntax: "ASC(string$)", summary: "Return the numeric PETSCII code of the first character in string$.", example: "PRINT ASC(\"A\")" },
  { keyword: "RND",    token: "$BB", cat: "fn",   catLabel: "Functions",    syntax: "RND(seed)", summary: "Generate a floating-point random number in [0, 1). RND(0) reads hardware timers.", example: "10 C = INT(RND(1)*16)" },
];

function buildBasicSection(): ReferenceSection {
  return {
    id: "basic-v2",
    title: "C64 BASIC V2 Reference",
    group: "ROM & BASIC",
    description: "Essential Commodore BASIC V2 commands, functions and tokenized byte values ($80-$CB).",
    subFilterLabel: "Category",
    subFilters: [
      { id: "all", label: "All Keywords" },
      { id: "mem", label: "Memory & Machine" },
      { id: "io", label: "I/O & Disk" },
      { id: "flow", label: "Flow Control" },
      { id: "fn", label: "String & Math" },
    ],
    items: BASIC_SPECS.map((b) => ({
      id: `basic:${b.keyword.toLowerCase()}`,
      sectionId: "basic-v2",
      code: b.keyword,
      title: `${b.syntax} (Token ${b.token})`,
      badge: b.catLabel,
      subFilter: b.cat,
      summary: b.summary,
      insertText:
        b.keyword.endsWith("$") || b.keyword === "PEEK" || b.keyword === "ASC" || b.keyword === "RND"
          ? `${b.keyword}(`
          : `${b.keyword} `,
      fields: [
        { label: "Syntax", value: b.syntax, mono: true },
        { label: "BASIC Token", value: b.token, mono: true },
        { label: "Category", value: b.catLabel },
      ],
      snippet: b.example,
    })),
  };
}

function buildColorsSection(): ReferenceSection {
  return {
    id: "colors-vic2",
    title: "VIC-II 16-Color Palette",
    group: "Video & Tables",
    description: "Commodore 64 VIC-II 16-color palette with hex codes, PETSCII color control keys and register addresses.",
    items: C64_COLOR_PALETTE.map((c) => ({
      id: `color:${c.index}`,
      sectionId: "colors-vic2",
      code: `${String(c.index).padStart(2, " ")} (${c.hexCode})`,
      title: c.name,
      badge: c.rgbHex,
      summary: `${c.pairNote}. Set border via $D020 (POKE 53280,${c.index}), background via $D021 (POKE 53281,${c.index}), cursor color via $0286 (POKE 646,${c.index}).`,
      insertText: c.hexCode,
      colorHex: c.rgbHex,
      fields: [
        { label: "Color Index", value: `${c.index} (${c.hexCode})`, mono: true },
        { label: "Palette RGB", value: c.rgbHex, mono: true },
        { label: "Keyboard Shortcut", value: c.petsciiKey, mono: true },
        { label: "PETSCII Control Byte", value: c.petsciiCode, mono: true },
      ],
      snippet: `lda #${c.hexCode}     ; ${c.name}\nsta $d020   ; Border color\nsta $d021   ; Background color`,
    })),
  };
}

interface PetsciiSpec {
  code: string;
  insertText: string;
  title: string;
  cat: "control" | "color" | "ranges";
  badge: string;
  summary: string;
  snippet: string;
}

const PETSCII_SPECS: PetsciiSpec[] = [
  { code: "$03 (3)",   insertText: "$03", title: "STOP — Run/Stop Character", cat: "control", badge: "Control", summary: "PETSCII STOP control code (Mist64 control_codes_c64: STOP).", snippet: "lda #$03" },
  { code: "$08 / $09", insertText: "$08", title: "DIS_CASE_SWITCH / ENA_CASE_SWITCH", cat: "control", badge: "Charset", summary: "$08 (CHR$(8)) locks out Shift+C= character set switching (sets $0291=$80); $09 (CHR$(9)) re-enables Shift+C= switching ($0291=$00).", snippet: "lda #$08 ; Lock Shift+C=\njsr $ffd2" },
  { code: "$0D (13)",  insertText: "$0D", title: "RETURN — Carriage Return",  cat: "control", badge: "Control", summary: "Carriage return: outputs newline and resets RVS ($00C7) and quote mode ($00D4). ($8D / 141 is SHIFT_RETURN).", snippet: "lda #$0d\njsr $ffd2" },
  { code: "$0E (14)",  insertText: "$0E", title: "LOWER_CASE — Switch to Lower/Uppercase", cat: "control", badge: "Charset", summary: "Switch VIC-II character generator to lowercase + uppercase ROM ($D018 |= $02).", snippet: "lda #$0e\njsr $ffd2" },
  { code: "$8E (142)", insertText: "$8E", title: "UPPER_CASE — Switch to Uppercase/Graphics", cat: "control", badge: "Charset", summary: "Switch VIC-II character generator to default uppercase + PETSCII graphics ROM ($D018 &= ~$02).", snippet: "lda #$8e\njsr $ffd2" },
  { code: "$11 / $91", insertText: "$11", title: "CRSR_DOWN ($11) / CRSR_UP ($91)", cat: "control", badge: "Cursor", summary: "$11 (17) moves cursor down one line; $91 (145) moves cursor up one line.", snippet: "lda #$11 ; CRSR_DOWN\njsr $ffd2" },
  { code: "$1D / $9D", insertText: "$1D", title: "CRSR_RIGHT ($1D) / CRSR_LEFT ($9D)", cat: "control", badge: "Cursor", summary: "$1D (29) moves cursor right one column; $9D (157) moves cursor left one column.", snippet: "lda #$1d ; CRSR_RIGHT\njsr $ffd2" },
  { code: "$12 / $92", insertText: "$12", title: "RVS_ON ($12) / RVS_OFF ($92)", cat: "control", badge: "Video", summary: "$12 (18) enables reverse video ($00C7=$12, ORs screen codes with $80); $92 (146) disables reverse video.", snippet: "lda #$12 ; RVS_ON\njsr $ffd2" },
  { code: "$13 (19)",  insertText: "$13", title: "CRSR_HOME — Home Cursor",   cat: "control", badge: "Cursor",  summary: "Move cursor to top-left corner (row 0, col 0) without clearing the screen.", snippet: "lda #$13\njsr $ffd2" },
  { code: "$93 (147)", insertText: "$93", title: "CLEAR — Clear Screen & Home", cat: "control", badge: "Screen", summary: "Clear all 1000 bytes of Screen RAM ($0400-$07E7) to spaces ($20), initialize Color RAM and home cursor.", snippet: "lda #$93\njsr $ffd2" },
  { code: "$14 / $94", insertText: "$14", title: "DEL ($14 / 20) & INST ($94 / 148)", cat: "control", badge: "Control", summary: "$14 deletes character to the left of cursor; $94 inserts a space at cursor and increments INSRT ($00D8).", snippet: "lda #$14 ; DEL\njsr $ffd2" },
  { code: "$85-$8C",   insertText: "$85", title: "KEY_F1..KEY_F8 (133-140)",  cat: "control", badge: "F-Keys",  summary: "Function key PETSCII codes: $85=F1 (133), $86=F3 (134), $87=F5 (135), $88=F7 (136), $89=F2 (137), $8A=F4 (138), $8B=F6 (139), $8C=F8 (140).", snippet: "jsr $ffe4 ; GETIN\ncmp #$85  ; F1 pressed?\nbeq on_f1" },
  { code: "$05 / $1C / $1E / $1F / $90", insertText: "$05", title: "COL_WHITE..COL_BLACK (CTRL+1..8)", cat: "color", badge: "Colors", summary: "CTRL color codes: $90 (144) Black, $05 (5) White, $1C (28) Red, $9F (159) Cyan, $9C (156) Purple, $1E (30) Green, $1F (31) Blue, $9E (158) Yellow.", snippet: "lda #$05 ; COL_WHITE\njsr $ffd2" },
  { code: "$81 / $95-$9B", insertText: "$81", title: "COL_ORANGE..COL_LIGHT_GRAY (C=+1..8)", cat: "color", badge: "Colors", summary: "Commodore-key color codes: $81 (129) Orange, $95 (149) Brown, $96 (150) Light Red, $97 (151) Dark Gray, $98 (152) Medium Gray, $99 (153) Light Green, $9A (154) Light Blue, $9B (155) Light Gray.", snippet: "lda #$9a ; COL_LIGHT_BLUE\njsr $ffd2" },
  { code: "Screen Codes $00-$3F", insertText: "$0400", title: "Screen RAM Character Mapping ($0400)", cat: "ranges", badge: "Screen RAM", summary: "Screen RAM codes differ from PETSCII: $00='@', $01-$1A='A'-'Z' (PETSCII $41-$5A minus $40), $20=' ', $30-$39='0'-'9'. Add $80 for reverse video.", snippet: "lda #$01    ; Screen code 'A'\nsta $0400   ; Top-left cell" },
  { code: "Key Matrix $00-$40", insertText: "$00CB", title: "Keyboard Matrix Codes ($00CB SFDX / $00C5 LSTX)", cat: "ranges", badge: "Key Matrix", summary: "0=DEL, 1=RETURN, 2=CRSR→, 3=F7, 4=F1, 5=F3, 6=F5, 7=CRSR↓, 9=W, 10=A, 12=Z, 13=S, 14=E, 18=D, 60=SPACE ($3C), 63=RUN/STOP ($3F), 64=None ($40).", snippet: "lda $cb     ; SFDX current key matrix code\ncmp #60     ; 60 = SPACE BAR\nbeq fire" },
];

function buildPetsciiSection(): ReferenceSection {
  return {
    id: "petscii-codes",
    title: "PETSCII & Screen Codes",
    group: "Video & Tables",
    description: "PETSCII control characters, charset switches, color codes and Screen RAM ($0400) character mapping.",
    subFilterLabel: "Code Type",
    subFilters: [
      { id: "all", label: "All Codes" },
      { id: "control", label: "Cursor, Clear & Charset" },
      { id: "color", label: "Text Color Codes" },
      { id: "ranges", label: "Screen RAM Mapping" },
    ],
    items: PETSCII_SPECS.map((p, idx) => ({
      id: `petscii:${idx}`,
      sectionId: "petscii-codes",
      code: p.code,
      title: p.title,
      badge: p.badge,
      subFilter: p.cat,
      summary: p.summary,
      insertText: p.insertText,
      snippet: p.snippet,
    })),
  };
}

interface MonitorCmdSpec {
  cmd: string;
  title: string;
  cat: "exec" | "bp" | "mem";
  badge: string;
  summary: string;
}

const MONITOR_SPECS: MonitorCmdSpec[] = [
  { cmd: "F5 / F8",          title: "Pause / Resume Emulation", cat: "exec", badge: "IDE",   summary: "Toggle execution of the active C64 emulator (Chips or VirtualC64)." },
  { cmd: "F10 / F11",        title: "Step Over / Single Step",  cat: "exec", badge: "IDE",   summary: "Advance one 6502 instruction (F11 steps into JSR, F10 steps over JSR)." },
  { cmd: "g [addr]",         title: "Go / Continue Execution",  cat: "exec", badge: "Monitor", summary: "Resume CPU execution from current PC or jump to [addr]." },
  { cmd: "z / step",         title: "Single-Step Instruction",  cat: "exec", badge: "Monitor", summary: "Execute a single 6502 machine instruction and print registers." },
  { cmd: "n / next",         title: "Step Over Subroutine",     cat: "exec", badge: "Monitor", summary: "Execute JSR call to completion and stop at the return instruction." },
  { cmd: "break $XXXX",      title: "Set Execution Breakpoint", cat: "bp",   badge: "Break",   summary: "Halt the CPU when PC reaches $XXXX (or click the source editor gutter)." },
  { cmd: "watch $D020",      title: "Set Memory Watchpoint",    cat: "bp",   badge: "Watch",   summary: "Break when the target memory address or hardware register is read or written." },
  { cmd: "m $0400 $043F",    title: "Hex Memory Dump",          cat: "mem",  badge: "Memory",  summary: "Inspect hexadecimal and ASCII contents of a memory range." },
  { cmd: "d $0801",          title: "Disassemble Memory",       cat: "mem",  badge: "Memory",  summary: "Disassemble 6502 instructions starting at the given address." },
  { cmd: "r / ? vic / ? sid", title: "Inspect Chip Registers",  cat: "mem",  badge: "Chips",   summary: "Display CPU registers (A, X, Y, SP, PC, N V - B D I Z C) and VIC-II/SID/CIA state." },
];

function buildMonitorSection(): ReferenceSection {
  return {
    id: "monitor-commands",
    title: "Debugger & Monitor Commands",
    group: "Debugging",
    description: "IDE debugging shortcuts and VICE / VirtualC64 monitor commands for stepping, breakpoints and inspection.",
    subFilterLabel: "Command Area",
    subFilters: [
      { id: "all", label: "All Commands" },
      { id: "exec", label: "Execution & Stepping" },
      { id: "bp", label: "Breakpoints & Watchpoints" },
      { id: "mem", label: "Memory & Registers" },
    ],
    items: MONITOR_SPECS.map((m, idx) => ({
      id: `mon:${idx}`,
      sectionId: "monitor-commands",
      code: m.cmd,
      title: m.title,
      badge: m.badge,
      subFilter: m.cat,
      summary: m.summary,
    })),
  };
}

let cachedSections: ReferenceSection[] | null = null;

export function getReferenceSections(): ReferenceSection[] {
  if (!cachedSections) {
    cachedSections = [
      buildOpcodeSection(),
      buildDirectivesSection(),
      buildMemoryMapSection(),
      buildKernalSection(),
      buildBasicSection(),
      buildColorsSection(),
      buildPetsciiSection(),
      buildMonitorSection(),
    ];
  }
  return cachedSections;
}

export function resolveReferenceSectionId(raw?: string): string {
  const sections = getReferenceSections();
  if (!raw) return "all";
  let s = raw.trim();
  if (s.startsWith("#")) s = s.substring(1);
  if (s.startsWith("reference")) s = s.substring("reference".length);
  if (s.startsWith("/")) s = s.substring(1);
  if (s === "all") return "all";
  const found = sections.find((sec) => sec.id === s);
  return found ? found.id : "all";
}

export function filterReferenceItems(
  sectionId: string,
  subFilterId: string,
  query: string
): ReferenceItem[] {
  const sections = getReferenceSections();
  const pool: ReferenceItem[] = [];

  if (!sectionId || sectionId === "all") {
    for (const sec of sections) {
      pool.push(...sec.items);
    }
  } else {
    const sec = sections.find((s) => s.id === sectionId);
    if (sec) pool.push(...sec.items);
  }

  const filteredBySub =
    sectionId !== "all" && subFilterId && subFilterId !== "all"
      ? pool.filter((item) => !item.subFilter || item.subFilter.toLowerCase() === subFilterId.toLowerCase())
      : pool;

  const q = (query || "").trim().toLowerCase();
  if (!q) return filteredBySub;

  if (/^\$[0-9a-f]{2,4}$/i.test(q)) {
    const codeMatches = filteredBySub.filter((item) => String(item.code || "").toLowerCase().includes(q));
    if (codeMatches.length > 0) return codeMatches;
  }

  return filteredBySub.filter((item) => {
    if (String(item.code || "").toLowerCase().includes(q)) return true;
    if (String(item.title || "").toLowerCase().includes(q)) return true;
    if (String(item.badge || "").toLowerCase().includes(q)) return true;
    if (String(item.summary || "").toLowerCase().includes(q)) return true;
    if (item.fields && item.fields.some((f) => String(f.value || "").toLowerCase().includes(q))) return true;
    if (item.commentaries && item.commentaries.some((c) => String(c.body || "").toLowerCase().includes(q))) return true;
    return false;
  });
}
