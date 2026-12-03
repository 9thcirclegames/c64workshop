export interface ReferenceCommentary {
  sourceId: "sta" | "prg" | "src" | "mapc64" | "jb" | "mos";
  sourceName: string;
  citation?: string;
  body: string;
}

export interface Opcode6502RefMeta {
  operation: string;
  flagPattern: string;
  modeOpcodes: Record<string, string>;
  undocModes?: Array<{ mode: string; syntax: string; opcode: string; bytes: number; cycles: string }>;
  manualNote: string;
}

export interface C64MemoryRefRow {
  addr: number;
  endAddr?: number;
  symbol: string;
  region: "CPU" | "ZP" | "STACK" | "WORK" | "VECTORS" | "RAM" | "VIC-II" | "SID" | "COLOR" | "CIA1" | "CIA2" | "IO" | "ROM";
  prgTitle: string;
  defaultVal?: string;
  staNote?: string;
  srcNote?: string;
  mapc64Note?: string;
  jbNote?: string;
}

export interface C64KernalRefRow {
  addr: number;
  name: string;
  alias?: string;
  cat: "screen" | "io" | "serial" | "system" | "memory";
  catLabel: string;
  realAddr: string;
  prep?: string;
  stack?: string;
  input: string;
  output: string;
  regs: string;
  staSummary: string;
  prgNote?: string;
  mapc64Note?: string;
  example: string;
}

export const OPCODE_6502_REF: Record<string, Opcode6502RefMeta> = {
  ADC: {
    operation: "A + M + C → A, C",
    flagPattern: "NV----ZC",
    modeOpcodes: { Immediate: "$69", "Zero Page": "$65", "Zero Page,X": "$75", Absolute: "$6D", "Absolute,X": "$7D", "Absolute,Y": "$79", "Indexed,X": "$61", "Indirect,Y": "$71" },
    manualNote: "Adds the value of memory and Carry from the previous operation to the Accumulator. Execute CLC before starting an addition. Sets Carry when an unsigned sum exceeds 255 (or 99 in BCD mode); sets Overflow (V) when the signed two's-complement result exceeds +127 or -128.",
  },
  AND: {
    operation: "A ∧ M → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$29", "Zero Page": "$25", "Zero Page,X": "$35", Absolute: "$2D", "Absolute,X": "$3D", "Absolute,Y": "$39", "Indexed,X": "$21", "Indirect,Y": "$31" },
    manualNote: "Performs a bit-by-bit logical AND between the Accumulator and memory, storing the result in A. Commonly used to mask out bits (0 clears a bit, 1 preserves it). Updates N and Z.",
  },
  ASL: {
    operation: "C ← /M7...M0/ ← 0",
    flagPattern: "N-----ZC",
    modeOpcodes: { Accumulator: "$0A", "Zero Page": "$06", "Zero Page,X": "$16", Absolute: "$0E", "Absolute,X": "$1E" },
    manualNote: "Shifts the Accumulator or memory location 1 bit left; bit 0 is filled with 0 and original bit 7 is shifted into Carry (multiplying an unsigned value by 2).",
  },
  BCC: {
    operation: "Branch on C = 0",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$90" },
    manualNote: "Tests the Carry flag and branches to PC + signed 8-bit offset if C = 0 (also used as Branch if Less Than after an unsigned CMP). Costs +1 cycle if taken, +2 if crossing a page boundary.",
  },
  BCS: {
    operation: "Branch on C = 1",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$B0" },
    manualNote: "Tests the Carry flag and branches if C = 1 (also used as Branch if Greater or Equal after an unsigned CMP). Costs +1 cycle if taken, +2 if crossing a page boundary.",
  },
  BEQ: {
    operation: "Branch on Z = 1",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$F0" },
    manualNote: "Branches when the Zero flag Z = 1 (previous result was zero or CMP operands were equal).",
  },
  BIT: {
    operation: "A ∧ M, M7 → N, M6 → V",
    flagPattern: "NV----Z-",
    modeOpcodes: { "Zero Page": "$24", Absolute: "$2C" },
    manualNote: "Performs a non-destructive AND between A and memory to set Z, while copying memory bit 7 directly into N and memory bit 6 into V without modifying A. Ideal for polling hardware status registers ($D011, $DC0D, $DD00).",
  },
  BMI: {
    operation: "Branch on N = 1",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$30" },
    manualNote: "Takes the conditional branch if the Negative flag N = 1 (bit 7 of previous result was set).",
  },
  BNE: {
    operation: "Branch on Z = 0",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$D0" },
    manualNote: "Takes the conditional branch if the Zero flag Z = 0 (previous result was non-zero or comparison was unequal).",
  },
  BPL: {
    operation: "Branch on N = 0",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$10" },
    manualNote: "Takes the conditional branch if the Negative flag N = 0 (bit 7 of previous result was clear).",
  },
  BRK: {
    operation: "PC + 2↓, P|B↓, [$FFFE] → PC",
    flagPattern: "----11--",
    modeOpcodes: { Implied: "$00" },
    manualNote: "Forces a software interrupt: pushes PC+2 and Processor Status (with B=1) onto the stack, sets Interrupt Disable (I=1), and loads PC from the IRQ/BRK vector at $FFFE/$FFFF (which KERNAL routes through $0316 CBINV).",
  },
  BVC: {
    operation: "Branch on V = 0",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$50" },
    manualNote: "Tests the Overflow flag V and branches if V = 0.",
  },
  BVS: {
    operation: "Branch on V = 1",
    flagPattern: "--------",
    modeOpcodes: { Relative: "$70" },
    manualNote: "Tests the Overflow flag V and branches if V = 1.",
  },
  CLC: {
    operation: "0 → C",
    flagPattern: "-------0",
    modeOpcodes: { Implied: "$18" },
    manualNote: "Clears the Carry flag to 0. Normally precedes an ADC loop or a ROL bit-clear operation.",
  },
  CLD: {
    operation: "0 → D",
    flagPattern: "----0---",
    modeOpcodes: { Implied: "$D8" },
    manualNote: "Clears the Decimal mode flag D to 0 so all subsequent ADC and SBC instructions use binary arithmetic.",
  },
  CLI: {
    operation: "0 → I",
    flagPattern: "-----0--",
    modeOpcodes: { Implied: "$58" },
    manualNote: "Clears the Interrupt Disable flag I to 0, enabling maskable hardware IRQ interrupts.",
  },
  CLV: {
    operation: "0 → V",
    flagPattern: "-0------",
    modeOpcodes: { Implied: "$B8" },
    manualNote: "Clears the Overflow flag V to 0.",
  },
  CMP: {
    operation: "A - M",
    flagPattern: "N-----ZC",
    modeOpcodes: { Immediate: "$C9", "Zero Page": "$C5", "Zero Page,X": "$D5", Absolute: "$CD", "Absolute,X": "$DD", "Absolute,Y": "$D9", "Indexed,X": "$C1", "Indirect,Y": "$D1" },
    manualNote: "Subtracts memory from Accumulator without storing the result: sets Z=1 if A == M, C=1 if unsigned A >= M, C=0 if A < M, and N to bit 7 of (A - M).",
  },
  CPX: {
    operation: "X - M",
    flagPattern: "N-----ZC",
    modeOpcodes: { Immediate: "$E0", "Zero Page": "$E4", Absolute: "$EC" },
    manualNote: "Subtracts memory from Index Register X to update N, Z and C without modifying X (C=1 when X >= M, Z=1 when X == M).",
  },
  CPY: {
    operation: "Y - M",
    flagPattern: "N-----ZC",
    modeOpcodes: { Immediate: "$C0", "Zero Page": "$C4", Absolute: "$CC" },
    manualNote: "Subtracts memory from Index Register Y to update N, Z and C without modifying Y (C=1 when Y >= M, Z=1 when Y == M).",
  },
  DEC: {
    operation: "M - 1 → M",
    flagPattern: "N-----Z-",
    modeOpcodes: { "Zero Page": "$C6", "Zero Page,X": "$D6", Absolute: "$CE", "Absolute,X": "$DE" },
    manualNote: "Subtracts 1 (two's complement) from the addressed memory location (read-modify-write). Does not affect Carry or Overflow; updates N and Z.",
  },
  DEX: {
    operation: "X - 1 → X",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$CA" },
    manualNote: "Subtracts 1 from Index Register X ($00 wraps to $FF). Does not affect Carry; updates N and Z.",
  },
  DEY: {
    operation: "Y - 1 → Y",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$88" },
    manualNote: "Subtracts 1 from Index Register Y ($00 wraps to $FF). Does not affect Carry; updates N and Z.",
  },
  EOR: {
    operation: "A ⊻ M → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$49", "Zero Page": "$45", "Zero Page,X": "$55", Absolute: "$4D", "Absolute,X": "$5D", "Absolute,Y": "$59", "Indexed,X": "$41", "Indirect,Y": "$51" },
    manualNote: "Performs a bitwise Exclusive-OR between A and memory. Use EOR #$FF to invert all bits or a mask of 1s to toggle specific bits.",
  },
  INC: {
    operation: "M + 1 → M",
    flagPattern: "N-----Z-",
    modeOpcodes: { "Zero Page": "$E6", "Zero Page,X": "$F6", Absolute: "$EE", "Absolute,X": "$FE" },
    manualNote: "Adds 1 to the addressed memory location (read-modify-write). Useful for frame counters, color cycling (INC $D020) and 16-bit pointer high-byte increments.",
  },
  INX: {
    operation: "X + 1 → X",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$E8" },
    manualNote: "Adds 1 to Index Register X ($FF wraps to $00). Updates N and Z without affecting Carry.",
  },
  INY: {
    operation: "Y + 1 → Y",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$C8" },
    manualNote: "Adds 1 to Index Register Y ($FF wraps to $00). Updates N and Z without affecting Carry.",
  },
  JMP: {
    operation: "[PC + 1] → PCL, [PC + 2] → PCH",
    flagPattern: "--------",
    modeOpcodes: { Absolute: "$4C", Indirect: "$6C" },
    manualNote: "Transfers execution unconditionally to the target 16-bit address. Note: NMOS 6502/6510 JMP ($xxFF) fetches the high byte from $xx00 instead of $(xx+1)00.",
  },
  JSR: {
    operation: "PC + 2↓, [PC + 1] → PCL, [PC + 2] → PCH",
    flagPattern: "--------",
    modeOpcodes: { Absolute: "$20" },
    manualNote: "Pushes the address of the last byte of the JSR instruction (return address minus 1, high byte first) onto the stack ($0100+SP) and jumps to the subroutine.",
  },
  LDA: {
    operation: "M → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$A9", "Zero Page": "$A5", "Zero Page,X": "$B5", Absolute: "$AD", "Absolute,X": "$BD", "Absolute,Y": "$B9", "Indexed,X": "$A1", "Indirect,Y": "$B1" },
    manualNote: "Transfers a byte from memory into the Accumulator and sets Z if A == 0 and N if bit 7 of A is 1.",
  },
  LDX: {
    operation: "M → X",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$A2", "Zero Page": "$A6", "Zero Page,Y": "$B6", Absolute: "$AE", "Absolute,Y": "$BE" },
    manualNote: "Loads Index Register X from memory and updates N and Z.",
  },
  LDY: {
    operation: "M → Y",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$A0", "Zero Page": "$A4", "Zero Page,X": "$B4", Absolute: "$AC", "Absolute,X": "$BC" },
    manualNote: "Loads Index Register Y from memory and updates N and Z.",
  },
  LSR: {
    operation: "0 → /M7...M0/ → C",
    flagPattern: "0-----ZC",
    modeOpcodes: { Accumulator: "$4A", "Zero Page": "$46", "Zero Page,X": "$56", Absolute: "$4E", "Absolute,X": "$5E" },
    manualNote: "Shifts A or memory 1 bit right; bit 7 is always cleared to 0 (so N=0) and bit 0 is shifted into Carry (unsigned division by 2).",
  },
  NOP: {
    operation: "No operation",
    flagPattern: "--------",
    modeOpcodes: { Implied: "$EA" },
    manualNote: "Consumes 2 CPU cycles and 1 byte without modifying any register or status flag. Often used for cycle-exact raster timing.",
  },
  ORA: {
    operation: "A ∨ M → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Immediate: "$09", "Zero Page": "$05", "Zero Page,X": "$15", Absolute: "$0D", "Absolute,X": "$1D", "Absolute,Y": "$19", "Indexed,X": "$01", "Indirect,Y": "$11" },
    manualNote: "Performs a bitwise inclusive OR between A and memory. Commonly used to set specific bits to 1.",
  },
  PHA: {
    operation: "A↓",
    flagPattern: "--------",
    modeOpcodes: { Implied: "$48" },
    manualNote: "Stores the Accumulator at $0100 + S and decrements the Stack Pointer S by 1.",
  },
  PHP: {
    operation: "P↓",
    flagPattern: "--------",
    modeOpcodes: { Implied: "$08" },
    manualNote: "Pushes the Processor Status register P onto the stack (with bits 4 [B] and 5 [-] always pushed as 1) and decrements S.",
  },
  PLA: {
    operation: "A↑",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$68" },
    manualNote: "Increments the Stack Pointer S by 1, loads A from $0100 + S, and updates N and Z.",
  },
  PLP: {
    operation: "P↑",
    flagPattern: "NV--DIZC",
    modeOpcodes: { Implied: "$28" },
    manualNote: "Increments S by 1 and restores all Processor Status flags (N, V, D, I, Z, C) from the stack.",
  },
  ROL: {
    operation: "C ← /M7...M0/ ← C",
    flagPattern: "N-----ZC",
    modeOpcodes: { Accumulator: "$2A", "Zero Page": "$26", "Zero Page,X": "$36", Absolute: "$2E", "Absolute,X": "$3E" },
    manualNote: "Rotates A or memory 1 bit left through Carry: old Carry enters bit 0, and old bit 7 moves into Carry (used for 16-bit shifts after ASL).",
  },
  ROR: {
    operation: "C → /M7...M0/ → C",
    flagPattern: "N-----ZC",
    modeOpcodes: { Accumulator: "$6A", "Zero Page": "$66", "Zero Page,X": "$76", Absolute: "$6E", "Absolute,X": "$7E" },
    manualNote: "Rotates A or memory 1 bit right through Carry: old Carry enters bit 7, and old bit 0 moves into Carry (used for 16-bit right shifts after LSR).",
  },
  RTI: {
    operation: "P↑, PC↑",
    flagPattern: "NV--DIZC",
    modeOpcodes: { Implied: "$40" },
    manualNote: "Restores Processor Status P and exact 16-bit Program Counter PC from the stack at the end of an IRQ or NMI handler.",
  },
  RTS: {
    operation: "PC↑, PC + 1 → PC",
    flagPattern: "--------",
    modeOpcodes: { Implied: "$60" },
    manualNote: "Pulls the 16-bit address pushed by JSR from the stack and increments it by 1 to resume at the instruction following the JSR.",
  },
  SBC: {
    operation: "A - M - ~C → A",
    flagPattern: "NV----ZC",
    modeOpcodes: { Immediate: "$E9", "Zero Page": "$E5", "Zero Page,X": "$F5", Absolute: "$ED", "Absolute,X": "$FD", "Absolute,Y": "$F9", "Indexed,X": "$E1", "Indirect,Y": "$F1" },
    manualNote: "Subtracts memory and inverse Carry (~C, borrow) from A using two's complement. Execute SEC before starting a subtraction. Leaves C=1 if no borrow occurred (A >= M), or C=0 on borrow.",
  },
  SEC: {
    operation: "1 → C",
    flagPattern: "-------1",
    modeOpcodes: { Implied: "$38" },
    manualNote: "Sets the Carry flag C to 1. Normally precedes an SBC subtraction loop.",
  },
  SED: {
    operation: "1 → D",
    flagPattern: "----1---",
    modeOpcodes: { Implied: "$F8" },
    manualNote: "Sets the Decimal mode flag D to 1 so ADC and SBC operate on packed BCD (Binary-Coded Decimal) digits (00-99 per byte, useful for game scores).",
  },
  SEI: {
    operation: "1 → I",
    flagPattern: "-----1--",
    modeOpcodes: { Implied: "$78" },
    manualNote: "Sets the Interrupt Disable flag I to 1, masking hardware IRQ interrupts while reconfiguring vectors ($0314/$FFFE) or memory banking ($01).",
  },
  STA: {
    operation: "A → M",
    flagPattern: "--------",
    modeOpcodes: { "Zero Page": "$85", "Zero Page,X": "$95", Absolute: "$8D", "Absolute,X": "$9D", "Absolute,Y": "$99", "Indexed,X": "$81", "Indirect,Y": "$91" },
    manualNote: "Stores the contents of the Accumulator into memory without affecting any processor flags.",
  },
  STX: {
    operation: "X → M",
    flagPattern: "--------",
    modeOpcodes: { "Zero Page": "$86", "Zero Page,Y": "$96", Absolute: "$8E" },
    manualNote: "Stores the contents of Index Register X into memory without affecting any flags.",
  },
  STY: {
    operation: "Y → M",
    flagPattern: "--------",
    modeOpcodes: { "Zero Page": "$84", "Zero Page,X": "$94", Absolute: "$8C" },
    manualNote: "Stores the contents of Index Register Y into memory without affecting any flags.",
  },
  TAX: {
    operation: "A → X",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$AA" },
    manualNote: "Copies Accumulator A into Index Register X and updates N and Z.",
  },
  TAY: {
    operation: "A → Y",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$A8" },
    manualNote: "Copies Accumulator A into Index Register Y and updates N and Z.",
  },
  TSX: {
    operation: "S → X",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$BA" },
    manualNote: "Copies the Stack Pointer S into Index Register X and updates N and Z.",
  },
  TXA: {
    operation: "X → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$8A" },
    manualNote: "Copies Index Register X into Accumulator A and updates N and Z.",
  },
  TXS: {
    operation: "X → S",
    flagPattern: "--------",
    modeOpcodes: { Implied: "$9A" },
    manualNote: "Copies Index Register X into the Stack Pointer S. Does NOT affect any processor flags.",
  },
  TYA: {
    operation: "Y → A",
    flagPattern: "N-----Z-",
    modeOpcodes: { Implied: "$98" },
    manualNote: "Copies Index Register Y into Accumulator A and updates N and Z.",
  },
  SLO: {
    operation: "M * 2 → M, A ∨ M → A",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "SLO $nn", opcode: "$07", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "SLO $nn,X", opcode: "$17", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "SLO $nnnn", opcode: "$0F", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "SLO $nnnn,X", opcode: "$1F", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "SLO $nnnn,Y", opcode: "$1B", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "SLO ($nn,X)", opcode: "$03", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "SLO ($nn),Y", opcode: "$13", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as ASO): shifts memory left 1 bit (ASL) and ORs the result with the Accumulator (ORA).",
  },
  RLA: {
    operation: "C ← /M7...M0/ ← C, A ∧ M → A",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "RLA $nn", opcode: "$27", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "RLA $nn,X", opcode: "$37", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "RLA $nnnn", opcode: "$2F", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "RLA $nnnn,X", opcode: "$3F", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "RLA $nnnn,Y", opcode: "$3B", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "RLA ($nn,X)", opcode: "$23", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "RLA ($nn),Y", opcode: "$33", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction: rotates memory left 1 bit through Carry (ROL) and ANDs the result with the Accumulator.",
  },
  SRE: {
    operation: "M / 2 → M, A ⊻ M → A",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "SRE $nn", opcode: "$47", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "SRE $nn,X", opcode: "$57", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "SRE $nnnn", opcode: "$4F", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "SRE $nnnn,X", opcode: "$5F", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "SRE $nnnn,Y", opcode: "$5B", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "SRE ($nn,X)", opcode: "$43", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "SRE ($nn),Y", opcode: "$53", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as LSE): shifts memory right 1 bit (LSR) and Exclusive-ORs the result with A (EOR).",
  },
  RRA: {
    operation: "C → /M7...M0/ → C, A + M + C → A",
    flagPattern: "NV----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "RRA $nn", opcode: "$67", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "RRA $nn,X", opcode: "$77", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "RRA $nnnn", opcode: "$6F", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "RRA $nnnn,X", opcode: "$7F", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "RRA $nnnn,Y", opcode: "$7B", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "RRA ($nn,X)", opcode: "$63", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "RRA ($nn),Y", opcode: "$73", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction: rotates memory right 1 bit through Carry (ROR) and adds the result to A with Carry (ADC).",
  },
  SAX: {
    operation: "A ∧ X → M",
    flagPattern: "--------",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "SAX $nn", opcode: "$87", bytes: 2, cycles: "3" },
      { mode: "Zero Page,Y", syntax: "SAX $nn,Y", opcode: "$97", bytes: 2, cycles: "4" },
      { mode: "Absolute", syntax: "SAX $nnnn", opcode: "$8F", bytes: 3, cycles: "4" },
      { mode: "Indexed,X", syntax: "SAX ($nn,X)", opcode: "$83", bytes: 2, cycles: "6" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as AAX): stores the bitwise AND of A and X into memory without affecting any flags.",
  },
  LAX: {
    operation: "M → A, X",
    flagPattern: "N-----Z-",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "LAX $nn", opcode: "$A7", bytes: 2, cycles: "3" },
      { mode: "Zero Page,Y", syntax: "LAX $nn,Y", opcode: "$B7", bytes: 2, cycles: "4" },
      { mode: "Absolute", syntax: "LAX $nnnn", opcode: "$AF", bytes: 3, cycles: "4" },
      { mode: "Absolute,Y", syntax: "LAX $nnnn,Y", opcode: "$BF", bytes: 3, cycles: "4+" },
      { mode: "Indexed,X", syntax: "LAX ($nn,X)", opcode: "$A3", bytes: 2, cycles: "6" },
      { mode: "Indirect,Y", syntax: "LAX ($nn),Y", opcode: "$B3", bytes: 2, cycles: "5+" },
    ],
    manualNote: "Undocumented 6510 instruction: loads both Accumulator A and Index Register X with the same byte from memory and updates N and Z.",
  },
  DCP: {
    operation: "M - 1 → M, A - M",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "DCP $nn", opcode: "$C7", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "DCP $nn,X", opcode: "$D7", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "DCP $nnnn", opcode: "$CF", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "DCP $nnnn,X", opcode: "$DF", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "DCP $nnnn,Y", opcode: "$DB", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "DCP ($nn,X)", opcode: "$C3", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "DCP ($nn),Y", opcode: "$D3", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as DCM): decrements memory by 1 (DEC) and immediately compares the result with A (CMP).",
  },
  ISC: {
    operation: "M + 1 → M, A - M - ~C → A",
    flagPattern: "NV----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Zero Page", syntax: "ISC $nn", opcode: "$E7", bytes: 2, cycles: "5" },
      { mode: "Zero Page,X", syntax: "ISC $nn,X", opcode: "$F7", bytes: 2, cycles: "6" },
      { mode: "Absolute", syntax: "ISC $nnnn", opcode: "$EF", bytes: 3, cycles: "6" },
      { mode: "Absolute,X", syntax: "ISC $nnnn,X", opcode: "$FF", bytes: 3, cycles: "7" },
      { mode: "Absolute,Y", syntax: "ISC $nnnn,Y", opcode: "$FB", bytes: 3, cycles: "7" },
      { mode: "Indexed,X", syntax: "ISC ($nn,X)", opcode: "$E3", bytes: 2, cycles: "8" },
      { mode: "Indirect,Y", syntax: "ISC ($nn),Y", opcode: "$F3", bytes: 2, cycles: "8" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as ISB/INS): increments memory by 1 (INC) and subtracts the result from A with borrow (SBC).",
  },
  ANC: {
    operation: "A ∧ M → A, N → C",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Immediate", syntax: "ANC #$nn", opcode: "$0B / $2B", bytes: 2, cycles: "2" },
    ],
    manualNote: "Undocumented 6510 instruction: performs an immediate AND with A and copies bit 7 (Negative flag) into Carry.",
  },
  ALR: {
    operation: "(A ∧ M) / 2 → A",
    flagPattern: "0-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Immediate", syntax: "ALR #$nn", opcode: "$4B", bytes: 2, cycles: "2" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as ASR): performs an immediate AND with A followed by LSR A in a single 2-cycle instruction.",
  },
  ARR: {
    operation: "(A ∧ M) ROR 1 → A",
    flagPattern: "NV----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Immediate", syntax: "ARR #$nn", opcode: "$6B", bytes: 2, cycles: "2" },
    ],
    manualNote: "Undocumented 6510 instruction: performs an immediate AND with A followed by ROR A; sets C from bit 6 and V from (bit 6 XOR bit 5).",
  },
  SBX: {
    operation: "(A ∧ X) - M → X",
    flagPattern: "N-----ZC",
    modeOpcodes: {},
    undocModes: [
      { mode: "Immediate", syntax: "SBX #$nn", opcode: "$CB", bytes: 2, cycles: "2" },
    ],
    manualNote: "Undocumented 6510 instruction (also known as AXS): computes (A AND X) minus immediate operand (without borrow, like CMP+DEX) and stores the result in X.",
  },
};

export const C64_MEMORY_MAP_DATA: C64MemoryRefRow[] = [
  // CPU Port & Zero Page ($0000 - $00FF)
  {
    addr: 0x0000, symbol: "D6510", region: "CPU", prgTitle: "6510 On-Chip Data-Direction Register", defaultVal: "$2F (%00101111)",
    staNote: "Processor port data direction register. Bit #x: 0 = input (read-only); 1 = output (read/write). Default: $2F (%00101111).",
    srcNote: "6510 data direction register.",
    mapc64Note: "Controls direction of bits 0-5 on the 6510 internal port at $0001. On power-up set to $2F (all output except Bit 4 Cassette Sense).",
    jbNote: "Chip directional register.",
  },
  {
    addr: 0x0001, symbol: "R6510", region: "CPU", prgTitle: "6510 On-Chip 8-Bit Input/Output & Bank Register", defaultVal: "$37 (%00110111)",
    staNote: "Bits 0-2 control memory banking at $A000-$BFFF, $D000-$DFFF and $E000-$FFFF: $37 (%111) = BASIC + I/O + KERNAL; $36 (%110) = RAM at $A000 + I/O + KERNAL; $35 (%101) = RAM at $A000/$E000 + I/O at $D000; $34 (%100) = 64 KB all RAM; $33 (%011) = Character ROM visible at $D000-$DFFF. Bit 3: Datasette data out. Bit 4: Datasette button sense (0=pressed). Bit 5: Datasette motor (0=on, 1=off).",
    srcNote: "6510 data register.",
    mapc64Note: "Allocates the 6510 64 KB address space across 64 KB RAM, 8 KB BASIC ROM, 8 KB KERNAL ROM, 4 KB Character ROM and I/O chips (VIC-II, SID, CIA1/2). Disable interrupts (SEI) before banking out KERNAL ROM ($35/$34) unless custom vectors at $FFFA-$FFFF are set in RAM.",
    jbNote: "Chip I/O; memory & tape control.",
  },
  {
    addr: 0x0002, symbol: "UNUSED_02", region: "ZP", prgTitle: "Unused Zero-Page Byte (Free for User Programs)", defaultVal: "$00",
    staNote: "Unused by BASIC and KERNAL; safe temporary zero-page byte for machine language.",
    jbNote: "Unused. Free for user programs.",
  },
  {
    addr: 0x0003, endAddr: 0x0004, symbol: "ADRAY1", region: "ZP", prgTitle: "Jump Vector: Convert Floating-Point to Signed Integer", defaultVal: "$B1AA",
    staNote: "Execution address of routine converting FAC1 floating-point to 16-bit signed integer in Y/A ($B1AA).",
    srcNote: "Store here the addr of the routine to turn the FAC into a two byte signed integer in [Y,A].",
  },
  {
    addr: 0x0005, endAddr: 0x0006, symbol: "ADRAY2", region: "ZP", prgTitle: "Jump Vector: Convert Integer to Floating-Point", defaultVal: "$B391",
    staNote: "Execution address of routine converting 16-bit signed integer in Y/A to floating-point in FAC1 ($B391).",
    srcNote: "Store here the addr of the routine to convert [Y,A] to a floating point number in the FAC.",
  },
  {
    addr: 0x0007, symbol: "CHARAC / INTEGR", region: "ZP", prgTitle: "Search Character / Temporary Integer Byte",
    staNote: "Byte being searched for during BASIC string/token scanning, or low byte of integer operand during AND/OR/INT().",
    srcNote: "A delimiting character / A one-byte integer from QINT.",
  },
  {
    addr: 0x0008, symbol: "ENDCHR", region: "ZP", prgTitle: "Flag: Scan for Quote at End of String",
    staNote: "Delimiter byte during BASIC line tokenization and high byte of first integer operand during AND/OR.",
    srcNote: "The other delimiting character.",
  },
  {
    addr: 0x0009, symbol: "TRMPOS", region: "ZP", prgTitle: "Screen Column From Last TAB or SPC",
    staNote: "Logical column number (0-79) saved prior to TAB() or SPC().",
    srcNote: "Position of terminal carriage.",
  },
  {
    addr: 0x000a, symbol: "VERCK", region: "ZP", prgTitle: "Flag: 0 = LOAD, 1 = VERIFY (BASIC)",
    staNote: "LOAD/VERIFY switch passed by BASIC to KERNAL LOAD ($00 = LOAD, $01-$FF = VERIFY).",
  },
  {
    addr: 0x000b, symbol: "COUNT", region: "ZP", prgTitle: "Input Buffer Pointer / Number of Array Subscripts",
    staNote: "Index into BASIC input buffer ($0200) during tokenization, or number of dimensions during array operations.",
    srcNote: "A general counter.",
  },
  {
    addr: 0x000c, symbol: "DIMFLG", region: "ZP", prgTitle: "Flag: Default Array Dimension",
    staNote: "Switch for array lookup ($00 = not called by DIM; $40-$7F = called by DIM).",
    srcNote: "In getting a pointer to a variable it is important to remember whether it is being done for DIM or not.",
  },
  {
    addr: 0x000d, symbol: "VALTYP", region: "ZP", prgTitle: "Data Type Flag: $FF = String, $00 = Numeric",
    staNote: "Current BASIC expression type: $00 = Numerical, $FF = String.",
    srcNote: "The type indicator: 0=numeric, $FF=string.",
  },
  {
    addr: 0x000e, symbol: "INTFLG", region: "ZP", prgTitle: "Numeric Type Flag: $80 = Integer, $00 = Floating-Point",
    staNote: "Bit 7: 0 = Floating-point variable, 1 ($80) = 16-bit integer variable (%).",
    srcNote: "Tells if integer.",
  },
  {
    addr: 0x000f, symbol: "GARBFL / DORES", region: "ZP", prgTitle: "Flag: DATA Scan / LIST Quote / Garbage Collection",
    staNote: "Bit 7 ($80) = Garbage collection already attempted; also quotation mode switch during tokenization and LIST.",
    srcNote: "Whether to do garbage collection / Whether can or can't crunch reserved words.",
  },
  {
    addr: 0x0010, symbol: "SUBFLG", region: "ZP", prgTitle: "Flag: Subscript Reference / User Function Call (FN)",
    staNote: "$00 = Integer variables accepted; $01-$FF = Subscripted array or DEF FN variable in PTRGET.",
    srcNote: "Flag whether subscripted variable allowed.",
  },
  {
    addr: 0x0011, symbol: "INPFLG", region: "ZP", prgTitle: "Input Mode Flag: $00 = INPUT, $40 = GET, $98 = READ",
    staNote: "Selects behavior of shared BASIC input routine: $00 = INPUT, $40 = GET, $98 = READ.",
    srcNote: "Flags whether we are doing INPUT or READ.",
  },
  {
    addr: 0x0012, symbol: "TANSGN / DOMASK", region: "ZP", prgTitle: "Flag: TAN/SIN Sign & Relational Comparison Mask",
    staNote: "Sign during SIN()/TAN() ($00=positive, $FF=negative) and comparison mask (1: >, 2: =, 4: <).",
    srcNote: "Used in determining sign of tangent / Mask in use by relation operations.",
  },
  {
    addr: 0x0013, symbol: "CHANNL", region: "ZP", prgTitle: "Current I/O Channel (CMD Logical File) Number", defaultVal: "$00",
    staNote: "Active logical file number for BASIC I/O formatting ($00 = default keyboard/screen).",
    srcNote: "Holds channel number.",
  },
  {
    addr: 0x0014, endAddr: 0x0015, symbol: "LINNUM / POKER", region: "ZP", prgTitle: "Temporary 16-Bit Integer (GOTO/LIST/POKE/PEEK/SYS Address)",
    staNote: "Target line number during GOTO/GOSUB/LIST/RUN, and 16-bit target address during PEEK, POKE, WAIT and SYS. Safe 2-byte zero-page pointer for assembly programs that do not return to BASIC.",
    srcNote: "Set up location used by POKE. Temporary for input and read code.",
  },
  {
    addr: 0x0016, endAddr: 0x0021, symbol: "TEMPPT / LASTPT / TEMPST", region: "ZP", prgTitle: "Temporary String Descriptor Stack (3 Entries)", defaultVal: "$19",
    staNote: "$16 = pointer to next free slot ($19, $1C, $1F, $22); $17-$18 = last string pointer; $19-$21 = 9-byte descriptor stack for temporary string expressions.",
    srcNote: "Pointer at first free temp descriptor & storage for NUMTMP temp descriptors.",
  },
  {
    addr: 0x0022, endAddr: 0x0025, symbol: "INDEX1 / INDEX2", region: "ZP", prgTitle: "BASIC Utility Pointer Area (Two 16-Bit Pointers)",
    staNote: "Four-byte temporary pointer area ($22-$23 INDEX1, $24-$25 INDEX2) used by BASIC memory move and string routines.",
    srcNote: "Indexes.",
  },
  {
    addr: 0x0026, endAddr: 0x002a, symbol: "RESHO..RESLO", region: "ZP", prgTitle: "Floating-Point Multiplication & Division Work Area",
    staNote: "5-byte auxiliary arithmetic register for floating-point multiplication and division.",
    srcNote: "Result of multiplier and divider.",
  },
  {
    addr: 0x002b, endAddr: 0x002c, symbol: "TXTTAB", region: "ZP", prgTitle: "Pointer: Start of BASIC Program Text", defaultVal: "$0801 (2049)",
    staNote: "16-bit pointer to beginning of BASIC program text area. Default: $0801 (2049).",
    srcNote: "Pointer to beginning of text. Doesn't change after being setup by INIT.",
    mapc64Note: "Can be raised to reserve lower RAM or relocated when moving screen memory.",
  },
  {
    addr: 0x002d, endAddr: 0x002e, symbol: "VARTAB", region: "ZP", prgTitle: "Pointer: Start of BASIC Simple Variables (End of Program + 1)",
    staNote: "Points to the first byte after the BASIC program text where 7-byte simple variables are stored.",
    srcNote: "Pointer to start of simple variable space. Updated whenever the size of the program changes; set to [TXTTAB] by NEW.",
  },
  {
    addr: 0x002f, endAddr: 0x0030, symbol: "ARYTAB", region: "ZP", prgTitle: "Pointer: Start of BASIC Array Storage Area",
    staNote: "Points to the end of simple variables and start of array storage.",
    srcNote: "Pointer to beginning of array table.",
  },
  {
    addr: 0x0031, endAddr: 0x0032, symbol: "STREND", region: "ZP", prgTitle: "Pointer: End of BASIC Arrays (+1) / Start of Free RAM",
    staNote: "Points to the first free byte above BASIC arrays (lower bound of free RAM).",
    srcNote: "End of storage in use.",
  },
  {
    addr: 0x0033, endAddr: 0x0034, symbol: "FRETOP", region: "ZP", prgTitle: "Pointer: Bottom of String Text Storage Area", defaultVal: "$A000",
    staNote: "Points to the current bottom of dynamic string storage (which grows downward from MEMSIZ).",
    srcNote: "Top of string free space.",
  },
  {
    addr: 0x0035, endAddr: 0x0036, symbol: "FRESPC", region: "ZP", prgTitle: "Utility String Pointer",
    staNote: "Temporary pointer to memory allocated for the current string variable.",
    srcNote: "Pointer to new string.",
  },
  {
    addr: 0x0037, endAddr: 0x0038, symbol: "MEMSIZ", region: "ZP", prgTitle: "Pointer: Highest Address Used by BASIC", defaultVal: "$A000 (40960)",
    staNote: "Top of BASIC RAM (default $A000). Lowering $38 (e.g. POKE 56,PEEK(56)-8:CLR) reserves high RAM below $A000 for machine code, custom charsets or sprites.",
    srcNote: "Highest location in memory.",
  },
  {
    addr: 0x0039, endAddr: 0x003a, symbol: "CURLIN", region: "ZP", prgTitle: "Current BASIC Line Number",
    staNote: "$0000-$F9FF (0-63999) when running a program; $3A = $FF when in immediate/direct mode.",
    srcNote: "Current line #. Set to 0,255 for direct statements.",
  },
  {
    addr: 0x003b, endAddr: 0x003c, symbol: "OLDLIN", region: "ZP", prgTitle: "Previous BASIC Line Number (Saved at STOP/END)",
    staNote: "Line number where execution stopped; restored to CURLIN by CONT.",
    srcNote: "Old line number set up by STOP or END.",
  },
  {
    addr: 0x003d, endAddr: 0x003e, symbol: "OLDTXT", region: "ZP", prgTitle: "Pointer: BASIC Statement Address for CONT",
    staNote: "Saved value of TXTPTR for CONT ($3E = $00 disables CONT after edits or errors).",
    srcNote: "Old text pointer. Points at statement to be exec'd next.",
  },
  {
    addr: 0x003f, endAddr: 0x0042, symbol: "DATLIN / DATPTR", region: "ZP", prgTitle: "Current DATA Line Number ($3F-$40) & DATA Text Pointer ($41-$42)",
    staNote: "$3F-$40 holds the line number of the current DATA statement; $41-$42 points to the next DATA item for READ (reset to TXTTAB by RESTORE).",
  },
  {
    addr: 0x0043, endAddr: 0x004a, symbol: "INPPTR / VARNAM / VARPNT / FORPNT", region: "ZP", prgTitle: "BASIC Input, Variable Name & Value Pointers",
    staNote: "$43-$44 INPPTR (input source), $45-$46 VARNAM (current 2-char variable name + type bits), $47-$48 VARPNT (variable descriptor pointer), $49-$4A FORPNT/ANDMSK/EORMSK.",
  },
  {
    addr: 0x004b, endAddr: 0x0060, symbol: "OPPTR / TEMPF1 / TEMPF2 / TEMPF3", region: "ZP", prgTitle: "BASIC Expression Evaluation & Temporary Floating-Point Registers",
    staNote: "Scratchpad for BASIC formula evaluation, BLT memory block move ($58-$5F HIGHDS/HIGHTR/LOWDS/LOWTR),JMPER ($54-$56: $4C + function addr), TEMPF1 ($57-$5B) and TEMPF2 ($5C-$60).",
  },
  {
    addr: 0x0061, endAddr: 0x0068, symbol: "FAC1 (FACEXP..FACSGN)", region: "ZP", prgTitle: "Floating-Point Accumulator #1 (FAC1)",
    staNote: "$61 FACEXP (exponent), $62-$65 FACHO..FACLO (32-bit mantissa), $66 FACSGN (sign: $00=+, $FF=-), $67 SGNFLG/DEGREE, $68 BITS (overflow). When BASIC is not used, $61-$72 provides 18 contiguous zero-page bytes for assembly.",
    srcNote: "The floating accumulator.",
  },
  {
    addr: 0x0069, endAddr: 0x0070, symbol: "ARG / FAC2 (ARGEXP..FACOV)", region: "ZP", prgTitle: "Floating-Point Accumulator #2 (ARG) & Rounding Byte",
    staNote: "$69 ARGEXP, $6A-$6D ARGHO..ARGLO (mantissa), $6E ARGSGN (sign), $6F ARISGN (sign comparison result), $70 FACOV (FAC1 rounding byte).",
    srcNote: "The floating argument (unpacked).",
  },
  {
    addr: 0x0071, endAddr: 0x0072, symbol: "FBUFPT / POLYPT", region: "ZP", prgTitle: "Series Evaluation / FOUT Buffer Pointer",
    staNote: "Temporary pointer used during polynomial evaluation, CRUNCH tokenization and ASCII number formatting.",
  },
  {
    addr: 0x0073, endAddr: 0x008a, symbol: "CHRGET / CHRGOT / TXTPTR", region: "ZP", prgTitle: "Zero-Page Subroutine: Fetch Next BASIC Character ($0073-$008A)",
    staNote: "Self-modifying 24-byte subroutine copied from ROM ($E3A2) at cold start. $0073 CHRGET increments TXTPTR ($007A-$007B) and fetches the next byte; $0079 CHRGOT re-reads the current byte. Returns C=0 for ASCII digits '0'-'9' and Z=1 for ':' or end-of-line $00.",
    srcNote: "CHRGET using [TXTPTR] as the current text pntr, fetches a new character into ACCA after incrementing [TXTPTR] and sets condition codes.",
  },
  {
    addr: 0x008b, endAddr: 0x008f, symbol: "RNDX", region: "ZP", prgTitle: "Floating-Point RND() Seed Value (5 Bytes)", defaultVal: "$80 $4F $C7 $52 $58",
    staNote: "5-byte floating-point seed updated by BASIC RND().",
  },
  {
    addr: 0x0090, symbol: "STATUS", region: "ZP", prgTitle: "KERNAL I/O Status Byte (BASIC Reserved Variable ST)",
    staNote: "Serial bus bits: Bit 0 = Write timeout, Bit 1 = Read timeout, Bit 6 ($40) = EOI (End of File), Bit 7 ($80) = Device not present. Read via KERNAL READST ($FFB7).",
    srcNote: "I/O operation status byte.",
  },
  {
    addr: 0x0091, symbol: "STKEY", region: "ZP", prgTitle: "STOP Key & Last Keyboard Row Indicator", defaultVal: "$FF",
    staNote: "Updated by UDTIM ($FFEA) every 1/60s: $7F = RUN/STOP pressed, $EF = SPACE, $DF = C=, $BF = Q, $FB = CTRL, $FE = '1', $FF = no key in row 7.",
    srcNote: "STOP key flag.",
  },
  {
    addr: 0x0092, endAddr: 0x0097, symbol: "SVXT / VERCK / C3P0 / BSOUR / SYNO / XSAV", region: "ZP", prgTitle: "KERNAL Serial Bus & Datasette Work Variables",
    staNote: "$92 SVXT (tape timing), $93 VERCK (0=LOAD, 1=VERIFY), $94 C3P0 (serial deferred byte flag), $95 BSOUR (serial buffered byte), $96 SYNO (tape sync), $97 XSAV (CHRIN/RS-232 temp register save).",
  },
  {
    addr: 0x0098, symbol: "LDTND", region: "ZP", prgTitle: "Number of Open I/O Files (Index into LAT/FAT/SAT Tables)", defaultVal: "$00",
    staNote: "Count of currently open logical files (0 to 10; cleared to 0 by CLALL $FFE7).",
    srcNote: "Index to logical file.",
  },
  {
    addr: 0x0099, symbol: "DFLTN", region: "ZP", prgTitle: "Current Input Device Number", defaultVal: "$00 (Keyboard)",
    staNote: "Active input device set by CHKIN ($FFC6). Default: $00 (Keyboard).",
  },
  {
    addr: 0x009a, symbol: "DFLTO", region: "ZP", prgTitle: "Current Output Device Number", defaultVal: "$03 (Screen)",
    staNote: "Active output device set by CHKOUT ($FFC9). Default: $03 (Screen).",
  },
  {
    addr: 0x009b, endAddr: 0x009f, symbol: "PRTY / DPSW / MSGFLG / PTR1 / PTR2", region: "ZP", prgTitle: "Tape Parity & KERNAL Message Control Flag ($009D MSGFLG)",
    staNote: "$9D MSGFLG controls KERNAL messages (set via SETMSG $FF90): Bit 7 ($80) = display control messages ('LOADING'), Bit 6 ($40) = display I/O error messages, $00 = quiet.",
  },
  {
    addr: 0x00a0, endAddr: 0x00a2, symbol: "TIME", region: "ZP", prgTitle: "24-Bit Software Jiffy Clock (TI / TI$, 1/60s Resolution)",
    staNote: "Big-endian 24-bit counter ($A0 = MSB, $A1 = middle, $A2 = LSB) incremented every 1/60s by KERNAL IRQ (UDTIM $FFEA); resets at $4F1A00 (24 hours). In assembly, $A2 is a fast 60 Hz frame/tick counter.",
    srcNote: "24 hour clock in 1/60th seconds.",
  },
  {
    addr: 0x00a3, endAddr: 0x00b6, symbol: "R2D2..RODATA (SAL/EAL/TAPE1)", region: "ZP", prgTitle: "KERNAL Serial Bus, RS-232 & Tape Load/Save Pointers",
    staNote: "$AC-$AD SAL/SAH (current load/save/scroll pointer), $AE-$AF EAL/EAH (end address of LOAD/SAVE), $B2-$B3 TAPE1 (pointer to cassette buffer, default $033C).",
  },
  {
    addr: 0x00b7, endAddr: 0x00bc, symbol: "FNLEN / LA / SA / FA / FNADR", region: "ZP", prgTitle: "Current File Parameters (Set by SETLFS $FFBA & SETNAM $FFBD)",
    staNote: "$B7 FNLEN (filename length), $B8 LA (logical file), $B9 SA (secondary address), $BA FA (device number: 8 = disk drive, preserved after disk LOAD!), $BB-$BC FNADR (16-bit filename pointer).",
    mapc64Note: "In machine language loaders, reading $BA gives the device number from which the program was loaded (e.g. LDX $BA / CPX #$08).",
  },
  {
    addr: 0x00bd, endAddr: 0x00c4, symbol: "ROPRTY..STAL / MEMUSS", region: "ZP", prgTitle: "I/O Start Address ($C1-$C2 STAL) & Tape State",
    staNote: "$C0 CAS1 (tape motor interlock), $C1-$C2 STAL/STAH (I/O start address for SAVE), $C3-$C4 MEMUSS (KERNAL load/setup pointer).",
  },
  {
    addr: 0x00c5, symbol: "LSTX", region: "ZP", prgTitle: "Matrix Coordinate of Last Key Pressed ($40 = None)", defaultVal: "$40",
    staNote: "Keyboard matrix scan code ($00-$3F) from previous IRQ scan; $40 (64) when no key is pressed.",
    srcNote: "Key scan index.",
  },
  {
    addr: 0x00c6, symbol: "NDX", region: "ZP", prgTitle: "Number of Characters in Keyboard Buffer ($0277-$0280)", defaultVal: "$00",
    staNote: "Current queue length (0 to XMAX, default max 10). Write $00 to flush the keyboard buffer, or write characters into $0277+ and set $C6 to inject keystrokes.",
    srcNote: "Index to keyboard queue.",
  },
  {
    addr: 0x00c7, symbol: "RVS", region: "ZP", prgTitle: "Flag: Print Reverse Video Characters ($00 = Off, $12 = On)", defaultVal: "$00",
    staNote: "When non-zero, CHROUT ($FFD2) sets bit 7 ($80) on output screen codes for reverse video. Reset to $00 on carriage return.",
  },
  {
    addr: 0x00c8, endAddr: 0x00d0, symbol: "INDX..CRSW (SFDX / BLNSW)", region: "ZP", prgTitle: "Keyboard Matrix Current Key ($CB SFDX) & Cursor Blink Controls",
    staNote: "$CB SFDX = current key matrix code (0-63, 64=none); $CC BLNSW = cursor blink switch ($00=blink enabled, non-zero=disabled); $CD BLNCT = 20-jiffy blink countdown; $CE GDBLN = char under cursor; $CF BLNON = blink phase; $D0 CRSW = screen input flag.",
  },
  {
    addr: 0x00d1, endAddr: 0x00d8, symbol: "PNT / PNTR / QTSW / LNMX / TBLX / INSRT", region: "ZP", prgTitle: "Screen Editor Cursor Line Pointer ($D1-$D2), Column ($D3) & Row ($D6)",
    staNote: "$D1-$D2 PNT = 16-bit pointer to start of current screen RAM line; $D3 PNTR = cursor column (0-79); $D4 QTSW = quote mode flag; $D5 LNMX = max line length (39 or 79); $D6 TBLX = cursor physical row (0-24); $D8 INSRT = insert mode count.",
  },
  {
    addr: 0x00d9, endAddr: 0x00f2, symbol: "LDTB1", region: "ZP", prgTitle: "Screen Line Link Table (25 Bytes, One per Screen Row)",
    staNote: "High-byte page table for the 25 screen rows (bit 7 = 1 if start of logical line, bit 7 = 0 if 80-column continuation).",
    srcNote: "Line flags + endspace.",
  },
  {
    addr: 0x00f3, endAddr: 0x00f4, symbol: "USER", region: "ZP", prgTitle: "Pointer: Current Line in Color RAM ($D800-$DBE7)",
    staNote: "16-bit pointer to the Color RAM row matching the current cursor screen line in PNT ($D1-$D2).",
    srcNote: "Screen editor color IP.",
  },
  {
    addr: 0x00f5, endAddr: 0x00fa, symbol: "KEYTAB / RIBUF / ROBUF", region: "ZP", prgTitle: "Keyboard Decode Table Vector ($F5-$F6) & RS-232 Buffer Pointers",
    staNote: "$F5-$F6 KEYTAB points to active keycode-to-PETSCII table ($EB81 unshifted, $EBC2 shifted, $EC03 C=, $EC78 CTRL). $F7-$F8 RIBUF and $F9-$FA ROBUF point to RS-232 256-byte buffers (free for ML if RS-232 is not used).",
  },
  {
    addr: 0x00fb, endAddr: 0x00fe, symbol: "FREKZP", region: "ZP", prgTitle: "Four Free Zero-Page Bytes for User Machine Language ($FB-$FE)",
    staNote: "4 contiguous Zero-Page bytes ($FB, $FC, $FD, $FE) untouched by both BASIC and KERNAL (ideal for two 16-bit indirect pointers).",
    srcNote: "Free KERNAL zero page.",
    mapc64Note: "Guaranteed untouched by BASIC and KERNAL routines.",
  },
  {
    addr: 0x00ff, endAddr: 0x010a, symbol: "BASZPT", region: "ZP", prgTitle: "BASIC Floating-Point to ASCII Conversion Work Area",
    staNote: "12-byte buffer ($00FF-$010A) used by FOUT to format numbers and TI$ strings.",
  },

  // Stack & System Work RAM ($0100 - $03FF)
  {
    addr: 0x0100, endAddr: 0x01ff, symbol: "STACK", region: "STACK", prgTitle: "6510 Hardware Stack Page ($0100-$01FF, 256 Bytes)",
    staNote: "LIFO processor stack growing downward from $01FF to $0100 ($0100-$013E is also used as BAD tape error log during cassette loads).",
    mapc64Note: "Used by JSR/RTS, PHA/PLA, PHP/PLP, IRQ/NMI/RTI and BASIC FOR (18 bytes) / GOSUB (5 bytes) frames.",
  },
  {
    addr: 0x0200, endAddr: 0x0258, symbol: "BUF", region: "WORK", prgTitle: "BASIC Line Editor Input Buffer (89 Bytes)",
    staNote: "Stores the 80-character logical line entered from the screen before tokenization.",
    srcNote: "BASIC/MONITOR buffer. Type-in stored here. Direct statements execute out of here.",
  },
  {
    addr: 0x0259, endAddr: 0x0276, symbol: "LAT / FAT / SAT", region: "WORK", prgTitle: "KERNAL Open File Tables: Logical ($0259), Device ($0263), Secondary ($026D)",
    staNote: "Three 10-byte tables indexed by 0..LDTND-1 ($0098) holding Logical File Number (LAT), Device Number (FAT) and Secondary Address (SAT).",
  },
  {
    addr: 0x0277, endAddr: 0x0280, symbol: "KEYD", region: "WORK", prgTitle: "Keyboard FIFO Buffer Queue (10 Bytes)",
    staNote: "10-byte FIFO queue populated by SCNKEY ($FF9F) during IRQ and consumed by GETIN ($FFE4). Number of queued bytes is in NDX ($00C6).",
    srcNote: "IRQ keyboard buffer.",
  },
  {
    addr: 0x0281, endAddr: 0x0284, symbol: "MEMSTR / MEMSIZ", region: "WORK", prgTitle: "OS Pointers to Bottom ($0281=$0800) and Top ($0283=$A000) of User RAM", defaultVal: "$0800 / $A000",
    staNote: "Read or modified via KERNAL MEMBOT ($FF9C) and MEMTOP ($FF99).",
  },
  {
    addr: 0x0286, symbol: "COLOR", region: "WORK", prgTitle: "Current Text Foreground Color (0-15)", defaultVal: "$0E (Light Blue)",
    staNote: "Active character color nybble ($00-$0F) written to Color RAM ($D800+) by CHROUT ($FFD2).",
    srcNote: "Active color nybble.",
  },
  {
    addr: 0x0287, symbol: "GDCOL", region: "WORK", prgTitle: "Color of Character Under Cursor",
    staNote: "Saved Color RAM nybble ($00-$0F) under the blinking cursor.",
  },
  {
    addr: 0x0288, symbol: "HIBASE", region: "WORK", prgTitle: "High Byte (Page) of Screen Memory for KERNAL Editor", defaultVal: "$04 ($0400)",
    staNote: "High byte of Screen RAM base used by the KERNAL screen editor (default $04 -> $0400). Must be updated along with $D018 and $DD00 when relocating Screen RAM for KERNAL text output.",
    srcNote: "Base location of screen (top).",
  },
  {
    addr: 0x0289, endAddr: 0x0292, symbol: "XMAX / RPTFLG / SHFLAG / KEYLOG / MODE", region: "WORK", prgTitle: "Keyboard Buffer Size, Key Repeat & Shift/C=/CTRL Flags",
    staNote: "$0289 XMAX (max buffer size, default 10); $028A RPTFLG ($80=all keys repeat, $40=none, $00=cursors/space); $028D SHFLAG (Bit 0=Shift, Bit 1=C=, Bit 2=CTRL); $028F-$0290 KEYLOG vector ($EB48); $0291 MODE ($80=disable Shift+C= charset toggle, $00=enable); $0292 AUTODN.",
  },
  {
    addr: 0x0293, endAddr: 0x02a5, symbol: "M51CTR..LINTMP", region: "WORK", prgTitle: "RS-232 Software 6551 Registers & Cassette IRQ Temps ($029F-$02A0 IRQTMP)",
    staNote: "Mock 6551 UART control/command/status registers ($0293-$029E) and cassette IRQ vector backup ($029F-$02A0).",
  },
  {
    addr: 0x02a6, symbol: "PALNTS", region: "WORK", prgTitle: "Video Standard Flag: $01 = PAL (50 Hz), $00 = NTSC (60 Hz)",
    staNote: "Set during CINT ($FF81) by testing raster line 311: $01 = PAL (312 lines, 985.248 kHz), $00 = NTSC (262/263 lines, 1022.727 kHz).",
    srcNote: "PAL vs NTSC flag: 0=NTSC, 1=PAL.",
  },
  {
    addr: 0x02a7, endAddr: 0x02ff, symbol: "FREE_02A7", region: "WORK", prgTitle: "Unused OS Work RAM (89 Free Bytes for Machine Language / Sprite Block 11)",
    staNote: "89 contiguous free bytes ($02A7-$02FF) untouched by BASIC, KERNAL and cassette I/O. $02C0-$02FF (704-767) aligns to VIC-II Sprite Pointer #11 in Bank 0.",
    mapc64Note: "Ideal for short resident routines or sprite block 11 without being overwritten by tape operations.",
  },
  {
    addr: 0x0300, endAddr: 0x030b, symbol: "IERROR..IEVAL", region: "VECTORS", prgTitle: "BASIC Indirect RAM Vectors (IERROR, IMAIN, ICRNCH, IQPLOP, IGONE, IEVAL)",
    staNote: "$0300 IERROR ($E38B), $0302 IMAIN ($A483), $0304 ICRNCH ($A57C), $0306 IQPLOP ($A71A), $0308 IGONE ($A7E4), $030A IEVAL ($AE86).",
  },
  {
    addr: 0x030c, endAddr: 0x030f, symbol: "SAREG / SXREG / SYREG / SPREG", region: "VECTORS", prgTitle: "CPU Register Pass/Return Area for BASIC SYS Command",
    staNote: "$030C = A, $030D = X, $030E = Y, $030F = P. Loaded into CPU registers before BASIC jumps to SYS address, and written back when the ML routine executes RTS.",
  },
  {
    addr: 0x0314, endAddr: 0x0315, symbol: "CINV", region: "VECTORS", prgTitle: "Vector: Hardware IRQ Interrupt Service Routine", defaultVal: "$EA31",
    staNote: "RAM indirect vector used when KERNAL ROM is banked in ($FFFE points to $FF48, which saves A/X/Y and executes JMP ($0314)). Default: $EA31 (or $EA81 to return cleanly without keyboard/cursor scan).",
    srcNote: "IRQ RAM vector.",
  },
  {
    addr: 0x0316, endAddr: 0x0317, symbol: "CBINV", region: "VECTORS", prgTitle: "Vector: BRK Instruction Interrupt Service Routine", defaultVal: "$FE66",
    staNote: "Executed when the 6510 IRQ handler detects the Break flag (B=1) in the pushed status byte on the stack. Default: $FE66 (warm start).",
    srcNote: "BRK instr RAM vector.",
  },
  {
    addr: 0x0318, endAddr: 0x0319, symbol: "NMINV", region: "VECTORS", prgTitle: "Vector: Non-Maskable Interrupt (NMI / RESTORE Key / CIA2)", defaultVal: "$FE47",
    staNote: "RAM indirect vector jumped through by the KERNAL NMI entry at $FE43. Pointing $0318/$0319 to an RTI instruction disables Run/Stop + Restore while KERNAL is banked in.",
    srcNote: "NMI RAM vector.",
  },
  {
    addr: 0x031a, endAddr: 0x0333, symbol: "IOPEN..ISAVE", region: "VECTORS", prgTitle: "KERNAL Indirect I/O Vector Table (13 Vectors)",
    staNote: "$031A IOPEN ($F34A), $031C ICLOSE ($F291), $031E ICHKIN ($F20E), $0320 ICKOUT ($F250), $0322 ICLRCH ($F333), $0324 IBASIN ($F157), $0326 IBSOUT ($F1CA), $0328 ISTOP ($F6ED), $032A IGETIN ($F13E), $032C ICLALL ($F32F), $032E USRCMD ($FE66), $0330 ILOAD ($F4A5), $0332 ISAVE ($F5ED).",
  },
  {
    addr: 0x033c, endAddr: 0x03fb, symbol: "TBUFFR", region: "VECTORS", prgTitle: "Cassette I/O Buffer (192 Bytes, Sprite Blocks 13-15)",
    staNote: "192-byte datasette buffer (828-1019). Frequently used for small ML routines or 3 sprite shapes (blocks 13, 14, 15 in VIC Bank 0) when tape is not used.",
    srcNote: "Cassette data buffer.",
  },
  {
    addr: 0x03fc, endAddr: 0x03ff, symbol: "FREE_03FC", region: "VECTORS", prgTitle: "Unused Bytes Above Tape Buffer (4 Bytes)",
    staNote: "4 unused bytes between TBUFFR and Screen RAM.",
  },

  // Screen RAM, BASIC RAM/ROM & High RAM ($0400 - $CFFF)
  {
    addr: 0x0400, endAddr: 0x07e7, symbol: "SCREEN_RAM", region: "RAM", prgTitle: "Default Video Matrix (Screen RAM, 40×25 = 1000 Bytes)",
    staNote: "Default 1000-byte character screen matrix (25 rows of 40 screen codes; foreground colors live in Color RAM at $D800-$DBE7).",
  },
  {
    addr: 0x07f8, endAddr: 0x07ff, symbol: "SPRITE_PTRS", region: "RAM", prgTitle: "Default Sprite Shape Data Pointers (Sprites 0-7)",
    staNote: "Last 8 bytes of the active 1 KB Screen Matrix ($07F8 = Sprite 0 .. $07FF = Sprite 7). Each byte multiplied by 64 ($40) gives the offset of the 64-byte sprite block inside the active 16 KB VIC-II bank.",
  },
  {
    addr: 0x0800, endAddr: 0x9fff, symbol: "BASIC_RAM", region: "RAM", prgTitle: "Main User / BASIC Program RAM (38,911 Bytes, $0801-$9FFF)",
    staNote: "$0800 must be $00; BASIC tokenized lines start at $0801 (typically a 12-byte SYS stub such as 10 SYS 2061 followed by machine code and assets).",
  },
  {
    addr: 0xa000, endAddr: 0xbfff, symbol: "BASIC_ROM / RAM", region: "ROM", prgTitle: "BASIC V2 Interpreter ROM (8 KB) or Underlying RAM",
    staNote: "Reads BASIC V2 ROM when $01 bits 0-1 = %11; reads underlying RAM when $01 bit 0 (LORAM) = 0 (e.g. $01 = $36). Writes to $A000-$BFFF always go to the underlying RAM even when BASIC ROM is visible.",
  },
  {
    addr: 0xc000, endAddr: 0xcfff, symbol: "UPPER_RAM", region: "RAM", prgTitle: "Upper 4 KB Free RAM (49152-53247, Always Mapped as RAM)",
    staNote: "4096 bytes of contiguous RAM never shadowed by ROM or I/O. Ideal for interrupt handlers, music players ($C000) or graphics in VIC Bank 3 ($C000-$FFFF).",
  },
  {
    addr: 0xde00, endAddr: 0xdfff, symbol: "IO1 / IO2", region: "IO", prgTitle: "Cartridge Expansion Port I/O Blocks: I/O 1 ($DE00-$DEFF) & I/O 2 ($DF00-$DFFF)",
    staNote: "Two 256-byte memory-mapped I/O pages decoded on the expansion port (/IO1 and /IO2 lines) for REU ($DF00-$DF0A), GeoRAM, Action Replay, Ethernet and Dual SID.",
  },
  {
    addr: 0xe000, endAddr: 0xffff, symbol: "KERNAL_ROM / RAM", region: "ROM", prgTitle: "KERNAL Operating System ROM (8 KB) or Underlying RAM",
    staNote: "Reads KERNAL ROM when $01 bit 1 (HIRAM) = 1; reads underlying RAM when $01 = $35 or $34. Writes always go to the underlying RAM. Contains the 6510 hardware vectors at $FFFA-$FFFF.",
  },
];

export const C64_KERNAL_API_DATA: C64KernalRefRow[] = [
  {
    addr: 0xff81, name: "SCINIT", alias: "CINT", cat: "screen", catLabel: "Screen & Editor", realAddr: "$FF5B",
    input: "None", output: "None", regs: "A, X, Y", stack: "4 bytes",
    staSummary: "Initialize VIC-II; restore default I/O to keyboard/screen; clear screen; detect PAL/NTSC ($02A6) and start 60 Hz CIA1 timer.",
    prgNote: "Sets up the VIC-II video controller for normal text operation and initializes the KERNAL screen editor ($00D9-$00F2 line link table).",
    mapc64Note: "Calls $E518 to reset VIC-II registers, clear screen and home cursor, then tests raster line 311 to set PAL ($01) or NTSC ($00) in $02A6.",
    example: "jsr $ff81 ; SCINIT / CINT",
  },
  {
    addr: 0xff84, name: "IOINIT", cat: "system", catLabel: "System & Reset", realAddr: "$FDA3",
    input: "None", output: "None", regs: "A, X", stack: "2 bytes",
    staSummary: "Initialize CIA #1 and CIA #2, silence SID volume ($D418=0), set 6510 port ($00=$2F, $01=$37) and start 60 Hz IRQ timer.",
    prgNote: "Initializes all I/O devices and routines; normally called during cartridge or system cold start.",
    example: "jsr $ff84 ; IOINIT",
  },
  {
    addr: 0xff87, name: "RAMTAS", cat: "memory", catLabel: "Memory & Vectors", realAddr: "$FD50",
    input: "None", output: "None", regs: "A, X, Y", stack: "2 bytes",
    staSummary: "Clear $0002-$0101 and $0200-$03FF; test RAM to set MEMSTR ($0800) and MEMSIZ ($A000); set HIBASE=$04 ($0400) and TAPE1=$033C.",
    prgNote: "Performs non-destructive RAM test from $0400 upward until ROM is encountered and initializes OS memory pointers.",
    example: "jsr $ff87 ; RAMTAS",
  },
  {
    addr: 0xff8a, name: "RESTOR", cat: "memory", catLabel: "Memory & Vectors", realAddr: "$FD15",
    input: "None", output: "None", regs: "A, X, Y", stack: "2 bytes",
    staSummary: "Restore default KERNAL and interrupt RAM vectors at $0314-$0333 from the ROM table at $FD30.",
    prgNote: "Resets all 16 indirect system and I/O vectors in Page 3 to their factory KERNAL defaults.",
    example: "jsr $ff8a ; RESTOR",
  },
  {
    addr: 0xff8d, name: "VECTOR", cat: "memory", catLabel: "Memory & Vectors", realAddr: "$FD1A",
    input: "C=1: read $0314-$0333 into (X/Y); C=0: copy (X/Y) into $0314-$0333", output: "None", regs: "A, Y", stack: "2 bytes",
    staSummary: "Save (C=1) or restore (C=0) the 32-byte RAM vector table ($0314-$0333) to/from the user buffer pointed to by X (low) and Y (high).",
    mapc64Note: "Does not disable interrupts internally; execute SEI before calling with C=0 and CLI afterwards.",
    example: "ldx #<user_vecs\nldy #>user_vecs\nsec       ; C=1 copies $0314-$0333 to user_vecs\njsr $ff8d ; VECTOR",
  },
  {
    addr: 0xff90, name: "SETMSG", cat: "system", catLabel: "System & Reset", realAddr: "$FE18",
    input: "A = message flags (Bit 7=$80 errors, Bit 6=$40 control, $00=quiet)", output: "None", regs: "A", stack: "2 bytes",
    staSummary: "Set KERNAL message display flag at $009D (MSGFLG).",
    prgNote: "Bit 7 = 1 enables KERNAL error messages ('I/O ERROR'); Bit 6 = 1 enables control messages ('SEARCHING FOR', 'LOADING'); $00 suppresses both.",
    example: "lda #$00  ; suppress all KERNAL messages\njsr $ff90 ; SETMSG",
  },
  {
    addr: 0xff93, name: "SECOND", alias: "LSTNSA", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EDB9",
    prep: "LISTEN ($FFB1)", input: "A = secondary address (ORed with $60)", output: "Status in ST ($0090)", regs: "A", stack: "8 bytes",
    staSummary: "Send LISTEN secondary address to a device on the IEC serial bus (must call LISTEN first).",
    example: "lda #$08\njsr $ffb1 ; LISTEN device 8\nlda #$6f  ; channel 15 ($60 | 15)\njsr $ff93 ; SECOND",
  },
  {
    addr: 0xff96, name: "TKSA", alias: "TALKSA", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EDC7",
    prep: "TALK ($FFB4)", input: "A = secondary address (ORed with $60)", output: "Status in ST ($0090)", regs: "A", stack: "8 bytes",
    staSummary: "Send TALK secondary address to a device on the IEC serial bus (must call TALK first).",
    example: "lda #$08\njsr $ffb4 ; TALK device 8\nlda #$6f  ; channel 15\njsr $ff96 ; TKSA",
  },
  {
    addr: 0xff99, name: "MEMTOP", cat: "memory", catLabel: "Memory & Vectors", realAddr: "$FE25",
    input: "C=1: read top of RAM; C=0: set top of RAM to X (low) / Y (high)", output: "X/Y = top of RAM ($0283-$0284)", regs: "X, Y", stack: "2 bytes",
    staSummary: "Read (C=1) or set (C=0) the OS top-of-memory pointer at $0283-$0284 (MEMSIZ, default $A000).",
    example: "sec\njsr $ff99 ; MEMTOP -> X=low, Y=high",
  },
  {
    addr: 0xff9c, name: "MEMBOT", cat: "memory", catLabel: "Memory & Vectors", realAddr: "$FE34",
    input: "C=1: read bottom of RAM; C=0: set bottom of RAM to X (low) / Y (high)", output: "X/Y = bottom of RAM ($0281-$0282)", regs: "X, Y", stack: "2 bytes",
    staSummary: "Read (C=1) or set (C=0) the OS bottom-of-memory pointer at $0281-$0282 (MEMSTR, default $0800).",
    example: "sec\njsr $ff9c ; MEMBOT -> X=low, Y=high",
  },
  {
    addr: 0xff9f, name: "SCNKEY", cat: "screen", catLabel: "Screen & Editor", realAddr: "$EA87",
    input: "None", output: "Updates $00CB (SFDX), $028D (SHFLAG) and keyboard queue $0277", regs: "A, X, Y", stack: "5 bytes",
    staSummary: "Scan the 8x8 keyboard matrix via CIA #1 ($DC00/$DC01) and push any new PETSCII keystroke into the keyboard buffer.",
    prgNote: "Called automatically by the 60 Hz KERNAL IRQ; call manually from custom IRQ handlers if the standard KERNAL IRQ is bypassed.",
    example: "jsr $ff9f ; SCNKEY",
  },
  {
    addr: 0xffa2, name: "SETTMO", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$FE21",
    input: "A = timeout flag ($0285 TIMOUT)", output: "None", regs: "None", stack: "2 bytes",
    staSummary: "Set IEEE-488 / serial bus timeout flag at $0285.",
    example: "lda #$00\njsr $ffa2 ; SETTMO",
  },
  {
    addr: 0xffa5, name: "ACPTR", alias: "IECIN", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EE13",
    prep: "TALK ($FFB4), TKSA ($FF96)", input: "None", output: "A = byte read from serial bus", regs: "A, X", stack: "13 bytes",
    staSummary: "Read one byte from the active TALKing device on the IEC serial bus using full handshaking.",
    example: "jsr $ffa5 ; ACPTR / IECIN\nsta buffer,y",
  },
  {
    addr: 0xffa8, name: "CIOUT", alias: "IECOUT", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EDDD",
    prep: "LISTEN ($FFB1), SECOND ($FF93)", input: "A = byte to transmit", output: "Status in ST ($0090)", regs: "None (A preserved)", stack: "5 bytes",
    staSummary: "Buffer and transmit one byte to the active LISTENing device on the IEC serial bus (deferred by 1 byte so UNLSN can assert EOI on the final byte).",
    example: "lda #'I'\njsr $ffa8 ; CIOUT / IECOUT",
  },
  {
    addr: 0xffab, name: "UNTLK", alias: "UNTALK", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EDEF",
    input: "None", output: "None", regs: "A", stack: "8 bytes",
    staSummary: "Send UNTALK ($5F) command on the IEC serial bus to stop the current TALKer.",
    example: "jsr $ffab ; UNTLK",
  },
  {
    addr: 0xffae, name: "UNLSN", alias: "UNLSTN", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$EDFE",
    input: "None", output: "None", regs: "A", stack: "8 bytes",
    staSummary: "Flush any buffered byte with EOI and send UNLISTEN ($3F) command on the IEC serial bus.",
    example: "jsr $ffae ; UNLSN",
  },
  {
    addr: 0xffb1, name: "LISTEN", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$ED0C",
    input: "A = device number (0-31, e.g. 8 for disk drive)", output: "Status in ST ($0090)", regs: "A", stack: "8 bytes",
    staSummary: "OR device number in A with $20 and send LISTEN command over the IEC serial bus.",
    example: "lda #$08  ; drive 8\njsr $ffb1 ; LISTEN",
  },
  {
    addr: 0xffb4, name: "TALK", cat: "serial", catLabel: "Low-Level IEC Bus", realAddr: "$ED09",
    input: "A = device number (0-31, e.g. 8 for disk drive)", output: "Status in ST ($0090)", regs: "A", stack: "8 bytes",
    staSummary: "OR device number in A with $40 and send TALK command over the IEC serial bus.",
    example: "lda #$08  ; drive 8\njsr $ffb4 ; TALK",
  },
  {
    addr: 0xffb7, name: "READST", cat: "io", catLabel: "High-Level File I/O", realAddr: "$FE07",
    input: "None", output: "A = I/O status byte ($0090 ST, or $0297 RSSTAT if RS-232)", regs: "A", stack: "2 bytes",
    staSummary: "Return current I/O status word in A (Bit 6 = $40 EOF/EOI, Bit 7 = $80 device not present, Bits 0-1 = timeout).",
    example: "jsr $ffb7 ; READST\nand #$40  ; check Bit 6 (EOF)\nbne eof_reached",
  },
  {
    addr: 0xffba, name: "SETLFS", cat: "io", catLabel: "High-Level File I/O", realAddr: "$FE00",
    input: "A = logical file ($B8), X = device ($BA, 8=disk), Y = secondary addr ($B9)", output: "None", regs: "None", stack: "2 bytes",
    staSummary: "Set logical file number (A), device number (X) and secondary address (Y: 0=relocate load, 1=header address load, 15=command channel) for OPEN/LOAD/SAVE.",
    example: "lda #$01  ; logical file 1\nldx #$08  ; device 8 (1541 disk)\nldy #$01  ; SA=1 (use file header load address)\njsr $ffba ; SETLFS",
  },
  {
    addr: 0xffbd, name: "SETNAM", cat: "io", catLabel: "High-Level File I/O", realAddr: "$FDF9",
    input: "A = filename length ($B7), X = pointer low ($BB), Y = pointer high ($BC)", output: "None", regs: "None", stack: "2 bytes",
    staSummary: "Set filename length and 16-bit pointer for subsequent OPEN, LOAD or SAVE call (pass A=0 for no filename).",
    example: "lda #fname_end-fname\nldx #<fname\nldy #>fname\njsr $ffbd ; SETNAM",
  },
  {
    addr: 0xffc0, name: "OPEN", cat: "io", catLabel: "High-Level File I/O", realAddr: "($031A) → $F34A",
    prep: "SETLFS ($FFBA), SETNAM ($FFBD)", input: "None", output: "C=1 on error (A = error code)", regs: "A, X, Y", stack: "2+ bytes",
    staSummary: "Open a logical file configured by SETLFS and SETNAM via indirect vector ($031A).",
    example: "jsr $ffc0 ; OPEN\nbcs io_error",
  },
  {
    addr: 0xffc3, name: "CLOSE", cat: "io", catLabel: "High-Level File I/O", realAddr: "($031C) → $F291",
    input: "A = logical file number to close", output: "None", regs: "A, X, Y", stack: "2+ bytes",
    staSummary: "Close the logical file specified in A and remove its entry from LAT/FAT/SAT ($0259-$0276).",
    example: "lda #$01\njsr $ffc3 ; CLOSE",
  },
  {
    addr: 0xffc6, name: "CHKIN", cat: "io", catLabel: "High-Level File I/O", realAddr: "($031E) → $F20E",
    prep: "OPEN ($FFC0)", input: "X = logical file number", output: "C=1 on error (A = error code)", regs: "A, X", stack: "None",
    staSummary: "Assign open logical file X as the active input channel ($0099 DFLTN); sends TALK + TKSA if serial device.",
    example: "ldx #$01\njsr $ffc6 ; CHKIN",
  },
  {
    addr: 0xffc9, name: "CHKOUT", cat: "io", catLabel: "High-Level File I/O", realAddr: "($0320) → $F250",
    prep: "OPEN ($FFC0)", input: "X = logical file number", output: "C=1 on error (A = error code)", regs: "A, X", stack: "4+ bytes",
    staSummary: "Assign open logical file X as the active output channel ($009A DFLTO); sends LISTEN + SECOND if serial device.",
    example: "ldx #$01\njsr $ffc9 ; CHKOUT",
  },
  {
    addr: 0xffcc, name: "CLRCHN", cat: "io", catLabel: "High-Level File I/O", realAddr: "($0322) → $F333",
    input: "None", output: "None", regs: "A, X", stack: "9 bytes",
    staSummary: "Send UNTALK/UNLISTEN to active serial channels and restore default I/O devices (DFLTN=0 keyboard, DFLTO=3 screen).",
    example: "jsr $ffcc ; CLRCHN",
  },
  {
    addr: 0xffcf, name: "CHRIN", alias: "BASIN", cat: "io", catLabel: "High-Level File I/O", realAddr: "($0324) → $F157",
    input: "None", output: "A = byte read (C=1 on error)", regs: "A, Y (X preserved on screen/serial)", stack: "7+ bytes",
    staSummary: "Read one byte from the active input channel into A. When input is the keyboard/screen, blinks cursor and reads an entire line until RETURN.",
    example: "jsr $ffcf ; CHRIN / BASIN",
  },
  {
    addr: 0xffd2, name: "CHROUT", alias: "BSOUT", cat: "screen", catLabel: "Screen & Editor", realAddr: "($0326) → $F1CA",
    input: "A = PETSCII character / byte to output", output: "C=1 on error", regs: "None (X, Y preserved)", stack: "8+ bytes",
    staSummary: "Write the byte in A to the active output channel (screen by default, interpreting PETSCII colors, cursor controls and $93 clear screen).",
    example: "lda #$93  ; PETSCII CLEAR\njsr $ffd2 ; CHROUT",
  },
  {
    addr: 0xffd5, name: "LOAD", cat: "io", catLabel: "High-Level File I/O", realAddr: "($0330) → $F49E",
    prep: "SETLFS ($FFBA), SETNAM ($FFBD)", input: "A = 0 (Load) or 1 (Verify); X/Y = load addr if SA=0", output: "X/Y = end address + 1; C=1 on error (A = error code)", regs: "A, X, Y", stack: "None",
    staSummary: "Load (A=0) or verify (A=1) a file from tape or disk into RAM. With SA=1 in SETLFS, loads to the 2-byte header address in the file; with SA=0, loads to X (low) / Y (high).",
    example: "lda #$00  ; 0 = LOAD\nldx #$00\nldy #$20  ; target $2000 (when SA=0)\njsr $ffd5 ; LOAD\nbcs load_err",
  },
  {
    addr: 0xffd8, name: "SAVE", cat: "io", catLabel: "High-Level File I/O", realAddr: "($0332) → $F5DD",
    prep: "SETLFS ($FFBA), SETNAM ($FFBD)", input: "A = ZP address of 16-bit start pointer; X/Y = end address + 1", output: "C=1 on error (A = error code)", regs: "A, X, Y", stack: "None",
    staSummary: "Save RAM from the 16-bit start address stored at zero-page location (A) up to X (low) / Y (high) minus 1.",
    example: "lda #$fb        ; ZP pointer at $FB/$FC holds start addr\nldx #<end_addr\nldy #>end_addr\njsr $ffd8       ; SAVE",
  },
  {
    addr: 0xffdb, name: "SETTIM", cat: "system", catLabel: "System & Reset", realAddr: "$F6E4",
    input: "A = LSB ($A2), X = middle ($A1), Y = MSB ($A0)", output: "None", regs: "None", stack: "2 bytes",
    staSummary: "Set the 24-bit software jiffy clock at $00A0-$00A2 (disables interrupts while writing).",
    example: "lda #$00\nldx #$00\nldy #$00\njsr $ffdb ; SETTIM (reset jiffy clock)",
  },
  {
    addr: 0xffde, name: "RDTIM", cat: "system", catLabel: "System & Reset", realAddr: "$F6DD",
    input: "None", output: "A = LSB ($A2), X = middle ($A1), Y = MSB ($A0)", regs: "A, X, Y", stack: "2 bytes",
    staSummary: "Read the 24-bit software jiffy clock ($00A0-$00A2) into Y (MSB), X (middle) and A (LSB).",
    example: "jsr $ffde ; RDTIM -> A = $A2 jiffy tick",
  },
  {
    addr: 0xffe1, name: "STOP", cat: "system", catLabel: "System & Reset", realAddr: "($0328) → $F6ED",
    input: "None", output: "Z=1 (BEQ) and C=1 if RUN/STOP pressed", regs: "A (X modified if pressed)", stack: "2 bytes",
    staSummary: "Check the RUN/STOP indicator at $0091 (STKEY); if pressed ($7F), calls CLRCHN, clears the keyboard queue and returns with Z=1.",
    example: "jsr $ffe1 ; STOP\nbeq stop_pressed",
  },
  {
    addr: 0xffe4, name: "GETIN", cat: "screen", catLabel: "Screen & Editor", realAddr: "($032A) → $F13E",
    input: "None", output: "A = PETSCII char ($00 if keyboard queue is empty)", regs: "A, X, Y", stack: "7+ bytes",
    staSummary: "Non-blocking read of one character from the keyboard queue ($0277-$0280) or active input channel. Returns A=$00 immediately if no key is waiting.",
    example: "jsr $ffe4 ; GETIN\nbeq no_key",
  },
  {
    addr: 0xffe7, name: "CLALL", cat: "io", catLabel: "High-Level File I/O", realAddr: "($032C) → $F32F",
    input: "None", output: "None", regs: "A, X", stack: "11 bytes",
    staSummary: "Clear the open file table ($0098 LDTND = 0) and call CLRCHN ($FFCC) to reset default I/O channels.",
    example: "jsr $ffe7 ; CLALL",
  },
  {
    addr: 0xffea, name: "UDTIM", cat: "system", catLabel: "System & Reset", realAddr: "$F69B",
    input: "None", output: "Updates $00A0-$00A2 (TIME) and $0091 (STKEY)", regs: "A, X", stack: "2 bytes",
    staSummary: "Increment the 24-bit jiffy clock ($00A0-$00A2, wrapping at 24h) and scan keyboard row 7 to update STKEY ($0091).",
    example: "jsr $ffea ; UDTIM",
  },
  {
    addr: 0xffed, name: "SCREEN", cat: "screen", catLabel: "Screen & Editor", realAddr: "$E505",
    input: "None", output: "X = columns (40 / $28), Y = rows (25 / $19)", regs: "X, Y", stack: "2 bytes",
    staSummary: "Return screen dimensions in X (40 columns) and Y (25 rows).",
    example: "jsr $ffed ; SCREEN -> X=40, Y=25",
  },
  {
    addr: 0xfff0, name: "PLOT", cat: "screen", catLabel: "Screen & Editor", realAddr: "$E50A",
    input: "C=1: read cursor; C=0: set cursor to X = row (0-24), Y = column (0-39)", output: "X = row ($D6), Y = column ($D3)", regs: "A, X, Y", stack: "2 bytes",
    staSummary: "Read (C=1) or set (C=0) the text cursor row (X: 0-24) and column (Y: 0-39) and update screen/color pointers ($D1-$D2, $F3-$F4).",
    example: "ldx #12   ; row 12\nldy #10   ; col 10\nclc       ; C=0 sets cursor\njsr $fff0 ; PLOT",
  },
  {
    addr: 0xfff3, name: "IOBASE", cat: "system", catLabel: "System & Reset", realAddr: "$E500",
    input: "None", output: "X = $00, Y = $DC ($DC00 CIA #1 base address)", regs: "X, Y", stack: "2 bytes",
    staSummary: "Return the base address of memory-mapped I/O devices (CIA #1 at $DC00) in X (low) and Y (high).",
    example: "jsr $fff3 ; IOBASE -> Y/X = $DC00",
  },
];

export const C64_IO_COMMENTARIES: Record<number, { prgNote: string; mapc64Note: string; defaultVal?: string }> = {
  0xd000: { prgNote: "Sprite 0 X Position (bits 0-7; bit 8 is bit 0 of $D010).", mapc64Note: "Visible horizontal range on a 40-column screen is X = 24 ($18) to 343 ($0157)." },
  0xd001: { prgNote: "Sprite 0 Y Position (0-255).", mapc64Note: "Visible vertical range on a 25-row screen is Y = 50 ($32) to 249 ($F9)." },
  0xd010: { prgNote: "Sprites 0-7 X Position MSB (Bit 8 of X coordinate, 1 bit per sprite).", mapc64Note: "Setting bit N adds 256 to Sprite N's horizontal coordinate, extending X range to 0-511." },
  0xd011: {
    defaultVal: "$9B (%10011011)",
    prgNote: "VIC Control Register 1: Bit 7 = Raster Compare Bit 8; Bit 6 = Extended Background Color Mode (ECM); Bit 5 = Bitmap Mode (BMM); Bit 4 = Display Enable (DEN, 0=blank screen to border); Bit 3 = 24/25 Row Select (RSEL, 1=25 rows); Bits 2-0 = Y Smooth Scroll (0-7).",
    mapc64Note: "Blanking the screen (Bit 4 = 0) eliminates VIC-II badline DMA delays (~7% faster CPU execution). When setting a raster IRQ at $D012, always clear or set Bit 7 of $D011 explicitly.",
  },
  0xd012: {
    prgNote: "Read Current Raster Scanline (bits 0-7) / Write Raster Line for Compare IRQ.",
    mapc64Note: "PAL systems have 312 scanlines ($000-$137, visible $032-$0FA); NTSC systems have 263 scanlines ($000-$106). Bit 8 of the scanline is Bit 7 of $D011.",
  },
  0xd015: {
    defaultVal: "$00",
    prgNote: "Sprite Display Enable Register (Bit 0 = Sprite 0 .. Bit 7 = Sprite 7; 1 = visible).",
    mapc64Note: "Each enabled sprite on a scanline steals 2 CPU cycles for DMA fetch during horizontal blank.",
  },
  0xd016: {
    defaultVal: "$C8 (%11001000)",
    prgNote: "VIC Control Register 2: Bit 5 = Reset (always 0); Bit 4 = Multicolor Mode (MCM, 1 = 4-color double-width pixels); Bit 3 = 38/40 Column Select (CSEL, 1 = 40 cols); Bits 2-0 = X Smooth Scroll (0-7).",
    mapc64Note: "Selects 38-column mode (Bit 3 = 0) to hide coarse character shifts at the left/right borders during horizontal smooth scrolling.",
  },
  0xd017: { prgNote: "Sprites 0-7 Expand 2x Vertical (Y); 1 = double height (42 scanlines).", mapc64Note: "Doubles vertical display height of each sprite from 21 to 42 lines without requiring extra sprite data." },
  0xd018: {
    defaultVal: "$14 (%00010100)",
    prgNote: "VIC Memory Control Register: Bits 7-4 = Video Matrix (Screen RAM) offset inside active 16 KB VIC bank (value * $0400); Bits 3-1 = Character Generator / Bitmap offset inside VIC bank (value * $0800; in Bitmap mode Bit 3 selects $0000 vs $2000).",
    mapc64Note: "Default $14 places Screen RAM at +$0400 and Character ROM at +$1000 (uppercase/graphics). Writing $16 selects the lowercase/uppercase character set at +$1800.",
  },
  0xd019: {
    prgNote: "VIC Interrupt Flag Register (Bit 7 = Any enabled VIC IRQ active; Bit 3 = Light Pen; Bit 2 = Sprite-Sprite collision; Bit 1 = Sprite-Background collision; Bit 0 = Raster compare).",
    mapc64Note: "Write a 1 to the active flag bit (e.g. ASL $D019 or LDA #$01 / STA $D019) inside your IRQ handler to acknowledge the VIC-II interrupt, otherwise the IRQ will re-trigger immediately upon RTI.",
  },
  0xd01a: {
    defaultVal: "$00",
    prgNote: "VIC Interrupt Mask Register (1 = enable interrupt for Bit 0 Raster, Bit 1 Sprite-Background, Bit 2 Sprite-Sprite, Bit 3 Light Pen).",
    mapc64Note: "Set Bit 0 ($01) after disabling CIA #1 Timer IRQ ($DC0D = $7F) to drive frame-locked raster interrupts.",
  },
  0xd01b: { prgNote: "Sprite-to-Background Display Priority (Bit N = 0: Sprite N in front of foreground graphics; Bit N = 1: Sprite N behind foreground graphics, in front of background color 0).", mapc64Note: "Allows sprites to pass behind foreground text/bitmap objects for depth layering." },
  0xd01c: { prgNote: "Sprites 0-7 Multicolor Mode Select (1 = 4-color 12x21 double-width pixels; 0 = 24x21 hi-res).", mapc64Note: "In multicolor mode, bit-pairs select: 00 = transparent, 01 = $D025 (MC0), 10 = $D027+n (sprite color), 11 = $D026 (MC1)." },
  0xd01d: { prgNote: "Sprites 0-7 Expand 2x Horizontal (X); 1 = double width (48 pixels).", mapc64Note: "Doubles horizontal width of each sprite from 24 to 48 pixels." },
  0xd01e: { prgNote: "Sprite-to-Sprite Collision Latch (Bit N = 1 if Sprite N collided with another sprite; cleared automatically upon read).", mapc64Note: "Read-once hardware latch: copy to a variable if multiple bits need to be inspected." },
  0xd01f: { prgNote: "Sprite-to-Background Collision Latch (Bit N = 1 if Sprite N overlapped non-background pixels; cleared upon read).", mapc64Note: "Read-once hardware latch cleared when read." },
  0xd020: { defaultVal: "$0E (Light Blue)", prgNote: "Border Color Register (bits 0-3, color 0-15).", mapc64Note: "Sets the outer screen frame color; frequently toggled inside raster IRQs (INC $D020 / DEC $D020) as a visual CPU raster-time meter." },
  0xd021: { defaultVal: "$06 (Blue)", prgNote: "Background Color 0 (bits 0-3, color 0-15).", mapc64Note: "Primary screen background color shared across the display." },
  0xd022: { prgNote: "Background Color 1 (used in Multicolor text and Extended Background Color mode).", mapc64Note: "Selects color for bit-pair 01 in multicolor character mode, or characters 64-127 in ECM." },
  0xd023: { prgNote: "Background Color 2 (used in Multicolor text and Extended Background Color mode).", mapc64Note: "Selects color for bit-pair 10 in multicolor character mode, or characters 128-191 in ECM." },
  0xd404: { prgNote: "SID Voice 1 Control Register: Bit 7 = Noise, Bit 6 = Pulse, Bit 5 = Sawtooth, Bit 4 = Triangle, Bit 3 = Test, Bit 2 = Ring Mod (with Voice 3), Bit 1 = Sync (with Voice 3), Bit 0 = Gate.", mapc64Note: "Write waveform + Gate=1 (e.g. $21 for Sawtooth) to trigger Attack/Decay/Sustain; clear Gate=0 ($20) to start Release phase." },
  0xd418: { prgNote: "SID Volume & Filter Mode Select: Bits 3-0 = Master Volume (0-15); Bit 4 = Low-Pass; Bit 5 = Band-Pass; Bit 6 = High-Pass; Bit 7 = Disconnect Voice 3 output.", mapc64Note: "Write-only register. Always initialize bits 0-3 (e.g. LDA #$0F / STA $D418) before playing SID sound." },
  0xd800: { prgNote: "Color RAM ($D800-$DBE7, 1000 4-bit nybbles matching Screen RAM cells).", mapc64Note: "Dedicated 1000x4-bit static RAM chip wired directly to the VIC-II independent of VIC bank selection; upper 4 bits read back open-bus noise (mask with AND #$0F)." },
  0xdc00: { prgNote: "CIA #1 Data Port A: Keyboard Matrix Column Strobe & Joystick Port 2 (bits 0-3 Up/Down/Left/Right, bit 4 Fire, active low).", mapc64Note: "Reading $DC00 with bits 0-4 low (0) indicates Joystick Port 2 movement/fire; writing selects keyboard matrix columns for reading on $DC01." },
  0xdc01: { prgNote: "CIA #1 Data Port B: Keyboard Matrix Row Sense & Joystick Port 1 (bits 0-4 active low).", mapc64Note: "Reads the 8 keyboard matrix rows for the column selected in $DC00, plus Joystick Port 1." },
  0xdc0d: { prgNote: "CIA #1 Interrupt Control & Status Register (Read: latches Bit 0 Timer A, Bit 1 Timer B, Bit 2 TOD Alarm, Bit 3 Serial, Bit 4 FLAG1, Bit 7 IRQ; Write: Bit 7 = 1 sets mask bits, Bit 7 = 0 clears mask bits).", mapc64Note: "Write $7F to $DC0D to disable all CIA #1 IRQ sources, then read $DC0D once to clear any pending latch." },
  0xdd00: { defaultVal: "$03 (Bank 0: $0000-$3FFF)", prgNote: "CIA #2 Data Port A: Bits 1-0 = VIC-II 16 KB Memory Bank Select (inverted: %11=Bank 0 $0000, %10=Bank 1 $4000, %01=Bank 2 $8000, %00=Bank 3 $C000); Bits 7-3 = IEC Serial Bus lines.", mapc64Note: "Modify bits 0-1 via LDA $DD00 / AND #$FC / ORA #bank_bits / STA $DD00 so serial bus lines in bits 2-7 are preserved. Note that Character ROM is visible to VIC-II only in Bank 0 ($1000-$1FFF) and Bank 2 ($9000-$9FFF)." },
  0xdd0d: { prgNote: "CIA #2 NMI Interrupt Control & Status Register (same bit layout as $DC0D, wired to CPU /NMI line).", mapc64Note: "Write $7F to $DD0D to disable CIA #2 Timer/RS-232 NMIs." },
};

