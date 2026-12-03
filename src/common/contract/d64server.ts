import { D64DirectoryEntry, D64DiskInfo, D64FileType, VALID_D64_SIZES } from './index';

function getNodeModules(): {
  execFileSync: typeof import('child_process').execFileSync;
  fs: typeof import('fs');
  os: typeof import('os');
  path: typeof import('path');
} {
  const req = typeof require === 'function' ? require : (0, eval)('require');
  return {
    execFileSync: req('child_process').execFileSync,
    fs: req('fs'),
    os: req('os'),
    path: req('path'),
  };
}

export interface C1541InspectOptions {
  /** Explicit path to the VICE c1541 binary. */
  c1541Path?: string;
  /** Explicit path to a Commodore 1541 ROM image. */
  rom1541Path?: string;
}

const VALID_1541_ROM_SIZES = new Set<number>([0x4000, 0x6000, 0x8000]);

/**
 * Locate a valid Commodore 1541 drive ROM image on the server host.
 * Checks `explicitPath`, `C64WS_1541_ROM_PATH`, `res/c64/1541.rom`, and standard VICE install paths.
 */
export function resolve1541RomPath(explicitPath?: string): string | null {
  if (typeof process === 'undefined' || !process.versions || !process.versions.node) {
    return null;
  }
  const { fs, os, path } = getNodeModules();
  if (explicitPath !== undefined) {
    try {
      if (fs.existsSync(explicitPath)) {
        const stat = fs.statSync(explicitPath);
        if (stat.isFile() && VALID_1541_ROM_SIZES.has(stat.size)) {
          return explicitPath;
        }
      }
    } catch (_e) {
      // Ignore inaccessible explicit path
    }
    return null;
  }
  const candidates: string[] = [];
  if (process.env.C64WS_1541_ROM_PATH) candidates.push(process.env.C64WS_1541_ROM_PATH);

  const appRoot = process.env.C64WS_APP_ROOT || process.cwd();
  candidates.push(path.resolve(appRoot, 'res/c64/1541.rom'));

  const home = os.homedir();
  const driveDirs = [
    '/usr/share/vice/DRIVES',
    '/usr/lib/vice/DRIVES',
    '/usr/local/share/vice/DRIVES',
    '/usr/local/lib/vice/DRIVES',
    '/opt/homebrew/share/vice/DRIVES',
    '/Applications/VICE.app/Contents/Resources/share/vice/DRIVES',
    path.join(home, 'Applications/Vice/VICE.app/Contents/Resources/share/vice/DRIVES'),
  ];
  const romNames = [
    'dos1541-325302-01+901229-05.bin',
    'dos1541',
    'dos1541II',
    'd1541II',
    'dos1541ii',
  ];
  for (const dir of driveDirs) {
    for (const name of romNames) {
      candidates.push(path.join(dir, name));
    }
  }

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const stat = fs.statSync(candidate);
      if (stat.isFile() && VALID_1541_ROM_SIZES.has(stat.size)) {
        return candidate;
      }
    } catch (_e) {
      // Ignore inaccessible paths
    }
  }
  return null;
}

/**
 * Locate the VICE `c1541` executable on the server host.
 * Checks `C1541_PATH`, `PATH`, and standard macOS/Linux VICE install paths.
 */
export function resolveC1541Binary(explicitPath?: string): string | null {
  if (typeof process === 'undefined' || !process.versions || !process.versions.node) {
    return null;
  }
  const { fs, os, path } = getNodeModules();
  const candidates: string[] = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.C1541_PATH) candidates.push(process.env.C1541_PATH);

  const home = os.homedir();
  if (process.env.PATH) {
    for (const dir of process.env.PATH.split(path.delimiter)) {
      if (dir) candidates.push(path.join(dir, 'c1541'));
    }
  }
  candidates.push(
    path.join(home, 'Applications/Vice/VICE.app/Contents/Resources/bin/c1541'),
    '/Applications/VICE.app/Contents/Resources/bin/c1541',
    '/opt/homebrew/bin/c1541',
    '/usr/local/bin/c1541',
    '/usr/bin/c1541'
  );

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (_e) {
      // Ignore inaccessible paths
    }
  }
  return null;
}

/**
 * Parse the stdout produced by `c1541 <image.d64> -list`.
 * Example output:
 *   0 "workshop        " 64 2a
 *   34   "climber"          prg
 *   630 blocks free.
 */
export function parseC1541ListOutput(
  stdout: string,
  byteLength = 174848
): D64DiskInfo {
  const layout = VALID_D64_SIZES[byteLength];
  if (!layout) {
    throw new Error(
      `D64: invalid image size ${byteLength} bytes (expected 174848, 175531, 196608, or 197376)`
    );
  }

  let diskName: string | null = null;
  let diskId = '';
  let dosType = '';
  let freeBlocks: number | null = null;
  const entries: D64DirectoryEntry[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    // Header line: 0 "diskname        " id dos
    const headerMatch = /^0\s+"([^"]*)"\s+([0-9a-zA-Z?]{1,2})(?:\s+([0-9a-zA-Z?]{1,2}))?/.exec(
      line
    );
    if (headerMatch && diskName === null) {
      diskName = headerMatch[1].replace(/\s+$/, '');
      diskId = headerMatch[2].toUpperCase();
      dosType = (headerMatch[3] || '2A').toUpperCase();
      continue;
    }

    // Entry line: 34   "climber"          prg  (or *prg<)
    const entryMatch = /^(\d+)\s+"([^"]*)"\s+(\*)?(del|seq|prg|usr|rel)(<)?/i.exec(line);
    if (entryMatch) {
      const sizeInBlocks = Number(entryMatch[1]);
      const name = entryMatch[2].toUpperCase();
      const unclosed = entryMatch[3] === '*';
      const fileType = entryMatch[4].toUpperCase() as D64FileType;
      const locked = entryMatch[5] === '<';
      entries.push({
        name,
        fileType,
        closed: !unclosed,
        locked,
        startTrack: 0,
        startSector: 0,
        sizeInBlocks,
      });
      continue;
    }

    // Footer line: 664 blocks free.
    const freeMatch = /^(\d+)\s+blocks\s+free\.?$/i.exec(line);
    if (freeMatch) {
      freeBlocks = Number(freeMatch[1]);
    }
  }

  if (diskName === null || freeBlocks === null) {
    throw new Error('D64: c1541 output did not contain a valid disk header and free-blocks footer');
  }

  return {
    tracks: layout.tracks,
    hasErrorBytes: layout.hasErrorBytes,
    diskName,
    diskId,
    dosVersion: 0x41,
    dosType,
    freeBlocks,
    entries,
  };
}

/**
 * Inspect and validate a `.d64` image on the server using VICE's `c1541 -list`.
 * Accepts either a file path on disk or an in-memory `Uint8Array`.
 */
export function inspectD64WithC1541(
  d64Input: string | Uint8Array,
  options: C1541InspectOptions = {}
): D64DiskInfo {
  const bin = resolveC1541Binary(options.c1541Path);
  if (!bin) {
    throw new Error('D64: VICE c1541 binary not found on server host');
  }
  const { execFileSync, fs, os, path } = getNodeModules();

  let tempDir: string | null = null;
  let filePath: string;
  let byteLength: number;

  if (typeof d64Input === 'string') {
    filePath = d64Input;
    if (!fs.existsSync(filePath)) {
      throw new Error(`D64: file not found: ${filePath}`);
    }
    byteLength = fs.statSync(filePath).size;
  } else {
    byteLength = d64Input.length;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c64ws-d64-'));
    filePath = path.join(tempDir, 'disk.d64');
    fs.writeFileSync(filePath, d64Input);
  }

  try {
    if (!VALID_D64_SIZES[byteLength]) {
      throw new Error(
        `D64: invalid image size ${byteLength} bytes (expected 174848, 175531, 196608, or 197376)`
      );
    }
    const stdout = execFileSync(bin, [filePath, '-list'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10000,
    });
    return parseC1541ListOutput(stdout, byteLength);
  } finally {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
