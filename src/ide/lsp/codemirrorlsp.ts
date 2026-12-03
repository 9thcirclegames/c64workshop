import {
  autocompletion,
  Completion,
  CompletionContext,
  CompletionResult,
  startCompletion,
} from "@codemirror/autocomplete";
import { EditorState, Extension, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  hoverTooltip,
  keymap,
  showTooltip,
  Tooltip,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import {
  findDefinition,
  getCompletions,
  getHoverInfo,
  getSignatureHelp,
  IntelContext,
  IntelDefinitionTarget,
  IntelHoverResult,
  IntelSignatureHelp,
} from "../../common/lsp/intel";

export interface EditorLspAdapter {
  getFilePath(): string;
  getEditorStyle(): string;
  getToolId(): string | undefined;
  getPlatformId(): string | undefined;
  getProjectSymbols(): any[];
  getToolchainSymbols(): any[];
  getIncludeFiles(): string[];
  getSymbolMap(): { [sym: string]: number } | undefined;
  inspectSymbol?(name: string): string | undefined;
  readMemory?(addr: number): number | undefined;
  onNavigateToDefinition(target: IntelDefinitionTarget): void;
}

function buildIntelContext(state: EditorState, pos: number, adapter: EditorLspAdapter): IntelContext {
  return {
    docText: state.doc.toString(),
    pos,
    filePath: adapter.getFilePath(),
    editorStyle: adapter.getEditorStyle(),
    toolId: adapter.getToolId(),
    platformId: adapter.getPlatformId(),
    projectSymbols: adapter.getProjectSymbols(),
    toolchainSymbols: adapter.getToolchainSymbols(),
    includeFiles: adapter.getIncludeFiles(),
    symbolMap: adapter.getSymbolMap(),
    inspectSymbol: adapter.inspectSymbol ? (n) => adapter.inspectSymbol!(n) : undefined,
    readMemory: adapter.readMemory ? (a) => adapter.readMemory!(a) : undefined,
  };
}

function renderFlagsRow(flagsSpec: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "cm-lsp-flags";
  const label = document.createElement("span");
  label.className = "cm-lsp-flags-label";
  label.textContent = "Flags:";
  row.appendChild(label);

  const activeSet = new Set(flagsSpec.split(/\s+/).filter((f) => f && f !== "-"));
  const allFlags = ["N", "V", "-", "B", "D", "I", "Z", "C"];
  for (const f of allFlags) {
    const pill = document.createElement("span");
    const isActive = activeSet.has(f);
    pill.className = isActive ? "cm-lsp-flag cm-lsp-flag-active" : "cm-lsp-flag";
    pill.textContent = f;
    row.appendChild(pill);
  }
  return row;
}

function renderHoverDom(hover: IntelHoverResult, adapter: EditorLspAdapter): HTMLElement {
  const card = document.createElement("div");
  card.className = "cm-lsp-hover";

  // Header: badge + title + optional definition link
  const header = document.createElement("div");
  header.className = "cm-lsp-hover-header";

  const badge = document.createElement("span");
  badge.className = `cm-lsp-badge cm-lsp-badge-${hover.kind}`;
  badge.textContent = hover.badge;
  header.appendChild(badge);

  const title = document.createElement("code");
  title.className = "cm-lsp-title";
  title.textContent = hover.title;
  header.appendChild(title);

  if (hover.subtitle) {
    const sub = document.createElement("span");
    sub.className = hover.definition ? "cm-lsp-subtitle cm-lsp-def-link" : "cm-lsp-subtitle";
    sub.textContent = hover.subtitle;
    if (hover.definition) {
      sub.title = "Vai alla definizione (F12 / Ctrl+Click)";
      sub.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        adapter.onNavigateToDefinition({
          from: hover.from,
          to: hover.to,
          kind: "symbol",
          file: hover.definition!.file,
          line: hover.definition!.line,
          source: hover.definition!.source,
        });
      });
    }
    header.appendChild(sub);
  }
  card.appendChild(header);

  // Runtime address / value
  if (hover.runtimeValue) {
    const rt = document.createElement("div");
    rt.className = "cm-lsp-runtime";
    rt.textContent = hover.runtimeValue;
    card.appendChild(rt);
  }

  // C64 hardware register info (when hovering a symbol that points to a C64 register)
  if (hover.c64Hw && hover.kind !== "address") {
    const hw = document.createElement("div");
    hw.className = "cm-lsp-hw";
    const hwTag = document.createElement("span");
    hwTag.className = "cm-lsp-badge cm-lsp-badge-address";
    hwTag.textContent = `${hover.c64Hw.chip} · ${hover.c64Hw.name}`;
    hw.appendChild(hwTag);
    const hwDesc = document.createElement("span");
    hwDesc.textContent = " " + hover.c64Hw.description;
    hw.appendChild(hwDesc);
    card.appendChild(hw);
  }

  // Summary & detail
  if (hover.summary) {
    const summary = document.createElement("div");
    summary.className = "cm-lsp-summary";
    summary.textContent = hover.summary;
    card.appendChild(summary);
  }
  if (hover.detail) {
    const detail = document.createElement("div");
    detail.className = "cm-lsp-detail";
    detail.textContent = hover.detail;
    card.appendChild(detail);
  }

  // 6502 Flags
  if (hover.flags) {
    card.appendChild(renderFlagsRow(hover.flags));
  }

  // 6502 Addressing modes table
  if (hover.modes && hover.modes.length > 0) {
    const table = document.createElement("table");
    table.className = "cm-lsp-modes-table";
    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    for (const h of ["Modo", "Sintassi", "Byte", "Cicli"]) {
      const th = document.createElement("th");
      th.textContent = h;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const m of hover.modes) {
      const tr = document.createElement("tr");
      for (const val of [m.mode, m.syntax, String(m.bytes), m.cycles]) {
        const td = document.createElement("td");
        td.textContent = val;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    card.appendChild(table);
  }

  return card;
}

function renderSignatureDom(sig: IntelSignatureHelp): HTMLElement {
  const box = document.createElement("div");
  box.className = "cm-lsp-signature";

  const code = document.createElement("div");
  code.className = "cm-lsp-signature-code";

  const prefix = document.createElement("span");
  prefix.textContent = sig.prefix;
  code.appendChild(prefix);

  sig.parameters.forEach((param, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.textContent = ", ";
      code.appendChild(sep);
    }
    const pSpan = document.createElement("span");
    pSpan.className = idx === sig.activeParameter ? "cm-lsp-param-active" : "cm-lsp-param";
    pSpan.textContent = param;
    code.appendChild(pSpan);
  });

  const suffix = document.createElement("span");
  suffix.textContent = sig.suffix;
  code.appendChild(suffix);
  box.appendChild(code);

  if (sig.brief) {
    const brief = document.createElement("div");
    brief.className = "cm-lsp-signature-brief";
    brief.textContent = sig.brief;
    box.appendChild(brief);
  }

  return box;
}

function createSignatureHelpExtension(adapter: EditorLspAdapter): Extension {
  const dismissSignatureEffect = StateEffect.define<void>();

  const sigField = StateField.define<Tooltip | null>({
    create() {
      return null;
    },
    update(prev, tr) {
      for (const e of tr.effects) {
        if (e.is(dismissSignatureEffect)) return null;
      }
      if (!tr.docChanged && !tr.selection) return prev;
      const sel = tr.state.selection.main;
      if (!sel.empty) return null;
      const ctx = buildIntelContext(tr.state, sel.head, adapter);
      const sig = getSignatureHelp(ctx);
      if (!sig) return null;
      return {
        pos: sig.callPos,
        above: true,
        strictSide: true,
        arrow: false,
        create: () => ({ dom: renderSignatureDom(sig) }),
      };
    },
    provide: (f) => showTooltip.from(f),
  });

  const sigKeymap = keymap.of([
    {
      key: "Escape",
      run(view) {
        if (view.state.field(sigField, false)) {
          view.dispatch({ effects: dismissSignatureEffect.of(undefined) });
          return true;
        }
        return false;
      },
    },
  ]);

  return [sigField, sigKeymap];
}

const setLinkRangeEffect = StateEffect.define<{ from: number; to: number } | null>();
const linkMark = Decoration.mark({ class: "cm-lsp-link" });

const linkHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setLinkRangeEffect)) {
        if (!e.value || e.value.to <= e.value.from) return Decoration.none;
        return Decoration.set([linkMark.range(e.value.from, e.value.to)]);
      }
    }
    if (tr.docChanged) return Decoration.none;
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function createGoToDefinitionPlugin(adapter: EditorLspAdapter): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      hasLink = false;
      clearLink(view: EditorView) {
        if (this.hasLink) {
          this.hasLink = false;
          view.dispatch({ effects: setLinkRangeEffect.of(null) });
        }
      }
    },
    {
      eventHandlers: {
        mousemove(event, view) {
          if (!(event.metaKey || event.ctrlKey)) {
            this.clearLink(view);
            return false;
          }
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos == null) {
            this.clearLink(view);
            return false;
          }
          const ctx = buildIntelContext(view.state, pos, adapter);
          const def = findDefinition(ctx);
          if (def) {
            this.hasLink = true;
            view.dispatch({ effects: setLinkRangeEffect.of({ from: def.from, to: def.to }) });
          } else {
            this.clearLink(view);
          }
          return false;
        },
        mouseleave(_event, view) {
          this.clearLink(view);
          return false;
        },
        keyup(event, view) {
          if (event.key === "Meta" || event.key === "Control") {
            this.clearLink(view);
          }
          return false;
        },
        mousedown(event, view) {
          if (event.button === 0 && (event.metaKey || event.ctrlKey)) {
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos != null) {
              const ctx = buildIntelContext(view.state, pos, adapter);
              const def = findDefinition(ctx);
              if (def) {
                event.preventDefault();
                this.clearLink(view);
                adapter.onNavigateToDefinition(def);
                return true;
              }
            }
          }
          return false;
        },
      },
    }
  );

  return [linkHighlightField, plugin];
}

export function triggerGoToDefinition(view: EditorView, adapter: EditorLspAdapter): boolean {
  const pos = view.state.selection.main.head;
  const ctx = buildIntelContext(view.state, pos, adapter);
  const def = findDefinition(ctx);
  if (def) {
    adapter.onNavigateToDefinition(def);
    return true;
  }
  return false;
}

export function triggerAutocomplete(view: EditorView): boolean {
  return startCompletion(view);
}

export function createLspExtensions(adapter: EditorLspAdapter, readOnly: boolean = false): Extension {
  const hoverExt = hoverTooltip(
    (view, pos) => {
      const ctx = buildIntelContext(view.state, pos, adapter);
      const info = getHoverInfo(ctx);
      if (!info) return null;
      return {
        pos: info.from,
        end: info.to,
        above: true,
        create() {
          return { dom: renderHoverDom(info, adapter) };
        },
      };
    },
    { hoverTime: 220, hideOnChange: true }
  );

  const gotoDefKeymap = keymap.of([
    {
      key: "F12",
      run: (view) => triggerGoToDefinition(view, adapter),
    },
  ]);

  const gotoDefMouse = createGoToDefinitionPlugin(adapter);

  if (readOnly) {
    return [hoverExt, gotoDefKeymap, gotoDefMouse];
  }

  const completionSource = (context: CompletionContext): CompletionResult | null => {
    const ctx = buildIntelContext(context.state, context.pos, adapter);
    const res = getCompletions(ctx, context.explicit);
    if (!res || res.items.length === 0) return null;
    const options: Completion[] = res.items.map((item) => ({
      label: item.label,
      type: item.type,
      detail: item.detail,
      info: item.info,
      boost: item.boost,
      apply: item.apply,
    }));
    return {
      from: res.from,
      to: res.to,
      options,
    };
  };

  const completionExt = autocompletion({
    override: [completionSource],
    activateOnTyping: true,
    activateOnTypingDelay: 80,
    maxRenderedOptions: 60,
    icons: true,
  });

  const signatureExt = createSignatureHelpExtension(adapter);

  return [completionExt, hoverExt, signatureExt, gotoDefKeymap, gotoDefMouse];
}
