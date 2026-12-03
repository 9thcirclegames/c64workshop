import assert from "assert";
import * as crypto from "crypto";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { detectDialect } from "../../src/common/detect";
import { buildWorkerMessage, getListingForFile, parseAssemblerDirective, processListings, resolveDependencies } from "../../src/common/projectcore";
import { getIncludePatterns, getToolMeta, matchDependencyPatterns } from "../../src/common/toolmeta";
import { getToolForFilename_6502 } from "../../src/common/toolselect";
import { isErrorResult, isOutputResult } from "../../src/common/workertypes";
import { installNodeMocks, loadPlatform } from "../../src/tools/emutarget";
import { toolRoot } from "../../src/tools/toolroot";
import { builder, setupNodeEnvironment, store } from "../../src/worker/workerlib";
import { crunchWithExomizer, parseCrunchDirective } from "../../src/worker/tools/exomizer";

function hashVideoPixels(pixels: Uint32Array, width: number, height: number): string {
    const buf = Buffer.from(pixels.buffer, pixels.byteOffset, width * height * 4);
    return crypto.createHash("sha256").update(buf).digest("hex");
}

describe("Wave 2 — 64tass & Exomizer WASM Toolchain", function () {
    this.timeout(60000);

    before(() => {
        setupNodeEnvironment();
        installNodeMocks(toolRoot());
    });

    describe("Prompt 2.1 — 64tass Assembler", () => {
        it("selects 64tass by file extension, directive, and dialect", () => {
            assert.strictEqual(getToolForFilename_6502("main.tass"), "64tass");
            assert.strictEqual(getToolForFilename_6502("main.64tass"), "64tass");
            assert.strictEqual(getToolMeta("64tass")?.wasmModule, "64tass");

            assert.strictEqual(parseAssemblerDirective("; @c64lp:assembler 64tass\n* = $0801\n"), "64tass");
            assert.strictEqual(parseAssemblerDirective("; @c64workshop:assembler 64tass\n* = $0801\n"), "64tass");
            assert.strictEqual(parseAssemblerDirective(";#assembler 64tass\n* = $0801\n"), "64tass");

            assert.strictEqual(detectDialect('\t.enc "screen"\n\t.text "HI"\n'), "64tass");
            assert.strictEqual(detectDialect("; @c64lp:assembler 64tass\n\tlda #0\n"), "64tass");
        });

        it("parses .include, .binclude, and .binary dependencies", () => {
            const pats = getIncludePatterns("64tass", "c64");
            const src = [
                '\t.include "basicheader.tass"',
                "\t.include 'zp.tass'",
                '\t.binclude "macros.tass"',
                '\t.binary "charset.bin"',
                ';#resource "sprites.bin"',
            ].join("\n");
            assert.deepStrictEqual(matchDependencyPatterns(src, pats), [
                "basicheader.tass",
                "sprites.bin",
                "macros.tass",
                "charset.bin",
                "zp.tass",
            ]);
        });

        it("assembles a multi-file 64tass project with .include, symbols, and line<->address mapping", async () => {
            store.reset();
            const incSrc = [
                "BORDER = $d020",
                "BGCOLOR = $d021",
                "set_colors .macro",
                "\tlda #\\1",
                "\tsta BORDER",
                "\tlda #\\2",
                "\tsta BGCOLOR",
                ".endm",
            ].join("\n");

            const mainSrc = [
                "* = $0801",
                "\t.word (+), 10",
                '\t.null $9e, format("%d", start)',
                "+\t.word 0",
                '\t.include "inc.tass"',
                "start",
                "\tsei",
                "\tlda #$02",
                "\tsta BORDER",
                "\tlda #$06",
                "\tsta BGCOLOR",
                "done",
                "\tjmp done",
            ].join("\n");

            const res = await builder.handleMessage({
                updates: [
                    { path: "inc.tass", data: incSrc },
                    { path: "main.tass", data: mainSrc },
                ],
                buildsteps: [
                    {
                        path: "main.tass",
                        files: ["main.tass", "inc.tass"],
                        platform: "c64",
                        tool: "64tass",
                        mainfile: true,
                    },
                ],
            });

            assert.ok(isOutputResult(res), "expected successful build output");
            const out = res.output as Uint8Array;
            assert.ok(out instanceof Uint8Array && out.length > 14);
            // 2-byte PRG load address $0801
            assert.strictEqual(out[0] | (out[1] << 8), 0x0801);
            assert.strictEqual(res.symbolmap?.start, 0x080d);
            assert.strictEqual(res.symbolmap?.done, 0x0818);

            // Process listings and verify line<->offset mapping for breakpoints and stepping
            processListings(res.listings!);
            const mainListing = getListingForFile(res.listings!, "main.tass", "main.tass");
            assert.ok(mainListing && mainListing.sourcefile, "expected SourceFile for main.tass");
            const sf = mainListing.sourcefile!;

            // Breakpoint on label line 6 (`start`) and instruction line 7 (`sei`) both resolve to $080d
            assert.strictEqual(sf.line2offset.get(6), 0x080d);
            assert.strictEqual(sf.line2offset.get(7), 0x080d);
            assert.strictEqual(sf.line2offset.get(8), 0x080e);
            assert.strictEqual(sf.line2offset.get(9), 0x0810);
            assert.strictEqual(sf.line2offset.get(13), 0x0818);

            // Stepping at $080d highlights line 7 (`sei`), not the label-only line 6
            assert.strictEqual(sf.offset2loc.get(0x080d)?.line, 7);
            assert.strictEqual(sf.offset2loc.get(0x0810)?.line, 9);
        });

        it("assembles the C64 hello.tass preset with basicheader.tass", async () => {
            store.reset();
            const files: Record<string, string> = {
                "basicheader.tass": fs.readFileSync("examples/hello-64tass/basicheader.tass", "utf8"),
                "hello.tass": fs.readFileSync("examples/hello-64tass/hello.tass", "utf8"),
            };
            const deps = await resolveDependencies(
                { readFile: async (p) => files[p] ?? null },
                "hello.tass",
                files["hello.tass"],
                "c64",
                getToolForFilename_6502
            );
            assert.strictEqual(deps.length, 1);
            assert.strictEqual(deps[0].filename, "basicheader.tass");

            const { msg } = buildWorkerMessage(
                {
                    mainPath: "hello.tass",
                    mainData: files["hello.tass"],
                    platformId: "c64",
                    getToolForFilename: getToolForFilename_6502,
                },
                deps
            );
            const res = await builder.handleMessage(msg);
            assert.ok(isOutputResult(res), "expected hello.tass preset to assemble cleanly");
            assert.strictEqual(res.symbolmap?.Start, 0x080d);
        });

        it("normalizes common 64tass errors and warnings with file, line, column span, and severity", async () => {
            store.reset();
            const badSrc = [
                "* = $1000",
                "\tlda unknown_symbol",
                "\t.byte 999",
            ].join("\n");

            const res = await builder.handleMessage({
                updates: [{ path: "bad.tass", data: badSrc }],
                buildsteps: [
                    {
                        path: "bad.tass",
                        files: ["bad.tass"],
                        platform: "c64",
                        tool: "64tass",
                        mainfile: true,
                    },
                ],
            });

            assert.ok(isErrorResult(res), "expected error result");
            assert.ok(res.errors.length >= 2);

            const undefErr = res.errors.find((e) => e.line === 2);
            assert.ok(undefErr, "expected error on line 2");
            assert.strictEqual(undefErr!.path, "bad.tass");
            assert.strictEqual(undefErr!.severity, "error");
            assert.ok(undefErr!.msg.includes("unknown_symbol"));
            // `\tlda unknown_symbol` -> `unknown_symbol` starts at 0-based col 5, ends at 5 + 14 = 19
            assert.strictEqual(undefErr!.start, 5);
            assert.strictEqual(undefErr!.end, 5 + "unknown_symbol".length);

            const rangeErr = res.errors.find((e) => e.line === 3);
            assert.ok(rangeErr, "expected byte range error on line 3");
            assert.strictEqual(rangeErr!.path, "bad.tass");
            assert.strictEqual(rangeErr!.start, 7);
            assert.strictEqual(rangeErr!.end, 7 + "999".length);

            // Warning test via `;#flag as -Wunused`
            store.reset();
            const warnSrc = [
                ";#flag as -Wunused",
                "* = $1000",
                "unused_const = $42",
                "\tlda #$01",
                "\trts",
            ].join("\n");
            const warnRes = await builder.handleMessage({
                updates: [{ path: "warn.tass", data: warnSrc }],
                buildsteps: [
                    {
                        path: "warn.tass",
                        files: ["warn.tass"],
                        platform: "c64",
                        tool: "64tass",
                        mainfile: true,
                    },
                ],
            });
            assert.ok(isOutputResult(warnRes), "warnings must not fail the build");
            assert.ok(warnRes.warnings && warnRes.warnings.length === 1);
            assert.strictEqual(warnRes.warnings![0].path, "warn.tass");
            assert.strictEqual(warnRes.warnings![0].line, 3);
            assert.strictEqual(warnRes.warnings![0].severity, "warning");
        });
    });

    describe("Prompt 2.2 — Exomizer WASM Cruncher (sfx & mem)", () => {
        it("parses crunch directives and rejects malformed ones", () => {
            assert.deepStrictEqual(parseCrunchDirective("; @c64lp:crunch sfx $0810\n"), {
                mode: "sfx",
                target: 0x0810,
                flags: [],
            });
            assert.deepStrictEqual(parseCrunchDirective("// @c64workshop:crunch sfx sys -n\n"), {
                mode: "sfx",
                target: "sys",
                flags: ["-n"],
            });
            assert.deepStrictEqual(parseCrunchDirective(";#crunch mem $2000\n"), {
                mode: "mem",
                target: 0x2000,
                flags: [],
            });
            assert.strictEqual(parseCrunchDirective("* = $0801\n\trts\n"), null);
            assert.throws(() => parseCrunchDirective("; @c64lp:crunch invalid_mode\n"), /unsupported mode/);
        });

        it("crunches a C64 .prg in both sfx and mem modes and reports before/after sizes and start address", () => {
            const climberRom = new Uint8Array(fs.readFileSync("test/roms/c64/climber.c.rom"));

            const sfxRes = crunchWithExomizer(climberRom, { mode: "sfx", target: "sys" }, "climber.prg");
            assert.deepStrictEqual(sfxRes.errors, []);
            assert.ok(sfxRes.output && sfxRes.report);
            assert.strictEqual(sfxRes.report!.mode, "sfx");
            assert.strictEqual(sfxRes.report!.originalSize, climberRom.byteLength);
            assert.strictEqual(sfxRes.report!.crunchedSize, sfxRes.output!.byteLength);
            assert.ok(sfxRes.report!.crunchedSize < sfxRes.report!.originalSize, "expected crunched .prg to be smaller");
            assert.strictEqual(sfxRes.report!.loadAddress, 0x0801);
            assert.strictEqual(sfxRes.report!.startAddress, 0x080d);

            const memRes = crunchWithExomizer(climberRom, { mode: "mem" }, "climber.prg");
            assert.deepStrictEqual(memRes.errors, []);
            assert.ok(memRes.output && memRes.report);
            assert.strictEqual(memRes.report!.mode, "mem");
            assert.ok(memRes.report!.crunchedSize < memRes.report!.originalSize);
        });

        it("produces the exact same C64 emulator frame hash for crunched vs uncrunched .prg", async () => {
            const baseSource = [
                '* = $0801',
                '\t.word (+), 10',
                '\t.null $9e, format("%d", start)',
                '+\t.word 0',
                'start',
                '\tsei',
                '\tjsr $e544',
                '\tlda #$02',
                '\tsta $d020',
                '\tlda #$06',
                '\tsta $d021',
                '\tldx #$00',
                'loop',
                '\tlda msg,x',
                '\tbeq done',
                '\tsta $0400,x',
                '\tlda #$01',
                '\tsta $d800,x',
                '\tinx',
                '\tbne loop',
                'done',
                '\tjmp done',
                'msg',
                '\t.enc "screen"',
                '\t.text "EXOMIZER SFX FRAME PARITY OK!", 0',
                '\t.enc "none"',
                '\t;compressible padding block',
                '\t.fill 512, $aa',
            ].join("\n");

            // 1. Assemble without crunch directive
            store.reset();
            const uncrunchedBuild = await builder.handleMessage({
                updates: [{ path: "demo.tass", data: baseSource }],
                buildsteps: [
                    {
                        path: "demo.tass",
                        files: ["demo.tass"],
                        platform: "c64",
                        tool: "64tass",
                        mainfile: true,
                    },
                ],
            });
            assert.ok(isOutputResult(uncrunchedBuild));
            assert.strictEqual(uncrunchedBuild.crunch, undefined);
            const uncrunchedPrg = uncrunchedBuild.output as Uint8Array;

            // 2. Assemble with `; @c64lp:crunch sfx $080d` directive
            store.reset();
            const crunchedSource = `; @c64lp:crunch sfx $080d\n` + baseSource;
            const crunchedBuild = await builder.handleMessage({
                updates: [{ path: "demo.tass", data: crunchedSource }],
                buildsteps: [
                    {
                        path: "demo.tass",
                        files: ["demo.tass"],
                        platform: "c64",
                        tool: "64tass",
                        mainfile: true,
                    },
                ],
            });
            assert.ok(isOutputResult(crunchedBuild));
            assert.ok(crunchedBuild.crunch, "expected crunch report on WorkerOutputResult");
            assert.strictEqual(crunchedBuild.crunch!.originalSize, uncrunchedPrg.byteLength);
            assert.strictEqual(crunchedBuild.crunch!.startAddress, 0x080d);
            assert.strictEqual(crunchedBuild.crunch!.loadAddress, 0x0801);
            const crunchedPrg = crunchedBuild.output as Uint8Array;
            assert.ok(crunchedPrg.byteLength < uncrunchedPrg.byteLength, "expected compressed PRG to be smaller");

            // 3. Boot both in the headless C64 WASM emulator and compare video frame hashes
            async function bootAndCapture(prg: Uint8Array) {
                const target = await loadPlatform("c64");
                await target.start();
                await target.loadROM(new Uint8Array(prg), "demo.prg");
                for (let i = 0; i < 45; i++) {
                    target.advanceFrame();
                }
                const video = target.getVideo();
                assert.ok(video, "expected video output from C64 platform");
                const screenBytes: number[] = [];
                for (let i = 0; i < 29; i++) {
                    screenBytes.push(target.read(0x0400 + i));
                }
                return {
                    hash: hashVideoPixels(video!.pixels, video!.width, video!.height),
                    screenBytes,
                };
            }

            const frameUncrunched = await bootAndCapture(uncrunchedPrg);
            const frameCrunched = await bootAndCapture(crunchedPrg);

            assert.deepStrictEqual(frameCrunched.screenBytes, frameUncrunched.screenBytes);
            assert.strictEqual(frameCrunched.screenBytes[0], 5); // 'E' in C64 screen codes
            assert.strictEqual(
                frameCrunched.hash,
                frameUncrunched.hash,
                "crunched .prg must produce the exact same emulator frame hash as the original .prg"
            );
        });
    });
});
