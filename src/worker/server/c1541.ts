import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import {
  C1541InspectOptions,
  D64DiskInfo,
  VALID_D64_SIZES,
  parseC1541ListOutput,
  resolve1541RomPath,
  resolveC1541Binary,
} from '../../common/contract';
import { replaceAll } from '../../common/util';
import { ToolStdioEntry } from '../../common/workertypes';
import { clampStdioStream } from '../stdio';

export interface C1541VerifyResponse {
  ok: boolean;
  diskInfo?: D64DiskInfo;
  error?: string;
  errorCode?: 'invalid_input' | 'unavailable' | 'timeout' | 'execution' | 'invalid_output' | 'internal';
  stdio: ToolStdioEntry;
}

const MAX_D64_BASE64_CHARS = Math.ceil(Math.max(...Object.keys(VALID_D64_SIZES).map(Number)) / 3) * 4;

export function sanitizeDisplayDiskName(raw?: unknown): string {
  if (typeof raw !== 'string') return 'disk.d64';
  const base = raw.trim().replace(/^.*[\\/]/, '');
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
  if (!clean || clean === '.' || clean === '..') return 'disk.d64';
  return clean.toLowerCase().endsWith('.d64') ? clean : `${clean}.d64`;
}

function scrubTempPaths(text: string, diskPath: string, tempDir: string, displayName: string): string {
  if (!text) return '';
  let out = replaceAll(text, diskPath, displayName);
  out = replaceAll(out, tempDir + path.sep, '');
  out = replaceAll(out, tempDir, '');
  return out;
}

export async function verifyD64WithC1541(
  d64Bytes: Uint8Array,
  displayFilename?: string,
  options: C1541InspectOptions = {}
): Promise<C1541VerifyResponse> {
  const safeName = sanitizeDisplayDiskName(displayFilename);
  const command = `c1541 ${safeName} -list`;
  const byteLength = d64Bytes.byteLength;

  if (!VALID_D64_SIZES[byteLength]) {
    const error = `Dimensione .d64 non valida: ${byteLength} byte (attesi 174848, 175531, 196608 o 197376).`;
    return {
      ok: false,
      error,
      errorCode: 'invalid_input',
      stdio: {
        channel: 'server',
        tool: 'c1541',
        command,
        stderr: error,
        exitCode: 1,
      },
    };
  }

  const bin = resolveC1541Binary(options.c1541Path);
  if (!bin) {
    const error = 'Binario VICE c1541 non disponibile sul tool server.';
    return {
      ok: false,
      error,
      errorCode: 'unavailable',
      stdio: {
        channel: 'server',
        tool: 'c1541',
        command,
        stderr: 'c1541: eseguibile non trovato sul server',
        exitCode: 127,
      },
    };
  }

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'c64ws-d64-'));
  const diskPath = path.join(tempDir, 'disk.d64');

  try {
    await fs.promises.writeFile(diskPath, d64Bytes);
    const execRes = await new Promise<{ stdout: string; stderr: string; exitCode: number; failure?: 'unavailable' | 'timeout' | 'execution' }>((resolve) => {
      execFile(
        bin,
        [diskPath, '-list'],
        { encoding: 'utf8', timeout: 10000, maxBuffer: 512 * 1024 },
        (err, stdout, stderr) => {
          const failure = !err ? undefined : err.killed ? 'timeout' : err.code === 'ENOENT' ? 'unavailable' : 'execution';
          const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
          const errMsg = stderr || (failure === 'timeout' ? 'c1541: tempo massimo di esecuzione superato.'
            : failure === 'unavailable' ? 'c1541: eseguibile non disponibile.'
            : failure ? 'c1541: esecuzione non riuscita.' : '');
          resolve({
            stdout: stdout || '',
            stderr: errMsg,
            exitCode: code,
            failure,
          });
        }
      );
    });

    const scrub = (text: string) => replaceAll(scrubTempPaths(text, diskPath, tempDir, safeName), bin, 'c1541');
    const cleanStdout = clampStdioStream(scrub(execRes.stdout));
    const cleanStderr = clampStdioStream(scrub(execRes.stderr));

    if (execRes.failure || execRes.exitCode !== 0) {
      const error = cleanStderr || `c1541 terminato con codice ${execRes.exitCode}.`;
      return {
        ok: false,
        error,
        errorCode: execRes.failure || 'execution',
        stdio: {
          channel: 'server',
          tool: 'c1541',
          command,
          stdout: cleanStdout,
          stderr: cleanStderr || error,
          exitCode: execRes.exitCode,
        },
      };
    }

    try {
      const diskInfo = parseC1541ListOutput(execRes.stdout, byteLength);
      return {
        ok: true,
        diskInfo,
        stdio: {
          channel: 'server',
          tool: 'c1541',
          command,
          stdout: cleanStdout,
          stderr: cleanStderr,
          exitCode: 0,
        },
      };
    } catch (parseErr: any) {
      const error = String(parseErr?.message || parseErr);
      return {
        ok: false,
        error,
        errorCode: 'invalid_output',
        stdio: {
          channel: 'server',
          tool: 'c1541',
          command,
          stdout: cleanStdout,
          stderr: cleanStderr ? `${cleanStderr}\n${error}` : error,
          exitCode: 0,
        },
      };
    }
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}

export async function handleC1541VerifyRequestBody(
  body: unknown,
  options: C1541InspectOptions = {}
): Promise<{ status: number; payload: C1541VerifyResponse }> {
  const obj = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const safeName = sanitizeDisplayDiskName(obj.filename);
  const command = `c1541 ${safeName} -list`;
  const dataBase64 = obj.dataBase64;

  if (typeof dataBase64 !== 'string' || dataBase64.length === 0 || dataBase64.length > MAX_D64_BASE64_CHARS) {
    const error = 'Payload .d64 mancante o fuori limite.';
    return {
      status: 400,
      payload: {
        ok: false,
        error,
        errorCode: 'invalid_input',
        stdio: {
          channel: 'server',
          tool: 'c1541',
          command,
          stderr: error,
          exitCode: 1,
        },
      },
    };
  }

  const buf = Buffer.from(dataBase64, 'base64');
  if (buf.toString('base64') !== dataBase64) {
    const error = 'Codifica base64 non valida per immagine .d64.';
    return {
      status: 400,
      payload: {
        ok: false,
        error,
        errorCode: 'invalid_input',
        stdio: {
          channel: 'server',
          tool: 'c1541',
          command,
          stderr: error,
          exitCode: 1,
        },
      },
    };
  }

  try {
    const payload = await verifyD64WithC1541(buf, safeName, options);
    const status = payload.ok ? 200 : payload.errorCode === 'invalid_input' ? 400
      : payload.errorCode === 'unavailable' ? 503 : payload.errorCode === 'timeout' ? 504 : 422;
    return { status, payload };
  } catch (_err) {
    const error = 'c1541: errore temporaneo del server.';
    return { status: 500, payload: { ok: false, error, errorCode: 'internal', stdio: {
      channel: 'server', tool: 'c1541', command, stderr: error, exitCode: -1,
    } } };
  }
}

/** Install before a general-purpose JSON parser so the request is bounded while reading. */
export function createC1541Router(options: C1541InspectOptions = {}): express.Router {
  const router = express.Router();
  let activeRequests = 0;
  router.use((req: Request, res: Response, next: NextFunction) => {
    const host = req.get('host') || '';
    const origin = req.get('origin');
    const fetchSite = req.get('sec-fetch-site');
    const allowedOrigins = (process.env.C64WS_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(value => {
      try { const url = new URL(value); return url.origin === value && ['http:', 'https:'].includes(url.protocol); }
      catch (_err) { return false; }
    });
    let requestUrl: URL;
    try { requestUrl = new URL(`http://${host}`); }
    catch (_err) { return res.status(403).json({ ok: false, error: 'Origine non autorizzata.' }); }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(requestUrl.hostname.toLowerCase());
    const configuredHost = allowedOrigins.some(value => {
      try { return new URL(value).host.toLowerCase() === requestUrl.host.toLowerCase(); }
      catch (_err) { return false; }
    });
    if (!loopback && !configuredHost) return res.status(403).json({ ok: false, error: 'Origine non autorizzata.' });
    if (origin) {
      try {
        const url = new URL(origin);
        if (url.origin !== origin || url.host.toLowerCase() !== requestUrl.host.toLowerCase()
            || !(loopback && url.protocol === 'http:' || allowedOrigins.includes(origin))) {
          return res.status(403).json({ ok: false, error: 'Origine non autorizzata.' });
        }
      } catch (_err) {
        return res.status(403).json({ ok: false, error: 'Origine non autorizzata.' });
      }
    } else if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      return res.status(403).json({ ok: false, error: 'Origine non autorizzata.' });
    }
    next();
  });
  router.get('/rom', async (_req: Request, res: Response) => {
    const romPath = resolve1541RomPath(options.rom1541Path);
    if (!romPath) {
      return res.status(200).json({ ok: false, error: 'ROM 1541 non disponibile sul server.' });
    }
    try {
      const buf = await fs.promises.readFile(romPath);
      return res.status(200).json({
        ok: true,
        dataBase64: buf.toString('base64'),
        byteLength: buf.byteLength,
      });
    } catch (_err) {
      return res.status(200).json({ ok: false, error: 'Impossibile leggere la ROM 1541 sul server.' });
    }
  });
  router.post('/', express.json({ limit: '270kb' }), async (req: Request, res: Response, next: NextFunction) => {
    if (activeRequests >= 4) {
      return res.status(503).json({ ok: false, error: 'Troppe verifiche c1541 in corso.' });
    }
    activeRequests++;
    try {
      const { status, payload } = await handleC1541VerifyRequestBody(req.body, options);
      res.status(status).json(payload);
    } catch (error) {
      next(error);
    } finally {
      activeRequests--;
    }
  });
  router.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type !== 'entity.too.large' && err?.type !== 'entity.parse.failed') return next(err);
    const error = err.type === 'entity.too.large' ? 'Payload .d64 fuori limite.' : 'JSON non valido.';
    res.status(err.type === 'entity.too.large' ? 413 : 400).json({
      ok: false, error, errorCode: 'invalid_input', stdio: {
        channel: 'server', tool: 'c1541', command: 'c1541 disk.d64 -list', stderr: error, exitCode: -1,
      },
    });
  });
  return router;
}
