import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it } from "mocha";
import { getToolForFilename } from "../../src/tools/testlib";
import { getToolForPlatform, getToolSelector } from "../../src/common/toolselect";
import { installNodeMocks } from "../../src/tools/emutarget";
import { PLATFORMS } from "../../src/common/emu";
import { resolve1541RomPath } from "../../src/common/contract";
import { extractPrgEntryPoint } from "../../src/machine/vc64";
import { TOOL_META } from "../../src/common/toolmeta";
import { TOOLS } from "../../src/worker/workerlib";

describe('C64 tool selection', () => {
    const cases: Record<string, string> = {
        'main.c': 'cc65', 'main-sdcc.c': 'sdcc', 'main.sdcc': 'sdcc',
        'main.s': 'ca65', 'main.ca65': 'ca65', 'main.dasm': 'dasm',
        'main.acme': 'acme', 'main.xa': 'xa', 'main.wiz': 'wiz',
        'main.cpp': 'oscar64', 'main.o64': 'oscar64', 'main.rs': 'urust',
        'main-llvm.c': 'remote:llvm-mos', 'main.inc': 'dasm',
    };

    it('uses the same tools in CLI and shared selection', () => {
        for (const [file, tool] of Object.entries(cases)) {
            assert.strictEqual(getToolForFilename(file, 'c64'), tool, file);
            for (const id of ['c64', 'c64.wasm', 'c64.vc64']) {
                assert.ok(getToolSelector(id), id);
                assert.strictEqual(getToolForPlatform(id, file), tool, `${id}: ${file}`);
            }
        }
    });

    it('does not advertise the Atari ECS tool for C64', () => {
        assert.strictEqual(TOOL_META['ecs'], undefined);
        assert.strictEqual(TOOLS['ecs'], undefined);
        assert.notStrictEqual(getToolForPlatform('c64', 'main.ecs'), 'ecs');
    });

    it('agrees with each C64 platform object and removes c64.mame', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        assert.strictEqual(PLATFORMS['c64.mame'], undefined);
        for (const id of ['c64', 'c64.wasm', 'c64.vc64']) {
            const platform: any = new PLATFORMS[id](null);
            for (const [file, tool] of Object.entries(cases)) {
                assert.strictEqual(platform.getToolForFilename(file), tool, `${id}: ${file}`);
            }
            assert.ok(!platform.getDefaultExtensions().includes('.ecs'), id);
        }
    });

    it('exposes the expected tool/panel capabilities for Chips vs VirtualC64', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        const chips: any = new PLATFORMS['c64'](null);
        const vc64: any = new PLATFORMS['c64.vc64'](null);

        assert.strictEqual(chips.getPlatformName(), 'Commodore 64 (Chips)');
        assert.strictEqual(vc64.getPlatformName(), 'Commodore 64 (VirtualC64)');

        // Shared inspection capabilities (Memory Browser, Disassembly, Memory Map, Debug Tree, symbol inspect)
        for (const p of [chips, vc64]) {
            assert.strictEqual(typeof p.readAddress, 'function');
            assert.strictEqual(typeof p.disassemble, 'function');
            assert.strictEqual(typeof p.getMemoryMap, 'function');
            assert.strictEqual(typeof p.getDebugTree, 'function');
            assert.strictEqual(typeof p.inspect, 'function');
        }

        // Cycle-stepped capabilities are present on Chips and absent on VirtualC64
        assert.strictEqual(typeof chips.saveState, 'function');
        assert.strictEqual(typeof chips.step, 'function');
        assert.strictEqual(typeof chips.stepBack, 'function');
        assert.strictEqual(typeof chips.runEval, 'function');
        assert.strictEqual(vc64.saveState, undefined);
        assert.strictEqual(vc64.step, undefined);
        assert.strictEqual(vc64.stepBack, undefined);
        assert.strictEqual(vc64.runEval, undefined);
        assert.strictEqual(vc64.startProbing, undefined);

        // VirtualC64 decodes BASIC SYS entry points and disassembles 6502 bytes.
        const samplePrg = new Uint8Array([
            0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
            0xa9, 0x42, 0x60,
        ]);
        assert.strictEqual(extractPrgEntryPoint(samplePrg), 2061);
        assert.strictEqual(extractPrgEntryPoint(samplePrg, 0x0801), 2061);
        const read = (a: number) => samplePrg[a - 0x0801 + 2] || 0;
        const dis = vc64.disassemble(2061, read);
        assert.strictEqual(dis.line, 'LDA #$42');
        await assert.rejects(vc64.start(), /requires a browser display/);
    });

    it('shares an in-flight drive ROM request with the first build', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        const platform: any = new PLATFORMS['c64.vc64'](null);
        const previousFetch = globalThis.fetch;
        let release: (value: any) => void;
        let requests = 0;
        (globalThis as any).fetch = () => {
            requests++;
            return new Promise(resolve => { release = resolve; });
        };
        try {
            const first = platform.probeServer1541Rom();
            const second = platform.probeServer1541Rom();
            assert.strictEqual(requests, 1);
            release({ ok: true, json: async () => ({ ok: true, dataBase64: 'AQID' }) });
            assert.deepStrictEqual(Array.from(await first), [1, 2, 3]);
            assert.deepStrictEqual(Array.from(await second), [1, 2, 3]);
        } finally {
            globalThis.fetch = previousFetch;
        }
    });

    it('retries an unavailable drive ROM on a later build', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        const platform: any = new PLATFORMS['c64.vc64'](null);
        const previousFetch = globalThis.fetch;
        let requests = 0;
        (globalThis as any).fetch = async () => {
            requests++;
            return requests === 1 ? { ok: false } : { ok: true, json: async () => ({ ok: true, dataBase64: 'AQID' }) };
        };
        try {
            assert.strictEqual(await platform.probeServer1541Rom(), null);
            assert.deepStrictEqual(Array.from(await platform.probeServer1541Rom()), [1, 2, 3]);
            assert.strictEqual(requests, 2);
        } finally {
            globalThis.fetch = previousFetch;
        }
    });

    it('recognizes changed and removed disk images', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        const platform: any = new PLATFORMS['c64.vc64'](null);
        assert.strictEqual(platform.setDiskImage(new Uint8Array([1, 2])), true);
        assert.strictEqual(platform.setDiskImage(new Uint8Array([1, 2])), false);
        assert.strictEqual(platform.setDiskImage(new Uint8Array([1, 3])), true);
        assert.strictEqual(platform.setDiskImage(null), true);
        assert.strictEqual(platform.setDiskImage(null), false);
    });

    it('sends raw assembler output to VirtualC64 with a PRG load header', async () => {
        installNodeMocks();
        await import('../../src/platform/c64');
        const platform: any = new PLATFORMS['c64.vc64'](null);
        let received: Uint8Array;
        const host = {
            whenReady: async () => {},
            setMuted: () => {},
            has1541ROM: () => true,
            isRunning: () => true,
            loadProgram: async (bytes: Uint8Array) => { received = bytes; return { mode: 'prg' }; },
        };
        platform.iframe = { contentWindow: { vc64Host: host } };
        await platform.loadROM('test', new Uint8Array([0xa9, 0x42, 0x60]), 0x1000);
        assert.deepStrictEqual(Array.from(received), [0x00, 0x10, 0xa9, 0x42, 0x60]);
        assert.strictEqual(platform.getOriginPC(), 0x1000);
    });

    it('resolves valid 16KB 1541 ROM files and rejects invalid sizes', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c64ws-1541-test-'));
        try {
            const validPath = path.join(tmpDir, '1541.rom');
            const invalidPath = path.join(tmpDir, 'bad.rom');
            fs.writeFileSync(validPath, Buffer.alloc(0x4000, 0xff));
            fs.writeFileSync(invalidPath, Buffer.alloc(1234, 0xff));
            assert.strictEqual(resolve1541RomPath(validPath), validPath);
            assert.strictEqual(resolve1541RomPath(invalidPath), null);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
