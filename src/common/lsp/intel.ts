import { SymbolRecord, SymbolKind, SymbolSourceKind } from "../searchtypes";
import { extractSymbols } from "../symbols";
import { scanCSource } from "../symbols/csyntax";
import { lookupSymbol } from "../symbols/symbolfile";
import { hex } from "../util";
import {
  AddressingModeInfo,
  DirectiveInfo,
  OpcodeInfo,
  getAllOpcodes,
  getDirectiveInfo,
  getDirectivesForTool,
  getOpcodeInfo,
} from "./knowledge6502";
import { C64HardwareEntry, lookupC64Address, parseAddressLiteral } from "./c64memory";

export interface IntelContext {
  docText: string;
  pos: number;
  filePath: string;
  editorStyle: string;
  toolId?: string;
  platformId?: string;
  projectSymbols: SymbolRecord[];
  toolchainSymbols: SymbolRecord[];
  includeFiles?: string[];
  symbolMap?: { [sym: string]: number };
  inspectSymbol?: (name: string) => string | undefined;
  readMemory?: (addr: number) => number | undefined;
}

export interface IntelCompletionItem {
  label: string;
  type: 'keyword' | 'function' | 'variable' | 'constant' | 'type' | 'macro' | 'label' | 'directive' | 'file';
  detail?: string;
  info?: string;
  boost?: number;
  apply?: string;
}

export interface IntelCompletionResult {
  from: number;
  to: number;
  items: IntelCompletionItem[];
}

export interface IntelHoverResult {
  from: number;
  to: number;
  kind: 'opcode' | 'directive' | 'symbol' | 'address';
  title: string;
  badge: string;
  subtitle?: string;
  summary?: string;
  detail?: string;
  flags?: string;
  modes?: AddressingModeInfo[];
  c64Hw?: C64HardwareEntry;
  runtimeValue?: string;
  definition?: {
    file: string;
    line: number;
    source: SymbolSourceKind;
  };
}

export interface IntelDefinitionTarget {
  from: number;
  to: number;
  kind: 'symbol' | 'include';
  file: string;
  line: number;
  source: SymbolSourceKind;
  system?: boolean;
  symbol?: SymbolRecord;
}

export interface IntelSignatureHelp {
  callPos: number;
  name: string;
  prefix: string;
  parameters: string[];
  suffix: string;
  activeParameter: number;
  brief?: string;
  file?: string;
}

const C_PREPROC_DIRECTIVES: { name: string; summary: string }[] = [
  { name: "#include", summary: "Include un file header di sistema (<...>) o di progetto (\"...\")" },
  { name: "#define", summary: "Definisce una macro o costante del preprocessore" },
  { name: "#ifdef", summary: "Compila il blocco se la macro è definita" },
  { name: "#ifndef", summary: "Compila il blocco se la macro non è definita" },
  { name: "#if", summary: "Compila il blocco se l'espressione costante è vera" },
  { name: "#elif", summary: "Ramo alternativo condizionale del preprocessore" },
  { name: "#else", summary: "Ramo alternativo del preprocessore" },
  { name: "#endif", summary: "Chiude un blocco condizionale #if/#ifdef/#ifndef" },
  { name: "#undef", summary: "Rimuove la definizione di una macro" },
  { name: "#pragma", summary: "Direttiva specifica del compilatore (cc65/SDCC/Oscar64)" },
];

const C_KEYWORDS_BY_TOOL: Record<string, { name: string; detail: string }[]> = {
  common: [
    { name: "unsigned char", detail: "uint 8-bit (0..255)" },
    { name: "signed char", detail: "int 8-bit (-128..127)" },
    { name: "unsigned int", detail: "uint 16-bit (0..65535)" },
    { name: "uint8_t", detail: "uint 8-bit" },
    { name: "int8_t", detail: "int 8-bit" },
    { name: "uint16_t", detail: "uint 16-bit" },
    { name: "int16_t", detail: "int 16-bit" },
    { name: "void", detail: "tipo vuoto" },
    { name: "struct", detail: "struttura dati" },
    { name: "enum", detail: "enumerazione" },
    { name: "typedef", detail: "alias di tipo" },
    { name: "const", detail: "qualificatore costante (ROM/rodata)" },
    { name: "volatile", detail: "accesso hardware/IRQ non ottimizzato" },
    { name: "static", detail: "visibilità locale al modulo / allocazione statica" },
    { name: "extern", detail: "dichiarazione simbolo esterno" },
    { name: "sizeof", detail: "dimensione in byte" },
  ],
  cc65: [
    { name: "__fastcall__", detail: "cc65: passa l'ultimo parametro nei registri A/X" },
    { name: "__cdecl__", detail: "cc65: passa tutti i parametri sullo stack C" },
    { name: "__asm__", detail: "cc65: inserisce un'istruzione assembly inline" },
  ],
  sdcc: [
    { name: "__sfr", detail: "SDCC: registro hardware mappato in memoria" },
    { name: "__at", detail: "SDCC: fissa l'indirizzo assoluto di una variabile" },
    { name: "__interrupt", detail: "SDCC: gestore di interrupt hardware" },
    { name: "__naked", detail: "SDCC: funzione senza prologo/epilogo generato" },
    { name: "__reentrant", detail: "SDCC: funzione rientrante (parametri su stack)" },
  ],
  oscar64: [
    { name: "__interrupt", detail: "Oscar64: routine di servizio interrupt" },
    { name: "__export", detail: "Oscar64: mantiene il simbolo visibile nell'output" },
    { name: "__striped", detail: "Oscar64: array di struct separato per campo (SoA)" },
    { name: "__zeropage", detail: "Oscar64: alloca la variabile in Zero Page" },
  ],
  wiz: [
    { name: "func", detail: "Wiz: dichiara una funzione o subroutine" },
    { name: "let", detail: "Wiz: definisce una costante a tempo di compilazione" },
    { name: "var", detail: "Wiz: dichiara una variabile in memoria" },
    { name: "const", detail: "Wiz: definisce dati costanti in ROM" },
    { name: "bank", detail: "Wiz: dichiara un banco di memoria" },
    { name: "in", detail: "Wiz: assegna codice o dati a un banco/indirizzo" },
    { name: "namespace", detail: "Wiz: apre uno spazio dei nomi" },
    { name: "inline", detail: "Wiz: espande la funzione inline nel punto di chiamata" },
  ],
};

export function formatHeaderDisplayPath(path: string): string {
  return path
    .replace(/^\/share\/(?:cc65|sdcc)\/(?:include|asminc)\//, '')
    .replace(/^\/(?:include|asminc|headers|lib)\//, '');
}

function isC64Platform(platformId?: string): boolean {
  if (!platformId) return true;
  return platformId.toLowerCase().startsWith('c64');
}

function safeMemoryRead(ctx: IntelContext, addr: number): number | undefined {
  if (isC64Platform(ctx.platformId) && addr >= 0xd000 && addr <= 0xdfff) return undefined;
  return ctx.readMemory?.(addr);
}

function getLineInfo(docText: string, pos: number): {
  lineNumber: number;
  lineStart: number;
  lineEnd: number;
  lineText: string;
  beforeCursor: string;
} {
  const clamped = Math.max(0, Math.min(pos, docText.length));
  let lineStart = docText.lastIndexOf('\n', clamped - 1) + 1;
  if (lineStart < 0) lineStart = 0;
  let lineEnd = docText.indexOf('\n', clamped);
  if (lineEnd < 0) lineEnd = docText.length;
  else if (lineEnd > lineStart && docText[lineEnd - 1] === '\r') lineEnd--;

  let lineNumber = 1;
  for (let i = 0; i < lineStart; i++) {
    if (docText.charCodeAt(i) === 10) lineNumber++;
  }

  return {
    lineNumber,
    lineStart,
    lineEnd,
    lineText: docText.slice(lineStart, lineEnd),
    beforeCursor: docText.slice(lineStart, clamped),
  };
}

/** Extract headers explicitly included in `docText` (e.g. `c64.h`, `vic2.h`, `cbm.inc`). */
export function extractIncludedHeaders(docText: string): Set<string> {
  const headers = new Set<string>();
  const re = /(?:^|\n)\s*(?:#\s*include|[\.!]\s*(?:include|binclude|source|src)|include|import)\s+["<']?([^"'>\s;]+)[">']?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(docText))) {
    const raw = m[1].trim();
    if (raw) {
      headers.add(raw.toLowerCase());
      const base = raw.split('/').pop()!;
      headers.add(base.toLowerCase());
      if (!base.includes('.')) {
        headers.add((base + '.wiz').toLowerCase());
      }
    }
  }
  return headers;
}

function mapSymbolKindToCompletionType(kind: SymbolKind): IntelCompletionItem['type'] {
  switch (kind) {
    case 'func':
    case 'proc':
      return 'function';
    case 'macro':
      return 'macro';
    case 'equate':
      return 'constant';
    case 'label':
      return 'label';
    case 'type':
    case 'struct':
    case 'enum':
    case 'module':
      return 'type';
    default:
      return 'variable';
  }
}

const FOREIGN_CC65_HEADERS = new Set<string>([
  "agat.h", "agat.inc",
  "apple2.h", "apple2.inc", "apple2enh.h", "apple2enh.inc",
  "atari.h", "atari.inc", "atari2600.h", "atari2600.inc",
  "atari5200.h", "atari5200.inc", "atari7800.h", "atari7800.inc",
  "atmos.h", "atmos.inc",
  "cbm510.h", "cbm510.inc", "cbm610.h", "cbm610.inc",
  "creativision.h", "creativision.inc",
  "cx16.h", "cx16.inc",
  "gamate.h", "gamate.inc",
  "lynx.h", "lynx.inc",
  "nes.h", "nes.inc",
  "osic1p.h", "osic1p.inc",
  "pce.h", "pce.inc",
  "pet.h", "pet.inc",
  "plus4.h", "plus4.inc",
  "rp6502.h", "rp6502.inc",
  "sim6502.h", "sim6502.inc",
  "supervision.h", "supervision.inc",
  "sym1.h", "sym1.inc",
  "telestrat.h", "telestrat.inc",
  "vic20.h", "vic20.inc",
]);

const C64_CORE_HEADERS = new Set<string>([
  "c64.h", "c64.inc",
  "cbm.h", "cbm.inc",
  "_vic2.h", "_sid.h", "_6526.h",
  "conio.h", "joystick.h", "stdio.h", "stdlib.h", "string.h",
  "vic.h", "sid.h", "cia.h", "kernal.h", "sprites.h", "rasterirq.h",
]);

function isAsmHeaderFile(file: string): boolean {
  return /\.(?:inc|asm|a65|s|ca65|mac|dasm|acme|xa|64tass|tass)$/i.test(file);
}

function scoreSymbolContext(sym: SymbolRecord, ctx: IntelContext, includedSet: Set<string>): number {
  if (sym.file === ctx.filePath) return 100;
  if (sym.source === 'project') return 80;
  const shortPath = formatHeaderDisplayPath(sym.file).toLowerCase();
  const baseName = (sym.file.split('/').pop() || sym.file).toLowerCase();
  if (includedSet.has(shortPath) || includedSet.has(baseName)) return 60;
  if (C64_CORE_HEADERS.has(baseName)) return 45;
  return 20;
}

function getAllActiveSymbols(ctx: IntelContext): SymbolRecord[] {
  const currentFileSymbols = extractSymbols(ctx.docText, ctx.filePath, ctx.editorStyle, 'project');
  const otherProjectSymbols = ctx.projectSymbols.filter((s) => s.file !== ctx.filePath);
  const includedSet = extractIncludedHeaders(ctx.docText);
  const isC64 = isC64Platform(ctx.platformId);
  const isAsmEditor = ctx.editorStyle === '6502' || ctx.editorStyle === 'z80' || ctx.editorStyle === '6809';
  const isCEditor = ctx.editorStyle === 'text/x-csrc';

  const filteredToolchain = ctx.toolchainSymbols.filter((sym) => {
    const baseName = (sym.file.split('/').pop() || sym.file).toLowerCase();
    const shortPath = formatHeaderDisplayPath(sym.file).toLowerCase();
    const explicitlyIncluded = includedSet.has(baseName) || includedSet.has(shortPath);
    if (explicitlyIncluded) return true;

    if (isC64 && FOREIGN_CC65_HEADERS.has(baseName)) return false;
    if (isCEditor && isAsmHeaderFile(sym.file)) return false;
    if (isAsmEditor && sym.file.endsWith('.h') && ctx.toolId !== 'xa') return false;
    return true;
  });

  const locals = ctx.editorStyle === 'text/x-csrc' ? extractLocalCVars(ctx) : [];
  const combined = [...locals, ...currentFileSymbols, ...otherProjectSymbols, ...filteredToolchain];
  combined.sort((a, b) => scoreSymbolContext(b, ctx, includedSet) - scoreSymbolContext(a, ctx, includedSet));
  return combined;
}

function extractLocalCVars(ctx: IntelContext): SymbolRecord[] {
  const code = scanCSource(ctx.docText.slice(0, ctx.pos)).code;
  const scopes: SymbolRecord[][] = [];
  const tokens = /[{}]|\b(?:unsigned\s+char|signed\s+char|unsigned\s+int|char|int|short|long|uint8_t|int8_t|uint16_t|int16_t|byte|word|bool|size_t)\s+\**\s*([A-Za-z_]\w*)\s*(?=[=;,\[])/g;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(code))) {
    if (match[0] === '{') scopes.push([]);
    else if (match[0] === '}') scopes.pop();
    else if (scopes.length && match[1]) {
      const line = code.slice(0, match.index).split('\n').length;
      scopes[scopes.length - 1].push({ id: `${ctx.filePath}:${line}:${match[1]}`,
        name: match[1], kind: 'var', source: 'project', file: ctx.filePath, line });
    }
  }
  return scopes.reverse().flatMap(scope => scope.reverse());
}

/** Check if the cursor is inside a comment on the current line. */
function isInsideComment(beforeCursor: string, isAsm: boolean): boolean {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < beforeCursor.length; i++) {
    const ch = beforeCursor[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (isAsm && ch === ';') return true;
      if (ch === '/' && beforeCursor[i + 1] === '/') return true;
    }
  }
  return false;
}

/** Check whether an assembly cursor position is at the mnemonic/directive slot vs operand slot. */
function isAsmMnemonicPosition(beforeToken: string): boolean {
  const trimmed = beforeToken.trim();
  if (!trimmed) return true; // first token on the line
  // After a colon label: `loop: `
  if (/^[.@]?[A-Za-z_]\w*:\s*$/.test(trimmed)) return true;
  // After a column-0 label (no colon): `loop   `
  if (/^[.@]?[A-Za-z_]\w*$/.test(beforeToken) && !/^\s/.test(beforeToken)) return true;
  return false;
}

export function getCompletions(ctx: IntelContext, explicit: boolean = false): IntelCompletionResult | null {
  const isAsm = ctx.editorStyle === '6502' || ctx.editorStyle === 'z80' || ctx.editorStyle === '6809';
  const { lineStart, beforeCursor } = getLineInfo(ctx.docText, ctx.pos);

  if (isAsm ? isInsideComment(beforeCursor, true) : scanCSource(ctx.docText.slice(0, ctx.pos)).inComment) return null;

  // 1. Check for #include / .include / !src filename completion
  const includeMatch = beforeCursor.match(/(?:#\s*include|[\.!]\s*(?:include|binclude|source|src)|include)\s+([<"])([^">]*)$/i);
  if (includeMatch && ctx.includeFiles && ctx.includeFiles.length > 0) {
    const prefix = includeMatch[2];
    const from = ctx.pos - prefix.length;
    const prefixLower = prefix.toLowerCase();
    const seen = new Set<string>();
    const items: IntelCompletionItem[] = [];
    const isC64 = isC64Platform(ctx.platformId);

    for (const rawPath of ctx.includeFiles) {
      const normalized = formatHeaderDisplayPath(rawPath);
      const baseLower = (normalized.split('/').pop() || normalized).toLowerCase();
      if (isC64 && FOREIGN_CC65_HEADERS.has(baseLower)) continue;
      if (ctx.editorStyle === 'text/x-csrc' && isAsmHeaderFile(normalized)) continue;
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      if (!prefixLower || normalized.toLowerCase().includes(prefixLower)) {
        const isCore = C64_CORE_HEADERS.has(baseLower);
        items.push({
          label: normalized,
          type: 'file',
          detail: rawPath.startsWith('/') ? 'toolchain header' : 'project file',
          boost: !rawPath.startsWith('/') ? 30 : isCore ? 20 : 10,
        });
      }
    }
    return items.length > 0 ? { from, to: ctx.pos, items } : null;
  }
  if (!isAsm && scanCSource(ctx.docText.slice(0, ctx.pos)).inString) return null;

  // 2. Match the token before cursor
  const tokenMatch = beforeCursor.match(/([.!#@$]?[A-Za-z0-9_]*)$/);
  const token = tokenMatch ? tokenMatch[1] : '';
  const from = ctx.pos - token.length;

  if (!explicit && token.length === 0) return null;
  if (token.startsWith('$') || /^0x/i.test(token) || /^\d/.test(token)) return null;

  const beforeToken = beforeCursor.slice(0, beforeCursor.length - token.length);
  const tokenLower = token.toLowerCase();
  const includedSet = extractIncludedHeaders(ctx.docText);
  const allSymbols = getAllActiveSymbols(ctx);

  // 3. 6502 Assembly completions
  if (ctx.editorStyle === '6502') {
    const items: IntelCompletionItem[] = [];
    const seen = new Set<string>();
    const inMnemonicSlot = isAsmMnemonicPosition(beforeToken);
    const isDirectivePrefix = token.startsWith('.') || token.startsWith('!') || (ctx.toolId === 'xa' && token.startsWith('#'));

    if (isDirectivePrefix || inMnemonicSlot) {
      // Offer dialect directives
      const directives = getDirectivesForTool(ctx.toolId || 'ca65');
      for (const d of directives) {
        if (!tokenLower || d.name.toLowerCase().startsWith(tokenLower) || d.name.slice(1).toLowerCase().startsWith(tokenLower)) {
          seen.add(d.name.toLowerCase());
          items.push({
            label: d.name,
            type: 'directive',
            detail: d.dialect,
            info: d.summary,
            boost: isDirectivePrefix ? 35 : 10,
          });
        }
      }
    }

    if (inMnemonicSlot && !isDirectivePrefix) {
      // Offer 6502 opcodes
      for (const op of getAllOpcodes(true)) {
        const lower = op.mnemonic.toLowerCase();
        // Match user case preference (uppercase if user typed uppercase, else lowercase)
        const preferUpper = /^[A-Z]/.test(token);
        const label = preferUpper ? op.mnemonic : lower;
        if (!tokenLower || lower.startsWith(tokenLower)) {
          seen.add(lower);
          items.push({
            label,
            type: 'keyword',
            detail: op.illegal ? `${op.title} (illegal)` : op.title,
            info: `${op.summary}\nFlags: ${op.flags}`,
            boost: op.illegal ? 5 : 40,
          });
        }
      }
    }

    // Offer symbols (macros in mnemonic slot; labels/equates/macros/procs in operand slot)
    for (const sym of allSymbols) {
      const symLower = sym.name.toLowerCase();
      if (seen.has(symLower)) continue;
      if (inMnemonicSlot && !isDirectivePrefix && sym.kind !== 'macro') continue;
      if (tokenLower && !symLower.includes(tokenLower)) continue;
      seen.add(symLower);

      const baseFile = sym.file.split('/').pop() || sym.file;
      const isIncluded = sym.source === 'project' || includedSet.has(baseFile.toLowerCase());
      const addr = lookupSymbol(ctx.symbolMap, sym.name);
      const addrStr = addr != null ? ` ($${hex(addr, 4)})` : '';

      items.push({
        label: sym.name,
        type: mapSymbolKindToCompletionType(sym.kind),
        detail: `${sym.kind}${addrStr} · ${baseFile}`,
        info: sym.brief || sym.signature,
        boost: sym.file === ctx.filePath ? 30 : sym.source === 'project' ? 25 : isIncluded ? 18 : 8,
      });
    }

    return items.length > 0 ? { from, to: ctx.pos, items } : null;
  }

  // 4. C / C++ / Wiz / Rust completions
  if (token.startsWith('#') || /^\s*#\s*[A-Za-z]*$/.test(beforeCursor)) {
    const hashIdx = beforeCursor.lastIndexOf('#');
    const items: IntelCompletionItem[] = C_PREPROC_DIRECTIVES.map((d) => ({
      label: d.name,
      type: 'directive',
      detail: 'preprocessore C',
      info: d.summary,
      boost: 30,
    }));
    return { from: lineStart + hashIdx, to: ctx.pos, items };
  }

  if (!explicit && token.length < 2) return null;

  const items: IntelCompletionItem[] = [];
  const seen = new Set<string>();

  // Project and toolchain symbols
  for (const sym of allSymbols) {
    if (seen.has(sym.name)) continue;
    const symLower = sym.name.toLowerCase();
    if (tokenLower && !symLower.includes(tokenLower)) continue;
    seen.add(sym.name);

    const baseFile = sym.file.split('/').pop() || sym.file;
    const isIncluded = sym.source === 'project' || includedSet.has(baseFile.toLowerCase());
    const addr = lookupSymbol(ctx.symbolMap, sym.name);
    const addrStr = addr != null ? ` ($${hex(addr, 4)})` : '';

    items.push({
      label: sym.name,
      type: mapSymbolKindToCompletionType(sym.kind),
      detail: `${sym.kind}${addrStr} · ${baseFile}`,
      info: [sym.signature, sym.brief].filter(Boolean).join('\n'),
      boost: sym.file === ctx.filePath ? 30 : sym.source === 'project' ? 25 : isIncluded ? 20 : 10,
    });
  }

  // Keywords for active compiler/language
  const kwGroups =
    ctx.editorStyle === 'text/x-wiz'
      ? C_KEYWORDS_BY_TOOL.wiz
      : [
          ...C_KEYWORDS_BY_TOOL.common,
          ...(C_KEYWORDS_BY_TOOL[(ctx.toolId || 'cc65').toLowerCase()] || []),
        ];

  for (const kw of kwGroups) {
    if (seen.has(kw.name)) continue;
    if (!tokenLower || kw.name.toLowerCase().includes(tokenLower)) {
      seen.add(kw.name);
      items.push({
        label: kw.name,
        type: 'keyword',
        detail: kw.detail,
        boost: 12,
      });
    }
  }

  return items.length > 0 ? { from, to: ctx.pos, items } : null;
}

/** Extract the token span under `pos` for hover or go-to-definition. */
export function getTokenAtPos(docText: string, pos: number): { from: number; to: number; text: string } | null {
  if (pos < 0 || pos > docText.length) return null;
  const isTokenChar = (ch: string) => /[A-Za-z0-9_.$!#@]/.test(ch);
  let start = pos;
  let end = pos;
  while (start > 0 && isTokenChar(docText[start - 1])) start--;
  while (end < docText.length && isTokenChar(docText[end])) end++;
  // Trim trailing punctuation that isn't part of an identifier
  while (end > start && /[.!#@$]/.test(docText[end - 1])) end--;
  // Keep leading $, ., !, #, @ only at the start of the token
  while (start < end - 1 && /[.!#@$]/.test(docText[start + 1])) start++;

  const text = docText.slice(start, end);
  if (!text || /^[.!#@$]+$/.test(text)) return null;
  return { from: start, to: end, text };
}

function parseAddressFromSignature(sig?: string): number | null {
  if (!sig) return null;
  const hexMatch = sig.match(/(?:\$|0x)([0-9a-fA-F]{2,4})\b/);
  if (hexMatch) return parseInt(hexMatch[1], 16);
  return null;
}

function findBestSymbolMatch(name: string, ctx: IntelContext): SymbolRecord | null {
  const all = getAllActiveSymbols(ctx);
  const includedSet = extractIncludedHeaders(ctx.docText);
  const bare = name.replace(/^[.@]/, '');

  const candidates = all.filter(
    (s) =>
      s.name === name ||
      s.name === bare ||
      (ctx.editorStyle === '6502' && s.name.toLowerCase() === name.toLowerCase())
  );
  if (candidates.length === 0) return null;

  // Rank: current file > project file > included toolchain header > other toolchain header
  candidates.sort((a, b) => {
    const score = (s: SymbolRecord) => {
      if (s.file === ctx.filePath) return 40 + (s.name === name ? 5 : 0);
      if (s.source === 'project') return 30 + (s.name === name ? 5 : 0);
      const base = (s.file.split('/').pop() || s.file).toLowerCase();
      if (includedSet.has(base)) return 20 + (s.name === name ? 5 : 0);
      return 10;
    };
    return score(b) - score(a);
  });

  return candidates[0];
}

export function getHoverInfo(ctx: IntelContext): IntelHoverResult | null {
  const isAsm = ctx.editorStyle === '6502' || ctx.editorStyle === 'z80' || ctx.editorStyle === '6809';
  const { beforeCursor, lineStart, lineText } = getLineInfo(ctx.docText, ctx.pos);

  // Do not trigger hover inside comments
  const offsetInLine = ctx.pos - lineStart;
  const cPosition = !isAsm ? scanCSource(ctx.docText.slice(0, ctx.pos)) : null;
  if (isAsm ? isInsideComment(lineText.slice(0, offsetInLine), true) : cPosition.inComment || cPosition.inString) return null;

  const tok = getTokenAtPos(ctx.docText, ctx.pos);
  if (!tok) return null;

  // 1. Check if token is a numeric/hex address literal (e.g. $D020, 0xD020, #$0E, 53280)
  const literalAddr = parseAddressLiteral(tok.text);
  if (literalAddr != null) {
    const isImmediate = tok.text.startsWith('#') || (tok.from > 0 && ctx.docText[tok.from - 1] === '#');
    const hw = !isImmediate && isC64Platform(ctx.platformId) ? lookupC64Address(literalAddr) : null;
    const hexWidth = literalAddr > 0xff ? 4 : 2;
    const binStr = literalAddr <= 0xff ? ` · %${literalAddr.toString(2).padStart(8, '0')}` : '';
    const memVal = !isImmediate ? safeMemoryRead(ctx, literalAddr) : undefined;
    const runtimeStr = memVal != null && memVal >= 0 ? `Valore in RAM: $${hex(memVal, 2)} (${memVal})` : undefined;

    if (!hw && !/^#?(?:\$|0x)/i.test(tok.text)) {
      // Plain small decimal numbers without C64 hardware mapping don't need noisy popups
      return null;
    }

    return {
      from: tok.from,
      to: tok.to,
      kind: 'address',
      title: `$${hex(literalAddr, hexWidth)} (${literalAddr}${binStr})`,
      badge: hw ? hw.chip : isImmediate ? 'imm' : 'addr',
      subtitle: hw ? `${hw.name}` : undefined,
      summary: hw ? hw.description : undefined,
      c64Hw: hw || undefined,
      runtimeValue: runtimeStr,
    };
  }

  // 2. In 6502 assembly: check directives and opcodes
  if (ctx.editorStyle === '6502') {
    const dirInfo = getDirectiveInfo(tok.text, ctx.toolId);
    if (dirInfo && (tok.text.startsWith('.') || tok.text.startsWith('!') || tok.text.startsWith('#') || ctx.toolId === 'dasm')) {
      return {
        from: tok.from,
        to: tok.to,
        kind: 'directive',
        title: dirInfo.name,
        badge: dirInfo.dialect,
        summary: dirInfo.summary,
      };
    }

    const beforeTokInLine = lineText.slice(0, Math.max(0, tok.from - lineStart));
    if (!tok.text.startsWith('.') && !tok.text.startsWith('!') && isAsmMnemonicPosition(beforeTokInLine)) {
      const opInfo = getOpcodeInfo(tok.text);
      if (opInfo) {
        return {
          from: tok.from,
          to: tok.to,
          kind: 'opcode',
          title: `${opInfo.mnemonic} (${opInfo.title})`,
          badge: opInfo.illegal ? '6502 illegal' : '6502 opcode',
          summary: opInfo.summary,
          flags: opInfo.flags,
          modes: opInfo.modes,
        };
      }
    }
  }

  // 3. Symbol lookup (project files + current file + toolchain headers)
  const sym = findBestSymbolMatch(tok.text, ctx);
  const resolvedAddr = lookupSymbol(ctx.symbolMap, tok.text) ?? (sym ? parseAddressFromSignature(sym.signature) : null);
  const inspected = !isC64Platform(ctx.platformId) && ctx.inspectSymbol ? ctx.inspectSymbol(tok.text) : undefined;
  const c64Hw = resolvedAddr != null && isC64Platform(ctx.platformId) ? lookupC64Address(resolvedAddr) : null;

  if (sym) {
    let runtimeValue = inspected;
    if (!runtimeValue && resolvedAddr != null) {
      const memByte = safeMemoryRead(ctx, resolvedAddr);
      runtimeValue =
        memByte != null && memByte >= 0
          ? `$${hex(resolvedAddr, 4)}: $${hex(memByte, 2)} (${memByte})`
          : `$${hex(resolvedAddr, 4)} (${resolvedAddr})`;
    }

    const shortFile = sym.file ? formatHeaderDisplayPath(sym.file) : '';
    return {
      from: tok.from,
      to: tok.to,
      kind: 'symbol',
      title: sym.signature || sym.name,
      badge: sym.kind,
      subtitle: shortFile ? `${shortFile}${sym.line ? ':' + sym.line : ''}` : undefined,
      summary: sym.brief,
      detail: sym.detail,
      c64Hw: c64Hw || undefined,
      runtimeValue,
      definition: sym.file && sym.line ? { file: sym.file, line: sym.line, source: sym.source } : undefined,
    };
  }

  // 4. Fallback: if symbol is only known in the runtime symbolMap (e.g. linker-defined symbol)
  if (resolvedAddr != null || inspected) {
    return {
      from: tok.from,
      to: tok.to,
      kind: 'symbol',
      title: tok.text,
      badge: 'symbol',
      runtimeValue: inspected || (resolvedAddr != null ? `$${hex(resolvedAddr, 4)} (${resolvedAddr})` : undefined),
      c64Hw: c64Hw || undefined,
    };
  }

  // 5. In 6502 mode, if user hovers an opcode even outside strict column 0
  if (ctx.editorStyle === '6502') {
    const opInfo = getOpcodeInfo(tok.text);
    if (opInfo) {
      return {
        from: tok.from,
        to: tok.to,
        kind: 'opcode',
        title: `${opInfo.mnemonic} (${opInfo.title})`,
        badge: opInfo.illegal ? '6502 illegal' : '6502 opcode',
        summary: opInfo.summary,
        flags: opInfo.flags,
        modes: opInfo.modes,
      };
    }
  }

  return null;
}

export function findDefinition(ctx: IntelContext): IntelDefinitionTarget | null {
  const { lineStart, lineEnd, lineText, beforeCursor } = getLineInfo(ctx.docText, ctx.pos);
  const isAsm = ctx.editorStyle === '6502' || ctx.editorStyle === 'z80' || ctx.editorStyle === '6809';
  if (isAsm ? isInsideComment(beforeCursor, true) : scanCSource(ctx.docText.slice(0, ctx.pos)).inComment) return null;

  // 1. Check if the line is an #include / .include / !src / import directive
  const incMatch = lineText.match(/^\s*(?:#\s*include|[\.!]\s*(?:include|binclude|source|src)|include|import)\s+([<"]?)([^"'>\s;]+)([>"]?)/i);
  if (incMatch) {
    const isSystem = incMatch[1] === '<';
    let targetFile = incMatch[2].trim();
    if (ctx.editorStyle === 'text/x-wiz' && !targetFile.includes('.')) {
      targetFile += '.wiz';
    }
    return {
      from: lineStart,
      to: lineEnd,
      kind: 'include',
      file: targetFile,
      line: 1,
      source: isSystem ? 'toolchain' : 'project',
      system: isSystem,
    };
  }
  if (!isAsm && scanCSource(ctx.docText.slice(0, ctx.pos)).inString) return null;

  // 2. Resolve symbol at cursor position
  const tok = getTokenAtPos(ctx.docText, ctx.pos);
  if (!tok) return null;

  const sym = findBestSymbolMatch(tok.text, ctx);
  if (!sym || !sym.file || !sym.line) return null;

  return {
    from: tok.from,
    to: tok.to,
    kind: 'symbol',
    file: sym.file,
    line: sym.line,
    source: sym.source,
    symbol: sym,
  };
}

function parseParameterList(sig: string, kind: SymbolKind): { prefix: string; params: string[]; suffix: string } | null {
  // C / Wiz function or function-like macro: `ret name(p1, p2)` or `#define NAME(p1, p2) ...`
  const parenStart = sig.indexOf('(');
  if (parenStart >= 0) {
    const parenEnd = sig.indexOf(')', parenStart);
    if (parenEnd > parenStart) {
      const prefix = sig.slice(0, parenStart + 1);
      const inner = sig.slice(parenStart + 1, parenEnd).trim();
      const suffix = ')' + sig.slice(parenEnd + 1);
      if (!inner || inner === 'void') {
        return { prefix, params: [], suffix };
      }
      const params = inner.split(',').map((p) => p.trim()).filter(Boolean);
      return { prefix, params, suffix };
    }
  }

  // Assembly macro: `.macro name p1, p2` or `name .macro p1, p2`
  if (kind === 'macro') {
    const asmMac = sig.match(/^(?:([A-Za-z_]\w*\s+\.macro|\.[A-Za-z]+\s+[A-Za-z_]\w*)\s+)(.+)$/i);
    if (asmMac) {
      const prefix = asmMac[1] + ' ';
      const rawParams = asmMac[2].trim();
      const params = rawParams.includes(',')
        ? rawParams.split(',').map((p) => p.trim()).filter(Boolean)
        : rawParams.split(/\s+/).map((p) => p.trim()).filter(Boolean);
      return { prefix, params, suffix: '' };
    }
  }

  return null;
}

export function getSignatureHelp(ctx: IntelContext): IntelSignatureHelp | null {
  const isAsm = ctx.editorStyle === '6502' || ctx.editorStyle === 'z80' || ctx.editorStyle === '6809';
  const { lineStart, beforeCursor } = getLineInfo(ctx.docText, ctx.pos);

  if (isAsm ? isInsideComment(beforeCursor, true) : scanCSource(ctx.docText.slice(0, ctx.pos)).inComment) return null;

  // 1. Check for parenthesized call: `funcName(arg1, arg2` ( look back up to 300 chars )
  const scanStart = Math.max(0, ctx.pos - 300);
  const chunk = isAsm ? ctx.docText.slice(scanStart, ctx.pos) : scanCSource(ctx.docText.slice(0, ctx.pos)).code.slice(scanStart);

  let depth = 0;
  let commaCount = 0;
  let openParenOffset = -1;

  for (let i = chunk.length - 1; i >= 0; i--) {
    const ch = chunk[i];
    if (ch === ')') {
      depth++;
    } else if (ch === '(') {
      if (depth === 0) {
        openParenOffset = i;
        break;
      }
      depth--;
    } else if (ch === ',' && depth === 0) {
      commaCount++;
    } else if ((ch === ';' || ch === '{' || ch === '}') && depth === 0) {
      break;
    }
  }

  if (openParenOffset >= 0) {
    const beforeParen = chunk.slice(0, openParenOffset);
    const calleeMatch = beforeParen.match(/([A-Za-z_]\w*)\s*$/);
    if (calleeMatch) {
      const calleeName = calleeMatch[1];
      const sym = findBestSymbolMatch(calleeName, ctx);
      if (sym && sym.signature && (sym.kind === 'func' || sym.kind === 'macro')) {
        const parsed = parseParameterList(sym.signature, sym.kind);
        if (parsed) {
          return {
            callPos: scanStart + openParenOffset,
            name: sym.name,
            prefix: parsed.prefix,
            parameters: parsed.params,
            suffix: parsed.suffix,
            activeParameter: Math.min(commaCount, Math.max(0, parsed.params.length - 1)),
            brief: sym.brief,
            file: sym.file ? (sym.file.split('/').pop() || sym.file) : undefined,
          };
        }
      }
    }
  }

  // 2. Assembly macro call without parentheses: `  MY_MACRO arg1, arg2`
  if (isAsm) {
    const asmCallMatch = beforeCursor.match(/^\s*(?:[A-Za-z_]\w*:\s*)?([A-Za-z_]\w*)\s+([^;]*)$/);
    if (asmCallMatch) {
      const macroName = asmCallMatch[1];
      const argsPart = asmCallMatch[2];
      const sym = findBestSymbolMatch(macroName, ctx);
      if (sym && sym.kind === 'macro' && sym.signature) {
        const parsed = parseParameterList(sym.signature, sym.kind);
        if (parsed && parsed.params.length > 0) {
          const commas = (argsPart.match(/,/g) || []).length;
          return {
            callPos: lineStart + beforeCursor.indexOf(macroName),
            name: sym.name,
            prefix: parsed.prefix,
            parameters: parsed.params,
            suffix: parsed.suffix,
            activeParameter: Math.min(commas, Math.max(0, parsed.params.length - 1)),
            brief: sym.brief,
            file: sym.file ? (sym.file.split('/').pop() || sym.file) : undefined,
          };
        }
      }
    }
  }

  return null;
}
