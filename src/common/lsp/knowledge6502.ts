import {
  opcodes6502,
  illegalOpcodes6502,
  opcodes65C02,
  ca65Directives,
  ca65Functions,
  dasmPseudoOps,
  dasmMacroOps,
  dasmControlOps,
  tass64Directives,
  acmeDirectives,
  xaDirectives,
  sdasDirectives,
} from "../../parser/asmkeywords";

export interface AddressingModeInfo {
  mode: string;
  syntax: string;
  bytes: number;
  cycles: string;
}

export interface OpcodeInfo {
  mnemonic: string;
  title: string;
  summary: string;
  flags: string; // e.g. "N Z" or "N V Z C" or "-"
  illegal?: boolean;
  c02?: boolean;
  modes: AddressingModeInfo[];
}

export interface DirectiveInfo {
  name: string;        // canonical completion text, e.g. ".byte" or "!byte" or "dc.b"
  dialect: string;     // 'ca65' | '64tass' | 'acme' | 'dasm' | 'xa' | 'sdas' | 'c'
  syntax?: string;
  summary: string;
}

const MODE_PATTERNS: Record<string, { label: string; fmt: (m: string) => string; bytes: number }> = {
  imp:  { label: "Implied",     fmt: (m) => m,                 bytes: 1 },
  acc:  { label: "Accumulator", fmt: (m) => `${m} A`,          bytes: 1 },
  imm:  { label: "Immediate",   fmt: (m) => `${m} #$nn`,       bytes: 2 },
  zp:   { label: "Zero Page",   fmt: (m) => `${m} $nn`,        bytes: 2 },
  zpx:  { label: "Zero Page,X", fmt: (m) => `${m} $nn,X`,      bytes: 2 },
  zpy:  { label: "Zero Page,Y", fmt: (m) => `${m} $nn,Y`,      bytes: 2 },
  rel:  { label: "Relative",    fmt: (m) => `${m} label`,      bytes: 2 },
  abs:  { label: "Absolute",    fmt: (m) => `${m} $nnnn`,      bytes: 3 },
  abx:  { label: "Absolute,X",  fmt: (m) => `${m} $nnnn,X`,    bytes: 3 },
  aby:  { label: "Absolute,Y",  fmt: (m) => `${m} $nnnn,Y`,    bytes: 3 },
  ind:  { label: "Indirect",    fmt: (m) => `${m} ($nnnn)`,    bytes: 3 },
  izx:  { label: "Indexed,X",   fmt: (m) => `${m} ($nn,X)`,    bytes: 2 },
  izy:  { label: "Indirect,Y",  fmt: (m) => `${m} ($nn),Y`,    bytes: 2 },
};

function modes(mnemonic: string, spec: [string, string][]): AddressingModeInfo[] {
  const up = mnemonic.toUpperCase();
  return spec.map(([key, cycles]) => {
    const p = MODE_PATTERNS[key] || { label: key, fmt: (m: string) => m, bytes: 1 };
    return {
      mode: p.label,
      syntax: p.fmt(up),
      bytes: p.bytes,
      cycles,
    };
  });
}

const RAW_OPCODES_6502: Record<string, { title: string; summary: string; flags: string; modes: [string, string][] }> = {
  adc: { title: "Add with Carry", summary: "A = A + M + C (rispetta il flag Decimal D)", flags: "N V Z C", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  and: { title: "Bitwise AND with Accumulator", summary: "A = A & M", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  asl: { title: "Arithmetic Shift Left", summary: "Scorre a sinistra di 1 bit; il bit 7 entra in Carry", flags: "N Z C", modes: [["acc", "2"], ["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  bcc: { title: "Branch if Carry Clear", summary: "Salta se C = 0 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  bcs: { title: "Branch if Carry Set", summary: "Salta se C = 1 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  beq: { title: "Branch if Equal (Zero Set)", summary: "Salta se Z = 1 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  bit: { title: "Bit Test", summary: "Z = (A & M == 0); N = M.7; V = M.6", flags: "N V Z", modes: [["zp", "3"], ["abs", "4"]] },
  bmi: { title: "Branch if Minus (Negative Set)", summary: "Salta se N = 1 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  bne: { title: "Branch if Not Equal (Zero Clear)", summary: "Salta se Z = 0 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  bpl: { title: "Branch if Plus (Negative Clear)", summary: "Salta se N = 0 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  brk: { title: "Force Break / Software Interrupt", summary: "Salva PC+2 e P con B=1 sullo stack e salta a ($FFFE)", flags: "B I", modes: [["imp", "7"]] },
  bvc: { title: "Branch if Overflow Clear", summary: "Salta se V = 0 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  bvs: { title: "Branch if Overflow Set", summary: "Salta se V = 1 (+1 ciclo se salta, +2 se cambia pagina)", flags: "-", modes: [["rel", "2/3+"]] },
  clc: { title: "Clear Carry Flag", summary: "C = 0 (usato prima di ADC)", flags: "C", modes: [["imp", "2"]] },
  cld: { title: "Clear Decimal Mode", summary: "D = 0 (modalità binaria standard)", flags: "D", modes: [["imp", "2"]] },
  cli: { title: "Clear Interrupt Disable", summary: "I = 0 (abilita gli interrupt mascherabili IRQ)", flags: "I", modes: [["imp", "2"]] },
  clv: { title: "Clear Overflow Flag", summary: "V = 0", flags: "V", modes: [["imp", "2"]] },
  cmp: { title: "Compare Accumulator", summary: "Confronta A - M aggiornando N, Z, C (C=1 se A >= M)", flags: "N Z C", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  cpx: { title: "Compare X Register", summary: "Confronta X - M aggiornando N, Z, C (C=1 se X >= M)", flags: "N Z C", modes: [["imm", "2"], ["zp", "3"], ["abs", "4"]] },
  cpy: { title: "Compare Y Register", summary: "Confronta Y - M aggiornando N, Z, C (C=1 se Y >= M)", flags: "N Z C", modes: [["imm", "2"], ["zp", "3"], ["abs", "4"]] },
  dec: { title: "Decrement Memory", summary: "M = M - 1", flags: "N Z", modes: [["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  dex: { title: "Decrement X Register", summary: "X = X - 1", flags: "N Z", modes: [["imp", "2"]] },
  dey: { title: "Decrement Y Register", summary: "Y = Y - 1", flags: "N Z", modes: [["imp", "2"]] },
  eor: { title: "Bitwise Exclusive OR", summary: "A = A ^ M", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  inc: { title: "Increment Memory", summary: "M = M + 1", flags: "N Z", modes: [["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  inx: { title: "Increment X Register", summary: "X = X + 1", flags: "N Z", modes: [["imp", "2"]] },
  iny: { title: "Increment Y Register", summary: "Y = Y + 1", flags: "N Z", modes: [["imp", "2"]] },
  jmp: { title: "Jump to Address", summary: "Imposta PC all'indirizzo di destinazione", flags: "-", modes: [["abs", "3"], ["ind", "5"]] },
  jsr: { title: "Jump to Subroutine", summary: "Salva PC+2 sullo stack e salta alla subroutine", flags: "-", modes: [["abs", "6"]] },
  lda: { title: "Load Accumulator", summary: "Carica un byte in A", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  ldx: { title: "Load X Register", summary: "Carica un byte nel registro indice X", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpy", "4"], ["abs", "4"], ["aby", "4+"]] },
  ldy: { title: "Load Y Register", summary: "Carica un byte nel registro indice Y", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"]] },
  lsr: { title: "Logical Shift Right", summary: "Scorre a destra di 1 bit; il bit 0 entra in Carry, bit 7 = 0", flags: "N Z C", modes: [["acc", "2"], ["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  nop: { title: "No Operation", summary: "Nessuna operazione (2 cicli)", flags: "-", modes: [["imp", "2"]] },
  ora: { title: "Bitwise OR with Accumulator", summary: "A = A | M", flags: "N Z", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  pha: { title: "Push Accumulator", summary: "Salva A sullo stack ($0100 + SP)", flags: "-", modes: [["imp", "3"]] },
  php: { title: "Push Processor Status", summary: "Salva i flag P sullo stack (con bit B e - impostati a 1)", flags: "-", modes: [["imp", "3"]] },
  pla: { title: "Pull Accumulator", summary: "Estrae un byte dallo stack in A", flags: "N Z", modes: [["imp", "4"]] },
  plp: { title: "Pull Processor Status", summary: "Ripristina i flag di stato P dallo stack", flags: "N V D I Z C", modes: [["imp", "4"]] },
  rol: { title: "Rotate Left", summary: "Ruota a sinistra di 1 bit attraverso il Carry", flags: "N Z C", modes: [["acc", "2"], ["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  ror: { title: "Rotate Right", summary: "Ruota a destra di 1 bit attraverso il Carry", flags: "N Z C", modes: [["acc", "2"], ["zp", "5"], ["zpx", "6"], ["abs", "6"], ["abx", "7"]] },
  rti: { title: "Return from Interrupt", summary: "Ripristina P e PC dallo stack al termine di un IRQ/NMI", flags: "N V D I Z C", modes: [["imp", "6"]] },
  rts: { title: "Return from Subroutine", summary: "Ripristina PC dallo stack e incrementa di 1", flags: "-", modes: [["imp", "6"]] },
  sbc: { title: "Subtract with Carry", summary: "A = A - M - (1 - C) (esegue SEC prima di sottrarre senza prestito)", flags: "N V Z C", modes: [["imm", "2"], ["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "4+"], ["aby", "4+"], ["izx", "6"], ["izy", "5+"]] },
  sec: { title: "Set Carry Flag", summary: "C = 1 (usato prima di SBC)", flags: "C", modes: [["imp", "2"]] },
  sed: { title: "Set Decimal Mode", summary: "D = 1 (modalità BCD per ADC/SBC)", flags: "D", modes: [["imp", "2"]] },
  sei: { title: "Set Interrupt Disable", summary: "I = 1 (disabilita gli interrupt IRQ)", flags: "I", modes: [["imp", "2"]] },
  sta: { title: "Store Accumulator", summary: "Scrive il contenuto di A in memoria", flags: "-", modes: [["zp", "3"], ["zpx", "4"], ["abs", "4"], ["abx", "5"], ["aby", "5"], ["izx", "6"], ["izy", "6"]] },
  stx: { title: "Store X Register", summary: "Scrive il contenuto di X in memoria", flags: "-", modes: [["zp", "3"], ["zpy", "4"], ["abs", "4"]] },
  sty: { title: "Store Y Register", summary: "Scrive il contenuto di Y in memoria", flags: "-", modes: [["zp", "3"], ["zpx", "4"], ["abs", "4"]] },
  tax: { title: "Transfer A to X", summary: "X = A", flags: "N Z", modes: [["imp", "2"]] },
  tay: { title: "Transfer A to Y", summary: "Y = A", flags: "N Z", modes: [["imp", "2"]] },
  tsx: { title: "Transfer Stack Pointer to X", summary: "X = SP", flags: "N Z", modes: [["imp", "2"]] },
  txa: { title: "Transfer X to A", summary: "A = X", flags: "N Z", modes: [["imp", "2"]] },
  txs: { title: "Transfer X to Stack Pointer", summary: "SP = X (non modifica alcun flag)", flags: "-", modes: [["imp", "2"]] },
  tya: { title: "Transfer Y to A", summary: "A = Y", flags: "N Z", modes: [["imp", "2"]] },
};

const RAW_ILLEGAL_OPCODES: Record<string, { title: string; summary: string; flags: string }> = {
  slo: { title: "ASL + ORA (Undocumented)", summary: "Scorre M a sinistra di 1 bit ed esegue A = A | M", flags: "N Z C" },
  aso: { title: "ASL + ORA (Alias di SLO)", summary: "Scorre M a sinistra di 1 bit ed esegue A = A | M", flags: "N Z C" },
  rla: { title: "ROL + AND (Undocumented)", summary: "Ruota M a sinistra attraverso C ed esegue A = A & M", flags: "N Z C" },
  sre: { title: "LSR + EOR (Undocumented)", summary: "Scorre M a destra di 1 bit ed esegue A = A ^ M", flags: "N Z C" },
  lse: { title: "LSR + EOR (Alias di SRE)", summary: "Scorre M a destra di 1 bit ed esegue A = A ^ M", flags: "N Z C" },
  rra: { title: "ROR + ADC (Undocumented)", summary: "Ruota M a destra attraverso C ed esegue A = A + M + C", flags: "N V Z C" },
  sax: { title: "Store A AND X (Undocumented)", summary: "Scrive (A & X) in memoria senza modificare i flag", flags: "-" },
  aax: { title: "Store A AND X (Alias di SAX)", summary: "Scrive (A & X) in memoria senza modificare i flag", flags: "-" },
  lax: { title: "Load A and X (Undocumented)", summary: "Carica lo stesso byte sia in A sia in X", flags: "N Z" },
  dcp: { title: "DEC + CMP (Undocumented)", summary: "Decrementa M di 1 e lo confronta con A", flags: "N Z C" },
  dcm: { title: "DEC + CMP (Alias di DCP)", summary: "Decrementa M di 1 e lo confronta con A", flags: "N Z C" },
  isc: { title: "INC + SBC (Undocumented)", summary: "Incrementa M di 1 ed esegue A = A - M - (1 - C)", flags: "N V Z C" },
  isb: { title: "INC + SBC (Alias di ISC)", summary: "Incrementa M di 1 ed esegue A = A - M - (1 - C)", flags: "N V Z C" },
  anc: { title: "AND Immediate + Copy N to C (Undocumented)", summary: "A = A & imm; C = bit 7 del risultato", flags: "N Z C" },
  alr: { title: "AND Immediate + LSR (Undocumented)", summary: "A = (A & imm) >> 1", flags: "N Z C" },
  asr: { title: "AND Immediate + LSR (Alias di ALR)", summary: "A = (A & imm) >> 1", flags: "N Z C" },
  arr: { title: "AND Immediate + ROR (Undocumented)", summary: "A = (A & imm) ruotato a destra attraverso C", flags: "N V Z C" },
  sbx: { title: "CMP and DEX (Undocumented)", summary: "X = (A & X) - imm (senza borrow)", flags: "N Z C" },
  axs: { title: "CMP and DEX (Alias di SBX)", summary: "X = (A & X) - imm (senza borrow)", flags: "N Z C" },
  las: { title: "LDA/TSX AND SP (Undocumented)", summary: "A = X = SP = (M & SP)", flags: "N Z" },
  lar: { title: "LDA/TSX AND SP (Alias di LAS)", summary: "A = X = SP = (M & SP)", flags: "N Z" },
};

const OPCODE_MAP = new Map<string, OpcodeInfo>();

for (const m of opcodes6502) {
  const raw = RAW_OPCODES_6502[m];
  if (raw) {
    OPCODE_MAP.set(m, {
      mnemonic: m.toUpperCase(),
      title: raw.title,
      summary: raw.summary,
      flags: raw.flags,
      modes: modes(m, raw.modes),
    });
  }
}

for (const m of illegalOpcodes6502) {
  const raw = RAW_ILLEGAL_OPCODES[m] || {
    title: "Undocumented 6502 Opcode",
    summary: "Istruzione 6502 non documentata",
    flags: "N Z",
  };
  OPCODE_MAP.set(m, {
    mnemonic: m.toUpperCase(),
    title: raw.title,
    summary: raw.summary,
    flags: raw.flags,
    illegal: true,
    modes: [],
  });
}

for (const m of opcodes65C02) {
  if (!OPCODE_MAP.has(m)) {
    OPCODE_MAP.set(m, {
      mnemonic: m.toUpperCase(),
      title: "65C02 Instruction",
      summary: "Istruzione estesa 65C02",
      flags: "",
      c02: true,
      modes: [],
    });
  }
}

export function getOpcodeInfo(word: string): OpcodeInfo | null {
  return OPCODE_MAP.get(word.toLowerCase()) || null;
}

export function getAllOpcodes(includeIllegal: boolean = true): OpcodeInfo[] {
  const list: OpcodeInfo[] = [];
  for (const info of OPCODE_MAP.values()) {
    if (info.c02) continue;
    if (!includeIllegal && info.illegal) continue;
    list.push(info);
  }
  return list;
}

const DIRECTIVE_SUMMARIES: Record<string, string> = {
  org: "Imposta l'indirizzo di assemblaggio (Program Counter)",
  rorg: "Avvia un blocco rilocabile assemblato a un indirizzo logico",
  rend: "Termina il blocco rilocabile iniziato con RORG",
  byte: "Emette uno o più byte (8 bit) in memoria",
  byt: "Emette uno o più byte (8 bit) in memoria",
  by: "Emette uno o più byte (8 bit) in memoria",
  "8": "Emette uno o più byte (8 bit) in memoria",
  "08": "Emette uno o più byte (8 bit) in memoria",
  "dc.b": "Emette uno o più byte (8 bit) in memoria",
  word: "Emette una o più word (16 bit little-endian) in memoria",
  wo: "Emette una o più word (16 bit little-endian) in memoria",
  "16": "Emette una o più word (16 bit little-endian) in memoria",
  "dc.w": "Emette una o più word (16 bit little-endian) in memoria",
  addr: "Emette indirizzi a 16 bit (word little-endian)",
  dword: "Emette valori a 32 bit little-endian",
  long: "Emette valori a 24 o 32 bit",
  res: "Riserva N byte di memoria (con valore di riempimento opzionale)",
  dsb: "Riserva N byte di spazio (Data Storage Bytes)",
  "ds.b": "Riserva N byte non inizializzati o riempiti",
  "ds.w": "Riserva N word (16 bit)",
  fill: "Riempie N byte in memoria con un valore",
  align: "Allinea il Program Counter a un multiplo di byte",
  text: "Emette una stringa di caratteri in memoria",
  tx: "Emette una stringa di caratteri in memoria",
  pet: "Emette una stringa codificata in PETSCII",
  scr: "Emette una stringa codificata in Screen Codes del C64",
  asciiz: "Emette una stringa terminata da byte zero ($00)",
  null: "Emette una stringa terminata da byte zero ($00)",
  asc: "Emette una stringa ASCII/PETSCII",
  include: "Include un file sorgente o header",
  src: "Include un file sorgente assembly",
  source: "Include un file sorgente assembly",
  incbin: "Include un file binario grezzo in memoria",
  binary: "Include un file binario grezzo in memoria",
  bin: "Include un file binario grezzo in memoria",
  binclude: "Include un file con blocco o binario",
  proc: "Apre una procedura con scope locale per le label",
  endproc: "Chiude la procedura aperta con .proc",
  pend: "Chiude la procedura aperta con .proc",
  scope: "Apre un nuovo scope lessicale per i simboli",
  endscope: "Chiude lo scope corrente",
  block: "Apre un blocco con scope locale per i simboli",
  bend: "Chiude il blocco aperto con .block",
  zone: "Definisce una nuova zona (scope per le label locali .nome)",
  zn: "Definisce una nuova zona (scope per le label locali .nome)",
  subroutine: "Azzera lo scope delle label locali (.nome) in DASM",
  macro: "Definisce una macro assembly",
  mac: "Definisce una macro assembly",
  endmacro: "Termina la definizione della macro",
  endm: "Termina la definizione della macro",
  endmac: "Termina la definizione della macro",
  segment: "Seleziona il segmento di output per il linker (es. CODE, DATA, BSS, ZEROPAGE)",
  code: "Passa al segmento di codice eseguibile (CODE)",
  data: "Passa al segmento dati inizializzati (DATA)",
  bss: "Passa al segmento dati non inizializzati (BSS)",
  rodata: "Passa al segmento dati di sola lettura (RODATA)",
  zeropage: "Passa al segmento Zero Page ($00-$FF)",
  export: "Esporta uno o più simboli verso altri moduli",
  exportzp: "Esporta uno o più simboli Zero Page",
  import: "Importa uno o più simboli esterni",
  importzp: "Importa uno o più simboli Zero Page esterni",
  global: "Dichiara simboli condivisi (import o export automatico)",
  struct: "Definisce una struttura dati simbolica",
  endstruct: "Termina la definizione della struttura",
  enum: "Definisce un'enumerazione di costanti",
  endenum: "Termina l'enumerazione",
  repeat: "Ripete il blocco di istruzioni N volte",
  endrepeat: "Termina il blocco .repeat",
  endrep: "Termina il blocco .repeat",
  rept: "Ripete il blocco di istruzioni N volte",
  endr: "Termina il blocco .rept",
  repend: "Termina il blocco repeat (DASM)",
  if: "Assemblaggio condizionale se l'espressione è vera",
  ifdef: "Assemblaggio condizionale se il simbolo è definito",
  ifndef: "Assemblaggio condizionale se il simbolo non è definito",
  else: "Ramo alternativo del blocco condizionale",
  elseif: "Ramo condizionale intermedio",
  elsif: "Ramo condizionale intermedio",
  endif: "Chiude il blocco di assemblaggio condizionale",
  fi: "Chiude il blocco condizionale !if (ACME)",
  to: "Specifica il file di output e il formato (es. !to \"prog.prg\", cbm)",
  cpu: "Seleziona la variante della CPU target (es. 6502, 65c02, 6510)",
  processor: "Seleziona il processore target in DASM (es. processor 6502)",
  lobyte: "Restituisce il byte basso (<) di un'espressione a 16 bit",
  hibyte: "Restituisce il byte alto (>) di un'espressione a 16 bit",
};

function lookupDirectiveSummary(key: string, fallback: string): string {
  return Object.prototype.hasOwnProperty.call(DIRECTIVE_SUMMARIES, key)
    ? DIRECTIVE_SUMMARIES[key]
    : fallback;
}

/** Return the directives for a specific tool ('ca65', '64tass', 'acme', 'dasm', 'xa', 'sdas6500'). */
export function getDirectivesForTool(toolId: string): DirectiveInfo[] {
  const id = (toolId || '').toLowerCase();
  if (id === 'acme') {
    return acmeDirectives.map((d) => ({
      name: `!${d}`,
      dialect: 'acme',
      summary: lookupDirectiveSummary(d, `Direttiva ACME !${d}`),
    }));
  }
  if (id === '64tass') {
    return tass64Directives.map((d) => ({
      name: `.${d}`,
      dialect: '64tass',
      summary: lookupDirectiveSummary(d, `Direttiva 64tass .${d}`),
    }));
  }
  if (id === 'dasm') {
    const all = [...dasmPseudoOps, ...dasmMacroOps, ...dasmControlOps];
    return all.map((d) => ({
      name: d,
      dialect: 'dasm',
      summary: lookupDirectiveSummary(d, `Direttiva DASM ${d}`),
    }));
  }
  if (id === 'xa') {
    const preproc = new Set(["include", "define", "ifdef", "ifndef", "else", "iflused", "ifldef", "endif", "undef", "echo", "error", "print", "printdef"]);
    return xaDirectives.map((d) => ({
      name: preproc.has(d) ? `#${d}` : `.${d}`,
      dialect: 'xa',
      summary: lookupDirectiveSummary(d, `Direttiva XA ${preproc.has(d) ? '#' : '.'}${d}`),
    }));
  }
  if (id === 'sdas6500' || id === 'sdcc') {
    return sdasDirectives.map((d) => ({
      name: `.${d}`,
      dialect: 'sdas',
      summary: lookupDirectiveSummary(d, `Direttiva ASxxxx .${d}`),
    }));
  }
  // Default to ca65 (also covers generic 6502 when tool is ca65 or unspecified)
  const directives: DirectiveInfo[] = ca65Directives.map((d) => ({
    name: `.${d}`,
    dialect: 'ca65',
    summary: lookupDirectiveSummary(d, `Direttiva ca65 .${d}`),
  }));
  for (const fn of ca65Functions) {
    if (!ca65Directives.includes(fn)) {
      directives.push({
        name: `.${fn}`,
        dialect: 'ca65',
        summary: lookupDirectiveSummary(fn, `Funzione built-in ca65 .${fn}()`),
      });
    }
  }
  return directives;
}

/** Lookup a directive description for the given token and tool. */
export function getDirectiveInfo(token: string, toolId?: string): DirectiveInfo | null {
  const clean = token.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const bare = lower.replace(/^[.!#]/, '');

  const toolsToCheck = toolId ? [toolId, 'ca65', '64tass', 'acme', 'dasm', 'xa'] : ['ca65', '64tass', 'acme', 'dasm', 'xa'];
  for (const t of toolsToCheck) {
    const list = getDirectivesForTool(t);
    const exact = list.find((d) => d.name.toLowerCase() === lower);
    if (exact) return exact;
    if (t === 'dasm') {
      const dotMatch = list.find((d) => '.' + d.name.toLowerCase() === lower);
      if (dotMatch) return dotMatch;
    }
  }

  if (bare in DIRECTIVE_SUMMARIES && /^[.!#]/.test(clean)) {
    return {
      name: clean,
      dialect: toolId || '6502',
      summary: DIRECTIVE_SUMMARIES[bare],
    };
  }
  return null;
}
