import {
    C64WorkspaceConfig,
    DEFAULT_USER_WORKSPACE_CATEGORY,
    inferWorkspaceLanguage,
    SupportedAssemblerId,
    validateWorkspaceConfig,
    WorkspaceLanguage,
} from "../common/pipeline/workspaceconfig";
import {
    getDefaultMainFilename,
    getToolchainsForLanguage,
    NEW_FILE_KIND_OPTIONS,
    slugifyWorkspaceName,
    WORKSPACE_LANGUAGES,
    WorkspaceNewFileKind,
} from "../common/pipeline/workspacetemplates";
import { CreateWorkspaceRequest, WorkspaceSummary } from "../common/workspaceapi";

export interface WorkspaceSettingsModalOptions {
    mode: "create" | "edit";
    initialConfig?: Partial<C64WorkspaceConfig>;
    summary?: WorkspaceSummary;
    existingCategories?: string[];
    availableSourceFiles?: string[];
    onEditRawJson?: () => void;
}

export interface WorkspaceSettingsFormHandle {
    element: HTMLElement;
    focusFirst(): void;
    validateAndRead(): { ok: true; request: CreateWorkspaceRequest } | { ok: false; error: string };
}

function parseDefinesInput(symbolsRaw: string, constantsRaw: string): string[] {
    const out: string[] = [];
    for (const tok of symbolsRaw.split(/[,\n\r]+/)) {
        const t = tok.trim();
        if (t) out.push(t);
    }
    for (const line of constantsRaw.split(/[\n\r]+/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(";") || trimmed.startsWith("#") || trimmed.startsWith("//")) continue;
        out.push(trimmed);
    }
    return out;
}

function splitDefinesForDisplay(defines: string[]): { symbols: string; constants: string } {
    const symbols: string[] = [];
    const constants: string[] = [];
    for (const d of defines || []) {
        if (d.includes("=")) constants.push(d);
        else symbols.push(d);
    }
    return {
        symbols: symbols.join(", "),
        constants: constants.join("\n"),
    };
}

function parseFlagsInput(raw: string): string[] {
    return raw
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

function makeSectionHeader(title: string): HTMLElement {
    const h = document.createElement("div");
    h.className = "ws-modal-section-title";
    h.textContent = title;
    return h;
}

function makeField(labelText: string, inputEl: HTMLElement, hintText?: string): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "ws-field";
    const lbl = document.createElement("label");
    lbl.className = "ws-field-label";
    if (inputEl.id) lbl.htmlFor = inputEl.id;
    lbl.textContent = labelText;
    wrap.append(lbl, inputEl);
    if (hintText) {
        const hint = document.createElement("div");
        hint.className = "ws-field-hint";
        hint.textContent = hintText;
        wrap.appendChild(hint);
    }
    return wrap;
}

function makeToggleRow(id: string, labelText: string, initialChecked: boolean): {
    row: HTMLElement;
    checkbox: HTMLInputElement;
} {
    const row = document.createElement("label");
    row.className = "ws-toggle-row";
    row.htmlFor = id;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = id;
    checkbox.className = "ws-toggle-input";
    checkbox.checked = initialChecked;

    const track = document.createElement("span");
    track.className = "ws-toggle-track";
    track.setAttribute("aria-hidden", "true");
    const thumb = document.createElement("span");
    thumb.className = "ws-toggle-thumb";
    track.appendChild(thumb);

    const text = document.createElement("span");
    text.className = "ws-toggle-label";
    text.textContent = labelText;

    row.append(checkbox, track, text);
    return { row, checkbox };
}

export function createWorkspaceSettingsForm(options: WorkspaceSettingsModalOptions): WorkspaceSettingsFormHandle {
    const isCreate = options.mode === "create";
    const init = options.initialConfig || {};
    const summary = options.summary;

    const initLang: WorkspaceLanguage =
        init.language || inferWorkspaceLanguage(init.assembler, init.main) || "asm";
    const initialTools = getToolchainsForLanguage(initLang);
    const initAssembler: SupportedAssemblerId =
        init.assembler && initialTools.some((t) => t.id === init.assembler)
            ? init.assembler
            : initialTools[0]?.id || "64tass";

    const initName = init.name || (isCreate ? "NewProject" : summary?.name || "Workspace");
    const initSlug = summary?.slug || slugifyWorkspaceName(initName);
    const initMain = init.main || getDefaultMainFilename(initLang, initAssembler, "main");
    const initCategory = init.category || DEFAULT_USER_WORKSPACE_CATEGORY;

    const root = document.createElement("div");
    root.className = "ws-settings-form";

    const errorBanner = document.createElement("div");
    errorBanner.className = "ws-form-error";
    errorBanner.setAttribute("role", "alert");
    errorBanner.hidden = true;
    root.appendChild(errorBanner);

    // ── Section 1: WORKSPACE / PROJECT ──
    const secProject = document.createElement("section");
    secProject.className = "ws-modal-section";
    secProject.appendChild(makeSectionHeader("Project & Workspace"));

    const gridTop = document.createElement("div");
    gridTop.className = "ws-grid-2";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.id = "ws-input-name";
    nameInput.value = initName;
    nameInput.placeholder = "NewProject";
    nameInput.autocomplete = "off";

    const mainInput = document.createElement("input");
    mainInput.type = "text";
    mainInput.id = "ws-input-main";
    mainInput.value = initMain;
    mainInput.placeholder = "main.tass";
    mainInput.autocomplete = "off";
    let mainManuallyEdited = !isCreate;
    mainInput.addEventListener("input", () => {
        mainManuallyEdited = true;
    });

    if (!isCreate && options.availableSourceFiles && options.availableSourceFiles.length > 0) {
        const dlId = "ws-main-files-datalist";
        mainInput.setAttribute("list", dlId);
        const dl = document.createElement("datalist");
        dl.id = dlId;
        for (const sf of options.availableSourceFiles) {
            const opt = document.createElement("option");
            opt.value = sf;
            dl.appendChild(opt);
        }
        secProject.appendChild(dl);
    }

    gridTop.append(
        makeField("Name", nameInput),
        makeField("Startup file", mainInput)
    );
    secProject.appendChild(gridTop);

    const gridMeta = document.createElement("div");
    gridMeta.className = "ws-grid-2";

    const categoryInput = document.createElement("input");
    categoryInput.type = "text";
    categoryInput.id = "ws-input-category";
    categoryInput.value = initCategory;
    categoryInput.placeholder = DEFAULT_USER_WORKSPACE_CATEGORY;
    const catListId = "ws-categories-datalist";
    categoryInput.setAttribute("list", catListId);
    const catDatalist = document.createElement("datalist");
    catDatalist.id = catListId;
    const catSuggestions = Array.from(
        new Set([DEFAULT_USER_WORKSPACE_CATEGORY, "Games", "Demos", "Experiments", ...(options.existingCategories || [])])
    );
    for (const cat of catSuggestions) {
        const opt = document.createElement("option");
        opt.value = cat;
        catDatalist.appendChild(opt);
    }
    secProject.appendChild(catDatalist);

    const slugInput = document.createElement("input");
    slugInput.type = "text";
    slugInput.id = "ws-input-slug";
    slugInput.value = initSlug;
    slugInput.placeholder = "new-project";
    slugInput.autocomplete = "off";
    let slugManuallyEdited = !isCreate;
    slugInput.addEventListener("input", () => {
        slugManuallyEdited = true;
        syncManifestPreview();
    });

    if (isCreate) {
        gridMeta.append(
            makeField("Category", categoryInput, "Group shown in the top workspace selector"),
            makeField("Folder name", slugInput)
        );
    } else {
        gridMeta.appendChild(makeField("Category", categoryInput, "Group shown in the top workspace selector"));
        const filesSummaryWrap = document.createElement("div");
        filesSummaryWrap.className = "ws-field";
        const filesLbl = document.createElement("div");
        filesLbl.className = "ws-field-label";
        filesLbl.textContent = "Workspace files";
        const filesVal = document.createElement("div");
        filesVal.className = "ws-readonly-stat";
        const srcCount = summary?.sourceCount ?? 1;
        const otherCount = summary?.otherCount ?? 0;
        const totalCount = srcCount + otherCount;
        filesVal.textContent = `${totalCount} ${totalCount === 1 ? "file" : "files"}: ${srcCount} source, ${otherCount} other${summary?.hasGit ? " · Git repo" : ""}`;
        filesSummaryWrap.append(filesLbl, filesVal);
        gridMeta.appendChild(filesSummaryWrap);
    }
    secProject.appendChild(gridMeta);

    const pathRow = document.createElement("div");
    pathRow.className = "ws-manifest-row";
    const pathInfo = document.createElement("div");
    const pathLabel = document.createElement("div");
    pathLabel.className = "ws-field-label";
    pathLabel.textContent = "Workspace manifest";
    const pathValue = document.createElement("div");
    pathValue.className = "ws-readonly-path";
    pathInfo.append(pathLabel, pathValue);
    pathRow.appendChild(pathInfo);

    if (!isCreate && options.onEditRawJson) {
        const rawBtn = document.createElement("button");
        rawBtn.type = "button";
        rawBtn.className = "btn btn-default btn-xs ws-raw-json-btn";
        rawBtn.textContent = "Open c64workspace.json";
        rawBtn.addEventListener("click", () => options.onEditRawJson?.());
        pathRow.appendChild(rawBtn);
    }
    secProject.appendChild(pathRow);

    function syncManifestPreview() {
        const curSlug = isCreate
            ? (slugInput.value.trim() || slugifyWorkspaceName(nameInput.value))
            : (summary?.slug || initSlug);
        const prefix = summary?.scope === "examples" ? "examples" : "workspaces";
        pathValue.textContent = `${prefix}/${curSlug}/c64workspace.json`;
    }
    nameInput.addEventListener("input", () => {
        if (isCreate && !slugManuallyEdited) {
            slugInput.value = slugifyWorkspaceName(nameInput.value);
        }
        if (isCreate) {
            const cleanedDisk = nameInput.value.trim().toUpperCase().slice(0, 16);
            if (!diskNameEdited && cleanedDisk) {
                diskNameInput.value = cleanedDisk;
            }
        }
        syncManifestPreview();
    });
    syncManifestPreview();
    root.appendChild(secProject);

    // ── Section 2: LANGUAGE & TOOLCHAIN ──
    const secTool = document.createElement("section");
    secTool.className = "ws-modal-section";
    secTool.appendChild(makeSectionHeader("Language & Toolchain"));

    const gridTool = document.createElement("div");
    gridTool.className = "ws-grid-2";

    const langSelect = document.createElement("select");
    langSelect.id = "ws-select-language";
    for (const lang of WORKSPACE_LANGUAGES) {
        const opt = document.createElement("option");
        opt.value = lang.id;
        opt.textContent = lang.label;
        if (lang.id === initLang) opt.selected = true;
        langSelect.appendChild(opt);
    }

    const toolSelect = document.createElement("select");
    toolSelect.id = "ws-select-assembler";

    function populateToolchains(selectedLang: WorkspaceLanguage, preferredTool?: SupportedAssemblerId) {
        toolSelect.replaceChildren();
        const list = getToolchainsForLanguage(selectedLang);
        const chosen = list.find((t) => t.id === preferredTool) || list[0];
        for (const item of list) {
            const opt = document.createElement("option");
            opt.value = item.id;
            opt.textContent = item.label;
            if (chosen && item.id === chosen.id) opt.selected = true;
            toolSelect.appendChild(opt);
        }
        if (!mainManuallyEdited && chosen) {
            const currentStem = mainInput.value.trim().replace(/\.[^./\\]+$/, "") || "main";
            mainInput.value = getDefaultMainFilename(selectedLang, chosen.id, currentStem);
        }
    }
    populateToolchains(initLang, initAssembler);

    langSelect.addEventListener("change", () => {
        const nextLang = langSelect.value as WorkspaceLanguage;
        const langMeta = WORKSPACE_LANGUAGES.find((l) => l.id === nextLang);
        populateToolchains(nextLang, langMeta?.defaultToolchain);
    });

    toolSelect.addEventListener("change", () => {
        if (!mainManuallyEdited) {
            const curLang = langSelect.value as WorkspaceLanguage;
            const curTool = toolSelect.value as SupportedAssemblerId;
            const currentStem = mainInput.value.trim().replace(/\.[^./\\]+$/, "") || "main";
            mainInput.value = getDefaultMainFilename(curLang, curTool, currentStem);
        }
    });

    gridTool.append(
        makeField("Language", langSelect),
        makeField("Compiler / Assembler", toolSelect)
    );
    secTool.appendChild(gridTool);

    const { symbols: initSymbols, constants: initConstants } = splitDefinesForDisplay(init.defines || []);

    const symbolsInput = document.createElement("input");
    symbolsInput.type = "text";
    symbolsInput.id = "ws-input-symbols";
    symbolsInput.value = initSymbols;
    symbolsInput.placeholder = "DEBUG, PAL";

    const constantsArea = document.createElement("textarea");
    constantsArea.id = "ws-input-constants";
    constantsArea.rows = 2;
    constantsArea.value = initConstants;
    constantsArea.placeholder = "LEVEL=3\nLIVES=$05";

    const flagsInput = document.createElement("input");
    flagsInput.type = "text";
    flagsInput.id = "ws-input-flags";
    flagsInput.value = (init.flags || []).join(" ");
    flagsInput.placeholder = "--case-sensitive -Wall";

    secTool.append(
        makeField("Symbols (.define / -D)", symbolsInput),
        makeField(
            "Constants (NAME=value)",
            constantsArea,
            "One NAME=value per line, evaluated before compiling the startup source."
        ),
        makeField("Extra compiler / assembler flags", flagsInput)
    );
    root.appendChild(secTool);

    // ── Section 3: EXOMIZER (CRUNCH) ──
    const secCrunch = document.createElement("section");
    secCrunch.className = "ws-modal-section";
    secCrunch.appendChild(makeSectionHeader("Exomizer Crunch"));

    const crunchToggle = makeToggleRow(
        "ws-toggle-crunch",
        "Compress compiled program with Exomizer",
        Boolean(init.crunch?.enabled)
    );
    secCrunch.appendChild(crunchToggle.row);

    const crunchDetails = document.createElement("div");
    crunchDetails.className = "ws-grid-2 ws-suboptions";
    crunchDetails.hidden = !crunchToggle.checkbox.checked;

    const crunchModeSelect = document.createElement("select");
    crunchModeSelect.id = "ws-select-crunch-mode";
    for (const m of [
        { value: "sfx", label: "SFX (Self-extracting C64 PRG)" },
        { value: "mem", label: "MEM (Compressed memory block)" },
    ]) {
        const opt = document.createElement("option");
        opt.value = m.value;
        opt.textContent = m.label;
        if ((init.crunch?.mode || "sfx") === m.value) opt.selected = true;
        crunchModeSelect.appendChild(opt);
    }

    const crunchTargetInput = document.createElement("input");
    crunchTargetInput.type = "text";
    crunchTargetInput.id = "ws-input-crunch-target";
    const initTarget = init.crunch?.target;
    crunchTargetInput.value =
        typeof initTarget === "number"
            ? "$" + initTarget.toString(16).padStart(4, "0")
            : initTarget || "sys";
    crunchTargetInput.placeholder = "sys, basic, or $080d";

    crunchDetails.append(
        makeField("Crunch mode", crunchModeSelect),
        makeField("SFX jump target", crunchTargetInput, "Use 'sys' to auto-read the $0801 BASIC stub")
    );
    secCrunch.appendChild(crunchDetails);

    crunchToggle.checkbox.addEventListener("change", () => {
        crunchDetails.hidden = !crunchToggle.checkbox.checked;
    });
    root.appendChild(secCrunch);

    // ── Section 4: DISK 1541 & OUTPUT ARTIFACTS ──
    const secOutput = document.createElement("section");
    secOutput.className = "ws-modal-section";
    secOutput.appendChild(makeSectionHeader("1541 Disk & Build Outputs"));

    const diskEnabledInit = init.disk?.enabled !== undefined ? Boolean(init.disk.enabled) : true;
    const diskToggle = makeToggleRow(
        "ws-toggle-disk",
        "Generate Commodore 1541 floppy image (.d64)",
        diskEnabledInit
    );
    secOutput.appendChild(diskToggle.row);

    const diskDetails = document.createElement("div");
    diskDetails.className = "ws-grid-3 ws-suboptions";
    diskDetails.hidden = !diskToggle.checkbox.checked;

    const diskNameInput = document.createElement("input");
    diskNameInput.type = "text";
    diskNameInput.id = "ws-input-disk-name";
    diskNameInput.maxLength = 16;
    diskNameInput.value = init.disk?.name || initName.toUpperCase().slice(0, 16) || "C64 WORKSHOP";
    let diskNameEdited = !isCreate;
    diskNameInput.addEventListener("input", () => {
        diskNameEdited = true;
    });

    const diskIdInput = document.createElement("input");
    diskIdInput.type = "text";
    diskIdInput.id = "ws-input-disk-id";
    diskIdInput.maxLength = 2;
    diskIdInput.value = init.disk?.id || "64";

    const diskTracksSelect = document.createElement("select");
    diskTracksSelect.id = "ws-select-disk-tracks";
    for (const trk of [35, 40]) {
        const opt = document.createElement("option");
        opt.value = String(trk);
        opt.textContent = trk === 40 ? "40 tracks (35 usable)" : "35 tracks";
        if ((init.disk?.tracks || 35) === trk) opt.selected = true;
        diskTracksSelect.appendChild(opt);
    }

    diskDetails.append(
        makeField("Disk header (16 chars)", diskNameInput),
        makeField("Disk ID", diskIdInput),
        makeField("Geometry", diskTracksSelect, "The builder currently allocates files only on tracks 1–35.")
    );
    secOutput.appendChild(diskDetails);

    diskToggle.checkbox.addEventListener("change", () => {
        diskDetails.hidden = !diskToggle.checkbox.checked;
    });

    const outRow = document.createElement("div");
    outRow.className = "ws-grid-2 ws-output-row";

    const outDirInput = document.createElement("input");
    outDirInput.type = "text";
    outDirInput.id = "ws-input-outdir";
    outDirInput.value = init.output?.dir || "build";
    outDirInput.placeholder = "build";

    const checksWrap = document.createElement("div");
    checksWrap.className = "ws-field";
    const checksLbl = document.createElement("div");
    checksLbl.className = "ws-field-label";
    checksLbl.textContent = "Generated artifacts";
    const checksList = document.createElement("div");
    checksList.className = "ws-inline-checks";

    function makeInlineCheck(id: string, text: string, checked: boolean): HTMLInputElement {
        const lbl = document.createElement("label");
        lbl.className = "ws-check-pill";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.id = id;
        cb.checked = checked;
        const span = document.createElement("span");
        span.textContent = text;
        lbl.append(cb, span);
        checksList.appendChild(lbl);
        return cb;
    }

    const prgCheck = makeInlineCheck("ws-out-prg", ".prg", init.output?.prg !== false);
    const dbgCheck = makeInlineCheck("ws-out-dbg", ".dbg (XML)", init.output?.dbg !== false);
    const vsCheck = makeInlineCheck("ws-out-vs", ".vs (VICE)", init.output?.vs !== false);

    checksWrap.append(checksLbl, checksList);
    outRow.append(makeField("Output folder", outDirInput), checksWrap);
    secOutput.appendChild(outRow);

    root.appendChild(secOutput);

    return {
        element: root,
        focusFirst() {
            nameInput.focus();
            if (isCreate) nameInput.select();
        },
        validateAndRead() {
            errorBanner.hidden = true;
            const name = nameInput.value.trim();
            if (!name) {
                errorBanner.textContent = "Enter a workspace name.";
                errorBanner.hidden = false;
                nameInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            const slug = isCreate ? slugInput.value.trim() : summary?.slug;
            if (isCreate && (!slug || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(slug))) {
                errorBanner.textContent = "Folder name must use letters, digits, hyphens, underscores, or dots.";
                errorBanner.hidden = false;
                slugInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            const main = mainInput.value.trim();
            if (!main || main.includes("..") || main.startsWith("/") || /\s/.test(main)) {
                errorBanner.textContent = "Startup file must be a valid relative filename without spaces.";
                errorBanner.hidden = false;
                mainInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }

            const language = langSelect.value as WorkspaceLanguage;
            const assembler = toolSelect.value as SupportedAssemblerId;
            const category = categoryInput.value.trim() || DEFAULT_USER_WORKSPACE_CATEGORY;
            const defines = parseDefinesInput(symbolsInput.value, constantsArea.value);
            const flags = parseFlagsInput(flagsInput.value);
            const crunchEnabled = crunchToggle.checkbox.checked;
            const crunchMode = crunchModeSelect.value as "sfx" | "mem";
            const rawTarget = crunchTargetInput.value.trim();
            const diskEnabled = diskToggle.checkbox.checked;

            const candidate: Record<string, any> = {
                name,
                category,
                language,
                main,
                assembler,
                flags,
                defines,
                crunch: {
                    enabled: crunchEnabled,
                    mode: crunchMode,
                    ...(rawTarget ? { target: rawTarget } : {}),
                    ...(init.crunch?.flags?.length ? { flags: init.crunch.flags } : {}),
                },
                disk: {
                    enabled: diskEnabled,
                    name: (diskNameInput.value.trim() || name).toUpperCase().slice(0, 16),
                    id: (diskIdInput.value.trim() || "64").toUpperCase().slice(0, 2),
                    tracks: Number(diskTracksSelect.value) === 40 ? 40 : 35,
                    prgName: init.disk?.prgName,
                    files: init.disk?.files || [],
                },
                output: {
                    dir: outDirInput.value.trim() || "build",
                    basename: init.output?.basename,
                    prg: prgCheck.checked,
                    dbg: dbgCheck.checked,
                    vs: vsCheck.checked,
                    d64: diskEnabled,
                },
            };

            const check = validateWorkspaceConfig(candidate);
            if (!check.valid) {
                const errText = (check as { valid: false; error: string }).error;
                errorBanner.textContent = errText;
                errorBanner.hidden = false;
                return { ok: false, error: errText };
            }

            return {
                ok: true,
                request: {
                    ...(isCreate ? { slug } : {}),
                    name: check.value.name || name,
                    category: check.value.category || category,
                    language: check.value.language || language,
                    main: check.value.main || main,
                    assembler: check.value.assembler || assembler,
                    flags: check.value.flags,
                    defines: check.value.defines,
                    crunch: check.value.crunch,
                    disk: check.value.disk,
                    output: check.value.output,
                },
            };
        },
    };
}

export interface NewFileModalOptions {
    language: WorkspaceLanguage;
    toolchain: SupportedAssemblerId;
    folders: string[];
    selectedFolder?: string;
}

export interface NewFileFormHandle {
    element: HTMLElement;
    focusFirst(): void;
    validateAndRead():
        | { ok: true; path: string; content: string; kind: WorkspaceNewFileKind }
        | { ok: false; error: string };
}

export function createNewFileForm(options: NewFileModalOptions): NewFileFormHandle {
    const root = document.createElement("div");
    root.className = "ws-compact-form";

    const errorBanner = document.createElement("div");
    errorBanner.className = "ws-form-error";
    errorBanner.setAttribute("role", "alert");
    errorBanner.hidden = true;
    root.appendChild(errorBanner);

    let activeKind: WorkspaceNewFileKind = "source";
    const typeWrap = document.createElement("div");
    typeWrap.className = "ws-field";
    const typeLbl = document.createElement("div");
    typeLbl.className = "ws-field-label";
    typeLbl.textContent = "File type";
    const typeGrid = document.createElement("div");
    typeGrid.className = "ws-filetype-grid";
    typeGrid.setAttribute("role", "radiogroup");
    typeGrid.setAttribute("aria-label", "File type");

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.id = "ws-newfile-name";
    nameInput.autocomplete = "off";
    let customNameTyped = false;

    const kindButtons = new Map<WorkspaceNewFileKind, HTMLButtonElement>();

    function applyKindSelection(kind: WorkspaceNewFileKind) {
        activeKind = kind;
        for (const [k, btn] of kindButtons.entries()) {
            const selected = k === kind;
            btn.classList.toggle("is-selected", selected);
            btn.setAttribute("aria-checked", selected ? "true" : "false");
        }
        const opt = NEW_FILE_KIND_OPTIONS.find((o) => o.kind === kind) || NEW_FILE_KIND_OPTIONS[0];
        const ext = opt.defaultExtension(options.language, options.toolchain);
        if (!customNameTyped) {
            const defaultStem = kind === "header" ? "defs" : kind === "asm" ? "routines" : kind === "data" ? "README" : "module";
            nameInput.value = defaultStem + ext;
        } else {
            const cur = nameInput.value.trim();
            if (cur && !cur.includes(".")) {
                nameInput.value = cur + ext;
            }
        }
    }

    for (const opt of NEW_FILE_KIND_OPTIONS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ws-filetype-card";
        btn.setAttribute("role", "radio");
        btn.dataset.fileKind = opt.kind;

        const top = document.createElement("div");
        top.className = "ws-filetype-top";
        const title = document.createElement("strong");
        title.textContent = opt.label;
        const badge = document.createElement("span");
        badge.className = "ws-filetype-ext";
        badge.textContent = opt.defaultExtension(options.language, options.toolchain);
        top.append(title, badge);

        const desc = document.createElement("span");
        desc.className = "ws-filetype-desc";
        desc.textContent = opt.description;

        btn.append(top, desc);
        btn.addEventListener("click", () => applyKindSelection(opt.kind));
        kindButtons.set(opt.kind, btn);
        typeGrid.appendChild(btn);
    }

    typeWrap.append(typeLbl, typeGrid);
    root.appendChild(typeWrap);

    const gridBottom = document.createElement("div");
    gridBottom.className = "ws-grid-2";

    const folderSelect = document.createElement("select");
    folderSelect.id = "ws-newfile-folder";
    const rootOpt = document.createElement("option");
    rootOpt.value = "";
    rootOpt.textContent = "/ (Workspace root)";
    folderSelect.appendChild(rootOpt);
    for (const f of options.folders) {
        const opt = document.createElement("option");
        opt.value = f;
        opt.textContent = "/" + f;
        if (options.selectedFolder === f) opt.selected = true;
        folderSelect.appendChild(opt);
    }

    nameInput.addEventListener("input", () => {
        customNameTyped = true;
    });

    applyKindSelection("source");

    gridBottom.append(
        makeField("Folder", folderSelect),
        makeField("File name", nameInput)
    );
    root.appendChild(gridBottom);

    return {
        element: root,
        focusFirst() {
            nameInput.focus();
            const dotIdx = nameInput.value.lastIndexOf(".");
            if (dotIdx > 0) nameInput.setSelectionRange(0, dotIdx);
            else nameInput.select();
        },
        validateAndRead() {
            errorBanner.hidden = true;
            let fileName = nameInput.value.trim().replace(/^\/+/, "");
            if (!fileName) {
                errorBanner.textContent = "Enter a file name.";
                errorBanner.hidden = false;
                nameInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            if (/\s/.test(fileName) || fileName.includes("..") || fileName.includes("\\")) {
                errorBanner.textContent = "Use a relative file name without spaces or '..' segments.";
                errorBanner.hidden = false;
                nameInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            const kindOpt = NEW_FILE_KIND_OPTIONS.find((o) => o.kind === activeKind) || NEW_FILE_KIND_OPTIONS[0];
            if (!fileName.split("/").pop()!.includes(".")) {
                fileName += kindOpt.defaultExtension(options.language, options.toolchain);
            }
            const folder = folderSelect.value.trim().replace(/^\/+|\/+$/g, "");
            const fullPath = folder ? `${folder}/${fileName}` : fileName;
            if (fullPath === ".git" || fullPath.startsWith(".git/")) {
                errorBanner.textContent = "Cannot create files inside .git.";
                errorBanner.hidden = false;
                return { ok: false, error: errorBanner.textContent };
            }
            const content = kindOpt.initialContent(fullPath, options.language, options.toolchain);
            return { ok: true, path: fullPath, content, kind: activeKind };
        },
    };
}

export interface NewFolderFormHandle {
    element: HTMLElement;
    focusFirst(): void;
    validateAndRead(): { ok: true; path: string } | { ok: false; error: string };
}

export function createNewFolderForm(folders: string[], selectedFolder?: string): NewFolderFormHandle {
    const root = document.createElement("div");
    root.className = "ws-compact-form";

    const errorBanner = document.createElement("div");
    errorBanner.className = "ws-form-error";
    errorBanner.setAttribute("role", "alert");
    errorBanner.hidden = true;
    root.appendChild(errorBanner);

    const grid = document.createElement("div");
    grid.className = "ws-grid-2";

    const parentSelect = document.createElement("select");
    parentSelect.id = "ws-newfolder-parent";
    const rootOpt = document.createElement("option");
    rootOpt.value = "";
    rootOpt.textContent = "/ (Workspace root)";
    parentSelect.appendChild(rootOpt);
    for (const f of folders) {
        const opt = document.createElement("option");
        opt.value = f;
        opt.textContent = "/" + f;
        if (selectedFolder === f) opt.selected = true;
        parentSelect.appendChild(opt);
    }

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.id = "ws-newfolder-name";
    nameInput.placeholder = "sprites";
    nameInput.autocomplete = "off";

    grid.append(
        makeField("Parent folder", parentSelect),
        makeField("Folder name", nameInput)
    );
    root.appendChild(grid);

    return {
        element: root,
        focusFirst() {
            nameInput.focus();
        },
        validateAndRead() {
            errorBanner.hidden = true;
            const raw = nameInput.value.trim().replace(/^\/+|\/+$/g, "");
            if (!raw) {
                errorBanner.textContent = "Enter a folder name.";
                errorBanner.hidden = false;
                nameInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            if (/\s/.test(raw) || raw.includes("..") || raw.includes("\\")) {
                errorBanner.textContent = "Folder name cannot contain spaces or '..' segments.";
                errorBanner.hidden = false;
                nameInput.focus();
                return { ok: false, error: errorBanner.textContent };
            }
            const parent = parentSelect.value.trim().replace(/^\/+|\/+$/g, "");
            const fullPath = parent ? `${parent}/${raw}` : raw;
            if (fullPath === ".git" || fullPath.startsWith(".git/")) {
                errorBanner.textContent = "Folder name '.git' is reserved.";
                errorBanner.hidden = false;
                return { ok: false, error: errorBanner.textContent };
            }
            return { ok: true, path: fullPath };
        },
    };
}

export interface OpenWorkspaceBrowserActions {
    onOpen(workspaceId: string): void;
    onDuplicate?(summary: WorkspaceSummary): void;
    onNewWorkspace?(): void;
}

export function createOpenWorkspaceBrowser(
    workspaces: WorkspaceSummary[],
    activeWorkspaceId: string | undefined,
    actions: OpenWorkspaceBrowserActions
): HTMLElement {
    const root = document.createElement("div");
    root.className = "project-browser ws-open-browser";

    const topRow = document.createElement("div");
    topRow.className = "ws-browser-top";
    const search = document.createElement("input");
    search.id = "ws-open-search";
    search.type = "search";
    search.placeholder = "Filter workspaces by name, category, folder, or toolchain...";
    search.setAttribute("aria-label", "Filter workspaces");
    search.autocomplete = "off";
    topRow.appendChild(search);

    if (actions.onNewWorkspace) {
        const newBtn = document.createElement("button");
        newBtn.type = "button";
        newBtn.className = "btn btn-primary btn-sm";
        newBtn.textContent = "New Workspace...";
        newBtn.addEventListener("click", () => actions.onNewWorkspace?.());
        topRow.appendChild(newBtn);
    }

    const results = document.createElement("div");
    results.className = "project-browser-results ws-browser-results";

    function render() {
        const q = search.value.trim().toLowerCase();
        results.replaceChildren();

        const filtered = workspaces.filter((ws) => {
            if (!q) return true;
            return (
                ws.name.toLowerCase().includes(q) ||
                ws.slug.toLowerCase().includes(q) ||
                ws.category.toLowerCase().includes(q) ||
                ws.assembler.toLowerCase().includes(q) ||
                ws.displayPath.toLowerCase().includes(q)
            );
        });

        if (filtered.length === 0) {
            const empty = document.createElement("p");
            empty.className = "project-browser-empty";
            empty.textContent = q ? "No matching workspaces." : "No workspaces found on the server.";
            results.appendChild(empty);
            return;
        }

        const groups = new Map<string, WorkspaceSummary[]>();
        for (const ws of filtered) {
            const list = groups.get(ws.category) || [];
            list.push(ws);
            groups.set(ws.category, list);
        }

        for (const [category, items] of groups.entries()) {
            const heading = document.createElement("h4");
            heading.textContent = `${category} (${items.length})`;
            results.appendChild(heading);

            const ul = document.createElement("ul");
            for (const ws of items) {
                const li = document.createElement("li");
                li.className = "ws-browser-row";
                if (ws.id === activeWorkspaceId) li.classList.add("is-active");

                const openBtn = document.createElement("button");
                openBtn.type = "button";
                openBtn.className = "project-browser-file ws-browser-item";
                openBtn.dataset.workspaceId = ws.id;

                const left = document.createElement("span");
                left.className = "ws-browser-main";
                const title = document.createElement("strong");
                title.className = "ws-browser-name";
                title.textContent = ws.name;
                const pathSpan = document.createElement("span");
                pathSpan.className = "ws-browser-path";
                pathSpan.textContent = `${ws.displayPath}/ · ${ws.main}`;
                left.append(title, pathSpan);

                const badges = document.createElement("span");
                badges.className = "ws-browser-badges";
                const toolPill = document.createElement("span");
                toolPill.className = "explorer-badge";
                toolPill.textContent = ws.assembler.replace(/^remote:/, "");
                badges.appendChild(toolPill);

                if (ws.hasGit) {
                    const gitPill = document.createElement("span");
                    gitPill.className = "explorer-badge ws-badge-git";
                    gitPill.textContent = "git";
                    badges.appendChild(gitPill);
                }
                if (ws.readOnly) {
                    const roPill = document.createElement("span");
                    roPill.className = "explorer-badge";
                    roPill.textContent = "read-only";
                    badges.appendChild(roPill);
                }

                openBtn.append(left, badges);
                openBtn.addEventListener("click", () => actions.onOpen(ws.id));
                li.appendChild(openBtn);

                if (actions.onDuplicate) {
                    const dupBtn = document.createElement("button");
                    dupBtn.type = "button";
                    dupBtn.className = "btn btn-default btn-xs ws-browser-dup";
                    dupBtn.title = `Duplicate "${ws.name}" into your workspaces`;
                    dupBtn.textContent = "Duplicate";
                    dupBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        actions.onDuplicate?.(ws);
                    });
                    li.appendChild(dupBtn);
                }

                ul.appendChild(li);
            }
            results.appendChild(ul);
        }
    }

    search.addEventListener("input", render);
    root.append(topRow, results);
    render();
    return root;
}
