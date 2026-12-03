import JSZip from "jszip";
import { parseD64Directory } from "../../common/contract";
import { formatD64DirectoryPreview, generateDefaultWorkspaceJson } from "../../common/pipeline/artifacts";
import { ArtifactEntry, BuildArtifacts } from "../../common/workertypes";
import { createUiIcon } from "../icons";
import type { ProjectView } from "./baseviews";

export { formatD64DirectoryPreview, generateDefaultWorkspaceJson };

function saveBlob(blob: Blob, filename: string): void {
    const { saveAs } = require("file-saver");
    saveAs(blob, filename);
}

export interface ArtifactsViewOptions {
    getArtifacts?: () => BuildArtifacts | null;
    hasWorkspaceConfig?: () => boolean;
    onOpenWorkspaceConfig?: () => void | Promise<void>;
    onOpenGeneratedFile?: (path: string, entry: ArtifactEntry) => void;
    onDownloadEntry?: (entry: ArtifactEntry) => void;
    onVerifyD64WithC1541?: (entry: ArtifactEntry) => void | Promise<void>;
    initialCollapsed?: boolean;
}

export function artifactEntryToBlob(entry: ArtifactEntry): Blob {
    if (entry.data instanceof Uint8Array) {
        return new Blob([entry.data as any], { type: entry.mimeType || "application/octet-stream" });
    }
    return new Blob([String(entry.data)], { type: (entry.mimeType || "text/plain") + ";charset=utf-8" });
}

export function downloadArtifactEntry(entry: ArtifactEntry): void {
    const blob = artifactEntryToBlob(entry);
    saveBlob(blob, entry.filename);
}

export async function downloadAllArtifactsZip(artifacts: BuildArtifacts): Promise<void> {
    const zip = new JSZip();
    for (const entry of artifacts.entries) {
        zip.file(entry.filename, entry.data);
    }
    const content = await zip.generateAsync({ type: "blob" });
    saveBlob(content, `${artifacts.basename}-artifacts.zip`);
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
}

export class ArtifactsView implements ProjectView {
    rootEl: HTMLElement | null = null;
    previewFilename: string | null = null;
    verifyingFilename: string | null = null;
    collapsed: boolean;
    private options: ArtifactsViewOptions;

    constructor(options: ArtifactsViewOptions = {}) {
        this.options = options;
        this.collapsed = Boolean(options.initialCollapsed);
    }

    createDiv(parent: HTMLElement): HTMLElement {
        const el = document.createElement("section");
        el.className = "artifacts-dock-panel";
        el.setAttribute("aria-label", "Build Artifacts");
        parent.appendChild(el);
        this.rootEl = el;
        this.render();
        return el;
    }

    setCollapsed(collapsed: boolean): void {
        this.collapsed = collapsed;
        this.render();
    }

    refresh(_moveCursor: boolean): void {
        this.render();
    }

    private resolveArtifacts(): BuildArtifacts | null {
        return this.options.getArtifacts ? this.options.getArtifacts() : null;
    }

    private resolveHasWorkspaceConfig(): boolean {
        return this.options.hasWorkspaceConfig ? this.options.hasWorkspaceConfig() : false;
    }

    private async handleOpenWorkspaceConfig(): Promise<void> {
        if (this.options.onOpenWorkspaceConfig) {
            await this.options.onOpenWorkspaceConfig();
        }
    }

    private handleOpenGenerated(outDir: string, entry: ArtifactEntry): void {
        const genPath = `${outDir}/${entry.filename}`;
        if (this.options.onOpenGeneratedFile) {
            this.options.onOpenGeneratedFile(genPath, entry);
        }
    }

    render(): void {
        if (!this.rootEl) return;
        const root = this.rootEl;
        const prevBody = root.querySelector<HTMLElement>(".artifacts-dock-body");
        const prevScrollTop = prevBody ? prevBody.scrollTop : 0;
        root.replaceChildren();
        root.classList.toggle("is-collapsed", this.collapsed);
        if (root.parentElement && root.parentElement.classList.contains("emulator-artifacts-dock")) {
            root.parentElement.classList.toggle("is-collapsed", this.collapsed);
        }
        const emulatorPane = root.closest(".emulator");
        if (emulatorPane) {
            emulatorPane.classList.toggle("is-dock-collapsed", this.collapsed);
        }

        const artifacts = this.resolveArtifacts();
        const outDir = (artifacts?.outputDir || "build").replace(/^\/+|\/+$/g, "") || "build";

        // ── Header bar (always visible, acts as dock bar) ──
        const header = document.createElement("div");
        header.className = "artifacts-dock-header";

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "artifacts-dock-toggle";
        toggleBtn.setAttribute("aria-expanded", this.collapsed ? "false" : "true");
        toggleBtn.title = this.collapsed ? "Espandi pannello Build Artifacts" : "Comprimi pannello Build Artifacts";
        toggleBtn.addEventListener("click", () => {
            this.collapsed = !this.collapsed;
            this.render();
        });

        const chevronSpan = document.createElement("span");
        chevronSpan.className = "artifacts-dock-chevron";
        chevronSpan.appendChild(createUiIcon(this.collapsed ? "icon-chevron-right" : "icon-chevron-down"));

        const pkgIcon = document.createElement("span");
        pkgIcon.className = "artifacts-dock-icon";
        pkgIcon.appendChild(createUiIcon("icon-tool-artifacts"));

        const titleSpan = document.createElement("span");
        titleSpan.className = "artifacts-dock-title";
        titleSpan.textContent = "Build Artifacts";

        toggleBtn.append(chevronSpan, pkgIcon, titleSpan);

        if (artifacts && artifacts.entries.length > 0) {
            const countPill = document.createElement("span");
            countPill.className = "artifacts-pill artifacts-pill-count";
            countPill.textContent = `${artifacts.entries.length}`;
            toggleBtn.appendChild(countPill);

            const toolPill = document.createElement("span");
            toolPill.className = "artifacts-pill";
            toolPill.textContent = artifacts.pipeline.assembler;
            toggleBtn.appendChild(toolPill);

            if (artifacts.d64) {
                try {
                    const d64Info = parseD64Directory(artifacts.d64);
                    const d64Pill = document.createElement("span");
                    d64Pill.className = "artifacts-pill artifacts-pill-d64";
                    d64Pill.textContent = `D64 · ${d64Info.freeBlocks} free`;
                    toggleBtn.appendChild(d64Pill);
                } catch (_e) {
                    // Validated per-entry below
                }
            }
        }

        const actions = document.createElement("div");
        actions.className = "artifacts-dock-actions";

        const hasWs = this.resolveHasWorkspaceConfig();
        const wsBtn = document.createElement("button");
        wsBtn.type = "button";
        wsBtn.className = "btn btn-default btn-xs artifacts-action-btn";
        wsBtn.title = hasWs
            ? "Apri c64workspace.json nell'editor"
            : "Crea c64workspace.json per configurare assembler, crunch e disco .d64";
        wsBtn.textContent = hasWs ? "c64workspace.json" : "+ c64workspace.json";
        wsBtn.addEventListener("click", () => {
            void this.handleOpenWorkspaceConfig();
        });
        actions.appendChild(wsBtn);

        if (artifacts && artifacts.entries.length > 0) {
            const zipBtn = document.createElement("button");
            zipBtn.type = "button";
            zipBtn.className = "btn btn-primary btn-xs artifacts-action-btn artifacts-zip-btn";
            zipBtn.title = `Scarica tutti gli artefatti (${artifacts.basename}-artifacts.zip)`;
            zipBtn.appendChild(createUiIcon("glyphicon-download-alt"));
            const zipTxt = document.createElement("span");
            zipTxt.textContent = "ZIP";
            zipBtn.appendChild(zipTxt);
            zipBtn.addEventListener("click", () => {
                void downloadAllArtifactsZip(artifacts);
            });
            actions.appendChild(zipBtn);
        }

        header.append(toggleBtn, actions);
        root.appendChild(header);

        if (this.collapsed) {
            return;
        }

        // ── Body ──
        const body = document.createElement("div");
        body.className = "artifacts-dock-body";

        if (!artifacts || !artifacts.entries || artifacts.entries.length === 0) {
            const empty = document.createElement("div");
            empty.className = "artifacts-empty";
            empty.textContent =
                "Nessun artefatto disponibile. Compila il progetto C64 senza errori per generare .prg, .dbg, .vs ed eventuale .d64 in build/.";
            body.appendChild(empty);
            root.appendChild(body);
            return;
        }

        // Pipeline stages bar
        const pipe = artifacts.pipeline;
        const stagesBar = document.createElement("div");
        stagesBar.className = "artifacts-pipeline-bar";

        const appendStage = (label: string, active: boolean, detail?: string) => {
            const badge = document.createElement("span");
            badge.className = "artifacts-stage" + (active ? " is-active" : "");
            badge.textContent = detail ? `${label}: ${detail}` : label;
            stagesBar.appendChild(badge);
        };
        const appendArrow = () => {
            const sep = document.createElement("span");
            sep.className = "artifacts-stage-sep";
            sep.textContent = "›";
            stagesBar.appendChild(sep);
        };

        appendStage("Assemble", true, pipe.assembler);
        appendArrow();
        appendStage(
            "Crunch",
            pipe.crunched,
            pipe.crunched && pipe.crunch
                ? `${pipe.crunch.mode} (${pipe.crunch.originalSize}B -> ${pipe.crunch.crunchedSize}B)`
                : "off"
        );
        appendArrow();
        appendStage("Disk", pipe.diskCreated, pipe.diskCreated ? (pipe.diskName || "D64") : "off");
        appendArrow();
        appendStage("Output", true, `${outDir}/ (${artifacts.entries.length})`);
        body.appendChild(stagesBar);

        if (pipe.crunch && pipe.crunch.summary) {
            const crunchBox = document.createElement("div");
            crunchBox.className = "artifacts-crunch-note";
            crunchBox.textContent = pipe.crunch.summary;
            body.appendChild(crunchBox);
        }

        // Artifacts cards list
        const list = document.createElement("div");
        list.className = "artifacts-list";

        for (const entry of artifacts.entries) {
            const card = document.createElement("div");
            card.className = "artifact-card" + (entry.valid ? "" : " is-invalid");
            card.dataset.format = entry.format;

            const topRow = document.createElement("div");
            topRow.className = "artifact-card-top";

            const fileBtn = document.createElement("button");
            fileBtn.type = "button";
            fileBtn.className = "artifact-file-link";
            fileBtn.title = `Apri ${outDir}/${entry.filename} nell'editor`;
            const fileIconName = entry.format === "d64"
                ? "icon-tool-disk"
                : entry.format === "prg"
                    ? "icon-file-binary"
                    : "icon-file-text";
            fileBtn.appendChild(createUiIcon(fileIconName));
            const fileLabel = document.createElement("span");
            fileLabel.textContent = `${outDir}/${entry.filename}`;
            fileBtn.appendChild(fileLabel);
            fileBtn.addEventListener("click", () => {
                this.handleOpenGenerated(outDir, entry);
            });

            const metaRight = document.createElement("div");
            metaRight.className = "artifact-card-actions";

            const sizeSpan = document.createElement("span");
            sizeSpan.className = "artifact-size";
            sizeSpan.textContent = formatBytes(entry.size);
            metaRight.appendChild(sizeSpan);

            if (!entry.valid) {
                const invalidBadge = document.createElement("span");
                invalidBadge.className = "artifact-status is-invalid";
                invalidBadge.textContent = "INVALID";
                metaRight.appendChild(invalidBadge);
            }

            if (entry.format === "d64" || entry.format === "dbg" || entry.format === "vs") {
                const isPreviewing = this.previewFilename === entry.filename;
                const inspectBtn = document.createElement("button");
                inspectBtn.type = "button";
                inspectBtn.className = "btn btn-default btn-xs artifact-btn" + (isPreviewing ? " is-active" : "");
                inspectBtn.setAttribute("aria-pressed", isPreviewing ? "true" : "false");
                inspectBtn.title = entry.format === "d64"
                    ? "Mostra o nascondi directory 1541 e stato BAM"
                    : `Ispeziona contenuto di ${entry.filename}`;
                inspectBtn.appendChild(createUiIcon("icon-eye"));
                const inspectTxt = document.createElement("span");
                inspectTxt.textContent = entry.format === "d64"
                    ? (isPreviewing ? "Chiudi BAM" : "BAM & Dir")
                    : (isPreviewing ? "Chiudi" : "Ispeziona");
                inspectBtn.appendChild(inspectTxt);
                inspectBtn.addEventListener("click", () => {
                    this.previewFilename = isPreviewing ? null : entry.filename;
                    this.render();
                });
                metaRight.appendChild(inspectBtn);
            }

            if (entry.format === "d64" && entry.data instanceof Uint8Array && this.options.onVerifyD64WithC1541) {
                const isVerifying = this.verifyingFilename === entry.filename;
                const c1541Btn = document.createElement("button");
                c1541Btn.type = "button";
                c1541Btn.className = "btn btn-default btn-xs artifact-btn artifact-c1541-btn" + (isVerifying ? " is-active" : "");
                c1541Btn.disabled = isVerifying;
                const labelText = isVerifying ? "c1541…" : "c1541";
                c1541Btn.title = "Verifica disco .d64 sul tool server con VICE c1541";
                c1541Btn.setAttribute("aria-label", `${labelText} ${entry.filename}`);
                c1541Btn.appendChild(createUiIcon("icon-verify-disk"));
                const c1541Txt = document.createElement("span");
                c1541Txt.textContent = labelText;
                c1541Btn.appendChild(c1541Txt);
                c1541Btn.addEventListener("click", async () => {
                    if (!this.options.onVerifyD64WithC1541 || this.verifyingFilename) return;
                    this.verifyingFilename = entry.filename;
                    this.render();
                    try {
                        await this.options.onVerifyD64WithC1541(entry);
                    } finally {
                        this.verifyingFilename = null;
                        this.render();
                    }
                });
                metaRight.appendChild(c1541Btn);
            }

            const dlBtn = document.createElement("button");
            dlBtn.type = "button";
            dlBtn.className = "btn btn-default btn-xs artifact-btn artifact-download-btn";
            dlBtn.title = `Download ${entry.filename}`;
            dlBtn.setAttribute("aria-label", `Download ${entry.filename}`);
            dlBtn.appendChild(createUiIcon("glyphicon-download-alt"));
            const dlTxt = document.createElement("span");
            dlTxt.textContent = "Download";
            dlBtn.appendChild(dlTxt);
            dlBtn.addEventListener("click", () => {
                if (this.options.onDownloadEntry) this.options.onDownloadEntry(entry);
                else downloadArtifactEntry(entry);
            });
            metaRight.appendChild(dlBtn);

            topRow.append(fileBtn, metaRight);
            card.appendChild(topRow);

            const detailRow = document.createElement("div");
            detailRow.className = "artifact-card-detail";
            detailRow.textContent = entry.description;
            card.appendChild(detailRow);

            // Extra structured BAM meter for valid .d64 images
            if (entry.format === "d64" && entry.valid && entry.data instanceof Uint8Array) {
                try {
                    const d64Info = parseD64Directory(entry.data);
                    const totalUserBlocks = 664;
                    const usedBlocks = Math.max(0, totalUserBlocks - d64Info.freeBlocks);
                    const pct = Math.min(100, Math.round((usedBlocks / totalUserBlocks) * 100));

                    const bamRow = document.createElement("div");
                    bamRow.className = "artifact-bam-row";

                    const bamStats = document.createElement("span");
                    bamStats.className = "artifact-bam-stats";
                    bamStats.textContent =
                        `BAM ${d64Info.tracks}T · ID ${d64Info.diskId} ${d64Info.dosType} · ` +
                        `${usedBlocks} usati / ${d64Info.freeBlocks} liberi (${pct}%)`;

                    const meter = document.createElement("span");
                    meter.className = "artifact-bam-meter";
                    meter.setAttribute("aria-hidden", "true");
                    const fill = document.createElement("span");
                    fill.className = "artifact-bam-fill";
                    fill.style.width = `${pct}%`;
                    meter.appendChild(fill);

                    bamRow.append(bamStats, meter);
                    card.appendChild(bamRow);
                } catch (_e) {
                    // Already surfaced in description if invalid
                }
            }

            // Inline expandable preview right inside the card
            if (this.previewFilename === entry.filename) {
                let previewText = "";
                if (typeof entry.data === "string") {
                    previewText = entry.data;
                } else if (entry.format === "d64" && entry.data instanceof Uint8Array) {
                    previewText = formatD64DirectoryPreview(entry.data);
                }
                if (previewText) {
                    const pre = document.createElement("pre");
                    pre.className = "artifact-preview";
                    pre.textContent = previewText;
                    card.appendChild(pre);
                }
            }

            list.appendChild(card);
        }

        body.appendChild(list);
        root.appendChild(body);
        if (prevScrollTop > 0) {
            body.scrollTop = prevScrollTop;
        }
    }
}
