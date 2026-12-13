
import { CodeAnalyzer } from "../../common/analysis";
import { SourceFile, WorkerError } from "../../common/workertypes";
import { Shortcut } from "../shortcutbar";

export interface ProjectView {
    createDiv(parent: HTMLElement): HTMLElement;
    setVisible?(showing: boolean): void;
    refresh(moveCursor: boolean): void;
    tick?(): void;
    reset?(): void; // machine was reset: drop accumulated run data
    getPath?(): string;
    getValue?(): string;
    getSelectionText?(): string;
    setText?(text: string): void;
    setData?(data: any): void;
    insertLinesBefore?(text: string): void;
    getCursorPC?(): number;
    getSourceFile?(): SourceFile;
    setGutterBytes?(line: number, s: string): void;
    markErrors?(errors: WorkerError[]): void;
    clearErrors?(): void;
    setTimingResult?(result: CodeAnalyzer): void;
    recreateOnResize?: boolean;
    undoStep?(): void;
    redoStep?(): void;
    flushChanges?(): void;
    setAssetRange?(id: string, from: number, to: number): void;
    getAssetText?(id: string): string | null;
    replaceAssetText?(id: string, text: string): void;
    clearAssetRanges?(): void;
    getShortcuts?(): Shortcut[];  // context-sensitive shortcuts for the bottom bar
};

/** [c64lp] A view that supplies the content of the shared SECONDARY toolbar:
 *  one bar inside the workspace body (modeled on the IDE editor bar) whose
 *  position and look are the same for every panel — each panel only provides
 *  its own label and its own pertinent commands. */
export interface PanelToolbarProvider {
    panelToolbarLabel(): string;
    buildPanelToolbar(host: HTMLElement): void;
}

// detect mobile (https://stackoverflow.com/questions/3514784/what-is-the-best-way-to-detect-a-mobile-device)
export var isMobileDevice = typeof window !== "undefined" && Boolean(window.matchMedia && window.matchMedia("only screen and (max-width: 760px)").matches);

export function newDiv(parent?, cls?: string) {
    var div = $(document.createElement("div"));
    if (parent) div.appendTo(parent)
    if (cls) div.addClass(cls);
    return div;
}

