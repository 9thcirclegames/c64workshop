// [c64lp] SpritePad (.spd) viewer: opened instead of the hex dump for .spd
// project files. Shows every sprite rendered with the shared 2B.3 decoder
// (hires/multicolor, common + per-sprite colors), the header info,
// animations, and export actions (.bin / assembler source / save into the
// project with a //#resource line).

import { saveAs } from "file-saver";
import { parseSpd, SpdInfo, validateSpd } from "../../common/contract";
import { C64_COLOR_PALETTE } from "../../common/c64reference";
import { hex } from "../../common/util";
import { AsmSyntax, exportSpdAsm, exportSpdBin, spdLabelFromFilename, spriteToPixels, SPRITE_H, SPRITE_W } from "../../../c64lp/spd";
import { current_project, projectWindows, refreshWindowList } from "../ui";
import { ProjectView } from "./baseviews";

const SCALE = 4;

function newDiv(parent: HTMLElement | null, cls?: string, text?: string): HTMLElement {
  const div = document.createElement("div");
  if (parent) parent.appendChild(div);
  if (cls) div.className = cls;
  if (text !== undefined) div.textContent = text;
  return div;
}

function swatch(color: number): HTMLElement {
  const el = document.createElement("span");
  el.className = "spdview-swatch";
  el.style.background = C64_COLOR_PALETTE[color & 15]?.rgbHex || "#000";
  el.textContent = `$${hex(color & 15, 2)} ${C64_COLOR_PALETTE[color & 15]?.name || ""}`;
  el.title = `Color ${color & 15} — ${C64_COLOR_PALETTE[color & 15]?.name}`;
  return el;
}

/** Blit 24x21 0xRRGGBBAA pixels onto a canvas. */
function blitSprite(canvas: HTMLCanvasElement, px: Uint32Array): void {
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(SPRITE_W, SPRITE_H);
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    img.data[i * 4 + 0] = (c >> 16) & 0xff;
    img.data[i * 4 + 1] = (c >> 8) & 0xff;
    img.data[i * 4 + 2] = c & 0xff;
    img.data[i * 4 + 3] = c >>> 24;
  }
  ctx.putImageData(img, 0, 0);
}

export class SpdView implements ProjectView {
  spd: SpdInfo | null = null;
  error: string | null = null;
  private root: HTMLElement | null = null;

  constructor(public path: string, private data: Uint8Array) {}

  setData(data: Uint8Array) {
    this.data = data;
    this.render();
  }

  refresh(_moveCursor: boolean): void { this.render(); }
  tick(): void {}

  createDiv(parent: HTMLElement): HTMLElement {
    this.root = newDiv(parent, "spdview");
    this.render();
    return this.root;
  }

  private render(): void {
    if (!this.root) return;
    const res = validateSpd(this.data);
    this.root.replaceChildren();
    if ("value" in res) {
      this.spd = res.value;
    } else {
      this.spd = null;
      this.root.appendChild(newDiv(null, "spdview-error", `Not a valid SpritePad file: ${res.error}`));
      return;
    }
    const spd = this.spd;

    // ---- header
    const head = newDiv(null, "spdview-head");
    head.appendChild(newDiv(null, "spdview-title", `${this.path} — SpritePad ${spd.format === "spd-legacy" ? "legacy (free)" : "v" + spd.version}`));
    const info = newDiv(null, "spdview-info",
      `${spd.spriteCount} sprite(s)` +
      (spd.tileCount ? `, ${spd.tileCount} tile(s) ${spd.tileWidth}x${spd.tileHeight}` : "") +
      (spd.animationCount ? `, ${spd.animationCount} animation(s)` : ""));
    head.appendChild(info);
    const colors = newDiv(null, "spdview-colors");
    colors.appendChild(newDiv(null, "spdview-colors-label", "Common colors:"));
    colors.appendChild(swatch(spd.backgroundColor));
    colors.appendChild(swatch(spd.multicolor1));
    colors.appendChild(swatch(spd.multicolor2));
    head.appendChild(colors);
    this.root.appendChild(head);

    // ---- export toolbar
    const bar = newDiv(null, "spdview-toolbar");
    const base = this.path.split("/").pop()!.replace(/\.[^.]*$/, "");

    const binBtn = document.createElement("button");
    binBtn.className = "btn c64lp-btn";
    binBtn.textContent = "Export .bin";
    binBtn.title = "Download the raw 63-byte sprite data blocks";
    binBtn.onclick = () => saveAs(new Blob([exportSpdBin(spd) as BlobPart], { type: "application/octet-stream" }), base + ".bin");
    bar.appendChild(binBtn);

    const syntaxSel = document.createElement("select");
    syntaxSel.className = "c64lp-input";
    const syntaxes: [AsmSyntax, string, string][] = [
      ["64tass", "64tass (.asm)", ".asm"],
      ["ca65", "ca65 (.s)", ".s"],
      ["dasm", "DASM (.s)", ".s"],
      ["acme", "ACME (.asm)", ".asm"],
      ["xa", "XA (.s)", ".s"],
      ["cc65", "CC65/SDCC (.c)", ".c"],
    ];
    for (const [id, label] of syntaxes) {
      const o = document.createElement("option");
      o.value = id; o.textContent = label;
      syntaxSel.appendChild(o);
    }
    bar.appendChild(syntaxSel);

    const labelInput = document.createElement("input");
    labelInput.className = "c64lp-input";
    labelInput.value = spdLabelFromFilename(this.path);
    labelInput.size = 18;
    labelInput.title = "Label for the exported assembler source";
    bar.appendChild(labelInput);

    const asmBtn = document.createElement("button");
    asmBtn.className = "btn c64lp-btn";
    asmBtn.textContent = "Export source";
    asmBtn.title = "Download assembler/C source with one label per sprite";
    asmBtn.onclick = () => {
      const syntax = syntaxSel.value as AsmSyntax;
      const ext = syntaxes.find((s) => s[0] === syntax)![2];
      const text = exportSpdAsm(spd, labelInput.value || base, syntax);
      saveAs(new Blob([text], { type: "text/plain" }), base + ext);
    };
    bar.appendChild(asmBtn);

    const projBtn = document.createElement("button");
    projBtn.className = "btn c64lp-btn";
    projBtn.textContent = "Save into project";
    projBtn.title = "Write <name>.bin and the source file into the workspace and add a //#resource line to the main file";
    projBtn.onclick = () => this.saveIntoProject(spd, base, syntaxSel.value as AsmSyntax, labelInput.value || spdLabelFromFilename(this.path));
    bar.appendChild(projBtn);

    this.root.appendChild(bar);

    // ---- sprite grid
    const grid = newDiv(null, "spdview-grid");
    spd.sprites.forEach((s, i) => {
      const cell = newDiv(null, "spdview-cell");
      const canvas = document.createElement("canvas");
      canvas.className = "spdview-sprite";
      canvas.style.width = SPRITE_W * SCALE + "px";
      canvas.style.height = SPRITE_H * SCALE + "px";
      blitSprite(canvas, spriteToPixels(s, spd.backgroundColor, spd.multicolor1, spd.multicolor2));
      canvas.dataset.spridx = String(i);
      cell.appendChild(canvas);
      const flags = [
        s.multicolor ? "MC" : "HI",
        s.doubleX ? "2X" : "", s.doubleY ? "2Y" : "",
        s.overlay ? "OVL" : "",
      ].filter(Boolean).join(" ");
      const cap = newDiv(null, "spdview-cap", `#${i} `);
      cap.appendChild(swatch(s.color));
      cap.appendChild(document.createTextNode(" " + flags));
      cell.appendChild(cap);
      grid.appendChild(cell);
    });
    this.root.appendChild(grid);

    // ---- animations
    if (spd.animations.length) {
      const animDiv = newDiv(null, "spdview-anims");
      animDiv.appendChild(newDiv(null, "spdview-title", "Animations"));
      spd.animations.forEach((a, i) => {
        const row = newDiv(null, "spdview-anim",
          `anim ${i}: frames [${a.frames.join(", ")}] speed ${a.speed}`);
        row.onclick = () => this.highlightSprites(a.frames);
        animDiv.appendChild(row);
      });
      this.root.appendChild(animDiv);
    }
  }

  private highlightSprites(indices: number[]): void {
    if (!this.root) return;
    this.root.querySelectorAll<HTMLCanvasElement>(".spdview-sprite").forEach((c) => {
      c.classList.toggle("spdview-sel", indices.includes(Number(c.dataset.spridx)));
    });
  }

  /** Write <base>.bin + source file into the workspace; add //#resource to main. */
  private saveIntoProject(spd: SpdInfo, base: string, syntax: AsmSyntax, label: string): void {
    const ext = ({ "64tass": ".asm", "ca65": ".s", "dasm": ".s", "acme": ".asm", "xa": ".s", "cc65": ".c" } as const)[syntax];
    const binName = base + ".bin";
    const srcName = base + ext;
    try {
      current_project.updateFile(binName, exportSpdBin(spd));
      current_project.updateFile(srcName, exportSpdAsm(spd, label, syntax));
    } catch (e) {
      alert(`Could not write into the project: ${e}`);
      return;
    }
    // reference the .bin from the main source via the existing resource mechanism
    const mainPath = current_project.mainPath;
    const line = `//#resource "${binName}"\n`;
    const wnd = projectWindows.getActive() as any;
    if (mainPath && wnd && typeof wnd.insertLinesBefore === "function" && wnd.getPath && wnd.getPath() === mainPath) {
      wnd.insertLinesBefore("\n" + line);
    } else if (mainPath) {
      const cur = current_project.getFile(mainPath);
      if (typeof cur === "string" && !cur.includes(`//#resource "${binName}"`)) {
        current_project.updateFile(mainPath, cur.replace(/\n*$/, "") + "\n" + line);
      }
    }
    refreshWindowList();
    alert(`Wrote ${binName} and ${srcName} into the project${mainPath ? ` and added //#resource "${binName}" to ${mainPath}` : ""}.`);
  }
}
