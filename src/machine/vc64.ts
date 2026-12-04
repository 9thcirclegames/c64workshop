import {
  DebugSymbols,
  DisasmLine,
  Platform,
  Preset,
  getOpcodeMetadata_6502,
  getToolForFilename_6502,
  inspectSymbol,
} from "../common/baseplatform";
import { disassemble6502 } from "../common/cpu/disasm6502";
import {
  formatSourceVariableLine,
  globalVariableTree,
  globalVariablesOf,
  readSourceByte,
  writableGlobalVariablesOf,
} from "../common/sourcevars";
import { FileData, Segment } from "../common/workertypes";
import { arrayCompare } from "../common/util";
import { ensureValidPrg } from "../common/pipeline/artifacts";

export interface VC64RuntimeConfig {
  videoStandard: string;
  palette: string;
  borderless: boolean;
  sidModel: 6581 | 8580;
  sidEngine: string;
  secondSidAddress: number;
  warpMode: 0 | 1 | 2;
  drive9: boolean;
  reuKb: number;
  georamKb: number;
  runAhead: number;
  joystickPort: "auto" | "1" | "2" | "both";
}

export interface VC64IframeHost {
  isReady(): boolean;
  whenReady(): Promise<void>;
  loadBIOS(bytes: Uint8Array): boolean;
  load1541ROM(bytes: Uint8Array): boolean;
  has1541ROM(): boolean;
  loadProgram(
    prgBytes: Uint8Array,
    d64Bytes?: Uint8Array | null,
    filename?: string
  ): Promise<{ mode: "d64" | "prg"; fallbackReason?: string }>;
  pause(): void;
  resume(): void;
  reset(): void;
  focus?(): void;
  isRunning(): boolean;
  setMuted(muted: boolean): void;
  applyConfig?(cfg: Partial<VC64RuntimeConfig>): VC64RuntimeConfig;
  getConfig?(): VC64RuntimeConfig;
  readAddress(addr: number): number;
  writeAddress(addr: number, val: number): void;
  handleKeyEvent(e: KeyboardEvent, isDown: boolean): void;
  getDebugTree(): Record<string, any>;
  // [c64lp] debug-inspection surface (res/vc64/runner.html): CPU cycle counter,
  // raster position derived from it, full machine snapshots, sprite positions
  getCpuCycles?(): number;
  getRasterPos?(): { frame: number; line: number; cycle: number } | null;
  takeSnapshot?(): Uint8Array | null;
  loadSnapshot?(bytes: Uint8Array): boolean;
  getSpriteInfo?(): number[] | null;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

export function extractPrgEntryPoint(rom: Uint8Array | null | undefined, explicitOrigin?: number): number {
  if (!rom || rom.byteLength < 2) return explicitOrigin != null ? explicitOrigin & 0xffff : 0x0801;
  const loadAddr = rom[0] | (rom[1] << 8);
  if (loadAddr === 0x0801 && rom.byteLength > 7 && rom[6] === 0x9e) {
    let sysAddr = 0;
    for (let i = 0; i < 6 && 7 + i < rom.byteLength; i++) {
      const ch = rom[7 + i];
      if (ch === 0x20 && sysAddr === 0) continue;
      if (ch < 0x30 || ch > 0x39) break;
      sysAddr = sysAddr * 10 + (ch - 0x30);
    }
    if (sysAddr > 0 && sysAddr <= 0xffff) return sysAddr;
  }
  return explicitOrigin != null ? explicitOrigin & 0xffff : loadAddr;
}

export abstract class BaseC64VirtualC64Platform implements Platform {
  mainElement: HTMLElement;
  options: any;
  debugSymbols: DebugSymbols;
  internalFiles: { [path: string]: FileData } = {};

  private wrap: HTMLDivElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private running = false;
  private muted = false;
  private focused = false;
  private audioUnlocked = false;
  private focusListeners = new Set<(focused: boolean) => void>();
  private detachIframeListeners: (() => void) | null = null;
  private originPC = 0x0801;
  private lastPrgBytes: Uint8Array | null = null;
  private lastD64Bytes: Uint8Array | null = null;
  private lastD64Name: string | null = null;
  private rom1541Bytes: Uint8Array | null = null;
  private rom1541Probe: Promise<Uint8Array | null> | null = null;
  private fallbackNotifiedForDisk: string | null = null;
  private runtimeConfig: Partial<VC64RuntimeConfig> = {};

  onFallbackNotice?: (message: string) => void;

  abstract getPresets(): Preset[];
  abstract getMemoryMap(): { [type: string]: Segment[] };

  constructor(mainElement: HTMLElement, options?: any) {
    this.mainElement = mainElement;
    this.options = options || {};
    if (this.options.joyport) {
      const jp = String(this.options.joyport).toLowerCase();
      if (jp === "1" || jp === "2" || jp === "both" || jp === "auto") {
        this.runtimeConfig.joystickPort = jp;
      }
    }
  }

  applyRuntimeConfig(cfg: Partial<VC64RuntimeConfig>): void {
    const next = { ...cfg };
    if (this.options?.joyport) {
      const jp = String(this.options.joyport).toLowerCase();
      if (jp === "1" || jp === "2" || jp === "both" || jp === "auto") {
        next.joystickPort = jp;
      }
    }
    this.runtimeConfig = { ...this.runtimeConfig, ...next };
    const host = this.getHost();
    if (host && typeof host.applyConfig === "function") {
      host.applyConfig(this.runtimeConfig);
    }
  }

  getRuntimeConfig(): Partial<VC64RuntimeConfig> {
    return { ...this.runtimeConfig };
  }

  getPlatformName(): string {
    return "Commodore 64 (VirtualC64)";
  }

  getToolForFilename = getToolForFilename_6502;
  getOpcodeMetadata = getOpcodeMetadata_6502;

  getDefaultExtensions(): string[] {
    return [".c", ".sdcc", ".cpp", ".o64", ".tass", ".acme", ".xa", ".ca65", ".dasm", ".wiz"];
  }

  showHelp(): string {
    return "https://8bitworkshop.com/docs/platforms/c64/";
  }

  getROMExtension(rom: FileData): string {
    if (rom instanceof Uint8Array && rom[0] === 0x01 && rom[1] === 0x08) return ".prg";
    return ".bin";
  }

  private getHost(): VC64IframeHost | null {
    try {
      const win = this.iframe?.contentWindow as (Window & { vc64Host?: VC64IframeHost }) | null;
      return win?.vc64Host || null;
    } catch {
      return null;
    }
  }

  private async waitForHost(timeoutMs = 10000): Promise<VC64IframeHost | null> {
    if (!this.iframe || typeof window === "undefined") return null;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const host = this.getHost();
      if (host) {
        const remaining = Math.max(1, timeoutMs - (Date.now() - start));
        let timer: ReturnType<typeof setTimeout>;
        try {
          await Promise.race([
            host.whenReady(),
            new Promise<void>((_, reject) => {
              timer = setTimeout(() => reject(new Error("VirtualC64 initialization timed out")), remaining);
            }),
          ]);
          return host;
        } finally {
          clearTimeout(timer);
        }
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error("VirtualC64 runtime could not be loaded");
  }

  private async probeServer1541Rom(): Promise<Uint8Array | null> {
    if (this.rom1541Bytes) return this.rom1541Bytes;
    if (typeof fetch !== "function") return null;
    if (!this.rom1541Probe) {
      this.rom1541Probe = (async () => {
        try {
          const resp = await fetch("/tools/c1541/rom", { credentials: "same-origin" });
          if (!resp.ok) return null;
          const json = await resp.json();
          if (json && json.ok && typeof json.dataBase64 === "string" && json.dataBase64.length > 0) {
            return decodeBase64Bytes(json.dataBase64);
          }
        } catch {
          return null;
        }
        return null;
      })();
    }
    const probe = this.rom1541Probe;
    const rom = await probe;
    if (!rom && this.rom1541Probe === probe) this.rom1541Probe = null;
    if (!this.rom1541Bytes && rom) {
      this.rom1541Bytes = rom;
    }
    return this.rom1541Bytes;
  }

  private setFocused(next: boolean, unlockedAudio = false): void {
    const audioChanged = unlockedAudio && !this.audioUnlocked;
    if (audioChanged) this.audioUnlocked = true;
    this.wrap?.classList.toggle("is-focused", next);
    if (this.focused === next && !audioChanged) return;
    this.focused = next;
    for (const listener of this.focusListeners) {
      listener(next);
    }
  }

  private bindIframeWindowEvents(): void {
    this.detachIframeListeners?.();
    this.detachIframeListeners = null;
    const win = this.iframe?.contentWindow;
    if (!win || typeof win.addEventListener !== "function") return;
    const onFocus = () => this.setFocused(true);
    const onBlur = () => this.setFocused(false);
    const onGesture = () => this.setFocused(true, true);
    win.addEventListener("focus", onFocus);
    win.addEventListener("blur", onBlur);
    win.addEventListener("pointerdown", onGesture);
    win.addEventListener("keydown", onGesture);
    this.detachIframeListeners = () => {
      win.removeEventListener("focus", onFocus);
      win.removeEventListener("blur", onBlur);
      win.removeEventListener("pointerdown", onGesture);
      win.removeEventListener("keydown", onGesture);
    };
  }

  onFocusChange(listener: (focused: boolean) => void): () => void {
    this.focusListeners.add(listener);
    return () => {
      this.focusListeners.delete(listener);
    };
  }

  isFocused(): boolean {
    return this.focused;
  }

  isAudioBlocked(): boolean {
    return !this.audioUnlocked;
  }

  focus(): void {
    const host = this.getHost();
    if (host && typeof host.focus === "function") {
      host.focus();
    } else {
      this.iframe?.contentWindow?.focus();
      this.iframe?.focus();
    }
    this.setFocused(true, true);
  }

  async start(): Promise<void> {
    if (!this.mainElement || typeof document === "undefined") {
      throw new Error("VirtualC64 requires a browser display");
    }
    this.detachIframeListeners?.();
    this.detachIframeListeners = null;
    this.focused = false;
    const doc = this.mainElement.ownerDocument || document;
    this.mainElement.replaceChildren();

    const wrap = doc.createElement("div");
    wrap.className = "emuvideo emulator-video-wrap vc64-iframe-wrap";
    wrap.tabIndex = -1;
    wrap.style.aspectRatio = "392 / 272";
    wrap.style.position = "relative";
    wrap.addEventListener("pointerdown", () => this.focus());
    wrap.addEventListener("keydown", (e) => {
      if (e.target === wrap) this.getHost()?.handleKeyEvent(e, true);
    });
    wrap.addEventListener("keyup", (e) => {
      if (e.target === wrap) this.getHost()?.handleKeyEvent(e, false);
    });

    const iframe = doc.createElement("iframe");
    iframe.className = "vc64-iframe";
    iframe.src = "res/vc64/runner.html";
    iframe.title = "Commodore 64 (VirtualC64)";
    iframe.setAttribute("allow", "autoplay");
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.border = "0";
    iframe.style.display = "block";
    iframe.style.background = "#000";
    iframe.addEventListener("focus", () => {
      this.getHost()?.focus?.();
      this.setFocused(true);
    });
    iframe.addEventListener("load", () => this.bindIframeWindowEvents());

    wrap.appendChild(iframe);
    this.mainElement.appendChild(wrap);
    this.wrap = wrap;
    this.iframe = iframe;
    this.running = true;

    void this.probeServer1541Rom();
    const host = await this.waitForHost();
    if (!host) throw new Error("VirtualC64 runtime could not be loaded");
    this.bindIframeWindowEvents();
    if (typeof host.applyConfig === "function" && Object.keys(this.runtimeConfig).length > 0) {
      host.applyConfig(this.runtimeConfig);
    }
    host.setMuted(this.muted);
    if (!this.running) host.pause();
  }

  setDiskImage(d64Bytes: Uint8Array | null, filename?: string): boolean {
    const next = d64Bytes && d64Bytes.byteLength > 0 ? d64Bytes : null;
    const changed = !arrayCompare(this.lastD64Bytes, next);
    this.lastD64Bytes = next;
    this.lastD64Name = filename || null;
    return changed;
  }

  loadBIOS(title: string, data: Uint8Array): void {
    if (!data || !(data instanceof Uint8Array)) return;
    if (
      title.toLowerCase().includes("1541") ||
      data.byteLength === 0x4000 ||
      data.byteLength === 0x6000 ||
      data.byteLength === 0x8000
    ) {
      this.rom1541Bytes = data;
      this.getHost()?.load1541ROM(data);
      return;
    }
    this.getHost()?.loadBIOS(data);
  }

  async loadROM(title: string, rom: any, origin?: number): Promise<void> {
    const raw = rom instanceof Uint8Array ? rom : new Uint8Array(rom || []);
    const prgBytes = ensureValidPrg(raw, origin);
    this.lastPrgBytes = prgBytes;
    this.originPC = extractPrgEntryPoint(prgBytes, origin);

    const host = await this.waitForHost();
    if (!host) throw new Error("VirtualC64 requires a browser display");

    if (typeof host.applyConfig === "function" && Object.keys(this.runtimeConfig).length > 0) {
      host.applyConfig(this.runtimeConfig);
    }
    host.setMuted(this.muted);
    if (!host.has1541ROM()) {
      const serverRom = await this.probeServer1541Rom();
      if (serverRom) {
        host.load1541ROM(serverRom);
      }
    }

    const res = await host.loadProgram(
      prgBytes,
      this.lastD64Bytes,
      this.lastD64Name || (title ? `${title}.d64` : "disk.d64")
    );
    this.running = host.isRunning();

    // [c64lp] "mount_failed" = the D64 could not be mounted, PRG booted directly
    if ((res?.fallbackReason === "missing_1541_rom" || res?.fallbackReason === "mount_failed") && this.onFallbackNotice) {
      const diskKey = this.lastD64Name || title || "disk.d64";
      if (this.fallbackNotifiedForDisk !== diskKey) {
        this.fallbackNotifiedForDisk = diskKey;
        this.onFallbackNotice(
          "VirtualC64: ROM drive 1541 non rilevata; avvio diretto del file .prg compilato (aggiungi 1541.rom o installa le ROM VICE per montare il disco .d64 su drive 8)."
        );
      }
    }
  }

  reset(): void {
    const host = this.getHost();
    if (host) {
      if (this.lastPrgBytes) {
        void host.loadProgram(this.lastPrgBytes, this.lastD64Bytes, this.lastD64Name || "disk.d64")
          .catch(error => this.onFallbackNotice?.(`VirtualC64: ${error.message || String(error)}`));
      } else {
        host.reset();
      }
      this.running = true;
    }
  }

  pause(): void {
    this.running = false;
    this.getHost()?.pause();
  }

  resume(): void {
    this.running = true;
    this.getHost()?.resume();
  }

  isRunning(): boolean {
    const host = this.getHost();
    return host ? host.isRunning() : this.running;
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this.getHost()?.setMuted(this.muted);
  }

  readAddress(addr: number): number {
    const a = addr & 0xffff;
    const host = this.getHost();
    if (host && host.isReady()) {
      return host.readAddress(a) & 0xff;
    }
    return 0;
  }

  // [c64lp] debug-inspection passthroughs to the iframe host (runner.html)

  getCpuCycles(): number {
    const host = this.getHost();
    return host?.getCpuCycles ? host.getCpuCycles() : 0;
  }

  getRasterPos(): { frame: number; line: number; cycle: number } | null {
    const host = this.getHost();
    return host?.getRasterPos ? host.getRasterPos() : null;
  }

  takeSnapshotBytes(): Uint8Array | null {
    const host = this.getHost();
    return host?.takeSnapshot && host.isReady() ? host.takeSnapshot() : null;
  }

  loadSnapshotBytes(bytes: Uint8Array): boolean {
    const host = this.getHost();
    return host?.loadSnapshot ? host.loadSnapshot(bytes) : false;
  }

  getSpriteInfo(): number[] | null {
    const host = this.getHost();
    return host?.getSpriteInfo ? host.getSpriteInfo() : null;
  }

  getOriginPC(): number {
    return this.originPC & 0xffff;
  }

  disassemble(pc: number, read: (addr: number) => number): DisasmLine {
    return disassemble6502(pc & 0xffff, read(pc), read((pc + 1) & 0xffff), read((pc + 2) & 0xffff));
  }

  inspect(sym: string): string {
    const g = globalVariablesOf(this.debugSymbols?.debuginfo).find((v) => v.name === sym);
    if (g) return formatSourceVariableLine(g, (a) => readSourceByte(this, a));
    return inspectSymbol(this, sym);
  }

  getDebugTree(): {} {
    const host = this.getHost();
    const tree: Record<string, any> = host ? host.getDebugTree() : { Runtime: "VirtualC64Web (WASM)", Status: "Loading" };
    if (writableGlobalVariablesOf(this.debugSymbols?.debuginfo).length) {
      tree.Globals = { $$: () => globalVariableTree(writableGlobalVariablesOf(this.debugSymbols?.debuginfo), (a) => readSourceByte(this, a)) || {} };
    }
    if (this.debugSymbols?.debuginfo) {
      const info: Record<string, any> = { ...this.debugSymbols.debuginfo };
      delete info["sourceVariables"];
      delete info["globalVariables"];
      if (Object.keys(info).length) tree.debuginfo = info;
    }
    return tree;
  }

  readFile(path: string): FileData {
    return this.internalFiles[path];
  }

  writeFile(path: string, data: FileData): boolean {
    this.internalFiles[path] = data;
    return true;
  }
}
