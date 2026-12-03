/**
 * File-format contract parsers and validators for C64 Workshop.
 *
 * Uses battle-tested libraries instead of hand-rolled byte/XML parsing:
 *   - `binary-parser` for declarative binary header parsing (.prg, .sid, .spd, .ctm, .d64)
 *   - `fast-xml-parser` for KickAssembler <C64debugger> XML (.dbg)
 *   - `parseSymbolFile` (src/common/symbols/symbolfile.ts) for VICE symbols (.vs)
 *   - VICE `c1541` CLI on the server (src/common/contract/d64server.ts) for .d64 inspection
 */

import { Parser } from 'binary-parser';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parseSymbolFile } from '../symbols/symbolfile';

export type { C1541InspectOptions } from './d64server';
export {
  inspectD64WithC1541,
  parseC1541ListOutput,
  resolve1541RomPath,
  resolveC1541Binary,
} from './d64server';

export type {
  C64WorkspaceConfig,
  SupportedAssemblerId,
  WorkspaceCrunchConfig,
  WorkspaceDiskConfig,
  WorkspaceDiskFileEntry,
  WorkspaceLanguage,
  WorkspaceOutputConfig,
} from '../pipeline/workspaceconfig';
export {
  DEFAULT_USER_WORKSPACE_CATEGORY,
  inferWorkspaceLanguage,
  parseDiskDirective,
  parseWorkspaceConfig,
  serializeWorkspaceConfig,
  validateWorkspaceConfig,
} from '../pipeline/workspaceconfig';

export type { D64BuildFile, D64BuildOptions } from '../pipeline/d64builder';
export { buildD64Image } from '../pipeline/d64builder';

export type {
  BuildArtifactsInput,
  DbgGenerationOptions,
  VsGenerationOptions,
} from '../pipeline/artifacts';
export {
  buildPipelineArtifacts,
  ensureValidPrg,
  formatD64DirectoryPreview,
  generateDbgXml,
  generateDefaultWorkspaceJson,
  generateVsFile,
} from '../pipeline/artifacts';

export type ValidationResult<T> =
  | { valid: true; value: T }
  | { valid: false; error: string };

function wrapValidator<T>(fn: () => T): ValidationResult<T> {
  try {
    return { valid: true, value: fn() };
  } catch (err: any) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function assertUint8Array(bytes: unknown, label: string): asserts bytes is Uint8Array {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error(`${label}: expected a Uint8Array`);
  }
}

function parseHexAddress(raw: string, context: string): number {
  const trimmed = String(raw ?? '').trim();
  const match = /^(?:\$|0x)?([0-9a-fA-F]{1,4})$/.exec(trimmed);
  if (!match) {
    throw new Error(`${context}: invalid hex address "${raw}"`);
  }
  return parseInt(match[1], 16);
}

////////////////////////////////////////////////////////////////////////
// Declarative binary-parser schemas

const PrgHeaderSchema = new Parser().endianness('little').uint16('loadAddress');

const BasicStubHeaderSchema = new Parser()
  .endianness('little')
  .uint16('loadAddress')
  .uint16('nextLineAddr')
  .uint16('lineNumber');

const SidBaseHeaderSchema = new Parser()
  .endianness('big')
  .string('magic', { length: 4 })
  .uint16('version')
  .uint16('dataOffset')
  .uint16('headerLoadAddress')
  .uint16('initAddress')
  .uint16('playAddress')
  .uint16('songs')
  .uint16('startSong')
  .uint32('speed')
  .string('name', { length: 32, stripNull: true })
  .string('author', { length: 32, stripNull: true })
  .string('released', { length: 32, stripNull: true });

const SidV2ExtensionSchema = new Parser()
  .endianness('big')
  .uint16('flags')
  .uint8('startPage')
  .uint8('pageLength')
  .uint8('secondSIDAddress')
  .uint8('thirdSIDAddress');

const CtmHeaderSchema = new Parser()
  .endianness('little')
  .string('magic', { length: 3 })
  .uint8('version')
  .uint8('backgroundColor')
  .uint8('multicolor1')
  .uint8('multicolor2')
  .uint8('charColor')
  .uint8('coloringMethod')
  .uint8('flags');

const D64BamEntrySchema = new Parser()
  .endianness('little')
  .uint8('freeSectors')
  .array('bitmap', { type: 'uint8', length: 3 });

const D64BamSectorSchema = new Parser()
  .endianness('little')
  .uint8('firstDirTrack')
  .uint8('firstDirSector')
  .uint8('dosVersion')
  .uint8('unused03')
  .array('bamEntries', { type: D64BamEntrySchema, length: 35 })
  .buffer('rawDiskName', { length: 16 })
  .seek(2)
  .buffer('rawDiskId', { length: 2 })
  .seek(1)
  .buffer('rawDosType', { length: 2 });

const D64DirSlotSchema = new Parser()
  .endianness('little')
  .uint8('nextTrack')
  .uint8('nextSector')
  .uint8('rawType')
  .uint8('startTrack')
  .uint8('startSector')
  .buffer('rawName', { length: 16 })
  .seek(9)
  .uint16('sizeInBlocks');

const D64DirSectorSchema = new Parser()
  .endianness('little')
  .array('slots', { type: D64DirSlotSchema, length: 8 });

////////////////////////////////////////////////////////////////////////
// 1. .prg — Commodore 64 program binary

export interface PrgValidationOptions {
  /** Require a valid BASIC `SYS <addr>` stub at $0801. */
  requireBasicSysStub?: boolean;
}

export interface PrgInfo {
  loadAddress: number;
  endAddress: number;
  payloadLength: number;
  payload: Uint8Array;
  hasBasicSysStub: boolean;
  basicLineNumber: number | null;
  sysAddress: number | null;
}

const BASIC_TOKEN_SYS = 0x9e;

function detectBasicSysStub(bytes: Uint8Array, loadAddress: number): {
  hasBasicSysStub: boolean;
  basicLineNumber: number | null;
  sysAddress: number | null;
} {
  if (loadAddress !== 0x0801 || bytes.length < 12) {
    return { hasBasicSysStub: false, basicLineNumber: null, sysAddress: null };
  }
  const header = BasicStubHeaderSchema.parse(bytes.subarray(0, 6)) as {
    loadAddress: number;
    nextLineAddr: number;
    lineNumber: number;
  };
  const nextLineOffset = header.nextLineAddr - loadAddress + 2;
  if (header.nextLineAddr <= loadAddress || nextLineOffset < 8 || nextLineOffset >= bytes.length) {
    return { hasBasicSysStub: false, basicLineNumber: null, sysAddress: null };
  }
  let pos = 6;
  while (pos < nextLineOffset && bytes[pos] === 0x20) pos++;
  if (pos >= nextLineOffset || bytes[pos] !== BASIC_TOKEN_SYS) {
    return { hasBasicSysStub: false, basicLineNumber: null, sysAddress: null };
  }
  pos++;
  while (pos < nextLineOffset && (bytes[pos] === 0x20 || bytes[pos] === 0x28)) pos++;
  const digitStart = pos;
  while (pos < nextLineOffset && bytes[pos] >= 0x30 && bytes[pos] <= 0x39) pos++;
  if (pos === digitStart) {
    return { hasBasicSysStub: false, basicLineNumber: null, sysAddress: null };
  }
  const sysAddress = Number(String.fromCharCode(...bytes.subarray(digitStart, pos)));
  if (
    !Number.isInteger(sysAddress) ||
    sysAddress < 0 ||
    sysAddress > 0xffff ||
    bytes[nextLineOffset - 1] !== 0x00
  ) {
    return { hasBasicSysStub: false, basicLineNumber: null, sysAddress: null };
  }
  return { hasBasicSysStub: true, basicLineNumber: header.lineNumber, sysAddress };
}

export function parsePrg(bytes: Uint8Array, options: PrgValidationOptions = {}): PrgInfo {
  assertUint8Array(bytes, 'PRG');
  if (bytes.length < 3) {
    throw new Error('PRG: file must be at least 3 bytes (2-byte load address + payload)');
  }
  const { loadAddress } = PrgHeaderSchema.parse(bytes.subarray(0, 2)) as { loadAddress: number };
  const payload = bytes.subarray(2);
  const payloadLength = payload.length;
  if (loadAddress + payloadLength > 0x10000) {
    throw new Error(
      `PRG: payload (${payloadLength} bytes at $${loadAddress.toString(16).toUpperCase()}) exceeds 64 KiB address space`
    );
  }
  const endAddress = loadAddress + payloadLength - 1;
  const stub = detectBasicSysStub(bytes, loadAddress);
  if (options.requireBasicSysStub) {
    if (!stub.hasBasicSysStub || stub.sysAddress === null) {
      throw new Error('PRG: missing required BASIC SYS stub at $0801');
    }
    if (stub.sysAddress < loadAddress || stub.sysAddress > endAddress) {
      throw new Error(
        `PRG: SYS entry point ($${stub.sysAddress.toString(16).toUpperCase()}) is outside loaded PRG range`
      );
    }
  }
  return {
    loadAddress,
    endAddress,
    payloadLength,
    payload,
    ...stub,
  };
}

export function validatePrg(
  bytes: Uint8Array,
  options?: PrgValidationOptions
): ValidationResult<PrgInfo> {
  return wrapValidator(() => parsePrg(bytes, options));
}

////////////////////////////////////////////////////////////////////////
// 2. .dbg — KickAssembler XML debug info (via fast-xml-parser)

export interface DbgSourceFile {
  index: number;
  file: string;
}

export interface DbgLineSpan {
  segment: string;
  block: string;
  startAddress: number;
  endAddress: number;
  fileIndex: number;
  line1: number;
  col1: number;
  line2: number;
  col2: number;
}

export interface DbgLabel {
  segment: string;
  address: number;
  name: string;
}

export interface DbgBreakpoint {
  segment: string;
  address: number;
  argument: string;
}

export interface DbgWatchpoint {
  segment: string;
  address1: number;
  address2: number | null;
  argument: string;
}

export interface DbgInfo {
  version: string;
  sources: DbgSourceFile[];
  spans: DbgLineSpan[];
  labels: DbgLabel[];
  breakpoints: DbgBreakpoint[];
  watchpoints: DbgWatchpoint[];
}

const dbgXmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
  isArray: (name) =>
    name === 'Sources' ||
    name === 'Segment' ||
    name === 'Block' ||
    name === 'Labels' ||
    name === 'Breakpoints' ||
    name === 'Watchpoints',
});

function extractXmlText(node: any): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node['#text'] === 'string') return node['#text'];
  return '';
}

export function parseDbg(xmlText: string): DbgInfo {
  if (typeof xmlText !== 'string' || !xmlText.trim()) {
    throw new Error('DBG: empty or non-string content');
  }
  const xmlValidity = XMLValidator.validate(xmlText);
  if (xmlValidity !== true) {
    throw new Error(`DBG: invalid XML (${xmlValidity.err?.msg || 'syntax error'})`);
  }
  const parsed = dbgXmlParser.parse(xmlText);
  const root = parsed?.C64debugger;
  if (!root || typeof root !== 'object') {
    throw new Error('DBG: missing <C64debugger> root element');
  }
  const version = String(root['@_version'] ?? '').trim();
  if (!version) {
    throw new Error('DBG: missing version attribute on <C64debugger>');
  }

  const sources: DbgSourceFile[] = [];
  const sourceIds = new Set<number>();
  for (const srcNode of root.Sources || []) {
    for (const rawLine of extractXmlText(srcNode).split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const comma = line.indexOf(',');
      if (comma <= 0) {
        throw new Error(`DBG: malformed <Sources> entry "${line}"`);
      }
      const indexStr = line.slice(0, comma).trim();
      const file = line.slice(comma + 1).trim();
      if (!/^\d+$/.test(indexStr) || !file) {
        throw new Error(`DBG: invalid <Sources> entry "${line}"`);
      }
      const index = Number(indexStr);
      if (sourceIds.has(index)) {
        throw new Error(`DBG: duplicate source index ${index}`);
      }
      sourceIds.add(index);
      sources.push({ index, file });
    }
  }

  const spans: DbgLineSpan[] = [];
  for (const segNode of root.Segment || []) {
    const segmentName = String(segNode?.['@_name'] ?? 'Default').trim() || 'Default';
    for (const blockNode of segNode?.Block || []) {
      const blockName = String(blockNode?.['@_name'] ?? '').trim();
      for (const rawLine of extractXmlText(blockNode).split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const parts = line.split(',').map((s) => s.trim());
        if (parts.length !== 7) {
          throw new Error(`DBG: block span must have 7 fields: "${line}"`);
        }
        const startAddress = parseHexAddress(parts[0], 'DBG span start');
        const endAddress = parseHexAddress(parts[1], 'DBG span end');
        if (endAddress < startAddress) {
          throw new Error(`DBG: span end precedes start in "${line}"`);
        }
        if (!/^\d+$/.test(parts[2])) {
          throw new Error(`DBG: invalid file index in "${line}"`);
        }
        const fileIndex = Number(parts[2]);
        if (!sourceIds.has(fileIndex)) {
          throw new Error(`DBG: span references undeclared source index ${fileIndex}`);
        }
        const [line1, col1, line2, col2] = parts.slice(3).map((v) => {
          if (!/^\d+$/.test(v)) throw new Error(`DBG: invalid line/col in "${line}"`);
          return Number(v);
        });
        if (line1 < 1 || line2 < line1 || col1 < 1 || col2 < 1) {
          throw new Error(`DBG: invalid source coordinates in "${line}"`);
        }
        spans.push({
          segment: segmentName,
          block: blockName,
          startAddress,
          endAddress,
          fileIndex,
          line1,
          col1,
          line2,
          col2,
        });
      }
    }
  }

  const labels: DbgLabel[] = [];
  for (const labelNode of root.Labels || []) {
    for (const rawLine of extractXmlText(labelNode).split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length < 3 || !parts[0] || !parts[2]) {
        throw new Error(`DBG: malformed <Labels> entry "${line}"`);
      }
      const address = parseHexAddress(parts[1], 'DBG label');
      labels.push({ segment: parts[0], address, name: parts[2] });
    }
  }

  const breakpoints: DbgBreakpoint[] = [];
  for (const bpNode of root.Breakpoints || []) {
    for (const rawLine of extractXmlText(bpNode).split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) {
        throw new Error(`DBG: malformed <Breakpoints> entry "${line}"`);
      }
      const address = parseHexAddress(parts[1], 'DBG breakpoint');
      breakpoints.push({
        segment: parts[0],
        address,
        argument: parts.slice(2).join(','),
      });
    }
  }

  const watchpoints: DbgWatchpoint[] = [];
  for (const wpNode of root.Watchpoints || []) {
    for (const rawLine of extractXmlText(wpNode).split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) {
        throw new Error(`DBG: malformed <Watchpoints> entry "${line}"`);
      }
      const address1 = parseHexAddress(parts[1], 'DBG watchpoint');
      const address2 = parts[2] ? parseHexAddress(parts[2], 'DBG watchpoint end') : null;
      if (address2 !== null && address2 < address1) {
        throw new Error(`DBG: watchpoint end precedes start in "${line}"`);
      }
      watchpoints.push({
        segment: parts[0],
        address1,
        address2,
        argument: parts.slice(3).join(','),
      });
    }
  }

  return { version, sources, spans, labels, breakpoints, watchpoints };
}

export function validateDbg(xmlText: string): ValidationResult<DbgInfo> {
  return wrapValidator(() => parseDbg(xmlText));
}

////////////////////////////////////////////////////////////////////////
// 3. .vs — VICE monitor symbol / breakpoint file (reusing parseSymbolFile)

export interface VsValidationOptions {
  /** Allow an empty symbol/breakpoint file (default: false). */
  allowEmpty?: boolean;
}

export interface VsSymbolEntry {
  name: string;
  rawName: string;
  address: number;
  line: number;
}

export interface VsFileInfo {
  symbols: { [name: string]: number };
  labels: VsSymbolEntry[];
  breakpoints: number[];
}

const VS_LABEL_RE =
  /^\s*(?:al|add_label)\s+(?:C:)?\$?([0-9A-Fa-f]{1,4})\s+([^\s;#]+)\s*(?:[;#].*)?$/i;
const VS_BREAK_RE =
  /^\s*(?:bk|break)\s+(?:C:)?\$?([0-9A-Fa-f]{1,4})\s*(?:[;#].*)?$/i;
const VS_IDENT_RE = /^\.?[A-Za-z_.$@][A-Za-z0-9_.$@]*$/;

export function parseVs(text: string, options: VsValidationOptions = {}): VsFileInfo {
  if (typeof text !== 'string') {
    throw new Error('VS: expected string content');
  }
  const normalizedForSymbolFile: string[] = [];
  const labels: VsSymbolEntry[] = [];
  const breakpoints: number[] = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) {
      continue;
    }
    const labelMatch = VS_LABEL_RE.exec(raw);
    if (labelMatch) {
      const hexAddr = labelMatch[1];
      const rawName = labelMatch[2];
      if (!VS_IDENT_RE.test(rawName)) {
        throw new Error(`VS line ${lineNo}: invalid symbol identifier "${rawName}"`);
      }
      const name = rawName.startsWith('.') ? rawName.slice(1) : rawName;
      if (!name) {
        throw new Error(`VS line ${lineNo}: empty symbol name`);
      }
      normalizedForSymbolFile.push(`al ${hexAddr} .${name}`);
      labels.push({ name, rawName, address: parseInt(hexAddr, 16), line: lineNo });
      continue;
    }
    const breakMatch = VS_BREAK_RE.exec(raw);
    if (breakMatch) {
      breakpoints.push(parseInt(breakMatch[1], 16));
      continue;
    }
    throw new Error(`VS line ${lineNo}: unrecognized or malformed command "${trimmed}"`);
  }

  if (!options.allowEmpty && labels.length === 0 && breakpoints.length === 0) {
    throw new Error('VS: file contains no valid symbol or breakpoint commands');
  }

  // Delegate symbol map construction to the repository's symbolfile parser
  const symbols = parseSymbolFile(normalizedForSymbolFile.join('\n'));
  return { symbols, labels, breakpoints };
}

export function validateVs(
  text: string,
  options?: VsValidationOptions
): ValidationResult<VsFileInfo> {
  return wrapValidator(() => parseVs(text, options));
}

////////////////////////////////////////////////////////////////////////
// 4. .d64 — Commodore 1541 disk image & directory (via binary-parser + c1541 server helper)

export type D64FileType = 'DEL' | 'SEQ' | 'PRG' | 'USR' | 'REL';

export interface D64DirectoryEntry {
  name: string;
  fileType: D64FileType;
  closed: boolean;
  locked: boolean;
  startTrack: number;
  startSector: number;
  sizeInBlocks: number;
}

export interface D64DiskInfo {
  tracks: 35 | 40;
  hasErrorBytes: boolean;
  diskName: string;
  diskId: string;
  dosVersion: number;
  dosType: string;
  freeBlocks: number;
  entries: D64DirectoryEntry[];
}

export const VALID_D64_SIZES: {
  [byteLength: number]: { tracks: 35 | 40; sectors: number; hasErrorBytes: boolean };
} = {
  174848: { tracks: 35, sectors: 683, hasErrorBytes: false },
  175531: { tracks: 35, sectors: 683, hasErrorBytes: true },
  196608: { tracks: 40, sectors: 768, hasErrorBytes: false },
  197376: { tracks: 40, sectors: 768, hasErrorBytes: true },
};

const D64_FILE_TYPES: D64FileType[] = ['DEL', 'SEQ', 'PRG', 'USR', 'REL'];

export function sectorsForD64Track(track: number): number {
  if (track >= 1 && track <= 17) return 21;
  if (track >= 18 && track <= 24) return 19;
  if (track >= 25 && track <= 30) return 18;
  if (track >= 31 && track <= 40) return 17;
  return 0;
}

export function d64SectorOffset(track: number, sector: number, maxTracks: 35 | 40 = 35): number {
  if (!Number.isInteger(track) || !Number.isInteger(sector) || track < 1 || track > maxTracks) {
    throw new Error(`D64: invalid track ${track} (valid: 1..${maxTracks})`);
  }
  const maxSectors = sectorsForD64Track(track);
  if (sector < 0 || sector >= maxSectors) {
    throw new Error(`D64: invalid sector ${sector} on track ${track} (valid: 0..${maxSectors - 1})`);
  }
  let blocksBefore = 0;
  for (let t = 1; t < track; t++) {
    blocksBefore += sectorsForD64Track(t);
  }
  return (blocksBefore + sector) * 256;
}

function decodePetsciiBuffer(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0xa0 || b === 0x00) break;
    chars.push(String.fromCharCode(b));
  }
  return chars.join('');
}

export function parseD64Directory(bytes: Uint8Array): D64DiskInfo {
  assertUint8Array(bytes, 'D64');
  const layout = VALID_D64_SIZES[bytes.length];
  if (!layout) {
    throw new Error(
      `D64: invalid image size ${bytes.length} bytes (expected 174848, 175531, 196608, or 197376)`
    );
  }

  const bamOffset = d64SectorOffset(18, 0, layout.tracks);
  const bam = D64BamSectorSchema.parse(bytes.subarray(bamOffset, bamOffset + 256)) as {
    firstDirTrack: number;
    firstDirSector: number;
    dosVersion: number;
    bamEntries: { freeSectors: number; bitmap: number[] }[];
    rawDiskName: Uint8Array;
    rawDiskId: Uint8Array;
    rawDosType: Uint8Array;
  };

  if (bam.dosVersion !== 0x41) {
    throw new Error(
      `D64: unsupported or corrupt DOS version byte 0x${bam.dosVersion.toString(16)} (expected 0x41 'A')`
    );
  }

  let freeBlocks = 0;
  for (let track = 1; track <= 35; track++) {
    const freeInTrack = bam.bamEntries[track - 1].freeSectors;
    const maxSectors = sectorsForD64Track(track);
    if (freeInTrack > maxSectors) {
      throw new Error(
        `D64: corrupt BAM on track ${track} (${freeInTrack} free sectors > max ${maxSectors})`
      );
    }
    if (track !== 18) {
      freeBlocks += freeInTrack;
    }
  }

  const diskName = decodePetsciiBuffer(bam.rawDiskName);
  const diskId = decodePetsciiBuffer(bam.rawDiskId);
  const dosType = decodePetsciiBuffer(bam.rawDosType);

  const entries: D64DirectoryEntry[] = [];
  const visitedSectors = new Set<string>();
  let dirTrack = bam.firstDirTrack;
  let dirSector = bam.firstDirSector;

  while (dirTrack !== 0) {
    const key = `${dirTrack}:${dirSector}`;
    if (visitedSectors.has(key)) {
      throw new Error(`D64: cycle detected in directory chain at (${dirTrack}, ${dirSector})`);
    }
    visitedSectors.add(key);

    const sectorOffset = d64SectorOffset(dirTrack, dirSector, layout.tracks);
    const parsedSector = D64DirSectorSchema.parse(
      bytes.subarray(sectorOffset, sectorOffset + 256)
    ) as {
      slots: {
        nextTrack: number;
        nextSector: number;
        rawType: number;
        startTrack: number;
        startSector: number;
        rawName: Uint8Array;
        sizeInBlocks: number;
      }[];
    };

    const nextTrack = parsedSector.slots[0].nextTrack;
    const nextSector = parsedSector.slots[0].nextSector;

    for (let slotIndex = 0; slotIndex < parsedSector.slots.length; slotIndex++) {
      const slot = parsedSector.slots[slotIndex];
      if (slot.rawType === 0x00) continue;

      const typeIndex = slot.rawType & 0x07;
      if (typeIndex > 4) {
        throw new Error(`D64: invalid file type code ${typeIndex} in directory slot ${slotIndex}`);
      }
      const fileType = D64_FILE_TYPES[typeIndex];
      const locked = (slot.rawType & 0x40) !== 0;
      const closed = (slot.rawType & 0x80) !== 0;
      const name = decodePetsciiBuffer(slot.rawName);

      if (fileType !== 'DEL') {
        if (slot.startTrack === 0 && slot.sizeInBlocks > 0) {
          throw new Error(`D64: active entry "${name}" has non-zero blocks but startTrack is 0`);
        }
        if (slot.startTrack !== 0) {
          d64SectorOffset(slot.startTrack, slot.startSector, layout.tracks);
        }
      }

      entries.push({
        name,
        fileType,
        closed,
        locked,
        startTrack: slot.startTrack,
        startSector: slot.startSector,
        sizeInBlocks: slot.sizeInBlocks,
      });
    }

    dirTrack = nextTrack;
    dirSector = nextSector;
  }

  return {
    tracks: layout.tracks,
    hasErrorBytes: layout.hasErrorBytes,
    diskName,
    diskId,
    dosVersion: bam.dosVersion,
    dosType,
    freeBlocks,
    entries,
  };
}

export function validateD64(bytes: Uint8Array): ValidationResult<D64DiskInfo> {
  return wrapValidator(() => parseD64Directory(bytes));
}

////////////////////////////////////////////////////////////////////////
// 5. .spd — SpritePad / SpritePad Pro sprite data (v1-v5 + legacy free format)
//
// Layout (community reconstruction, cross-checked against vs64's rclib and
// real SpritePad files):
//   legacy "free" (.spr-style, no magic): [bg][mc1][mc2] then N blocks of 64
//     bytes (63 data + 1 flags), N = (size-3)/64
//   v1:  "SPD" 01 [sprites-1] [anims-1] [bg] [mc1] [mc2]          -> data @9
//   v2:  "SPD" 02 [flags] sprites:u16 tiles:u16 anims:u16 tileW tileH
//        [bg] [mc1] [mc2]                                          -> data @16
//   v3:  like v2 but anims are u8 stored as count-1 (sprAnims@9, tileAnims@10)
//   v4/v5: like v3 + spriteOverlayDist:u16 @16, tileOverlayDist:u16 @18
//        -> data @20
//   each sprite/tile block: 63 data bytes + 1 flags byte
//     (low nibble = color, 0x80 multicolor, 0x40 double-Y, 0x20 double-X,
//      0x10 overlay)
//   after sprites (and tiles in v2+): animation records, best-effort:
//     per animation: u8 frameCount, frameCount x u8 spriteIndex, u8 speed

export interface SpdSprite {
  /** 63 data bytes (the VIC-II reads 63; byte 64 is the flags byte) */
  data: Uint8Array;
  color: number;          // 0..15
  multicolor: boolean;
  doubleX: boolean;
  doubleY: boolean;
  overlay: boolean;
  flags: number;
}

export interface SpdAnimation {
  frames: number[];       // sprite indices
  speed: number;          // delay byte, 0 when absent
}

export interface SpdInfo {
  format: 'spd-header' | 'spd-legacy';
  version: number;               // 0 = legacy free version
  contentFlags: number;
  spriteCount: number;
  tileCount: number;
  animationCount: number;        // sprite animations
  tileAnimationCount: number;
  tileWidth: number;
  tileHeight: number;
  backgroundColor: number;
  multicolor1: number;
  multicolor2: number;
  spriteOverlayDistance: number; // v4+
  tileOverlayDistance: number;   // v4+
  spriteDataOffset: number;
  sprites: SpdSprite[];
  tiles: SpdSprite[];
  animations: SpdAnimation[];    // best-effort parse of the trailer
  trailer: Uint8Array;           // raw bytes after sprite/tile data
}

function parseSpdBlock(bytes: Uint8Array, off: number): SpdSprite {
  const flags = bytes[off + 63];
  return {
    data: bytes.slice(off, off + 63),
    color: flags & 0x0f,
    multicolor: (flags & 0x80) !== 0,
    doubleY: (flags & 0x40) !== 0,
    doubleX: (flags & 0x20) !== 0,
    overlay: (flags & 0x10) !== 0,
    flags,
  };
}

function checkColor(v: number, what: string): number {
  if (v > 15) throw new Error(`SPD: ${what} must be in range 0..15, got ${v}`);
  return v & 0x0f;
}

export function parseSpd(bytes: Uint8Array): SpdInfo {
  assertUint8Array(bytes, 'SPD');
  const u16 = (o: number) => bytes[o] | (bytes[o + 1] << 8);

  // ---- legacy free version: no "SPD" magic
  if (!(bytes.length >= 3 && bytes[0] === 0x53 && bytes[1] === 0x50 && bytes[2] === 0x44)) {
    if (bytes.length < 67 || (bytes.length - 3) % 64 !== 0) {
      throw new Error('SPD: file is neither a valid "SPD" header file nor a 3+64*N legacy SpritePad file');
    }
    const backgroundColor = checkColor(bytes[0], 'legacy backgroundColor');
    const multicolor1 = checkColor(bytes[1], 'legacy multicolor1');
    const multicolor2 = checkColor(bytes[2], 'legacy multicolor2');
    const sprites: SpdSprite[] = [];
    for (let off = 3; off + 64 <= bytes.length; off += 64) sprites.push(parseSpdBlock(bytes, off));
    return {
      format: 'spd-legacy', version: 0, contentFlags: 0,
      spriteCount: sprites.length, tileCount: 0, animationCount: 0, tileAnimationCount: 0,
      tileWidth: 0, tileHeight: 0,
      backgroundColor, multicolor1, multicolor2,
      spriteOverlayDistance: 0, tileOverlayDistance: 0,
      spriteDataOffset: 3, sprites, tiles: [], animations: [],
      trailer: new Uint8Array(0),
    };
  }

  // ---- SPD header versions 1..5
  const version = bytes[3];
  if (version < 1 || version > 5) throw new Error(`SPD: unsupported header version ${version}`);
  if (bytes.length < 9) throw new Error('SPD: header truncated');

  let contentFlags = 0;
  let spriteCount: number, tileCount = 0, animationCount = 0, tileAnimationCount = 0;
  let tileWidth = 0, tileHeight = 0;
  let bgOff: number, dataOffset: number;
  let spriteOverlayDistance = 0, tileOverlayDistance = 0;

  if (version === 1) {
    spriteCount = bytes[4] + 1;
    animationCount = bytes[5] + 1;
    bgOff = 6;
    dataOffset = 9;
  } else {
    if (bytes.length < 16) throw new Error(`SPD: v${version} header truncated`);
    contentFlags = bytes[4];
    spriteCount = u16(5);
    tileCount = u16(7);
    if (version === 2) {
      animationCount = u16(9);
      tileWidth = bytes[11];
      tileHeight = bytes[12];
    } else {
      animationCount = bytes[9] + 1;
      tileAnimationCount = bytes[10] + 1;
      tileWidth = bytes[11];
      tileHeight = bytes[12];
    }
    bgOff = 13;
    if (version >= 4) {
      if (bytes.length < 20) throw new Error(`SPD: v${version} header truncated`);
      spriteOverlayDistance = u16(16);
      tileOverlayDistance = u16(18);
      dataOffset = 20;
    } else {
      dataOffset = 16;
    }
  }
  if (spriteCount < 1 && version >= 2) throw new Error('SPD: spriteCount must be >= 1');

  const backgroundColor = checkColor(bytes[bgOff], 'backgroundColor');
  const multicolor1 = checkColor(bytes[bgOff + 1], 'multicolor1');
  const multicolor2 = checkColor(bytes[bgOff + 2], 'multicolor2');

  // ---- sprite blocks (63 data + 1 flags each)
  const sprites: SpdSprite[] = [];
  let off = dataOffset;
  for (let i = 0; i < spriteCount; i++) {
    if (off + 64 > bytes.length) {
      throw new Error(`SPD: truncated sprite payload (expected at least ${dataOffset + spriteCount * 64} bytes, got ${bytes.length})`);
    }
    sprites.push(parseSpdBlock(bytes, off));
    off += 64;
  }

  // ---- tile blocks (v2+)
  const tiles: SpdSprite[] = [];
  if (version >= 2) {
    for (let i = 0; i < tileCount; i++) {
      if (off + 64 > bytes.length) throw new Error('SPD: truncated tile payload');
      tiles.push(parseSpdBlock(bytes, off));
      off += 64;
    }
  }

  // ---- animation trailer, best-effort: u8 count, count x u8 frames, u8 speed
  const animations: SpdAnimation[] = [];
  const animTotal = version === 1 ? animationCount : animationCount;
  let p = off;
  for (let i = 0; i < animTotal && p < bytes.length; i++) {
    const n = bytes[p++];
    if (p + n > bytes.length) break;
    const frames: number[] = [];
    for (let f = 0; f < n; f++) frames.push(bytes[p++]);
    const speed = p < bytes.length ? bytes[p++] : 0;
    animations.push({ frames, speed });
  }

  return {
    format: 'spd-header', version, contentFlags,
    spriteCount, tileCount, animationCount, tileAnimationCount,
    tileWidth, tileHeight,
    backgroundColor, multicolor1, multicolor2,
    spriteOverlayDistance, tileOverlayDistance,
    spriteDataOffset: dataOffset, sprites, tiles, animations,
    trailer: bytes.slice(off),
  };
}

export function validateSpd(bytes: Uint8Array): ValidationResult<SpdInfo> {
  return wrapValidator(() => parseSpd(bytes));
}

////////////////////////////////////////////////////////////////////////
// 6. .ctm — CharPad character / tile / map file (via binary-parser)

export interface CtmInfo {
  version: number;
  backgroundColor: number;
  multicolor1: number;
  multicolor2: number;
  charColor: number;
  coloringMethod: number;
  flags: number;
  byteLength: number;
}

export function parseCtm(bytes: Uint8Array): CtmInfo {
  assertUint8Array(bytes, 'CTM');
  if (bytes.length < 28) {
    throw new Error('CTM: file too short (minimum 28 bytes for header + 1 character)');
  }
  const hdr = CtmHeaderSchema.parse(bytes.subarray(0, 10)) as {
    magic: string;
    version: number;
    backgroundColor: number;
    multicolor1: number;
    multicolor2: number;
    charColor: number;
    coloringMethod: number;
    flags: number;
  };
  if (hdr.magic !== 'CTM') {
    throw new Error('CTM: missing "CTM" magic header');
  }
  if (hdr.version < 1 || hdr.version > 9) {
    throw new Error(`CTM: unsupported version ${hdr.version}`);
  }
  if (
    hdr.backgroundColor > 15 ||
    hdr.multicolor1 > 15 ||
    hdr.multicolor2 > 15 ||
    hdr.charColor > 15
  ) {
    throw new Error('CTM: C64 palette colors in bytes 4..7 must be in range 0..15');
  }
  return {
    version: hdr.version,
    backgroundColor: hdr.backgroundColor,
    multicolor1: hdr.multicolor1,
    multicolor2: hdr.multicolor2,
    charColor: hdr.charColor,
    coloringMethod: hdr.coloringMethod,
    flags: hdr.flags,
    byteLength: bytes.length,
  };
}

export function validateCtm(bytes: Uint8Array): ValidationResult<CtmInfo> {
  return wrapValidator(() => parseCtm(bytes));
}

////////////////////////////////////////////////////////////////////////
// 7. .sid — PSID / RSID header and payload (via binary-parser)

export interface SidHeaderInfo {
  magic: 'PSID' | 'RSID';
  version: 1 | 2 | 3 | 4;
  dataOffset: number;
  headerLoadAddress: number;
  effectiveLoadAddress: number;
  initAddress: number;
  effectiveInitAddress: number;
  playAddress: number;
  songs: number;
  startSong: number;
  speed: number;
  name: string;
  author: string;
  released: string;
  flags: number | null;
  startPage: number | null;
  pageLength: number | null;
  secondSIDAddress: number | null;
  thirdSIDAddress: number | null;
  payloadOffset: number;
  payloadLength: number;
}

export function parseSidHeader(bytes: Uint8Array): SidHeaderInfo {
  assertUint8Array(bytes, 'SID');
  if (bytes.length < 0x76) {
    throw new Error('SID: file is shorter than minimum 118-byte PSID/RSID header');
  }

  const base = SidBaseHeaderSchema.parse(bytes.subarray(0, 0x76)) as {
    magic: string;
    version: number;
    dataOffset: number;
    headerLoadAddress: number;
    initAddress: number;
    playAddress: number;
    songs: number;
    startSong: number;
    speed: number;
    name: string;
    author: string;
    released: string;
  };

  if (base.magic !== 'PSID' && base.magic !== 'RSID') {
    throw new Error(`SID: invalid magic "${base.magic}" (expected "PSID" or "RSID")`);
  }
  if (base.version !== 1 && base.version !== 2 && base.version !== 3 && base.version !== 4) {
    throw new Error(`SID: unsupported version ${base.version} (expected 1..4)`);
  }
  const expectedOffset = base.version === 1 ? 0x0076 : 0x007c;
  if (base.dataOffset !== expectedOffset) {
    throw new Error(
      `SID: invalid dataOffset 0x${base.dataOffset.toString(16)} for version ${base.version} (expected 0x${expectedOffset.toString(16)})`
    );
  }
  if (bytes.length <= base.dataOffset) {
    throw new Error('SID: file contains header only, missing music payload');
  }
  if (base.songs < 1 || base.songs > 256) {
    throw new Error(`SID: invalid song count ${base.songs} (expected 1..256)`);
  }
  if (base.startSong < 1 || base.startSong > base.songs) {
    throw new Error(`SID: startSong (${base.startSong}) must be between 1 and songs (${base.songs})`);
  }

  let effectiveLoadAddress: number;
  let payloadOffset: number;
  if (base.headerLoadAddress === 0) {
    if (bytes.length < base.dataOffset + 3) {
      throw new Error('SID: header loadAddress is 0, but data payload is shorter than 3 bytes');
    }
    const { loadAddress } = PrgHeaderSchema.parse(
      bytes.subarray(base.dataOffset, base.dataOffset + 2)
    ) as { loadAddress: number };
    effectiveLoadAddress = loadAddress;
    payloadOffset = base.dataOffset + 2;
  } else {
    effectiveLoadAddress = base.headerLoadAddress;
    payloadOffset = base.dataOffset;
  }

  const payloadLength = bytes.length - payloadOffset;
  if (payloadLength < 1) {
    throw new Error('SID: empty music payload');
  }
  if (effectiveLoadAddress + payloadLength > 0x10000) {
    throw new Error(
      `SID: payload (${payloadLength} bytes at $${effectiveLoadAddress.toString(16).toUpperCase()}) exceeds 64 KiB C64 memory`
    );
  }

  if (base.magic === 'RSID') {
    if (base.headerLoadAddress !== 0) {
      throw new Error('SID: RSID header loadAddress must be 0');
    }
    if (base.playAddress !== 0) {
      throw new Error('SID: RSID header playAddress must be 0');
    }
    if (effectiveLoadAddress < 0x07e8) {
      throw new Error(
        `SID: RSID effective load address $${effectiveLoadAddress.toString(16).toUpperCase()} must be >= $07E8`
      );
    }
  }

  let flags: number | null = null;
  let startPage: number | null = null;
  let pageLength: number | null = null;
  let secondSIDAddress: number | null = null;
  let thirdSIDAddress: number | null = null;
  if (base.version >= 2) {
    const ext = SidV2ExtensionSchema.parse(bytes.subarray(0x76, 0x7c)) as {
      flags: number;
      startPage: number;
      pageLength: number;
      secondSIDAddress: number;
      thirdSIDAddress: number;
    };
    flags = ext.flags;
    startPage = ext.startPage;
    pageLength = ext.pageLength;
    secondSIDAddress = ext.secondSIDAddress;
    thirdSIDAddress = ext.thirdSIDAddress;
  }

  return {
    magic: base.magic,
    version: base.version,
    dataOffset: base.dataOffset,
    headerLoadAddress: base.headerLoadAddress,
    effectiveLoadAddress,
    initAddress: base.initAddress,
    effectiveInitAddress: base.initAddress === 0 ? effectiveLoadAddress : base.initAddress,
    playAddress: base.playAddress,
    songs: base.songs,
    startSong: base.startSong,
    speed: base.speed,
    name: base.name,
    author: base.author,
    released: base.released,
    flags,
    startPage,
    pageLength,
    secondSIDAddress,
    thirdSIDAddress,
    payloadOffset,
    payloadLength,
  };
}

export function validateSid(bytes: Uint8Array): ValidationResult<SidHeaderInfo> {
  return wrapValidator(() => parseSidHeader(bytes));
}

////////////////////////////////////////////////////////////////////////
// 8. .bin — Raw binary asset

export interface BinValidationOptions {
  /** Target C64 address where the binary will be loaded (0x0000..0xFFFF). */
  loadAddress?: number;
  /** Required byte multiple (e.g. 8 for charset data, 64 for raw sprites). */
  byteAlignment?: number;
  /** Maximum allowed size in bytes (default: 65536). */
  maxLength?: number;
}

export interface BinInfo {
  byteLength: number;
  loadAddress: number | null;
  endAddress: number | null;
}

export function parseBin(bytes: Uint8Array, options: BinValidationOptions = {}): BinInfo {
  assertUint8Array(bytes, 'BIN');
  const maxLength = options.maxLength ?? 0x10000;
  if (bytes.length < 1) {
    throw new Error('BIN: file must not be empty');
  }
  if (bytes.length > maxLength) {
    throw new Error(`BIN: file length (${bytes.length} bytes) exceeds maximum (${maxLength} bytes)`);
  }
  if (options.byteAlignment !== undefined) {
    if (!Number.isInteger(options.byteAlignment) || options.byteAlignment < 1) {
      throw new Error(`BIN: invalid byteAlignment ${options.byteAlignment}`);
    }
    if (bytes.length % options.byteAlignment !== 0) {
      throw new Error(
        `BIN: file length (${bytes.length}) is not a multiple of ${options.byteAlignment} bytes`
      );
    }
  }
  let loadAddress: number | null = null;
  let endAddress: number | null = null;
  if (options.loadAddress !== undefined) {
    if (
      !Number.isInteger(options.loadAddress) ||
      options.loadAddress < 0 ||
      options.loadAddress > 0xffff
    ) {
      throw new Error(`BIN: invalid loadAddress ${options.loadAddress}`);
    }
    if (options.loadAddress + bytes.length > 0x10000) {
      throw new Error(
        `BIN: binary (${bytes.length} bytes at $${options.loadAddress.toString(16).toUpperCase()}) exceeds 64 KiB address space`
      );
    }
    loadAddress = options.loadAddress;
    endAddress = options.loadAddress + bytes.length - 1;
  }
  return {
    byteLength: bytes.length,
    loadAddress,
    endAddress,
  };
}

export function validateBin(
  bytes: Uint8Array,
  options?: BinValidationOptions
): ValidationResult<BinInfo> {
  return wrapValidator(() => parseBin(bytes, options));
}
