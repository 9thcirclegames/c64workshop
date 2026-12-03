import { FileData } from "../common/workertypes";
import { byteArrayToString, stringToByteArray } from "../common/util";
import { C64WorkspaceConfig } from "../common/pipeline/workspaceconfig";
import {
    CreateWorkspaceRequest,
    WorkspaceFileEntry,
    WorkspaceSnapshot,
    WorkspaceSummary,
} from "../common/workspaceapi";
import { CodeProject, ProjectFilesystem } from "./project";

function encodeBytesBase64(bytes: Uint8Array): string {
    return btoa(byteArrayToString(bytes));
}

function decodeBytesBase64(b64: string): Uint8Array {
    return stringToByteArray(atob(b64));
}

async function apiFetchJson<T>(pathSuffix: string, init?: RequestInit): Promise<T> {
    const primaryUrl = `/api/workspaces${pathSuffix}`;
    const headers: Record<string, string> = {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...((init?.headers as Record<string, string>) || {}),
    };

    const resp = await fetch(primaryUrl, { ...init, headers });

    let body: any = null;
    const text = await resp.text();
    if (text) {
        try {
            body = JSON.parse(text);
        } catch {
            body = null;
        }
    }

    if (!resp.ok) {
        const errMsg = body?.error || `Workspace request failed (${resp.status})`;
        const err = new Error(errMsg) as Error & { status?: number; code?: string };
        err.status = resp.status;
        err.code = body?.code;
        throw err;
    }

    return body as T;
}

export async function fetchWorkspaceList(): Promise<WorkspaceSummary[]> {
    const res = await apiFetchJson<{ workspaces: WorkspaceSummary[] }>("");
    return Array.isArray(res?.workspaces) ? res.workspaces : [];
}

export async function fetchWorkspaceSnapshot(workspaceId: string): Promise<WorkspaceSnapshot> {
    const clean = workspaceId.replace(/^\/+|\/+$/g, "");
    return apiFetchJson<WorkspaceSnapshot>(`/${clean}`);
}

export async function createServerWorkspace(req: CreateWorkspaceRequest): Promise<WorkspaceSnapshot> {
    return apiFetchJson<WorkspaceSnapshot>("", {
        method: "POST",
        body: JSON.stringify(req),
    });
}

export async function updateServerWorkspaceConfig(
    workspaceId: string,
    patch: Record<string, any>
): Promise<{ summary: WorkspaceSummary; config: C64WorkspaceConfig; rawJson: string }> {
    const clean = workspaceId.replace(/^\/+|\/+$/g, "");
    return apiFetchJson(`/${clean}/config`, {
        method: "PUT",
        body: JSON.stringify(patch),
    });
}

export async function deleteServerWorkspace(workspaceId: string): Promise<void> {
    const clean = workspaceId.replace(/^\/+|\/+$/g, "");
    await apiFetchJson(`/${clean}`, { method: "DELETE" });
}

export interface ServerWorkspaceFsCallbacks {
    onReadOnlyEdit?: (path: string) => void;
    onSaveError?: (path: string, error: Error) => void;
}

interface PendingWrite {
    version: number;
    data: FileData;
    createOnly: boolean;
    error?: Error;
}

function copyFileData(data: FileData): FileData {
    return data instanceof Uint8Array ? new Uint8Array(data) : data;
}

function isAmbiguousFailure(error: Error): boolean {
    const status = (error as Error & { status?: number }).status;
    return status == null || status >= 500;
}

export class ServerWorkspaceFilesystem implements ProjectFilesystem {
    summary: WorkspaceSummary;
    config: C64WorkspaceConfig;
    private files = new Map<string, FileData>();
    private folders = new Set<string>();
    private pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private pendingPromises = new Map<string, Promise<void>>();
    private dirty = new Map<string, PendingWrite>();
    private blockedPaths = new Map<string, Error>();
    private nextVersion = 0;
    private structuralTail: Promise<void> = Promise.resolve();
    private structuralPending = 0;
    private updateListeners: Array<(path: string) => void> = [];
    modifiedInMemory = false;

    constructor(snapshot: WorkspaceSnapshot, private callbacks: ServerWorkspaceFsCallbacks = {}) {
        this.summary = snapshot.summary;
        this.config = snapshot.config;
        for (const folder of snapshot.folders || []) {
            this.folders.add(folder);
        }
        for (const entry of snapshot.files || []) {
            this.files.set(entry.path, decodeWorkspaceEntry(entry));
        }
    }

    get workspaceId(): string {
        return this.summary.id;
    }

    get readOnly(): boolean {
        return this.summary.readOnly;
    }

    hasUnsavedChanges(): boolean {
        return this.modifiedInMemory || this.dirty.size > 0 || this.pendingTimers.size > 0 ||
            this.pendingPromises.size > 0 || this.blockedPaths.size > 0 || this.structuralPending > 0;
    }

    getFolders(): string[] {
        return Array.from(this.folders).sort((a, b) => a.localeCompare(b));
    }

    /** A detached snapshot, including unsaved edits, suitable for duplication. */
    getCachedFileEntries(): Array<{ path: string; data: FileData }> {
        return Array.from(this.files, ([path, data]) => ({ path, data: copyFileData(data) }));
    }

    populateProject(project: CodeProject): void {
        project.filedata = {};
        for (const [path, data] of this.files.entries()) {
            project.filedata[path] = data;
        }
    }

    async getFileData(path: string): Promise<FileData> {
        const clean = path.replace(/^\/+/, "");
        if (this.files.has(clean)) {
            return this.files.get(clean)!;
        }
        return null;
    }

    async setFileData(path: string, data: FileData): Promise<void> {
        const clean = path.replace(/^\/+/, "");
        data = copyFileData(data);
        this.files.set(clean, data);
        this.recordParentFolders(clean);

        if (this.summary.readOnly) {
            this.modifiedInMemory = true;
            this.callbacks.onReadOnlyEdit?.(clean);
            return;
        }

        const previous = this.dirty.get(clean);
        this.dirty.set(clean, { version: ++this.nextVersion, data, createOnly: previous?.createOnly || false, error: previous?.error || this.blockedError(clean) });
        this.scheduleDebouncedWrite(clean);
    }

    onFileSystemUpdate(callback: (path: string) => void): void {
        this.updateListeners.push(callback);
    }

    private recordParentFolders(filePath: string): void {
        const parts = filePath.split("/").filter(Boolean);
        let acc = "";
        for (let i = 0; i < parts.length - 1; i++) {
            acc = acc ? `${acc}/${parts[i]}` : parts[i];
            this.folders.add(acc);
        }
    }

    private scheduleDebouncedWrite(path: string): void {
        const prev = this.pendingTimers.get(path);
        if (prev) clearTimeout(prev);
        this.pendingTimers.delete(path);
        if (this.structuralPending || this.dirty.get(path)?.error) return;
        const timer = setTimeout(() => {
            this.pendingTimers.delete(path);
            if (!this.structuralPending) this.persistLatest(path).catch(() => {});
        }, 250);
        this.pendingTimers.set(path, timer);
    }

    async writeFileImmediate(path: string, data: FileData, createOnly = false): Promise<void> {
        const clean = path.replace(/^\/+/, "");
        if (createOnly && this.files.has(clean)) throw new Error(`File "${clean}" already exists in the workspace cache.`);
        data = copyFileData(data);
        this.files.set(clean, data);
        this.recordParentFolders(clean);
        if (this.readOnly) {
            this.modifiedInMemory = true;
            this.callbacks.onReadOnlyEdit?.(clean);
            throw new Error("Cannot persist changes to a read-only workspace.");
        }
        const previous = this.dirty.get(clean);
        const write: PendingWrite = { version: ++this.nextVersion, data, createOnly: createOnly || (!!previous?.error && previous.createOnly), error: previous?.error || this.blockedError(clean) };
        this.dirty.set(clean, write);
        const prev = this.pendingTimers.get(clean);
        if (prev) {
            clearTimeout(prev);
            this.pendingTimers.delete(clean);
        }
        if (this.structuralPending) {
            const error = new Error("A workspace operation is in progress; the edit remains unsaved.");
            write.error = error;
            throw error;
        }
        await this.enqueueWrite(clean, write);
    }

    private enqueueWrite(path: string, write: PendingWrite, keepalive = false): Promise<void> {
        const previous = this.pendingPromises.get(path);
        const operation = (async () => {
            if (previous) await previous;
            const current = this.dirty.get(path);
            if (current?.error) throw current.error;
            try {
                await this.sendFileToServer(path, write.data, write.createOnly, keepalive);
                if (this.dirty.get(path)?.version === write.version) this.dirty.delete(path);
                else if (write.createOnly && this.dirty.has(path)) this.dirty.get(path)!.createOnly = false;
            } catch (reason) {
                const error = reason instanceof Error ? reason : new Error(String(reason));
                const pending = this.dirty.get(path);
                if (pending) {
                    pending.error = error;
                    if (write.createOnly) pending.createOnly = true;
                }
                // A disconnected request can still finish on the server after
                // a later write. Do not retry until its outcome is reconciled.
                if ((error as Error & { status?: number }).status == null) this.blockedPaths.set(path, error);
                try { this.callbacks.onSaveError?.(path, error); } catch { /* Reporting must not mask the save failure. */ }
                throw error;
            }
        })();
        this.pendingPromises.set(path, operation);
        operation.then(() => {
            if (this.pendingPromises.get(path) === operation) this.pendingPromises.delete(path);
        }, () => {
            if (this.pendingPromises.get(path) === operation) this.pendingPromises.delete(path);
        });
        return operation;
    }

    private async persistLatest(path: string, keepalive = false): Promise<void> {
        let active = this.pendingPromises.get(path);
        while (active) {
            await active;
            if (this.pendingPromises.get(path) === active) break;
            active = this.pendingPromises.get(path);
        }
        const pending = this.dirty.get(path);
        if (!pending) return;
        if (pending.error) throw pending.error;
        await this.enqueueWrite(path, pending, keepalive);
    }

    private async sendFileToServer(
        path: string,
        data: FileData,
        createOnly: boolean,
        keepalive = false
    ): Promise<WorkspaceFileEntry> {
        const cleanId = this.summary.id.replace(/^\/+|\/+$/g, "");
        const isBin = data instanceof Uint8Array;
        const payload = {
            path,
            encoding: isBin ? "base64" : "utf8",
            data: isBin ? encodeBytesBase64(data) : String(data ?? ""),
            createOnly,
        };
        return apiFetchJson<WorkspaceFileEntry>(`/${cleanId}/file`, {
            method: "PUT",
            body: JSON.stringify(payload),
            keepalive,
        });
    }

    async flushPendingWrites(keepalive = false): Promise<void> {
        if (this.structuralPending) await this.structuralTail;
        if (this.readOnly && this.modifiedInMemory) throw new Error("Read-only workspace edits are retained in memory but cannot be saved.");
        await this.flushWrites(keepalive);
        if (this.blockedPaths.size) throw new Error("A workspace operation has an uncertain outcome; reload or reconcile the affected files before retrying.");
    }

    private async flushWrites(keepalive = false): Promise<void> {
        if (this.readOnly) return;
        for (const timer of this.pendingTimers.values()) clearTimeout(timer);
        this.pendingTimers.clear();
        // Wait for every file even if one fails; retain and report failures.
        const paths = new Set([...this.dirty.keys(), ...this.pendingPromises.keys()]);
        const results = await Promise.all(Array.from(paths, async path => {
            try {
                do { await this.persistLatest(path, keepalive); }
                while (this.dirty.has(path) || this.pendingPromises.has(path));
                return null;
            } catch (error) { return error; }
        }));
        const failure = results.find(error => error != null);
        if (failure) throw failure;
    }

    /** Explicitly retry failed ordinary saves; create-only failures require reconciliation. */
    async retryPendingWrites(): Promise<void> {
        if (this.structuralPending) await this.structuralTail;
        if (this.readOnly && this.modifiedInMemory) throw new Error("Read-only workspace edits are retained in memory but cannot be saved.");
        for (const pending of this.dirty.values()) {
            if (pending.error && pending.createOnly) throw new Error("A create-only save failed; reconcile the server state before retrying.");
        }
        if (this.blockedPaths.size) throw new Error("A workspace operation has an uncertain outcome; reload or reconcile the affected files before retrying.");
        for (const pending of this.dirty.values()) pending.error = undefined;
        await this.flushWrites();
    }

    private runStructural<T>(operation: () => Promise<T>): Promise<T> {
        this.structuralPending++;
        const run = this.structuralTail.then(async () => {
            if (this.blockedPaths.size) throw new Error("A workspace operation has an uncertain outcome; reload or reconcile the affected files before continuing.");
            await this.flushWrites();
            return operation();
        });
        this.structuralTail = run.then(() => {}, () => {});
        return run.then(result => {
            this.finishStructural();
            return result;
        }, error => {
            this.finishStructural();
            throw error;
        });
    }

    private finishStructural(): void {
        this.structuralPending--;
        if (!this.structuralPending) {
            for (const path of this.dirty.keys()) this.scheduleDebouncedWrite(path);
        }
    }

    private blockedError(path: string): Error | undefined {
        for (const [prefix, error] of this.blockedPaths) {
            if (path === prefix || path.startsWith(prefix + "/")) return error;
        }
        return undefined;
    }

    private blockPath(path: string, error: Error): void {
        this.blockedPaths.set(path, error);
        for (const [name, pending] of this.dirty) {
            if (name === path || name.startsWith(path + "/")) {
                pending.error = error;
                try { this.callbacks.onSaveError?.(name, error); } catch { /* Preserve the original failure. */ }
            }
        }
    }

    async createFolder(folderPath: string): Promise<string> {
        return this.runStructural(async () => {
            const cleanId = this.summary.id.replace(/^\/+|\/+$/g, "");
            const res = await apiFetchJson<{ path: string }>(`/${cleanId}/folder`, {
                method: "POST",
                body: JSON.stringify({ path: folderPath }),
            });
            this.recordParentFolders(res.path + "/_");
            this.folders.add(res.path);
            return res.path;
        });
    }

    async renameEntry(
        oldPath: string,
        newPath: string
    ): Promise<{ oldPath: string; newPath: string; updatedMain?: string }> {
        return this.runStructural(async () => {
            const cleanId = this.summary.id.replace(/^\/+|\/+$/g, "");
            let res: { oldPath: string; newPath: string; updatedMain?: string };
            try {
                res = await apiFetchJson(`/${cleanId}/rename`, {
                    method: "POST",
                    body: JSON.stringify({ oldPath, newPath }),
                });
            } catch (reason) {
                const error = reason instanceof Error ? reason : new Error(String(reason));
                if (isAmbiguousFailure(error)) {
                    this.blockPath(oldPath.replace(/^\/+/, ""), error);
                    this.blockPath(newPath.replace(/^\/+/, ""), error);
                }
                throw error;
            }

            const prefix = res.oldPath + "/";
            const moving = Array.from(this.files.keys()).filter(k => k === res.oldPath || k.startsWith(prefix));
            for (const oldName of moving) {
                const newName = res.newPath + oldName.slice(res.oldPath.length);
                if (this.files.has(newName) && !moving.includes(newName)) {
                    const error = new Error(`Concurrent edits conflict with the renamed path "${newName}"; reconcile them before saving.`);
                    this.blockPath(res.oldPath, error);
                    this.blockPath(res.newPath, error);
                    throw error;
                }
            }
            for (const oldName of moving) {
                const pending = this.dirty.get(oldName);
                if (pending) {
                    this.dirty.delete(oldName);
                    this.dirty.set(res.newPath + oldName.slice(res.oldPath.length), pending);
                }
            }
            if (this.files.has(res.oldPath)) {
                const val = this.files.get(res.oldPath)!;
                this.files.delete(res.oldPath);
                this.files.set(res.newPath, val);
                this.recordParentFolders(res.newPath);
            } else {
                for (const [k, v] of Array.from(this.files.entries())) {
                    if (k.startsWith(prefix)) {
                        this.files.delete(k);
                        const mapped = res.newPath + k.slice(res.oldPath.length);
                        this.files.set(mapped, v);
                    }
                }
                for (const f of Array.from(this.folders)) {
                    if (f === res.oldPath || f.startsWith(prefix)) {
                        this.folders.delete(f);
                        this.folders.add(res.newPath + f.slice(res.oldPath.length));
                    }
                }
                this.recordParentFolders(res.newPath + "/_");
            }

            if (res.updatedMain) {
                this.summary = { ...this.summary, main: res.updatedMain };
                this.config = { ...this.config, main: res.updatedMain };
                if (this.dirty.has("c64workspace.json")) {
                    this.blockPath("c64workspace.json", new Error("The workspace config changed during rename; reconcile the unsaved config before saving."));
                } else {
                    const raw = this.files.get("c64workspace.json");
                    if (typeof raw === "string") {
                        try { this.files.set("c64workspace.json", JSON.stringify({ ...JSON.parse(raw), main: res.updatedMain }, null, 2) + "\n"); } catch { /* Leave an unreadable cached config intact. */ }
                    }
                }
            }
            return res;
        });
    }

    async deleteEntry(targetPath: string): Promise<void> {
        targetPath = targetPath.replace(/^\/+/, "");
        return this.runStructural(async () => {
            const cleanId = this.summary.id.replace(/^\/+|\/+$/g, "");
            try {
                await apiFetchJson(`/${cleanId}/entry?path=${encodeURIComponent(targetPath)}`, { method: "DELETE" });
            } catch (reason) {
                const error = reason instanceof Error ? reason : new Error(String(reason));
                if (isAmbiguousFailure(error)) this.blockPath(targetPath, error);
                throw error;
            }
            const prefix = targetPath + "/";
            const modified = Array.from(this.dirty.keys()).filter(k => k === targetPath || k.startsWith(prefix));
            if (modified.length) this.blockPath(targetPath, new Error("The entry was deleted while it was being edited; reconcile the newer edit retained in memory before saving."));
            if (!this.dirty.has(targetPath)) this.files.delete(targetPath);
            this.folders.delete(targetPath);
            for (const k of Array.from(this.files.keys())) {
                if (k.startsWith(prefix) && !this.dirty.has(k)) this.files.delete(k);
            }
            for (const f of Array.from(this.folders)) {
                if (f.startsWith(prefix)) this.folders.delete(f);
            }
        });
    }

    async updateConfig(patch: Record<string, any>): Promise<{ summary: WorkspaceSummary; config: C64WorkspaceConfig; rawJson: string }> {
        return this.runStructural(async () => {
            let res: { summary: WorkspaceSummary; config: C64WorkspaceConfig; rawJson: string };
            try {
                res = await updateServerWorkspaceConfig(this.summary.id, patch);
            } catch (reason) {
                const error = reason instanceof Error ? reason : new Error(String(reason));
                if (isAmbiguousFailure(error)) this.blockPath("c64workspace.json", error);
                throw error;
            }
            this.summary = res.summary;
            this.config = res.config;
            if (this.dirty.has("c64workspace.json")) {
                this.blockPath("c64workspace.json", new Error("The workspace config changed during a settings update; reconcile the unsaved config before saving."));
            } else {
                this.files.set("c64workspace.json", res.rawJson);
            }
            return res;
        });
    }
}

export function decodeWorkspaceEntry(entry: WorkspaceFileEntry): FileData {
    if (entry.encoding === "base64") {
        return decodeBytesBase64(entry.data);
    }
    return entry.data;
}
