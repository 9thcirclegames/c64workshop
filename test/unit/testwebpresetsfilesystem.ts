import assert from "assert";
import { afterEach, describe, it } from "mocha";
import { CodeProject, getExamplesWorkspacePrefix, WebPresetsFileSystem } from "../../src/ide/project";

describe("embedded examples workspace dependencies", () => {
    const originalFetch = global.fetch;
    afterEach(() => { global.fetch = originalFetch; });

    it("derives a prefix only from same-origin examples imports", () => {
        const base = "https://ide.example/embed.html";
        assert.strictEqual(getExamplesWorkspacePrefix("/examples/hello-dasm/hello.dasm", base), "/examples/hello-dasm");
        assert.strictEqual(getExamplesWorkspacePrefix("/examples/hello-dasm/src/main.dasm", base), "/examples/hello-dasm/src");
        assert.strictEqual(getExamplesWorkspacePrefix("https://other.example/examples/hello-dasm/hello.dasm", base), null);
        assert.strictEqual(getExamplesWorkspacePrefix("/workspaces/hello/main.dasm", base), null);
        assert.strictEqual(getExamplesWorkspacePrefix("/examples/%2fother/main.dasm", base), null);
    });

    it("resolves the imported DASM file's include inside its examples workspace", async () => {
        const paths: string[] = [];
        global.fetch = (async (url, init) => {
            paths.push(String(url));
            assert.strictEqual(init?.mode, "same-origin");
            assert.strictEqual(init?.redirect, "error");
            return String(url) === "/examples/hello-dasm/cartheader.dasm"
                ? new Response("header contents") : new Response("", { status: 404 });
        }) as typeof fetch;
        const fs = new WebPresetsFileSystem("c64", "/examples/hello-dasm");
        const project = new CodeProject({} as any, "c64", { getToolForFilename: () => "dasm" } as any, fs);
        project.mainPath = "hello.dasm";
        const dependencies = await project.loadFileDependencies(' include "cartheader.dasm"');
        assert.strictEqual(dependencies[0].data, "header contents");
        assert.deepStrictEqual(paths, ["/examples/hello-dasm/cartheader.dasm"]);
    });

    it("does not fetch escaped or external paths under a configured prefix", async () => {
        const paths: string[] = [];
        global.fetch = (async (url) => { paths.push(String(url)); return new Response("x"); }) as typeof fetch;
        const fs = new WebPresetsFileSystem("c64", "/examples/hello-dasm");
        for (const path of ["../secret", "%2e%2e/secret", "%252e%252e/secret", "https://evil.example/x", "dir\\..\\secret"]) {
            assert.strictEqual(await fs.getFileData(path), null, path);
        }
        assert.deepStrictEqual(paths, []);
        assert.throws(() => new WebPresetsFileSystem("c64", "https://evil.example/examples/hello-dasm"));
        assert.throws(() => new WebPresetsFileSystem("c64", "/examples/hello-dasm/../other"));
    });
});
