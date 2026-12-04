import { closeBrackets, deleteBracketPair } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import { Compartment, EditorState, Extension } from "@codemirror/state";
import {
  EditorView,
  highlightSpecialChars,
  highlightTrailingWhitespace,
  highlightWhitespace,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { C64WorkspaceConfig } from "../common/pipeline/workspaceconfig";
import { WORKSPACE_LANGUAGES, WORKSPACE_TOOLCHAINS } from "../common/pipeline/workspacetemplates";
import { VC64RuntimeConfig } from "../machine/vc64";
import { setBarVisible } from "./shortcutbar";
// [c64lp] interface language (en/it) shared with the Wave 2B panels
import { detectLocale, setLocale, Locale } from "../../c64lp/i18n";
import { insertSpacesKeymap, insertTabKeymap } from "./views/tabs";

declare var bootbox: BootboxStatic;

export const highlightSpecialCharsCompartment = new Compartment();
export const highlightWhitespaceCompartment = new Compartment();
export const highlightTrailingWhitespaceCompartment = new Compartment();
export const tabSizeCompartment = new Compartment();
export const closeBracketsCompartment = new Compartment();
export const tabsToSpacesCompartment = new Compartment();
export const lineNumbersCompartment = new Compartment();
export const asmGutterCompartment = new Compartment();

export type JoystickPortSetting = "auto" | "1" | "2" | "both";
// [c64lp] interface language
export type InterfaceLanguage = Locale;
export type DefaultC64PlatformId = "c64" | "c64.vc64";

export interface EditorSettings {
  language: InterfaceLanguage; // [c64lp]
  tabSize: number;
  tabsToSpaces: boolean;
  highlightSpecialChars: boolean;
  highlightWhitespace: boolean;
  highlightTrailingWhitespace: boolean;
  closeBrackets: boolean;
  debugHighlightTags: boolean;
  showLineNumbers: boolean;
  showAsmGutter: boolean;
  showStatusBar: boolean;
  showBuiltInExamples: boolean;
  autoCompileDelayMs: number;
  defaultPlatform: DefaultC64PlatformId;
  joystickPort: JoystickPortSetting;
  vc64VideoStandard: string;
  vc64Palette: string;
  vc64Borderless: boolean;
  vc64SidModel: 6581 | 8580;
  vc64SidEngine: string;
  vc64SecondSidAddress: number;
  vc64WarpMode: 0 | 1 | 2;
  vc64Drive9: boolean;
  vc64ReuKb: number;
  vc64GeoramKb: number;
  vc64RunAhead: number;
}

export const SETTINGS_KEY = "c64workshop/settings";
export const LEGACY_SETTINGS_KEY = "8bitworkshop/editorSettings";

export const VC64_VIDEO_STANDARDS: { value: string; label: string }[] = [
  { value: "PAL 50Hz 6569 R3", label: "PAL 50 Hz · MOS 6569 R3 (Breadbin)" },
  { value: "PAL 50Hz 8565", label: "PAL 50 Hz · MOS 8565 (C64C)" },
  { value: "PAL 50Hz 6569", label: "PAL 50 Hz · MOS 6569 R1 (Early PAL)" },
  { value: "NTSC 60Hz 6567", label: "NTSC 60 Hz · MOS 6567 (Standard NTSC)" },
  { value: "NTSC 60Hz 8562", label: "NTSC 60 Hz · MOS 8562 (C64C NTSC)" },
  { value: "NTSC 60Hz 6567 R56A", label: "NTSC 60 Hz · MOS 6567 R56A (Early NTSC)" },
];

export const VC64_PALETTES: { value: string; label: string }[] = [
  { value: "color", label: "Color (Standard C64)" },
  { value: "amber", label: "Amber CRT Monochromatic" },
  { value: "green", label: "Green CRT Monochromatic" },
  { value: "sepia", label: "Sepia Vintage" },
  { value: "paper white", label: "Paper White" },
  { value: "black white", label: "Black & White" },
];

export const VC64_SID_ENGINES: { value: string; label: string }[] = [
  { value: "ReSID fast", label: "ReSID Fast" },
  { value: "ReSID interpolate", label: "ReSID Interpolate (Default)" },
  { value: "ReSID resample", label: "ReSID Resample (High Quality)" },
];

export const VC64_SECOND_SID_ADDRESSES: { value: number; label: string }[] = [
  { value: 0, label: "Disabled (Single SID)" },
  { value: 0xd420, label: "$D420" },
  { value: 0xd440, label: "$D440" },
  { value: 0xd500, label: "$D500" },
  { value: 0xde00, label: "$DE00 (I/O 1)" },
  { value: 0xdf00, label: "$DF00 (I/O 2)" },
];

export const VC64_REU_SIZES_KB: { value: number; label: string }[] = [
  { value: 0, label: "Disabled" },
  { value: 128, label: "128 KB (CBM 1700)" },
  { value: 256, label: "256 KB (CBM 1764)" },
  { value: 512, label: "512 KB (CBM 1750)" },
  { value: 1024, label: "1 MB" },
  { value: 2048, label: "2 MB" },
  { value: 4096, label: "4 MB" },
  { value: 8192, label: "8 MB" },
  { value: 16384, label: "16 MB" },
];

export const VC64_GEORAM_SIZES_KB: { value: number; label: string }[] = [
  { value: 0, label: "Disabled" },
  { value: 128, label: "128 KB" },
  { value: 256, label: "256 KB" },
  { value: 512, label: "512 KB" },
  { value: 1024, label: "1 MB" },
  { value: 2048, label: "2 MB" },
  { value: 4096, label: "4 MB" },
];

export const defaultSettings: EditorSettings = {
  language: detectLocale(), // [c64lp]
  tabSize: 8,
  tabsToSpaces: true,
  highlightSpecialChars: false,
  highlightWhitespace: false,
  highlightTrailingWhitespace: false,
  closeBrackets: false,
  debugHighlightTags: false,
  showLineNumbers: false,
  showAsmGutter: true,
  showStatusBar: true,
  showBuiltInExamples: true,
  autoCompileDelayMs: 300,
  defaultPlatform: "c64",
  joystickPort: "auto",
  vc64VideoStandard: "PAL 50Hz 6569 R3",
  vc64Palette: "color",
  vc64Borderless: false,
  vc64SidModel: 6581,
  vc64SidEngine: "ReSID interpolate",
  vc64SecondSidAddress: 0,
  vc64WarpMode: 0,
  vc64Drive9: false,
  vc64ReuKb: 0,
  vc64GeoramKb: 0,
  vc64RunAhead: 0,
};

function sanitizeSettings(raw: Partial<EditorSettings> | null | undefined): EditorSettings {
  const merged = { ...defaultSettings, ...(raw || {}) };
  const tabSize = Number.isFinite(Number(merged.tabSize))
    ? Math.max(1, Math.min(40, Math.round(Number(merged.tabSize))))
    : defaultSettings.tabSize;
  const delayNum = Number(merged.autoCompileDelayMs);
  const autoCompileDelayMs =
    Number.isFinite(delayNum) && delayNum >= 50 && delayNum <= 5000
      ? Math.round(delayNum)
      : defaultSettings.autoCompileDelayMs;
  const defaultPlatform: DefaultC64PlatformId =
    merged.defaultPlatform === "c64.vc64" ? "c64.vc64" : "c64";
  const jp = String(merged.joystickPort || "auto").toLowerCase();
  const joystickPort: JoystickPortSetting =
    jp === "1" || jp === "2" || jp === "both" ? jp : "auto";
  const vc64VideoStandard = VC64_VIDEO_STANDARDS.some((v) => v.value === merged.vc64VideoStandard)
    ? merged.vc64VideoStandard
    : defaultSettings.vc64VideoStandard;
  const vc64Palette = VC64_PALETTES.some((p) => p.value === merged.vc64Palette)
    ? merged.vc64Palette
    : defaultSettings.vc64Palette;
  const vc64SidModel: 6581 | 8580 = Number(merged.vc64SidModel) === 8580 ? 8580 : 6581;
  const vc64SidEngine = VC64_SID_ENGINES.some((e) => e.value === merged.vc64SidEngine)
    ? merged.vc64SidEngine
    : defaultSettings.vc64SidEngine;
  const secSid = Number(merged.vc64SecondSidAddress);
  const vc64SecondSidAddress = VC64_SECOND_SID_ADDRESSES.some((a) => a.value === secSid)
    ? secSid
    : 0;
  const wm = Number(merged.vc64WarpMode);
  const vc64WarpMode: 0 | 1 | 2 = wm === 1 || wm === 2 ? wm : 0;
  const reu = Number(merged.vc64ReuKb);
  const vc64ReuKb = VC64_REU_SIZES_KB.some((r) => r.value === reu) ? reu : 0;
  const georam = Number(merged.vc64GeoramKb);
  const vc64GeoramKb = VC64_GEORAM_SIZES_KB.some((g) => g.value === georam) ? georam : 0;
  const ra = Number(merged.vc64RunAhead);
  const vc64RunAhead = Number.isInteger(ra) && ra >= 0 && ra <= 5 ? ra : 0;
  // [c64lp]
  const language: InterfaceLanguage = merged.language === "it" ? "it" : "en";

  return {
    language, // [c64lp]
    tabSize,
    tabsToSpaces: Boolean(merged.tabsToSpaces),
    highlightSpecialChars: Boolean(merged.highlightSpecialChars),
    highlightWhitespace: Boolean(merged.highlightWhitespace),
    highlightTrailingWhitespace: Boolean(merged.highlightTrailingWhitespace),
    closeBrackets: Boolean(merged.closeBrackets),
    debugHighlightTags: false,
    showLineNumbers: Boolean(merged.showLineNumbers),
    showAsmGutter: merged.showAsmGutter !== undefined ? Boolean(merged.showAsmGutter) : true,
    showStatusBar: merged.showStatusBar !== undefined ? Boolean(merged.showStatusBar) : true,
    showBuiltInExamples:
      merged.showBuiltInExamples !== undefined ? Boolean(merged.showBuiltInExamples) : true,
    autoCompileDelayMs,
    defaultPlatform,
    joystickPort,
    vc64VideoStandard,
    vc64Palette,
    vc64Borderless: Boolean(merged.vc64Borderless),
    vc64SidModel,
    vc64SidEngine,
    vc64SecondSidAddress,
    vc64WarpMode,
    vc64Drive9: Boolean(merged.vc64Drive9),
    vc64ReuKb,
    vc64GeoramKb,
    vc64RunAhead,
  };
}

export function loadSettings(): EditorSettings {
  try {
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem(SETTINGS_KEY) ?? localStorage.getItem(LEGACY_SETTINGS_KEY);
      if (stored) {
        return sanitizeSettings(JSON.parse(stored));
      }
    }
  } catch (e) {}
  return { ...defaultSettings };
}

export function saveSettings(settings: EditorSettings) {
  const clean = sanitizeSettings(settings);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    }
  } catch (e) {}
}

export function toVC64RuntimeConfig(settings: EditorSettings): VC64RuntimeConfig {
  return {
    videoStandard: settings.vc64VideoStandard,
    palette: settings.vc64Palette,
    borderless: settings.vc64Borderless,
    sidModel: settings.vc64SidModel,
    sidEngine: settings.vc64SidEngine,
    secondSidAddress: settings.vc64SecondSidAddress,
    warpMode: settings.vc64WarpMode,
    drive9: settings.vc64Drive9,
    reuKb: settings.vc64ReuKb,
    georamKb: settings.vc64GeoramKb,
    runAhead: settings.vc64RunAhead,
    joystickPort: settings.joystickPort,
  };
}

export interface RegisteredEditorOptions {
  isAsm?: boolean;
  minimalGutters?: boolean;
  asmGutter?: Extension;
  onSettingsChanged?: (settings: EditorSettings) => void;
}

export function buildAsmGutterExtension(
  settings: EditorSettings,
  opts?: RegisteredEditorOptions
): Extension {
  if (opts?.minimalGutters || !settings.showAsmGutter) {
    return [];
  }
  return opts?.asmGutter || [];
}

const compartmentValues: [Compartment, (s: EditorSettings, opts?: RegisteredEditorOptions) => Extension][] = [
  [tabSizeCompartment, (s) => [EditorState.tabSize.of(s.tabSize), indentUnit.of(" ".repeat(s.tabSize))]],
  [tabsToSpacesCompartment, (s) => keymap.of(s.tabsToSpaces ? insertSpacesKeymap : insertTabKeymap)],
  [highlightSpecialCharsCompartment, (s) => (s.highlightSpecialChars ? highlightSpecialChars() : [])],
  [highlightWhitespaceCompartment, (s) => (s.highlightWhitespace ? highlightWhitespace() : [])],
  [highlightTrailingWhitespaceCompartment, (s) => (s.highlightTrailingWhitespace ? highlightTrailingWhitespace() : [])],
  [
    closeBracketsCompartment,
    (s) => (s.closeBrackets ? [closeBrackets(), keymap.of([{ key: "Backspace", run: deleteBracketPair }])] : []),
  ],
  [lineNumbersCompartment, (s) => (s.showLineNumbers ? lineNumbers() : [])],
];

export function settingsExtensions(
  settings: EditorSettings,
  opts?: RegisteredEditorOptions
): Extension[] {
  return compartmentValues.map(([c, fn]) => c.of(fn(settings, opts)));
}

export function asmGutterExtensions(
  settings: EditorSettings,
  opts?: RegisteredEditorOptions
): Extension[] {
  return [asmGutterCompartment.of(buildAsmGutterExtension(settings, opts))];
}

// Track all active editor views and their gutter options so we can reconfigure them live
const activeEditors: Map<EditorView, RegisteredEditorOptions> = new Map();
const settingsListeners: Set<(settings: EditorSettings) => void> = new Set();

export function registerEditor(editor: EditorView, opts: RegisteredEditorOptions = {}) {
  activeEditors.set(editor, opts);
}

export function unregisterEditor(editor: EditorView) {
  activeEditors.delete(editor);
}

export function onSettingsApplied(listener: (settings: EditorSettings) => void): () => void {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
}

// [c64lp] The single language option for interface AND content (Wave 2B panels
// read it through c64lp/i18n). Persists and applies app-wide in one call.
export function setInterfaceLanguage(lang: InterfaceLanguage): void {
  const next = { ...loadSettings(), language: lang };
  saveSettings(next);
  applySettingsToAll(next);
}

export function applySettingsToAll(settings: EditorSettings) {
  const clean = sanitizeSettings(settings);
  for (const [editor, opts] of activeEditors.entries()) {
    const effects = [
      ...compartmentValues.map(([c, fn]) => c.reconfigure(fn(clean, opts))),
      asmGutterCompartment.reconfigure(buildAsmGutterExtension(clean, opts)),
    ];
    editor.dispatch({ effects });
    opts.onSettingsChanged?.(clean);
  }
  if (typeof (globalThis as any).$ === "function") {
    setBarVisible(clean.showStatusBar);
  }
  setLocale(clean.language); // [c64lp] interface language

  for (const listener of settingsListeners) {
    listener(clean);
  }
}

export function toggleLineNumbersSetting(): EditorSettings {
  const current = loadSettings();
  const next: EditorSettings = { ...current, showLineNumbers: !current.showLineNumbers };
  saveSettings(next);
  applySettingsToAll(next);
  return next;
}

export function toggleAsmGutterSetting(): EditorSettings {
  const current = loadSettings();
  const next: EditorSettings = { ...current, showAsmGutter: !current.showAsmGutter };
  saveSettings(next);
  applySettingsToAll(next);
  return next;
}

// [c64lp] IDE sub-toolbar controls
export function setTabSizeSetting(tabSize: number): EditorSettings {
  const current = loadSettings();
  const clamped = Math.max(1, Math.min(40, Math.round(Number(tabSize) || current.tabSize)));
  const next: EditorSettings = { ...current, tabSize: clamped };
  saveSettings(next);
  applySettingsToAll(next);
  return next;
}

export function toggleTabsToSpacesSetting(): EditorSettings {
  const current = loadSettings();
  const next: EditorSettings = { ...current, tabsToSpaces: !current.tabsToSpaces };
  saveSettings(next);
  applySettingsToAll(next);
  return next;
}

export type SettingsTabId = "editor" | "emulator" | "toolchain";

export interface SettingsModalContext {
  initialTab?: SettingsTabId;
  activePlatformId?: string;
  workspaceConfig?: C64WorkspaceConfig | null;
  workspaceName?: string | null;
  workspaceReadOnly?: boolean;
  onOpenWorkspaceSettings?: () => void;
  onOpenToolVersions?: () => void;
}

export interface SettingsFormHandle {
  element: HTMLElement;
  getActiveTab(): SettingsTabId;
  selectTab(tab: SettingsTabId): void;
  readSettings(): EditorSettings;
  resetToDefaults(): void;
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

function makeToggleRow(
  id: string,
  labelText: string,
  initialChecked: boolean,
  hintText?: string
): {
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

  const textWrap = document.createElement("span");
  textWrap.className = "ws-toggle-text-wrap";
  const text = document.createElement("span");
  text.className = "ws-toggle-label";
  text.textContent = labelText;
  textWrap.appendChild(text);
  if (hintText) {
    const hint = document.createElement("span");
    hint.className = "ws-field-hint";
    hint.textContent = hintText;
    textWrap.appendChild(hint);
  }

  row.append(checkbox, track, textWrap);
  return { row, checkbox };
}

function makeSelect(
  id: string,
  options: { value: string | number; label: string }[],
  selectedValue: string | number
): HTMLSelectElement {
  const sel = document.createElement("select");
  sel.id = id;
  for (const item of options) {
    const opt = document.createElement("option");
    opt.value = String(item.value);
    opt.textContent = item.label;
    if (String(item.value) === String(selectedValue)) {
      opt.selected = true;
    }
    sel.appendChild(opt);
  }
  return sel;
}

export function createSettingsForm(
  initialSettings: EditorSettings,
  context: SettingsModalContext = {},
  onDismissModal?: () => void
): SettingsFormHandle {
  const init = sanitizeSettings(initialSettings);

  const root = document.createElement("div");
  root.className = "ws-settings-form ide-settings-modal";

  // ── Tabs Bar ──
  const tabsNav = document.createElement("div");
  tabsNav.className = "ws-settings-tabs";
  tabsNav.setAttribute("role", "tablist");
  tabsNav.setAttribute("aria-label", "Settings categories");

  const tabDefs: { id: SettingsTabId; label: string }[] = [
    { id: "editor", label: "Editor" },
    { id: "emulator", label: "Emulator & VirtualC64" },
    { id: "toolchain", label: "Toolchain & Workspace" },
  ];

  const tabButtons = new Map<SettingsTabId, HTMLButtonElement>();
  const tabPanels = new Map<SettingsTabId, HTMLElement>();
  let activeTab: SettingsTabId = context.initialTab || "editor";

  const selectTab = (tabId: SettingsTabId) => {
    activeTab = tabId;
    for (const [id, btn] of tabButtons.entries()) {
      const isSelected = id === tabId;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    }
    for (const [id, panel] of tabPanels.entries()) {
      panel.hidden = id !== tabId;
    }
  };

  for (const def of tabDefs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ws-settings-tab";
    btn.id = `settings-tab-${def.id}`;
    btn.dataset.tab = def.id;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-controls", `settings-panel-${def.id}`);
    btn.textContent = def.label;
    btn.addEventListener("click", () => selectTab(def.id));
    tabButtons.set(def.id, btn);
    tabsNav.appendChild(btn);

    const panel = document.createElement("div");
    panel.className = "ws-settings-tabpanel";
    panel.id = `settings-panel-${def.id}`;
    panel.dataset.panel = def.id;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", btn.id);
    tabPanels.set(def.id, panel);
  }

  root.appendChild(tabsNav);

  // ════════════════════════════════════════════════════════════════
  // TAB 1: EDITOR
  // ════════════════════════════════════════════════════════════════
  const editorPanel = tabPanels.get("editor")!;
  let currentShowLineNumbers = init.showLineNumbers;
  let currentShowAsmGutter = init.showAsmGutter;

  const secTyping = document.createElement("section");
  secTyping.className = "ws-modal-section";
  secTyping.appendChild(makeSectionHeader("Indentation & Live Compilation"));

  const gridTyping = document.createElement("div");
  gridTyping.className = "ws-grid-2";

  const tabSizeInput = document.createElement("input");
  tabSizeInput.type = "number";
  tabSizeInput.id = "setting_tabSize";
  tabSizeInput.min = "1";
  tabSizeInput.max = "40";
  tabSizeInput.value = String(init.tabSize);

  const delaySelect = makeSelect(
    "setting_autoCompileDelayMs",
    [
      { value: 150, label: "150 ms (Immediate)" },
      { value: 300, label: "300 ms (Default)" },
      { value: 600, label: "600 ms (Relaxed)" },
      { value: 1000, label: "1000 ms (Slow)" },
    ],
    init.autoCompileDelayMs
  );

  gridTyping.append(
    makeField("Tab width (spaces)", tabSizeInput),
    makeField("Live build delay after typing", delaySelect)
  );
  secTyping.appendChild(gridTyping);

  const tabsToSpacesToggle = makeToggleRow(
    "setting_tabsToSpaces",
    "Insert spaces when pressing Tab",
    init.tabsToSpaces
  );
  const closeBracketsToggle = makeToggleRow(
    "setting_closeBrackets",
    "Automatically add and remove closing brackets and quotes",
    init.closeBrackets
  );
  const statusBarToggle = makeToggleRow(
    "setting_showStatusBar",
    "Show bottom keyboard shortcuts & status bar",
    init.showStatusBar
  );
  secTyping.append(tabsToSpacesToggle.row, closeBracketsToggle.row, statusBarToggle.row);
  editorPanel.appendChild(secTyping);

  const secVisual = document.createElement("section");
  secVisual.className = "ws-modal-section";
  secVisual.appendChild(makeSectionHeader("Whitespace & Special Characters"));

  const highlightWhitespaceToggle = makeToggleRow(
    "setting_highlightWhitespace",
    "Highlight whitespace characters",
    init.highlightWhitespace
  );
  const highlightTrailingToggle = makeToggleRow(
    "setting_highlightTrailingWhitespace",
    "Highlight unwanted trailing whitespace",
    init.highlightTrailingWhitespace
  );
  const highlightSpecialToggle = makeToggleRow(
    "setting_highlightSpecialChars",
    "Highlight special control characters",
    init.highlightSpecialChars
  );
  secVisual.append(
    highlightWhitespaceToggle.row,
    highlightTrailingToggle.row,
    highlightSpecialToggle.row
  );
  editorPanel.appendChild(secVisual);

  // [c64lp] Interface language (en/it) — applies to the Wave 2B panels via c64lp/i18n
  const secIface = document.createElement("section");
  secIface.className = "ws-modal-section";
  secIface.appendChild(makeSectionHeader("Interface"));
  const languageSelect = makeSelect(
    "setting_language",
    [
      { value: "en", label: "English" },
      { value: "it", label: "Italiano" },
    ],
    init.language
  );
  secIface.appendChild(makeField("Language / Lingua", languageSelect, "Panels, warnings and explanations (C64 learning panels) follow this language."));
  editorPanel.appendChild(secIface);

  // ════════════════════════════════════════════════════════════════
  // TAB 2: EMULATOR & VIRTUALC64
  // ════════════════════════════════════════════════════════════════
  const emulatorPanel = tabPanels.get("emulator")!;

  const secInput = document.createElement("section");
  secInput.className = "ws-modal-section";
  secInput.appendChild(makeSectionHeader("Input & Default Runtime (Chips & VirtualC64)"));

  const gridInput = document.createElement("div");
  gridInput.className = "ws-grid-2";

  const joyPortSelect = makeSelect(
    "setting_joystickPort",
    [
      { value: "auto", label: "Auto (Port 2 in games, both on Chips)" },
      { value: "2", label: "Joystick Port 2 ($DC00 · Standard)" },
      { value: "1", label: "Joystick Port 1 ($DC01)" },
      { value: "both", label: "Both Ports (Port 1 + Port 2)" },
    ],
    init.joystickPort
  );

  const defaultPlatSelect = makeSelect(
    "setting_defaultPlatform",
    [
      { value: "c64", label: "Commodore 64 (Chips · Cycle Debugger)" },
      { value: "c64.vc64", label: "Commodore 64 (VirtualC64 · 1541 & ReSID)" },
    ],
    init.defaultPlatform
  );

  gridInput.append(
    makeField(
      "Keyboard Joystick Routing",
      joyPortSelect,
      "Maps Arrow keys and Alt/Space fire to CIA 1 joystick port(s)."
    ),
    makeField(
      "Default Startup Runtime",
      defaultPlatSelect,
      "Used when opening the IDE without an explicit ?platform= parameter."
    )
  );
  secInput.appendChild(gridInput);
  emulatorPanel.appendChild(secInput);

  const secVideo = document.createElement("section");
  secVideo.className = "ws-modal-section";
  secVideo.appendChild(makeSectionHeader("VirtualC64 Video & VIC-II"));

  const gridVideo = document.createElement("div");
  gridVideo.className = "ws-grid-2";

  const videoStandardSelect = makeSelect(
    "setting_vc64VideoStandard",
    VC64_VIDEO_STANDARDS,
    init.vc64VideoStandard
  );
  const paletteSelect = makeSelect(
    "setting_vc64Palette",
    VC64_PALETTES,
    init.vc64Palette
  );

  gridVideo.append(
    makeField("VIC-II Revision & TV Standard", videoStandardSelect),
    makeField("Monitor Palette", paletteSelect)
  );
  secVideo.appendChild(gridVideo);

  const borderlessToggle = makeToggleRow(
    "setting_vc64Borderless",
    "Crop VIC-II borders (Borderless display)",
    init.vc64Borderless
  );
  secVideo.appendChild(borderlessToggle.row);
  emulatorPanel.appendChild(secVideo);

  const secAudio = document.createElement("section");
  secAudio.className = "ws-modal-section";
  secAudio.appendChild(makeSectionHeader("VirtualC64 Audio & SID"));

  const gridAudio = document.createElement("div");
  gridAudio.className = "ws-grid-3";

  const sidModelSelect = makeSelect(
    "setting_vc64SidModel",
    [
      { value: 6581, label: "MOS 6581 (Breadbin)" },
      { value: 8580, label: "MOS 8580 (C64C)" },
    ],
    init.vc64SidModel
  );
  const sidEngineSelect = makeSelect(
    "setting_vc64SidEngine",
    VC64_SID_ENGINES,
    init.vc64SidEngine
  );
  const secondSidSelect = makeSelect(
    "setting_vc64SecondSidAddress",
    VC64_SECOND_SID_ADDRESSES,
    init.vc64SecondSidAddress
  );

  gridAudio.append(
    makeField("Primary SID Model", sidModelSelect),
    makeField("ReSID Sampling", sidEngineSelect),
    makeField("Dual SID (2nd Chip)", secondSidSelect)
  );
  secAudio.appendChild(gridAudio);
  emulatorPanel.appendChild(secAudio);

  const secDriveExp = document.createElement("section");
  secDriveExp.className = "ws-modal-section";
  secDriveExp.appendChild(makeSectionHeader("VirtualC64 1541 Floppy, Warp & RAM Expansion"));

  const gridWarp = document.createElement("div");
  gridWarp.className = "ws-grid-2";

  const warpModeSelect = makeSelect(
    "setting_vc64WarpMode",
    [
      { value: 0, label: "Auto (Warp during 1541 disk loading)" },
      { value: 1, label: "Never (100% real-time speed)" },
      { value: 2, label: "Always (Maximum warp speed)" },
    ],
    init.vc64WarpMode
  );
  const runAheadSelect = makeSelect(
    "setting_vc64RunAhead",
    [
      { value: 0, label: "Disabled (0 frames)" },
      { value: 1, label: "1 frame" },
      { value: 2, label: "2 frames" },
      { value: 3, label: "3 frames" },
      { value: 4, label: "4 frames" },
      { value: 5, label: "5 frames" },
    ],
    init.vc64RunAhead
  );

  gridWarp.append(
    makeField("Warp Speed Mode", warpModeSelect),
    makeField("Input Run-Ahead", runAheadSelect)
  );
  secDriveExp.appendChild(gridWarp);

  const gridMem = document.createElement("div");
  gridMem.className = "ws-grid-2";

  const reuSelect = makeSelect(
    "setting_vc64ReuKb",
    VC64_REU_SIZES_KB,
    init.vc64ReuKb
  );
  const georamSelect = makeSelect(
    "setting_vc64GeoramKb",
    VC64_GEORAM_SIZES_KB,
    init.vc64GeoramKb
  );

  gridMem.append(
    makeField("REU (RAM Expansion Unit)", reuSelect),
    makeField("GeoRAM Cartridge", georamSelect)
  );
  secDriveExp.appendChild(gridMem);

  const drive9Toggle = makeToggleRow(
    "setting_vc64Drive9",
    "Connect second 1541 floppy drive (Drive 9)",
    init.vc64Drive9
  );
  secDriveExp.appendChild(drive9Toggle.row);
  emulatorPanel.appendChild(secDriveExp);

  // ════════════════════════════════════════════════════════════════
  // TAB 3: TOOLCHAIN & WORKSPACE
  // ════════════════════════════════════════════════════════════════
  const toolchainPanel = tabPanels.get("toolchain")!;

  const secWs = document.createElement("section");
  secWs.className = "ws-modal-section";
  secWs.appendChild(makeSectionHeader("Project Build Manifest (c64workspace.json)"));

  const wsBox = document.createElement("div");
  wsBox.className = "ws-suboptions ws-manifest-summary";

  const wsDesc = document.createElement("div");
  wsDesc.className = "ws-field-hint";
  const cfg = context.workspaceConfig;
  if (cfg) {
    const langInfo = WORKSPACE_LANGUAGES.find((l) => l.id === cfg.language);
    const toolInfo = WORKSPACE_TOOLCHAINS.find((t) => t.id === cfg.assembler);
    const parts = [
      `Workspace: ${context.workspaceName || cfg.name || "Active project"}`,
      `Language: ${langInfo?.label || cfg.language || "asm"}`,
      `Toolchain: ${toolInfo?.label || cfg.assembler || "64tass"}`,
      `Startup: ${cfg.main || "main"}`,
      `Exomizer: ${cfg.crunch?.enabled ? `ON (${cfg.crunch.mode.toUpperCase()})` : "OFF"}`,
      `1541 .d64: ${cfg.disk?.enabled ? `ON (${cfg.disk.tracks} tracks)` : "OFF"}`,
    ];
    wsDesc.textContent = parts.join(" · ");
  } else {
    wsDesc.textContent =
      "Per-project build parameters (compiler, assembler flags, symbols, Exomizer crunch, and 1541 .d64 disk layout) are stored in your workspace's c64workspace.json manifest.";
  }
  wsBox.appendChild(wsDesc);

  if (context.onOpenWorkspaceSettings) {
    const wsBtnRow = document.createElement("div");
    wsBtnRow.className = "ws-manifest-row";
    const openWsBtn = document.createElement("button");
    openWsBtn.type = "button";
    openWsBtn.id = "setting_openWorkspaceSettings";
    openWsBtn.className = "btn btn-default btn-sm";
    openWsBtn.textContent = context.workspaceReadOnly
      ? "View Workspace Settings (Read-only Example)…"
      : "Open Workspace Settings (c64workspace.json)…";
    openWsBtn.addEventListener("click", () => {
      onDismissModal?.();
      context.onOpenWorkspaceSettings?.();
    });
    wsBtnRow.appendChild(openWsBtn);
    wsBox.appendChild(wsBtnRow);
  }

  secWs.appendChild(wsBox);

  const showBuiltInExamplesToggle = makeToggleRow(
    "setting_showBuiltInExamples",
    "Show built-in Tutorials and Examples in the quick workspace selector",
    init.showBuiltInExamples,
    "When disabled, the header dropdown only lists your user workspaces (built-in examples remain accessible via Open Workspace…)."
  );
  secWs.appendChild(showBuiltInExamplesToggle.row);
  toolchainPanel.appendChild(secWs);

  const secTools = document.createElement("section");
  secTools.className = "ws-modal-section";
  secTools.appendChild(makeSectionHeader("Integrated C64 Compilers, Assemblers & Tools"));

  const toolsGrid = document.createElement("div");
  toolsGrid.className = "ws-filetype-grid";

  const toolSummaries: { title: string; badge: string; desc: string }[] = [
    {
      title: "6502 Assemblers",
      badge: "64tass · DASM · ACME · ca65 · XA",
      desc: "Cycle-counted listings, VICE .vs labels, .dbg symbols, and source-level breakpoints.",
    },
    {
      title: "C / C++ Compilers",
      badge: "cc65 · Oscar64 · SDCC · LLVM-MOS",
      desc: "Debug info, live zero-page/global variable inspection, and custom linker flags.",
    },
    {
      title: "High-Level Systems Languages",
      badge: "Wiz",
      desc: "Low-level 6502 systems programming with bank allocation and inline register control.",
    },
    {
      title: "Post-Build & Disk Pipeline",
      badge: "Exomizer · c1541 (.d64)",
      desc: "Self-extracting SFX/MEM crunching and multi-file Commodore 1541 floppy image generation.",
    },
  ];

  for (const item of toolSummaries) {
    const card = document.createElement("div");
    card.className = "ws-filetype-card ws-static-card";
    const top = document.createElement("div");
    top.className = "ws-filetype-top";
    const strong = document.createElement("strong");
    strong.textContent = item.title;
    const badge = document.createElement("span");
    badge.className = "ws-filetype-ext";
    badge.textContent = item.badge;
    top.append(strong, badge);
    const desc = document.createElement("div");
    desc.className = "ws-filetype-desc";
    desc.textContent = item.desc;
    card.append(top, desc);
    toolsGrid.appendChild(card);
  }
  secTools.appendChild(toolsGrid);

  const actionsRow = document.createElement("div");
  actionsRow.className = "ws-manifest-row";

  if (context.onOpenToolVersions) {
    const verBtn = document.createElement("button");
    verBtn.type = "button";
    verBtn.id = "setting_openToolVersions";
    verBtn.className = "btn btn-default btn-sm";
    verBtn.textContent = "Inspect Toolchain Versions…";
    verBtn.addEventListener("click", () => {
      onDismissModal?.();
      context.onOpenToolVersions?.();
    });
    actionsRow.appendChild(verBtn);
  }

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.id = "setting_resetDefaults";
  resetBtn.className = "btn btn-default btn-sm";
  resetBtn.textContent = "Reset IDE Settings to Defaults";
  actionsRow.appendChild(resetBtn);

  secTools.appendChild(actionsRow);
  toolchainPanel.appendChild(secTools);

  for (const panel of tabPanels.values()) {
    root.appendChild(panel);
  }
  selectTab(activeTab);

  const applyValuesToInputs = (s: EditorSettings) => {
    currentShowLineNumbers = s.showLineNumbers;
    currentShowAsmGutter = s.showAsmGutter;
    statusBarToggle.checkbox.checked = s.showStatusBar;
    showBuiltInExamplesToggle.checkbox.checked = s.showBuiltInExamples;
    tabSizeInput.value = String(s.tabSize);
    delaySelect.value = String(s.autoCompileDelayMs);
    tabsToSpacesToggle.checkbox.checked = s.tabsToSpaces;
    closeBracketsToggle.checkbox.checked = s.closeBrackets;
    highlightWhitespaceToggle.checkbox.checked = s.highlightWhitespace;
    highlightTrailingToggle.checkbox.checked = s.highlightTrailingWhitespace;
    highlightSpecialToggle.checkbox.checked = s.highlightSpecialChars;
    joyPortSelect.value = s.joystickPort;
    defaultPlatSelect.value = s.defaultPlatform;
    videoStandardSelect.value = s.vc64VideoStandard;
    paletteSelect.value = s.vc64Palette;
    borderlessToggle.checkbox.checked = s.vc64Borderless;
    sidModelSelect.value = String(s.vc64SidModel);
    sidEngineSelect.value = s.vc64SidEngine;
    secondSidSelect.value = String(s.vc64SecondSidAddress);
    warpModeSelect.value = String(s.vc64WarpMode);
    runAheadSelect.value = String(s.vc64RunAhead);
    reuSelect.value = String(s.vc64ReuKb);
    georamSelect.value = String(s.vc64GeoramKb);
    drive9Toggle.checkbox.checked = s.vc64Drive9;
  };

  resetBtn.addEventListener("click", () => {
    applyValuesToInputs(defaultSettings);
  });

  return {
    element: root,
    getActiveTab() {
      return activeTab;
    },
    selectTab,
    resetToDefaults() {
      applyValuesToInputs(defaultSettings);
    },
    readSettings(): EditorSettings {
      return sanitizeSettings({
        language: languageSelect.value === "it" ? "it" : "en", // [c64lp]
        tabSize: parseInt(tabSizeInput.value, 10) || defaultSettings.tabSize,
        tabsToSpaces: tabsToSpacesToggle.checkbox.checked,
        highlightSpecialChars: highlightSpecialToggle.checkbox.checked,
        highlightWhitespace: highlightWhitespaceToggle.checkbox.checked,
        highlightTrailingWhitespace: highlightTrailingToggle.checkbox.checked,
        closeBrackets: closeBracketsToggle.checkbox.checked,
        debugHighlightTags: false,
        showLineNumbers: currentShowLineNumbers,
        showAsmGutter: currentShowAsmGutter,
        showStatusBar: statusBarToggle.checkbox.checked,
        showBuiltInExamples: showBuiltInExamplesToggle.checkbox.checked,
        autoCompileDelayMs: parseInt(delaySelect.value, 10) || defaultSettings.autoCompileDelayMs,
        defaultPlatform: defaultPlatSelect.value === "c64.vc64" ? "c64.vc64" : "c64",
        joystickPort: joyPortSelect.value as JoystickPortSetting,
        vc64VideoStandard: videoStandardSelect.value,
        vc64Palette: paletteSelect.value,
        vc64Borderless: borderlessToggle.checkbox.checked,
        vc64SidModel: Number(sidModelSelect.value) === 8580 ? 8580 : 6581,
        vc64SidEngine: sidEngineSelect.value,
        vc64SecondSidAddress: parseInt(secondSidSelect.value, 10) || 0,
        vc64WarpMode: (parseInt(warpModeSelect.value, 10) || 0) as 0 | 1 | 2,
        vc64Drive9: drive9Toggle.checkbox.checked,
        vc64ReuKb: parseInt(reuSelect.value, 10) || 0,
        vc64GeoramKb: parseInt(georamSelect.value, 10) || 0,
        vc64RunAhead: parseInt(runAheadSelect.value, 10) || 0,
      });
    },
  };
}

export function openSettings(context: SettingsModalContext = {}) {
  const settings = loadSettings();
  let dialog: JQuery | undefined;
  const form = createSettingsForm(settings, context, () => {
    dialog?.modal("hide");
  });
  dialog = bootbox.dialog({
    onEscape: true,
    size: "large",
    title: "Settings",
    message: form.element,
    buttons: {
      cancel: {
        label: "Cancel",
        className: "btn-default",
      },
      ok: {
        label: "Save Settings",
        className: "btn-primary",
        callback: () => {
          const updated = form.readSettings();
          saveSettings(updated);
          applySettingsToAll(updated);
        },
      },
    },
  } as any);
  dialog.attr({ "aria-hidden": "false", "aria-label": "Settings" });
}
