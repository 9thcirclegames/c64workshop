
import localforage from "localforage";
import { Platform } from "../common/baseplatform";
import { parseWorkspaceConfig } from "../common/pipeline/workspaceconfig";
import { bytesToFileData, fetchWithBinary, getBasePlatform } from "../common/util";
import { FileProvider, buildWorkerMessage, getListingForFile, mergeSegments, processListings, resolveDependencies, resolveWorkspaceDiskFiles, stripLocalPath } from "../common/projectcore";
import { BuildArgLists, BuildArtifacts, BuildSymbolLists, CodeListing, CodeListingMap, Dependency, FileData, Segment, WorkerErrorResult, WorkerItemUpdate, WorkerMessage, WorkerOutputResult, WorkerResult, isErrorResult, isOutputResult } from "../common/workertypes";

export interface ProjectFilesystem {
  getFileData(path: string): Promise<FileData>;
  setFileData(path: string, data: FileData): Promise<void>;
  writeFileImmediate?(path: string, data: FileData): Promise<void>;
  onFileSystemUpdate(callback: (path: string) => void): void;
}

// Encode one component at a time so an include cannot escape the workspace.
function safeExamplePath(path: string): string | null {
  try {
    const parts = path.split('/').map(decodeURIComponent);
    if (parts.some(part => !part || part === '.' || part === '..' || /[\/%\\\x00-\x1f\x7f]/.test(part))) return null;
    return parts.map(encodeURIComponent).join('/');
  } catch {
    return null;
  }
}

/** Return the examples directory containing a same-origin imported file, if safe. */
export function getExamplesWorkspacePrefix(importURL: string, baseURL: string): string | null {
  try {
    const base = new URL(baseURL);
    const imported = new URL(importURL, base);
    if (!/^https?:$/.test(base.protocol) || imported.origin !== base.origin || imported.username || imported.password) return null;
    const parts = imported.pathname.split('/');
    if (parts.length < 4 || parts[0] !== '' || parts[1] !== 'examples') return null;
    const relative = safeExamplePath(parts.slice(2).join('/'));
    if (!relative) return null;
    const safeParts = relative.split('/');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(safeParts[0])) return null;
    return '/examples/' + safeParts.slice(0, -1).join('/');
  } catch {
    return null;
  }
}

export class WebPresetsFileSystem implements ProjectFilesystem {
  preset_id: string;
  private examplesPrefix?: string;
  constructor(platform_id: string, examplesPrefix?: string | null) {
    this.preset_id = getBasePlatform(platform_id); // remove .suffix from preset name
    if (examplesPrefix != null) {
      // Reuse the URL validator for caller-provided prefixes as well as imports.
      const cleanPrefix = examplesPrefix.replace(/\/$/, '');
      const validated = getExamplesWorkspacePrefix(cleanPrefix + '/file', 'http://localhost/');
      if (!validated || validated !== cleanPrefix) throw new Error('Invalid examples workspace prefix');
      this.examplesPrefix = validated;
    }
  }
  async getRemoteFile(path: string): Promise<FileData> {
    // always fetch bytes, then sniff the content -- the extension alone can't
    // tell a binary resource (e.g. .vgr3) from text
    const data = await fetchWithBinary(path, 'arraybuffer');
    return data instanceof Uint8Array ? bytesToFileData(path, data) : data;
  }
  async getFileData(path: string): Promise<FileData> {
    const clean = path.replace(/^\/+/, "");
    if (this.examplesPrefix) {
      const relative = safeExamplePath(clean);
      if (!relative) return null;
      const url = `${this.examplesPrefix}/${relative}`;
      // A scoped lookup must not follow redirects to a different origin.
      const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
      if (response.status === 403 || response.status === 404) return null;
      if (!response.ok) throw new Error('Error ' + response.status + ' loading ' + url);
      return bytesToFileData(path, new Uint8Array(await response.arrayBuffer()));
    }
    return this.getRemoteFile("examples/" + clean);
  }
  async setFileData(path: string, data: FileData): Promise<void> {
    // not implemented
  }
  onFileSystemUpdate(callback: (path: string) => void): void {
    // not implemented
  }
}

export class NullFilesystem implements ProjectFilesystem {
  gets = [];
  sets = [];
  getFileData(path: string): Promise<FileData> {
    this.gets.push(path);
    return null;
  }
  setFileData(path: string, data: FileData): Promise<void> {
    this.sets.push(path);
    return;
  }
  onFileSystemUpdate(callback: (path: string) => void): void {
    // not implemented
  }
}

export class OverlayFilesystem implements ProjectFilesystem {
  basefs: ProjectFilesystem;
  overlayfs: ProjectFilesystem;
  constructor(basefs: ProjectFilesystem, overlayfs: ProjectFilesystem) {
    this.basefs = basefs;
    this.overlayfs = overlayfs;
  }
  async getFileData(path: string): Promise<FileData> {
    var data = await this.overlayfs.getFileData(path);
    if (data == null) {
      return this.basefs.getFileData(path);
    } else {
      return data;
    }
  }
  async setFileData(path: string, data: FileData): Promise<void> {
    await this.overlayfs.setFileData(path, data);
    return this.basefs.setFileData(path, data);
  }
  onFileSystemUpdate(callback: (path: string) => void): void {
    this.overlayfs.onFileSystemUpdate(callback);
    this.basefs.onFileSystemUpdate(callback);
  }
}

export class LocalForageFilesystem implements ProjectFilesystem {
  store: any;
  constructor(store: any) {
    this.store = store;
  }
  async getFileData(path: string): Promise<FileData> {
    return this.store.getItem(path);
  }
  async setFileData(path: string, data: FileData): Promise<void> {
    return this.store.setItem(path, data);
  }
  onFileSystemUpdate(callback: (path: string) => void): void {
    // not implemented
  }
}

type BuildResultCallback = (result: WorkerResult) => void;
type BuildStatusCallback = (busy: boolean) => void;
type IterateFilesCallback = (path: string, data: FileData) => void;

export interface GeneratedProjectFile {
  path: string;
  data: FileData;
  format?: string;
  listingKey?: string;
}

function isEmptyString(text: FileData) {
  return typeof text == 'string' && text.trim && text.trim().length == 0;
}

export class CodeProject {
  filedata: { [path: string]: FileData } = {};
  generatedFiles: { [path: string]: GeneratedProjectFile } = {};
  listings: CodeListingMap;
  segments: Segment[];
  artifacts: BuildArtifacts = null;
  mainPath: string;
  pendingWorkerMessages = 0;
  tools_preloaded = {};
  worker: Worker;
  platform_id: string;
  platform: Platform;
  isCompiling: boolean = false;
  filename2path = {}; // map stripped paths to full paths
  filesystem: ProjectFilesystem;
  private persistedWriteVersions = new Map<string, number>();
  dataItems: WorkerItemUpdate[];
  remoteTool?: string;
  // per-project build overrides, applied under the source's own directives.
  // Set via setBuildOverrides(); no settings UI yet.
  buildSymbols?: BuildSymbolLists;
  buildArgs?: BuildArgLists;

  callbackBuildResult: BuildResultCallback;
  callbackBuildStatus: BuildStatusCallback;
  onFileChanged: (path: string, data: FileData) => void;
  // pending ad-hoc worker queries (queryWorker), keyed by qid
  pendingQueries: { [qid: number]: (result: WorkerResult) => void } = {};
  queryCounter = 0;

  constructor(worker, platform_id: string, platform, filesystem: ProjectFilesystem) {
    this.worker = worker;
    this.platform_id = platform_id;
    this.platform = platform;
    this.filesystem = filesystem;

    worker.onmessage = (e) => {
      this.receiveWorkerMessage(e.data);
    };

    worker.onerror = (e) => {
      // The worker died (a toolchain that would not load, say). Report it
      // instead of waiting forever for a build result that never arrives.
      console.error('worker error', e.message || e);
      this.pendingWorkerMessages = 0;
      this.isCompiling = false;
      if (this.callbackBuildStatus) this.callbackBuildStatus(false);
      var msg = e.message || 'Worker error';
      this.callbackBuildResult?.({ errors: [{ line: 0, msg: msg }] });
    };

    filesystem.onFileSystemUpdate(async (path: string) => {
      if (path in this.filedata) {
        var data = await this.filesystem.getFileData(path);
        if (data != null) {
          this.updateFile(path, data);
          if (this.onFileChanged) this.onFileChanged(path, data);
        }
      }
    });
  }

  receiveWorkerMessage(data: WorkerResult) {
    // ad-hoc query responses (queryWorker) are tagged with a qid
    if (data && (data as any).qid != null) {
      var qfn = this.pendingQueries[(data as any).qid];
      if (qfn) {
        delete this.pendingQueries[(data as any).qid];
        qfn(data);
      }
      return;
    }
    var notfinal = this.pendingWorkerMessages > 1;
    if (notfinal) {
      this.sendBuild();
      this.pendingWorkerMessages = 1;
    } else {
      if (this.callbackBuildStatus) this.callbackBuildStatus(false);
      if (!this.isCompiling) { console.log(this.pendingWorkerMessages); console.trace(); } // debug compile problems
      this.isCompiling = false;
      this.pendingWorkerMessages = 0;
    }
    if (data && isOutputResult(data)) {
      this.processBuildResult(data);
    } else if (isErrorResult(data)) {
      this.processBuildListings(data);
    }
    this.callbackBuildResult(data);
  }

  /**
   * Send an ad-hoc message to the worker and await its (qid-tagged) response.
   * Used for non-build queries like readshared/listshared. Resolves with the
   * raw WorkerResult, or null on timeout.
   */
  queryWorker<T extends WorkerResult>(msg: WorkerMessage): Promise<T | null> {
    return new Promise((resolve) => {
      var qid = ++this.queryCounter;
      this.pendingQueries[qid] = (result) => {
        clearTimeout(timer);
        resolve(result as T);
      };
      var timer = setTimeout(() => {
        delete this.pendingQueries[qid];
        resolve(null);
      }, 15000);
      msg.qid = qid;
      this.worker.postMessage(msg);
    });
  }

  getToolForFilename(path) {
    if (this.remoteTool) {
      return "remote:" + this.remoteTool;
    }
    if (path && path === this.mainPath && typeof this.filedata['c64workspace.json'] === 'string') {
      try {
        const wsCfg = parseWorkspaceConfig(this.filedata['c64workspace.json'] as string);
        if (wsCfg.assembler) return wsCfg.assembler;
      } catch {
        // fall through to filename-based detection
      }
    }
    return this.platform.getToolForFilename(path);
  }

  preloadTool(tool: string) {
    if (tool && !this.tools_preloaded[tool]) {
      this.worker.postMessage({ preload: tool, platform: this.platform_id });
      this.tools_preloaded[tool] = true;
    }
  }

  /** Files are read through the project cache, then the filesystem. */
  fileProvider: FileProvider = {
    readFile: async (path: string) => (await this.loadFiles([path]))[0]?.data ?? null,
  };

  async loadFileDependencies(text: string): Promise<Dependency[]> {
    const deps = await resolveDependencies(this.fileProvider, this.mainPath, text, this.platform_id,
      (path) => this.getToolForFilename(path));
    await resolveWorkspaceDiskFiles(this.fileProvider, this.filedata['c64workspace.json'], deps);
    return deps;
  }

  okToSend(): boolean {
    return this.pendingWorkerMessages++ == 0 && this.mainPath != null;
  }

  updateFileInStore(path: string, text: FileData) {
    this.filesystem.setFileData(path, text);
  }

  buildWorkerMessage(depends: Dependency[]): WorkerMessage {
    var allDeps = depends ? depends.slice() : [];
    var wsData = this.filedata['c64workspace.json'];
    if (wsData != null && !allDeps.some((d) => d.filename === 'c64workspace.json')) {
      allDeps.push({
        path: 'c64workspace.json',
        filename: 'c64workspace.json',
        link: false,
        data: wsData,
      });
    }
    var { msg, filename2path, preloads } = buildWorkerMessage({
      mainPath: this.mainPath,
      mainData: this.getFile(this.mainPath),
      platformId: this.platform_id,
      getToolForFilename: (path) => this.getToolForFilename(path),
      symbols: this.buildSymbols,
      buildArgs: this.buildArgs,
      dataItems: this.dataItems,
    }, allDeps);
    Object.assign(this.filename2path, filename2path);
    for (var tool of preloads) this.preloadTool(tool);
    return msg;
  }

  // TODO: get local file as well as presets?
  async loadFiles(paths: string[]): Promise<Dependency[]> {
    var result: Dependency[] = [];
    var addResult = (path: string, data: FileData) => {
      result.push({
        path: path,
        filename: this.stripLocalPath(path),
        link: true,
        data: data
      });
    }
    for (var path of paths) {
      // look in cache
      if (path in this.filedata) { // found in cache?
        var data = this.filedata[path];
        if (data != null) {
          addResult(path, data);
        }
      } else {
        var data = await this.filesystem.getFileData(path);
        if (data != null) {
          this.filedata[path] = data; // do not update store, just cache
          addResult(path, data);
        } else {
          this.filedata[path] = null; // mark entry as invalid
        }
      }
    }
    return result;
  }

  getFile(path: string): FileData {
    return this.filedata[path];
  }

  // TODO: purge files not included in latest build?
  iterateFiles(callback: IterateFilesCallback) {
    for (var path in this.filedata) {
      callback(path, this.getFile(path));
    }
  }

  sendBuild() {
    if (!this.mainPath) throw Error("need to call setMainFile first");
    var maindata = this.getFile(this.mainPath);
    // if binary blob, just return it as ROM
    if (maindata instanceof Uint8Array) {
      this.isCompiling = true;
      this.receiveWorkerMessage({
        output: maindata,
        errors: [],
        listings: null,
        symbolmap: null,
        params: {}
      });
      return;
    }
    // otherwise, make it a string
    var text = typeof maindata === "string" ? maindata : '';
    return this.loadFileDependencies(text).then((depends) => {
      if (!depends) depends = [];
      var workermsg = this.buildWorkerMessage(depends);
      this.worker.postMessage(workermsg);
      this.isCompiling = true;
    });
  }

  updateFile(path: string, text: FileData) {
    if (this.filedata[path] == text) return; // unchanged, don't update
    this.updateFileInStore(path, text); // TODO: isBinary
    this.applyFileUpdate(path, text);
  };

  /** Import workflows must not report success until storage accepted the file. */
  async updateFilePersisted(path: string, text: FileData): Promise<void> {
    const original = this.filedata[path];
    const version = (this.persistedWriteVersions.get(path) || 0) + 1;
    this.persistedWriteVersions.set(path, version);
    if (this.filesystem.writeFileImmediate) {
      await this.filesystem.writeFileImmediate(path, text);
    } else {
      await this.filesystem.setFileData(path, text);
    }
    if (original !== text && this.persistedWriteVersions.get(path) === version && this.filedata[path] === original) {
      this.applyFileUpdate(path, text);
    }
  }

  private applyFileUpdate(path: string, text: FileData): void {
    this.filedata[path] = text;
    if (this.okToSend()) {
      if (this.callbackBuildStatus) this.callbackBuildStatus(true);
      this.sendBuild();
    }
  }

  setMainFile(path: string) {
    this.mainPath = path;
    if (this.callbackBuildStatus) this.callbackBuildStatus(true);
    this.sendBuild();
  }

  processBuildListings(data: WorkerOutputResult<any> | WorkerErrorResult) {
    // TODO: link listings with source files
    if (data.listings) {
      this.listings = data.listings;
      processListings(this.listings);
    }
  }

  processBuildResult(data: WorkerOutputResult<any>) {
    this.processBuildListings(data);
    this.processBuildSegments(data);
    this.artifacts = data.artifacts || null;
    this.updateGeneratedFiles();
  }

  private updateGeneratedFiles() {
    const next: { [path: string]: GeneratedProjectFile } = {};
    const outDir = (this.artifacts?.outputDir || 'build').replace(/^\/+|\/+$/g, '') || 'build';
    if (this.artifacts && Array.isArray(this.artifacts.entries)) {
      for (const entry of this.artifacts.entries) {
        const cleanName = entry.filename.replace(/^.*\//, '');
        if (!cleanName) continue;
        const genPath = `${outDir}/${cleanName}`;
        next[genPath] = {
          path: genPath,
          data: entry.data,
          format: entry.format,
        };
      }
    }
    if (this.listings) {
      for (const lstKey of Object.keys(this.listings)) {
        const lst = this.listings[lstKey];
        if (!lst) continue;
        const text = lst.text || lst.assemblyfile?.text || lst.sourcefile?.text;
        if (!text) continue;
        const cleanBase = lstKey.replace(/^.*\//, '');
        if (!cleanBase) continue;
        const cleanLst = /\.lst$/i.test(cleanBase)
          ? cleanBase
          : cleanBase.replace(/\.[^.]+$/, '') + '.lst';
        const genPath = `${outDir}/${cleanLst}`;
        if (next[genPath]) continue;
        next[genPath] = {
          path: genPath,
          data: text,
          format: 'lst',
          listingKey: lstKey,
        };
      }
    }
    this.generatedFiles = next;
  }

  getGeneratedFile(path: string): GeneratedProjectFile | undefined {
    return this.generatedFiles[path];
  }

  iterateGeneratedFiles(callback: (file: GeneratedProjectFile) => void) {
    for (const key of Object.keys(this.generatedFiles)) {
      callback(this.generatedFiles[key]);
    }
  }

  getArtifacts(): BuildArtifacts {
    return this.artifacts;
  }

  processBuildSegments(data: WorkerOutputResult<any>) {
    var native = this.platform.getMemoryMap && this.platform.getMemoryMap()["main"];
    this.segments = mergeSegments(native, data.segments);
  }

  getListings(): CodeListingMap {
    return this.listings;
  }

  // returns first listing in format [prefix].lst (TODO: could be better)
  getListingForFile(path: string): CodeListing {
    return getListingForFile(this.getListings(), path, this.mainPath);
  }

  stripLocalPath(path: string): string {
    return stripLocalPath(path, this.mainPath);
  }

  /**
   * Set per-project build overrides (symbols / raw args per phase). These are
   * layered above platform defaults but below the source's own //# directives,
   * matching the CLI's --define/--cflag/... options. Triggers a rebuild.
   */
  setBuildOverrides(symbols?: BuildSymbolLists, buildArgs?: BuildArgLists) {
    this.buildSymbols = symbols;
    this.buildArgs = buildArgs;
    if (this.okToSend()) this.sendBuild();
  }

  updateDataItems(items: WorkerItemUpdate[]) {
    this.dataItems = items;
    if (this.okToSend()) { // TODO? mainpath == null?
      this.sendBuild(); // TODO: don't need entire build?
    }
  }

}

export function createNewPersistentStore(storeid: string): LocalForage {
  var store = localforage.createInstance({
    name: "__" + storeid,
    version: 2.0
  });
  return store;
}
