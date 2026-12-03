// Pane layout for the IDE.
//
// On wide screens the sidebar, editor and emulator sit side by side as three
// resizable panes (Split.js). On small screens they become a tab bar instead,
// showing one pane at a time; switching tabs just moves the splits
// programmatically with setSizes() (hence the zero minSize in tab mode).

import { isMobileDevice } from "./views/baseviews";

type SplitFactory = typeof import('split.js');
let splitFactory: SplitFactory | null = null;
function getSplit(): SplitFactory {
  if (!splitFactory) splitFactory = require('split.js');
  return splitFactory;
}

declare var $: JQueryStatic; // use browser jquery

// panes, in Split.js order
const PANES = ['#sidebar', '#workspace', '#emulator'];
// split sizes for each tab (collapse the other two)
const TAB_SIZES = {
  sidebar: [100, 0, 0],
  editor: [0, 100, 0],
  emulator: [0, 0, 100],
};

// ui.ts injects these so this module doesn't have to import (and cycle with) it
export interface LayoutHooks {
  getPlatformId(): string;
  isEmbed: boolean;
  hasLocalStorage: boolean;
  resizePlatform(): void;
  resizeWindows(): void;
  // tab mode only: the visible pane changed (e.g. 'sidebar', 'editor', 'emulator')
  onTabChanged?(tab: string): void;
}

var hooks: LayoutHooks = null;
// Split.js instance; kept around so tabs can move the splits
var notebookSplit: any = null;
// true when the panes are shown as tabs (one at a time) instead of side by side
var tabMode = false;
var activeTab = 'workspace';
// the side-by-side sizes to restore when we leave tab mode
var desktopSizes: number[] = null;
var rightPaneCollapsed = false;
var savedRightPaneSize = 42;
var splitStorageName: string = null;
export const TAB_LAYOUT_MAX_WIDTH = 860;

// live query (isMobileDevice in baseviews is computed once at load and
// wouldn't react to rotating the device or resizing the window)
var mobileMediaQuery = (typeof window !== 'undefined' && window.matchMedia)
  ? window.matchMedia(`only screen and (max-width: ${TAB_LAYOUT_MAX_WIDTH}px)`) : null;
var wired = false;

function isTabLayout(): boolean {
  return mobileMediaQuery ? mobileMediaQuery.matches : isMobileDevice;
}

function syncRightPaneCollapsedDom() {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle("right-pane-closed", !tabMode && rightPaneCollapsed);
  const emu = document.getElementById("emulator");
  if (emu) {
    emu.setAttribute("aria-hidden", (!tabMode && rightPaneCollapsed) ? "true" : "false");
  }
}

function createSplit(sizes: number[]) {
  if (notebookSplit) {
    notebookSplit.destroy();
    notebookSplit = null;
  }
  const minSizes = tabMode
    ? [0, 0, 0]
    : rightPaneCollapsed
      ? [0, 250, 0]
      : [0, 250, 250];
  notebookSplit = getSplit()(PANES, {
    sizes: sizes,
    // tab mode collapses two panes to 0, so the desktop minSize can't apply
    minSize: minSizes,
    onDrag: () => {
      if ( hooks ) hooks.resizePlatform();
    },
    onDragEnd: () => {
      if (!tabMode && !rightPaneCollapsed && hooks && hooks.hasLocalStorage) {
        const cur = notebookSplit.getSizes();
        if (cur && cur[2] > 5) savedRightPaneSize = cur[2];
        localStorage.setItem(splitStorageName, JSON.stringify(cur));
      }
      if ( hooks ) hooks.resizeWindows();
    },
  });
  syncRightPaneCollapsedDom();
}

export function isRightPaneCollapsed(): boolean {
  if (tabMode) return activeTab !== 'emulator';
  return rightPaneCollapsed;
}

export function setRightPaneCollapsed(collapsed: boolean) {
  if (tabMode) {
    showTab(collapsed ? 'editor' : 'emulator');
    return;
  }
  if (rightPaneCollapsed === collapsed) return;
  const curSizes = (notebookSplit && notebookSplit.getSizes && notebookSplit.getSizes()) || desktopSizes || [14, 44, 42];
  const s0 = typeof curSizes[0] === 'number' ? curSizes[0] : 14;
  const s1 = typeof curSizes[1] === 'number' ? curSizes[1] : 44;
  const s2 = typeof curSizes[2] === 'number' ? curSizes[2] : 42;
  if (collapsed) {
    if (s2 > 5) savedRightPaneSize = s2;
    desktopSizes = [s0, s1, savedRightPaneSize];
    rightPaneCollapsed = true;
    createSplit([s0, Math.max(0, 100 - s0), 0]);
  } else {
    rightPaneCollapsed = false;
    const targetRight = Math.min(Math.max(savedRightPaneSize || 42, 22), Math.max(22, 100 - s0 - 25));
    const targetCenter = Math.max(25, 100 - s0 - targetRight);
    desktopSizes = [s0, targetCenter, targetRight];
    createSplit(desktopSizes);
  }
  if (hooks) {
    hooks.resizePlatform();
    hooks.resizeWindows();
  }
}

function applyTabSizes() {
  notebookSplit.setSizes(TAB_SIZES[activeTab] || TAB_SIZES.editor);
}

function setActiveTabClass(tab: string) {
  activeTab = TAB_SIZES[tab] ? tab : 'editor';
  if (typeof document !== 'undefined') {
    document.querySelectorAll("#mobiletabs .mobiletab").forEach((el) => {
      el.classList.toggle("active", el.getAttribute("data-tab") === activeTab);
    });
    ["sidebar", "workspace", "emulator"].forEach((id) => {
      document.getElementById(id)?.classList.remove("active");
    });
    const activeId = activeTab === 'sidebar' ? 'sidebar' : activeTab === 'emulator' ? 'emulator' : 'workspace';
    document.getElementById(activeId)?.classList.add("active");
  }
  // only meaningful in tab mode; on desktop all panes stay visible
  if (tabMode && hooks && hooks.onTabChanged) hooks.onTabChanged(activeTab);
}

function setTabMode(on: boolean) {
  tabMode = on;
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle("tab-layout", on);
}

export function showTab(tab: string) {
  setActiveTabClass(tab);
  if (!tabMode || !notebookSplit) return;
  applyTabSizes();
  // the revealed pane was 0px wide; let it relayout once it's visible
  setTimeout(() => {
    if (activeTab === 'emulator') hooks.resizePlatform();
    if (activeTab === 'editor') hooks.resizeWindows();
  }, 0);
}

function updateSplitLayout() {
  var wantTabs = isTabLayout();
  if (wantTabs === tabMode) return;
  if (wantTabs) {
    // entering tab mode: remember the side-by-side sizes, recreate with 0 mins
    if (notebookSplit) desktopSizes = notebookSplit.getSizes();
    setTabMode(true);
    createSplit(desktopSizes || [0, 55, 45]);
    showTab(activeTab);
  } else {
    // leaving tab mode: restore the side-by-side panes and their sizes
    setTabMode(false);
    if (typeof document !== 'undefined') {
      ["sidebar", "workspace", "emulator"].forEach((id) => {
        document.getElementById(id)?.classList.remove("active");
      });
    }
    // all panes are visible again; let the emulator resume if a tab hid it
    if (hooks && hooks.onTabChanged) hooks.onTabChanged('emulator');
    const baseSizes = desktopSizes || [14, 44, 42];
    const restoreSizes = rightPaneCollapsed
      ? [baseSizes[0] || 14, Math.max(0, 100 - (baseSizes[0] || 14)), 0]
      : baseSizes;
    createSplit(restoreSizes);
    hooks.resizePlatform();
    hooks.resizeWindows();
  }
}

export function setupSplits(h: LayoutHooks) {
  hooks = h;
  rightPaneCollapsed = false;
  var platform_id = hooks.getPlatformId();
  splitStorageName = 'workspace-split3-' + platform_id;
  if (hooks.isEmbed) splitStorageName = 'embed-' + splitStorageName;
  var sizes;
  if (hooks.isEmbed || isMobileDevice)
    sizes = [0, 55, 45];
  else
    sizes = [14, 44, 42];
  var sizesStr = hooks.hasLocalStorage && localStorage.getItem(splitStorageName);
  if (sizesStr) {
    try {
      const parsed = JSON.parse(sizesStr);
      if (Array.isArray(parsed) && parsed.length === 3 && parsed[2] >= 15) {
        sizes = parsed;
      }
    } catch (_e) { /* ignore malformed split sizes in localStorage */ }
  }
  savedRightPaneSize = sizes[2] || 42;
  desktopSizes = sizes.slice();
  if (isTabLayout()) desktopSizes = sizes; // these came from localStorage; keep them for desktop
  setTabMode(isTabLayout());
  createSplit(sizes);
  if (tabMode) {
    applyTabSizes();
    setActiveTabClass(activeTab);
  } else if (typeof document !== 'undefined') {
    ["sidebar", "workspace", "emulator"].forEach((id) => {
      document.getElementById(id)?.classList.remove("active");
    });
  }
  if (!wired && typeof $ === 'function') {
    wired = true;
    $("#mobiletabs").on("click", ".mobiletab", function () {
      showTab($(this).attr("data-tab"));
    });
    // picking a window from the sidebar should reveal the workspace pane
    // (every sidebar entry opens a window there); no-op outside tab mode
    $("#sidebar").on("click", "a", function () {
      showTab("editor");
    });
    if (mobileMediaQuery) {
      if (mobileMediaQuery.addEventListener) mobileMediaQuery.addEventListener("change", updateSplitLayout);
      else if (mobileMediaQuery.addListener) mobileMediaQuery.addListener(updateSplitLayout);
    }
  }
}
