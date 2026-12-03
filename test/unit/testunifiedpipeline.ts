import assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { before, describe, it } from "mocha";
import {
    buildD64Image,
    formatD64DirectoryPreview,
    generateDefaultWorkspaceJson,
    inspectD64WithC1541,
    parseD64Directory,
    parseDiskDirective,
    parseWorkspaceConfig,
    resolveC1541Binary,
    validateD64,
    validateDbg,
    validatePrg,
    validateVs,
    validateWorkspaceConfig,
} from "../../src/common/contract";
import { isErrorResult, isOutputResult } from "../../src/common/workertypes";
import { installNodeMocks } from "../../src/tools/emutarget";
import { toolRoot } from "../../src/tools/toolroot";
import { builder, setupNodeEnvironment, store } from "../../src/worker/workerlib";

describe("Prompt 2.4 — Unified Declarative Build Pipeline (assemble -> crunch -> disk -> artefatti)", function () {
    this.timeout(60000);

    before(() => {
        setupNodeEnvironment();
        installNodeMocks(toolRoot());
    });

    it("parses and validates c64workspace.json configurations", () => {
        const cfg = parseWorkspaceConfig({
            name: "demo-project",
            main: "src/main.asm",
            assembler: "64tass",
            flags: ["-Wall"],
            defines: ["BORDER_COLOR=2"],
            crunch: {
                enabled: true,
                mode: "sfx",
                target: "$080d",
                flags: ["-n"],
            },
            disk: {
                enabled: true,
                name: "WORKSHOP DEMO",
                id: "64",
                prgName: "DEMO",
                tracks: 35,
                files: [
                    { path: "assets/charset.bin", name: "CHARSET", type: "PRG", loadAddress: "$3800" },
                ],
            },
            output: {
                basename: "demo_out",
                prg: true,
                dbg: true,
                vs: true,
                d64: true,
            },
        });

        assert.strictEqual(cfg.assembler, "64tass");
        assert.deepStrictEqual(cfg.flags, ["-Wall"]);
        assert.deepStrictEqual(cfg.defines, ["BORDER_COLOR=2"]);
        assert.strictEqual(cfg.crunch.enabled, true);
        assert.strictEqual(cfg.crunch.mode, "sfx");
        assert.strictEqual(cfg.crunch.target, 0x080d);
        assert.strictEqual(cfg.disk.enabled, true);
        assert.strictEqual(cfg.disk.name, "WORKSHOP DEMO");
        assert.strictEqual(cfg.disk.files.length, 1);
        assert.strictEqual(cfg.disk.files[0].loadAddress, 0x3800);
        assert.strictEqual(cfg.output.dir, "build");
        assert.strictEqual(cfg.output.basename, "demo_out");

        const customDirCfg = parseWorkspaceConfig({
            category: "Tutorials: C",
            language: "c",
            output: { dir: "out/c64/" },
        });
        assert.strictEqual(customDirCfg.output.dir, "out/c64");
        assert.strictEqual(customDirCfg.category, "Tutorials: C");
        assert.strictEqual(customDirCfg.language, "c");

        const defaultJson = generateDefaultWorkspaceJson("main.tass", "64tass", {
            name: "My Test",
            category: "Workspaces",
        });
        const reparsed = parseWorkspaceConfig(defaultJson);
        assert.strictEqual(reparsed.name, "My Test");
        assert.strictEqual(reparsed.category, "Workspaces");
        assert.strictEqual(reparsed.language, "asm");

        // Rejects invalid configurations
        assert.strictEqual(validateWorkspaceConfig("{ bad json").valid, false);
        assert.strictEqual(validateWorkspaceConfig({ assembler: "unknown_asm" }).valid, false);
        assert.strictEqual(validateWorkspaceConfig({ crunch: { mode: "lzma" } }).valid, false);
        assert.strictEqual(validateWorkspaceConfig({ disk: { tracks: 99 } }).valid, false);
        assert.strictEqual(validateWorkspaceConfig({ output: { dir: "../escape" } }).valid, false);
        assert.strictEqual(validateWorkspaceConfig({ output: { dir: "/abs/path" } }).valid, false);

        // Inline disk directive
        const diskDir = parseDiskDirective('; @c64lp:disk "LEARN C64"\n');
        assert.ok(diskDir);
        assert.strictEqual(diskDir!.enabled, true);
        assert.strictEqual(diskDir!.name, "LEARN C64");
    });

    it("builds a valid 1541 .d64 image and verifies it against FILE-CONTRACT and VICE c1541", () => {
        const prgBytes = new Uint8Array([0x01, 0x08, 0xa9, 0x02, 0x8d, 0x20, 0xd0, 0x60]);
        const seqBytes = new TextEncoder().encode("HELLO FROM 1541 DISK");

        const d64 = buildD64Image({
            diskName: "PIPELINE TEST",
            diskId: "AB",
            tracks: 35,
            files: [
                { name: "MAIN", fileType: "PRG", data: prgBytes },
                { name: "README", fileType: "SEQ", data: seqBytes, locked: true },
            ],
        });

        assert.strictEqual(d64.byteLength, 174848);
        const val = validateD64(d64);
        assert.strictEqual(val.valid, true, (val as any).error || "");
        const info = parseD64Directory(d64);
        assert.strictEqual(info.diskName, "PIPELINE TEST");
        assert.strictEqual(info.diskId, "AB");
        assert.strictEqual(info.entries.length, 2);
        assert.strictEqual(info.entries[0].name, "MAIN");
        assert.strictEqual(info.entries[0].fileType, "PRG");
        assert.strictEqual(info.entries[0].sizeInBlocks, 1);
        assert.strictEqual(info.entries[1].name, "README");
        assert.strictEqual(info.entries[1].fileType, "SEQ");
        assert.strictEqual(info.entries[1].locked, true);
        assert.strictEqual(info.freeBlocks, 664 - 2);

        const preview = formatD64DirectoryPreview(d64);
        assert.ok(preview.includes('"PIPELINE TEST'));
        assert.ok(preview.includes('"MAIN"'));
        assert.ok(preview.includes("BLOCKS FREE."));

        // If VICE c1541 is installed on host, cross-verify with real c1541 binary
        const c1541Bin = resolveC1541Binary();
        if (c1541Bin) {
            const tmpFile = path.join(os.tmpdir(), `c64workshop-pipeline-${Date.now()}.d64`);
            try {
                fs.writeFileSync(tmpFile, d64);
                const c1541Res = inspectD64WithC1541(tmpFile, { c1541Path: c1541Bin });
                assert.strictEqual(c1541Res.entries.length, 2);
                assert.strictEqual(c1541Res.entries[0].name, "MAIN");
                assert.strictEqual(c1541Res.entries[1].name, "README");
            } finally {
                if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
            }
        }
    });

    it("executes the full declarative pipeline (assemble -> crunch -> disk -> artefatti) via c64workspace.json", async () => {
        store.reset();

        const workspaceJson = JSON.stringify({
            name: "unified-demo",
            main: "main.asm",
            assembler: "64tass",
            defines: ["BORDER_COL=5"],
            crunch: {
                enabled: true,
                mode: "sfx",
                target: "$080d",
            },
            disk: {
                enabled: true,
                name: "UNIFIED DISK",
                id: "26",
                prgName: "UNIFIED",
                files: [
                    { path: "extra.bin", name: "EXTRA", type: "PRG", loadAddress: "$c000" },
                ],
            },
            output: {
                basename: "unified_demo",
                prg: true,
                dbg: true,
                vs: true,
                d64: true,
            },
        });

        const asmSource = [
            "* = $0801",
            "\t.word (+), 10",
            '\t.null $9e, format("%d", start)',
            "+\t.word 0",
            "start",
            "\tsei",
            "\tlda #BORDER_COL",
            "\tsta $d020",
            "loop",
            "\tjmp loop",
            "\t.fill 256, $ea",
        ].join("\n");

        const extraBin = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);

        const res = await builder.handleMessage({
            updates: [
                { path: "c64workspace.json", data: workspaceJson },
                { path: "extra.bin", data: extraBin },
                { path: "main.asm", data: asmSource },
            ],
            buildsteps: [
                {
                    path: "main.asm",
                    files: ["main.asm", "c64workspace.json", "extra.bin"],
                    platform: "c64",
                    // Even if default tool selector picked 'dasm' for .asm, c64workspace.json overrides to '64tass'
                    tool: "dasm",
                    mainfile: true,
                },
            ],
        });

        assert.ok(!isErrorResult(res), isErrorResult(res) ? JSON.stringify(res.errors) : "");
        assert.ok(isOutputResult(res));
        assert.ok(res.artifacts, "expected BuildArtifacts bundle on WorkerOutputResult");

        const artifacts = res.artifacts!;
        assert.strictEqual(artifacts.basename, "unified_demo");
        assert.strictEqual(artifacts.pipeline.assembler, "64tass");
        assert.strictEqual(artifacts.pipeline.crunched, true);
        assert.strictEqual(artifacts.pipeline.diskCreated, true);
        assert.strictEqual(artifacts.pipeline.diskName, "UNIFIED DISK");
        assert.strictEqual(artifacts.entries.length, 4);

        const byFormat = Object.fromEntries(artifacts.entries.map((e) => [e.format, e]));
        assert.ok(byFormat.prg && byFormat.prg.valid);
        assert.ok(byFormat.dbg && byFormat.dbg.valid);
        assert.ok(byFormat.vs && byFormat.vs.valid);
        assert.ok(byFormat.d64 && byFormat.d64.valid);

        // Validate every generated artifact strictly against FILE-CONTRACT validators
        const prgCheck = validatePrg(artifacts.prg);
        assert.strictEqual(prgCheck.valid, true);

        const dbgCheck = validateDbg(artifacts.dbg);
        assert.strictEqual(dbgCheck.valid, true);
        if (dbgCheck.valid) {
            assert.ok(dbgCheck.value.sources.some((s) => s.file === "main.asm"));
            assert.ok(dbgCheck.value.labels.some((l) => l.name === "start" && l.address === 0x080d));
            assert.ok(dbgCheck.value.spans.length >= 3);
        }

        const vsCheck = validateVs(artifacts.vs);
        assert.strictEqual(vsCheck.valid, true);
        if (vsCheck.valid) {
            assert.strictEqual(vsCheck.value.symbols.start, 0x080d);
            assert.strictEqual(vsCheck.value.symbols.loop, 0x0813);
        }

        assert.ok(artifacts.d64);
        const d64Check = validateD64(artifacts.d64!);
        assert.strictEqual(d64Check.valid, true);
        if (d64Check.valid) {
            assert.strictEqual(d64Check.value.diskName, "UNIFIED DISK");
            assert.strictEqual(d64Check.value.entries.length, 2);
            assert.strictEqual(d64Check.value.entries[0].name, "UNIFIED");
            assert.strictEqual(d64Check.value.entries[1].name, "EXTRA");
        }

        // Verify generateDefaultWorkspaceJson produces a valid config
        const defaultWs = generateDefaultWorkspaceJson("hello.tass", "64tass");
        assert.strictEqual(validateWorkspaceConfig(defaultWs).valid, true);
    });
});
