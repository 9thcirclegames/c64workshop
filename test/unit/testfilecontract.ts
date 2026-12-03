import assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it } from 'mocha';
import {
  d64SectorOffset,
  inspectD64WithC1541,
  parseBin,
  parseC1541ListOutput,
  parseCtm,
  parseD64Directory,
  parseDbg,
  parsePrg,
  parseSidHeader,
  parseSpd,
  parseVs,
  resolveC1541Binary,
  sectorsForD64Track,
  validateBin,
  validateCtm,
  validateD64,
  validateDbg,
  validatePrg,
  validateSid,
  validateSpd,
  validateVs,
} from '../../src/common/contract';

function writePetsciiField(buf: Uint8Array, offset: number, length: number, text: string): void {
  buf.fill(0xa0, offset, offset + length);
  for (let i = 0; i < Math.min(length, text.length); i++) {
    buf[offset + i] = text.charCodeAt(i);
  }
}

function createMinimalD64(tracks: 35 | 40 = 35, withErrorBytes = false): Uint8Array {
  const sectors = tracks === 35 ? 683 : 768;
  const size = sectors * 256 + (withErrorBytes ? sectors : 0);
  const img = new Uint8Array(size);
  const bam = d64SectorOffset(18, 0, tracks);

  // Track 18, Sector 1 as first directory sector; DOS version 'A' (0x41)
  img[bam + 0] = 18;
  img[bam + 1] = 1;
  img[bam + 2] = 0x41;

  for (let t = 1; t <= 35; t++) {
    const entry = bam + 4 + (t - 1) * 4;
    img[entry] = t === 18 ? 17 : sectorsForD64Track(t);
    img[entry + 1] = 0xff;
    img[entry + 2] = 0xff;
    img[entry + 3] = 0x1f;
  }

  writePetsciiField(img, bam + 0x90, 16, 'WORKSHOP DISK');
  writePetsciiField(img, bam + 0xa2, 2, '64');
  writePetsciiField(img, bam + 0xa5, 2, '2A');

  const dir1 = d64SectorOffset(18, 1, tracks);
  img[dir1 + 0] = 0;
  img[dir1 + 1] = 0xff;

  return img;
}

function writeD64Entry(
  img: Uint8Array,
  dirSectorOffset: number,
  slot: number,
  opts: {
    rawType: number;
    startTrack: number;
    startSector: number;
    name: string;
    blocks: number;
  }
): void {
  const base = dirSectorOffset + slot * 32;
  img[base + 2] = opts.rawType;
  img[base + 3] = opts.startTrack;
  img[base + 4] = opts.startSector;
  writePetsciiField(img, base + 5, 16, opts.name);
  img[base + 0x1e] = opts.blocks & 0xff;
  img[base + 0x1f] = (opts.blocks >> 8) & 0xff;
}

function createSidBuffer(opts: {
  magic?: 'PSID' | 'RSID';
  version?: 1 | 2 | 3 | 4;
  dataOffset?: number;
  headerLoadAddress?: number;
  embeddedLoadAddress?: number;
  initAddress?: number;
  playAddress?: number;
  songs?: number;
  startSong?: number;
  speed?: number;
  name?: string;
  author?: string;
  released?: string;
  flags?: number;
  payload?: Uint8Array;
}): Uint8Array {
  const magic = opts.magic ?? 'PSID';
  const version = opts.version ?? 2;
  const dataOffset = opts.dataOffset ?? (version === 1 ? 0x0076 : 0x007c);
  const headerLoadAddress = opts.headerLoadAddress ?? 0;
  const embeddedLoadAddress = opts.embeddedLoadAddress ?? 0x1000;
  const payload = opts.payload ?? new Uint8Array([0xa9, 0x00, 0x60]);
  const extraLoadBytes = headerLoadAddress === 0 ? 2 : 0;
  const buf = new Uint8Array(dataOffset + extraLoadBytes + payload.length);

  for (let i = 0; i < 4; i++) buf[i] = magic.charCodeAt(i);
  const writeBE16 = (ofs: number, val: number) => {
    buf[ofs] = (val >> 8) & 0xff;
    buf[ofs + 1] = val & 0xff;
  };
  writeBE16(0x04, version);
  writeBE16(0x06, dataOffset);
  writeBE16(0x08, headerLoadAddress);
  writeBE16(0x0a, opts.initAddress ?? 0x1000);
  writeBE16(0x0c, opts.playAddress ?? (magic === 'RSID' ? 0 : 0x1003));
  writeBE16(0x0e, opts.songs ?? 2);
  writeBE16(0x10, opts.startSong ?? 1);

  const speed = opts.speed ?? 0;
  buf[0x12] = (speed >>> 24) & 0xff;
  buf[0x13] = (speed >>> 16) & 0xff;
  buf[0x14] = (speed >>> 8) & 0xff;
  buf[0x15] = speed & 0xff;

  const writeStr = (ofs: number, s: string) => {
    for (let i = 0; i < Math.min(32, s.length); i++) buf[ofs + i] = s.charCodeAt(i);
  };
  writeStr(0x16, opts.name ?? 'Cybernetic SID');
  writeStr(0x36, opts.author ?? '9th Circle');
  writeStr(0x56, opts.released ?? '2026 C64 Workshop');

  if (version >= 2 && dataOffset >= 0x007c) {
    writeBE16(0x76, opts.flags ?? 0x0014);
  }

  let cursor = dataOffset;
  if (headerLoadAddress === 0) {
    buf[cursor++] = embeddedLoadAddress & 0xff;
    buf[cursor++] = (embeddedLoadAddress >> 8) & 0xff;
  }
  buf.set(payload, cursor);
  return buf;
}

describe('File contract parsers and validators', function () {
  describe('.prg parser & validator', function () {
    it('parses a real C64 PRG with BASIC SYS stub and extracts its entry address', function () {
      const rom = new Uint8Array(fs.readFileSync('test/roms/c64/climber.c.rom'));
      const info = parsePrg(rom, { requireBasicSysStub: true });
      assert.strictEqual(info.loadAddress, 0x0801);
      assert.strictEqual(info.payloadLength, rom.length - 2);
      assert.strictEqual(info.endAddress, 0x0801 + rom.length - 3);
      assert.strictEqual(info.hasBasicSysStub, true);
      assert.strictEqual(info.sysAddress, 2061);
    });

    it('parses a raw PRG without BASIC stub when requireBasicSysStub is false', function () {
      const prg = new Uint8Array([0x00, 0xc0, 0xa9, 0x01, 0x8d, 0x20, 0xd0, 0x60]);
      const res = validatePrg(prg);
      assert.strictEqual(res.valid, true);
      if (res.valid) {
        assert.strictEqual(res.value.loadAddress, 0xc000);
        assert.strictEqual(res.value.endAddress, 0xc005);
        assert.strictEqual(res.value.hasBasicSysStub, false);
        assert.strictEqual(res.value.sysAddress, null);
      }
    });

    it('rejects empty PRGs, 64 KiB overflows, and missing SYS stubs when required', function () {
      assert.strictEqual(validatePrg(new Uint8Array([0x01, 0x08])).valid, false);
      assert.strictEqual(validatePrg(new Uint8Array([0xff, 0xff, 0xea, 0x60])).valid, false);
      const rawAt0801 = new Uint8Array([0x01, 0x08, 0xa9, 0x00, 0x60]);
      assert.strictEqual(validatePrg(rawAt0801, { requireBasicSysStub: true }).valid, false);
    });
  });

  describe('.dbg parser & validator (KickAssembler XML)', function () {
    const validDbg = [
      '<C64debugger version="1.0">',
      '   <Sources values="INDEX,FILE">',
      '      1,tiny.asm',
      '   </Sources>',
      '   <Segment name="Default" dest="" values="START,END,FILE_IDX,LINE1,COL1,LINE2,COL2">',
      '      <Block name="Main">',
      '         $1000,$1001,1,2,8,2,10',
      '         $1002,$1004,1,3,8,3,15',
      '      </Block>',
      '   </Segment>',
      '   <Labels values="SEGMENT,ADDRESS,NAME">',
      '      Default,$1000,start',
      '   </Labels>',
      '   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">',
      '      Default,$1000,',
      '   </Breakpoints>',
      '   <Watchpoints values="SEGMENT,ADDRESS1,ADDRESS2,ARGUMENT">',
      '      Default,$d020,$d021,',
      '   </Watchpoints>',
      '</C64debugger>',
    ].join('\n');

    it('parses sources, spans, labels, breakpoints, and watchpoints', function () {
      const info = parseDbg(validDbg);
      assert.strictEqual(info.version, '1.0');
      assert.deepStrictEqual(info.sources, [{ index: 1, file: 'tiny.asm' }]);
      assert.strictEqual(info.spans.length, 2);
      assert.strictEqual(info.spans[0].startAddress, 0x1000);
      assert.strictEqual(info.spans[0].endAddress, 0x1001);
      assert.strictEqual(info.labels[0].name, 'start');
      assert.strictEqual(info.breakpoints[0].address, 0x1000);
      assert.strictEqual(info.watchpoints[0].address1, 0xd020);
      assert.strictEqual(info.watchpoints[0].address2, 0xd021);
    });

    it('rejects undeclared file indices, inverted address ranges, and missing root tags', function () {
      assert.strictEqual(validateDbg('<not-debugger></not-debugger>').valid, false);
      assert.strictEqual(
        validateDbg(validDbg.replace('$1000,$1001,1,', '$1000,$1001,99,')).valid,
        false
      );
      assert.strictEqual(
        validateDbg(validDbg.replace('$1000,$1001,1,', '$1005,$1001,1,')).valid,
        false
      );
    });
  });

  describe('.vs parser & validator (VICE symbols)', function () {
    it('parses al/add_label and bk/break commands while ignoring comments', function () {
      const vsText = [
        '; VICE symbol file',
        '# generated by KickAssembler',
        'al C:080d .start',
        'add_label 1000 _irq_handler ; inline comment',
        'bk C:080d',
      ].join('\n');

      const info = parseVs(vsText);
      assert.strictEqual(info.symbols.start, 0x080d);
      assert.strictEqual(info.symbols._irq_handler, 0x1000);
      assert.strictEqual(info.labels.length, 2);
      assert.strictEqual(info.labels[0].rawName, '.start');
      assert.deepStrictEqual(info.breakpoints, [0x080d]);
    });

    it('rejects malformed lines, invalid addresses, and empty files by default', function () {
      assert.strictEqual(validateVs('   \n; comment only\n').valid, false);
      assert.strictEqual(validateVs('   \n; comment only\n', { allowEmpty: true }).valid, true);
      assert.strictEqual(validateVs('al C:10000 .overflow').valid, false);
      assert.strictEqual(validateVs('unknown_cmd C:1000 .foo').valid, false);
    });
  });

  describe('.d64 directory parser & validator', function () {
    it('parses BAM metadata, free block count, and multi-sector directory entries', function () {
      const img = createMinimalD64(35, false);
      const dir1 = d64SectorOffset(18, 1, 35);
      const dir2 = d64SectorOffset(18, 4, 35);

      // Link (18, 1) -> (18, 4) -> end
      img[dir1 + 0] = 18;
      img[dir1 + 1] = 4;
      img[dir2 + 0] = 0;
      img[dir2 + 1] = 0xff;

      writeD64Entry(img, dir1, 0, {
        rawType: 0x82, // closed PRG
        startTrack: 1,
        startSector: 0,
        name: 'HELLO WORLD',
        blocks: 12,
      });
      writeD64Entry(img, dir2, 1, {
        rawType: 0xc1, // closed + locked SEQ
        startTrack: 2,
        startSector: 5,
        name: 'README',
        blocks: 3,
      });

      const info = parseD64Directory(img);
      assert.strictEqual(info.tracks, 35);
      assert.strictEqual(info.hasErrorBytes, false);
      assert.strictEqual(info.diskName, 'WORKSHOP DISK');
      assert.strictEqual(info.diskId, '64');
      assert.strictEqual(info.dosType, '2A');
      assert.strictEqual(info.freeBlocks, 664);
      assert.strictEqual(info.entries.length, 2);
      assert.deepStrictEqual(info.entries[0], {
        name: 'HELLO WORLD',
        fileType: 'PRG',
        closed: true,
        locked: false,
        startTrack: 1,
        startSector: 0,
        sizeInBlocks: 12,
      });
      assert.deepStrictEqual(info.entries[1], {
        name: 'README',
        fileType: 'SEQ',
        closed: true,
        locked: true,
        startTrack: 2,
        startSector: 5,
        sizeInBlocks: 3,
      });
    });

    it('rejects wrong file sizes, directory cycles, corrupt BAM, and out-of-range track pointers', function () {
      assert.strictEqual(validateD64(new Uint8Array(1024)).valid, false);

      // Directory cycle: (18, 1) -> (18, 1)
      const cyclic = createMinimalD64(35, false);
      const dir1 = d64SectorOffset(18, 1, 35);
      cyclic[dir1 + 0] = 18;
      cyclic[dir1 + 1] = 1;
      const cycleRes = validateD64(cyclic);
      assert.strictEqual(cycleRes.valid, false);
      if (!cycleRes.valid) assert.match(cycleRes.error, /cycle/i);

      // Corrupt entry startTrack
      const badEntry = createMinimalD64(35, false);
      writeD64Entry(badEntry, dir1, 0, {
        rawType: 0x82,
        startTrack: 99,
        startSector: 0,
        name: 'BADTRACK',
        blocks: 1,
      });
      assert.strictEqual(validateD64(badEntry).valid, false);
    });

    it('parses c1541 -list output and cross-checks with real VICE c1541 when installed', function () {
      const parsedList = parseC1541ListOutput(
        [
          '0 "workshop        " 64 2a',
          '34   "climber"          prg ',
          '3    "readme"          *seq<',
          '627 blocks free.',
        ].join('\n'),
        174848
      );
      assert.strictEqual(parsedList.diskName, 'workshop');
      assert.strictEqual(parsedList.diskId, '64');
      assert.strictEqual(parsedList.dosType, '2A');
      assert.strictEqual(parsedList.freeBlocks, 627);
      assert.strictEqual(parsedList.entries.length, 2);
      assert.strictEqual(parsedList.entries[0].name, 'CLIMBER');
      assert.strictEqual(parsedList.entries[0].fileType, 'PRG');
      assert.strictEqual(parsedList.entries[0].closed, true);
      assert.strictEqual(parsedList.entries[1].closed, false);
      assert.strictEqual(parsedList.entries[1].locked, true);

      const c1541Bin = resolveC1541Binary();
      if (!c1541Bin) {
        this.skip();
        return;
      }
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c64ws-c1541-test-'));
      try {
        const d64Path = path.join(tmpDir, 'real.d64');
        execFileSync(
          c1541Bin,
          [
            '-format',
            'workshop,64',
            'd64',
            d64Path,
            '-write',
            'test/roms/c64/climber.c.rom',
            'climber',
          ],
          { stdio: 'ignore' }
        );
        const viaCli = inspectD64WithC1541(d64Path, { c1541Path: c1541Bin });
        const viaParser = parseD64Directory(new Uint8Array(fs.readFileSync(d64Path)));
        assert.strictEqual(viaCli.freeBlocks, viaParser.freeBlocks);
        assert.strictEqual(viaCli.entries.length, 1);
        assert.strictEqual(viaParser.entries.length, 1);
        assert.strictEqual(viaCli.entries[0].name, 'CLIMBER');
        assert.strictEqual(viaCli.entries[0].sizeInBlocks, viaParser.entries[0].sizeInBlocks);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('.spd parser & validator (SpritePad v1-v5 + legacy)', function () {
    const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, '../../../test/fixtures/spd', name)));

    // build a synthetic SPD file for the given header version
    function makeSpd(version: number, spriteCount: number, opts: { tiles?: number, anims?: number, animFrames?: number[] } = {}) {
      const tiles = opts.tiles ?? 0;
      const anims = opts.anims ?? 0;
      const hdr: number[] = [0x53, 0x50, 0x44, version];
      if (version === 1) {
        hdr.push(spriteCount - 1, anims - 1, 0x0b, 0x01, 0x06); // bg, mc1, mc2
      } else {
        hdr.push(0x00); // content flags
        const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
        hdr.push(...u16(spriteCount), ...u16(tiles));
        if (version === 2) hdr.push(...u16(anims));
        else hdr.push((anims - 1) & 0xff, 0);
        hdr.push(8, 8); // tileW, tileH
        hdr.push(0x0b, 0x01, 0x06);
        if (version >= 4) hdr.push(0x20, 0x00, 0x20, 0x00); // overlay distances
      }
      const body: number[] = [];
      for (let i = 0; i < spriteCount + tiles; i++) {
        for (let b = 0; b < 63; b++) body.push((i * 7 + b) & 0xff);
        body.push(0x80 | 0x20 | (i & 0x0f)); // multicolor + doubleX + color i
      }
      // one animation with the given frames
      if (opts.animFrames) {
        body.push(opts.animFrames.length, ...opts.animFrames, 4);
      }
      return new Uint8Array([...hdr, ...body]);
    }

    it('parses real v1 files (pacman, Io, Armalyte, Antiriad)', function () {
      const pacman = parseSpd(fixture('pacman.spd'));
      assert.strictEqual(pacman.version, 1);
      assert.strictEqual(pacman.spriteCount, 2);
      assert.strictEqual(pacman.backgroundColor, 0x0b);
      assert.strictEqual(pacman.multicolor1, 0x01);
      assert.strictEqual(pacman.multicolor2, 0x06);
      assert.strictEqual(pacman.spriteDataOffset, 9);
      assert.strictEqual(pacman.sprites.length, 2);
      assert.strictEqual(pacman.sprites[0].data.length, 63);
      // pacman.spd is 141 = 9 + 2*64 + 4 trailer bytes
      assert.strictEqual(pacman.trailer.length, 4);

      for (const [name, sprites, anims] of [['Io.spd', 0x67, 0x13], ['Armalyte.spd', 0x7a, 0x11], ['Antiriad.spd', 0xa2, 0x1b]] as const) {
        const f = parseSpd(fixture(name));
        assert.strictEqual(f.version, 1, name);
        assert.strictEqual(f.spriteCount, sprites, name);   // stored as count-1
        assert.strictEqual(f.animationCount, anims, name);
        assert.strictEqual(f.sprites.length, sprites, name);
      }
    });

    it('parses v2 (u16 counts, tile dims) and v3 (u8 counts-1) headers', function () {
      const v2 = parseSpd(makeSpd(2, 3, { tiles: 2, anims: 1, animFrames: [0, 1, 2] }));
      assert.strictEqual(v2.version, 2);
      assert.strictEqual(v2.spriteCount, 3);
      assert.strictEqual(v2.tileCount, 2);
      assert.strictEqual(v2.animationCount, 1);
      assert.strictEqual(v2.tileWidth, 8);
      assert.strictEqual(v2.tileHeight, 8);
      assert.strictEqual(v2.spriteDataOffset, 16);
      assert.strictEqual(v2.sprites.length, 3);
      assert.strictEqual(v2.tiles.length, 2);
      assert.strictEqual(v2.sprites[1].multicolor, true);
      assert.strictEqual(v2.sprites[1].doubleX, true);
      assert.strictEqual(v2.sprites[1].color, 1);
      assert.deepStrictEqual(v2.animations, [{ frames: [0, 1, 2], speed: 4 }]);

      const v3 = parseSpd(makeSpd(3, 2, { anims: 2, animFrames: [1, 0] }));
      assert.strictEqual(v3.version, 3);
      assert.strictEqual(v3.spriteCount, 2);
      assert.strictEqual(v3.animationCount, 2);
      assert.strictEqual(v3.spriteDataOffset, 16);
    });

    it('parses v4/v5 headers with overlay distances', function () {
      for (const v of [4, 5]) {
        const f = parseSpd(makeSpd(v, 2, { anims: 1, animFrames: [0] }));
        assert.strictEqual(f.version, v);
        assert.strictEqual(f.spriteDataOffset, 20);
        assert.strictEqual(f.spriteOverlayDistance, 0x20);
        assert.strictEqual(f.tileOverlayDistance, 0x20);
        assert.strictEqual(f.sprites.length, 2);
      }
    });

    it('parses legacy 3+64*N SpritePad files with per-sprite flags byte', function () {
      const legacy = new Uint8Array(3 + 3 * 64);
      legacy.set([0, 1, 14]);
      legacy[3 + 63] = 0x80 | 5;      // sprite 0: multicolor, color 5
      legacy[3 + 64 + 63] = 0x10 | 2;  // sprite 1: overlay, color 2
      const parsedLegacy = parseSpd(legacy);
      assert.strictEqual(parsedLegacy.format, 'spd-legacy');
      assert.strictEqual(parsedLegacy.version, 0);
      assert.strictEqual(parsedLegacy.spriteCount, 3);
      assert.strictEqual(parsedLegacy.backgroundColor, 0);
      assert.strictEqual(parsedLegacy.multicolor2, 14);
      assert.strictEqual(parsedLegacy.sprites[0].multicolor, true);
      assert.strictEqual(parsedLegacy.sprites[0].color, 5);
      assert.strictEqual(parsedLegacy.sprites[1].overlay, true);
    });

    it('rejects unsupported versions, truncated payloads and out-of-range colors', function () {
      const badVer = makeSpd(2, 1); badVer[3] = 9;
      assert.strictEqual(validateSpd(badVer).valid, false);

      const truncated = makeSpd(2, 2).slice(0, 16 + 64 + 10);
      assert.strictEqual(validateSpd(truncated).valid, false);

      const badColor = new Uint8Array(3 + 64);
      badColor.set([0, 99, 1]);
      assert.strictEqual(validateSpd(badColor).valid, false);

      const notSpd = new Uint8Array(10);
      assert.strictEqual(validateSpd(notSpd).valid, false);
    });
  });

  describe('.ctm parser & validator (CharPad)', function () {
    it('parses a valid CharPad header and rejects bad magic or colors', function () {
      const ctm = new Uint8Array(32);
      ctm.set([0x43, 0x54, 0x4d, 5, 0, 1, 2, 14, 0, 1]);
      const info = parseCtm(ctm);
      assert.strictEqual(info.version, 5);
      assert.strictEqual(info.charColor, 14);

      const badColor = ctm.slice();
      badColor[4] = 16;
      assert.strictEqual(validateCtm(badColor).valid, false);
      assert.strictEqual(validateCtm(new Uint8Array(10)).valid, false);
    });
  });

  describe('.sid header parser & validator (PSID / RSID)', function () {
    it('parses PSID v2 with embedded loadAddress and RSID v2 headers', function () {
      const psid = createSidBuffer({
        magic: 'PSID',
        version: 2,
        headerLoadAddress: 0,
        embeddedLoadAddress: 0x1000,
        initAddress: 0x1000,
        playAddress: 0x1003,
        songs: 3,
        startSong: 2,
        name: 'Test Tune',
      });
      const info = parseSidHeader(psid);
      assert.strictEqual(info.magic, 'PSID');
      assert.strictEqual(info.version, 2);
      assert.strictEqual(info.effectiveLoadAddress, 0x1000);
      assert.strictEqual(info.playAddress, 0x1003);
      assert.strictEqual(info.songs, 3);
      assert.strictEqual(info.startSong, 2);
      assert.strictEqual(info.name, 'Test Tune');

      const rsid = createSidBuffer({
        magic: 'RSID',
        version: 2,
        headerLoadAddress: 0,
        embeddedLoadAddress: 0x0801,
        initAddress: 0x080d,
        playAddress: 0,
      });
      const rsidInfo = parseSidHeader(rsid);
      assert.strictEqual(rsidInfo.magic, 'RSID');
      assert.strictEqual(rsidInfo.effectiveLoadAddress, 0x0801);
    });

    it('rejects RSID constraint violations, invalid offsets, and 64 KiB overflows', function () {
      const rsidNonZeroPlay = createSidBuffer({
        magic: 'RSID',
        headerLoadAddress: 0,
        embeddedLoadAddress: 0x1000,
        playAddress: 0x1003,
      });
      assert.strictEqual(validateSid(rsidNonZeroPlay).valid, false);

      const rsidLowLoad = createSidBuffer({
        magic: 'RSID',
        headerLoadAddress: 0,
        embeddedLoadAddress: 0x0400,
        playAddress: 0,
      });
      assert.strictEqual(validateSid(rsidLowLoad).valid, false);

      const overflow = createSidBuffer({
        magic: 'PSID',
        headerLoadAddress: 0xffff,
        payload: new Uint8Array([0xa9, 0x00]),
      });
      assert.strictEqual(validateSid(overflow).valid, false);
    });
  });

  describe('.bin parser & validator', function () {
    it('validates real C64 binary assets in examples/ with alignment and address bounds', function () {
      const sprites = new Uint8Array(fs.readFileSync('examples/lunar-lander/landersprites.bin'));
      const info = parseBin(sprites, { loadAddress: 0x2000, byteAlignment: 64 });
      assert.strictEqual(info.byteLength, sprites.length);
      assert.strictEqual(info.loadAddress, 0x2000);
      assert.strictEqual(info.endAddress, 0x2000 + sprites.length - 1);

      assert.strictEqual(validateBin(new Uint8Array(0)).valid, false);
      assert.strictEqual(validateBin(new Uint8Array(10), { byteAlignment: 8 }).valid, false);
      assert.strictEqual(validateBin(new Uint8Array(16), { loadAddress: 0xfff8 }).valid, false);
    });
  });
});
