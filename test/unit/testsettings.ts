import assert from "assert";
import { describe, it } from "mocha";
import { EditorView } from "@codemirror/view";
import {
  applySettingsToAll,
  asmGutterExtensions,
  createSettingsForm,
  defaultSettings,
  LEGACY_SETTINGS_KEY,
  loadSettings,
  registerEditor,
  saveSettings,
  SETTINGS_KEY,
  settingsExtensions,
  toggleAsmGutterSetting,
  toggleLineNumbersSetting,
  toVC64RuntimeConfig,
  unregisterEditor,
} from "../../src/ide/settings";
import { parseACMEReportFile } from "../../src/worker/tools/acme";
import { bytes, clock, formatClockCyclesLabel, offset } from "../../src/ide/views/gutter";

const { JSDOM } = require("jsdom");

function withDomAndStorage(fn: (win: any, doc: Document, storage: Map<string, string>) => void) {
  const dom = new JSDOM("<!doctype html><html><body><div id='host'></div></body></html>", {
    url: "http://localhost/",
  });
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };

  const prevDoc = (globalThis as any).document;
  const prevWin = (globalThis as any).window;
  const prevStorage = (globalThis as any).localStorage;
  const prevMutationObserver = (globalThis as any).MutationObserver;
  const prevResizeObserver = (globalThis as any).ResizeObserver;
  const prevIntersectionObserver = (globalThis as any).IntersectionObserver;
  const prevRaf = (globalThis as any).requestAnimationFrame;
  const prevCaf = (globalThis as any).cancelAnimationFrame;
  // CodeMirror's DOMObserver constructs these unguarded-ish and calls
  // disconnect() on destroy; under mocha --parallel the worker may or may not
  // have workerlib's full mock loaded, so install complete no-ops here.
  class NoopObserver { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  (globalThis as any).ResizeObserver = NoopObserver;
  (globalThis as any).IntersectionObserver = NoopObserver;
  const raf = dom.window.requestAnimationFrame || ((cb: any) => setTimeout(cb, 0));
  const caf = dom.window.cancelAnimationFrame || ((id: any) => clearTimeout(id));
  dom.window.requestAnimationFrame = raf;
  dom.window.cancelAnimationFrame = caf;
  (globalThis as any).document = dom.window.document;
  (globalThis as any).window = dom.window;
  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).MutationObserver = dom.window.MutationObserver;
  (globalThis as any).requestAnimationFrame = raf;
  (globalThis as any).cancelAnimationFrame = caf;
  try {
    fn(dom.window, dom.window.document, store);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).localStorage = prevStorage;
    (globalThis as any).MutationObserver = prevMutationObserver;
    (globalThis as any).ResizeObserver = prevResizeObserver;
    (globalThis as any).IntersectionObserver = prevIntersectionObserver;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCaf;
    dom.window.close();
  }
}

describe("IDE settings, gutter toggles, and clock cycle badge", () => {
  it("formats CPU clock cycle labels with 'c' suffix and renders .gutter-clock-badge", () => {
    assert.strictEqual(formatClockCyclesLabel("2"), "2c");
    assert.strictEqual(formatClockCyclesLabel("4/5"), "4/5c");
    assert.strictEqual(formatClockCyclesLabel("3c"), "3c");
    assert.strictEqual(formatClockCyclesLabel(""), "");
  });

  it("migrates legacy 8bitworkshop/editorSettings and persists to c64workshop/settings", () => {
    withDomAndStorage((_win, _doc, store) => {
      store.set(
        LEGACY_SETTINGS_KEY,
        JSON.stringify({
          tabSize: 4,
          showLineNumbers: true,
        })
      );

      const loaded = loadSettings();
      assert.strictEqual(loaded.tabSize, 4);
      assert.strictEqual(loaded.showLineNumbers, true);
      assert.strictEqual(loaded.showAsmGutter, true);
      assert.strictEqual(loaded.vc64VideoStandard, "PAL 50Hz 6569 R3");

      saveSettings({
        ...loaded,
        showAsmGutter: false,
        vc64SidModel: 8580,
        vc64Palette: "amber",
      });

      assert.strictEqual(store.has(SETTINGS_KEY), true);
      const reloaded = loadSettings();
      assert.strictEqual(reloaded.showAsmGutter, false);
      assert.strictEqual(reloaded.vc64SidModel, 8580);
      assert.strictEqual(reloaded.vc64Palette, "amber");

      const rt = toVC64RuntimeConfig(reloaded);
      assert.strictEqual(rt.sidModel, 8580);
      assert.strictEqual(rt.palette, "amber");
    });
  });

  it("toggles line numbers and compiled assembly/clock gutters live on registered CodeMirror editors", () => {
    withDomAndStorage((_win, doc) => {
      saveSettings({ ...defaultSettings, showLineNumbers: false, showAsmGutter: true });
      const initial = loadSettings();
      const opts = {
        isAsm: true,
        minimalGutters: false,
        asmGutter: [offset.gutter, bytes.gutter, clock.gutter],
      };
      const host = doc.getElementById("host")!;

      const view = new EditorView({
        parent: host,
        doc: "  lda #$00\n  sta $d020\n",
        extensions: [
          ...settingsExtensions(initial, opts),
          offset.field,
          bytes.field,
          clock.field,
          ...asmGutterExtensions(initial, opts),
        ],
      });
      registerEditor(view, opts);

      try {
        view.dispatch({
          effects: [
            offset.set.of(new Map([[1, "080d"], [2, "080f"]])),
            bytes.set.of(new Map([[1, "A9 00"], [2, "8D 20 D0"]])),
            clock.set.of(new Map([[1, "2"], [2, "4"]])),
          ],
        });

        // Initially: showAsmGutter is ON, showLineNumbers is OFF
        assert.strictEqual(host.querySelectorAll(".cm-lineNumbers").length, 0);
        assert.strictEqual(host.querySelectorAll(".gutter-offset").length, 1);
        assert.strictEqual(host.querySelectorAll(".gutter-bytes").length, 1);
        assert.strictEqual(host.querySelectorAll(".gutter-clock").length, 1);
        const badges = Array.from(host.querySelectorAll(".gutter-clock-badge")).map((el) => el.textContent);
        assert.ok(badges.includes("2c"));
        assert.ok(badges.includes("4c"));

        // Toggle line numbers ON
        const afterLineToggle = toggleLineNumbersSetting();
        assert.strictEqual(afterLineToggle.showLineNumbers, true);
        assert.strictEqual(host.querySelectorAll(".cm-lineNumbers").length, 1);

        // Toggle assembly/cycles gutter OFF
        const afterAsmOff = toggleAsmGutterSetting();
        assert.strictEqual(afterAsmOff.showAsmGutter, false);
        assert.strictEqual(host.querySelectorAll(".gutter-offset").length, 0);
        assert.strictEqual(host.querySelectorAll(".gutter-bytes").length, 0);
        assert.strictEqual(host.querySelectorAll(".gutter-clock").length, 0);

        // Toggle assembly/cycles gutter back ON — existing compiled markers must reappear without re-dispatching
        const afterAsmOn = toggleAsmGutterSetting();
        assert.strictEqual(afterAsmOn.showAsmGutter, true);
        assert.strictEqual(host.querySelectorAll(".gutter-offset").length, 1);
        assert.strictEqual(host.querySelectorAll(".gutter-bytes").length, 1);
        assert.strictEqual(host.querySelectorAll(".gutter-clock").length, 1);
        const badgesRestored = Array.from(host.querySelectorAll(".gutter-clock-badge")).map((el) => el.textContent);
        assert.ok(badgesRestored.includes("2c"));
      } finally {
        unregisterEditor(view);
        view.destroy();
      }
    });
  });

  it("renders the 3-tab Settings form, switches tabs, edits VirtualC64 options, and resets to defaults", () => {
    withDomAndStorage(() => {
      let openedWsSettings = 0;
      let openedToolVersions = 0;
      const form = createSettingsForm(defaultSettings, {
        workspaceName: "Demo Project",
        workspaceConfig: {
          name: "Demo Project",
          language: "asm",
          assembler: "64tass",
          main: "main.tass",
          flags: [],
          defines: [],
          crunch: { enabled: true, mode: "sfx" },
          disk: { enabled: true, name: "DEMO", id: "64", tracks: 35, files: [] },
          output: { dir: "build", prg: true, dbg: true, vs: true, d64: true },
        },
        onOpenWorkspaceSettings: () => {
          openedWsSettings++;
        },
        onOpenToolVersions: () => {
          openedToolVersions++;
        },
      });

      assert.strictEqual(form.getActiveTab(), "editor");
      const editorPanel = form.element.querySelector<HTMLElement>('#settings-panel-editor')!;
      const emuPanel = form.element.querySelector<HTMLElement>('#settings-panel-emulator')!;
      const toolPanel = form.element.querySelector<HTMLElement>('#settings-panel-toolchain')!;
      assert.strictEqual(editorPanel.hidden, false);
      assert.strictEqual(emuPanel.hidden, true);
      assert.strictEqual(toolPanel.hidden, true);

      // Switch to Emulator & VirtualC64 tab
      form.selectTab("emulator");
      assert.strictEqual(form.getActiveTab(), "emulator");
      assert.strictEqual(editorPanel.hidden, true);
      assert.strictEqual(emuPanel.hidden, false);

      // Ensure duplicate gutter checkboxes are not in the Settings modal (they live in the Tools bar)
      assert.strictEqual(form.element.querySelector("#setting_showLineNumbers"), null);
      assert.strictEqual(form.element.querySelector("#setting_showAsmGutter"), null);

      // Edit settings across tabs
      form.element.querySelector<HTMLInputElement>("#setting_tabSize")!.value = "4";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64VideoStandard")!.value = "NTSC 60Hz 6567";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64Palette")!.value = "green";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64SidModel")!.value = "8580";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64SidEngine")!.value = "ReSID resample";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64SecondSidAddress")!.value = String(0xd420);
      form.element.querySelector<HTMLSelectElement>("#setting_joystickPort")!.value = "1";
      form.element.querySelector<HTMLSelectElement>("#setting_vc64ReuKb")!.value = "512";

      const read = form.readSettings();
      assert.strictEqual(read.tabSize, 4);
      assert.strictEqual(read.vc64VideoStandard, "NTSC 60Hz 6567");
      assert.strictEqual(read.vc64Palette, "green");
      assert.strictEqual(read.vc64SidModel, 8580);
      assert.strictEqual(read.vc64SidEngine, "ReSID resample");
      assert.strictEqual(read.vc64SecondSidAddress, 0xd420);
      assert.strictEqual(read.joystickPort, "1");
      assert.strictEqual(read.vc64ReuKb, 512);

      // Switch to Toolchain & Workspace tab and test built-in examples toggle & buttons
      form.selectTab("toolchain");
      assert.strictEqual(toolPanel.hidden, false);
      const builtInToggle = form.element.querySelector<HTMLInputElement>("#setting_showBuiltInExamples")!;
      assert.ok(builtInToggle);
      assert.strictEqual(builtInToggle.checked, true);
      builtInToggle.checked = false;
      assert.strictEqual(form.readSettings().showBuiltInExamples, false);

      form.element.querySelector<HTMLButtonElement>("#setting_openWorkspaceSettings")!.click();
      form.element.querySelector<HTMLButtonElement>("#setting_openToolVersions")!.click();
      assert.strictEqual(openedWsSettings, 1);
      assert.strictEqual(openedToolVersions, 1);

      // Reset to defaults
      form.element.querySelector<HTMLButtonElement>("#setting_resetDefaults")!.click();
      const afterReset = form.readSettings();
      assert.deepStrictEqual(afterReset, defaultSettings);
    });
  });

  it("formats ACME report hex bytes with spaces and marks instruction lines as code", () => {
    const report = [
      "; ******** Source: hello.acme",
      "    9  8025 78                 \tsei\t\t; turn off interrupts",
      "   10  8026 a000               \tldy #0",
      "   12  8028 b95880             \tlda Message,y\t; load message byte",
      "   41  8058 08050c0c0f20170f...\t!scr \"HELLO WORLD\", 0",
    ].join("\n");
    const listings = parseACMEReportFile(report);
    const lines = listings["hello.acme"]?.lines || [];
    assert.strictEqual(lines.length, 4);
    assert.deepStrictEqual(
      lines.map((l) => ({ line: l.line, offset: l.offset, insns: l.insns, iscode: l.iscode })),
      [
        { line: 9, offset: 0x8025, insns: "78", iscode: true },
        { line: 10, offset: 0x8026, insns: "a0 00", iscode: true },
        { line: 12, offset: 0x8028, insns: "b9 58 80", iscode: true },
        { line: 41, offset: 0x8058, insns: "08 05 0c 0c 0f 20 17 0f...", iscode: false },
      ]
    );
  });
});
