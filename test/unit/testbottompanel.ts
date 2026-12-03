import assert from "assert";
import { before, describe, it } from "mocha";
import { buildD64Image, resolveC1541Binary } from "../../src/common/contract";
import { isErrorResult, isOutputResult } from "../../src/common/workertypes";
import {
    BottomPanelProblem,
    BottomPanelStorage,
    BottomPanelView,
} from "../../src/ide/views/bottompanel";
import { handleC1541VerifyRequestBody, sanitizeDisplayDiskName } from "../../src/worker/server/c1541";
import { MAX_STDIO_STREAM_CHARS, clampStdioStream, formatCommandLine } from "../../src/worker/stdio";
import { builder, setupNodeEnvironment, store } from "../../src/worker/workerlib";

const { JSDOM } = require("jsdom");

function makeMemoryStorage(): BottomPanelStorage & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
        map,
        getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
        setItem: (k: string, v: string) => {
            map.set(k, v);
        },
    };
}

describe("Workspace BottomPanelView, Worker stdio & Server c1541", function () {
    this.timeout(60000);

    before(() => {
        setupNodeEnvironment();
    });

    it("renders Problems and Output tabs, auto-opens Problems on errors, and jumps to file:line", function () {
        const dom = new JSDOM(
            '<!doctype html><body><div id="workspace"><div id="workspace_main"></div><div id="workspace_bottom"></div></div></body>'
        );
        const prevDoc = global.document;
        const prevWin = (global as any).window;
        global.document = dom.window.document;
        (global as any).window = dom.window;
        try {
            const storage = makeMemoryStorage();
            const jumped: BottomPanelProblem[] = [];
            let layoutCalls = 0;
            const host: HTMLElement = dom.window.document.getElementById("workspace_bottom")!;

            const panel = new BottomPanelView({
                storage,
                initialCollapsed: true,
                canJumpToProblem: (p) => Boolean(p.path),
                onJumpToProblem: (p) => jumped.push(p),
                onLayoutChanged: () => {
                    layoutCalls++;
                },
                nowFn: () => new Date(2026, 10, 12, 14, 5, 9),
            });
            panel.createDiv(host);

            assert.strictEqual(panel.collapsed, true);
            assert.strictEqual(host.querySelector(".bottom-panel-body"), null);

            // Warnings alone keep the panel collapsed and update warning badge
            panel.setBuildProblems(
                [{ path: "hello.tass", line: 4, msg: "Unused label `Tmp`", severity: "warning" }],
                { revealOnErrors: true }
            );
            assert.strictEqual(panel.collapsed, true);
            assert.strictEqual(panel.getCounts().warnings, 1);
            assert.strictEqual(panel.getCounts().errors, 0);

            // Real build error expands the panel onto Problems and notifies layout
            panel.setBuildProblems(
                [
                    { path: "hello.tass", line: 4, msg: "Unused label `Tmp`", severity: "warning" },
                    { path: "hello.tass", line: 12, msg: "Unknown mnemonic `lda#`", severity: "error" },
                ],
                { revealOnErrors: true }
            );
            assert.strictEqual(panel.collapsed, false);
            assert.strictEqual(panel.activeTab, "problems");
            assert.strictEqual(layoutCalls, 1);

            const rows = host.querySelectorAll(".problem-row");
            assert.strictEqual(rows.length, 2);
            // Errors sort before warnings
            assert.ok(rows[0].classList.contains("is-error"));
            assert.ok(rows[0].textContent?.includes("hello.tass:12"));
            assert.strictEqual(rows[0].querySelector("code")?.textContent, "lda#");
            assert.ok(rows[1].classList.contains("is-warning"));

            // Clicking the error row jumps to file & line
            rows[0].querySelector<HTMLButtonElement>("button.problem-main")!.click();
            assert.strictEqual(jumped.length, 1);
            assert.strictEqual(jumped[0].path, "hello.tass");
            assert.strictEqual(jumped[0].line, 12);

            // Keyboard resize updates height and triggers onLayoutChanged
            const resizer = host.querySelector<HTMLElement>(".bottom-panel-resizer")!;
            const initialHeight = panel.heightPx;
            resizer.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
            assert.strictEqual(panel.heightPx, initialHeight + 24);
            assert.strictEqual(storage.getItem("c64ws.bottomPanel.height"), String(initialHeight + 24));
            assert.strictEqual(layoutCalls, 2);

            const pointer = (type: string, y: number) => {
                const event = new dom.window.MouseEvent(type, { button: 0, clientY: y, bubbles: true });
                Object.defineProperty(event, 'pointerId', { value: 1 });
                return event;
            };
            resizer.dispatchEvent(pointer('pointerdown', 200));
            dom.window.dispatchEvent(pointer('pointermove', 160));
            dom.window.dispatchEvent(pointer('pointerup', 160));
            assert.strictEqual(panel.heightPx, initialHeight + 64);
            assert.strictEqual(layoutCalls, 3);
        } finally {
            global.document = prevDoc;
            (global as any).window = prevWin;
            dom.window.close();
        }
    });

    it("filters Output across Tutti/IDE/WASM/Server, clears entries, and neutralizes XSS payloads", function () {
        const dom = new JSDOM('<!doctype html><body><div id="workspace_bottom"></div></body>');
        const prevDoc = global.document;
        const prevWin = (global as any).window;
        global.document = dom.window.document;
        (global as any).window = dom.window;
        try {
            const host: HTMLElement = dom.window.document.getElementById("workspace_bottom")!;
            const panel = new BottomPanelView({
                initialTab: "output",
                nowFn: () => new Date(2026, 10, 12, 14, 10, 0),
            });
            panel.createDiv(host);

            panel.appendOutput({
                channel: "ide",
                source: "IDE",
                message: 'Compilazione completata <img src=x onerror="alert(1)">',
                level: "success",
            });
            panel.appendToolStdio([
                {
                    channel: "wasm",
                    tool: "64tass",
                    command: "64tass --cbm-prg -o hello.prg hello.tass",
                    stderr: "64tass Turbo Assembler Macro V1.59 <script>evil()</script>",
                    exitCode: 0,
                },
                {
                    channel: "server",
                    tool: "c1541",
                    command: "c1541 hello.d64 -list",
                    stdout: '\x1b[32m0 "HELLO           " 64 2a\x1b[0m\n663 blocks free.',
                    exitCode: 0,
                },
            ]);

            assert.strictEqual(host.querySelectorAll(".output-entry").length, 3);
            assert.strictEqual(host.querySelectorAll("script, img").length, 0);
            assert.ok(!host.textContent?.includes('\x1b'));

            // Filter WASM only
            host.querySelector<HTMLButtonElement>('.bottom-filter-btn[data-filter="wasm"]')!.click();
            assert.strictEqual(host.querySelectorAll(".output-entry").length, 1);
            assert.ok(host.textContent?.includes("64tass --cbm-prg"));

            const serverFilter = host.querySelector<HTMLButtonElement>('.bottom-filter-btn[data-filter="server"]')!;
            serverFilter.focus();
            serverFilter.click();
            assert.strictEqual(dom.window.document.activeElement?.getAttribute("data-filter"), "server");
            panel.setChannelFilter("wasm");

            // revealOutputChannel('server') widens filter to 'all' when currently narrowed to 'wasm'
            panel.revealOutputChannel("server");
            assert.strictEqual(panel.channelFilter, "all");
            assert.strictEqual(host.querySelectorAll(".output-entry").length, 3);

            // Filter Server only
            host.querySelector<HTMLButtonElement>('.bottom-filter-btn[data-filter="server"]')!.click();
            assert.strictEqual(host.querySelectorAll(".output-entry").length, 1);
            assert.ok(host.textContent?.includes("663 blocks free."));

            // Clear button empties the log
            host.querySelector<HTMLButtonElement>(".bottom-clear-btn")!.click();
            assert.strictEqual(host.querySelectorAll(".output-entry").length, 0);
            assert.ok(host.textContent?.includes("Nessun output registrato"));

            // Also verify XSS safety in Problems paths and messages
            panel.setBuildProblems(
                [{ path: "<script>bad.asm</script>", line: 3, msg: "<img src=x onerror=alert(1)>", severity: "error" }],
                { revealOnErrors: true }
            );
            assert.strictEqual(host.querySelectorAll("script, img").length, 0);
            assert.ok(host.textContent?.includes("<script>bad.asm</script>:3"));
        } finally {
            global.document = prevDoc;
            (global as any).window = prevWin;
            dom.window.close();
        }
    });

    it("captures WASM stdio entries during 64tass + Exomizer builds and clamps oversized streams", async function () {
        assert.strictEqual(formatCommandLine(["64tass", "-o", "my file.prg"]), '64tass -o "my file.prg"');
        assert.ok(!formatCommandLine(["tool", "name\nline"]).includes("\n"));
        const huge = "x".repeat(MAX_STDIO_STREAM_CHARS + 500);
        const clamped = clampStdioStream(huge)!;
        assert.ok(clamped.length < huge.length);
        assert.ok(clamped.endsWith("[output troncato]"));

        store.reset();
        const asm = [
            "; @c64lp:assembler 64tass",
            "; @c64lp:crunch sfx $080d",
            '* = $0801',
            ".word (+), 10",
            '.null $9e, "2061"',
            "+ .word 0",
            "start",
            "  lda #$01",
            "  sta $d020",
            "  rts",
        ].join("\n");

        const res = await builder.handleMessage({
            updates: [{ path: "stdio_demo.tass", data: asm }],
            buildsteps: [
                {
                    path: "stdio_demo.tass",
                    files: ["stdio_demo.tass"],
                    platform: "c64",
                    tool: "64tass",
                    mainfile: true,
                },
            ],
        });

        assert.ok(isOutputResult(res), "expected successful build output");
        assert.ok(Array.isArray(res.stdio) && res.stdio.length >= 2, "expected 64tass + exomizer stdio entries");
        assert.strictEqual(res.stdio![0].channel, "wasm");
        assert.strictEqual(res.stdio![0].tool, "64tass");
        assert.ok(res.stdio![0].command.includes("64tass"));
        assert.ok(res.stdio!.some((s) => s.tool === "exomizer"));

        // Verify failed builds also return stdio
        const badRes = await builder.handleMessage({
            updates: [{ path: "bad_stdio.tass", data: "* = $0801\n  not_an_opcode #$00\n" }],
            buildsteps: [
                {
                    path: "bad_stdio.tass",
                    files: ["bad_stdio.tass"],
                    platform: "c64",
                    tool: "64tass",
                    mainfile: true,
                },
            ],
        });
        assert.ok(isErrorResult(badRes));
        assert.ok(Array.isArray(badRes.stdio) && badRes.stdio.length >= 1);
        assert.strictEqual(badRes.stdio![0].tool, "64tass");
        assert.ok(badRes.stdio![0].stderr && badRes.stdio![0].stderr.length > 0);
    });

    it("validates /tools/c1541 inputs safely and inspects valid .d64 images without leaking temp paths", async function () {
        assert.strictEqual(
            sanitizeDisplayDiskName("../../etc/passwd; rm -rf /"),
            "disk.d64"
        );
        assert.strictEqual(
            sanitizeDisplayDiskName("../../etc/evil;id.d64"),
            "evil_id.d64"
        );

        const missingRes = await handleC1541VerifyRequestBody({});
        assert.strictEqual(missingRes.status, 400);
        assert.strictEqual(missingRes.payload.ok, false);

        const malformedRes = await handleC1541VerifyRequestBody({ dataBase64: "AAAA==AAAA" });
        assert.strictEqual(malformedRes.status, 400);

        const wrongSizeRes = await handleC1541VerifyRequestBody({
            filename: "tiny.d64",
            dataBase64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        });
        assert.strictEqual(wrongSizeRes.status, 400);
        assert.strictEqual(wrongSizeRes.payload.ok, false);
        assert.strictEqual(wrongSizeRes.payload.stdio.channel, "server");

        const d64 = buildD64Image({
            diskName: "WORKSHOP",
            diskId: "9C",
            tracks: 35,
            files: [{ name: "HELLO", fileType: "PRG", data: new Uint8Array([0x01, 0x08, 0x60]) }],
        });
        const dataBase64 = Buffer.from(d64).toString("base64");

        // Missing binary path returns 503 cleanly
        const noBinRes = await handleC1541VerifyRequestBody(
            { filename: "hello.d64", dataBase64 },
            { c1541Path: "/nonexistent/c1541-missing" }
        );
        if (!resolveC1541Binary()) {
            assert.strictEqual(noBinRes.status, 503);
            assert.strictEqual(noBinRes.payload.ok, false);
        }

        // If VICE c1541 is installed (as in the devbox/server container), run live verification
        const c1541Bin = resolveC1541Binary();
        if (c1541Bin) {
            const okRes = await handleC1541VerifyRequestBody(
                { filename: "../evil/hello.d64", dataBase64 },
                { c1541Path: c1541Bin }
            );
            assert.strictEqual(okRes.status, 200);
            assert.strictEqual(okRes.payload.ok, true);
            assert.strictEqual(okRes.payload.diskInfo?.diskName.toUpperCase(), "WORKSHOP");
            assert.strictEqual(okRes.payload.diskInfo?.freeBlocks, 663);
            assert.strictEqual(okRes.payload.stdio.command, "c1541 hello.d64 -list");
            assert.ok(okRes.payload.stdio.stdout?.includes("blocks free"));
            assert.ok(!okRes.payload.stdio.stdout?.includes("c64ws-d64-"), "must not leak temp directory");
        }
    });
});
