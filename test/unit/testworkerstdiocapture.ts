import assert from "assert";
import { before, describe, it } from "mocha";
import { isErrorResult, isOutputResult, isUnchanged } from "../../src/common/workertypes";
import { installNodeMocks } from "../../src/tools/emutarget";
import { toolRoot } from "../../src/tools/toolroot";
import { Builder, store } from "../../src/worker/builder";
import { makeErrorMatcher } from "../../src/worker/listingutils";
import { consumeBuildStdio, MAX_STDIO_ENTRIES, MAX_STDIO_STREAM_CHARS, pushToolStdio, resetBuildStdio } from "../../src/worker/stdio";
import { execMain, print_fn } from "../../src/worker/wasmutils";
import { setupNodeEnvironment } from "../../src/worker/workerlib";
import { TOOLS } from "../../src/worker/workertools";

describe("worker build stdio", function () {
    before(() => {
        setupNodeEnvironment();
        installNodeMocks(toolRoot());
    });

    it("captures Emscripten output and diagnostics without changing the matcher", () => {
        resetBuildStdio();
        const errors = [];
        const matcher = makeErrorMatcher(errors, /(.+):(\d+): (.+)/, 2, 3, "main", 1);
        execMain({ tool: "fake", platform: "c64" }, { callMain: () => {
            print_fn("progress");
            matcher("main.c:2: bad syntax");
            return 7;
        } }, ["main file.c"]);
        assert.deepStrictEqual(errors, [{ line: 2, path: "main.c", msg: "bad syntax" }]);
        assert.deepStrictEqual(consumeBuildStdio(), [{
            channel: "wasm", tool: "fake", command: 'fake "main file.c"',
            stdout: "progress", stderr: "main.c:2: bad syntax", exitCode: 7,
        }]);
    });

    it("retains partial Emscripten output when execution throws", () => {
        resetBuildStdio();
        assert.throws(() => execMain({ tool: "fake", platform: "c64" }, { callMain: () => {
            print_fn("before trap");
            throw new Error("trap");
        } }, []), /trap/);
        const [entry] = consumeBuildStdio();
        assert.strictEqual(entry.stdout, "before trap");
        assert.strictEqual(entry.exitCode, 1);
    });

    it("caps entry count, streams, tool names and commands", () => {
        resetBuildStdio();
        for (let i = 0; i < MAX_STDIO_ENTRIES + 1; i++) {
            pushToolStdio({ channel: "wasm", tool: "t".repeat(100000), command: "c".repeat(100000),
                stdout: "a".repeat(MAX_STDIO_STREAM_CHARS + 100), stderr: "b".repeat(MAX_STDIO_STREAM_CHARS + 100) });
        }
        const entries = consumeBuildStdio();
        assert.strictEqual(entries.length, MAX_STDIO_ENTRIES);
        assert.ok(entries[0].stdout!.includes("troncato"));
        assert.ok(entries[0].stderr!.includes("troncato"));
        assert.ok(entries[0].command.length <= MAX_STDIO_STREAM_CHARS + 30);
        assert.ok(entries[0].tool.length <= MAX_STDIO_STREAM_CHARS + 30);
    });

    it("propagates ordered server entries on unchanged and starts the next build empty", async () => {
        const tools = TOOLS as any;
        const name = "stdio_test_unchanged";
        tools[name] = () => ({ unchanged: true, stdio: [
            { channel: "server", tool: "compiler", command: "compiler main.c", stdout: "compiled", exitCode: 0 },
            { channel: "server", tool: "linker", command: "linker main.o", stderr: "warning", exitCode: 0 },
        ] });
        try {
            const builder = new Builder();
            const build = { updates: [], buildsteps: [{ tool: name, platform: "c64" }] };
            const result = await builder.handleMessage(build);
            assert.ok(isUnchanged(result));
            assert.deepStrictEqual(result.stdio!.map(entry => entry.tool), ["compiler", "linker"]);
            tools[name] = () => undefined;
            const next = await builder.handleMessage(build);
            assert.ok(isUnchanged(next));
            assert.strictEqual(next.stdio, undefined);
        } finally {
            delete tools[name];
        }
    });

    it("captures actual 64tass and Exomizer commands on success and preserves errors", async () => {
        store.reset();
        const builder = new Builder();
        const build = async (source: string) => builder.handleMessage({
            updates: [{ path: "stdio.tass", data: source }],
            buildsteps: [{ path: "stdio.tass", files: ["stdio.tass"], platform: "c64", tool: "64tass", mainfile: true }],
        });
        const result = await build(";#crunch mem\n* = $0801\n.fill 512, $aa\nrts\n");
        assert.ok(isOutputResult(result));
        assert.deepStrictEqual(result.stdio!.map(entry => entry.tool), ["64tass", "exomizer"]);
        assert.ok(result.stdio![0].command.includes("stdio.tass"));
        assert.ok(result.stdio![1].command.includes("exomizer mem"));
        assert.ok(result.stdio!.every(entry => entry.channel === "wasm" && entry.exitCode === 0));

        const failed = await build("* = $1000\nlda unknown_symbol\n");
        assert.ok(isErrorResult(failed));
        assert.ok(failed.errors.some(error => error.msg.includes("unknown_symbol")));
        assert.ok(failed.stdio![0].stderr!.includes("unknown_symbol"));
        assert.notStrictEqual(failed.stdio![0].exitCode, 0);
    });
});
