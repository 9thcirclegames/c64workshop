import { ProjectView, newDiv } from "./baseviews";
import { firstSentence, htmlToText, setDocsProvider } from "../search/docssource";
import { renderWikiArticle, WikiHeading } from "./wikiview";

// Help docs are Markdown files under src/docs. The esbuild plugin in
// build/md-loader.mjs renders each import to an HTML string at build time;
// src/md.d.ts supplies the ambient module type for `tsc`.
import indexMd from "../../docs/index.md";
import editorMd from "../../docs/editor.md";
import disasmMd from "../../docs/disasm.md";
import memoryMd from "../../docs/memory.md";
import memmapMd from "../../docs/memmap.md";
import memprobeMd from "../../docs/memprobe.md";
// [c64lp] Wave 2B learning panels doc
import c64panelsMd from "../../docs/c64panels.md";
import crtprobeMd from "../../docs/crtprobe.md";
import probelogMd from "../../docs/probelog.md";
import scanlineioMd from "../../docs/scanlineio.md";
import symbolsMd from "../../docs/symbols.md";
import callgraphMd from "../../docs/callgraph.md";
import debugtreeMd from "../../docs/debugtree.md";
import breakpointsMd from "../../docs/breakpoints.md";
import asseteditorMd from "../../docs/asseteditor.md";
import managingFilesMd from "../../docs/managing-files.md";
import buildDirectivesMd from "../../docs/build-directives.md";
import cc65upgrade from "../../docs/cc65-upgrade.md";
import toolchainsMd from "../../docs/toolchains.md";
import assetHeadersMD from "../../docs/asset-headers.md";
import embeddingIdeMd from "../../docs/embedding-ide.md";

// Help is a normal ProjectView so it reuses ProjectWindows (tabs, hash
// routing, the window list). The registry and renderHelpBody() below are
// deliberately independent of the view so a split-pane help panel can reuse
// them without going through ProjectWindows.

export type HelpCategory =
  | "Getting Started"
  | "Workspace & Build"
  | "Debugging & Memory"
  | "Hardware Probes"
  | "Assets & Integration";

export interface HelpTopic {
  id: string;           // stable id used in #help/<id>
  title: string;        // window/sidebar title
  category: HelpCategory;
  html: string;         // rendered Markdown (still sanitized before display)
}

// Registry, in the order topics appear in the docs index.
export const HELP_TOPICS: HelpTopic[] = [
  { id: "index", title: "Quick Guide", category: "Getting Started", html: indexMd },
  { id: "editor", title: "Source Editor", category: "Getting Started", html: editorMd },
  { id: "managing-files", title: "Managing Files & Workspaces", category: "Workspace & Build", html: managingFilesMd },
  { id: "build-directives", title: "Build Directives", category: "Workspace & Build", html: buildDirectivesMd },
  { id: "toolchains", title: "C64 Toolchains", category: "Workspace & Build", html: toolchainsMd },
  { id: "cc65-upgrade", title: "CC65 Upgrade Notes", category: "Workspace & Build", html: cc65upgrade },
  { id: "disasm", title: "Disassembly", category: "Debugging & Memory", html: disasmMd },
  { id: "memory", title: "Memory Browser", category: "Debugging & Memory", html: memoryMd },
  { id: "memmap", title: "Memory Map", category: "Debugging & Memory", html: memmapMd },
  { id: "breakpoints", title: "Breakpoints", category: "Debugging & Memory", html: breakpointsMd },
  { id: "debugtree", title: "Debug Tree", category: "Debugging & Memory", html: debugtreeMd },
  { id: "memprobe", title: "Memory Probe", category: "Hardware Probes", html: memprobeMd },
  // [c64lp]
  { id: "c64panels", title: "C64 Learning Panels", category: "Debugging & Memory", html: c64panelsMd },
  { id: "crtprobe", title: "CRT Probe", category: "Hardware Probes", html: crtprobeMd },
  { id: "scanlineio", title: "Scanline I/O", category: "Hardware Probes", html: scanlineioMd },
  { id: "probelog", title: "Probe Log", category: "Hardware Probes", html: probelogMd },
  { id: "symbols", title: "Symbol Profiler", category: "Hardware Probes", html: symbolsMd },
  { id: "callgraph", title: "Call Graph", category: "Hardware Probes", html: callgraphMd },
  { id: "asseteditor", title: "Asset Editor", category: "Assets & Integration", html: asseteditorMd },
  { id: "asset-headers", title: "Asset Headers", category: "Assets & Integration", html: assetHeadersMD },
  { id: "embedding-ide", title: "Embedding the IDE", category: "Assets & Integration", html: embeddingIdeMd },
];

const HELP_BY_ID: { [id: string]: HelpTopic } = {};
for (let topic of HELP_TOPICS) HELP_BY_ID[topic.id] = topic;

// Make the bundled docs searchable from the IDE search palette.
setDocsProvider(() => HELP_TOPICS);

export interface ParsedHelpRoute {
  topicId: string;
  sectionId?: string;
}

export function parseHelpRoute(raw: string): ParsedHelpRoute {
  let s = (raw || "").trim();
  if (s.startsWith("#")) s = s.substring(1);
  if (s.startsWith("help")) s = s.substring("help".length);
  if (s.startsWith("/")) s = s.substring(1);
  let sectionId: string | undefined;
  const hashIdx = s.indexOf("#");
  if (hashIdx >= 0) {
    sectionId = s.substring(hashIdx + 1).trim() || undefined;
    s = s.substring(0, hashIdx);
  } else {
    const slashIdx = s.indexOf("/");
    if (slashIdx >= 0) {
      sectionId = s.substring(slashIdx + 1).trim() || undefined;
      s = s.substring(0, slashIdx);
    }
  }
  if (s.endsWith(".md")) s = s.substring(0, s.length - 3);
  s = s.replace(/^\.\//, "");
  const topicId = HELP_BY_ID[s] ? s : "index";
  return sectionId ? { topicId, sectionId } : { topicId };
}

// Accepts "#help/editor", "help/editor", "#help", "editor.md", "editor" and
// returns a known topic id (falling back to the index).
export function resolveHelpId(id: string): string {
  return parseHelpRoute(id).topicId;
}

export function getHelpTopic(id: string): HelpTopic {
  return HELP_BY_ID[resolveHelpId(id)];
}

// Map the active window id to its doc for F1 / future context-help pane.
// Tool windows have a dedicated doc; a focused source editor gets "editor".
const VIEW_HELP: { [viewId: string]: string } = {
  "#disasm": "disasm",
  "#memory": "memory",
  "#memmap": "memmap",
  "#memprobe": "memprobe",
  // [c64lp]
  "#c64panels": "c64panels",
  "#crtprobe": "crtprobe",
  "#probelog": "probelog",
  "#scanlineio": "scanlineio",
  "#symbols": "symbols",
  "#callgraph": "callgraph",
  "#debugtree": "debugtree",
  "#breakpoints": "breakpoints",
  "#asseteditor": "asseteditor",
};

export function helpTopicForView(viewId: string, isEditor: boolean): string {
  if (isEditor) return "editor";
  return (viewId && VIEW_HELP[viewId]) || "index";
}

// One-line, docs-derived description for a tool window, used as the sidebar
// link's hover tooltip. Returns undefined for anything that isn't a tool
// window (source files, listings, headers) so those stay tooltip-free.
export function helpDescriptionForView(viewId: string): string | undefined {
  const topic = viewId && VIEW_HELP[viewId] && HELP_BY_ID[VIEW_HELP[viewId]];
  if (!topic) return undefined;
  // Drop the page's own <h1> heading; the sidebar already shows the title, so
  // the tooltip should start at the intro prose that follows it.
  const body = topic.html.replace(/^\s*<h1\b[^>]*>[\s\S]*?<\/h1>/i, " ");
  return firstSentence(htmlToText(body));
}

// Sanitize and mount a topic. Everything goes through DOMPurify even though
// the docs ship with the app, so the render path stays safe if help ever
// comes from a GitHub project or other user-supplied content.
export function renderHelpBody(container: HTMLElement, id: string): WikiHeading[] {
  const topic = getHelpTopic(id);
  return renderWikiArticle(container, topic.html, resolveHelpId);
}

export class HelpView implements ProjectView {
  maindiv: JQuery;
  id: string;

  constructor(id?: string) {
    this.id = resolveHelpId(id || "index");
  }

  getPath(): string {
    return "#help/" + this.id;
  }

  createDiv(parent: HTMLElement) {
    this.maindiv = newDiv(parent, "vertical-scroll help-view");
    renderHelpBody(this.maindiv[0], this.id);
    return this.maindiv[0];
  }

  refresh(moveCursor: boolean) {
    // static content; nothing to recompute on generic refreshes
  }
}
