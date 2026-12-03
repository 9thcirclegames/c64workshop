import assert from 'assert';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { describe, it } from 'mocha';
import { buildD64Image } from '../../src/common/contract';
import { createC1541Router } from '../../src/worker/server/c1541';

describe('c1541 HTTP endpoint', function () {
  it('serves a configured drive ROM only to an allowed origin', async function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c64-rom-test-'));
    const rom = path.join(root, '1541.rom');
    fs.writeFileSync(rom, Buffer.alloc(0x4000, 0x97));
    const app = express();
    app.use('/tools/c1541', createC1541Router({ rom1541Path: rom }));
    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as any).port;
      const request = (origin: string) => new Promise<{ status: number; body: any }>((resolve, reject) => {
        http.get({ hostname: '127.0.0.1', port, path: '/tools/c1541/rom', headers: { Origin: origin } }, res => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        }).on('error', reject);
      });
      assert.strictEqual((await request('https://hostile.example')).status, 403);
      const allowed = await request(`http://127.0.0.1:${port}`);
      assert.strictEqual(allowed.status, 200);
      assert.strictEqual(Buffer.from(allowed.body.dataBase64, 'base64').length, 0x4000);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('accepts same-origin requests and rejects cross-origin requests', async function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c64-c1541-test-'));
    const binary = path.join(root, 'c1541');
    fs.writeFileSync(binary, '#!/bin/sh\nprintf \'0 "TEST" 64 2a\\n663 blocks free.\\n\'\n', { mode: 0o755 });
    const app = express();
    app.use('/tools/c1541', createC1541Router({ c1541Path: binary }));
    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as any).port;
      const body = JSON.stringify({ filename: 'test.d64', dataBase64: Buffer.from(buildD64Image({ files: [] })).toString('base64') });
      const request = (origin: string, host = `127.0.0.1:${port}`) => new Promise<{ status: number; body: any }>((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path: '/tools/c1541', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Origin: origin, Host: host } }, res => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
          });
        req.on('error', reject);
        req.end(body);
      });
      const denied = await request('https://hostile.example');
      assert.strictEqual(denied.status, 403);
      const rebinding = await request('http://hostile.example', 'hostile.example');
      assert.strictEqual(rebinding.status, 403);
      const allowed = await request(`http://127.0.0.1:${port}`);
      assert.strictEqual(allowed.status, 200);
      assert.strictEqual(allowed.body.ok, true);
      assert.strictEqual(allowed.body.stdio.command, 'c1541 test.d64 -list');
      assert.strictEqual(allowed.body.diskInfo.diskName, 'TEST');
    } finally {
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
