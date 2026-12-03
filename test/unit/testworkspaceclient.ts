import assert from "assert";
import { afterEach, describe, it } from "mocha";
import { WorkspaceSnapshot } from "../../src/common/workspaceapi";
import { createServerWorkspace, ServerWorkspaceFilesystem } from "../../src/ide/workspaceclient";
import { CodeProject } from "../../src/ide/project";

function snapshot(readOnly = false): WorkspaceSnapshot {
    return {
        summary: { id: "user/test", scope: "user", slug: "test", name: "Test", category: "Workspaces", language: "asm", main: "main.tass", assembler: "64tass", readOnly, hasConfig: true, hasGit: false, sourceCount: 1, otherCount: 0, displayPath: "workspaces/test" },
        config: {} as any,
        files: [{ path: "main.tass", encoding: "utf8", data: "original", size: 8 }],
        folders: [],
    };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}

function response(data: any = {}, status = 200): Response {
    return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

async function tick() {
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("ServerWorkspaceFilesystem persistence", () => {
    const originalFetch = global.fetch;
    const originalWindow = global.window;
    afterEach(() => { global.fetch = originalFetch; global.window = originalWindow; });

    it("serializes immediate writes and flush waits for the newest version", async () => {
        const first = deferred<Response>();
        const bodies: any[] = [];
        global.fetch = (async (_url, init) => {
            bodies.push(JSON.parse(String(init.body)));
            return bodies.length === 1 ? first.promise : response();
        }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        assert.strictEqual(fs.hasUnsavedChanges(), false);
        const write = fs.writeFileImmediate("main.tass", "first");
        await tick();
        assert.strictEqual(fs.hasUnsavedChanges(), true);
        await fs.setFileData("main.tass", "second");
        const flush = fs.flushPendingWrites();
        await tick();
        assert.deepStrictEqual(bodies.map(b => b.data), ["first"]);
        first.resolve(response());
        await write;
        await flush;
        assert.deepStrictEqual(bodies.map(b => b.data), ["first", "second"]);
        assert.strictEqual(await fs.getFileData("main.tass"), "second");
        assert.strictEqual(fs.hasUnsavedChanges(), false);
    });

    it("reports failed saves without losing the cached edit", async () => {
        global.fetch = (async () => response({ error: "disk full" }, 500)) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("main.tass", "unsaved");
        await assert.rejects(fs.flushPendingWrites(), /disk full/);
        assert.strictEqual(fs.hasUnsavedChanges(), true);
        assert.strictEqual(await fs.getFileData("main.tass"), "unsaved");
        await assert.rejects(fs.flushPendingWrites(), /disk full/);
    });

    it("does not replay a failed mutating request at the fallback host", async () => {
        let calls = 0;
        global.window = { location: { protocol: "http:", hostname: "localhost", port: "3000" } } as any;
        global.fetch = (async () => { calls++; throw new Error("connection lost"); }) as typeof fetch;
        await assert.rejects(createServerWorkspace({ name: "Test" }), /connection lost/);
        assert.strictEqual(calls, 1);
    });

    it("only retries a failed ordinary save when explicitly requested", async () => {
        let calls = 0;
        const errors: string[] = [];
        global.fetch = (async () => ++calls === 1 ? response({ error: "disk full" }, 500) : response()) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot(), { onSaveError: (path, error) => errors.push(`${path}: ${error.message}`) });
        await fs.setFileData("main.tass", "unsaved");
        await assert.rejects(fs.flushPendingWrites(), /disk full/);
        await fs.setFileData("main.tass", "newer");
        await assert.rejects(fs.flushPendingWrites(), /disk full/);
        assert.strictEqual(calls, 1);
        await fs.retryPendingWrites();
        assert.strictEqual(calls, 2);
        assert.deepStrictEqual(errors, ["main.tass: disk full"]);
    });

    it("does not retry an uncertain create-only write or lose its data", async () => {
        let calls = 0;
        global.fetch = (async () => { calls++; throw new Error("connection lost"); }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await assert.rejects(fs.writeFileImmediate("new.tass", "new data", true), /connection lost/);
        await assert.rejects(fs.writeFileImmediate("new.tass", "newer data"), /connection lost/);
        await assert.rejects(fs.retryPendingWrites(), /create-only/);
        assert.strictEqual(calls, 1);
        assert.strictEqual(await fs.getFileData("new.tass"), "newer data");
    });

    it("does not retry a disconnected overwrite while the old request may still complete", async () => {
        let calls = 0;
        global.fetch = (async () => { calls++; throw new Error("connection lost"); }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("main.tass", "first");
        await assert.rejects(fs.flushPendingWrites(), /connection lost/);
        await fs.setFileData("main.tass", "newer");
        await assert.rejects(fs.retryPendingWrites(), /reconcile/);
        assert.strictEqual(calls, 1);
        assert.strictEqual(await fs.getFileData("main.tass"), "newer");
    });

    it("does not replace cached content when create-only targets an existing file", async () => {
        let calls = 0;
        global.fetch = (async () => { calls++; return response(); }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await assert.rejects(fs.writeFileImmediate("main.tass", "replacement", true), /already exists/);
        assert.strictEqual(await fs.getFileData("main.tass"), "original");
        assert.strictEqual(calls, 0);
    });

    it("preserves read-only edits in detached cached entries", async () => {
        const fs = new ServerWorkspaceFilesystem(snapshot(true));
        const bytes = new Uint8Array([0, 1, 255]);
        await fs.setFileData("asset.bin", bytes);
        bytes[0] = 9;
        const entries = fs.getCachedFileEntries();
        const cached = entries.find(entry => entry.path === "asset.bin")!.data as Uint8Array;
        assert.deepStrictEqual(Array.from(cached), [0, 1, 255]);
        cached[1] = 9;
        assert.deepStrictEqual(Array.from(await fs.getFileData("asset.bin") as Uint8Array), [0, 1, 255]);
        assert.strictEqual(fs.modifiedInMemory, true);
        assert.strictEqual(fs.hasUnsavedChanges(), true);
        await assert.rejects(fs.flushPendingWrites(), /cannot be saved/);
        await assert.rejects(fs.writeFileImmediate("main.tass", "edit"), /read-only/);
        assert.strictEqual(await fs.getFileData("main.tass"), "edit");
    });

    it("moves edits made during an in-flight rename to the new path", async () => {
        const rename = deferred<Response>();
        const renameStarted = deferred<void>();
        const calls: Array<{ url: string; body: any }> = [];
        global.fetch = (async (url, init) => {
            calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
            if (String(url).endsWith("/rename")) { renameStarted.resolve(); return rename.promise; }
            return response();
        }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("main.tass", "before");
        const move = fs.renameEntry("main.tass", "renamed.tass");
        await renameStarted.promise;
        assert.deepStrictEqual(calls.map(c => c.body?.data || "rename"), ["before", "rename"]);
        await fs.setFileData("main.tass", "during");
        rename.resolve(response({ oldPath: "main.tass", newPath: "renamed.tass" }));
        await move;
        await fs.flushPendingWrites();
        assert.strictEqual(await fs.getFileData("main.tass"), null);
        assert.strictEqual(await fs.getFileData("renamed.tass"), "during");
        assert.strictEqual(calls[2].body.path, "renamed.tass");
        assert.strictEqual(calls[2].body.data, "during");
    });

    it("retains both edits if the rename destination is edited in flight", async () => {
        const rename = deferred<Response>();
        const started = deferred<void>();
        global.fetch = (async (url) => {
            if (String(url).endsWith("/rename")) { started.resolve(); return rename.promise; }
            return response();
        }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        const move = fs.renameEntry("main.tass", "renamed.tass");
        await started.promise;
        await fs.setFileData("main.tass", "source edit");
        await fs.setFileData("renamed.tass", "destination edit");
        rename.resolve(response({ oldPath: "main.tass", newPath: "renamed.tass" }));
        await assert.rejects(move, /conflict/);
        assert.strictEqual(await fs.getFileData("main.tass"), "source edit");
        assert.strictEqual(await fs.getFileData("renamed.tass"), "destination edit");
        await assert.rejects(fs.flushPendingWrites(), /conflict/);
    });

    it("does not resurrect a folder deleted while an edit is in progress", async () => {
        const deletion = deferred<Response>();
        const deletionStarted = deferred<void>();
        const calls: string[] = [];
        global.fetch = (async (url) => {
            calls.push(String(url));
            if (String(url).includes("/entry?")) { deletionStarted.resolve(); return deletion.promise; }
            return response();
        }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("src/file.tass", "before");
        const remove = fs.deleteEntry("src");
        await deletionStarted.promise;
        await fs.setFileData("src/file.tass", "during");
        deletion.resolve(response({ deleted: "src" }));
        await remove;
        await assert.rejects(fs.flushPendingWrites(), /reconcile/);
        await assert.rejects(fs.retryPendingWrites(), /reconcile/);
        assert.strictEqual(await fs.getFileData("src/file.tass"), "during");
        assert.strictEqual(calls.length, 2);
    });

    it("does not rename or delete when a preceding save fails", async () => {
        let calls = 0;
        global.fetch = (async () => { calls++; return response({ error: "disk full" }, 500); }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("main.tass", "unsaved");
        await assert.rejects(fs.renameEntry("main.tass", "other.tass"), /disk full/);
        await assert.rejects(fs.deleteEntry("main.tass"), /disk full/);
        assert.strictEqual(calls, 1);
        assert.strictEqual(await fs.getFileData("main.tass"), "unsaved");
    });

    it("project persisted writes await server confirmation", async () => {
        const request = deferred<Response>();
        global.fetch = (async () => request.promise) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        const project = new CodeProject({} as any, "c64", {} as any, fs);
        let done = false;
        const write = project.updateFilePersisted("main.tass", "imported").then(() => { done = true; });
        await tick();
        assert.strictEqual(done, false);
        request.resolve(response());
        await write;
        assert.strictEqual(project.getFile("main.tass"), "imported");
    });

    it("does not replace a newer project edit when a persisted write finishes", async () => {
        const request = deferred<Response>();
        let calls = 0;
        global.fetch = (async () => ++calls === 1 ? request.promise : response()) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        const project = new CodeProject({} as any, "c64", {} as any, fs);
        project.filedata["main.tass"] = "original";
        const write = project.updateFilePersisted("main.tass", "imported");
        project.updateFile("main.tass", "newer");
        request.resolve(response());
        await write;
        assert.strictEqual(project.getFile("main.tass"), "newer");
        await fs.flushPendingWrites();
        assert.strictEqual(calls, 2);
    });

    it("coalesces debounced edits and reports a background failure to flush", async () => {
        const realSetTimeout = global.setTimeout;
        const realClearTimeout = global.clearTimeout;
        const timers = new Map<number, () => void>();
        let nextTimer = 0;
        const bodies: any[] = [];
        global.setTimeout = ((fn: () => void) => { const id = ++nextTimer; timers.set(id, fn); return id; }) as any;
        global.clearTimeout = ((id: number) => timers.delete(id)) as any;
        try {
            global.fetch = (async (_url, init) => { bodies.push(JSON.parse(String(init.body))); return response({ error: "disk full" }, 500); }) as typeof fetch;
            const fs = new ServerWorkspaceFilesystem(snapshot());
            await fs.setFileData("main.tass", "first");
            await fs.setFileData("main.tass", "second");
            assert.strictEqual(timers.size, 1);
            Array.from(timers.values())[0]();
            await assert.rejects(fs.flushPendingWrites(), /disk full/);
            assert.deepStrictEqual(bodies.map(body => body.data), ["second"]);
            assert.strictEqual(await fs.getFileData("main.tass"), "second");
        } finally {
            global.setTimeout = realSetTimeout;
            global.clearTimeout = realClearTimeout;
        }
    });

    it("waits for other files even when one save fails", async () => {
        const slow = deferred<Response>();
        let started = 0;
        global.fetch = (async (_url, init) => {
            started++;
            const body = JSON.parse(String(init.body));
            return body.path === "slow.tass" ? slow.promise : response({ error: "disk full" }, 500);
        }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await fs.setFileData("main.tass", "bad");
        await fs.setFileData("slow.tass", "slow");
        let finished = false;
        const flush = fs.flushPendingWrites().catch(error => { finished = true; throw error; });
        await tick();
        assert.strictEqual(started, 2);
        assert.strictEqual(finished, false);
        slow.resolve(response());
        await assert.rejects(flush, /disk full/);
    });

    it("blocks later writes after an ambiguous rename failure", async () => {
        let calls = 0;
        global.fetch = (async () => { calls++; throw new Error("connection lost"); }) as typeof fetch;
        const fs = new ServerWorkspaceFilesystem(snapshot());
        await assert.rejects(fs.renameEntry("main.tass", "renamed.tass"), /connection lost/);
        assert.strictEqual(fs.hasUnsavedChanges(), true);
        await fs.setFileData("main.tass", "unsaved");
        await assert.rejects(fs.flushPendingWrites(), /connection lost/);
        await assert.rejects(fs.retryPendingWrites(), /reconcile/);
        assert.strictEqual(calls, 1);
        assert.strictEqual(await fs.getFileData("main.tass"), "unsaved");
    });
});
