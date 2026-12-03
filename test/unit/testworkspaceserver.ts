import assert from "assert";
import { execFileSync } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import express from "express";
import cors from "cors";
import { after, before, describe, it } from "mocha";
import { isOutputResult } from "../../src/common/workertypes";
import { getDefaultMainFilename, getStarterSourceForToolchain, WORKSPACE_TOOLCHAINS } from "../../src/common/pipeline/workspacetemplates";
import { installNodeMocks } from "../../src/tools/emutarget";
import { preload } from "../../src/tools/testlib";
import { toolRoot, toolchainProvidesTool } from "../../src/tools/toolroot";
import { TOOL_META } from "../../src/common/toolmeta";
import { builder, setupNodeEnvironment, store } from "../../src/worker/workerlib";
import { createWorkspaceRouter, WorkspaceService } from "../../src/worker/server/workspaces";
import { createC1541Router } from "../../src/worker/server/c1541";

describe("WorkspaceService & chrooted /api/workspaces REST endpoints", function () {
    let tmpDir: string;
    let examplesDir: string;
    let workspacesDir: string;
    let server: http.Server;
    let baseUrl: string;

    async function api(method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: any; headers: http.IncomingHttpHeaders }> {
        return new Promise((resolve, reject) => {
            const url = route.startsWith("/tools/") ? new URL(route, baseUrl).toString() : `${baseUrl}${route}`;
            const req = http.request(url, {
                method,
                headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
            }, (resp) => {
                const chunks: Buffer[] = [];
                resp.on("data", (chunk: Buffer) => chunks.push(chunk));
                resp.on("error", reject);
                resp.on("end", () => {
                    const text = Buffer.concat(chunks).toString("utf8");
                    try { resolve({ status: resp.statusCode || 0, data: text ? JSON.parse(text) : null, headers: resp.headers }); }
                    catch (err) { reject(err); }
                });
            });
            req.on("error", reject);
            req.end(body !== undefined ? JSON.stringify(body) : undefined);
        });
    }

    before(async () => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "c64ws-workspaces-test-"));
        examplesDir = path.join(tmpDir, "examples");
        workspacesDir = path.join(tmpDir, "workspaces");
        fs.mkdirSync(path.join(examplesDir, "hello-64tass"), { recursive: true });
        fs.writeFileSync(
            path.join(examplesDir, "hello-64tass", "c64workspace.json"),
            JSON.stringify({
                name: "Hello World (64tass)",
                category: "Tutorials: Assembly",
                language: "asm",
                main: "hello.tass",
                assembler: "64tass",
            }, null, 2),
            "utf8"
        );
        fs.writeFileSync(path.join(examplesDir, "hello-64tass", "hello.tass"), "* = $0801\n  rts\n", "utf8");

        const service = new WorkspaceService({
            examplesRoot: examplesDir,
            workspacesRoot: workspacesDir,
        });
        const app = express();
        app.use("/tools/c1541", createC1541Router());
        app.use(express.json({ limit: "4mb" }));
        app.use("/api/workspaces", createWorkspaceRouter(service));
        app.use(cors());

        await new Promise<void>((resolve) => {
            server = app.listen(0, "127.0.0.1", () => {
                const addr = server.address() as { port: number };
                baseUrl = `http://127.0.0.1:${addr.port}/api/workspaces`;
                resolve();
            });
        });
    });

    after(async () => {
        if (server) {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
        if (tmpDir) {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it("lists built-in examples with category metadata and marks them readOnly", async () => {
        const { status, data } = await api("GET", "");
        assert.strictEqual(status, 200);
        assert.strictEqual(data.workspaces.length, 1);
        assert.strictEqual(data.workspaces[0].id, "examples/hello-64tass");
        assert.strictEqual(data.workspaces[0].category, "Tutorials: Assembly");
        assert.strictEqual(data.workspaces[0].readOnly, true);
    });

    it("creates a new user workspace with c64workspace.json, .gitignore, and starter source", async () => {
        const { status, data } = await api("POST", "", {
            name: "Raster Demo",
            category: "My Demos",
            language: "asm",
            assembler: "64tass",
            main: "main.tass",
            defines: ["DEBUG", "LIVES=$05"],
            flags: ["--case-sensitive"],
            crunch: { enabled: true, mode: "sfx", target: "sys" },
            disk: { enabled: true, name: "RASTER DEMO", id: "64", tracks: 35, files: [] },
        });
        assert.strictEqual(status, 201);
        assert.strictEqual(data.summary.id, "user/raster-demo");
        assert.strictEqual(data.summary.category, "My Demos");
        assert.strictEqual(data.summary.readOnly, false);
        assert.strictEqual(data.config.crunch.enabled, true);
        assert.deepStrictEqual(data.config.defines, ["DEBUG", "LIVES=$05"]);
        assert.ok(fs.existsSync(path.join(workspacesDir, "raster-demo", "c64workspace.json")));
        assert.ok(fs.existsSync(path.join(workspacesDir, "raster-demo", ".gitignore")));
        assert.ok(fs.existsSync(path.join(workspacesDir, "raster-demo", "main.tass")));

        // Simulate a local git init in the workspace root and verify hasGit detection & .git hiding
        fs.mkdirSync(path.join(workspacesDir, "raster-demo", ".git"), { recursive: true });
        fs.writeFileSync(path.join(workspacesDir, "raster-demo", ".git", "HEAD"), "ref: refs/heads/main\n");

        const snap = await api("GET", "/user/raster-demo");
        assert.strictEqual(snap.status, 200);
        assert.strictEqual(snap.data.summary.hasGit, true);
        assert.ok(snap.data.files.some((f: any) => f.path === ".gitignore"), ".gitignore is allowed in workspace files");
        assert.ok(
            !snap.data.files.some((f: any) => f.path === ".git" || f.path.startsWith(".git/")),
            ".git internals must never leak in file list"
        );
        assert.ok(!snap.data.folders.some((f: string) => f === ".git" || f.startsWith(".git/")), ".git folder must never appear in Explorer folders");
    });

    it("supports chrooted folder creation, file creation, rename (updating main), and deletion", async () => {
        const folderRes = await api("POST", "/user/raster-demo/folder", { path: "src/irq" });
        assert.strictEqual(folderRes.status, 201);
        assert.strictEqual(folderRes.data.path, "src/irq");

        const snapWithEmpty = await api("GET", "/user/raster-demo");
        assert.ok(snapWithEmpty.data.folders.includes("src/irq"), "empty folder must be returned");

        const fileRes = await api("PUT", "/user/raster-demo/file", {
            path: "src/irq/raster.tass",
            encoding: "utf8",
            data: "; irq handler\n",
            createOnly: true,
        });
        assert.strictEqual(fileRes.status, 200);

        const inOutput = await api("PUT", "/user/raster-demo/file", {
            path: "build/notes.txt", encoding: "utf8", data: "user file", createOnly: true,
        });
        assert.strictEqual(inOutput.status, 200);
        const reopened = await api("GET", "/user/raster-demo");
        assert.ok(reopened.data.files.some((f: any) => f.path === "build/notes.txt" && f.data === "user file"));

        const dupRes = await api("PUT", "/user/raster-demo/file", {
            path: "src/irq/raster.tass",
            encoding: "utf8",
            data: "overwrite",
            createOnly: true,
        });
        assert.strictEqual(dupRes.status, 409, "createOnly must reject existing file");

        const renameMain = await api("POST", "/user/raster-demo/rename", {
            oldPath: "main.tass",
            newPath: "src/entry.tass",
        });
        assert.strictEqual(renameMain.status, 200);
        assert.strictEqual(renameMain.data.updatedMain, "src/entry.tass");

        const afterRename = await api("GET", "/user/raster-demo");
        assert.strictEqual(afterRename.data.config.main, "src/entry.tass");

        const delFile = await api("DELETE", "/user/raster-demo/entry?path=" + encodeURIComponent("src/irq/raster.tass"));
        assert.strictEqual(delFile.status, 200);
    });

    it("blocks path traversal, .git tampering, symlink escapes, and writes to built-in examples", async () => {
        const traversal = await api("PUT", "/user/raster-demo/file", {
            path: "../escape.txt",
            data: "nope",
        });
        assert.strictEqual(traversal.status, 400);

        const gitWrite = await api("PUT", "/user/raster-demo/file", {
            path: ".git/config",
            data: "nope",
        });
        assert.strictEqual(gitWrite.status, 403);

        const roWrite = await api("PUT", "/examples/hello-64tass/file", {
            path: "hello.tass",
            data: "hacked",
        });
        assert.strictEqual(roWrite.status, 403);

        const roDelete = await api("DELETE", "/examples/hello-64tass");
        assert.strictEqual(roDelete.status, 403);

        // Symlink inside workspace pointing outside chroot must be blocked
        const outsideSecret = path.join(tmpDir, "outside.txt");
        fs.writeFileSync(outsideSecret, "secret", "utf8");
        const symlinkPath = path.join(workspacesDir, "raster-demo", "evil-link.txt");
        fs.symlinkSync(outsideSecret, symlinkPath);
        const symWrite = await api("PUT", "/user/raster-demo/file", {
            path: "evil-link.txt",
            data: "overwrite",
        });
        assert.strictEqual(symWrite.status, 403);
        fs.unlinkSync(symlinkPath);
    });

    it("enforces same-origin browser requests and rejects hostile Host headers", async () => {
        const origin = new URL(baseUrl).origin;
        assert.strictEqual((await api("GET", "", undefined, { Origin: origin })).status, 200);
        for (const headers of [
            { Origin: "http://attacker.example" },
            { Origin: "null" },
            { Origin: `${origin}.attacker.example` },
            { "Sec-Fetch-Site": "cross-site" },
            { Host: "attacker.example" },
            { Host: "localhost:8000@attacker.example" },
        ]) {
            assert.strictEqual((await api("GET", "", undefined, headers)).status, 403);
            assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "bad.txt", data: "bad" }, headers)).status, 403);
        }
        assert.ok(!fs.existsSync(path.join(workspacesDir, "raster-demo", "bad.txt")));
        const preflight = await api("OPTIONS", "/user/raster-demo/file", undefined, { Origin: "http://attacker.example", "Access-Control-Request-Method": "PUT" });
        assert.strictEqual(preflight.status, 403);
        assert.strictEqual(preflight.headers["access-control-allow-origin"], undefined);
        assert.strictEqual((await api("GET", "", undefined, { Host: "localhost:8000", Origin: "http://localhost:8000", "Sec-Fetch-Site": "same-origin" })).status, 200);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "bad.txt", data: "bad" }, { "Sec-Fetch-Site": "same-origin" })).status, 403);
        const previous = process.env.C64WS_ALLOWED_ORIGINS;
        process.env.C64WS_ALLOWED_ORIGINS = "https://ide.example";
        try {
            assert.strictEqual((await api("GET", "", undefined, { Host: "ide.example", Origin: "https://ide.example" })).status, 200);
            assert.strictEqual((await api("GET", "", undefined, { Host: "ide.example", Origin: "http://ide.example" })).status, 403);
        } finally {
            if (previous === undefined) delete process.env.C64WS_ALLOWED_ORIGINS;
            else process.env.C64WS_ALLOWED_ORIGINS = previous;
        }
    });

    it("preserves the c1541 diagnostic route", async () => {
        const response = await api("POST", "/tools/c1541", {});
        assert.strictEqual(response.status, 400);
        assert.strictEqual(response.data.errorCode, "invalid_input");
    });

    it("protects nested git metadata and refuses operations through symlink ancestors or dangling links", async () => {
        const ws = path.join(workspacesDir, "raster-demo");
        const outside = path.join(tmpDir, "outside-dir");
        fs.mkdirSync(path.join(outside, "nested"), { recursive: true });
        fs.writeFileSync(path.join(outside, "nested", "secret"), "private");
        fs.symlinkSync(outside, path.join(ws, "link"));
        fs.symlinkSync(path.join(tmpDir, "missing-target"), path.join(ws, "dangling"));
        fs.mkdirSync(path.join(ws, "nested", ".git"), { recursive: true });
        fs.writeFileSync(path.join(ws, "nested", ".git", "config"), "secret");
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "link/nested/secret", data: "bad" })).status, 403);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "dangling", data: "bad" })).status, 403);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "nested/.git/config", data: "bad" })).status, 403);
        assert.strictEqual((await api("POST", "/user/raster-demo/rename", { oldPath: "nested", newPath: "moved-nested" })).status, 403);
        assert.strictEqual((await api("DELETE", "/user/raster-demo/entry?path=nested")).status, 403);
        const snap = await api("GET", "/user/raster-demo");
        assert.ok(!snap.data.files.some((f: any) => f.path.includes(".git/")));
        assert.strictEqual(fs.readFileSync(path.join(outside, "nested", "secret"), "utf8"), "private");
    });

    it("rejects unsafe configuration links, lossy paths and malformed request data", async () => {
        const ws = path.join(workspacesDir, "raster-demo");
        assert.strictEqual((await api("POST", "", { name: {}, slug: "bad-name" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "src/", data: "bad" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "src/\ud800", data: "bad" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "src/file", encoding: "other", data: "bad" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/file", { path: "src/file", encoding: "base64", data: "AB==" })).status, 400);
        assert.strictEqual((await api("POST", "", { name: "bad", slug: "bad-main", main: ".gitignore" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/config", { main: "../escape" })).status, 400);
        assert.strictEqual((await api("PUT", "/user/raster-demo/config", { main: "src/entry.tass", output: { dir: "nested/.git" } })).status, 403);
        assert.strictEqual((await api("PUT", "/user/raster-demo/config", { main: "src/entry.tass", disk: { enabled: "false" } })).status, 400);
        assert.ok(!fs.existsSync(path.join(workspacesDir, "bad-main")));
        const cfg = path.join(ws, "c64workspace.json");
        const saved = fs.readFileSync(cfg);
        fs.unlinkSync(cfg);
        const outside = path.join(tmpDir, "outside-config");
        fs.writeFileSync(outside, "unchanged");
        fs.symlinkSync(outside, cfg);
        try {
            assert.strictEqual((await api("PUT", "/user/raster-demo/config", { main: "src/entry.tass" })).status, 403);
            assert.strictEqual((await api("POST", "/user/raster-demo/rename", { oldPath: "src/entry.tass", newPath: "src/moved.tass" })).status, 403);
            assert.strictEqual(fs.readFileSync(outside, "utf8"), "unchanged");
            assert.ok(fs.existsSync(path.join(ws, "src", "entry.tass")));
        } finally {
            fs.unlinkSync(cfg);
            fs.writeFileSync(cfg, saved);
        }
    });

    it("keeps private workspace files out of the static server and forwards browser security headers", () => {
        const source = `
import io, os, sys
from unittest.mock import patch
sys.path.insert(0, os.path.join(os.getcwd(), 'scripts'))
from serveit import MyHTTPRequestHandler
root = sys.argv[1]
os.environ['C64WS_APP_ROOT'] = root
private = os.path.join(root, 'workspaces')
os.makedirs(os.path.join(private, 'demo'), exist_ok=True)
open(os.path.join(private, 'demo', 'secret.txt'), 'w').write('secret')
os.symlink(os.path.join(private, 'demo'), os.path.join(root, 'alias'))
handler = object.__new__(MyHTTPRequestHandler)
handler.directory = root
errors = []
handler.send_error = lambda code, *args: errors.append(code)
with patch('http.server.SimpleHTTPRequestHandler.send_head', return_value='public'):
    for request in ['/workspaces/demo/secret.txt', '/workspaces', '/%77orkspaces/demo/secret.txt', '/alias/secret.txt', '/a/.git/config']:
        handler.path = request
        assert handler.send_head() is None, request
        assert errors.pop() == 404
    handler.path = '/public.txt'
    assert handler.send_head() == 'public'
handler.path = '/api/workspaces'
handler.headers = {'Host': 'localhost:8000', 'Origin': 'http://localhost:8000', 'Sec-Fetch-Site': 'same-origin'}
handler.rfile = io.BytesIO()
handler.wfile = io.BytesIO()
handler.send_response = lambda status: None
handler.send_header = lambda *args: None
handler.end_headers = lambda: None
class Response:
    status = 200
    headers = {'Content-Type': 'application/json'}
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def read(self): return b'{}'
def open_url(req, timeout):
    assert req.get_header('Host') == 'localhost:8000'
    assert req.get_header('Origin') == 'http://localhost:8000'
    assert req.get_header('Sec-fetch-site') == 'same-origin'
    return Response()
with patch('urllib.request.urlopen', open_url): handler._proxy_to_backend('GET')
`;
        const root = path.join(tmpDir, "static-test");
        fs.mkdirSync(root);
        execFileSync("python3", ["-c", source, root], { cwd: process.cwd(), stdio: "pipe" });
    });

    it("duplicates a read-only example into a writable user workspace and deletes workspaces cleanly", async () => {
        const dup = await api("POST", "", {
            name: "My 64tass Copy",
            duplicateFrom: "examples/hello-64tass",
        });
        assert.strictEqual(dup.status, 201);
        assert.strictEqual(dup.data.summary.id, "user/my-64tass-copy");
        assert.strictEqual(dup.data.summary.readOnly, false);
        assert.strictEqual(dup.data.summary.category, "Workspaces");
        assert.ok(dup.data.files.some((f: any) => f.path === "hello.tass"));

        const del = await api("DELETE", "/user/my-64tass-copy");
        assert.strictEqual(del.status, 200);
        assert.ok(!fs.existsSync(path.join(workspacesDir, "my-64tass-copy")));
    });

    it("compiles starter templates for every local C64 toolchain into valid PRG and D64 artifacts", async function () {
        this.timeout(120000);
        setupNodeEnvironment();
        installNodeMocks(toolRoot());

        for (const tc of WORKSPACE_TOOLCHAINS) {
            if (tc.remote) continue;
            // toolchains whose binary is built outside the repo and not
            // present here (e.g. urust without src/worker/wasm/urust.wasm)
            // are not "local": skip them instead of failing the whole run
            if (!toolchainProvidesTool(tc.id, TOOL_META[tc.id]?.wasmModule)) {
                console.log(`    [skip] ${tc.id}: wasm binary not present in this checkout`);
                continue;
            }
            for (const lang of tc.languages) {
                store.reset();
                const mainFile = getDefaultMainFilename(lang, tc.id, "main");
                const code = getStarterSourceForToolchain(tc.id, lang, "Starter Test");
                const wsJson = JSON.stringify({
                    name: "Starter Test",
                    category: "Workspaces",
                    language: lang,
                    main: mainFile,
                    assembler: tc.id,
                    disk: { enabled: true, name: "STARTER TEST", id: "64", tracks: 35, files: [] },
                });
                await preload(tc.id, "c64");
                const res = await builder.handleMessage({
                    updates: [
                        { path: mainFile, data: code },
                        { path: "c64workspace.json", data: wsJson },
                    ],
                    buildsteps: [
                        {
                            path: mainFile,
                            files: [mainFile, "c64workspace.json"],
                            platform: "c64",
                            tool: tc.id,
                            mainfile: true,
                        },
                    ],
                });
                assert.ok(
                    res && isOutputResult(res),
                    `Starter template for ${tc.id} (${lang}) failed: ${JSON.stringify((res as any)?.errors)}`
                );
                assert.ok(res.artifacts && res.artifacts.entries.some((e) => e.format === "prg"), `${tc.id} missing .prg`);
                assert.ok(res.artifacts && res.artifacts.entries.some((e) => e.format === "d64"), `${tc.id} missing .d64`);
            }
        }
    });

    it("loads all 51 system workspaces in examples/ with valid Tutorials and Examples categories", () => {
        const realService = new WorkspaceService({
            examplesRoot: path.resolve("examples"),
            workspacesRoot: workspacesDir,
        });
        const all = realService.listWorkspaces().filter((w) => w.scope === "examples");
        assert.strictEqual(all.length, 51);
        assert.ok(all.some((w) => w.category === "Tutorials: C" && w.slug === "hello-c"));
        assert.ok(all.some((w) => w.category === "Tutorials: Assembly" && w.slug === "hello-64tass"));
        assert.ok(all.some((w) => w.category === "Examples: Games & Demos (C)" && w.slug === "side-scroller"));
        assert.ok(all.some((w) => w.category === "Examples: C++ & SDCC" && w.slug === "lunar-lander"));

        const scroller = realService.getWorkspace("examples", "side-scroller");
        assert.strictEqual(scroller.config.main, "side_scroller.c");
        assert.ok(scroller.files.some((f) => f.path === "common.h"));
        assert.ok(scroller.files.some((f) => f.path === "rasterirq.s"));

        const lander = realService.getWorkspace("examples", "lunar-lander");
        const bin = lander.files.find((f) => f.path === "landersprites.bin");
        assert.ok(bin && bin.encoding === "base64" && bin.size > 0);
    });
});
