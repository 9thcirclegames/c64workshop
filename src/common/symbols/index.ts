export type { SymbolRecord, SymbolKind, SymbolSourceKind, PrebuiltIndex, SYMIDX_VERSION } from "../searchtypes";
export { extractDocComment, extractTrailingComment, type DocInfo } from "./doccomment";

import { SymbolRecord, SymbolSourceKind, SymbolKind } from "../searchtypes";
import { extractDocComment, extractTrailingComment } from "./doccomment";
import { scanCSource } from "./csyntax";
import {
  opcodes6502,
  illegalOpcodes6502,
  opcodes65C02,
  registers6502,
  dasmPseudoOps,
  dasmMacroOps,
  dasmControlOps,
  ca65Directives,
  sdasDirectives,
  opcodesZ80,
  zmacPseudoOps,
  opcodes6809,
  motorolaPseudoOps,
  tass64Directives,
  acmeDirectives,
  xaDirectives,
} from "../../parser/asmkeywords";

const ASM_RESERVED_WORDS = new Set<string>([
  ...opcodes6502,
  ...illegalOpcodes6502,
  ...opcodes65C02,
  ...registers6502,
  ...dasmPseudoOps,
  ...dasmMacroOps,
  ...dasmControlOps,
  ...ca65Directives,
  ...sdasDirectives,
  ...opcodesZ80,
  ...zmacPseudoOps,
  ...opcodes6809,
  ...motorolaPseudoOps,
  ...tass64Directives,
  ...acmeDirectives.map(word => word.toLowerCase()),
  ...xaDirectives.map(word => word.toLowerCase()),
  "include", "incbin", "binary", "source", "src", "to", "cpu", "zone", "zn",
  "macro", "endmacro", "endm", "proc", "pend", "endproc", "block", "bend",
  "section", "send", "namespace", "endnamespace", "struct", "endstruct", "ends",
  "union", "endunion", "enum", "endenum", "text", "null", "shift", "shiftl",
  "byte", "word", "long", "dword", "fill", "align", "here", "logical", "endlogical",
  "weak", "endweak", "for", "next", "rept", "endr", "repeat", "endrep", "if",
  "ifeq", "ifne", "ifpl", "ifmi", "ifdef", "ifndef", "else", "elsif", "endif", "fi",
]);

const C_CONTROL_WORDS = new Set<string>([
  "if", "else", "for", "while", "switch", "case", "return", "sizeof", "typeof",
  "alignof", "asm", "__asm", "__asm__", "goto", "break", "continue", "do", "default",
]);

function stripAsmComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === ';') return line.slice(0, i);
      if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
    }
  }
  return line;
}

function stripCInlineComments(line: string): string {
  return line
    .replace(/\/\*.*?\*\//g, ' ')
    .replace(/\/\/.*$/, '');
}

function attachDoc(
  rec: SymbolRecord,
  lines: string[],
  lineNo: number,
  rawLine: string,
  allowSemicolon: boolean
): SymbolRecord {
  const trailing = extractTrailingComment(rawLine, allowSemicolon);
  let above = extractDocComment(lines, lineNo, allowSemicolon);
  if (rec.source === 'toolchain' && rec.kind === 'func' && /^\s*\/\*/.test(lines[lineNo] || '')) {
    const following: string[] = [];
    for (let i = lineNo; i < lines.length; i++) {
      following.push(lines[i]);
      if (lines[i].includes('*/')) break;
    }
    if (following[following.length - 1]?.includes('*/')) {
      above = extractDocComment([...following, ''], following.length + 1);
    }
  }
  if (above) {
    rec.brief = above.brief || trailing;
    rec.detail = above.detail;
    rec.section = above.section;
  } else if (trailing) {
    rec.brief = trailing;
  }
  return rec;
}

function extractAsmSymbols(
  lines: string[],
  filename: string,
  source: SymbolSourceKind
): SymbolRecord[] {
  const records: SymbolRecord[] = [];
  const seenAtLine = new Set<string>();

  const push = (lineNo: number, name: string, kind: SymbolKind, signature: string, rawLine: string) => {
    const key = `${lineNo}:${name}`;
    if (!name || seenAtLine.has(key)) return;
    seenAtLine.add(key);
    records.push(
      attachDoc(
        {
          id: `${filename}:${lineNo}:${name}`,
          name,
          kind,
          signature: signature.trim(),
          source,
          file: filename,
          line: lineNo,
        },
        lines,
        lineNo,
        rawLine,
        true
      )
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const lineNo = i + 1;
    const code = stripAsmComment(rawLine);
    const trimmed = code.trim();
    if (!trimmed) continue;

    // 1. Preprocessor / ca65 .define macros
    const defineMatch = trimmed.match(/^(?:#define|\.define)\s+([A-Za-z_]\w*(?:\([^)]*\))?)\s*(.*)$/i);
    if (defineMatch) {
      const fullIdent = defineMatch[1];
      const parenIdx = fullIdent.indexOf('(');
      const name = parenIdx >= 0 ? fullIdent.slice(0, parenIdx) : fullIdent;
      push(lineNo, name, 'macro', trimmed, rawLine);
      continue;
    }

    // 2. Macro definitions:
    // ca65 / dasm: .macro name args / .mac name args / mac name
    // acme: !macro name args {
    // 64tass: name .macro args / name .segment args
    const dotMacroMatch = trimmed.match(/^(?:[!\.]?(?:macro|mac))\s+([A-Za-z_]\w*)(?:\s+([^{;]*))?/i);
    if (dotMacroMatch) {
      const name = dotMacroMatch[1];
      const params = (dotMacroMatch[2] || '').trim();
      const sig = params ? `.macro ${name} ${params}` : `.macro ${name}`;
      push(lineNo, name, 'macro', sig, rawLine);
      continue;
    }
    const tassMacroMatch = trimmed.match(/^([A-Za-z_]\w*)\s+\.(?:macro|segment)\b(?:\s+(.*))?$/i);
    if (tassMacroMatch) {
      const name = tassMacroMatch[1];
      const params = (tassMacroMatch[2] || '').trim();
      const sig = params ? `${name} .macro ${params}` : `${name} .macro`;
      push(lineNo, name, 'macro', sig, rawLine);
      continue;
    }

    // 3. Procedures, scopes, zones, structs, enums
    const procMatch = trimmed.match(/^\.(proc|scope|struct|union|enum)\s+([A-Za-z_]\w*)/i);
    if (procMatch) {
      const directive = procMatch[1].toLowerCase();
      const name = procMatch[2];
      const kind: SymbolKind =
        directive === 'struct' || directive === 'union'
          ? 'struct'
          : directive === 'enum'
          ? 'enum'
          : directive === 'scope'
          ? 'module'
          : 'proc';
      push(lineNo, name, kind, trimmed, rawLine);
      continue;
    }
    const tassBlockMatch = trimmed.match(/^([A-Za-z_]\w*)\s+\.(proc|block|function|namespace|struct|union|enum)\b/i);
    if (tassBlockMatch) {
      const name = tassBlockMatch[1];
      const directive = tassBlockMatch[2].toLowerCase();
      const kind: SymbolKind =
        directive === 'struct' || directive === 'union'
          ? 'struct'
          : directive === 'enum'
          ? 'enum'
          : directive === 'namespace'
          ? 'module'
          : 'proc';
      push(lineNo, name, kind, trimmed, rawLine);
      continue;
    }
    const acmeZoneMatch = trimmed.match(/^!(?:zone|zn)\s+([A-Za-z_]\w*)/i);
    if (acmeZoneMatch) {
      push(lineNo, acmeZoneMatch[1], 'module', trimmed, rawLine);
      continue;
    }
    const dasmSubMatch = trimmed.match(/^([A-Za-z_]\w*):?\s+subroutine\b/i);
    if (dasmSubMatch) {
      push(lineNo, dasmSubMatch[1], 'proc', trimmed, rawLine);
      continue;
    }

    // 4. Equates: NAME = expr, NAME := expr, NAME equ expr, NAME .equ expr, NAME eqm expr
    const equateMatch = code.match(/^\s*([A-Za-z_]\w*)\s*(?::=|=|\.?equ\b|\.set\b|\beqm\b)\s*(.+)$/i);
    if (equateMatch) {
      const name = equateMatch[1];
      if (!ASM_RESERVED_WORDS.has(name.toLowerCase())) {
        push(lineNo, name, 'equate', trimmed, rawLine);
        continue;
      }
    }

    // 5. Colon labels: label: or @local: or .local:
    const labelMatch = code.match(/^\s*([.@]?[A-Za-z_]\w*)\s*:(?!=)/);
    if (labelMatch) {
      const name = labelMatch[1];
      const bare = name.replace(/^[.@]/, '').toLowerCase();
      if (!ASM_RESERVED_WORDS.has(bare)) {
        push(lineNo, name, 'label', trimmed, rawLine);
        continue;
      }
    }

    // 6. Column-0 labels without colons (common in DASM, 64tass, ACME, XA)
    const col0Match = code.match(/^([.@]?[A-Za-z_]\w*)(?:\s+(.*))?$/);
    if (col0Match) {
      const name = col0Match[1];
      const rest = (col0Match[2] || '').trim();
      const bare = name.replace(/^[.@]/, '').toLowerCase();
      if (
        !name.startsWith('!') &&
        !ASM_RESERVED_WORDS.has(bare) &&
        !(name.startsWith('.') && ASM_RESERVED_WORDS.has(bare))
      ) {
        // Avoid matching directives with a dot prefix
        if (!name.startsWith('.') || rest === '') {
          push(lineNo, name, 'label', trimmed, rawLine);
        }
      }
    }
  }

  return records;
}

function cleanCSignature(sig: string): string {
  return sig
    .replace(/\s+/g, ' ')
    .replace(/\s*\(\s*/g, '(')
    .replace(/\s*\)\s*/g, ')')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\{$/, '')
    .replace(/\s*;$/, '')
    .trim();
}

function extractCSymbols(
  lines: string[],
  filename: string,
  source: SymbolSourceKind
): SymbolRecord[] {
  const records: SymbolRecord[] = [];
  const seenAtLine = new Set<string>();
  const maskedLines = scanCSource(lines.join('\n')).code.split('\n');
  const commentFreeLines = scanCSource(lines.join('\n'), true).code.split('\n');
  const lineDepths: number[] = [];
  let depth = 0;
  for (const line of maskedLines) {
    lineDepths.push(depth);
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
  }

  const push = (lineNo: number, name: string, kind: SymbolKind, signature: string, rawLine: string) => {
    const key = `${lineNo}:${name}:${kind}`;
    if (!name || seenAtLine.has(key)) return;
    seenAtLine.add(key);
    records.push(
      attachDoc(
        {
          id: `${filename}:${lineNo}:${name}`,
          name,
          kind,
          signature: signature.trim(),
          source,
          file: filename,
          line: lineNo,
        },
        lines,
        lineNo,
        rawLine,
        false
      )
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const lineNo = i + 1;

    const code = commentFreeLines[i];
    const trimmed = code.trim();
    if (!trimmed) continue;

    // 1. Preprocessor #define macros
    const macroMatch = trimmed.match(/^#\s*define\s+([A-Za-z_]\w*)(\([^)]*\))?\s*(.*)$/);
    if (macroMatch) {
      const name = macroMatch[1];
      const params = macroMatch[2] || '';
      const body = (macroMatch[3] || '').replace(/\\\s*$/, '').trim();
      const sig = body ? `#define ${name}${params} ${body}` : `#define ${name}${params}`;
      push(lineNo, name, 'macro', sig, rawLine);
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    // 2. SDCC special function registers: __sfr __at(0xd020) REG_NAME; or sfr at 0xd020 REG_NAME;
    const sfrMatch = trimmed.match(/\b(?:__sfr|__sfr16|__sfr32|__sbit|sfr|sbit)\b[^;]*?\b([A-Za-z_]\w*)\s*;/);
    if (sfrMatch) {
      push(lineNo, sfrMatch[1], 'var', cleanCSignature(trimmed), rawLine);
      continue;
    }

    // 3. struct / union / enum / typedef declarations
    const typedefSimpleMatch = trimmed.match(/^typedef\s+(?:struct|union|enum)?\s*[^{;]+\s+\*?([A-Za-z_]\w*)\s*;/);
    if (typedefSimpleMatch) {
      push(lineNo, typedefSimpleMatch[1], 'type', cleanCSignature(trimmed), rawLine);
      continue;
    }
    const structEnumMatch = trimmed.match(/^(?:typedef\s+)?(struct|union|enum)\s+([A-Za-z_]\w*)\b/);
    if (structEnumMatch) {
      const kw = structEnumMatch[1];
      const name = structEnumMatch[2];
      const kind: SymbolKind = kw === 'enum' ? 'enum' : kw === 'struct' ? 'struct' : 'type';
      push(lineNo, name, kind, `${kw} ${name}`, rawLine);
      continue;
    }
    const closingTypedefMatch = trimmed.match(/^\}\s*([A-Za-z_]\w*)\s*;/);
    if (closingTypedefMatch) {
      push(lineNo, closingTypedefMatch[1], 'type', `typedef ${closingTypedefMatch[1]}`, rawLine);
      continue;
    }

    // 4. Function definitions and prototypes (possibly spanning 2 lines for return type / args)
    if (trimmed.includes('(') && !trimmed.startsWith('return ') && !trimmed.includes('=')) {
      let combined = trimmed;
      if (!combined.includes(')') && i + 1 < lines.length) {
        combined += ' ' + commentFreeLines[i + 1].trim();
      }
      // Remove compiler-specific calling convention / attribute tokens for matching
      const normalized = combined
        .replace(/\b(?:__fastcall__|__cdecl__|__interrupt__|__naked|__reentrant|__banked|__z88dk_fastcall|__z88dk_callee|__preserves_regs\([^)]*\)|__attribute__\s*\(\([^)]*\)\))\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const fnMatch = normalized.match(
        /^([A-Za-z_][\w\s\*]*?)\s+(\*?)([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:\{|;|$)/
      );
      if (fnMatch) {
        const name = fnMatch[3];
        if (!C_CONTROL_WORDS.has(name)) {
          const sig = cleanCSignature(`${fnMatch[1].trim()} ${fnMatch[2]}${name}(${fnMatch[4].trim()})`);
          push(lineNo, name, 'func', sig, rawLine);
          continue;
        }
      }
    }

    // 5. Top-level / extern variable declarations
    if (lineDepths[i] === 0 && /^(?:extern|const|volatile|unsigned|signed|char|int|short|long|uint8_t|int8_t|uint16_t|int16_t|byte|word|bool)\b/.test(trimmed) && !trimmed.includes('(')) {
      const varDeclMatch = trimmed.match(/([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*(?:=\s*[^;]+)?\s*;/);
      if (varDeclMatch && !C_CONTROL_WORDS.has(varDeclMatch[1])) {
        push(lineNo, varDeclMatch[1], 'var', cleanCSignature(trimmed), rawLine);
      }
    }
  }

  return records;
}

export function extractSymbols(
  text: string,
  filename: string,
  editorStyle: string,
  source: SymbolSourceKind
): SymbolRecord[] {
  const lines = text.split(/\r?\n/);

  if (editorStyle === '6502' || editorStyle === 'z80' || editorStyle === '6809') {
    return extractAsmSymbols(lines, filename, source);
  }

  if (editorStyle === 'text/x-csrc') {
    const cRecords = extractCSymbols(lines, filename, source);
    // Also support assembly-style equates or explicit keywords if embedded
    return cRecords;
  }

  // Fallback / Wiz / Rust / BASIC / other languages
  const records: SymbolRecord[] = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = stripCInlineComments(rawLine);
    const lineNo = i + 1;
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Function/method definitions (Wiz `func`, Rust `fn`, Python/BASIC `def`/`function`, `proc`)
    const funcMatch = trimmed.match(/^(?:pub\s+)?(?:inline\s+)?(?:function|func|fn|def|proc)\s+([A-Za-z_]\w*)(\s*\([^)]*\))?(?:\s*:\s*[^{;]+)?/i);
    if (funcMatch) {
      const sig = `${funcMatch[1]}${funcMatch[2] || '()'}`;
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${funcMatch[1]}`,
            name: funcMatch[1],
            kind: 'func',
            signature: trimmed.replace(/\s*\{$/, '').trim() || sig,
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          false
        )
      );
      continue;
    }

    // Variable/const declarations (Wiz `let`, `var`, `const`, `bank`)
    const varMatch = trimmed.match(/^(?:pub\s+)?(?:var|let|const|global|bank)\s+([A-Za-z_]\w*)/i);
    if (varMatch) {
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${varMatch[1]}`,
            name: varMatch[1],
            kind: 'var',
            signature: trimmed.replace(/\s*\{$/, '').replace(/;$/, '').trim(),
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          false
        )
      );
      continue;
    }

    // Type / namespace definitions
    const typeMatch = trimmed.match(/^(?:pub\s+)?(struct|class|interface|type|enum|namespace|mod)\s+([A-Za-z_]\w*)/i);
    if (typeMatch) {
      const kw = typeMatch[1].toLowerCase();
      const kind: SymbolKind =
        kw === 'struct' ? 'struct' : kw === 'enum' ? 'enum' : kw === 'namespace' || kw === 'mod' ? 'module' : 'type';
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${typeMatch[2]}`,
            name: typeMatch[2],
            kind,
            signature: `${kw} ${typeMatch[2]}`,
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          false
        )
      );
      continue;
    }

    // Labels
    const labelMatch = line.match(/^\s*([A-Za-z_]\w*)\s*:/);
    if (labelMatch && !trimmed.startsWith('//')) {
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${labelMatch[1]}`,
            name: labelMatch[1],
            kind: 'label',
            signature: trimmed,
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          true
        )
      );
      continue;
    }

    // Macros
    const macroMatch = trimmed.match(/^#define\s+([A-Za-z_]\w*)/i);
    if (macroMatch) {
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${macroMatch[1]}`,
            name: macroMatch[1],
            kind: 'macro',
            signature: trimmed,
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          false
        )
      );
      continue;
    }

    // Equates
    const equateMatch = line.match(/^\s*([A-Za-z_]\w*)\s*(?:=|equ)\s+/i);
    if (equateMatch) {
      records.push(
        attachDoc(
          {
            id: `${filename}:${lineNo}:${equateMatch[1]}`,
            name: equateMatch[1],
            kind: 'equate',
            signature: trimmed,
            source,
            file: filename,
            line: lineNo,
          },
          lines,
          lineNo,
          rawLine,
          true
        )
      );
    }
  }

  return records;
}
