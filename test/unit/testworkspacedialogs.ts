import assert from "assert";
import { describe, it } from "mocha";
import {
    createNewFileForm,
    createNewFolderForm,
    createOpenWorkspaceBrowser,
    createWorkspaceSettingsForm,
} from "../../src/ide/workspacedialogs";
import { WorkspaceSummary, parseWorkspaceId } from "../../src/common/workspaceapi";
import { getWorkspaceCategoryFilters } from "../../src/ide/presetfilter";
import { ServerWorkspaceFilesystem } from "../../src/ide/workspaceclient";

const { JSDOM } = require("jsdom");

describe("Workspace dialogs (New Workspace, Settings, New File, New Folder, Open Workspace)", function () {
    it("filters toolchains dynamically by language and builds a valid CreateWorkspaceRequest", () => {
        const dom = new JSDOM("<!doctype html>");
        const prevDoc = global.document;
        global.document = dom.window.document;
        try {
            const handle = createWorkspaceSettingsForm({
                mode: "create",
                existingCategories: ["Workspaces", "Tutorials: C"],
            });

            const nameInput = handle.element.querySelector<HTMLInputElement>("#ws-input-name")!;
            const slugInput = handle.element.querySelector<HTMLInputElement>("#ws-input-slug")!;
            const mainInput = handle.element.querySelector<HTMLInputElement>("#ws-input-main")!;
            const langSelect = handle.element.querySelector<HTMLSelectElement>("#ws-select-language")!;
            const toolSelect = handle.element.querySelector<HTMLSelectElement>("#ws-select-assembler")!;
            const symbolsInput = handle.element.querySelector<HTMLInputElement>("#ws-input-symbols")!;
            const constArea = handle.element.querySelector<HTMLTextAreaElement>("#ws-input-constants")!;
            const crunchToggle = handle.element.querySelector<HTMLInputElement>("#ws-toggle-crunch")!;

            assert.strictEqual(langSelect.value, "asm");
            assert.strictEqual(toolSelect.value, "64tass");
            assert.strictEqual(mainInput.value, "main.tass");

            // Switch language to C++ and verify Oscar64 + main.cpp auto-selection
            langSelect.value = "cpp";
            langSelect.dispatchEvent(new dom.window.Event("change"));
            assert.strictEqual(toolSelect.value, "oscar64");
            assert.strictEqual(mainInput.value, "main.cpp");

            // Switch language to Rust and verify urust + main.rs auto-selection
            langSelect.value = "rust";
            langSelect.dispatchEvent(new dom.window.Event("change"));
            assert.strictEqual(toolSelect.value, "urust");
            assert.strictEqual(mainInput.value, "main.rs");

            // Switch back to C++
            langSelect.value = "cpp";
            langSelect.dispatchEvent(new dom.window.Event("change"));
            assert.strictEqual(toolSelect.value, "oscar64");
            assert.strictEqual(mainInput.value, "main.cpp");

            // Update project name and verify slug auto-updates
            nameInput.value = "Star Raider 64";
            nameInput.dispatchEvent(new dom.window.Event("input"));
            assert.strictEqual(slugInput.value, "star-raider-64");

            symbolsInput.value = "DEBUG, PAL";
            constArea.value = "LEVEL=3\nLIVES=$05";
            crunchToggle.checked = true;
            crunchToggle.dispatchEvent(new dom.window.Event("change"));

            const res = handle.validateAndRead();
            assert.strictEqual(res.ok, true);
            if (res.ok) {
                assert.strictEqual(res.request.slug, "star-raider-64");
                assert.strictEqual(res.request.name, "Star Raider 64");
                assert.strictEqual(res.request.language, "cpp");
                assert.strictEqual(res.request.assembler, "oscar64");
                assert.strictEqual(res.request.main, "main.cpp");
                assert.deepStrictEqual(res.request.defines, ["DEBUG", "PAL", "LEVEL=3", "LIVES=$05"]);
                assert.strictEqual(res.request.crunch?.enabled, true);
                assert.strictEqual(res.request.disk?.enabled, true);
            }
        } finally {
            global.document = prevDoc;
            dom.window.close();
        }
    });

    it("builds file paths and extensions in New File and New Folder forms safely", () => {
        const dom = new JSDOM("<!doctype html>");
        const prevDoc = global.document;
        global.document = dom.window.document;
        try {
            const fileForm = createNewFileForm({
                language: "c",
                toolchain: "cc65",
                folders: ["src", "src/gfx"],
                selectedFolder: "src/gfx",
            });

            const headerBtn = fileForm.element.querySelector<HTMLButtonElement>('button[data-file-kind="header"]')!;
            headerBtn.click();
            const nameInput = fileForm.element.querySelector<HTMLInputElement>("#ws-newfile-name")!;
            assert.strictEqual(nameInput.value, "defs.h");
            nameInput.value = "sprites";
            nameInput.dispatchEvent(new dom.window.Event("input"));

            const fileRes = fileForm.validateAndRead();
            assert.strictEqual(fileRes.ok, true);
            if (fileRes.ok) {
                assert.strictEqual(fileRes.path, "src/gfx/sprites.h");
                assert.match(fileRes.content, /#ifndef SPRITES_H_/);
            }

            const folderForm = createNewFolderForm(["src"], "src");
            const folderInput = folderForm.element.querySelector<HTMLInputElement>("#ws-newfolder-name")!;
            folderInput.value = "../escape";
            assert.strictEqual(folderForm.validateAndRead().ok, false);

            folderInput.value = "audio";
            const folderRes = folderForm.validateAndRead();
            assert.strictEqual(folderRes.ok, true);
            if (folderRes.ok) {
                assert.strictEqual(folderRes.path, "src/audio");
            }
        } finally {
            global.document = prevDoc;
            dom.window.close();
        }
    });

    it("renders Open Workspace browser grouped by category and escapes untrusted names", () => {
        const dom = new JSDOM("<!doctype html>");
        const prevDoc = global.document;
        global.document = dom.window.document;
        try {
            const opened: string[] = [];
            const duplicated: string[] = [];
            const items: WorkspaceSummary[] = [
                {
                    id: "user/my-demo",
                    scope: "user",
                    slug: "my-demo",
                    name: "<img src=x onerror=alert(1)>",
                    category: "Workspaces",
                    language: "asm",
                    main: "main.tass",
                    assembler: "64tass",
                    readOnly: false,
                    hasConfig: true,
                    hasGit: true,
                    sourceCount: 2,
                    otherCount: 0,
                    displayPath: "workspaces/my-demo",
                },
                {
                    id: "examples/side-scroller",
                    scope: "examples",
                    slug: "side-scroller",
                    name: "Side-Scrolling Game",
                    category: "Examples: Games & Demos (C)",
                    language: "c",
                    main: "side_scroller.c",
                    assembler: "cc65",
                    readOnly: true,
                    hasConfig: true,
                    hasGit: false,
                    sourceCount: 9,
                    otherCount: 0,
                    displayPath: "examples/side-scroller",
                },
            ];

            const browserEl = createOpenWorkspaceBrowser(items, "user/my-demo", {
                onOpen: (id) => opened.push(id),
                onDuplicate: (ws) => duplicated.push(ws.id),
            });

            assert.strictEqual(browserEl.querySelector("img"), null, "untrusted name must render as text");
            assert.ok(browserEl.textContent?.includes("<img src=x onerror=alert(1)>"));
            assert.ok(browserEl.textContent?.includes("Workspaces (1)"));
            assert.ok(browserEl.textContent?.includes("Examples: Games & Demos (C) (1)"));

            const search = browserEl.querySelector<HTMLInputElement>("#ws-open-search")!;
            search.value = "scroller";
            search.dispatchEvent(new dom.window.Event("input"));
            assert.ok(!browserEl.textContent?.includes("Workspaces (1)"));

            browserEl.querySelector<HTMLButtonElement>(".ws-browser-dup")!.click();
            assert.deepStrictEqual(duplicated, ["examples/side-scroller"]);

            browserEl.querySelector<HTMLButtonElement>(".ws-browser-item")!.click();
            assert.deepStrictEqual(opened, ["examples/side-scroller"]);
        } finally {
            global.document = prevDoc;
            dom.window.close();
        }
    });

    it("manages ServerWorkspaceFilesystem read-only edits, binary decoding, and category filters", async () => {
        assert.deepStrictEqual(parseWorkspaceId("user/my-game"), { scope: "user", slug: "my-game" });
        assert.strictEqual(parseWorkspaceId("user/../escape"), null);
        assert.strictEqual(parseWorkspaceId("invalid/my-game"), null);

        const roEdits: string[] = [];
        const fsRo = new ServerWorkspaceFilesystem(
            {
                summary: {
                    id: "examples/lunar-lander",
                    scope: "examples",
                    slug: "lunar-lander",
                    name: "Lunar Lander",
                    category: "Examples: C++ & SDCC",
                    language: "cpp",
                    main: "lander.cpp",
                    assembler: "oscar64",
                    readOnly: true,
                    hasConfig: true,
                    hasGit: false,
                    sourceCount: 1,
                    otherCount: 1,
                    displayPath: "examples/lunar-lander",
                },
                config: {
                    name: "Lunar Lander",
                    category: "Examples: C++ & SDCC",
                    language: "cpp",
                    main: "lander.cpp",
                    assembler: "oscar64",
                    flags: [],
                    defines: [],
                    crunch: { enabled: false, mode: "sfx" },
                    disk: { enabled: true, name: "LUNAR LANDER", id: "64", tracks: 35, files: [] },
                    output: { dir: "build", prg: true, dbg: true, vs: true, d64: true },
                },
                files: [
                    { path: "lander.cpp", encoding: "utf8", data: "int main() { return 0; }\n", size: 25 },
                    { path: "landersprites.bin", encoding: "base64", data: Buffer.from([1, 2, 3, 4]).toString("base64"), size: 4 },
                ],
                folders: ["assets"],
            },
            {
                onReadOnlyEdit: (p) => roEdits.push(p),
            }
        );

        assert.deepStrictEqual(fsRo.getFolders(), ["assets"]);
        const binData = await fsRo.getFileData("landersprites.bin");
        assert.ok(binData instanceof Uint8Array);
        assert.deepStrictEqual(Array.from(binData as Uint8Array), [1, 2, 3, 4]);

        await fsRo.setFileData("lander.cpp", "int main() { return 1; }\n");
        assert.strictEqual(fsRo.modifiedInMemory, true);
        assert.deepStrictEqual(roEdits, ["lander.cpp"]);
        assert.strictEqual(await fsRo.getFileData("lander.cpp"), "int main() { return 1; }\n");

        const catFilters = getWorkspaceCategoryFilters([fsRo.summary]);
        assert.strictEqual(catFilters.length, 2);
        assert.strictEqual(catFilters[1].key, "Examples: C++ & SDCC");
    });
});
