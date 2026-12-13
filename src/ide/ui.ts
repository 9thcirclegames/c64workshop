
// 8bitworkshop IDE user interface

import * as localforage from "localforage";
import { BaseDebugPlatform, DebugEvalCondition, DebugSymbols, EmuState, isDebuggable, Platform, Preset } from "../common/baseplatform";
import { EmuHalt, installPageFocusHandlers, PLATFORMS, setHaltHandler } from "../common/emu";
import { BOOKS, bookFor, firstVisitDemo } from "../common/books";
import { PLATFORM_CONTROLS } from "../common/controls";
import { isAudioBlocked, isAudioMuted, onAudioMuteChange, onAudioStateChange, setAudioMuted } from "../common/audio";
import { installHDLHost } from "./hdlhost";
import { StateRecorderImpl } from "../common/recorder";
import {
  arrayCompare, byteArrayToString, byteArrayToUTF8, bytesToFileData, decodeQueryString, escapeHTML, getBasePlatform, getCookie, getFilenameForPath, getFilenamePrefix,
  getRootBasePlatform, getWithBinary, hex, isProbablyBinary, isProductionHost, loadScript, parseBool, stringToByteArray
} from "../common/util";
import { getSkeletonName, getPlatformToolHelpURL, getToolMeta, getToolVersionLabel, TOOL_META } from "../common/toolmeta";
import { getAppVersionLabel } from "../common/version";
import { PLATFORM_PARAMS } from "../worker/platforms";
import { hasErrors } from "../worker/listingutils";
import { CodeListingMap, FileData, WorkerError, WorkerResult, isErrorResult } from "../common/workertypes";
import { sourceLineStartPCs } from "../common/projectcore";
import { reportErrorToServer, reportInternalError } from "./errorreport";
import { importPlatform } from "../platform/_index";
import { alertError, alertInfo, fatalError, setWaitDialog } from "./dialogs";
import {
  loadSettings,
  onSettingsApplied,
  openSettings,
  setTabSizeSetting,
  toggleAsmGutterSetting,
  toggleLineNumbersSetting,
  toggleTabsToSpacesSetting,
  toVC64RuntimeConfig,
} from "./settings";
import { getPersistStatusMessage, getQuotaExceededMessage, requestPersistentStorage } from "./storage";
import { CodeProject, createNewPersistentStore, getExamplesWorkspacePrefix, LocalForageFilesystem, NullFilesystem, OverlayFilesystem, ProjectFilesystem, WebPresetsFileSystem } from "./project";
import { getRepos, parseGithubURL } from "./services";
import { getPresetFilters, getPresetFilterLabel, getWorkspaceCategoryFilters, resolvePresetFilter, PresetFilter, PRESET_FILTER_ALL, PRESET_FILTER_LOCAL_FILES, PRESET_FILTER_REPOSITORIES } from "./presetfilter";
import { _downloadCassetteFile, _downloadProjectZipFile, _downloadROMImage, _downloadSourceFile, _downloadSymFile, _getCassetteFunction, _recordVideo, _shareEmbedLink } from "./shareexport";
import { _importProjectFromGithub, _loginToGithub, _logoutOfGithub, _publishProjectToGithub, _pullProjectFromGithub, _pushProjectToGithub, _removeRepository, importProjectFromGithub } from "./sync";
import { Toolbar } from "./toolbar";
import { createUiIcon, renderGlyphIcons, UiIconName } from "./icons";
import { viewTip } from "./viewtips";
import { createProjectBrowser, ProjectBrowserFile } from "./projectbrowser";
import { createProjectExplorer, ExplorerEntry, syncExplorerActiveItem } from "./explorer";
import { archivePath } from "./projectfiles";
import { WorkspaceSummary, parseWorkspaceId } from "../common/workspaceapi";
import { DEFAULT_USER_WORKSPACE_CATEGORY, inferWorkspaceLanguage, parseWorkspaceConfig } from "../common/pipeline/workspaceconfig";
import { getStarterSourceForToolchain } from "../common/pipeline/workspacetemplates";
import {
  ServerWorkspaceFilesystem,
  createServerWorkspace,
  deleteServerWorkspace,
  fetchWorkspaceList,
  fetchWorkspaceSnapshot,
} from "./workspaceclient";
import {
  createNewFileForm,
  createNewFolderForm,
  createOpenWorkspaceBrowser,
  createWorkspaceSettingsForm,
} from "./workspacedialogs";
import { formatKey, Shortcut, initShortcutBar, setGlobalShortcutsFn, setViewShortcutsFn, setBarVisible, refreshShortcutBar } from "./shortcutbar";
import { openSearchDialog } from "./search/searchview";
import { resolveDebuggerTarget } from "./search/debuggerhit";
import { setProjectProvider } from "./search/projectsource";
import { searchService } from "./search/service";
import { AssetEditorView } from "./views/asseteditor";
import { ArtifactsView, downloadArtifactEntry, generateDefaultWorkspaceJson } from "./views/artifactsview";
import { BottomPanelProblem, BottomPanelView } from "./views/bottompanel";
import { isMobileDevice, ProjectView, PanelToolbarProvider } from "./views/baseviews";
import { AddressHeatMapView, BinaryFileView, BreakpointsView, MemoryMapView, MemoryView, ProbeLogView, ProbeSymbolView, RasterStackMapView, ScanlineIOView, VRAMMemoryView } from "./views/debugviews";
import { SpdView } from "./views/spdview"; // [c64lp] SpritePad .spd preview/export
// [c64lp] Wave 2B: C64 panels disaggregated into the Probes menu (c64lp/panels/ui.ts)
import { C64_PANEL_DEFS, C64PanelContext } from "../../c64lp/panels/ui";
import { platformHost } from "../../c64lp/panels/host";
import { setLocale as c64lpSetLocale, t as c64lpT } from "../../c64lp/i18n";
import { DisassemblerView, HeaderView, ListingView, PC_LINE_LOOKAHEAD, SourceEditor, setUppercaseOnly } from "./views/editors";
import { appendErrorHelp, appendErrorText } from "./views/errormarkup";
import { HELP_TOPICS, HelpView, helpTopicForView, parseHelpRoute } from "./views/helpview";
import { WikiPaneView } from "./views/wikiview";
import { ReferencePaneView } from "./views/referenceview";
import { resolveReferenceSectionId } from "../common/c64reference";
import { elementHelpTopicForFocus } from "./helptopics";
import { CallGraphView, DebugBrowserView } from "./views/treeviews";
import { ProjectWindows } from "./windows";
import { isRightPaneCollapsed, setRightPaneCollapsed, setupSplits, showTab } from "./layout";
export { isRightPaneCollapsed, setRightPaneCollapsed, setupSplits, showTab };
import { bpStore, canUseBreakpoints, resolveBreakpoints } from "./breakpoints";
import { CondFn } from "../common/breakcond";
import { findListingLocation as findListingLocationPure } from "./search/listinglocation";
import DOMPurify = require("dompurify");

// external libs (TODO)
declare var __BUILD_ID__: string; // defined by scripts/build.mjs
declare var Tour;
declare var $: JQueryStatic; // use browser jquery

// query string

interface UIQueryString {
  platform?: string;
  workspace?: string;
  options?: string;
  repo?: string;
  file?: string;
  electron?: string;
  importURL?: string;
  example?: string;
  githubURL?: string;
  localfs?: string;
  newfile?: string;
  embed?: string;
  ignore?: string;
  force?: string;
  highlight?: string;
  file0_name?: string;
  file0_data?: string;
  file0_type?: string;
  tool?: string;
}

/// EXPORTED GLOBALS (TODO: remove)

export var qs = decodeQueryString(window.location.search || '?') as UIQueryString;

export var platform_id: string;	// platform ID string (platform)
export var store_id: string;		// store ID string (repo || platform)
export var repo_id: string;		// repository ID (repo)
export var platform: Platform;		// emulator object
export var current_project: CodeProject;	// current CodeProject object
export var projectWindows: ProjectWindows;	// window manager
export var lastDebugState: EmuState;	// last debug state (object)

// private globals

var compparams;			// received build params from worker
var platform_name: string;	// platform name (after setPlatformUI)
var toolbar = $("#emulator_runtime_bar");
var uitoolbar: Toolbar;
var artifactsDockView: ArtifactsView = null;
var bottomPanelView: BottomPanelView = null;
var lastEditorFileId: string = null;
var activeWorkspaceFs: ServerWorkspaceFilesystem = null;
var cachedWorkspaces: WorkspaceSummary[] = [];
var selectedExplorerFolder: string = '';
var isWorkspaceClosed = false;
var pageHideBound = false;
var importedExamplePrefix: string = null;
const collapsedExplorerFolders = new Set<string>();
const PROBE_VIEW_IDS = new Set<string>(['#crtprobe', '#memprobe', '#scanlineio', '#probelog', '#symbols', '#callgraph']);
var stateRecorder: StateRecorderImpl;
// [c64lp] Wave 2B: shared C64 panel context, created lazily against the
// *current* `platform`. startPlatform() recreates the platform object, so the
// overlay hook must be (re)installed there (setupC64lpOverlayHook), never in
// the view-registration block which may run against a stale platform.
let c64lpCtx: C64PanelContext | null = null;
function getC64Ctx(): C64PanelContext {
  if (!c64lpCtx) {
    // [c64lp] no auto-recording on panel open (it made the replay bars and
    // the debug-info tab pop up and stay); panels run live, and the replay
    // timeline is enabled by the user through the existing controls
    c64lpCtx = new C64PanelContext(
      platformHost(platform_id, platform, stateRecorder),
      {
        openPC: openLocationForPC,
        // [c64lp] clickable addresses open the Memory Browser scrolled there
        openMemory: (addr: number) => {
          const mv = projectWindows.createOrShow('#memory') as any;
          if (mv && typeof mv.scrollToAddress === 'function') mv.scrollToAddress(addr);
        },
        // [c64lp] raw machine debug info (categories CPU/ZPRAM/Stack/PLA/CIA/
        // VIC/SID) for the "Stato interno" sond panel. On cores without
        // getDebugCategories (c64.vc64 iframe) fall back to the debug tree
        // (registers/cycles/config the iframe host exposes).
        debugCategories: () => {
          const p: any = platform;
          if (p.getDebugCategories) return p.getDebugCategories();
          if (p.getDebugTree) { try { return Object.keys(p.getDebugTree() || {}); } catch { return []; } }
          return [];
        },
        debugInfo: (cat: string, state: any) => {
          const p: any = platform;
          if (p.getDebugInfo) return p.getDebugInfo(cat, state);
          if (p.getDebugTree) {
            try {
              const v = p.getDebugTree()[cat];
              if (v == null) return null;
              return typeof v === 'string' ? v : JSON.stringify(v, (_k, val) => (typeof val === 'function' ? '[function]' : val), 2);
            } catch (e) { return String(e); }
          }
          return null;
        },
        saveState: () => {
          if (platform.saveState) return platform.saveState();
          const p: any = platform;
          if (p.getDebugTree) { try { return p.getDebugTree(); } catch { return null; } }
          return null;
        },
      }
    );
    c64lpCtx.overlayOn = !!(platform as any).c64lpOverlayOn;
    // [c64lp] sonde panels flip the overlay from their standard toolbar; this
    // callback keeps the platform flag (the per-frame draw gate) and the
    // top-toolbar toggle button in sync
    const panelCtx = c64lpCtx;
    panelCtx.overlayToggle = () => {
      const p: any = platform;
      p.c64lpOverlayOn = !p.c64lpOverlayOn;
      panelCtx.overlayOn = !!p.c64lpOverlayOn;
      const btn = document.getElementById('c64lp_overlay_toggle');
      if (btn) btn.setAttribute('aria-pressed', p.c64lpOverlayOn ? 'true' : 'false');
    };
    (window as any).__c64lpCtx = c64lpCtx;
  }
  return c64lpCtx;
}
function setupC64lpOverlayHook() {
  // [c64lp] called from startPlatform() right after the platform object is
  // created; updateVideoDebugger calls this hook once per frame
  (platform as any).c64lpOverlay = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if ((platform as any).c64lpOverlayOn) getC64Ctx().drawOverlay(ctx, w, h);
  };
}
var userPaused: boolean;		// did user explicitly pause?
var tabPausedEmulator = false;	// did a tab switch (mobile tab mode) pause the emulator?
var debugSessionActive: boolean;	// has the user entered a debug session? (drives debug shortcut chips)
var current_output: any;     // current ROM (or other object)
var current_preset: Preset;	// current preset object (if selected)
var selectedPresetFilter: string;	// category filter for the project selector
var store: LocalForage;			// persistent store

const isElectron = parseBool(qs.electron);
const isEmbed = parseBool(qs.embed);


type DebugCommandType = null
  | 'toline' | 'step' | 'stepout' | 'stepover'
  | 'tovsync' | 'stepback' | 'restart';

var debugTickPaused = false;
var recorderActive = false;
var lastViewClicked: string = null;
var lastDebugCommand: DebugCommandType = null;
var errorWasRuntime = false;
var lastBreakExpr = "c.PC == 0x6000";

export function getPlatformStore() {
  return store;
}
export function getCurrentProject() {
  return current_project;
}
export function getCurrentOutput() {
  return current_output;
}
export function getWorkerParams() {
  return compparams;
}

// editor styles and help URLs live in the tool registry (src/common/toolmeta.ts)

function newWorker(): Worker {
  // TODO: return new Worker("https://8bitworkshop.com.s3-website-us-east-1.amazonaws.com/dev/gen/worker/bundle.js");
  // The build id in the query string makes Firefox refetch the bundle after a
  // rebuild (hard reload doesn't cover workers); the worker reuses it for its
  // own fetches via cacheBust().
  return new Worker("./gen/worker/bundle.js" + (typeof __BUILD_ID__ != 'undefined' ? '?v=' + __BUILD_ID__ : ''));
}

const hasLocalStorage: boolean = function () {
  try {
    const key = "__some_random_key_you_are_not_going_to_use__";
    localStorage.setItem(key, key);
    var has = localStorage.getItem(key) == key;
    localStorage.removeItem(key);
    return has;
  } catch (e) {
    return false;
  }
}();

// wrapper for localstorage
class UserPrefs {
  setLastPreset(id: string) {
    if (hasLocalStorage && !isEmbed) {
      if (repo_id && platform_id && !isElectron)
        localStorage.setItem("__lastrepo_" + platform_id, repo_id);
      else
        localStorage.removeItem("__lastrepo_" + platform_id);
      localStorage.setItem("__lastplatform", platform_id);
      localStorage.setItem("__lastid_" + store_id, id);
    }
  }
  unsetLastPreset() {
    if (hasLocalStorage && !isEmbed) {
      delete qs.file;
      localStorage.removeItem("__lastid_" + store_id);
    }
  }
  getLastPreset() {
    return hasLocalStorage && !isEmbed && localStorage.getItem("__lastid_" + store_id);
  }
  setLastWorkspace(wsId: string) {
    if (hasLocalStorage && !isEmbed) {
      localStorage.setItem("__lastplatform", platform_id || "c64");
      localStorage.setItem("__lastworkspace", wsId);
    }
  }
  getLastWorkspace(): string | null {
    return (hasLocalStorage && !isEmbed && localStorage.getItem("__lastworkspace")) || null;
  }
  setPresetFilter(id: string) {
    if (hasLocalStorage && !isEmbed) localStorage.setItem("__presetfilter_" + platform_id, id);
  }
  getPresetFilter() {
    return hasLocalStorage && !isEmbed && localStorage.getItem("__presetfilter_" + platform_id);
  }
  getLastPlatformID() {
    return hasLocalStorage && !isEmbed && localStorage.getItem("__lastplatform");
  }
  getLastRepoID(platform: string) {
    return hasLocalStorage && !isEmbed && platform && localStorage.getItem("__lastrepo_" + platform);
  }
  // no platform has ever been loaded in this browser, so this is a first launch
  isFirstVisit() {
    return hasLocalStorage && !isEmbed && !localStorage.getItem("__lastplatform");
  }
  shouldCompleteTour() {
    return hasLocalStorage && !isEmbed && !localStorage.getItem("8bitworkshop.hello");
  }
  completedTour() {
    if (hasLocalStorage && !isEmbed) localStorage.setItem("8bitworkshop.hello", "true");
  }
  // we only nag about non-persistent storage once per browser
  shouldWarnAboutPersistence() {
    return hasLocalStorage && !isEmbed && !localStorage.getItem("8bitworkshop.persistwarn");
  }
  warnedAboutPersistence() {
    if (hasLocalStorage && !isEmbed) localStorage.setItem("8bitworkshop.persistwarn", "true");
  }
}

var userPrefs = new UserPrefs();

// Ask the browser to keep our IndexedDB data around.
// A denial is normal (Chrome/Safari decide on their own and never prompt), so
// we treat it as advice rather than an error, and only say it once.
// https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
async function requestPersistPermission(interactive: boolean, failureonly: boolean) {
  if (isElectron) {
    // desktop version stores files in the local filesystem
    interactive && alertInfo("The desktop version keeps your files in the \"8bitworkshop\" directory, so browser storage permissions don't apply.");
    return;
  }
  if (isEmbed) {
    // third-party frames are always denied, so don't even ask
    interactive && alertInfo("Embedded pages can't be granted persistent storage. Open C64 Workshop in its own tab to keep your edits.");
    return;
  }
  var status = await requestPersistentStorage();
  console.log("requestPersistPermission =", status);
  if (!interactive) return;
  if (status.persisted && failureonly) return; // nothing worth interrupting for
  // don't repeat the bad news on every new file, only when the user asks
  if (!status.persisted && failureonly) {
    if (!userPrefs.shouldWarnAboutPersistence()) return;
    userPrefs.warnedAboutPersistence();
  }
  alertInfo(getPersistStatusMessage(status, true));
}

var warnedQuotaExceeded = false;

async function storageQuotaExceeded() {
  if (warnedQuotaExceeded) return;
  warnedQuotaExceeded = true;
  // requesting persistence can expand the quota, so try that before complaining
  var status = await requestPersistentStorage();
  console.log("storageQuotaExceeded =", status);
  alertError(getQuotaExceededMessage(status));
}

function getCurrentPresetTitle(): string {
  if (activeWorkspaceFs)
    return activeWorkspaceFs.summary.name || current_project.mainPath || "ROM";
  if (!current_preset)
    return current_project.mainPath || "ROM";
  else
    return current_preset.title || current_preset.name || current_project.mainPath || "ROM";
}

async function newFilesystem() {
  if (!isEmbed && !isElectron) {
    if (qs.workspace === 'none') return new NullFilesystem();
    try {
      const snapshot = await fetchWorkspaceSnapshot(qs.workspace);
      activeWorkspaceFs = new ServerWorkspaceFilesystem(snapshot, {
        onReadOnlyEdit: () => refreshWindowList(),
        onSaveError: (path, error) => alertError('Could not save ' + escapeHTML(path) + ': ' + escapeHTML(error.message)),
      });
      qs.file = snapshot.summary.main;
      return activeWorkspaceFs;
    } catch (error) {
      isWorkspaceClosed = true;
      alertError('Could not open the workspace: ' + escapeHTML(String(error)));
      return new NullFilesystem();
    }
  }
  var basefs: ProjectFilesystem = new WebPresetsFileSystem(platform_id, importedExamplePrefix);
  if (isElectron) {
    console.log('using electron with local filesystem', alternateLocalFilesystem);
    return new OverlayFilesystem(basefs, alternateLocalFilesystem);
  } else if (qs.localfs != null) {
    return new OverlayFilesystem(basefs, await getLocalFilesystem(qs.localfs));
  } else {
    return new OverlayFilesystem(basefs, new LocalForageFilesystem(store));
  }
}

async function initProject() {
  var filesystem = await newFilesystem();
  current_project = new CodeProject(newWorker(), platform_id, platform, filesystem);
  if (activeWorkspaceFs) activeWorkspaceFs.populateProject(current_project);
  setProjectProvider(() => current_project);
  searchService.invalidate();
  current_project.remoteTool = qs.tool || null;
  const workspaceMainEl = ($("#workspace_main")[0] || $("#workspace")[0]) as HTMLElement;
  projectWindows = new ProjectWindows(workspaceMainEl, current_project);
  projectWindows.onActiveChanged = (id: string) => {
    if (id && !id.startsWith('#')) {
      const gen = current_project.getGeneratedFile(id);
      if (!gen && (current_project.getFile(id) != null || !(current_project.getListings() && id in current_project.getListings()))) {
        lastEditorFileId = id;
      }
    }
    syncNavigationState();
  };
  toolbar = $("#emulator_runtime_bar");
  current_project.callbackBuildResult = (result: WorkerResult) => {
    if (isErrorResult(result) && result.internal && isProductionHost()) {
      reportInternalError('worker', result.internal, { tool: result.internal.tool, platform: result.internal.platform });
    }
    setCompileOutput(result);
  };
  current_project.callbackBuildStatus = (busy: boolean) => {
    setBusyStatus(busy);
  };
  // Update file views when file contents change.
  current_project.onFileChanged = (path: string, data: FileData) => {
    if (typeof data === 'string') {
      searchService.onFileChanged(path, data);
    }
    var wnd = projectWindows.id2window[path];
    if (wnd) {
      if (wnd instanceof SourceEditor && typeof data === 'string') {
        wnd.setText(data);
      } else if (wnd instanceof BinaryFileView && data instanceof Uint8Array) {
        wnd.setData(data);
      } else {
        console.warn('onFileChanged: unknown view or data type');
      }
    }
    // Also refresh the asset editor if it's the active view.
    var assetWnd = projectWindows.id2window['#asseteditor'];
    if (assetWnd && assetWnd === projectWindows.getActive()) {
      assetWnd.refresh(true);
    }
  };
}

function setBusyStatus(busy: boolean) {
  if (busy) {
    toolbar.addClass("is-busy");
  } else {
    toolbar.removeClass("is-busy");
  }
  $('#compile_spinner').css('visibility', busy ? 'visible' : 'hidden');
}

function newDropdownListItem(id, text) {
  var li = document.createElement("li");
  var a = document.createElement("a");
  a.setAttribute("class", "dropdown-item");
  var hash = id.startsWith('#') ? id : '#' + encodeURIComponent(id);
  a.setAttribute("href", hash);
  if (id == projectWindows.getActiveID())
    $(a).addClass("dropdown-item-checked");
  a.appendChild(document.createTextNode(text));
  li.appendChild(a);
  return { li, a };
}

// Toolchain headers opened via include badges: each gets its own window
// entry (alongside the listings) so it shows in the window list.
var openHeaderViews: string[] = [];

function registerHeaderView(fn: string) {
  if (!openHeaderViews.includes(fn)) {
    openHeaderViews.push(fn);
    projectWindows.setCreateFunc('#headerview/' + fn, () => new HeaderView(fn));
    refreshWindowList();
  }
}

export function openHeaderFile(fn: string) {
  registerHeaderView(fn);
  var hash = '#headerview/' + fn;
  if (window.location.hash !== hash) {
    window.location.hash = hash.substring(1);
  }
}

class GeneratedTextView implements ProjectView {
  rootEl: HTMLElement | null = null;
  preEl: HTMLPreElement | null = null;

  constructor(private path: string) {}

  createDiv(parent: HTMLElement): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'vertical-scroll generated-text-view';

    const bar = document.createElement('div');
    bar.className = 'generated-text-header';

    const label = document.createElement('span');
    label.className = 'generated-text-path';
    label.textContent = `${this.path} (read-only build output)`;

    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'btn btn-default btn-xs artifact-btn';
    dlBtn.appendChild(createUiIcon('glyphicon-download-alt'));
    const dlTxt = document.createElement('span');
    dlTxt.textContent = 'Download';
    dlBtn.appendChild(dlTxt);
    dlBtn.addEventListener('click', () => {
      const gen = current_project?.getGeneratedFile(this.path);
      if (!gen) return;
      const filename = this.path.split('/').pop() || this.path;
      downloadArtifactEntry({
        filename,
        format: (gen.format as any) || 'vs',
        mimeType: filename.endsWith('.dbg') ? 'application/xml' : 'text/plain',
        size: typeof gen.data === 'string' ? gen.data.length : gen.data.byteLength,
        data: gen.data,
        valid: true,
        description: '',
      });
    });

    bar.append(label, dlBtn);

    const pre = document.createElement('pre');
    pre.className = 'generated-text-body';
    wrap.append(bar, pre);
    parent.appendChild(wrap);

    this.rootEl = wrap;
    this.preEl = pre;
    this.refresh(false);
    return wrap;
  }

  refresh(_moveCursor: boolean): void {
    if (!this.preEl) return;
    const gen = current_project?.getGeneratedFile(this.path);
    this.preEl.textContent = typeof gen?.data === 'string' ? gen.data : '';
  }

  getPath(): string {
    return this.path;
  }
}

function resolveExplorerActiveId(activeId: string): string {
  if (!activeId || !current_project) return activeId;
  if (current_project.getFile(activeId) != null) return activeId;
  let resolved = activeId;
  current_project.iterateGeneratedFiles((gf) => {
    if (current_project.getFile(gf.path) != null) return;
    if (gf.listingKey && gf.listingKey === activeId) {
      resolved = gf.path;
    }
  });
  return resolved;
}

export type RightPaneMode = 'c64' | 'reference' | 'wiki';
let rightPaneMode: RightPaneMode = 'c64';
let wikiPaneView: WikiPaneView | null = null;
let referencePaneView: ReferencePaneView | null = null;
let wikiHostEl: HTMLElement | null = null;
let refHostEl: HTMLElement | null = null;

export function getRightPaneMode(): RightPaneMode {
  return rightPaneMode;
}

export function insertTextIntoActiveEditor(text: string): boolean {
  if (!projectWindows || !current_project || !text) return false;
  let activeWnd = projectWindows.getActive();
  if (!(activeWnd instanceof SourceEditor)) {
    const target = (lastEditorFileId && projectWindows.isWindow(lastEditorFileId))
      ? lastEditorFileId
      : current_project.mainPath;
    if (target && projectWindows.isWindow(target)) {
      activeWnd = projectWindows.createOrShow(target);
    }
  }
  if (activeWnd instanceof SourceEditor) {
    activeWnd.insertTextAtCursor(text);
    return true;
  }
  return false;
}

function ensureRightPaneDocsMounted(): { wikiView: WikiPaneView; refView: ReferencePaneView } | null {
  const docsContainer = document.getElementById('right_pane_docs');
  if (!docsContainer) return null;

  if (!wikiHostEl || !refHostEl || !wikiPaneView || !referencePaneView) {
    docsContainer.replaceChildren();
    wikiHostEl = document.createElement('div');
    wikiHostEl.id = 'right_pane_wiki_host';
    wikiHostEl.className = 'right-pane-subview';

    refHostEl = document.createElement('div');
    refHostEl.id = 'right_pane_ref_host';
    refHostEl.className = 'right-pane-subview';

    docsContainer.append(wikiHostEl, refHostEl);

    wikiPaneView = new WikiPaneView({
      topics: HELP_TOPICS,
      initialTopicId: 'index',
      onNavigateTopic: (topicId, sectionId) => {
        const nextHash = sectionId ? `#help/${topicId}#${sectionId}` : `#help/${topicId}`;
        if (typeof history !== 'undefined' && history.replaceState) {
          history.replaceState(null, '', nextHash);
        }
      },
    });
    wikiPaneView.mount(wikiHostEl);

    const activeTool = platform && getCurrentMainFilename()
      ? platform.getToolForFilename(getCurrentMainFilename())
      : undefined;
    referencePaneView = new ReferencePaneView({
      initialSectionId: 'opcodes-6502',
      defaultDialect: activeTool,
      onSelectSection: (secId) => {
        const nextHash = secId === 'all' ? '#reference' : `#reference/${secId}`;
        if (typeof history !== 'undefined' && history.replaceState) {
          history.replaceState(null, '', nextHash);
        }
      },
      onInsertText: (text) => {
        insertTextIntoActiveEditor(text);
      },
    });
    referencePaneView.mount(refHostEl);
  }
  return { wikiView: wikiPaneView, refView: referencePaneView };
}

function syncRightPaneDomVisibility() {
  const emuRoot = document.getElementById('emulator');
  const runtimeBar = document.getElementById('emulator_runtime_bar');
  const stageEl = emuRoot?.querySelector<HTMLElement>('.emulator-stage');
  const artifactsEl = document.getElementById('artifacts_dock');
  const docsEl = document.getElementById('right_pane_docs');

  const isC64 = rightPaneMode === 'c64';
  if (emuRoot) {
    emuRoot.dataset.rightMode = rightPaneMode;
  }
  const mobileRightTab = document.querySelector<HTMLElement>('#mobiletabs .mobiletab[data-tab="emulator"]');
  if (mobileRightTab) {
    mobileRightTab.textContent = rightPaneMode === 'reference'
      ? 'Reference'
      : rightPaneMode === 'wiki'
        ? 'Wiki & Docs'
        : 'Emulator';
  }
  if (runtimeBar) runtimeBar.style.display = isC64 ? '' : 'none';
  if (stageEl) stageEl.style.display = isC64 ? '' : 'none';
  if (artifactsEl) artifactsEl.style.display = isC64 ? '' : 'none';
  if (docsEl) docsEl.style.display = isC64 ? 'none' : 'flex';

  if (!isC64) {
    ensureRightPaneDocsMounted();
    if (wikiHostEl) wikiHostEl.hidden = rightPaneMode !== 'wiki';
    if (refHostEl) refHostEl.hidden = rightPaneMode !== 'reference';
  }
}

export function setRightPaneMode(
  mode: RightPaneMode,
  opts?: { topicId?: string; sectionId?: string; refSectionId?: string; open?: boolean }
) {
  rightPaneMode = mode;
  if (opts?.open !== false) {
    setRightPaneCollapsed(false);
  }
  syncRightPaneDomVisibility();

  if (mode === 'wiki') {
    const mounted = ensureRightPaneDocsMounted();
    if (mounted && opts?.topicId) {
      mounted.wikiView.openTopic(opts.topicId, opts.sectionId, false);
    }
  } else if (mode === 'reference') {
    const mounted = ensureRightPaneDocsMounted();
    if (mounted && opts?.refSectionId) {
      mounted.refView.openSection(opts.refSectionId, false);
    }
  } else if (mode === 'c64') {
    if (platform && platform.resize) {
      setTimeout(() => platform.resize(), 0);
    }
  }
  syncNavigationState();
}

export function toggleRightPaneMode(mode: RightPaneMode) {
  const currentlyOpen = !isRightPaneCollapsed();
  if (currentlyOpen && rightPaneMode === mode) {
    setRightPaneCollapsed(true);
    syncNavigationState();
    return;
  }
  setRightPaneMode(mode, { open: true });
}

export function openHelpInRightPane(routeOrId?: string) {
  const parsed = parseHelpRoute(routeOrId || 'index');
  setRightPaneMode('wiki', {
    topicId: parsed.topicId,
    sectionId: parsed.sectionId,
    open: true,
  });
}

export function openReferenceInRightPane(sectionOrHash?: string) {
  const secId = sectionOrHash ? resolveReferenceSectionId(sectionOrHash) : undefined;
  setRightPaneMode('reference', {
    refSectionId: secId,
    open: true,
  });
}

function syncNavigationState() {
  if (!projectWindows) return;
  const activeId = projectWindows.getActiveID() || current_project?.mainPath || '';
  const explorerRoot = document.getElementById('explorerTree');
  if (explorerRoot) {
    syncExplorerActiveItem(explorerRoot, resolveExplorerActiveId(activeId));
  }

  const toolsBar = document.getElementById('tools_bar');
  if (!toolsBar) return;

  const isFileOrHeader = !activeId.startsWith('#') || activeId.startsWith('#headerview/');
  // [c64lp] the secondary toolbar is ONE shared slot in the workspace body with
  // the same position and look for every panel (modeled on the IDE editor bar):
  // source editor -> IDE text controls; a PanelToolbarProvider view (sprite
  // editor, sonde panels) -> its label + pertinent commands; any other tool
  // view (#disasm, #memory, ...) -> the standard bar with its name
  const ideSubheader = document.getElementById('ide_subheader');
  const ideToolsBar = document.getElementById('ide_tools_bar');
  const panelToolsBar = document.getElementById('panel_tools_bar');
  const slotLabel = document.getElementById('subheader_label');
  if (ideSubheader && ideToolsBar && panelToolsBar) {
    const activeView = projectWindows ? (projectWindows.activewnd as unknown as PanelToolbarProvider | null) : null;
    const provider = activeView && typeof activeView.buildPanelToolbar === 'function' ? activeView : null;
    if (provider) {
      if (slotLabel) slotLabel.textContent = provider.panelToolbarLabel();
      panelToolsBar.replaceChildren();
      provider.buildPanelToolbar(panelToolsBar);
      ideToolsBar.hidden = true;
      panelToolsBar.hidden = false;
      ideSubheader.hidden = false;
    } else if (isFileOrHeader) {
      if (slotLabel) slotLabel.textContent = 'Editor';
      ideToolsBar.hidden = false;
      panelToolsBar.hidden = true;
      ideSubheader.hidden = false;
    } else if (activeId.startsWith('#')) {
      if (slotLabel) slotLabel.textContent = viewTip(activeId.split('/')[0]).title;
      ideToolsBar.hidden = true;
      panelToolsBar.hidden = true;
      ideSubheader.hidden = false;
    } else {
      ideSubheader.hidden = true;
    }
  }
  toolsBar.querySelectorAll<HTMLButtonElement>('button[data-tool-id]').forEach((btn) => {
    const toolId = btn.dataset.toolId;
    let active = false;
    if (toolId === 'editor') {
      active = isFileOrHeader;
    } else {
      active = activeId === toolId;
    }
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (btn.dataset.disabledReason) {
      btn.disabled = true;
    } else if (toolId === '#memmap') {
      const hasSegments = Boolean(current_project?.segments && current_project.segments.length > 0);
      btn.disabled = !hasSegments && !active;
    }
  });

  const rightPaneOpen = !isRightPaneCollapsed();
  toolsBar.querySelectorAll<HTMLButtonElement>('button[data-right-pane]').forEach((btn) => {
    const mode = btn.dataset.rightPane as RightPaneMode | undefined;
    const active = rightPaneOpen && mode === rightPaneMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const probesBtn = document.getElementById('probesMenuButton');
  if (probesBtn) {
    const probeActive = PROBE_VIEW_IDS.has(activeId) || Boolean(SourceEditor.tracingEnabled);
    probesBtn.classList.toggle('is-active', probeActive);
    probesBtn.setAttribute('aria-pressed', probeActive ? 'true' : 'false');
  }

  // [c64lp] IDE sub-toolbar controls reflect current settings
  const curSettings = loadSettings();
  const lnBtn = document.getElementById('toggle_line_numbers');
  if (lnBtn) {
    lnBtn.classList.toggle('is-active', curSettings.showLineNumbers);
    lnBtn.setAttribute('aria-pressed', String(curSettings.showLineNumbers));
  }
  const agBtn = document.getElementById('toggle_asm_gutter');
  if (agBtn) {
    agBtn.classList.toggle('is-active', curSettings.showAsmGutter);
    agBtn.setAttribute('aria-pressed', String(curSettings.showAsmGutter));
  }
  const tsSel = document.getElementById('setting_tab_size') as HTMLSelectElement | null;
  if (tsSel && tsSel.value !== String(curSettings.tabSize)) tsSel.value = String(curSettings.tabSize);
  const tbBtn = document.getElementById('toggle_tabs_to_spaces');
  if (tbBtn) {
    tbBtn.classList.toggle('is-active', curSettings.tabsToSpaces);
    tbBtn.setAttribute('aria-pressed', String(curSettings.tabsToSpaces));
  }

  toolsBar.querySelectorAll<HTMLAnchorElement>('a[data-probe-id]').forEach((a) => {
    const isCurrent = a.dataset.probeId === activeId;
    a.classList.toggle('dropdown-item-checked', isCurrent);
    if (isCurrent) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const traceLink = document.getElementById('dbg_tracelines');
  if (traceLink) {
    traceLink.classList.toggle('btn_active', Boolean(SourceEditor.tracingEnabled));
    traceLink.classList.toggle('dropdown-item-checked', Boolean(SourceEditor.tracingEnabled));
  }

  const currentSettings = loadSettings();
  const lineNumsBtn = document.getElementById('toggle_line_numbers') as HTMLButtonElement | null;
  if (lineNumsBtn) {
    lineNumsBtn.classList.toggle('is-active', Boolean(currentSettings.showLineNumbers));
    lineNumsBtn.setAttribute('aria-pressed', currentSettings.showLineNumbers ? 'true' : 'false');
  }
  const asmGutterBtn = document.getElementById('toggle_asm_gutter') as HTMLButtonElement | null;
  if (asmGutterBtn) {
    asmGutterBtn.classList.toggle('is-active', Boolean(currentSettings.showAsmGutter));
    asmGutterBtn.setAttribute('aria-pressed', currentSettings.showAsmGutter ? 'true' : 'false');
  }
}

function toggleToolView(toolId: string) {
  if (!projectWindows || !current_project) return;
  if (toolId === 'editor') {
    const target = (lastEditorFileId && projectWindows.isWindow(lastEditorFileId))
      ? lastEditorFileId
      : current_project.mainPath;
    if (target) {
      lastViewClicked = target;
      projectWindows.createOrShow(target);
    }
    showTab('editor');
    return;
  }

  if (toolId === '#help' || toolId.startsWith('#help/')) {
    openHelpInRightPane(toolId);
    return;
  }
  if (toolId === '#reference' || toolId.startsWith('#reference/')) {
    openReferenceInRightPane(toolId);
    return;
  }

  // [c64lp] Wave 2B: sonde (stock probes + C64 panels) need the rewind
  // timeline — on platforms that support it, start recording when a sonde is
  // opened, so rewind/seek and the internal-state info work out of the box
  if (!recorderActive && platform.setRecorder && (PROBE_VIEW_IDS.has(toolId) || toolId.indexOf('#c64') === 0)) {
    _enableRecording();
  }

  const activeId = projectWindows.getActiveID();
  const isAlreadyActive = activeId === toolId;

  if (isAlreadyActive) {
    const fallback = (lastEditorFileId && projectWindows.isWindow(lastEditorFileId))
      ? lastEditorFileId
      : current_project.mainPath;
    if (fallback) {
      lastViewClicked = fallback;
      projectWindows.createOrShow(fallback);
    }
  } else if (projectWindows.isWindow(toolId)) {
    lastViewClicked = toolId;
    projectWindows.createOrShow(toolId);
  }
  showTab('editor');
}

function setupToolsBar() {
  const host = document.getElementById('tools_bar');
  if (!host) return;
  host.replaceChildren();
  // [c64lp] secondary bar inside the workspace body: only editor-internal commands
  // (line numbers, asm/cycles gutter, indentation) live in #ide_tools_bar
  const ideHost = document.getElementById('ide_tools_bar');
  ideHost?.replaceChildren();

  const UNSUPPORTED_DEBUG_HINT =
    'Requires cycle-stepped debugging; switch to Commodore 64 (Chips) in the PLATFORMS menu.';
  const UNSUPPORTED_PROBE_HINT =
    'Requires cycle-level hardware probes; switch to Commodore 64 (Chips) in the PLATFORMS menu.';

  const makeGroup = (cls: string, parent?: HTMLElement) => {
    const grp = document.createElement('div');
    grp.className = `btn_group tools-group ${cls}`;
    (parent || host).appendChild(grp);
    return grp;
  };

  const addToolBtn = (
    grp: HTMLElement,
    toolId: string,
    icon: UiIconName,
    label: string,
    shortcut?: string,
    disabledReason?: string
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tool-icon-btn';
    btn.dataset.toolId = toolId;
    const tip = toolId !== 'editor' ? viewTip(toolId) : { title: label, summary: 'Return to the active project file in the editor.' };
    const keyHint = shortcut && !disabledReason ? ` (${formatKey(shortcut)})` : '';
    btn.title = disabledReason
      ? `${tip.title} — ${disabledReason}`
      : `${tip.title}${keyHint} — ${tip.summary}`;
    btn.setAttribute('aria-label', tip.title);
    btn.setAttribute('aria-pressed', 'false');
    btn.appendChild(createUiIcon(icon));
    if (disabledReason) {
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
      btn.dataset.disabledReason = disabledReason;
    } else {
      btn.addEventListener('click', () => toggleToolView(toolId));
    }
    grp.appendChild(btn);
    return btn;
  };

  // 1. Editor area: switch between the IDE (source) and the sprite/asset
  //    editor; more editors will join this block in the future
  const editorsGrp = makeGroup('tools-group-editors');
  addToolBtn(editorsGrp, 'editor', 'icon-tool-editor', 'Source Editor');
  addToolBtn(editorsGrp, '#asseteditor', 'icon-tool-assets', 'Asset Editor');

  const initialSettings = loadSettings();

  // 2. IDE sub-toolbar (secondary bar inside the workspace body): controls of the
  //    editor itself (line numbers column, disassembly/cycles gutter, indentation)
  const ideGrp = makeGroup('tools-group-ide', ideHost ?? undefined);

  const lineNumsBtn = document.createElement('button');
  lineNumsBtn.type = 'button';
  lineNumsBtn.id = 'toggle_line_numbers';
  lineNumsBtn.className = 'btn tool-icon-btn tool-toggle-btn';
  lineNumsBtn.title = 'Toggle Line Numbers — Open or close the source line numbers column on the left';
  lineNumsBtn.setAttribute('aria-label', 'Toggle Line Numbers');
  lineNumsBtn.setAttribute('aria-pressed', initialSettings.showLineNumbers ? 'true' : 'false');
  lineNumsBtn.classList.toggle('is-active', Boolean(initialSettings.showLineNumbers));
  lineNumsBtn.appendChild(createUiIcon('icon-tool-linenums'));
  lineNumsBtn.addEventListener('click', () => {
    toggleLineNumbersSetting();
    syncNavigationState();
  });
  ideGrp.appendChild(lineNumsBtn);

  const asmGutterBtn = document.createElement('button');
  asmGutterBtn.type = 'button';
  asmGutterBtn.id = 'toggle_asm_gutter';
  asmGutterBtn.className = 'btn tool-icon-btn tool-toggle-btn';
  asmGutterBtn.title = 'Toggle Assembly & Cycles Gutter — Open or close the left column with compiled address, opcode bytes and CPU clock cycles';
  asmGutterBtn.setAttribute('aria-label', 'Toggle Assembly and Cycles Gutter');
  asmGutterBtn.setAttribute('aria-pressed', initialSettings.showAsmGutter ? 'true' : 'false');
  asmGutterBtn.classList.toggle('is-active', Boolean(initialSettings.showAsmGutter));
  asmGutterBtn.appendChild(createUiIcon('icon-tool-asmgutter'));
  asmGutterBtn.addEventListener('click', () => {
    toggleAsmGutterSetting();
    syncNavigationState();
  });
  ideGrp.appendChild(asmGutterBtn);

  // indentation controls: width (2/4/8 spaces) + spaces-vs-tabs
  const tabSizeSel = document.createElement('select');
  tabSizeSel.id = 'setting_tab_size';
  tabSizeSel.className = 'tool-select';
  tabSizeSel.title = 'Indent width — spaces per indentation level in asm/C sources';
  tabSizeSel.setAttribute('aria-label', 'Indent width');
  for (const n of [2, 4, 8]) {
    const o = document.createElement('option');
    o.value = String(n);
    o.textContent = `${n} sp`;
    if (initialSettings.tabSize === n) o.selected = true;
    tabSizeSel.appendChild(o);
  }
  tabSizeSel.addEventListener('change', () => {
    setTabSizeSetting(Number(tabSizeSel.value));
    syncNavigationState();
  });
  ideGrp.appendChild(tabSizeSel);

  const tabsBtn = document.createElement('button');
  tabsBtn.type = 'button';
  tabsBtn.id = 'toggle_tabs_to_spaces';
  tabsBtn.className = 'btn tool-icon-btn tool-toggle-btn';
  tabsBtn.title = 'Indent with spaces (active) or tabs — whether the Tab key inserts spaces or a tab character';
  tabsBtn.setAttribute('aria-label', 'Toggle tabs to spaces');
  tabsBtn.setAttribute('aria-pressed', initialSettings.tabsToSpaces ? 'true' : 'false');
  tabsBtn.classList.toggle('is-active', Boolean(initialSettings.tabsToSpaces));
  tabsBtn.appendChild(createUiIcon('icon-tool-indent'));
  tabsBtn.addEventListener('click', () => {
    toggleTabsToSpacesSetting();
    syncNavigationState();
  });
  ideGrp.appendChild(tabsBtn);

  // 2. Debug & Memory
  const debugGrp = makeGroup('tools-group-debug');
  const canDisasm = Boolean(platform.disassemble && platform.readAddress);
  const disasmButton = addToolBtn(debugGrp, '#disasm', 'icon-tool-disasm', 'Disassembly', undefined, canDisasm ? undefined : UNSUPPORTED_DEBUG_HINT);
  if (canDisasm && !platform.saveState && !platform.getPC) {
    disasmButton.title = 'Disassembly — Inspect memory around the program entry point; the live program counter is unavailable.';
  }
  const canMem = Boolean(platform.readAddress);
  addToolBtn(debugGrp, '#memory', 'icon-tool-memory', 'Memory Browser', undefined, canMem ? undefined : UNSUPPORTED_DEBUG_HINT);
  addToolBtn(debugGrp, '#memmap', 'icon-tool-memmap', 'Memory Map');
  if (platform.readVRAMAddress) {
    addToolBtn(debugGrp, '#vram', 'icon-tool-vram', 'VRAM Browser');
  }
  addToolBtn(
    debugGrp,
    '#breakpoints',
    'icon-tool-breakpoints',
    'Breakpoints',
    undefined,
    canUseBreakpoints() ? undefined : UNSUPPORTED_DEBUG_HINT
  );
  addToolBtn(
    debugGrp,
    '#debugtree',
    'icon-tool-debugtree',
    'Debug Tree',
    undefined,
    platform.getDebugTree ? undefined : UNSUPPORTED_DEBUG_HINT
  );
  // [c64lp] Wave 2B: the C64 panels live in the Probes menu below, not in a
  // separate toolbar group (they are inspection views like the other probes)

  // 3. Sonde — single menu with every probe/sond view: the stock
  // 8bitworkshop probes, the C64 learning panels and the profiling actions.
  // [c64lp] Wave 2B: the old separate "Probes" dropdown was merged into this
  // one menu, so there is exactly one place where all sonde live.
  const isC64 = Boolean(platform_id && platform_id.indexOf('c64') === 0);
  const hasProbes = Boolean(platform.startProbing || platform.newCodeAnalyzer);
  const sondeEnabled = hasProbes || isC64;
  // [c64lp] the Sonde dropdown lives INSIDE the debug block (tools-group-debug)
  const dropdown = document.createElement('span');
  dropdown.className = 'dropdown tools-dropdown';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  // [c64lp] id kept as probesMenuButton: syncNavigationState highlights it
  // when any probe/sond view is active
  toggle.id = 'probesMenuButton';
  toggle.className = 'btn dropdown-toggle tool-icon-btn tool-dropdown-btn';
  toggle.setAttribute('aria-label', 'Sonde');
  toggle.appendChild(createUiIcon('icon-tool-probes'));
  const txt = document.createElement('span');
  txt.className = 'tools-dropdown-label';
  txt.textContent = 'Sonde';
  const caret = document.createElement('span');
  caret.className = 'caret';
  toggle.append(txt, caret);

  const menu = document.createElement('ul');
  menu.id = 'probesMenuList';
  menu.className = 'dropdown-menu dropdown-menu-left';
  menu.setAttribute('aria-labelledby', 'probesMenuButton');

  if (sondeEnabled) {
    toggle.setAttribute('data-toggle', 'dropdown');
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.title = 'Sonde — event traces, profilers and decoded C64 state panels';

    const appendSondeItem = (probeId: string, label: string) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'dropdown-item';
      a.href = probeId;
      a.dataset.probeId = probeId;
      const tip = viewTip(probeId);
      a.title = tip.summary;
      a.textContent = label;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        toggleToolView(probeId);
      });
      li.appendChild(a);
      menu.appendChild(li);
    };
    const appendDivider = () => {
      const divider = document.createElement('li');
      divider.setAttribute('role', 'separator');
      divider.className = 'divider';
      menu.appendChild(divider);
    };

    if (platform.startProbing) {
      appendSondeItem('#crtprobe', 'CRT Probe');
      appendSondeItem('#memprobe', 'Memory Probe');
      appendSondeItem('#scanlineio', 'Scanline I/O');
      appendSondeItem('#probelog', 'Probe Log');
      appendSondeItem('#symbols', 'Symbol Profiler');
      appendSondeItem('#callgraph', 'Call Graph');
    }

    // [c64lp] Wave 2B: the C64 learning panels live in the same Sonde menu
    if (isC64) {
      appendDivider();
      for (const def of C64_PANEL_DEFS) appendSondeItem(def.id, c64lpT(def.titleKey));
    }

    if (platform.newCodeAnalyzer || platform.startProbing) appendDivider();

    if (platform.newCodeAnalyzer) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'dropdown-item';
      a.href = 'javascript:void(0)';
      a.title = 'Count static CPU cycles for lines in the active source file';
      a.textContent = 'Analyze CPU Timing';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        traceTiming();
      });
      li.appendChild(a);
      menu.appendChild(li);
    }

    if (platform.startProbing) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.id = 'dbg_tracelines';
      a.className = 'dropdown-item';
      a.href = 'javascript:void(0)';
      a.title = 'Color source lines by execution heat over recent frames';
      a.textContent = 'Highlight Executed Lines';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        _toggleTraceLines();
        syncNavigationState();
      });
      li.appendChild(a);
      menu.appendChild(li);
    }
  } else {
    toggle.disabled = true;
    toggle.setAttribute('aria-disabled', 'true');
    toggle.title = `Sonde — ${UNSUPPORTED_PROBE_HINT}`;
  }

  dropdown.append(toggle, menu);
  debugGrp.appendChild(dropdown); // Sonde dropdown inside the debug block

  // 4+5. Right-side wrapper: search block (only the magnifier) immediately
  //    left of the right-pane block, both pushed to the far right together
  const rightWrap = document.createElement('div');
  rightWrap.className = 'tools-right';
  host.appendChild(rightWrap);
  const searchGrp = makeGroup('tools-group-search', rightWrap);
  const searchBtn = document.createElement('button');
  searchBtn.type = 'button';
  searchBtn.id = 'dbg_search';
  searchBtn.className = 'btn tool-icon-btn';
  searchBtn.title = `Search (${formatKey('mod+shift+f')}) — Find symbols, files, addresses and docs`;
  searchBtn.setAttribute('aria-label', 'Search');
  searchBtn.appendChild(createUiIcon('glyphicon-search'));
  searchBtn.addEventListener('click', () => openSearchDialog());
  searchGrp.appendChild(searchBtn);

  // 5. Right Pane Toggles (C64 Screen / C64 Reference / Wiki & Docs) — far right
  const utilGrp = makeGroup('tools-group-util', rightWrap);
  const addRightPaneToggleBtn = (
    id: string,
    mode: RightPaneMode,
    icon: UiIconName,
    title: string,
    summary: string,
    shortcut?: string
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'btn tool-icon-btn right-pane-toggle-btn';
    btn.dataset.rightPane = mode;
    const keyHint = shortcut ? ` (${formatKey(shortcut)})` : '';
    btn.title = `${title}${keyHint} — ${summary} (Click active toggle to close right pane)`;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-pressed', 'false');
    btn.appendChild(createUiIcon(icon));
    btn.addEventListener('click', () => toggleRightPaneMode(mode));
    utilGrp.appendChild(btn);
    return btn;
  };

  addRightPaneToggleBtn(
    'toggle_right_c64',
    'c64',
    'icon-tool-c64screen',
    'C64 Screen',
    'Show the Commodore 64 emulator screen and build artifacts in the right pane'
  );
  addRightPaneToggleBtn(
    'toggle_right_reference',
    'reference',
    'icon-tool-reference',
    'C64 Reference',
    'Browse 6502 opcodes, directives, memory map, VIC-II/SID/CIA registers, KERNAL, colors and PETSCII in the right pane'
  );
  addRightPaneToggleBtn(
    'toggle_right_wiki',
    'wiki',
    'icon-tool-wiki',
    'Wiki & Docs',
    'Browse the IDE wiki and C64 development documentation in the right pane',
    'F1'
  );

  syncRightPaneDomVisibility();
  syncNavigationState();
  // [c64lp] a panel whose toolbar holder changed while it is the active view
  // (e.g. the sprite editor switching to another asset) asks for a slot refill
  window.addEventListener('c64lp:panel-toolbar-dirty', () => syncNavigationState());
}

export function refreshWindowList() {
  function loadEditor(path: string) {
    if (path.endsWith(".json")) {
      return new SourceEditor(path, "json");
    }
    if (path.endsWith(".md")) {
      return new SourceEditor(path, "markdown");
    }
    var tool = platform.getToolForFilename(path);
    // hack because .h files can be DASM or CC65
    if (tool == 'dasm' && path.endsWith(".h") && getCurrentMainFilename().endsWith(".c")) {
      tool = 'cc65';
    }
    var mode = tool && getToolMeta(tool)?.editorStyle;
    return new SourceEditor(path, mode);
  }

  const explorerEntries: ExplorerEntry[] = [];

  function registerProjectFile(id: string, isMain: boolean) {
    const data = current_project.getFile(id);
    const isBin = data instanceof Uint8Array;
    projectWindows.setCreateFunc(id, () => {
      const curData = current_project.getFile(id);
      if (typeof curData === 'string') return loadEditor(id);
      // [c64lp] SpritePad files get the sprite preview/export view, not the hex dump
      if (curData instanceof Uint8Array && id.toLowerCase().endsWith('.spd')) return new SpdView(id, curData);
      if (curData instanceof Uint8Array) return new BinaryFileView(id, curData);
    });
    const tip = viewTip(id, current_project.mainPath, isBin);
    explorerEntries.push({
      id,
      path: id,
      kind: isBin ? 'binary' : 'source',
      main: isMain,
      title: `${id} — ${tip.summary}`,
    });
  }

  if (current_project.mainPath) {
    registerProjectFile(current_project.mainPath, true);
  }

  const otherFiles: string[] = [];
  current_project.iterateFiles((id, text) => {
    if (text != null && id != current_project.mainPath) otherFiles.push(id);
  });
  otherFiles.sort((a, b) => a.localeCompare(b)).forEach((id) => registerProjectFile(id, false));

  // Register raw listing keys for debugger source-line lookup, and expose all
  // generated outputs (.prg, .d64, .dbg, .vs, .lst) inside build/ in the Explorer.
  const listings = current_project.getListings();
  if (listings) {
    for (const lstfn in listings) {
      if (current_project.getFile(lstfn) != null) continue;
      const lst = listings[lstfn];
      if ((lst.assemblyfile && lst.assemblyfile.text) || (lst.sourcefile && lst.sourcefile.text) || lst.text) {
        projectWindows.setCreateFunc(lstfn, (path) => new ListingView(path));
      }
    }
  }

  current_project.iterateGeneratedFiles((gf) => {
    if (gf.listingKey) {
      projectWindows.setCreateFunc(gf.path, () => new ListingView(gf.listingKey));
    } else if (gf.data instanceof Uint8Array) {
      projectWindows.setCreateFunc(gf.path, () => {
        const latest = current_project.getGeneratedFile(gf.path)?.data;
        return new BinaryFileView(gf.path, latest instanceof Uint8Array ? latest : (gf.data as Uint8Array));
      });
    } else {
      projectWindows.setCreateFunc(gf.path, () => new GeneratedTextView(gf.path));
    }
    const fmtBadge = gf.format ? `.${gf.format}` : undefined;
    explorerEntries.push({
      id: gf.path,
      path: gf.path,
      kind: 'generated',
      badge: fmtBadge,
      title: `${gf.path} — Generated build output (read-only)`,
    });
  });

  for (const hdrfn of openHeaderViews) {
    const hdrid = '#headerview/' + hdrfn;
    projectWindows.setCreateFunc(hdrid, () => new HeaderView(hdrfn));
    const tip = viewTip(hdrid);
    explorerEntries.push({
      id: hdrid,
      path: hdrfn,
      kind: 'header',
      title: `${hdrfn} — ${tip.summary}`,
    });
  }

  // Register IDE tool views in ProjectWindows (activated from #tools_bar or URL hashes)
  if (platform.disassemble && platform.readAddress) {
    projectWindows.setCreateFunc('#disasm', () => new DisassemblerView());
  }
  if (platform.readAddress) {
    projectWindows.setCreateFunc('#memory', () => new MemoryView());
  }
  projectWindows.setCreateFunc('#memmap', () => new MemoryMapView());
  if (platform.readVRAMAddress) {
    projectWindows.setCreateFunc('#vram', () => new VRAMMemoryView());
  }
  if (platform.startProbing) {
    projectWindows.setCreateFunc('#memprobe', () => new AddressHeatMapView());
    projectWindows.setCreateFunc('#crtprobe', () => new RasterStackMapView());
    projectWindows.setCreateFunc('#probelog', () => new ProbeLogView());
    projectWindows.setCreateFunc('#scanlineio', () => new ScanlineIOView());
    projectWindows.setCreateFunc('#symbols', () => new ProbeSymbolView());
    projectWindows.setCreateFunc('#callgraph', () => new CallGraphView());
  }
  if (platform.getDebugTree) {
    projectWindows.setCreateFunc('#debugtree', () => new DebugBrowserView());
  }
  // [c64lp] Wave 2B: register the C64 learning panels. The shared context is
  // created lazily by the module-level getC64Ctx(), because `platform` is
  // recreated by startPlatform() and this block may run against a stale one.
  if (platform_id && platform_id.indexOf('c64') === 0) {
    for (const def of C64_PANEL_DEFS) {
      projectWindows.setCreateFunc(def.id, () => def.make(getC64Ctx()));
    }
  }
  if (canUseBreakpoints()) {
    projectWindows.setCreateFunc('#breakpoints', () => new BreakpointsView());
  }
  projectWindows.setCreateFunc('#asseteditor', () => new AssetEditorView());
  projectWindows.setCreateFunc('#help', () => new HelpView('#help'));
  for (const topic of HELP_TOPICS) {
    projectWindows.setCreateFunc('#help/' + topic.id, () => new HelpView(topic.id));
  }

  const explorerHost = document.getElementById('explorerTree');
  if (explorerHost) {
    const prevExplorerScroll = explorerHost.scrollTop;
    const activeId = resolveExplorerActiveId(projectWindows.getActiveID() || current_project.mainPath);
    const treeEl = createProjectExplorer({
      entries: explorerEntries,
      folders: activeWorkspaceFs?.getFolders(),
      selectedFolder: selectedExplorerFolder,
      activeId,
      collapsedFolders: collapsedExplorerFolders,
      workspaceBanner: activeWorkspaceFs ? {
        readOnly: activeWorkspaceFs.readOnly,
        hasGit: activeWorkspaceFs.summary.hasGit,
        modifiedInMemory: activeWorkspaceFs.modifiedInMemory,
        onDuplicate: () => duplicateWorkspace(activeWorkspaceFs.summary),
      } : undefined,
      emptyState: isWorkspaceClosed ? {
        title: 'No workspace open', detail: 'Open or create a workspace to begin.',
        onNewWorkspace: () => openWorkspaceSettings(true),
        onOpenWorkspace: () => openWorkspaceBrowser(),
      } : undefined,
      onSelectFolder: folder => { selectedExplorerFolder = folder; },
      onSelect: (id) => {
        lastViewClicked = id;
        projectWindows.createOrShow(id);
        showTab('editor');
      },
    });
    explorerHost.replaceChildren(treeEl);
    if (prevExplorerScroll > 0) {
      explorerHost.scrollTop = prevExplorerScroll;
    }
  }

  syncNavigationState();
}

function highlightLines(path: string, hispec: string) {
  if (hispec) {
    var toks = qs.highlight.split(',');
    var start = parseInt(toks[0]) - 1;
    var end = parseInt(toks[1]) - 1;
    var editor = projectWindows.createOrShow(path) as SourceEditor;
    editor.highlightLines(start, end);
  }
}

async function loadMainWindow(preset_id: string) {
  // pre-load dependencies so refreshWindowList sees all files
  var maindata = current_project.getFile(preset_id);
  if (typeof maindata === 'string') {
    await current_project.loadFileDependencies(maindata);
  }
  // we need this to build create functions for the editor
  refreshWindowList();
  // show main file
  projectWindows.createOrShow(preset_id);
  // build project
  current_project.setMainFile(preset_id);
  // highlighting?
  highlightLines(preset_id, qs.highlight);
}

async function loadProject(preset_id: string) {
  // set current file ID
  // TODO: this is done twice (mainPath and mainpath!)
  current_project.mainPath = preset_id;
  // load persisted breakpoints for this platform/project
  bpStore.setContextFn(() => (activeWorkspaceFs?.workspaceId || platform_id) + '/' + current_project.mainPath);
  bpStore.load();
  userPrefs.setLastPreset(preset_id);
  // load files from storage or web URLs
  var result = await current_project.loadFiles([preset_id]);
  if (result && result.length) {
    // file found; continue
    await loadMainWindow(preset_id);
  } else {
    // file not found, look for skeleton file
    var tool = platform.getToolForFilename(preset_id);
    var skel = await getSkeletonFile(preset_id);
    current_project.filedata[preset_id] = skel || "\n";
    await loadMainWindow(preset_id);
    // don't alert if we selected "new file" unless there's a problem
    if (!qs.newfile) {
      alertInfo("Could not find file \"" + preset_id + "\"<br><br>" +
        "Creating new " + (skel ? tool : "blank") + " file.");
    } else if (!skel && !tool) {
      alertError("No build tool for \"" + preset_id + "\" on this platform; project will not build.");
    } else if (!skel) {
      alertInfo("No skeleton file for " + tool + " on this platform; using blank file.");
    } else {
      requestPersistPermission(true, true); // ask for persist permissions
    }
    delete qs.newfile;
    replaceURLState();
  }
}

function reloadProject(id: string) {
  // leave repository == '/'
  if (id == '/') {
    qs = { repo: '/' };
  } else if (id.indexOf('://') >= 0) {
    var urlparse = parseGithubURL(id);
    if (urlparse) {
      qs = { repo: urlparse.repopath };
    }
  } else {
    qs.platform = platform_id;
    qs.file = id;
  }
  gotoNewLocation();
}

async function getSkeletonFile(fileid: string): Promise<string> {
  var ext = getSkeletonName(platform.getToolForFilename(fileid));
  try {
    return await $.get("presets/" + getBasePlatform(platform_id) + "/skeleton." + ext, 'text');
  } catch (e) {
    console.log(e + "");
    return null;
  }
}

function checkEnteredFilename(fn: string): boolean {
  if (fn.indexOf(" ") >= 0) {
    alertError("No spaces in filenames, please.");
    return false;
  }
  try {
    archivePath(fn);
  } catch (error) {
    alertError('Use a relative file name without parent-directory segments.');
    return false;
  }
  return true;
}

interface ToolExtensions {
  tool: string;
  extensions: string[];
}

async function _getToolsWithSkeletons(extensions: string[]): Promise<ToolExtensions[]> {
  var basePlatform = getBasePlatform(platform_id);
  // group extensions by tool id to avoid duplicate requests
  var toolToExts: { [tool: string]: string[] } = {};
  var toolOrder: string[] = [];
  for (var ext of extensions) {
    var tool = platform.getToolForFilename("test" + ext);
    if (!toolToExts[tool]) {
      toolToExts[tool] = [];
      toolOrder.push(tool);
    }
    toolToExts[tool].push(ext);
  }
  // check each tool in parallel
  var checks = toolOrder.map(tool =>
    $.ajax({
      url: "presets/" + basePlatform + "/skeleton." + getSkeletonName(tool),
      type: "HEAD"
    }).then(() => tool, () => null)
  );
  var validTools = await Promise.all(checks);
  var results: ToolExtensions[] = [];
  for (var validTool of validTools) {
    if (validTool != null) {
      results.push({ tool: validTool, extensions: toolToExts[validTool] });
    }
  }
  return results;
}

async function _createNewFile(e) {
  // TODO: support spaces
  var toolExts = await _getToolsWithSkeletons(platform.getDefaultExtensions());
  var allExtensions: string[];
  var helpText: string;
  if (toolExts.length === 0) {
    allExtensions = platform.getDefaultExtensions();
    helpText = allExtensions.join(" ");
  } else {
    allExtensions = toolExts.reduce((acc, te) => acc.concat(te.extensions), [] as string[]);
    helpText = toolExts.map(te => te.extensions.join(' ')).join("<br>");
  }
  bootbox.prompt({
    title: "New project<br><span class='dialog-help'>Choose a main source file name. Available extensions:<br>" + helpText + "</span>",
    placeholder: "newfile" + allExtensions[0],
    callback: async (filename) => {
      if (filename && filename.trim().length > 0) {
        if (!checkEnteredFilename(filename)) return;
        if (getFilenameForPath(filename).indexOf(".") < 0) {
          filename += allExtensions[0];
        }
        try {
          const builtIn = (platform.getPresets ? platform.getPresets() : []).some(preset => preset.id === filename);
          if (builtIn || (await store.getItem(filename)) != null || current_project.getFile(filename) != null) {
            alertError('A file with that name already exists. Choose another name or open it from the workspace.');
            return;
          }
        } catch (error) {
          alertError('Could not check the workspace. No project was created.');
          return;
        }
        var path = filename;
        qs.newfile = '1';
        reloadProject(path);
      }
    }
  } as any);
  return true;
}

function _uploadNewFile(e) {
  if (!isEmbed && (!activeWorkspaceFs || activeWorkspaceFs.readOnly)) {
    alertInfo('Open a writable workspace to import files.');
    return;
  }
  const uploadFileElem = $(`<input type="file" multiple accept="*" style="display:none">`);
  const file = uploadFileElem[0] as HTMLInputElement;
  uploadFileElem.change((e) => { handleFileUpload(file.files) });
  uploadFileElem.click();
}

async function _browseProjectFiles() {
  try {
    cachedWorkspaces = await fetchWorkspaceList();
    let dialog: JQuery;
    const content = createOpenWorkspaceBrowser(cachedWorkspaces, activeWorkspaceFs?.workspaceId, {
      onOpen: id => { dialog.modal('hide'); navigateWorkspace(id); },
      onDuplicate: summary => { dialog.modal('hide'); duplicateWorkspace(summary); },
      onNewWorkspace: () => { dialog.modal('hide'); openWorkspaceSettings(true); },
    });
    dialog = bootbox.dialog({ title: 'Open Workspace', message: content, onEscape: true,
      buttons: { close: { label: 'Close', className: 'btn-default' } } } as any);
    dialog.attr({ 'aria-hidden': 'false', 'aria-label': 'Open Workspace' });
  } catch (error) {
    alertError('Could not list workspaces: ' + escapeHTML(String(error)));
  }
}

const openWorkspaceBrowser = _browseProjectFiles;

function flushEditorChanges() {
  if (!projectWindows) return;
  for (const view of Object.values(projectWindows.id2window)) {
    if (view instanceof SourceEditor) view.flushChanges();
  }
}

async function navigateWorkspace(id: string) {
  flushEditorChanges();
  if (activeWorkspaceFs?.readOnly && activeWorkspaceFs.modifiedInMemory &&
      !confirm('Discard the changes made to this read-only example? Duplicate it first to keep them.')) return;
  try {
    if (activeWorkspaceFs && !activeWorkspaceFs.readOnly) await activeWorkspaceFs.flushPendingWrites();
    if (activeWorkspaceFs?.readOnly) activeWorkspaceFs.modifiedInMemory = false;
    userPrefs.setLastWorkspace(id);
    gotoNewLocation(false, { platform: platform_id, workspace: id });
  } catch (error) {
    alertError('Could not save the workspace: ' + escapeHTML(String(error)));
  }
}

function openWorkspaceSettings(create: boolean) {
  if (!create && (!activeWorkspaceFs || activeWorkspaceFs.readOnly)) {
    alertInfo('Duplicate this example to change its workspace settings.');
    return;
  }
  flushEditorChanges();
  let config = activeWorkspaceFs?.config;
  if (!create && typeof current_project.getFile('c64workspace.json') === 'string') {
    try { config = parseWorkspaceConfig(current_project.getFile('c64workspace.json') as string); }
    catch (error) { alertError('Fix the workspace manifest before opening settings: ' + escapeHTML(String(error))); return; }
  }
  const form = createWorkspaceSettingsForm({
    mode: create ? 'create' : 'edit',
    initialConfig: create ? undefined : config,
    summary: create ? undefined : activeWorkspaceFs.summary,
    existingCategories: cachedWorkspaces.map(ws => ws.category),
    availableSourceFiles: Object.keys(current_project?.filedata || {}),
  });
  let dialog: JQuery;
  dialog = bootbox.dialog({
    title: create ? 'New Workspace' : 'Workspace Settings', message: form.element, size: 'large', onEscape: true,
    buttons: {
      cancel: { label: 'Cancel', className: 'btn-default' },
      save: { label: create ? 'Create Workspace' : 'Save Settings', className: 'btn-primary', callback: () => {
        const result = form.validateAndRead();
        if (!result.ok) return false;
        (async () => {
          try {
            if (create) {
              const snapshot = await createServerWorkspace(result.request);
              dialog.modal('hide');
              await navigateWorkspace(snapshot.summary.id);
            } else {
              await activeWorkspaceFs.flushPendingWrites();
              await activeWorkspaceFs.updateConfig(result.request);
              dialog.modal('hide');
              await navigateWorkspace(activeWorkspaceFs.workspaceId);
            }
          } catch (error) { alertError('Could not save workspace: ' + escapeHTML(String(error))); }
        })();
        return false;
      } },
    },
  } as any);
  dialog.attr({ 'aria-hidden': 'false', 'aria-label': create ? 'New Workspace' : 'Workspace Settings' });
  dialog.on('shown.bs.modal', () => form.focusFirst());
}

function duplicateWorkspace(summary: WorkspaceSummary) {
  flushEditorChanges();
  const dialog = bootbox.prompt({ title: 'Duplicate Workspace', value: summary.name + ' copy', callback: async (name: string) => {
    if (!name?.trim()) return;
    try {
      if (activeWorkspaceFs && !activeWorkspaceFs.readOnly) await activeWorkspaceFs.flushPendingWrites();
      const currentCopy = activeWorkspaceFs?.workspaceId === summary.id && activeWorkspaceFs.modifiedInMemory;
      const manifest = currentCopy ? await activeWorkspaceFs.getFileData('c64workspace.json') : null;
      const editedConfig = typeof manifest === 'string' ? parseWorkspaceConfig(manifest) : null;
      const snapshot = await createServerWorkspace({ name: name.trim(), category: DEFAULT_USER_WORKSPACE_CATEGORY, duplicateFrom: summary.id });
      if (currentCopy) {
        const target = new ServerWorkspaceFilesystem(snapshot);
        const edits = activeWorkspaceFs.getCachedFileEntries().filter(entry => entry.data != null && entry.path !== 'c64workspace.json');
        for (const edit of edits) await target.writeFileImmediate(edit.path, edit.data);
        if (editedConfig) await target.updateConfig({ ...editedConfig, name: name.trim(), category: DEFAULT_USER_WORKSPACE_CATEGORY });
        activeWorkspaceFs.modifiedInMemory = false;
      }
      await navigateWorkspace(snapshot.summary.id);
    } catch (error) { alertError('Could not duplicate workspace: ' + escapeHTML(String(error))); }
  } } as any);
  dialog.attr({ 'aria-hidden': 'false', 'aria-label': 'Duplicate Workspace' });
}

function newWorkspaceEntry(folder: boolean) {
  if (!activeWorkspaceFs || activeWorkspaceFs.readOnly) {
    alertInfo('Open a writable workspace to create files or folders.');
    return;
  }
  const fs = activeWorkspaceFs;
  const form = folder ? createNewFolderForm(fs.getFolders(), selectedExplorerFolder) : createNewFileForm({
    language: fs.config.language || inferWorkspaceLanguage(fs.config.assembler, fs.config.main),
    toolchain: fs.config.assembler || '64tass', folders: fs.getFolders(), selectedFolder: selectedExplorerFolder,
  });
  let dialog: JQuery;
  dialog = bootbox.dialog({ title: folder ? 'New Folder' : 'New File', message: form.element, onEscape: true,
    buttons: { cancel: { label: 'Cancel', className: 'btn-default' }, create: { label: 'Create', className: 'btn-primary', callback: () => {
      const result = form.validateAndRead();
      if (!result.ok) return false;
      (async () => {
        try {
          if ('content' in result && typeof result.content === 'string') {
            await fs.writeFileImmediate(result.path, result.content, true);
            current_project.updateFile(result.path, result.content);
            refreshWindowList();
            projectWindows.createOrShow(result.path);
          } else {
            await fs.createFolder(result.path);
            selectedExplorerFolder = result.path;
            refreshWindowList();
          }
          dialog.modal('hide');
        } catch (error) { alertError('Could not create entry: ' + escapeHTML(String(error))); }
      })();
      return false;
    } } },
  } as any);
  dialog.attr({ 'aria-hidden': 'false', 'aria-label': folder ? 'New Folder' : 'New File' });
  dialog.on('shown.bs.modal', () => form.focusFirst());
}

function deleteCurrentWorkspace() {
  const fs = activeWorkspaceFs;
  if (!fs || fs.readOnly) return;
  flushEditorChanges();
  const dialog = bootbox.confirm({ title: 'Delete Workspace?', message: 'Delete <strong>' + escapeHTML(fs.summary.name) + '</strong> and all its files? This cannot be undone.',
    buttons: { confirm: { label: 'Delete Workspace', className: 'btn-danger' }, cancel: { label: 'Cancel' } },
    callback: async (ok: boolean) => { if (ok) { try {
      await fs.flushPendingWrites();
      await deleteServerWorkspace(fs.workspaceId);
      await navigateWorkspace('none');
    } catch (error) { alertError('Could not delete workspace: ' + escapeHTML(String(error))); } } },
  } as any);
  dialog.attr({ 'aria-hidden': 'false', 'aria-label': 'Delete Workspace' });
}

function _exportFiles() {
  const content = document.createElement('div');
  content.className = 'export-options';
  let dialog: JQuery;
  const options = [
    { title: 'Active source file', detail: 'Download the file open in the editor.', run: _downloadSourceFile },
    { title: 'Compiled program', detail: 'Download the current C64 program (.prg or .bin).', run: _downloadROMImage },
    { title: 'Current project (.zip)', detail: 'Download the files loaded in this project.', run: _downloadProjectZipFile },
  ];
  for (const option of options) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'export-option';
    const label = document.createElement('strong');
    label.textContent = option.title;
    const detail = document.createElement('span');
    detail.textContent = option.detail;
    button.append(label, detail);
    button.addEventListener('click', (event) => {
      dialog.modal('hide');
      flushEditorChanges();
      option.run(event);
    });
    content.appendChild(button);
  }
  dialog = bootbox.dialog({
    title: 'Export files',
    message: content,
    onEscape: true,
    buttons: { close: { label: 'Close', className: 'btn-default' } },
  } as any);
}

// called from index.html
async function handleFileUpload(files: FileList) {
  if (!files || !files.length) return;
  if (activeWorkspaceFs) {
    const fs = activeWorkspaceFs;
    for (const file of Array.from(files)) {
      const path = selectedExplorerFolder ? selectedExplorerFolder + '/' + file.name : file.name;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const data = isProbablyBinary(file.name, bytes) ? bytes : byteArrayToUTF8(bytes).replace(/\r\n/g, '\n');
        await fs.writeFileImmediate(path, data, true);
        current_project.updateFile(path, data);
      } catch (error) {
        refreshWindowList();
        alertError('Could not import ' + escapeHTML(file.name) + ': ' + escapeHTML(String(error)));
        return;
      }
    }
    refreshWindowList();
    return;
  }
  let saved: string[];
  try {
    saved = (await store.keys()) || [];
  } catch (error) {
    alertError('Could not read the workspace. No files were imported.');
    return;
  }
  const savedNames = new Set(saved);
  const conflicts = Array.from(files).map(file => file.name)
    .filter(name => savedNames.has(name) || current_project.getFile(name) != null);
  if (conflicts.length) {
    const replace = await new Promise<boolean>((resolve) => bootbox.confirm({
      title: 'Replace existing files?',
      message: '<p>These names already exist in the project or workspace:</p><p><strong>' +
        conflicts.map(escapeHTML).join('<br>') + '</strong></p><p>Replacing them cannot be undone.</p>',
      buttons: { confirm: { label: 'Replace files', className: 'btn-danger' }, cancel: { label: 'Cancel' } },
      callback: resolve,
    } as any));
    if (!replace) return;
  }
  for (const file of Array.from(files)) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const data: FileData = isProbablyBinary(file.name, bytes)
        ? bytes : byteArrayToUTF8(bytes).replace(/\r\n/g, '\n');
      // Confirm the write before reporting success or allowing navigation.
      await projectWindows.importFile(file.name, data);
    } catch (error) {
      refreshWindowList();
      await updateSelector();
      alertError('Could not import ' + escapeHTML(file.name) + '. Files already imported remain in the workspace.');
      return;
    }
  }
  refreshWindowList();
  await updateSelector();
  if (files.length > 1) {
    alertInfo('Files imported into the current workspace.');
  } else {
    const uploadedName = files[0].name;
    bootbox.confirm({
      title: 'File imported',
      message: '<p><strong>' + escapeHTML(uploadedName) + '</strong> was copied into the workspace.</p>' +
        '<p>Open it as the main file, or keep it for the current project?</p>',
      buttons: {
        confirm: { label: 'Open as project' },
        cancel: { label: 'Keep in workspace' },
      },
      callback: (result) => {
        if (result) {
          qs.file = uploadedName;
          gotoNewLocation();
        }
      },
    });
  }
}

async function _openLocalDirectory(e) {
  var pickerfn = window['showDirectoryPicker'];
  if (!pickerfn) {
    alertError(`This browser can't open local files on your computer, yet. Try Chrome.`);
  }
  var dirHandle = await pickerfn();
  var repoid = dirHandle.name;
  var storekey = '__localfs__' + repoid;
  var fsdata = {
    handle: dirHandle,
  }
  var lstore = localforage.createInstance({
    name: storekey,
    version: 2.0
  });
  await lstore.setItem(storekey, fsdata);
  qs = { localfs: repoid };
  gotoNewLocation(true);
}

async function promptUser(message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    bootbox.prompt(DOMPurify.sanitize(message), (result) => {
      resolve(result);
    });
  });
}

async function getLocalFilesystem(repoid: string): Promise<ProjectFilesystem> {
  const options = { mode: 'readwrite' };
  var storekey = '__localfs__' + repoid;
  var lstore = localforage.createInstance({
    name: storekey,
    version: 2.0
  });
  var fsdata: any = await lstore.getItem(storekey);
  var dirHandle = fsdata.handle as any;
  console.log(fsdata, dirHandle);
  var granted = await dirHandle.queryPermission(options);
  console.log(granted);
  if (granted !== 'granted') {
    await promptUser(`Request permissions to access filesystem?`);
    granted = await dirHandle.requestPermission(options);
  }
  if (granted !== 'granted') {
    alertError(`Could not get permission to access filesystem.`);
    return;
  }
  const lastWriteTime: { [path: string]: number } = {};
  return {
    getFileData: async (path) => {
      console.log('getFileData', path);
      let fileHandle = await dirHandle.getFileHandle(path, { create: false });
      let file = await fileHandle.getFile();
      // always read bytes, then sniff the content -- the extension alone can't
      // tell a binary resource (e.g. .vgr3) from text
      return bytesToFileData(path, new Uint8Array(await file.arrayBuffer()));
    },
    setFileData: async (path, data) => {
      lastWriteTime[path] = Date.now();
      const fileHandle = await dirHandle.getFileHandle(path, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(data);
      await writable.close();
    },
    onFileSystemUpdate: (callback: (path: string) => void) => {
      // Experimental API:
      // https://developer.mozilla.org/docs/Web/API/FileSystemObserver
      if (typeof (window as any).FileSystemObserver === 'undefined') {
        return;
      }
      const observer = new (window as any).FileSystemObserver((records, observer) => {
        for (const record of records) {
          // TODO Handle different types of changes intelligently.
          // https://developer.mozilla.org/docs/Web/API/FileSystemChangeRecord#type
          if (record.changedHandle) {
            const path = record.changedHandle.name;
            // Ignore filesystem notifications that are likely from our own recent writes,
            // so that onFileChanged in ui.ts doesn't call assets editor's refresh(true).
            // TODO: Consider better options than a time based threshold.
            if (Date.now() - (lastWriteTime[path] || 0) < 2000) continue;
            callback(path);
          }
        }
      });
      observer.observe(dirHandle, { recursive: true });
    }
  }
}

export function getCurrentMainFilename(): string {
  return getFilenameForPath(current_project?.mainPath || '');
}

export function getCurrentEditorFilename(): string {
  return getFilenameForPath(projectWindows.getActiveID());
}


function _revertFile(e) {
  var wnd = projectWindows.getActive();
  var fn = projectWindows.getActiveID();
  var isBinary = wnd && wnd.setData && !wnd.setText;
  if (wnd && (wnd.setText || wnd.setData)) {
    var url = "presets/" + getBasePlatform(platform_id) + "/" + fn;
    getWithBinary(url, (data) => {
      if (data == null) {
        if (repo_id) alertError("Can only revert built-in examples. If you want to revert all files, You can pull from the repository.");
        else alertError("Can only revert built-in examples.");
        return;
      }
      bootbox.confirm({
        title: 'Revert example?',
        message: '<p>Restore <strong>' + escapeHTML(fn) + '</strong> to its original contents?</p><p>Local edits to this file will be lost.</p>',
        buttons: { confirm: { label: 'Revert file', className: 'btn-danger' }, cancel: { label: 'Cancel' } },
        callback: (ok) => {
          if (ok) {
            if (isBinary) {
              wnd.setData(data as Uint8Array);
              current_project.updateFile(fn, data as Uint8Array);
            } else {
              wnd.setText(data as string);
            }
          }
        },
      } as any);
    }, isBinary ? 'arraybuffer' : 'text');
  } else {
    alertError("Cannot revert the active window. Please choose a text file.");
  }
}

function _deleteFile(e) {
  if (activeWorkspaceFs) {
    const fs = activeWorkspaceFs;
    flushEditorChanges();
    const fn = projectWindows.getActiveID();
    if (fs.readOnly || !fn || fn === current_project.mainPath || fn === 'c64workspace.json' || current_project.getFile(fn) == null) {
      alertError('Choose a writable file other than the startup file or workspace manifest.');
      return;
    }
    bootbox.confirm({ title: 'Delete File?', message: 'Delete <strong>' + escapeHTML(fn) + '</strong>? This cannot be undone.',
      callback: async (ok: boolean) => { if (ok) { try {
         await fs.deleteEntry(fn);
         delete current_project.filedata[fn];
         searchService.onFileRemoved(fn);
        refreshWindowList();
        projectWindows.createOrShow(current_project.mainPath);
      } catch (error) { alertError('Could not delete file: ' + escapeHTML(String(error))); } } },
    } as any);
    return;
  }
  var wnd = projectWindows.getActive();
  if (wnd && wnd.getPath && current_project.getFile(projectWindows.getActiveID()) != null) {
    var fn = projectWindows.getActiveID();
    bootbox.confirm({
      title: 'Remove workspace file?',
      message: '<p>Remove <strong>' + escapeHTML(fn) + '</strong> from this workspace?</p>' +
        '<p>Local changes cannot be recovered. Built-in examples remain available.</p>',
      buttons: { confirm: { label: 'Remove file', className: 'btn-danger' }, cancel: { label: 'Cancel' } },
      callback: (ok) => {
        if (ok) {
          store.removeItem(fn).then(() => {
            if (qs.file == fn) {
              userPrefs.unsetLastPreset();
              gotoNewLocation();
            } else {
               delete current_project.filedata[fn];
               searchService.onFileRemoved(fn);
              refreshWindowList();
              window.location.hash = '#' + encodeURIComponent(current_project.mainPath);
              updateSelector();
              alertInfo('Removed ' + escapeHTML(fn) + ' from the workspace.');
            }
          });
        }
      },
    } as any);
  } else {
    alertError("Cannot delete the active window.");
  }
}

function _renameFile(e) {
  if (activeWorkspaceFs) {
    const fs = activeWorkspaceFs;
    flushEditorChanges();
    const fn = projectWindows.getActiveID();
    if (fs.readOnly || !fn || current_project.getFile(fn) == null || fn === 'c64workspace.json') {
      alertError('Choose a writable file other than the workspace manifest.');
      return;
    }
    bootbox.prompt({ title: 'Rename file', value: fn, callback: async (next: string) => {
      if (!next || next === fn || !checkEnteredFilename(next)) return;
      try {
        await fs.renameEntry(fn, next);
        await navigateWorkspace(fs.workspaceId);
      } catch (error) { alertError('Could not rename file: ' + escapeHTML(String(error))); }
    } } as any);
    return;
  }
  var wnd = projectWindows.getActive();
  if (wnd && wnd.getPath && current_project.getFile(wnd.getPath()) != null) {
    var fn = projectWindows.getActiveID();
    bootbox.prompt({
      title: "Rename file<br><span class='dialog-help'>References in other files are not changed.</span>",
      value: fn,
      callback: async (newfn) => {
        var data = current_project.getFile(wnd.getPath());
        if (newfn && newfn != fn && data != null) {
          if (!checkEnteredFilename(newfn)) return;
          try {
            const builtIn = (platform.getPresets ? platform.getPresets() : []).some(preset => preset.id === newfn);
            if (builtIn || (await store.getItem(newfn)) != null || current_project.getFile(newfn) != null) {
              alertError('A file with that name already exists. Choose another name.');
              return;
            }
            // Write the new file before removing the old one; a failed write
            // must never discard the existing contents.
            await store.setItem(newfn, data);
            await store.removeItem(fn);
            updateSelector();
            if (fn == current_project.mainPath) {
              reloadProject(newfn);
            } else {
               delete current_project.filedata[fn];
               searchService.onFileRemoved(fn);
              current_project.updateFile(newfn, data);
              refreshWindowList();
              window.location.hash = '#' + encodeURIComponent(newfn);
              alertInfo('File renamed. Update any references to the old name.');
            }
          } catch (error) {
            alertError('Could not rename the file. Check the workspace before trying again.');
          }
        }
      }
    });
  } else {
    alertError("Cannot rename the active window.");
  }
}



function populateExamples(sel, filter: string, groupLabel: string) {
  let files = {};
  let optgroup;
  const PRESETS = platform.getPresets ? platform.getPresets() : [];
  for (var i = 0; i < PRESETS.length; i++) {
    var preset = PRESETS[i];
    if (filter != PRESET_FILTER_ALL && preset.category != filter) continue;
    var name = preset.chapter ? (preset.chapter + ". " + preset.name) : preset.name;
    var isCurrentPreset = preset.id == current_project.mainPath;
    if (groupLabel) {
      // a filter shows one group, labelled with the filter
      if (!optgroup) optgroup = $("<optgroup />").attr('label', groupLabel).appendTo(sel);
    } else if (preset.category) {
      optgroup = $("<optgroup />").attr('label', 'Examples: ' + preset.category).appendTo(sel);
    } else if (!optgroup) {
      optgroup = $("<optgroup />").attr('label', 'Examples').appendTo(sel);
    }
    optgroup.append($("<option />").val(preset.id).text(name).attr('selected', isCurrentPreset ? 'selected' : null));
    if (isCurrentPreset) current_preset = preset;
    files[preset.id] = name;
  }
  return files;
}

function getPlatformRepos() {
  const repos = [];
  if (hasLocalStorage && !isElectron) {
    var allrepos = getRepos();
    if (allrepos) {
      for (let repopath in allrepos) {
        var repo = allrepos[repopath];
        if (repo.platform_id && getBasePlatform(repo.platform_id) == getBasePlatform(platform_id)) {
          repos.push({ id: repo.url, label: repo.url.substring(repo.url.indexOf('/')) });
        }
      }
    }
  }
  return repos;
}

function populateRepos(sel: JQuery, repos, label: string) {
  if (repos.length) {
    let optgroup = $("<optgroup />").attr('label', label).appendTo(sel);
    for (const repo of repos) {
      optgroup.append($("<option />").val(repo.id).text(repo.label));
    }
  }
}

function populateFiles(sel: JQuery, keys: string[], category: string, prefix: string, foundFiles: {}) {
  let optgroup;
  for (var i = 0; i < keys.length; i++) {
    let key = keys[i];
    if (key.startsWith(prefix) && !foundFiles[key]) {
      if (!optgroup) optgroup = $("<optgroup />").attr('label', category).appendTo(sel);
      let name = key.substring(prefix.length);
      optgroup.append($("<option />").val(key).text(name).attr('selected', (key == current_project.mainPath) ? 'selected' : null));
    }
  }
}

function finishSelector(sel) {
  sel.css('visibility', 'visible');
  // create option if not selected
  var main = current_project.mainPath;
  if (sel.val() != main) {
    sel.append($("<option />").val(main).text(main).attr('selected', 'selected'));
  }
}

// Keep in step with the filter menu's hidden-md/hidden-sm/hidden-xs classes in
// index.html: the menu is only there on very large screens.
const PRESET_FILTER_MIN_WIDTH = 1200;

function isPresetFilterAvailable(): boolean {
  return typeof window === 'undefined' || !window.matchMedia
    || window.matchMedia('(min-width:' + PRESET_FILTER_MIN_WIDTH + 'px)').matches;
}

function updatePresetFilterMenu(filters: PresetFilter[], selected: string) {
  const menu = $("#preset_filter_menu");
  const button = $("#presetFilterButton");
  if (filters.length <= 1) {
    menu.hide();
    button.removeClass("filtering");
    return;
  }
  menu.show();
  const filtering = selected != PRESET_FILTER_ALL;
  button.toggleClass("filtering", filtering)
    .attr('title', filtering ? 'Filter Workspaces (Filtering by ' + getPresetFilterLabel(filters, selected) + ')' : 'Filter Workspaces');
  const ul = $("#presetFilterList").empty();
  for (const filter of filters) {
    const link = $('<a class="dropdown-item" href="javascript:void(0)">')
      .text(filter.label)
      .attr('data-preset-filter', filter.key)
      .on('click', (e) => {
        e.preventDefault();
        selectPresetFilter(filter.key);
      });
    if (filter.key == selected) link.addClass("dropdown-item-checked");
    ul.append($('<li>').append(link));
  }
}

function selectPresetFilter(key: string) {
  selectedPresetFilter = key;
  userPrefs.setPresetFilter(key);
  updateSelector();
}

async function updateSelector() {
  var sel = $("#preset_select").empty();
  const showBuiltIn = loadSettings().showBuiltInExamples !== false;
  if (!isEmbed && !isElectron) {
    try { cachedWorkspaces = await fetchWorkspaceList(); }
    catch (error) {
      sel.append($('<option>').val('none').text('Workspace server unavailable')).css('visibility', 'visible');
      return;
    }
    const filterableWorkspaces = showBuiltIn
      ? cachedWorkspaces
      : cachedWorkspaces.filter(ws => ws.scope !== 'examples');
    const filters = getWorkspaceCategoryFilters(filterableWorkspaces);
    if (selectedPresetFilter == null) selectedPresetFilter = userPrefs.getPresetFilter();
    selectedPresetFilter = resolvePresetFilter(filters, selectedPresetFilter);
    const filter = isPresetFilterAvailable() ? selectedPresetFilter : PRESET_FILTER_ALL;
    if (isPresetFilterAvailable() && filterableWorkspaces.length > 0) {
      updatePresetFilterMenu(filters, selectedPresetFilter);
    } else {
      $('#preset_filter_menu').hide();
    }
    if (!activeWorkspaceFs) sel.append($('<option>').val('none').text('No workspace open'));
    const groups = new Map<string, JQuery>();
    for (const ws of cachedWorkspaces) {
      const isActiveWs = ws.id === activeWorkspaceFs?.workspaceId;
      if (!showBuiltIn && ws.scope === 'examples' && !isActiveWs) continue;
      if (filter !== PRESET_FILTER_ALL && ws.category !== filter && !isActiveWs) continue;
      let group = groups.get(ws.category);
      if (!group) { group = $('<optgroup>').attr('label', ws.category).appendTo(sel); groups.set(ws.category, group); }
      group.append($('<option>').val(ws.id).text(ws.name));
    }
    if (sel.find('option').length === 0) {
      sel.append($('<option>').val('none').text('No user workspaces'));
    }
    sel.val(activeWorkspaceFs?.workspaceId || 'none').css('visibility', 'visible');
    sel.off('change').change(function () { const id = String($(this).val()); if (id !== 'none') navigateWorkspace(id); });
    return;
  }
  const PRESETS = platform.getPresets ? platform.getPresets() : [];
  current_preset = PRESETS.find(preset => preset.id == current_project.mainPath);
  if (!repo_id) {
    // normal: populate repos, examples, and local files, narrowed by the filter menu
    const presetIds = new Set(PRESETS.map(preset => preset.id));
    let keys = await store.keys();
    if (!keys) keys = [];
    const localFiles = keys.filter(key => !presetIds.has(key));
    const repos = getPlatformRepos();
    if (selectedPresetFilter == null) selectedPresetFilter = userPrefs.getPresetFilter();
    let filter = PRESET_FILTER_ALL;
    let filterLabel = "All";
    if (isPresetFilterAvailable()) {
      const filters = getPresetFilters(PRESETS, localFiles.length > 0, repos.length > 0);
      selectedPresetFilter = resolvePresetFilter(filters, selectedPresetFilter);
      updatePresetFilterMenu(filters, selectedPresetFilter);
      filter = selectedPresetFilter;
      filterLabel = getPresetFilterLabel(filters, filter);
    } else {
      // the filter menu is hidden here, so don't narrow the picker by an
      // invisible filter
      $("#preset_filter_menu").hide();
    }
    // when a filter is on, the picker's option list says so at the top
    const groupLabel = filter == PRESET_FILTER_ALL ? null : 'Filtering by category "' + filterLabel + '"';
    const all = filter == PRESET_FILTER_ALL;
    if (all || filter == PRESET_FILTER_REPOSITORIES) {
      populateRepos(sel, repos, groupLabel || 'Repositories');
    }
    let foundFiles = {};
    if (showBuiltIn && (all || PRESETS.some(preset => preset.category == filter))) {
      foundFiles = populateExamples(sel, filter, groupLabel);
    }
    if (all || filter == PRESET_FILTER_LOCAL_FILES) {
      populateFiles(sel, localFiles, groupLabel || "Local Files", "", foundFiles);
    }
    finishSelector(sel);
  } else {
    $("#preset_filter_menu").hide();
    sel.append($("<option />").val('/').text('Leave Repository'));
    $("#repo_name").text(getFilenameForPath(repo_id) + '/').show();
    // repo: populate all files
    await populateFiles(sel, (await store.keys()) || [], repo_id, "", {});
    finishSelector(sel);
  }
  // set click handlers
  sel.off('change').change(function (e) {
    reloadProject($(this).val().toString());
  });
}

function getErrorElement(err: WorkerError) {
  var span = $('<p/>');
  if (err.path != null) {
    var s = err.line ? err.label ? `(${err.path} @ ${err.label})` : `(${err.path}:${err.line})` : `(${err.path})`
    var link = $('<a/>').text(s);
    var path = err.path;
    // TODO: hack because examples/foo.a only gets listed as foo.a
    if (path == getCurrentMainFilename()) path = current_project.mainPath;
    // click link to open file, if it's available...
    if (projectWindows.isWindow(path)) {
      link.click((ev) => {
        var wnd = projectWindows.createOrShow(path);
        if (wnd instanceof SourceEditor) {
          wnd.navigateToLine(err.line);
        }
      });
    }
    span.append(link);
    span.append('&nbsp;');
  }
  var msg = $('<span/>');
  appendErrorText(msg[0], err.msg);
  span.append(msg);
  appendErrorHelp(span[0] as HTMLElement, err.help, err.topic);
  return span;
}

function hideErrorAlerts() {
  $("#error_alert").hide();
  errorWasRuntime = false;
  if (bottomPanelView) {
    bottomPanelView.clearRuntimeProblems();
  }
}

function showErrorAlert(errors: WorkerError[], runtime: boolean) {
  errorWasRuntime = runtime;
  if (!isEmbed && bottomPanelView) {
    $("#error_alert").hide();
    if (runtime) {
      bottomPanelView.setRuntimeProblems(errors, { reveal: true });
      for (const err of errors.slice(0, 5)) {
        bottomPanelView.appendOutput({
          channel: 'ide',
          source: 'Runtime',
          message: err.msg,
          level: 'error',
        });
      }
    } else {
      bottomPanelView.setBuildProblems(errors, { revealOnErrors: true });
    }
    return;
  }
  var div = $("#error_alert_msg").empty();
  for (var err of errors.slice(0, 10)) {
    div.append(getErrorElement(err));
  }
  $("#error_alert").show();
}

function showExceptionAsError(err, msg: string) {
  if (msg != null) {
    var werr: WorkerError = { msg: msg, line: 0 };
    if (err instanceof EmuHalt && err.$loc) {
      werr = { ...err.$loc, msg };
    }
    showErrorAlert([werr], true);
  }
}

// warnings of the build that made the current output, kept for unchanged rebuilds
var lastWarnings: WorkerError[] | null = null;

async function setCompileOutput(data: WorkerResult) {
  if (data && 'uppercaseOnly' in data) {
    setUppercaseOnly(data.uppercaseOnly);
  }
  if (bottomPanelView && data && 'stdio' in data && data.stdio && data.stdio.length > 0) {
    bottomPanelView.appendToolStdio(data.stdio);
  }
  // errors? mark them in editor
  if (data && 'errors' in data && data.errors.length > 0) {
    toolbar.addClass("has-errors");
    projectWindows.setErrors(data.errors);
    refreshWindowList(); // to make sure windows are created for showErrorAlert()
    if (bottomPanelView) {
      bottomPanelView.clearRuntimeProblems();
      bottomPanelView.setBuildProblems(data.errors, { revealOnErrors: true });
      const errCount = data.errors.filter((e) => e.severity !== 'warning').length || data.errors.length;
      const errLabel = errCount === 1 ? '1 errore' : `${errCount} errori`;
      bottomPanelView.appendOutput({
        channel: 'ide',
        source: 'IDE',
        message: `Compilazione fallita su ${current_project.mainPath || 'progetto'} (${errLabel}).`,
        level: 'error',
      });
    }
    if (isEmbed) {
      // warnings only get gutter markers; a tool that failed with nothing but warnings still shows them
      showErrorAlert(hasErrors(data.errors) ? data.errors.filter((e) => e.severity !== 'warning') : data.errors, false);
    } else {
      $("#error_alert").hide();
      errorWasRuntime = false;
    }
  } else {
    toolbar.removeClass("has-errors"); // may be added in next callback
    projectWindows.setErrors(null);
    hideErrorAlerts();
    // exit if compile output unchanged; its warnings still apply
    if (data == null || ('unchanged' in data && data.unchanged)) {
      if (lastWarnings) projectWindows.setErrors(lastWarnings);
      return;
    }
    // make sure it's a WorkerOutputResult
    if (!('output' in data)) return;
    // warnings don't fail the build: mark them in the editor, without the alert
    lastWarnings = data.warnings && data.warnings.length > 0 ? data.warnings : null;
    if (lastWarnings) projectWindows.setErrors(lastWarnings);
    // process symbol map
    platform.debugSymbols = new DebugSymbols(data.symbolmap, data.debuginfo, data.symbolsizes);
    compparams = data.params;
    const d64Entry = data.artifacts?.entries?.find((e) => e.format === 'd64' && e.valid && e.data instanceof Uint8Array);
    let diskChanged = false;
    if (typeof (platform as any).setDiskImage === 'function') {
      diskChanged = (platform as any).setDiskImage(d64Entry ? (d64Entry.data as Uint8Array) : null, d64Entry?.filename);
      if (bottomPanelView) {
        (platform as any).onFallbackNotice = (message: string) => {
          bottomPanelView.appendOutput({ channel: 'ide', source: 'Runtime', message, level: 'info' });
        };
      }
      const wsRom1541 = current_project?.getFile('1541.rom');
      if (wsRom1541 instanceof Uint8Array && platform.loadBIOS) {
        platform.loadBIOS('1541.rom', wsRom1541);
      }
    }
    // load ROM
    var rom = data.output;
    var romUnchanged = false;
    if (rom != null) {
      if (current_output && arrayCompare(rom, current_output) && !diskChanged) {
        romUnchanged = true;
        console.log("unchanged, skipping loadROM");
      } else {
        try {
          clearBreakpoint();
          _resetRecording();
          await platform.loadROM(getCurrentPresetTitle(), rom, data.origin);
          current_output = rom;
          // re-arm breakpoints before the new ROM gets to run: clearBreakpoint()
          // above disarmed them, and code that only runs at startup (main() on the
          // C64, say) would race past them before anything else re-armed
          if (!userPaused) {
            if (bpStore.getEnabled().length == 0 || !armBreakpoints()) _resume();
          } else if (platform.isRunning()) {
            platform.pause();
          }
          writeOutputROMFile();
        } catch (e) {
          console.log(e);
          toolbar.addClass("has-errors");
          showExceptionAsError(e, e + "");
          current_output = null;
          refreshWindowList();
          return;
        }
      }
    }
    // update all windows, generated build files and artifacts dock
    refreshWindowList();
    current_project.iterateGeneratedFiles((gf) => {
      const wnd = projectWindows.id2window[gf.path];
      if (wnd instanceof BinaryFileView && gf.data instanceof Uint8Array) {
        wnd.setData(gf.data);
      } else if (wnd instanceof GeneratedTextView) {
        wnd.refresh(false);
      }
    });
    if (artifactsDockView) {
      artifactsDockView.refresh(false);
    }
    if (bottomPanelView) {
      const buildAndContractProblems: BottomPanelProblem[] = (lastWarnings || []).map((w) => ({
        ...w,
        source: 'build',
      }));
      if (data.artifacts && data.artifacts.entries) {
        const outDir = (data.artifacts.outputDir || 'build').replace(/^\/+|\/+$/g, '') || 'build';
        for (const entry of data.artifacts.entries) {
          if (!entry.valid) {
            buildAndContractProblems.push({
              path: `${outDir}/${entry.filename}`,
              line: 0,
              msg: entry.validationError || `Artefatto ${entry.filename} non valido.`,
              severity: 'error',
              source: 'contract',
            });
          }
        }
      }
      const hasContractError = buildAndContractProblems.some((p) => p.severity !== 'warning');
      bottomPanelView.setBuildProblems(buildAndContractProblems, { revealOnErrors: hasContractError });
      if (!romUnchanged && rom != null) {
        const byteLen = rom instanceof Uint8Array ? rom.byteLength : 0;
        const artCount = data.artifacts ? data.artifacts.entries.length : 0;
        const artWord = artCount === 1 ? '1 artefatto' : `${artCount} artefatti`;
        const artNote = data.artifacts
          ? `, ${artWord} in ${data.artifacts.outputDir || 'build'}/`
          : '';
        bottomPanelView.appendOutput({
          channel: 'ide',
          source: 'IDE',
          message: `Compilazione completata: ${current_project.mainPath || 'ROM'} (${byteLen} B${artNote}).`,
          level: 'success',
        });
      }
    }
    projectWindows.refresh(false);
    // updating a listing clears the editor's markers, so mark the warnings again
    projectWindows.refreshErrors();
  }
}

async function loadBIOSFromProject() {
  if (platform.loadBIOS) {
    var biospath = platform_id + '.rom';
    var biosdata = await store.getItem(biospath);
    if (biosdata != null && biosdata instanceof Uint8Array) {
      console.log('loading BIOS', biospath, biosdata.length + " bytes")
      try {
        platform.loadBIOS(biospath, biosdata);
      } catch (e) {
        // A bad BIOS file must not lock us out of the IDE (and its file manager):
        // the platform keeps running with its built-in BIOS, so we warn and go on.
        console.log(e);
        alertError(`Could not load BIOS file "${biospath}": ${e.message || e + ''}<br><br>` +
          'The emulator will use its built-in BIOS. Delete or rename the file to fix this.');
      }
    } else {
      console.log('BIOS file must be binary')
    }
  }
}

function hideDebugInfo() {
  // [c64lp] the #mem_info element was removed (index.html): internal state
  // lives in the Sonde "Stato interno" panel — nothing to hide here anymore
}

function showDebugInfo(state?) {
  // [c64lp] Wave 2B/5: this fork is C64-only (PLATFORMS = c64, c64.wasm,
  // c64.vc64), and the internal state (CPU/CIA/VIC/SID/...) lives in the
  // Sonde menu as the "Stato interno" panel (#c64state), which reads the same
  // platform.getDebugInfo() categories — so the raw mem_info blob under the
  // emulator screen is dead code and stays hidden
  hideDebugInfo();
}

function setDebugButtonState(btnid: string, btnstate: string) {
  $("#debug_bar, #run_bar").find("button").removeClass("btn_active").removeClass("btn_stopped");
  $("#dbg_" + btnid).addClass("btn_" + btnstate);
  refreshShortcutBar();
}

// context-sensitive shortcut providers for the bottom bar

function jumpToError(err: WorkerError) {
  var path = err.path == getCurrentMainFilename() ? current_project.mainPath : err.path;
  if (!path || !projectWindows.isWindow(path)) return;
  lastViewClicked = path;
  var wnd = projectWindows.createOrShow(path);
  if (wnd instanceof SourceEditor && err.line > 0) {
    wnd.navigateToLine(err.line);
  }
}

// go-to-address (mod+shift+g): works while the Disassembly, Memory Browser,
// or VRAM Browser is the active view; accepts a hex address ("$1234", "0x1234",
// "1234") or a symbol name ("main")

function getGoToAddressView(): DisassemblerView | MemoryView | null {
  var wnd = projectWindows.getActive();
  if (wnd instanceof DisassemblerView || wnd instanceof MemoryView) return wnd;
  return null;
}

export function parseGoToTarget(s: string): number {
  var target = resolveDebuggerTarget(s, platform && platform.debugSymbols && platform.debugSymbols.symbolmap);
  return target ? target.addr : -1;
}

function promptGoToAddress(): boolean {
  var wnd = getGoToAddressView();
  if (!wnd) return false;
  var cur = (wnd as any).getCursorPC ? (wnd as any).getCursorPC() : -1;
  (bootbox as any).prompt({
    title: "Go to Address",
    placeholder: "address in hex",
    value: cur >= 0 ? hex(cur, 4) : "",
    callback: (result: string) => {
      if (!result) return; // canceled or empty
      var addr = parseGoToTarget(result);
      if (isNaN(addr) || addr < 0) {
        alertError("Can't find address or symbol: " + DOMPurify.sanitize(result));
        return;
      }
      wnd.goToAddress(addr);
    }
  });
  return true;
}

function getGlobalShortcuts(): Shortcut[] {
  var shortcuts: Shortcut[] = [];
  if (platform && isPlatformReady()) {
    shortcuts.push({ key: 'F1', label: 'Help', fn: showContextHelp });
    // single-key pause/resume toggle (works while the editor is focused);
    // mod+shift+h / mod+shift+g still work outside the editor.
    // pushed first so its position doesn't shift when other chips come and
    // go as the debug session starts
    if (platform.isRunning) {
      shortcuts.push({ key: 'F8', label: platform.isRunning() ? 'Pause' : 'Resume', fn: togglePauseResume });
    }
    // debug shortcuts appear only once a debug session has started
    if (platform.setupDebug && platform.runEval) // TODO??
        shortcuts.push({ key: 'mod+shift+d', label: 'Reset & Break', fn: resetAndDebug });
    if (!debugSessionActive) {
      shortcuts.push({ key: 'mod+shift+r', label: 'Reset & Run', fn: resetAndRun });
      shortcuts.push({ key: 'mod+shift+f', label: 'Search', fn: openSearchDialog });
    }
    if (getGoToAddressView()) {
      // mod+shift+g becomes "Go To Address" while a debug tool view is active
      shortcuts.push({ key: 'mod+shift+g', label: 'Go To Address', fn: promptGoToAddress });
    }
  }
  return shortcuts;
}

function getDebugShortcuts(): Shortcut[] {
  var shortcuts: Shortcut[] = [];
  if (!debugSessionActive || !platform || !isPlatformReady()) return shortcuts;
  var running = platform.isRunning && platform.isRunning();
  if (platform.step)
    shortcuts.push({ key: 'mod+shift+l', label: 'Step', fn: singleStep });
  if (platform.stepOver)
    shortcuts.push({ key: 'mod+shift+k', label: 'Step Over', fn: stepOver });
  if (platform.runUntilReturn)
    shortcuts.push({ key: 'mod+shift+i', label: 'Step Out', fn: runUntilReturn });
  if (platform.stepBack)
    shortcuts.push({ key: 'mod+shift+j', label: 'Step Back', fn: runStepBackwards });
  if (platform.runToVsync)
    shortcuts.push({ key: 'mod+shift+x', label: 'Next Frame', fn: singleFrameStep });
  if (platform.restartAtPC)
    shortcuts.push({ key: 'mod+shift+a', label: 'Restart at Cursor', fn: restartAtCursor });
  // TODO: check to see if line has debug info
  if ((platform.runEval || platform.runToPC) && !platform_id.startsWith('verilog'))
    shortcuts.push({ key: 'mod+shift+y', label: 'Run To Line', fn: runToCursor });
  // session-level actions are always available once debugging
  //shortcuts.push({ key: 'mod+shift+e', label: recorderActive ? 'Stop Recording' : 'Record', fn: _toggleRecording });
  return shortcuts;
}

function isPlatformReady() {
  return platform && current_output != null;
}

function checkRunReady() {
  if (!isPlatformReady()) {
    alertError("Can't do this until build successfully completes.");
    return false;
  } else
    return true;
}

// find the best known listing window + source line for a PC value, among
// listings with a window we can show (see ProjectWindows.isWindow -- this
// just means "known window id", not "currently open"). Pure logic lives in
// listinglocation.ts (unit tested); this just wires up the live IDE state.
function findListingLocation(pc: number): { wndid: string, line: number } | null {
  return findListingLocationPure(pc, {
    listings: current_project.getListings(),
    filename2path: current_project.filename2path,
    isWindow: (id) => projectWindows.isWindow(id),
    findWindowWithFilePrefix: (fn) => projectWindows.findWindowWithFilePrefix(fn),
    symbolAddrs: platform.debugSymbols && platform.debugSymbols.symbolAddrs,
  }, PC_LINE_LOOKAHEAD);
}

// true while the active stop request is a breakpoint run (see armBreakpoints)
var stoppingAtBreakpoint = false;

function openRelevantListing(state: EmuState) {
  // a breakpoint hit always shows its location, whatever view is open
  if (!stoppingAtBreakpoint) {
    // if we clicked on a specific tool, don't switch windows
    if (lastViewClicked && lastViewClicked.startsWith('#')) return;
    // don't switch windows for specific debug commands
    if (['toline', 'restart', 'tovsync', 'stepover'].includes(lastDebugCommand)) return;
  }
  // has to support disassembly, at least
  if (!platform.disassemble) return;
  let pc = state.c ? (state.c.EPC || state.c.PC) : 0;
  // a hit on a source breakpoint goes to the file/line it was set on (window
  // ids for source files are plain paths, e.g. the main file has no '#')
  if (stoppingAtBreakpoint) {
    let hit = resolveBreakpoints().find(r => r.bp.enabled && r.bp.type == 'source' && r.pc == pc && projectWindows.isWindow(r.bp.file));
    if (hit) {
      let wnd = projectWindows.createOrShow(hit.bp.file, true);
      if (wnd instanceof SourceEditor) wnd.highlightLines(hit.bp.line - 1, hit.bp.line - 1);
      return;
    }
  }
  let best = findListingLocation(pc);
  // if no appropriate listing found, use disassembly view
  projectWindows.createOrShow(best ? best.wndid : "#disasm", true);
}

// jump to (and highlight) the best known source line for an address --
// e.g. for a symbol/address breakpoint, which has no stored file/line of
// its own. Falls back to the disassembly view if no source line resolves.
export function openLocationForPC(pc: number) {
  if (!platform.disassemble) return;
  let best = findListingLocation(pc);
  let wnd = projectWindows.createOrShow(best ? best.wndid : "#disasm", true);
  if (best && wnd instanceof SourceEditor) {
    wnd.highlightLines(best.line - 1, best.line - 1);
  } else if (wnd instanceof DisassemblerView) {
    wnd.goToAddress(pc);
  }
}

function uiDebugCallback(state: EmuState) {
  debugSessionActive = true;
  lastDebugState = state;
  showDebugInfo(state);
  openRelevantListing(state);
  projectWindows.refresh(true); // move cursor
  debugTickPaused = true;
}

function setupDebugCallback(btnid?: DebugCommandType) {
  if (platform.setupDebug) {
    platform.setupDebug((state: EmuState, msg: string) => {
      uiDebugCallback(state);
      setDebugButtonState(btnid || "pause", "stopped");
      msg && showErrorAlert([{ msg: "STOPPED: " + msg, line: 0 }], true);
    });
    lastDebugCommand = btnid;
  }
}

export function setupBreakpoint(btnid?: DebugCommandType) {
  if (!checkRunReady()) return;
  stoppingAtBreakpoint = false;
  debugSessionActive = true;
  _disableRecording();
  setupDebugCallback(btnid);
  if (btnid) setDebugButtonState(btnid, "active");
  refreshShortcutBar();
}

function _pause() {
  debugSessionActive = true;
  if (platform && platform.isRunning()) {
    platform.pause();
    console.log("Paused");
  }
  setDebugButtonState("pause", "stopped");
}

function pause() {
  if (!checkRunReady()) return;
  clearBreakpoint();
  _pause();
  userPaused = true;
  refreshShortcutBar(); // debug chips appear once the session starts
}

// F8 pauses a running emulator and resumes a paused one. Unmodified and not
// bound by CodeMirror, so it always reaches the IDE -- even while typing in
// the editor, where mod+shift+g stays find-next/previous.
function togglePauseResume() {
  if (!checkRunReady()) return;
  if (platform.isRunning && platform.isRunning()) pause();
  else resume();
}

function _resume() {
  if (!platform.isRunning()) {
    platform.resume();
    console.log("Resumed");
  }
  setDebugButtonState("go", "active");
  if (errorWasRuntime) { hideErrorAlerts(); }
}

function resume() {
  if (!checkRunReady()) return;

  // If there are enabled breakpoints, resume with them armed; the debug
  // session stays active so the debug chips keep showing
  if (bpStore.getEnabled().length > 0 && armBreakpoints()) {
    if (!platform.isRunning()) {
      projectWindows.refresh(false);
    }
    userPaused = false;
    lastViewClicked = null;
    return;
  }

  clearBreakpoint();
  // plain run: end the debug session so the Reset & Run / Search chips return
  // (pause() set debugSessionActive; undo it here unless breakpoints were armed)
  debugSessionActive = false;
  if (!platform.isRunning()) {
    projectWindows.refresh(false);
  }
  _resume();
  userPaused = false;
  lastViewClicked = null;
  refreshShortcutBar();
}

function singleStep() {
  if (!checkRunReady()) return;
  setupBreakpoint("step");
  platform.step();
}

function stepOver() {
  if (!checkRunReady()) return;
  setupBreakpoint("stepover");
  // platform-specific step-over (e.g. BASIC statements) takes precedence
  if (platform.hasCustomStepOver && platform.hasCustomStepOver()) {
    platform.stepOver();
    return;
  }
  // source-level stepping: break at the first PC assigned to a source line,
  // unless we're in the disassembly view -- then assume no line info
  if (projectWindows.getActiveID() != '#disasm') {
    var pcs = getSourceLineStartPCs();
    if (pcs.size > 0 && stepOverSource(pcs)) {
      return;
    }
  }
  // fall back to instruction-level step-over
  if (platform.stepOver) {
    platform.stepOver();
  } else {
    platform.step();
  }
}

var sourcePcsCache: { listings: CodeListingMap, pcs: Set<number> } = null;

// build set of all PCs that begin a source line; cached until next build
function getSourceLineStartPCs(): Set<number> {
  var listings = current_project.getListings();
  if (!sourcePcsCache || sourcePcsCache.listings !== listings) {
    sourcePcsCache = { listings: listings, pcs: sourceLineStartPCs(listings) };
  }
  return sourcePcsCache.pcs;
}

// source-level step over: break at the next line-start PC, but skip over any
// subroutine call made by the current instruction (and interrupts it triggers).
// returns false if source-level stepping isn't possible here.
function stepOverSource(pcs: Set<number>): boolean {
  if (!platform.runEval || !lastDebugState || !lastDebugState.c) return false;
  var pc = lastDebugState.c.EPC || lastDebugState.c.PC;
  var sp0 = platform.getSP ? platform.getSP() : null;
  // if current instruction is a subroutine call, don't stop inside it
  var iscall = false;
  var readfn = platform.readAddress?.bind(platform);
  if (readfn && platform.disassemble) {
    var d = platform.disassemble(pc, readfn);
    iscall = !!(d && d.iscall);
  }
  platform.runEval((c) => {
    var cur = c.EPC || c.PC;
    if (cur == pc) return false;		// haven't left this instruction yet
    if (iscall && sp0 != null && c.SP < sp0) return false;	// inside called subroutine (or IRQ)
    return pcs.has(cur);
  });
  return true;
}

function singleFrameStep() {
  if (!checkRunReady()) return;
  setupBreakpoint("tovsync");
  platform.runToVsync();
}

function getEditorPC(): number {
  var wnd = projectWindows.getActive();
  return wnd && wnd.getCursorPC && wnd.getCursorPC();
}

// Arm all enabled breakpoints from the shared store: break when the CPU
// reaches any breakpoint location (and, for conditional breakpoints, when
// its condition evaluates true). Returns true if anything was armed.
export function armBreakpoints(): boolean {
  if (!checkRunReady()) return false;
  const rbps = resolveBreakpoints().filter(r => r.bp.enabled && !r.error && r.pc >= 0);
  if (rbps.length == 0) return false;
  lastDebugState = null;
  hideDebugInfo();
  projectWindows.refresh(false); // clear any "stopped here" highlight (e.g. Breakpoints window)
  setupBreakpoint("toline");
  stoppingAtBreakpoint = true;
  const targets = new Map<number, CondFn | null>();
  for (const r of rbps) targets.set(r.pc, r.condFn || null);
  if (platform.runEvalAtPC) {
    platform.runEvalAtPC(targets);
  } else if (platform.runToPC) {
    // platform can't arm per-address conditions: break on locations, ignore conditions
    if (rbps.some(r => r.condFn)) console.log("breakpoints: conditions not supported on this platform");
    platform.runToPC([...targets.keys()]);
  } else if (platform.runEval) {
    // platforms without direct CPU controls fall back to a hand-rolled matcher,
    // same as the plain runToPC() function below does in this case
    platform.runEval((c) => {
      const epc = c.EPC != null ? c.EPC : c.PC;
      const cond = targets.get(epc);
      return cond !== undefined && (cond ? cond(c) : true);
    });
  } else {
    return false;
  }
  return true;
}

// push store state into every open editor's gutter markers
function syncEditorBreakpoints() {
  for (var id in projectWindows.id2window) {
    var wnd = projectWindows.id2window[id];
    if (wnd instanceof SourceEditor || wnd instanceof HeaderView) {
      try { wnd.syncBreakpoints(); } catch (e) { }
    }
  }
}

// single store listener: persist, sync UI, and re-arm while running
// (mirrors the old gutter-toggle behavior)
bpStore.subscribe(() => {
  syncEditorBreakpoints();
  if (projectWindows.getActiveID() == '#breakpoints') {
    projectWindows.refresh(false);
  }
  if (isPlatformReady() && platform.isRunning()) {
    if (bpStore.getEnabled().length > 0) {
      armBreakpoints();
    } else {
      clearBreakpoint();
    }
  }
});

export function runToPC(pc: number[]) {
  if (!checkRunReady()) return;
  if (pc.length === 0 || pc.some(p => !(p >= 0))) return;
  lastDebugState = null;
  hideDebugInfo();
  projectWindows.refresh(false);
  setupBreakpoint("toline");
  console.log("runToPC", pc.map(p => p.toString(16)).join(" "));
  if (platform.runToPC) {
    platform.runToPC(pc);
  } else {
    const pcSet = new Set(pc);
    platform.runEval((c) => {
      return pcSet.has(c.PC);
    });
  }
}

function restartAtCursor() {
  if (platform.restartAtPC(getEditorPC())) {
    resume();
  } else alertError(`Could not restart program at selected line.`);
}

function runToCursor() {
  runToPC([getEditorPC()]);
}

function runUntilReturn() {
  if (!checkRunReady()) return;
  setupBreakpoint("stepout");
  platform.runUntilReturn();
}

function runStepBackwards() {
  if (!checkRunReady()) return;
  setupBreakpoint("stepback");
  platform.stepBack();
}

export function clearBreakpoint() {
  lastDebugState = null;
  if (platform.clearDebug) platform.clearDebug();
  setupDebugCallback(); // in case of BRK/trap
  showDebugInfo();
}

function resetPlatform() {
  platform.reset();
  _resetRecording();
  projectWindows.resetViews();
}

function resetAndRun() {
  if (!checkRunReady()) return;
  clearBreakpoint();
  resetPlatform();
  // if there are enabled breakpoints, restart with them armed
  if (bpStore.getEnabled().length > 0 && armBreakpoints()) {
    debugSessionActive = true;
  } else {
    debugSessionActive = false; // plain run: hide debug shortcut chips
    projectWindows.refresh(false); // clear any stale "stopped here" highlight
    _resume();
  }
  refreshShortcutBar();
}

function resetAndDebug() {
  if (!checkRunReady()) return;
  var wasRecording = recorderActive;
  _disableRecording();
  if (platform.setupDebug && platform.runEval) { // TODO??
    clearBreakpoint();
    _resume();
    resetPlatform();
    setupBreakpoint("restart");
    platform.runEval((c) => { return true; }); // break immediately
  } else {
    resetPlatform();
    _resume();
  }
  if (wasRecording) _enableRecording();
}

function updateDebugWindows() {
  if (platform.isRunning()) {
    projectWindows.tick();
    debugTickPaused = false;
  } else if (!debugTickPaused) { // final tick after pausing
    projectWindows.tick();
    debugTickPaused = true;
  }
  setTimeout(updateDebugWindows, 100);
}

export function setFrameRateUI(fps: number) {
  platform.setFrameRate(fps);
  if (fps > 0.01)
    $("#fps_label").text(fps.toFixed(2));
  else
    $("#fps_label").text("1/" + Math.round(1 / fps));
}

function _slowerFrameRate() {
  var fps = platform.getFrameRate();
  fps = fps / 2;
  if (fps > 0.00001) setFrameRateUI(fps);
}

function _fasterFrameRate() {
  var fps = platform.getFrameRate();
  fps = Math.min(60, fps * 2);
  setFrameRateUI(fps);
}

function _slowestFrameRate() {
  setFrameRateUI(60 / 65536);
}

function _fastestFrameRate() {
  _resume();
  setFrameRateUI(60);
}

function traceTiming() {
  projectWindows.refresh(false);
  var wnd = projectWindows.getActive();
  if (wnd.getSourceFile && wnd.setTimingResult) { // is editor active?
    var analyzer = platform.newCodeAnalyzer();
    analyzer.showLoopTimingForPC(0);
    wnd.setTimingResult(analyzer);
  }
}

function _disableRecording() {
  if (recorderActive) {
    platform.setRecorder(null);
    $("#dbg_record").removeClass("btn_recording");
    $("#replaydiv").hide();
    hideDebugInfo();
    recorderActive = false;
  }
}

function _resetRecording() {
  if (recorderActive) {
    stateRecorder.reset();
  }
}

function _enableRecording() {
  stateRecorder.reset();
  platform.setRecorder(stateRecorder);
  $("#dbg_record").addClass("btn_recording");
  $("#replaydiv").show();
  recorderActive = true;
}

function _toggleRecording() {
  if (recorderActive) {
    _disableRecording();
  } else {
    _enableRecording();
  }
  refreshShortcutBar();
}

function _toggleTraceLines() {
  var enabled = !SourceEditor.tracingEnabled;
  $("#dbg_tracelines").toggleClass("btn_active", enabled);
  var wnd = projectWindows.getActive();
  if (wnd instanceof SourceEditor) {
    wnd.setTracingEnabled(enabled);
  } else {
    SourceEditor.tracingEnabled = enabled;
  }
}

function addFileToProject(type, ext, linefn) {
  var wnd = projectWindows.getActive();
  if (wnd && wnd.insertLinesBefore) {
    bootbox.prompt({
      title: "Add " + DOMPurify.sanitize(type) + " File to Project",
      value: "filename" + DOMPurify.sanitize(ext),
      callback: (filename: string) => {
        if (filename && filename.trim().length > 0) {
          if (!checkEnteredFilename(filename)) return;
          var path = filename;
          var newline = "\n" + linefn(filename) + "\n";
          current_project.loadFiles([path]).then((result) => {
            if (result && result.length) {
              alertError(filename + " already exists; including anyway");
            } else {
              current_project.updateFile(path, "\n");
            }
            wnd.insertLinesBefore(newline);
            refreshWindowList();
          });
        }
      }
    });
  } else {
    alertError("Can't insert text in this window -- switch back to main file");
  }
}
// TODO: lwtools and smaller c
function _addIncludeFile() {
  var fn = getCurrentMainFilename();
  var tool = platform.getToolForFilename(fn);
  // TODO: more tools? make this a function of the platform / tool provider
  if (fn.endsWith(".c") || tool == 'sdcc' || tool == 'cc65' || tool == 'cmoc' || tool == 'smlrc' || tool == 'oscar64')
    addFileToProject("Header", ".h", (s) => { return '#include "' + s + '"' });
  else if (tool == 'dasm' || tool == 'zmac')
    addFileToProject("Include", ".inc", (s) => { return '\tinclude "' + s + '"' });
  else if (tool == 'ca65' || tool == 'sdasz80' || tool == 'vasm' || tool == 'armips')
    addFileToProject("Include", ".inc", (s) => { return '\t.include "' + s + '"' });
  else if (tool == 'verilator')
    addFileToProject("Verilog", ".v", (s) => { return '`include "' + s + '"' });
  else if (tool == 'wiz')
    addFileToProject("Include", ".wiz", (s) => { return 'import "' + s + '";' });
  else if (tool == 'acme')
    addFileToProject("Include", ".acme", (s) => { return '!src "' + s + '"' });
  else if (tool == 'xa')
    addFileToProject("Include", ".xa", (s) => { return '#include "' + s + '"' });
  else if (tool == 'dialog')
    addFileToProject("Include", ".dg", (s) => { return '%% #include "' + s + '"' });
  else
    alertError("Can't add include file to this project type (" + tool + ")");
}

function _addLinkFile() {
  var fn = getCurrentMainFilename();
  var tool = platform.getToolForFilename(fn);
  if (fn.endsWith(".c") || tool == 'sdcc' || tool == 'cc65' || tool == 'cmoc' || tool == 'smlrc')
    addFileToProject("Linked C (or .s)", ".c", (s) => { return '//#link "' + s + '"' });
  else if (fn.endsWith("asm") || fn.endsWith(".s") || tool == 'ca65' || tool == 'lwasm')
    addFileToProject("Linked ASM", ".inc", (s) => { return ';#link "' + s + '"' });
  else
    alertError("Can't add linked file to this project type (" + tool + ")");
}

function setupDebugControls() {
  // create toolbar buttons
  uitoolbar = new Toolbar($("#toolbar")[0], null);
  uitoolbar.grp.prop('id', 'run_bar');
  uitoolbar.add('mod+shift+r', 'Reset', 'glyphicon-refresh', resetAndRun).prop('id', 'dbg_reset');
  uitoolbar.add('mod+shift+h', 'Pause', 'glyphicon-pause', pause).prop('id', 'dbg_pause');
  // bound before Resume so it takes priority in the debug tool views;
  // falls through to Resume everywhere else
  uitoolbar.add('mod+shift+g', 'Go To Address', '', (e) => {
    if (!promptGoToAddress()) resume();
  });
  uitoolbar.add('mod+shift+g', 'Resume', 'glyphicon-play', resume).prop('id', 'dbg_go');
  setupAudioMute();
  // F8: single-key pause/resume toggle; chip shown via getGlobalShortcuts()
  uitoolbar.add('F8', 'Pause/Resume', '', togglePauseResume);
  // F1: context-sensitive help for the active view (editor/tool/platform)
  uitoolbar.add('F1', 'Help', '', showContextHelp);
  // [c64lp] Wave 2B: raster/sprite overlay toggle on the top toolbar (above the
  // emulator screen), so clicking it never steals focus from the emulator controls
  if (platform_id && platform_id.indexOf('c64') === 0) {
    const ovBtn = uitoolbar.add('', 'Sprite/raster overlay', 'glyphicon-th', () => {
      const p: any = platform;
      p.c64lpOverlayOn = !p.c64lpOverlayOn;
      ovBtn.toggleClass('active', !!p.c64lpOverlayOn).attr('aria-pressed', p.c64lpOverlayOn ? 'true' : 'false');
      const ctx = (window as any).__c64lpCtx as C64PanelContext | undefined;
      if (ctx) ctx.overlayOn = !!p.c64lpOverlayOn;
    });
    ovBtn.prop('id', 'c64lp_overlay_toggle').attr('aria-pressed', 'false');
  }
  if (platform.restartAtPC) {
    uitoolbar.add('mod+shift+a', 'Restart at Cursor', 'glyphicon-play-circle', restartAtCursor).prop('id', 'dbg_restartatline');
  }
  uitoolbar.newGroup();
  uitoolbar.grp.prop('id', 'debug_bar');
  const UNSUPPORTED_STEP_HINT =
    'Requires cycle-stepped debugging; switch to Commodore 64 (Chips) in the PLATFORMS menu.';
  uitoolbar.add(
    'mod+shift+d',
    'Reset and Debug',
    'glyphicon-fast-backward',
    platform.runEval ? resetAndDebug : null,
    platform.runEval ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_restart');
  uitoolbar.add(
    'mod+shift+j',
    'Step Backwards',
    'glyphicon-step-backward',
    platform.stepBack ? runStepBackwards : null,
    platform.stepBack ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_stepback');
  uitoolbar.add(
    'mod+shift+l',
    'Single Step',
    'glyphicon-step-forward',
    platform.step ? singleStep : null,
    platform.step ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_step');
  uitoolbar.add(
    'mod+shift+k',
    'Step Over',
    'glyphicon-hand-right',
    platform.stepOver ? stepOver : null,
    platform.stepOver ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_stepover');
  uitoolbar.add(
    'mod+shift+i',
    'Step Out of Subroutine',
    'glyphicon-hand-up',
    platform.runUntilReturn ? runUntilReturn : null,
    platform.runUntilReturn ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_stepout');
  uitoolbar.add(
    'mod+shift+x',
    'Next Frame/Interrupt',
    'glyphicon-forward',
    platform.runToVsync ? singleFrameStep : null,
    platform.runToVsync ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_tovsync');
  const canRunToLine = Boolean((platform.runEval || platform.runToPC) && !platform_id.startsWith('verilog'));
  uitoolbar.add(
    'mod+shift+y',
    'Run To Line',
    'glyphicon-save',
    canRunToLine ? runToCursor : null,
    canRunToLine ? undefined : UNSUPPORTED_STEP_HINT
  ).prop('id', 'dbg_toline');
  // Global Search shortcut; visual button lives in #tools_bar
  uitoolbar.add('mod+shift+f', 'Search', '', openSearchDialog);
  setupToolsBar();
  // add menu clicks
  $(".dropdown-menu").collapse({ toggle: false });
  $("#item_new_workspace").click(() => openWorkspaceSettings(true));
  $("#item_open_workspace").click(openWorkspaceBrowser);
  // [c64lp] collapse/expand the left file explorer
  $("#sidebar_collapse").click(() => {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    $("#sidebar_collapse").attr("aria-pressed", collapsed ? "true" : "false");
  });
  $("#item_workspace_settings, #sidebar_workspace_settings").click(() => openWorkspaceSettings(false));
  $("#item_duplicate_workspace").click(() => { if (activeWorkspaceFs) duplicateWorkspace(activeWorkspaceFs.summary); });
  $("#item_close_workspace").click(() => navigateWorkspace('none'));
  $("#item_delete_workspace").click(deleteCurrentWorkspace);
  $("#item_new_file, #sidebar_new_file").click(() => newWorkspaceEntry(false));
  $("#item_new_folder, #sidebar_new_folder").click(() => newWorkspaceEntry(true));
  $("#item_export_files").click(_exportFiles);
  $("#item_upload_file, #sidebar_upload_file").click(_uploadNewFile);
  $("#item_retry_saves").click(async () => {
    if (!activeWorkspaceFs || activeWorkspaceFs.readOnly) return;
    try { flushEditorChanges(); await activeWorkspaceFs.retryPendingWrites(); alertInfo('Pending saves completed.'); }
    catch (error) { alertError('Could not retry saves: ' + escapeHTML(String(error))); }
  });
  $("#item_share_file").click(_shareEmbedLink);
  $("#item_reset_file").click(_revertFile);
  $("#item_rename_file").click(_renameFile);
  $("#item_delete_file").click(_deleteFile);
  $("#item_set_main_file").click(async () => {
    const fs = activeWorkspaceFs;
    const file = projectWindows.getActiveID();
    if (!fs || fs.readOnly || !file || file === 'c64workspace.json' || current_project.getFile(file) == null) return;
    try {
      flushEditorChanges();
      await fs.flushPendingWrites();
      const raw = current_project.getFile('c64workspace.json');
      const config = typeof raw === 'string' ? parseWorkspaceConfig(raw) : fs.config;
      await fs.updateConfig({ ...config, main: file });
      await navigateWorkspace(fs.workspaceId);
    } catch (error) { alertError('Could not set startup file: ' + escapeHTML(String(error))); }
  });
  $("#item_download_rom").click(_downloadROMImage);
  $("#item_download_file").click(_downloadSourceFile);
  $("#item_download_zip").click(e => { flushEditorChanges(); return _downloadProjectZipFile(e); });
  if (platform.getDebugSymbolFile) {
    $("#item_download_sym").click(_downloadSymFile);
  } else {
    $("#item_download_sym").hide();
  }
  $("#item_record_video").click(_recordVideo);
  if (_getCassetteFunction())
    $("#item_export_cassette").click(_downloadCassetteFile);
  else
    $("#item_export_cassette").hide();
  if (platform.setFrameRate && platform.getFrameRate) {
    $("#dbg_slower").click(_slowerFrameRate);
    $("#dbg_faster").click(_fasterFrameRate);
    $("#dbg_slowest").click(_slowestFrameRate);
    $("#dbg_fastest").click(_fastestFrameRate);
  }
  $("#item_addfile_include").click(_addIncludeFile);
  $("#item_addfile_link").click(_addLinkFile);
  $("#item_request_persist").click(() => requestPersistPermission(true, false));
  $("#item_settings").click(() => {
    let wsCfg = activeWorkspaceFs?.config || null;
    if (current_project && typeof current_project.getFile('c64workspace.json') === 'string') {
      try { wsCfg = parseWorkspaceConfig(current_project.getFile('c64workspace.json') as string); } catch {}
    }
    openSettings({
      activePlatformId: platform_id,
      workspaceConfig: wsCfg,
      workspaceName: activeWorkspaceFs?.summary?.name || wsCfg?.name || null,
      workspaceReadOnly: Boolean(activeWorkspaceFs?.readOnly),
      onOpenWorkspaceSettings: () => openWorkspaceSettings(false),
      onOpenToolVersions: () => openToolVersions(),
    });
  });
  updateDebugWindows();
  // setup replay slider
  if (platform.setRecorder && platform.advance) {
    setupReplaySlider();
  } else {
    uitoolbar.add(
      'mod+shift+e',
      'Start/Stop Replay Recording',
      'glyphicon-record',
      null,
      UNSUPPORTED_STEP_HINT
    ).prop('id', 'dbg_record');
  }
  // help menu items
  if (platform.showHelp) {
    let { li, a } = newDropdownListItem('help__' + platform_id, platform_name + ' Info');
    $("#help_menu").append(li);
    // opens an external page; don't let the placeholder href change our URL hash
    $(a).click((e) => { e.preventDefault(); window.open(platform.showHelp(), '_8bws_help'); });
  }
  // tool help (one entry per tool this platform can build with)
  showToolHelp();
  // internal IDE help & C64 reference in the right pane
  {
    let { li: refLi, a: refA } = newDropdownListItem('#reference', 'C64 Reference');
    $(refA).click((e) => {
      e.preventDefault();
      openReferenceInRightPane();
    });
    $("#help_menu").prepend(refLi);

    let { li, a } = newDropdownListItem('#help', 'IDE Wiki & Docs');
    $(a).click((e) => {
      e.preventDefault();
      openHelpInRightPane('index');
    });
    $("#help_menu").prepend(li);
  }
  // all toolchain versions
  $("#item_tool_versions").click(openToolVersions);
}

// F1: open the help topic that matches whatever is focused right now in the right pane.
function showContextHelp() {
  if (!projectWindows) return;
  // widgets embedded outside ProjectWindows (e.g. the Verilog waveform
  // viewer) register their own topic; prefer that when it has focus
  var elId = elementHelpTopicForFocus();
  var isEditor = projectWindows.getActive() instanceof SourceEditor;
  var id = elId || helpTopicForView(projectWindows.getActiveID(), isEditor);
  openHelpInRightPane(id);
}

// Show the IDE's own version (from package.json) in the About menu.
function showAppVersion() {
  var label = getAppVersionLabel();
  if (!label) return;
  $("#item_app_version").text("C64 Workshop " + label).show();
}

function openToolVersions() {
  const esc = (s: any) => String(s == null ? '' : s)
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- current platform summary (params + the tools it can reach) ----
  const params = PLATFORM_PARAMS[platform_id]
    || PLATFORM_PARAMS[getBasePlatform(platform_id)]
    || PLATFORM_PARAMS[getRootBasePlatform(platform_id)];
  const arch = (params && params.arch) || '—';

  // extension -> tool, using the platform's own selector. The universe is the
  // tools' declared extensions (plus dasm's implicit .a), so this matches the
  // generated docs rather than just the new-file skeletons.
  const allExts = new Set<string>(['.a']);
  for (const id in TOOL_META) for (const e of TOOL_META[id].extensions || []) allExts.add(e);
  const toolExts: { [tool: string]: string[] } = {};
  const order: string[] = [];
  const add = (tool: string, ext: string) => {
    if (!tool) return;
    if (!toolExts[tool]) { toolExts[tool] = []; order.push(tool); }
    if (ext && toolExts[tool].indexOf(ext) < 0) toolExts[tool].push(ext);
  };
  if (platform.getDefaultExtensions) {
    for (const ext of allExts) {
      let tool = platform.getToolForFilename('test' + ext);
      let meta = tool && getToolMeta(tool);
      let claims = !!meta && (meta.extensions || []).indexOf(ext) >= 0;
      if (claims || (ext === '.a' && tool === 'dasm')) add(tool, ext);
    }
  }
  // always include the tool handling the file that's actually open
  const mainFile = getCurrentMainFilename();
  if (mainFile) {
    let mainTool = platform.getToolForFilename(mainFile);
    let dot = mainFile.lastIndexOf('.');
    add(mainTool, dot >= 0 ? mainFile.substring(dot) : '');
  }
  order.sort((a, b) => (getToolMeta(a)?.name || a).localeCompare(getToolMeta(b)?.name || b));

  const platformTable = `
    <table class="help">
      <tr><th>Architecture</th><td>${esc(arch)}</td></tr>
      ${params && params.cfgfile ? `<tr><th>Default config</th><td>${esc(params.cfgfile)}</td></tr>` : ''}
      ${params && params.libargs && params.libargs.length ? `<tr><th>Default libraries</th><td>${esc(params.libargs.join(' '))}</td></tr>` : ''}
      ${params && params.define && params.define.length ? `<tr><th>Defines</th><td>${esc(params.define.join(' '))}</td></tr>` : ''}
    </table>`;

  const toolTable = order.map(tool => {
    let meta = getToolMeta(tool);
    let version = getToolVersionLabel(meta);
    let kind = (meta && meta.kind) || '—';
    let exts = toolExts[tool].length ? toolExts[tool].map(e => `<code>${esc(e)}</code>`).join(' ') : '—';
    let name = (meta && meta.name) || tool;
    return `<tr><td>${esc(name)}</td><td>${esc(kind)}</td><td>${esc(version)}</td><td>${exts}</td></tr>`;
  }).join('\n');

  bootbox.dialog({
    title: 'Toolchain Info',
    onEscape: true,
    buttons: {
      docs: {
        label: 'Full reference',
        className: 'btn-link',
        callback: () => { window.location.hash = '#help/toolchains'; },
      },
      ok: { label: 'Close', className: 'btn-primary' },
    },
    message: `
    <div class="dialog-scroll">
      <h5 class="dialog-title">${esc(platform_name)} <small>${esc(platform_id)}</small></h5>
      ${platformTable}
      <h5 class="dialog-title">Tools for source files</h5>
      <table class="help">
        <tr><th>Tool</th><th>Kind</th><th>Version</th><th>Extensions</th></tr>
        ${toolTable}
      </table>
    </div>`,
  });
}

// Add Help entries for each tool that publishes a page specific to this
// platform (e.g. cc65's atari.html on atari8): the tool's main docs plus a
// "<tool> Help for <platform>" entry for the override. Tools with only
// generic docs are not listed here. Mirrors the extension sweep in
// openToolVersions().
function showToolHelp() {
  let tool = platform.getToolForFilename(getCurrentMainFilename());
  if (!tool) return;
  const meta = getToolMeta(tool);
  if (!meta) return;
  // include the vendored wasm version when we know it (TOOL_META.version)
  const version = meta.version ? ' (' + meta.version + ')' : '';
  const addEntry = (id: string, label: string, url: string) => {
    let { li, a } = newDropdownListItem(id, label);
    $("#help_menu").append(li);
    // opens an external page; don't let the placeholder href change our URL hash
    $(a).click((e) => { e.preventDefault(); window.open(url, '_8bws_help'); });
  };
  // the tool's main documentation page
  if (meta.helpURL) addEntry('help__' + tool, meta.name + ' Help' + version, meta.helpURL);
  // ...and the platform-specific page, if it has one
  const platformUrl = getPlatformToolHelpURL(tool, platform_id);
  if (platformUrl) {
    addEntry('help__' + tool + '__' + platform_id,
      meta.name + ' Help for ' + platform_name,
      platformUrl);
  }
}

function setupReplaySlider() {
  var replayslider = $("#replayslider");
  var clockslider = $("#clockslider");
  var replayframeno = $("#replay_frame");
  var clockno = $("#replay_clock");
  if (!platform.advanceFrameClock) $("#clockdiv").hide(); // TODO: put this test in recorder?
  var updateFrameNo = () => {
    replayframeno.text(stateRecorder.lastSeekFrame + "");
    clockno.text(stateRecorder.lastSeekStep + "");
  };
  var sliderChanged = (e) => {
    _pause();
    var frame: number = parseInt(replayslider.val().toString());
    var step: number = parseInt(clockslider.val().toString());
    if (stateRecorder.loadFrame(frame, step) >= 0) {
      clockslider.attr('min', 0);
      clockslider.attr('max', stateRecorder.lastStepCount);
      updateFrameNo();
      uiDebugCallback(platform.saveState());
    }
  };
  var setFrameTo = (frame: number) => {
    _pause();
    if (stateRecorder.loadFrame(frame) >= 0) {
      replayslider.val(frame);
      updateFrameNo();
      uiDebugCallback(platform.saveState());
    }
  };
  var setClockTo = (clock: number) => {
    _pause();
    var frame: number = parseInt(replayslider.val().toString());
    if (stateRecorder.loadFrame(frame, clock) >= 0) {
      clockslider.val(clock);
      updateFrameNo();
      uiDebugCallback(platform.saveState());
    }
  };
  stateRecorder.callbackStateChanged = () => {
    replayslider.attr('min', 0);
    replayslider.attr('max', stateRecorder.numFrames());
    replayslider.val(stateRecorder.currentFrame());
    clockslider.val(stateRecorder.currentStep());
    updateFrameNo();
    showDebugInfo(platform.saveState());
  };
  replayslider.on('input', sliderChanged);
  clockslider.on('input', sliderChanged);
  //replayslider.on('change', sliderChanged);
  $("#replay_min").click(() => { setFrameTo(1) });
  $("#replay_max").click(() => { setFrameTo(stateRecorder.numFrames()); });
  $("#replay_back").click(() => { setFrameTo(parseInt(replayslider.val().toString()) - 1); });
  $("#replay_fwd").click(() => { setFrameTo(parseInt(replayslider.val().toString()) + 1); });
  $("#clock_back").click(() => { setClockTo(parseInt(clockslider.val().toString()) - 1); });
  $("#clock_fwd").click(() => { setClockTo(parseInt(clockslider.val().toString()) + 1); });
  $("#replay_bar").show();
  uitoolbar.add('mod+shift+e', 'Start/Stop Replay Recording', 'glyphicon-record', _toggleRecording).prop('id', 'dbg_record');
}

async function showWelcomeMessage() {
  if (userPrefs.shouldCompleteTour()) {
    await loadScript('lib/bootstrap-tourist.js');
    var steps = [
      {
        element: "#platformsMenuButton",
        placement: 'right',
        title: "Platform Selector",
        content: "You're currently using the \"<b>" + platform_id + "</b>\" Commodore 64 emulator. You can choose another C64 implementation from the menu."
      },
      {
        element: "#preset_select",
        title: "Project Selector",
        content: "You can choose different code examples, create your own files, or import projects from GitHub."
      },
      {
        element: "#workspace",
        title: "Code Editor",
        content: "Type C or 6502 assembly code into the editor, and it will be built in real time."
      },
      {
        element: "#emulator",
        placement: 'left',
        title: "Emulator",
        content: "We'll load your compiled code into the emulator whenever you make changes."
      },
      {
        element: "#debug_bar",
        placement: 'bottom',
        title: "Debug Tools",
        content: "Use these buttons to set breakpoints, single step through code, pause/resume, and use debugging tools."
      },
      {
        element: "#dropdownMenuButton",
        title: "Main Menu",
        content: "Click the menu to create new files, download your code, or share your work with others."
      },
      {
        element: "#sidebar",
        title: "Explorer",
        content: "Browse your project files and generated build outputs in build/. Use the Tools bar at the top for Disassembly, Memory Browser, Asset Editor, and Probes."
      }
    ];
    if (isProductionHost()) {
      steps.unshift({
        element: "#dropdownMenuButton",
        placement: 'right',
        title: "Privacy Notice",
        content: 'Before we start: we store persistent data in your browser and send performance data to our server. Review our <a href="/privacy.html" target="_new">privacy policy</a>.'
      });
      steps.push({
        element: "#booksMenuButton",
        placement: 'left',
        title: "Books",
        content: "Get some books that explain how to program all of this stuff, and write some games!"
      });
    }
    var tour = new Tour({
      autoscroll: false,
      //storage:false,
      steps: steps,
      onEnd: () => {
        userPrefs.completedTour();
        //requestPersistPermission(false, true);
      }
    });
    setTimeout(() => { tour.start(); }, 2500);
  }
}

///////////////////////////////////////////////////

function globalErrorHandler(msgevent) {
  var msg = (msgevent.message || msgevent.error || msgevent) + "";
  // storage quota full? (Chrome) try to expand it
  if (msg.indexOf("QuotaExceededError") >= 0) {
    storageQuotaExceeded();
  } else {
    var err = msgevent.error || msgevent.reason;
    if (err != null && err instanceof EmuHalt) {
      haltEmulation(err);
    } else if (isProductionHost()) {
      // lightweight self-hosted error reporting
      reportErrorToServer(msg, err, {
        platform: platform_id,
        window: projectWindows ? projectWindows.getActiveID() : '',
        errors: projectWindows.lasterrors || [],
      });
    }
  }
}

export function haltEmulation(err?: EmuHalt) {
  console.log("haltEmulation");
  _pause();
  emulationHalted(err);
  // TODO: reset platform?
}

// catch errors
function installErrorHandler() {
  window.addEventListener('error', globalErrorHandler);
  window.addEventListener('unhandledrejection', globalErrorHandler);
}

function uninstallErrorHandler() {
  window.removeEventListener('error', globalErrorHandler);
  window.removeEventListener('unhandledrejection', globalErrorHandler);
}

export function gotoNewLocation(replaceHistory?: boolean, newQueryString?: {}) {
  if (newQueryString) {
    qs = newQueryString;
  }
  uninstallErrorHandler();
  if (replaceHistory)
    window.location.replace("?" + $.param(qs));
  else
    window.location.href = "?" + $.param(qs);
}

function replaceURLState() {
  if (platform_id) qs.platform = platform_id;
  delete qs['']; // remove null parameter
  history.replaceState({}, "", "?" + $.param(qs) + window.location.hash);
}

function hashToViewIdResolved(hash: string): string | null {
  if (!hash || hash === '#') return null;
  var id = decodeURIComponent(hash.substring(1));
  // check for extended asset editor hash (e.g. #asseteditor/filename/startline)
  if (id.startsWith('asseteditor/')) return '#asseteditor';
  // check for header viewer window (e.g. #headerview/nes.h); lazily register
  // so direct-hash navigation works too
  if (id.startsWith('headerview/')) {
    openHeaderFile(id.substring('headerview/'.length));
    return '#' + id;
  }
  // check if it's a registered tool window (e.g. #asseteditor)
  if (projectWindows.isWindow('#' + id)) return '#' + id;
  // otherwise treat as a file path (e.g. hello.asm)
  if (projectWindows.isWindow(id)) return id;
  return null;
}

function revealArtifactsDock() {
  setRightPaneMode('c64', { open: true });
  if (artifactsDockView) {
    artifactsDockView.setCollapsed(false);
  }
  showTab('emulator');
}

function handleRightPaneHash(hash: string): boolean {
  if (!hash || hash === '#') return false;
  if (hash === '#artifacts') {
    revealArtifactsDock();
    return true;
  }
  if (hash === '#help' || hash.startsWith('#help/')) {
    openHelpInRightPane(hash);
    return true;
  }
  if (hash === '#reference' || hash.startsWith('#reference/')) {
    openReferenceInRightPane(hash);
    return true;
  }
  return false;
}

function installHashChangeHandler() {
  function onHashChange() {
    const hash = window.location.hash;
    if (handleRightPaneHash(hash)) {
      return;
    }
    const viewId = (hash && hash !== '#') ? hashToViewIdResolved(hash) : null;
    if (viewId) {
      if (viewId !== projectWindows.getActiveID()) {
        projectWindows.createOrShow(viewId);
      }
    } else {
      // empty/unrecognized hash -- e.g. Back button from an extended hash like
      // #headerview/foo.h, since the main file's URL has no hash. Show main file.
      const mainFile = current_project.mainPath;
      if (mainFile && projectWindows.getActiveID() != mainFile) {
        projectWindows.createOrShow(mainFile);
      }
    }
  }
  window.addEventListener('popstate', onHashChange);
  window.addEventListener('hashchange', onHashChange);
}

function navigateToInitialHash(initialHash: string) {
  if (initialHash && initialHash !== '#') {
    if (handleRightPaneHash(initialHash)) {
      return;
    }
    const viewId = hashToViewIdResolved(initialHash) || current_project.mainPath;
    history.replaceState(null, '', initialHash);
    projectWindows.createOrShow(viewId);
  }
}

function addPageFocusHandlers() {
  installPageFocusHandlers(() => platform, _pause, _resume);
  $(window).on("orientationchange", () => {
    if (platform && platform.resize) setTimeout(platform.resize.bind(platform), 200);
  });
  if (!isEmbed) {
    // hide/show the filter with its breakpoint, and drop the narrowing while it
    // is hidden so the picker never shows an invisible filter
    var filterAvailable = isPresetFilterAvailable();
    $(window).on("resize", () => {
      var available = isPresetFilterAvailable();
      if (available != filterAvailable) {
        filterAvailable = available;
        updateSelector();
      }
    });
  }
}

// TODO: merge w/ player.html somehow?
function renderControls(div: JQuery) {
  div.empty();
  for (var hint of PLATFORM_CONTROLS[getRootBasePlatform(platform_id)] || []) {
    var def = $('<span class="control-def"/>').appendTo(div);
    for (var key of hint.keys) {
      // words get the small key cap, arrows the full-size one
      var cap = $('<span class="control-key"/>').toggleClass('small', /[a-z]/i.test(key)).appendTo(def);
      if (key.indexOf('\n') >= 0) {
        cap.css({ display: 'inline-block', 'font-family': 'monospace' });
        key.split('\n').forEach((line, i) => { if (i) cap.append('<br>'); cap.append(document.createTextNode(line)); });
      } else {
        cap.text(key);
      }
    }
    def.append(document.createTextNode(' ' + hint.action));
    div.append(' ');
  }
  return div.children().length > 0;
}

const AUDIO_MUTED_KEY = '8bitworkshop.muted';

let audioMuteButton: JQuery = null;

function loadAudioMutePref() {
  if (hasLocalStorage && !isEmbed && localStorage.getItem(AUDIO_MUTED_KEY) === 'true') {
    setAudioMuted(true);
  }
}

function saveAudioMutePref() {
  if (hasLocalStorage && !isEmbed) {
    localStorage.setItem(AUDIO_MUTED_KEY, isAudioMuted() ? 'true' : 'false');
  }
}

function updateAudioMuteButton() {
  if (!audioMuteButton) return;
  const muted = isAudioMuted();
  audioMuteButton.attr('aria-pressed', muted ? 'true' : 'false')
    .prop('title', muted ? 'Unmute' : 'Mute')
    .attr('aria-label', muted ? 'Unmute' : 'Mute')
    .toggleClass('active', muted)
    .find('.glyphicon')
    .toggleClass('glyphicon-volume-up', !muted)
    .toggleClass('glyphicon-volume-off', muted);
  renderGlyphIcons(audioMuteButton[0]);
}

function toggleAudioMute() {
  const muted = !isAudioMuted();
  setAudioMuted(muted);
  saveAudioMutePref();
  // hosts that own their audio (Javatari) need to hear about it too
  if (platform.setMuted) platform.setMuted(muted);
  // Unmuting is itself the user gesture browsers require. Only resume a
  // running emulator: unmuting while paused should not start it.
  if (!muted && platform && platform.isRunning()) platform.resume();
}

function setupAudioMute() {
  // platforms either use the shared SampleAudio graph or implement setMuted
  // for their own audio (Javatari); VCS/jt4 and MAME may have neither
  const canMute = platform && ((platform as any).audio || platform.setMuted);
  if (!canMute) return;
  audioMuteButton = uitoolbar.add('', 'Mute', 'glyphicon-volume-up', toggleAudioMute);
  onAudioMuteChange(updateAudioMuteButton);
  if (platform.setMuted) platform.setMuted(isAudioMuted());
  updateAudioMuteButton();
}

function showAudioHint() {
  const hint = $("#emuaudiohint");
  if (!hint.length) return;
  let wasBlocked = false;
  let unsubscribeState = null;
  let unsubscribeMute = null;
  let unsubscribeFocus = null;
  const update = () => {
    if (isAudioBlocked() || Boolean(platform?.isAudioBlocked?.())) {
      wasBlocked = true;
      // an explicit mute is not the autoplay block, so don't promise to unmute
      hint.text(isAudioMuted() ? 'Click screen to use controls' : 'Click screen to use controls and unmute audio');
      hint.show();
    } else {
      hint.hide();
      if (wasBlocked) {
        unsubscribeState && unsubscribeState();
        unsubscribeMute && unsubscribeMute();
        unsubscribeFocus && unsubscribeFocus();
      }
    }
  };
  // AudioContext.resume() is async, so wait for the context to actually start
  // instead of hiding on the click that asked it to.
  unsubscribeState = onAudioStateChange(update);
  unsubscribeMute = onAudioMuteChange(update);
  if (platform?.onFocusChange) {
    unsubscribeFocus = platform.onFocusChange(update);
  }
  update();
}

function showInstructions() {
  showAudioHint();
  var div = $("#emucontrols");
  var hasControls = renderControls(div);
  // [c64lp] the overlay toggle is NOT here: #emucontrols fades out on blur, so
  // a button in it loses focus immediately — it lives in the top toolbar instead
  // (see setupDebugControls)
  if (platform?.onFocusChange) {
    if (hasControls && platform.isFocused?.()) div.show();
    platform.onFocusChange((focused) => {
      if (focused) {
        if (hasControls) div.stop(true, true).fadeIn(200);
        if (platform.isRunning()) platform.resume();
      } else {
        if (hasControls) div.stop(true, true).fadeOut(200);
      }
    });
    return;
  }
  var vcanvas = $("#emulator").find("canvas");
  if (vcanvas) {
    const focusHandler = () => {
      if (platform.isRunning()) {
        if (hasControls) div.stop(true, true).fadeIn(200);
        // unlock audio for the browser's autoplay policy (resume() no-ops if
        // already running; don't pair with pause() first -- suspend()/resume()
        // are async and racing them here left the AudioContext stuck suspended).
        // Do not change an explicit mute: only the mute button does that.
        platform.resume();
      }
    };
    vcanvas.on('focus', focusHandler);
    // clicking an already-focused canvas doesn't fire focus, but it is still
    // a user gesture that can unlock a suspended AudioContext
    vcanvas.on('click', focusHandler);
    vcanvas.on('blur', () => {
      if (hasControls) div.stop(true, true).fadeOut(200);
    });
  }
}

async function startPlatform() {
  if (!PLATFORMS[platform_id]) throw Error("Invalid platform '" + platform_id + "'.");
  let emudiv = $("#emuscreen")[0];
  let options = decodeQueryString(qs.options || '');
  platform = new PLATFORMS[platform_id](emudiv, options);
  if (platform_id.indexOf('c64') === 0) {
    // [c64lp] Wave 2B: (re)install the overlay hook on the fresh platform
    // object and drop any panel context bound to the previous platform
    c64lpCtx = null;
    (window as any).__c64lpCtx = null;
    setupC64lpOverlayHook();
  }
  if (typeof (platform as any).applyRuntimeConfig === 'function') {
    (platform as any).applyRuntimeConfig(toVC64RuntimeConfig(loadSettings()));
  }
  onSettingsApplied((updatedSettings) => {
    if (typeof (platform as any)?.applyRuntimeConfig === 'function') {
      (platform as any).applyRuntimeConfig(toVC64RuntimeConfig(updatedSettings));
    }
    syncNavigationState();
    updateSelector();
  });
  setPlatformUI();
  stateRecorder = new StateRecorderImpl(platform);
  const PRESETS = platform.getPresets ? platform.getPresets() : [];
  if (!qs.file && (isEmbed || isElectron)) {
    // try to load last file (redirect)
    var lastid = userPrefs.getLastPreset();
    // load first preset file, unless we're in a repo
    var defaultfile = lastid || (repo_id ? null : (PRESETS[0] && PRESETS[0].id));
    qs.file = defaultfile || 'DEFAULT';
    if (!defaultfile) {
      alertError("There is no default main file for this project. Try selecting one from the pulldown.");
    }
  }
  // start platform and load file
  var initialHash = window.location.hash;
  replaceURLState();
  installErrorHandler();
  setHaltHandler(haltEmulation);
  installHDLHost();
  await platform.start();
  await loadBIOSFromProject();
  await initProject();
  const bottomHost = document.getElementById('workspace_bottom');
  if (bottomHost) {
    if (isEmbed) {
      bottomHost.hidden = true;
    } else {
      bottomPanelView = new BottomPanelView({
        storage: hasLocalStorage ? window.localStorage : null,
        canJumpToProblem: (prob) => {
          if (!prob.path || !projectWindows || !current_project) return false;
          const resolved = prob.path === getCurrentMainFilename() ? current_project.mainPath : prob.path;
          return Boolean(resolved && projectWindows.isWindow(resolved));
        },
        onJumpToProblem: (prob) => {
          jumpToError(prob);
          showTab('editor');
        },
        onLayoutChanged: () => {
          if (projectWindows) projectWindows.resize();
        },
      });
      bottomPanelView.createDiv(bottomHost);
    }
  }
  const artifactsHost = document.getElementById('artifacts_dock');
  if (artifactsHost) {
    artifactsDockView = new ArtifactsView({
      initialCollapsed: isEmbed,
      getArtifacts: () => current_project ? current_project.getArtifacts() : null,
      hasWorkspaceConfig: () => Boolean(current_project && current_project.getFile('c64workspace.json') != null),
      onOpenWorkspaceConfig: async () => {
        if (activeWorkspaceFs) { openWorkspaceSettings(false); return; }
        if (!current_project) return;
        const artifacts = current_project.getArtifacts();
        if (current_project.getFile('c64workspace.json') == null) {
          const tool = artifacts?.pipeline?.assembler || current_project.getToolForFilename(current_project.mainPath);
          const json = generateDefaultWorkspaceJson(current_project.mainPath, tool);
          await current_project.updateFilePersisted('c64workspace.json', json);
          refreshWindowList();
        }
        if (projectWindows) {
          lastViewClicked = 'c64workspace.json';
          projectWindows.createOrShow('c64workspace.json');
          showTab('editor');
        }
      },
      onOpenGeneratedFile: (genPath) => {
        if (projectWindows && projectWindows.isWindow(genPath)) {
          lastViewClicked = genPath;
          projectWindows.createOrShow(genPath);
          showTab('editor');
        }
      },
      onVerifyD64WithC1541: isEmbed ? undefined : async (entry) => {
        if (!(entry.data instanceof Uint8Array)) return;
        if (bottomPanelView) {
          bottomPanelView.revealOutputChannel('server');
        }
        showTab('editor');
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
        try {
          const dataBase64 = btoa(byteArrayToString(entry.data));
          const resp = await fetch('/tools/c1541', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: entry.filename, dataBase64 }),
            signal: controller ? controller.signal : undefined,
          });
          const payload = await resp.json();
          if (bottomPanelView && payload && payload.stdio) {
            const verdict = payload.ok && payload.diskInfo
              ? `Verifica VICE c1541 superata: disco «${payload.diskInfo.diskName}» (${payload.diskInfo.tracks} tracce, ${payload.diskInfo.freeBlocks} blocchi liberi).`
              : (payload.error || 'Verifica VICE c1541 fallita.');
            bottomPanelView.appendOutput({
              channel: 'server',
              source: 'c1541',
              command: payload.stdio.command,
              stdout: payload.stdio.stdout,
              stderr: payload.stdio.stderr,
              exitCode: payload.stdio.exitCode,
              message: verdict,
              level: payload.ok ? 'success' : 'error',
            });
          } else if (bottomPanelView) {
            bottomPanelView.appendOutput({ channel: 'server', source: 'c1541',
              message: payload?.error || `Verifica c1541 fallita (HTTP ${resp.status}).`, level: 'error' });
          }
        } catch (err: any) {
          if (bottomPanelView) {
            const reason = err?.name === 'AbortError' ? 'timeout (10s)' : String(err?.message || err);
            bottomPanelView.appendOutput({
              channel: 'server',
              source: 'c1541',
              command: `c1541 ${entry.filename} -list`,
              stderr: `Tool server non raggiungibile su /tools/c1541 (${reason}). Avvia il servizio con «make up» o «make server».`,
              exitCode: -1,
              level: 'error',
            });
          }
        } finally {
          if (timer) clearTimeout(timer);
        }
      },
    });
    artifactsDockView.createDiv(artifactsHost);
  }
  const missingWorkspaceMain = Boolean(activeWorkspaceFs && current_project.getFile(qs.file) == null);
  if (missingWorkspaceMain) {
    alertError('The workspace startup file is missing: ' + escapeHTML(qs.file));
  }
  if (!isWorkspaceClosed && !missingWorkspaceMain) {
    await loadProject(qs.file);
    navigateToInitialHash(initialHash);
  } else if (missingWorkspaceMain) {
    refreshWindowList();
    const first = Object.keys(current_project.filedata).find(path => current_project.getFile(path) != null);
    if (first && projectWindows.isWindow(first)) projectWindows.createOrShow(first);
  } else {
    refreshWindowList();
    const main = document.getElementById('workspace_main');
    if (main) {
      const empty = document.createElement('div');
      empty.className = 'workspace-closed-view';
      empty.textContent = 'Open or create a workspace to begin.';
      main.appendChild(empty);
    }
    platform.pause();
  }
  installHashChangeHandler();
  platform.sourceFileFetch = (path) => current_project.filedata[path];
  setupDebugControls();
  renderGlyphIcons(document);
  // context-sensitive shortcuts/status bar (hidden by CSS on small windows)
  if (!isMobileDevice && $("#shortcuts_bar").length) {
    initShortcutBar($("#shortcuts_bar")[0]);
    setGlobalShortcutsFn(getGlobalShortcuts);
    setViewShortcutsFn(() => {
      // view-specific keys (CodeMirror bindings) only apply while that view has
      // focus; e.g. clicking the verilog waveform keeps the editor active but blurs it
      var div = projectWindows.id2div[projectWindows.activeid];
      var viewHasFocus = div && document.activeElement && div.contains(document.activeElement);
      var wnd = projectWindows.getActive();
      var shortcuts = viewHasFocus && wnd && wnd.getShortcuts ? wnd.getShortcuts() : [];
      // debug chips ride along with the view zone (they're gated on debugSessionActive)
      return [...getDebugShortcuts(), ...shortcuts];
    });
    // focus changes can invalidate view-specific shortcuts
    $(document).on('focusin focusout', () => refreshShortcutBar());
    refreshShortcutBar();
    setBarVisible(loadSettings().showStatusBar);
    c64lpSetLocale(loadSettings().language); // [c64lp] apply saved interface language at boot
  }
  addPageFocusHandlers();
  showInstructions();
  if (isEmbed) {
    hideControlsForEmbed();
  } else {
    updateSelector();
    updateBooksMenu();
    showWelcomeMessage();
  }
  revealTopBar();
}

function hideControlsForEmbed() {
  $('.workspace-header, .ide-brand, .subheader-label').hide();
  $('#dropdownMenuButton').hide();
  $('#platformsMenuButton').hide();
  $('#preset_filter_menu').hide();
  $('#booksMenuButton').hide();
  $('#workspace_bottom').hide();
}

function updateBooksMenu() {
  var active = bookFor(platform_id);
  for (var book of BOOKS) {
    var link = $('<a class="dropdown-item dropdown-link">')
      .attr({ href: book.url, target: '_book_' + book.id })
      .toggleClass('book-active', book === active)
      .append($('<img>').attr('src', 'images/' + book.image))
      .append('&nbsp;&nbsp;', $('<span class="book-title">').text(book.title));
    $('#booksMenuList').append($('<li>').append(link));
  }
}

function revealTopBar() {
  setTimeout(() => { $("#controls_dynamic").css('visibility', 'inherit'); }, 250);
}

function loadImportedURL(url: string) {
  importedExamplePrefix = getExamplesWorkspacePrefix(url, window.location.href);
  if (isEmbed && importedExamplePrefix) qs.example = importedExamplePrefix;
  // TODO: zip file?
  const ignore = parseBool(qs.ignore) || isEmbed;
  setWaitDialog(true);
  getWithBinary(url, async (data) => {
    if (data) {
      var path = getFilenameForPath(url);
      console.log("Importing " + data.length + " bytes as " + path);
      try {
        var olddata = await store.getItem(path);
        setWaitDialog(false);
        if (olddata != null && ignore) {
          // ignore=1, do nothing
        } else if (olddata == null || confirm("Replace existing file '" + path + "'?")) {
          await store.setItem(path, data);
        }
        delete qs.importURL;
        qs.file = path;
        replaceURLState();
        loadAndStartPlatform();
      } finally {
        setWaitDialog(false);
      }
    } else {
      alertError("Could not load source code from URL: " + url);
      setWaitDialog(false);
    }
  }, 'text');
}

async function loadFormDataUpload() {
  var ignore = parseBool(qs.ignore);
  var force = parseBool(qs.force);
  if (isEmbed) {
    ignore = !force; // ignore is default when embed=1 unless force=1
  } else {
    force = false; // can't use force w/o embed=1
  }
  for (var i = 0; i < 20; i++) {
    let path = qs['file' + i + '_name'];
    let dataenc = qs['file' + i + '_data'];
    if (path == null || dataenc == null) break;
    var olddata = await store.getItem(path);
    if (!(ignore && olddata)) {
      let value = dataenc;
      if (qs['file' + i + '_type'] == 'binary') {
        value = stringToByteArray(atob(value));
      }
      if (!olddata || force || confirm("Replace existing file '" + path + "'?")) {
        await store.setItem(path, value);
      }
    }
    if (i == 0) { qs.file = path; } // set main filename
    delete qs['file' + i + '_name'];
    delete qs['file' + i + '_data'];
    delete qs['file' + i + '_type'];
  }
  delete qs.ignore;
  delete qs.force;
  replaceURLState();
}

function setPlatformUI() {
  var name = platform.getPlatformName && platform.getPlatformName();
  var menuitem = $('a[href="?platform=' + platform_id + '"]');
  if (menuitem.length) {
    menuitem.addClass("dropdown-item-checked");
    name = name || menuitem.text() || name;
  }
  platform_name = name || platform_id;
  $(".platform_name").text(platform_name);
}

export function normalizePlatformID(id: string): string {
  if (!id || id === 'c64' || id === 'c64.vc64') return id;
  if (id === 'c64.wasm') return 'c64';
  console.log(`Platform "${id}" is no longer available; opening as Commodore 64.`);
  return 'c64';
}

export function getPlatformAndRepo() {
  // lookup repository for this platform (TODO: enable cross-platform repos)
  // Keep the raw ID for last-repo lookup before normalizing the runtime platform.
  const savedSettings = loadSettings();
  const requestedPlatform = qs.platform || savedSettings.defaultPlatform || userPrefs.getLastPlatformID() || '';
  platform_id = normalizePlatformID(requestedPlatform);
  if (qs.platform && qs.platform != platform_id) qs.platform = platform_id;
  repo_id = qs.repo;
  // only look at cached repo_id if file= is not present, so back button works
  if (!qs.repo && !qs.file)
    repo_id = userPrefs.getLastRepoID(requestedPlatform);
  // are we in a repo?
  if (hasLocalStorage && repo_id && repo_id !== '/') {
    var repo = getRepos()[repo_id];
    // override query string params w/ repo settings
    if (repo) {
      console.log(platform_id, qs, repo);
      qs.repo = repo_id;
      if (repo.platform_id && !qs.platform)
        platform_id = repo.platform_id;
      if (repo.mainPath && !qs.file)
        qs.file = repo.mainPath;
      // TODO: update repo definition if new main file compiles successfully
      //requestPersistPermission(true, true);
    }
  } else {
    repo_id = '';
    delete qs.repo;
  }
  // Repository metadata may contain a platform ID saved by an older version.
  platform_id = normalizePlatformID(platform_id);
  // add default platform
  if (!platform_id) {
    if (isEmbed) fatalError(`The 'platform' must be specified when embed=1`);
    // first launch: open a random demo from the books instead of Hello World
    const demo = firstVisitDemo(qs, userPrefs.isFirstVisit());
    if (demo) {
      console.log(`first launch: opening book demo ${demo.platform}/${demo.file}`);
      platform_id = qs.platform = demo.platform;
      qs.file = demo.file;
    } else {
      platform_id = qs.platform = loadSettings().defaultPlatform || "c64";
    }
  }
}

// start
export async function startUI() {
  showAppVersion();
  if (isEmbed && qs.example) {
    importedExamplePrefix = getExamplesWorkspacePrefix(qs.example + '/file', window.location.href);
    if (!importedExamplePrefix) delete qs.example;
  }
  // import from github?
  if (qs.githubURL) {
    importProjectFromGithub(qs.githubURL, true);
    return;
  }
  // repo= given, but not imported yet? offer to import it from github
  // (repo can be "user/repo" or "user/repo/tree/branch/...")
  if (hasLocalStorage && qs.repo && !getRepos()[qs.repo] && qs.repo !== '/') {
    if (confirm(`Repository '${qs.repo}' was not found locally. Import it from GitHub?`)) {
      importProjectFromGithub('https://github.com/' + qs.repo, true);
      return;
    }
    delete qs.repo; // continue without repo
  }
  getPlatformAndRepo();
  if (!isEmbed && !isElectron) {
    qs.workspace = qs.workspace || userPrefs.getLastWorkspace() || 'examples/side-scroller';
    if (qs.workspace !== 'none' && !parseWorkspaceId(qs.workspace)) qs.workspace = 'none';
    isWorkspaceClosed = qs.workspace === 'none';
    delete qs.file;
    delete qs.repo;
    repo_id = '';
  }
  if (!pageHideBound) {
    pageHideBound = true;
    window.addEventListener('beforeunload', event => {
      flushEditorChanges();
      if (activeWorkspaceFs?.hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ''; }
    });
    window.addEventListener('pagehide', () => {
      if (activeWorkspaceFs && !activeWorkspaceFs.readOnly) activeWorkspaceFs.flushPendingWrites(true).catch(() => {});
    });
  }
  loadAudioMutePref();
  setupSplits({
    getPlatformId: () => platform_id,
    isEmbed: isEmbed,
    hasLocalStorage: hasLocalStorage,
    resizePlatform: () => { if (platform && platform.resize) platform.resize(); },
    resizeWindows: () => { if (projectWindows) projectWindows.resize(); },
    // in tab mode only one pane is visible; pause the emulator when the
    // emulator tab isn't on screen, and resume it when it comes back
    onTabChanged: (tab) => {
      if (!isPlatformReady()) return;
      if (tab !== 'emulator') {
        if (platform.isRunning()) {
          _pause();
          tabPausedEmulator = true; // remember it was us, not the user
        }
      } else if (tabPausedEmulator) {
        tabPausedEmulator = false;
        if (!platform.isRunning()) _resume();
      }
    },
  });
  // get store ID, repo id or platform id
  store_id = repo_id || getBasePlatform(platform_id);
  // are we embedded?
  if (isEmbed) {
    store_id = (document.referrer || document.location.href) + store_id;
  }
  // create store
  store = createNewPersistentStore(store_id);
  // is this an importURL?
  if (qs.importURL) {
    loadImportedURL(qs.importURL);
    return; // TODO: make async
  }
  // is this a file POST?
  if (qs.file0_name) {
    await loadFormDataUpload();
  }
  // load and start platform object
  loadAndStartPlatform();
}

async function loadAndStartPlatform() {
  try {
    var module = await importPlatform(getRootBasePlatform(platform_id));
    console.log("starting platform", platform_id); // loaded required <platform_id>.js file
    await startPlatform();
    projectWindows.titlePrefix = document.title + " [" + platform_id + "] - " + (repo_id ? ('[' + repo_id + '] - ') : '');
    if (current_project.mainPath) projectWindows.updateTitle(projectWindows.getActiveID() || current_project.mainPath);
  } catch (e) {
    console.log(e);
    alertError('Platform "' + platform_id + '" failed to load.');
  } finally {
    revealTopBar();
  }
}

//// ELECTRON (and other external) STUFF

export function setTestInput(path: string, data: FileData) {
  platform.writeFile(path, data);
}

export function getTestOutput(path: string): FileData {
  return platform.readFile(path);
}

export function getSaveState() {
  return platform.saveState();
}

export function emulationHalted(err: EmuHalt) {
  var msg = (err && err.message) || msg;
  showExceptionAsError(err, msg);
  const state = platform.saveState ? platform.saveState() : null;
  // A trap halts with the PC on the compiler's spin stub; the address that
  // faulted is on the stack. Show the arrow there, and keep it there: the
  // final debug tick refreshes the editor from lastDebugState after we return.
  if (state && state.c && err && err.pc != null) {
    lastDebugState = { ...state, c: { ...state.c, PC: err.pc } };
  } else {
    lastDebugState = state;
  }
  // passive refresh: show the PC gutter arrow but don't move the cursor or
  // repaint the current line, since the user may be typing
  projectWindows.refresh(false);
  if (state) {
    showDebugInfo(state);
    // don't do this because it'll mess with user selected window!
    //openRelevantListing(state);
  }
}

// get remote file from local fs
declare var alternateLocalFilesystem: ProjectFilesystem;

export async function reloadWorkspaceFile(path: string) {
  var oldval = current_project.filedata[path];
  if (oldval != null) {
    projectWindows.updateFile(path, await alternateLocalFilesystem.getFileData(path));
    console.log('updating file', path);
  }
}
function writeOutputROMFile() {
  if (isElectron && current_output instanceof Uint8Array) {
    var prefix = getFilenamePrefix(getCurrentMainFilename());
    var suffix = (platform.getROMExtension && platform.getROMExtension(current_output))
      || "-" + getBasePlatform(platform_id) + ".bin";
    alternateLocalFilesystem.setFileData(`bin/${prefix}${suffix}`, current_output);
  }
}

// Start UI

function startUIWhenVisible() {
  let started = false;
  let observer = new IntersectionObserver((entries, observer) => {
    for (var entry of entries) {
      if (entry.isIntersecting && !started) {
        startUI();
        started = true;
      }
      if (entry.intersectionRatio == 0 && isPlatformReady() && platform.isRunning()) {
        _pause();
      }
      if (entry.intersectionRatio > 0 && isPlatformReady() && !platform.isRunning()) {
        _resume();
      }
    }
  }, {});
  observer.observe($("#emulator")[0]); //window.document.body);
}

/// start UI if in browser (not node)
if (typeof process === 'undefined') {
  // if embedded, do not start UI until we scroll past it
  if (isEmbed && typeof IntersectionObserver === 'function') {
    startUIWhenVisible();
  } else {
    startUI();
  }
}
