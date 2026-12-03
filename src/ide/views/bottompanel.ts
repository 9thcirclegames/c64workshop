import { ToolStdioEntry, WorkerError } from "../../common/workertypes";
import { createUiIcon } from "../icons";
import { appendErrorHelp, appendErrorText } from "./errormarkup";

export type BottomPanelTab = "problems" | "output";
export type OutputLogChannel = "ide" | "wasm" | "server";
export type OutputChannelFilter = "all" | OutputLogChannel;
export type ProblemSource = "build" | "runtime" | "contract";

export interface BottomPanelProblem extends WorkerError {
    source?: ProblemSource;
}

export interface OutputLogEntry {
    id: number;
    timestamp: string;
    channel: OutputLogChannel;
    source: string;
    command?: string;
    stdout?: string;
    stderr?: string;
    message?: string;
    exitCode?: number;
    level?: "info" | "success" | "warning" | "error";
}

export interface BottomPanelStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface BottomPanelViewOptions {
    storage?: BottomPanelStorage | null;
    initialCollapsed?: boolean;
    initialTab?: BottomPanelTab;
    initialHeight?: number;
    canJumpToProblem?: (problem: BottomPanelProblem) => boolean;
    onJumpToProblem?: (problem: BottomPanelProblem) => void;
    onLayoutChanged?: () => void;
    nowFn?: () => Date;
}

const STORAGE_HEIGHT_KEY = "c64ws.bottomPanel.height";
const STORAGE_COLLAPSED_KEY = "c64ws.bottomPanel.collapsed";
const STORAGE_TAB_KEY = "c64ws.bottomPanel.tab";
const STORAGE_FILTER_KEY = "c64ws.bottomPanel.filter";

export const DEFAULT_BOTTOM_PANEL_HEIGHT = 200;
export const MIN_BOTTOM_PANEL_HEIGHT = 112;
export const MAX_BOTTOM_PANEL_HEIGHT = 520;
const MIN_EDITOR_HEIGHT = 150;
const MAX_OUTPUT_ENTRIES = 200;

function formatTimestamp(d: Date): string {
    const pad = (n: number) => (n < 10 ? "0" + n : String(n));
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function displayOutput(text: string): string {
    return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
}

function formatProblemLocation(p: BottomPanelProblem): string {
    if (!p.path) {
        return p.line > 0 ? `riga ${p.line}` : "";
    }
    if (p.line > 0) {
        return p.label ? `${p.path}:${p.line} (${p.label})` : `${p.path}:${p.line}`;
    }
    return p.label ? `${p.path} (${p.label})` : p.path;
}

function channelDisplayLabel(channel: OutputLogChannel, source: string): string {
    const prefix = channel === "wasm" ? "WASM" : channel === "server" ? "Server" : "IDE";
    if (!source || source.toLowerCase() === prefix.toLowerCase()) {
        return prefix;
    }
    return `${prefix} · ${source}`;
}

export class BottomPanelView {
    hostEl: HTMLElement | null = null;
    rootEl: HTMLElement | null = null;
    activeTab: BottomPanelTab;
    channelFilter: OutputChannelFilter = "all";
    collapsed: boolean;
    heightPx: number;

    private options: BottomPanelViewOptions;
    private buildProblems: BottomPanelProblem[] = [];
    private runtimeProblems: BottomPanelProblem[] = [];
    private outputEntries: OutputLogEntry[] = [];
    private nextEntryId = 1;
    private shouldScrollOutputToEnd = false;

    constructor(options: BottomPanelViewOptions = {}) {
        this.options = options;
        const st = options.storage;

        let savedHeight = options.initialHeight ?? DEFAULT_BOTTOM_PANEL_HEIGHT;
        let savedCollapsed = Boolean(options.initialCollapsed);
        let savedTab: BottomPanelTab = options.initialTab ?? "output";
        let savedFilter: OutputChannelFilter = "all";

        if (st) {
            try {
                const rawH = Number(st.getItem(STORAGE_HEIGHT_KEY));
                if (Number.isFinite(rawH) && rawH >= MIN_BOTTOM_PANEL_HEIGHT && rawH <= MAX_BOTTOM_PANEL_HEIGHT) {
                    savedHeight = Math.round(rawH);
                }
                const rawC = st.getItem(STORAGE_COLLAPSED_KEY);
                if (rawC === "true" || rawC === "false") {
                    savedCollapsed = rawC === "true";
                }
                const rawT = st.getItem(STORAGE_TAB_KEY);
                if (rawT === "problems" || rawT === "output") {
                    savedTab = rawT;
                }
                const rawF = st.getItem(STORAGE_FILTER_KEY);
                if (rawF === "all" || rawF === "ide" || rawF === "wasm" || rawF === "server") {
                    savedFilter = rawF;
                }
            } catch (_e) {
                // Storage access may fail in restricted iframes
            }
        }

        this.heightPx = savedHeight;
        this.collapsed = savedCollapsed;
        this.activeTab = savedTab;
        this.channelFilter = savedFilter;
    }

    createDiv(host: HTMLElement): HTMLElement {
        this.hostEl = host;
        host.replaceChildren();

        const resizer = document.createElement("div");
        resizer.className = "bottom-panel-resizer";
        resizer.setAttribute("role", "separator");
        resizer.setAttribute("aria-orientation", "horizontal");
        resizer.setAttribute("aria-label", "Ridimensiona pannello diagnostico");
        resizer.setAttribute("aria-valuemin", String(MIN_BOTTOM_PANEL_HEIGHT));
        resizer.setAttribute("aria-valuemax", String(MAX_BOTTOM_PANEL_HEIGHT));
        resizer.setAttribute("aria-valuenow", String(this.heightPx));
        resizer.tabIndex = 0;
        this.bindResizer(resizer);

        const section = document.createElement("section");
        section.className = "bottom-panel";
        section.setAttribute("aria-label", "Problems e Output");

        host.append(resizer, section);
        this.rootEl = section;
        this.syncHostDimensions();
        this.render();
        return section;
    }

    getProblems(): BottomPanelProblem[] {
        const all = this.runtimeProblems.concat(this.buildProblems);
        return all.slice().sort((a, b) => {
            const aWarn = a.severity === "warning" ? 1 : 0;
            const bWarn = b.severity === "warning" ? 1 : 0;
            return aWarn - bWarn;
        });
    }

    getCounts(): { errors: number; warnings: number; total: number } {
        let errors = 0;
        let warnings = 0;
        for (const p of this.runtimeProblems) {
            if (p.severity === "warning") warnings++;
            else errors++;
        }
        for (const p of this.buildProblems) {
            if (p.severity === "warning") warnings++;
            else errors++;
        }
        return { errors, warnings, total: errors + warnings };
    }

    getOutputEntries(filter: OutputChannelFilter = this.channelFilter): OutputLogEntry[] {
        if (filter === "all") return this.outputEntries.slice();
        return this.outputEntries.filter((e) => e.channel === filter);
    }

    setCollapsed(collapsed: boolean): void {
        if (this.collapsed === collapsed) return;
        this.collapsed = collapsed;
        this.persist(STORAGE_COLLAPSED_KEY, collapsed ? "true" : "false");
        this.syncHostDimensions();
        this.render();
        this.options.onLayoutChanged?.();
    }

    setActiveTab(tab: BottomPanelTab, expandIfCollapsed = true): void {
        const layoutChanged = expandIfCollapsed && this.collapsed;
        this.activeTab = tab;
        this.persist(STORAGE_TAB_KEY, tab);
        if (expandIfCollapsed && this.collapsed) {
            this.collapsed = false;
            this.persist(STORAGE_COLLAPSED_KEY, "false");
            this.syncHostDimensions();
        }
        if (tab === "output") {
            this.shouldScrollOutputToEnd = true;
        }
        this.render();
        if (layoutChanged) {
            this.options.onLayoutChanged?.();
        }
    }

    setChannelFilter(filter: OutputChannelFilter): void {
        this.channelFilter = filter;
        this.persist(STORAGE_FILTER_KEY, filter);
        this.shouldScrollOutputToEnd = true;
        this.render();
    }

    setHeight(heightPx: number, notifyLayout = true): void {
        const clamped = this.clampHeight(heightPx);
        if (clamped === this.heightPx) return;
        this.heightPx = clamped;
        this.persist(STORAGE_HEIGHT_KEY, String(clamped));
        this.syncHostDimensions();
        if (notifyLayout) {
            this.options.onLayoutChanged?.();
        }
    }

    setBuildProblems(
        problems: BottomPanelProblem[],
        opts: { revealOnErrors?: boolean } = {}
    ): void {
        this.buildProblems = problems.map((p) => ({
            ...p,
            source: p.source || "build",
        }));
        const hasErr = this.buildProblems.some((p) => p.severity !== "warning");
        if (opts.revealOnErrors && hasErr) {
            const wasCollapsed = this.collapsed;
            this.activeTab = "problems";
            this.collapsed = false;
            this.persist(STORAGE_TAB_KEY, "problems");
            this.persist(STORAGE_COLLAPSED_KEY, "false");
            this.syncHostDimensions();
            this.render();
            if (wasCollapsed) this.options.onLayoutChanged?.();
            return;
        }
        this.render();
    }

    setRuntimeProblems(
        problems: WorkerError[],
        opts: { reveal?: boolean } = {}
    ): void {
        this.runtimeProblems = problems.map((p) => ({
            ...p,
            source: "runtime" as const,
        }));
        if (opts.reveal && this.runtimeProblems.length > 0) {
            const wasCollapsed = this.collapsed;
            this.activeTab = "problems";
            this.collapsed = false;
            this.persist(STORAGE_TAB_KEY, "problems");
            this.persist(STORAGE_COLLAPSED_KEY, "false");
            this.syncHostDimensions();
            this.render();
            if (wasCollapsed) this.options.onLayoutChanged?.();
            return;
        }
        this.render();
    }

    clearRuntimeProblems(): void {
        if (this.runtimeProblems.length === 0) return;
        this.runtimeProblems = [];
        this.render();
    }

    appendOutput(entry: Omit<OutputLogEntry, "id" | "timestamp"> & { timestamp?: string }): void {
        this.storeOutput(entry);
        this.shouldScrollOutputToEnd = true;
        this.render();
    }

    private storeOutput(entry: Omit<OutputLogEntry, "id" | "timestamp"> & { timestamp?: string }): void {
        const now = this.options.nowFn ? this.options.nowFn() : new Date();
        const full: OutputLogEntry = {
            ...entry,
            id: this.nextEntryId++,
            timestamp: entry.timestamp || formatTimestamp(now),
        };
        this.outputEntries.push(full);
        if (this.outputEntries.length > MAX_OUTPUT_ENTRIES) {
            this.outputEntries.splice(0, this.outputEntries.length - MAX_OUTPUT_ENTRIES);
        }
    }

    appendToolStdio(entries?: ToolStdioEntry[]): void {
        if (!entries || entries.length === 0) return;
        for (const item of entries) {
            const badExit = item.exitCode !== undefined && item.exitCode !== 0;
            this.storeOutput({
                channel: item.channel,
                source: item.tool,
                command: item.command,
                stdout: item.stdout,
                stderr: item.stderr,
                exitCode: item.exitCode,
                level: badExit ? "error" : "info",
            });
        }
        this.shouldScrollOutputToEnd = true;
        this.render();
    }

    clearOutput(): void {
        this.outputEntries = [];
        this.render();
    }

    revealOutputChannel(channel?: OutputLogChannel): void {
        if (channel && this.channelFilter !== "all" && this.channelFilter !== channel) {
            this.channelFilter = "all";
            this.persist(STORAGE_FILTER_KEY, "all");
        }
        this.setActiveTab("output", true);
    }

    private persist(key: string, value: string): void {
        if (!this.options.storage) return;
        try {
            this.options.storage.setItem(key, value);
        } catch (_e) {
            // Ignore quota/security errors
        }
    }

    private clampHeight(rawHeight: number): number {
        let maxAllowed = MAX_BOTTOM_PANEL_HEIGHT;
        const workspace = this.hostEl?.parentElement;
        if (workspace) {
            const wsHeight = workspace.getBoundingClientRect().height;
            if (wsHeight > MIN_BOTTOM_PANEL_HEIGHT + MIN_EDITOR_HEIGHT) {
                maxAllowed = Math.min(maxAllowed, Math.floor(wsHeight - MIN_EDITOR_HEIGHT));
            }
        }
        return Math.max(MIN_BOTTOM_PANEL_HEIGHT, Math.min(maxAllowed, Math.round(rawHeight)));
    }

    private syncHostDimensions(): void {
        if (!this.hostEl) return;
        this.hostEl.classList.toggle("is-collapsed", this.collapsed);
        if (this.collapsed) {
            this.hostEl.style.height = "";
        } else {
            this.hostEl.style.height = `${this.heightPx}px`;
        }
        const resizer = this.hostEl.querySelector<HTMLElement>(".bottom-panel-resizer");
        if (resizer) {
            resizer.hidden = this.collapsed;
            resizer.setAttribute("aria-valuenow", String(this.heightPx));
        }
    }

    private bindResizer(resizer: HTMLElement): void {
        resizer.addEventListener("keydown", (ev: KeyboardEvent) => {
            if (this.collapsed) return;
            if (ev.key === "ArrowUp") {
                ev.preventDefault();
                this.setHeight(this.heightPx + 24, true);
            } else if (ev.key === "ArrowDown") {
                ev.preventDefault();
                this.setHeight(this.heightPx - 24, true);
            }
        });

        resizer.addEventListener("pointerdown", (startEv: PointerEvent) => {
            if (this.collapsed || startEv.button !== 0) return;
            startEv.preventDefault();
            const startY = startEv.clientY;
            const startH = this.heightPx;
            const pointerId = startEv.pointerId;
            document.body.classList.add("is-resizing-bottom-panel");

            const onMove = (moveEv: PointerEvent) => {
                if (moveEv.pointerId !== pointerId) return;
                const delta = startY - moveEv.clientY;
                this.setHeight(startH + delta, false);
            };
            const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                window.removeEventListener("pointercancel", onUp);
                document.body.classList.remove("is-resizing-bottom-panel");
                this.options.onLayoutChanged?.();
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
            window.addEventListener("pointercancel", onUp);
        });
    }

    render(): void {
        if (!this.rootEl) return;
        const root = this.rootEl;
        const prevBody = root.querySelector<HTMLElement>(".bottom-panel-body");
        const prevScrollTop = prevBody ? prevBody.scrollTop : 0;
        const focused = root.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
        const focusSelector = focused?.id === "bottom_tab_problems" || focused?.id === "bottom_tab_output"
            ? `#${focused.id}`
            : focused?.classList.contains("bottom-filter-btn") ? `.bottom-filter-btn[data-filter="${focused.dataset.filter}"]`
            : focused?.classList.contains("bottom-collapse-btn") ? ".bottom-collapse-btn"
            : focused?.classList.contains("bottom-clear-btn") ? ".bottom-clear-btn:not(:disabled)" : null;
        const restoreFocus = () => {
            if (focusSelector) (root.querySelector<HTMLElement>(focusSelector) || root.querySelector<HTMLElement>("#bottom_tab_output"))?.focus();
        };

        root.replaceChildren();
        root.classList.toggle("is-collapsed", this.collapsed);

        const counts = this.getCounts();
        const visibleOutputs = this.getOutputEntries();

        // ── Header bar ──
        const header = document.createElement("div");
        header.className = "bottom-panel-header";

        const tablist = document.createElement("div");
        tablist.className = "bottom-panel-tabs";
        tablist.setAttribute("role", "tablist");
        tablist.setAttribute("aria-label", "Diagnostica e Output");

        // Problems tab
        const probTab = document.createElement("button");
        probTab.type = "button";
        probTab.id = "bottom_tab_problems";
        probTab.className =
            "bottom-tab-btn" + (!this.collapsed && this.activeTab === "problems" ? " is-active" : "");
        probTab.setAttribute("role", "tab");
        probTab.setAttribute(
            "aria-selected",
            !this.collapsed && this.activeTab === "problems" ? "true" : "false"
        );
        probTab.setAttribute("aria-controls", "bottom_tabpanel");

        const probIconSpan = document.createElement("span");
        probIconSpan.className =
            "bottom-tab-icon" +
            (counts.errors > 0 ? " is-error" : counts.warnings > 0 ? " is-warning" : "");
        probIconSpan.appendChild(
            createUiIcon(counts.errors > 0 ? "icon-problem-error" : "icon-problem-warning")
        );

        const probLabel = document.createElement("span");
        probLabel.textContent = "Problems";
        probTab.append(probIconSpan, probLabel);

        if (counts.errors === 0 && counts.warnings === 0) {
            const zeroBadge = document.createElement("span");
            zeroBadge.className = "bottom-tab-badge";
            zeroBadge.textContent = "0";
            probTab.appendChild(zeroBadge);
        } else {
            if (counts.errors > 0) {
                const errBadge = document.createElement("span");
                errBadge.className = "bottom-tab-badge is-error";
                errBadge.title = counts.errors === 1 ? "1 errore" : `${counts.errors} errori`;
                errBadge.textContent = String(counts.errors);
                probTab.appendChild(errBadge);
            }
            if (counts.warnings > 0) {
                const warnBadge = document.createElement("span");
                warnBadge.className = "bottom-tab-badge is-warning";
                warnBadge.title = counts.warnings === 1 ? "1 avviso" : `${counts.warnings} avvisi`;
                warnBadge.textContent = String(counts.warnings);
                probTab.appendChild(warnBadge);
            }
        }

        probTab.addEventListener("click", () => {
            if (!this.collapsed && this.activeTab === "problems") {
                this.setCollapsed(true);
            } else {
                this.setActiveTab("problems", true);
            }
        });

        // Output tab
        const outTab = document.createElement("button");
        outTab.type = "button";
        outTab.id = "bottom_tab_output";
        outTab.className =
            "bottom-tab-btn" + (!this.collapsed && this.activeTab === "output" ? " is-active" : "");
        outTab.setAttribute("role", "tab");
        outTab.setAttribute(
            "aria-selected",
            !this.collapsed && this.activeTab === "output" ? "true" : "false"
        );
        outTab.setAttribute("aria-controls", "bottom_tabpanel");

        const outIconSpan = document.createElement("span");
        outIconSpan.className = "bottom-tab-icon";
        outIconSpan.appendChild(createUiIcon("icon-terminal"));

        const outLabel = document.createElement("span");
        outLabel.textContent = "Output";

        const outBadge = document.createElement("span");
        outBadge.className = "bottom-tab-badge";
        outBadge.textContent = String(visibleOutputs.length);

        outTab.append(outIconSpan, outLabel, outBadge);
        outTab.addEventListener("click", () => {
            if (!this.collapsed && this.activeTab === "output") {
                this.setCollapsed(true);
            } else {
                this.setActiveTab("output", true);
            }
        });

        tablist.append(probTab, outTab);

        // Right-side contextual controls
        const actions = document.createElement("div");
        actions.className = "bottom-panel-actions";

        if (!this.collapsed && this.activeTab === "output") {
            const filterGroup = document.createElement("div");
            filterGroup.className = "bottom-panel-filters";
            filterGroup.setAttribute("role", "group");
            filterGroup.setAttribute("aria-label", "Filtra canale Output");

            const filterDefs: { id: OutputChannelFilter; label: string }[] = [
                { id: "all", label: "Tutti" },
                { id: "ide", label: "IDE" },
                { id: "wasm", label: "WASM" },
                { id: "server", label: "Server" },
            ];
            for (const f of filterDefs) {
                const fBtn = document.createElement("button");
                fBtn.type = "button";
                fBtn.className = "bottom-filter-btn" + (this.channelFilter === f.id ? " is-active" : "");
                fBtn.dataset.filter = f.id;
                fBtn.setAttribute("aria-pressed", this.channelFilter === f.id ? "true" : "false");
                fBtn.textContent = f.label;
                fBtn.addEventListener("click", () => {
                    this.setChannelFilter(f.id);
                });
                filterGroup.appendChild(fBtn);
            }
            actions.appendChild(filterGroup);

            const clearBtn = document.createElement("button");
            clearBtn.type = "button";
            clearBtn.className = "bottom-action-btn bottom-clear-btn";
            clearBtn.title = "Pulisci registro Output";
            clearBtn.disabled = this.outputEntries.length === 0;
            clearBtn.appendChild(createUiIcon("icon-clear"));
            const clearTxt = document.createElement("span");
            clearTxt.textContent = "Pulisci";
            clearBtn.appendChild(clearTxt);
            clearBtn.addEventListener("click", () => {
                this.clearOutput();
            });
            actions.appendChild(clearBtn);
        } else if (!this.collapsed && this.activeTab === "problems" && counts.total > 0) {
            const summary = document.createElement("span");
            summary.className = "bottom-problems-summary";
            const errWord = counts.errors === 1 ? "1 errore" : `${counts.errors} errori`;
            const warnWord = counts.warnings === 1 ? "1 avviso" : `${counts.warnings} avvisi`;
            summary.textContent = `${errWord} · ${warnWord}`;
            actions.appendChild(summary);
        }

        const collapseBtn = document.createElement("button");
        collapseBtn.type = "button";
        collapseBtn.className = "bottom-collapse-btn";
        const collapseLabel = this.collapsed
            ? "Espandi pannello diagnostico"
            : "Comprimi pannello diagnostico";
        collapseBtn.title = collapseLabel;
        collapseBtn.setAttribute("aria-label", collapseLabel);
        collapseBtn.setAttribute("aria-expanded", this.collapsed ? "false" : "true");
        collapseBtn.appendChild(
            createUiIcon(this.collapsed ? "icon-chevron-up" : "icon-chevron-down")
        );
        collapseBtn.addEventListener("click", () => {
            this.setCollapsed(!this.collapsed);
        });
        actions.appendChild(collapseBtn);

        header.append(tablist, actions);
        root.appendChild(header);

        if (this.collapsed) {
            restoreFocus();
            return;
        }

        // ── Tabpanel body ──
        const body = document.createElement("div");
        body.id = "bottom_tabpanel";
        body.className = "bottom-panel-body";
        body.setAttribute("role", "tabpanel");
        body.setAttribute(
            "aria-labelledby",
            this.activeTab === "problems" ? "bottom_tab_problems" : "bottom_tab_output"
        );

        if (this.activeTab === "problems") {
            this.renderProblemsBody(body);
        } else {
            this.renderOutputBody(body, visibleOutputs);
        }

        root.appendChild(body);
        if (this.activeTab === "output" && this.shouldScrollOutputToEnd) {
            this.shouldScrollOutputToEnd = false;
            body.scrollTop = body.scrollHeight;
        } else if (prevScrollTop > 0) {
            body.scrollTop = prevScrollTop;
        }
        restoreFocus();
    }

    private renderProblemsBody(body: HTMLElement): void {
        const problems = this.getProblems();
        if (problems.length === 0) {
            const empty = document.createElement("div");
            empty.className = "bottom-empty-state";
            empty.textContent = "Nessun problema rilevato nell'ultima compilazione.";
            body.appendChild(empty);
            return;
        }

        const list = document.createElement("div");
        list.className = "bottom-problems-list";

        for (const prob of problems) {
            const isWarn = prob.severity === "warning";
            const canJump = this.options.canJumpToProblem
                ? this.options.canJumpToProblem(prob)
                : Boolean(prob.path);

            const row = document.createElement("div");
            row.className = "problem-row " + (isWarn ? "is-warning" : "is-error");

            let mainEl: HTMLElement;
            if (canJump) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "problem-main is-clickable";
                btn.addEventListener("click", () => {
                    this.options.onJumpToProblem?.(prob);
                });
                mainEl = btn;
            } else {
                mainEl = document.createElement("div");
                mainEl.className = "problem-main";
            }

            const sevIcon = document.createElement("span");
            sevIcon.className = "problem-sev-icon";
            sevIcon.appendChild(
                createUiIcon(isWarn ? "icon-problem-warning" : "icon-problem-error")
            );

            const sevBadge = document.createElement("span");
            sevBadge.className = "problem-sev-badge";
            sevBadge.textContent = isWarn ? "WARN" : prob.source === "runtime" ? "HALT" : "ERR";

            const msgSpan = document.createElement("span");
            msgSpan.className = "problem-msg";
            appendErrorText(msgSpan, prob.msg);

            mainEl.append(sevIcon, sevBadge, msgSpan);

            const locText = formatProblemLocation(prob);
            if (locText) {
                const locSpan = document.createElement("span");
                locSpan.className = "problem-loc";
                locSpan.textContent = locText;
                mainEl.appendChild(locSpan);
            }

            row.appendChild(mainEl);

            if ((prob.help && prob.help.length > 0) || prob.topic) {
                const helpWrap = document.createElement("div");
                helpWrap.className = "problem-help-wrap";
                appendErrorHelp(helpWrap, prob.help, prob.topic);
                row.appendChild(helpWrap);
            }

            list.appendChild(row);
        }

        body.appendChild(list);
    }

    private renderOutputBody(body: HTMLElement, entries: OutputLogEntry[]): void {
        if (entries.length === 0) {
            const empty = document.createElement("div");
            empty.className = "bottom-empty-state";
            empty.textContent =
                this.outputEntries.length === 0
                    ? "Nessun output registrato. Compila il progetto o esegui una verifica c1541 per ispezionare lo stdio."
                    : "Nessuna voce registrata per il canale selezionato.";
            body.appendChild(empty);
            return;
        }

        const log = document.createElement("div");
        log.className = "bottom-output-log";

        for (const entry of entries) {
            const item = document.createElement("div");
            item.className =
                "output-entry" +
                ` is-channel-${entry.channel}` +
                (entry.level ? ` is-level-${entry.level}` : "");
            item.dataset.channel = entry.channel;

            const head = document.createElement("div");
            head.className = "output-entry-head";

            const ts = document.createElement("span");
            ts.className = "output-ts";
            ts.textContent = entry.timestamp;

            const badge = document.createElement("span");
            badge.className = `output-badge is-${entry.channel}`;
            badge.textContent = channelDisplayLabel(entry.channel, entry.source);

            head.append(ts, badge);

            if (entry.command) {
                const cmd = document.createElement("code");
                cmd.className = "output-cmd";
                cmd.textContent = `$ ${entry.command}`;
                head.appendChild(cmd);
            } else if (entry.message) {
                const msg = document.createElement("span");
                msg.className = "output-msg";
                msg.textContent = entry.message;
                head.appendChild(msg);
            }

            if (entry.exitCode !== undefined) {
                const exitSpan = document.createElement("span");
                exitSpan.className =
                    "output-exit" + (entry.exitCode === 0 ? " is-ok" : " is-error");
                exitSpan.textContent = `exit ${entry.exitCode}`;
                head.appendChild(exitSpan);
            }

            item.appendChild(head);

            if (entry.command && entry.message) {
                const note = document.createElement("div");
                note.className = "output-note";
                note.textContent = entry.message;
                item.appendChild(note);
            }

            if (entry.stdout) {
                const preOut = document.createElement("pre");
                preOut.className = "output-stream is-stdout";
                preOut.textContent = displayOutput(entry.stdout);
                item.appendChild(preOut);
            }

            if (entry.stderr) {
                const preErr = document.createElement("pre");
                preErr.className = "output-stream is-stderr";
                preErr.textContent = displayOutput(entry.stderr);
                item.appendChild(preErr);
            }

            log.appendChild(item);
        }

        body.appendChild(log);
    }
}
