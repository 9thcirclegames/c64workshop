import {
  C64_COLOR_PALETTE,
  filterReferenceItems,
  getReferenceSections,
  ReferenceItem,
  ReferenceSection,
  resolveReferenceSectionId,
} from "../../common/c64reference";
import { createUiIcon } from "../icons";

export interface ReferencePaneOptions {
  initialSectionId?: string;
  defaultDialect?: string;
  onSelectSection?: (sectionId: string) => void;
  onInsertText?: (text: string) => void;
}

export class ReferencePaneView {
  private rootEl: HTMLElement | null = null;
  private sectionSelect: HTMLSelectElement | null = null;
  private subFilterSelect: HTMLSelectElement | null = null;
  private searchInput: HTMLInputElement | null = null;
  private countBadgeEl: HTMLElement | null = null;
  private sectionDescEl: HTMLElement | null = null;
  private colorGridEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private detailEl: HTMLElement | null = null;

  private sections: ReferenceSection[];
  private activeSectionId: string;
  private activeSubFilterId = "all";
  private searchQuery = "";
  private filteredItems: ReferenceItem[] = [];
  private selectedItemId: string | null = null;
  private defaultDialect?: string;
  private onSelectSection?: (sectionId: string) => void;
  private onInsertText?: (text: string) => void;
  private flashTimer: any = null;

  constructor(opts: ReferencePaneOptions = {}) {
    this.sections = getReferenceSections();
    this.defaultDialect = opts.defaultDialect;
    this.onSelectSection = opts.onSelectSection;
    this.onInsertText = opts.onInsertText;
    this.activeSectionId = opts.initialSectionId
      ? resolveReferenceSectionId(opts.initialSectionId)
      : "opcodes-6502";
  }

  getActiveSectionId(): string {
    return this.activeSectionId;
  }

  mount(parent: HTMLElement): HTMLElement {
    const doc = parent.ownerDocument;
    const root = doc.createElement("div");
    root.className = "ref-pane";

    // Header controls
    const header = doc.createElement("div");
    header.className = "ref-pane-header";

    const filterRow = doc.createElement("div");
    filterRow.className = "ref-pane-selector-row";

    const sectionSelect = doc.createElement("select");
    sectionSelect.name = "ref_section";
    sectionSelect.className = "form-control ref-section-select";
    sectionSelect.setAttribute("aria-label", "Select C64 reference catalog");
    this.populateSectionSelect(sectionSelect);
    sectionSelect.value = this.activeSectionId;
    sectionSelect.addEventListener("change", () => {
      this.openSection(sectionSelect.value, true);
    });
    this.sectionSelect = sectionSelect;

    const subFilterSelect = doc.createElement("select");
    subFilterSelect.name = "ref_subfilter";
    subFilterSelect.className = "form-control ref-subfilter-select";
    subFilterSelect.setAttribute("aria-label", "Filter reference subset");
    subFilterSelect.addEventListener("change", () => {
      this.activeSubFilterId = subFilterSelect.value || "all";
      this.refreshList();
    });
    this.subFilterSelect = subFilterSelect;

    filterRow.append(sectionSelect, subFilterSelect);

    const searchRow = doc.createElement("div");
    searchRow.className = "ref-pane-search-row";

    const searchIcon = doc.createElement("span");
    searchIcon.className = "ref-search-icon";
    searchIcon.appendChild(createUiIcon("glyphicon-search"));

    const searchInput = doc.createElement("input");
    searchInput.type = "search";
    searchInput.name = "ref_search";
    searchInput.className = "form-control ref-search-input";
    searchInput.placeholder = "Filter by mnemonic, $addr, register, keyword...";
    searchInput.setAttribute("aria-label", "Filter reference entries");
    searchInput.addEventListener("input", () => {
      this.searchQuery = searchInput.value;
      this.refreshList();
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && searchInput.value) {
        e.stopPropagation();
        searchInput.value = "";
        this.searchQuery = "";
        this.refreshList();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.stepSelection(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.stepSelection(-1);
      }
    });
    this.searchInput = searchInput;

    const countBadge = doc.createElement("span");
    countBadge.className = "ref-count-badge";
    this.countBadgeEl = countBadge;

    searchRow.append(searchIcon, searchInput, countBadge);

    const descEl = doc.createElement("div");
    descEl.className = "ref-section-desc";
    this.sectionDescEl = descEl;

    header.append(filterRow, searchRow, descEl);

    // Optional visual palette strip for colors-vic2
    const colorGrid = doc.createElement("div");
    colorGrid.className = "ref-color-grid";
    colorGrid.hidden = true;
    this.colorGridEl = colorGrid;
    this.buildColorGrid(colorGrid);

    // Master list + Detail view
    const body = doc.createElement("div");
    body.className = "ref-pane-body";

    const listEl = doc.createElement("div");
    listEl.className = "ref-master-list vertical-scroll";
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-label", "Reference entries");
    this.listEl = listEl;

    const detailEl = doc.createElement("div");
    detailEl.className = "ref-detail-card vertical-scroll";
    detailEl.setAttribute("aria-live", "polite");
    this.detailEl = detailEl;

    body.append(listEl, detailEl);
    root.append(header, colorGrid, body);
    parent.replaceChildren(root);
    this.rootEl = root;

    this.syncSectionControls();
    this.refreshList();
    return root;
  }

  openSection(sectionId: string, notify = false): void {
    const resolved = sectionId === "all" ? "all" : resolveReferenceSectionId(sectionId);
    this.activeSectionId = resolved;
    if (this.sectionSelect) {
      this.sectionSelect.value = resolved;
    }
    this.syncSectionControls();
    this.refreshList();
    if (notify && this.onSelectSection) {
      this.onSelectSection(resolved);
    }
  }

  setFilterQuery(query: string): void {
    this.searchQuery = query;
    if (this.searchInput) {
      this.searchInput.value = query;
    }
    this.refreshList();
  }

  private populateSectionSelect(select: HTMLSelectElement): void {
    const doc = select.ownerDocument;
    select.replaceChildren();

    const totalCount = this.sections.reduce((acc, s) => acc + s.items.length, 0);
    const allOpt = doc.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = `All Reference Catalogs (${totalCount})`;
    select.appendChild(allOpt);

    const groups = new Map<string, ReferenceSection[]>();
    for (const sec of this.sections) {
      let list = groups.get(sec.group);
      if (!list) {
        list = [];
        groups.set(sec.group, list);
      }
      list.push(sec);
    }

    for (const [groupName, secs] of groups.entries()) {
      const optgroup = doc.createElement("optgroup");
      optgroup.label = groupName;
      for (const sec of secs) {
        const opt = doc.createElement("option");
        opt.value = sec.id;
        opt.textContent = `${sec.title} (${sec.items.length})`;
        optgroup.appendChild(opt);
      }
      select.appendChild(optgroup);
    }
  }

  private getCurrentSectionDescription(): string {
    const section = this.sections.find((s) => s.id === this.activeSectionId);
    const base = section
      ? section.description
      : "Search across all 6502 opcodes, assembler directives, C64 hardware registers, KERNAL routines, BASIC V2 and tables.";
    return `${base} Double-click any entry or table row to insert at cursor.`;
  }

  private triggerInsert(text: string, sourceEl?: HTMLElement): void {
    if (!text) return;
    if (this.onInsertText) {
      this.onInsertText(text);
    }
    if (sourceEl) {
      sourceEl.classList.add("is-just-inserted");
      setTimeout(() => {
        sourceEl.classList.remove("is-just-inserted");
      }, 650);
    }
    if (this.sectionDescEl) {
      if (this.flashTimer) clearTimeout(this.flashTimer);
      this.sectionDescEl.textContent = `Inserted «${text.replace(/\s+/g, " ").trim()}» at cursor in the editor.`;
      this.sectionDescEl.classList.add("is-flash-confirmed");
      this.flashTimer = setTimeout(() => {
        if (this.sectionDescEl) {
          this.sectionDescEl.classList.remove("is-flash-confirmed");
          this.sectionDescEl.textContent = this.getCurrentSectionDescription();
        }
      }, 1400);
    }
  }

  private syncSectionControls(): void {
    const section = this.sections.find((s) => s.id === this.activeSectionId);
    if (this.sectionDescEl) {
      this.sectionDescEl.classList.remove("is-flash-confirmed");
      this.sectionDescEl.textContent = this.getCurrentSectionDescription();
    }
    if (this.colorGridEl) {
      this.colorGridEl.hidden = this.activeSectionId !== "colors-vic2";
    }
    if (!this.subFilterSelect) return;

    const doc = this.subFilterSelect.ownerDocument;
    this.subFilterSelect.replaceChildren();

    if (!section || !section.subFilters || section.subFilters.length === 0) {
      this.subFilterSelect.hidden = true;
      this.activeSubFilterId = "all";
      return;
    }

    this.subFilterSelect.hidden = false;
    for (const sf of section.subFilters) {
      const opt = doc.createElement("option");
      opt.value = sf.id;
      opt.textContent = sf.label;
      this.subFilterSelect.appendChild(opt);
    }

    if (
      section.id === "asm-directives" &&
      this.defaultDialect &&
      section.subFilters.some((sf) => sf.id === this.defaultDialect)
    ) {
      this.activeSubFilterId = this.defaultDialect;
    } else {
      this.activeSubFilterId = "all";
    }
    this.subFilterSelect.value = this.activeSubFilterId;
  }

  private buildColorGrid(container: HTMLElement): void {
    const doc = container.ownerDocument;
    container.replaceChildren();
    for (const c of C64_COLOR_PALETTE) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ref-color-swatch";
      btn.dataset.colorItemId = `color:${c.index}`;
      btn.dataset.insertText = c.hexCode;
      btn.title = `${c.index} (${c.hexCode}): ${c.name} — Double-click to insert ${c.hexCode} at cursor`;

      const chip = doc.createElement("span");
      chip.className = "ref-color-swatch-box";
      chip.style.backgroundColor = c.rgbHex;

      const lbl = doc.createElement("span");
      lbl.className = "ref-color-swatch-label";
      lbl.textContent = `${c.index} ${c.name}`;

      btn.append(chip, lbl);
      btn.addEventListener("click", () => {
        this.selectItem(`color:${c.index}`);
      });
      btn.addEventListener("dblclick", (e) => {
        e.preventDefault();
        this.selectItem(`color:${c.index}`);
        this.triggerInsert(c.hexCode, btn);
      });
      container.appendChild(btn);
    }
  }

  private refreshList(): void {
    if (!this.listEl) return;
    const doc = this.listEl.ownerDocument;
    this.filteredItems = filterReferenceItems(
      this.activeSectionId,
      this.activeSubFilterId,
      this.searchQuery
    );

    if (this.countBadgeEl) {
      this.countBadgeEl.textContent = `${this.filteredItems.length}`;
    }

    this.listEl.replaceChildren();

    if (this.filteredItems.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "ref-empty-state";
      empty.textContent = "No matching reference entries found.";
      this.listEl.appendChild(empty);
      this.selectedItemId = null;
      this.renderDetail(null);
      return;
    }

    if (!this.selectedItemId || !this.filteredItems.some((i) => i.id === this.selectedItemId)) {
      this.selectedItemId = this.filteredItems[0].id;
    }

    for (const item of this.filteredItems) {
      const row = doc.createElement("button");
      row.type = "button";
      row.className = "ref-list-row";
      row.dataset.itemId = item.id;
      row.setAttribute("role", "option");
      const isSelected = item.id === this.selectedItemId;
      row.classList.toggle("is-selected", isSelected);
      row.setAttribute("aria-selected", isSelected ? "true" : "false");

      const codeEl = doc.createElement("span");
      codeEl.className = "ref-row-code";
      if (item.colorHex) {
        const dot = doc.createElement("span");
        dot.className = "ref-row-color-dot";
        dot.style.backgroundColor = item.colorHex;
        codeEl.appendChild(dot);
      }
      codeEl.appendChild(doc.createTextNode(item.code));

      const titleEl = doc.createElement("span");
      titleEl.className = "ref-row-title";
      titleEl.textContent = item.title;

      const badgeEl = doc.createElement("span");
      badgeEl.className = `ref-row-badge ref-badge-${item.badge.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      badgeEl.textContent = item.badge;

      row.append(codeEl, titleEl, badgeEl);
      if (item.insertText) {
        row.dataset.insertText = item.insertText;
        row.title = `Double-click to insert "${item.insertText.trim()}" at cursor in the editor`;
      }
      row.addEventListener("click", () => {
        this.selectItem(item.id);
      });
      row.addEventListener("dblclick", (e) => {
        e.preventDefault();
        this.selectItem(item.id);
        if (item.insertText) {
          this.triggerInsert(item.insertText, row);
        }
      });
      this.listEl.appendChild(row);
    }

    const activeItem = this.filteredItems.find((i) => i.id === this.selectedItemId) || this.filteredItems[0];
    this.syncColorGridSelection();
    this.renderDetail(activeItem);
  }

  private selectItem(itemId: string): void {
    this.selectedItemId = itemId;
    if (this.listEl) {
      this.listEl.querySelectorAll<HTMLElement>(".ref-list-row").forEach((row) => {
        const active = row.dataset.itemId === itemId;
        row.classList.toggle("is-selected", active);
        row.setAttribute("aria-selected", active ? "true" : "false");
        if (active && typeof row.scrollIntoView === "function") {
          row.scrollIntoView({ block: "nearest" });
        }
      });
    }
    this.syncColorGridSelection();
    const item = this.filteredItems.find((i) => i.id === itemId) || null;
    this.renderDetail(item);
  }

  private syncColorGridSelection(): void {
    if (!this.colorGridEl) return;
    this.colorGridEl.querySelectorAll<HTMLElement>(".ref-color-swatch").forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.colorItemId === this.selectedItemId);
    });
  }

  private stepSelection(delta: number): void {
    if (this.filteredItems.length === 0) return;
    const curIdx = this.filteredItems.findIndex((i) => i.id === this.selectedItemId);
    const nextIdx = Math.max(0, Math.min(this.filteredItems.length - 1, (curIdx >= 0 ? curIdx : 0) + delta));
    this.selectItem(this.filteredItems[nextIdx].id);
  }

  private renderDetail(item: ReferenceItem | null): void {
    if (!this.detailEl) return;
    const doc = this.detailEl.ownerDocument;
    this.detailEl.replaceChildren();

    if (!item) {
      const hint = doc.createElement("div");
      hint.className = "ref-detail-empty";
      hint.textContent = "Select an entry above to inspect its full specification.";
      this.detailEl.appendChild(hint);
      return;
    }

    // Top header of detail card
    const head = doc.createElement("div");
    head.className = "ref-detail-header";

    const titleWrap = doc.createElement("div");
    titleWrap.className = "ref-detail-title-wrap";

    if (item.colorHex) {
      const swatch = doc.createElement("span");
      swatch.className = "ref-detail-color-chip";
      swatch.style.backgroundColor = item.colorHex;
      titleWrap.appendChild(swatch);
    }

    const codeStrong = doc.createElement("strong");
    codeStrong.className = "ref-detail-code";
    codeStrong.textContent = item.code;

    const titleSpan = doc.createElement("span");
    titleSpan.className = "ref-detail-title";
    titleSpan.textContent = item.title;

    titleWrap.append(codeStrong, titleSpan);

    const badge = doc.createElement("span");
    badge.className = "ref-detail-badge";
    badge.textContent = item.badge;

    head.append(titleWrap, badge);
    this.detailEl.appendChild(head);

    // Summary prose
    const summaryEl = doc.createElement("p");
    summaryEl.className = "ref-detail-summary";
    summaryEl.textContent = item.summary;
    this.detailEl.appendChild(summaryEl);

    // Structured fields
    if (item.fields && item.fields.length > 0) {
      const grid = doc.createElement("div");
      grid.className = "ref-detail-fields";
      for (const f of item.fields) {
        const cell = doc.createElement("div");
        cell.className = "ref-detail-field";
        const lbl = doc.createElement("span");
        lbl.className = "ref-detail-field-label";
        lbl.textContent = f.label;
        const val = doc.createElement("span");
        val.className = f.mono ? "ref-detail-field-value is-mono" : "ref-detail-field-value";
        val.textContent = f.value;
        cell.append(lbl, val);
        grid.appendChild(cell);
      }
      this.detailEl.appendChild(grid);
    }

    // Addressing modes / bitfields table
    if (item.tableHeaders && item.tableRows && item.tableRows.length > 0) {
      const table = doc.createElement("table");
      table.className = "ref-detail-table";
      const thead = doc.createElement("thead");
      const trHead = doc.createElement("tr");
      for (const h of item.tableHeaders) {
        const th = doc.createElement("th");
        th.textContent = h;
        trHead.appendChild(th);
      }
      thead.appendChild(trHead);
      table.appendChild(thead);

      const tbody = doc.createElement("tbody");
      for (const r of item.tableRows) {
        const tr = doc.createElement("tr");
        if (r.insertText) {
          tr.className = "ref-detail-table-row is-insertable";
          tr.dataset.insertText = r.insertText;
          tr.title = `Double-click to insert "${r.insertText.trim()}" at cursor in the editor`;
          tr.addEventListener("dblclick", (e) => {
            e.preventDefault();
            this.triggerInsert(r.insertText!, tr);
          });
        }
        for (const c of r.cells) {
          const td = doc.createElement("td");
          td.textContent = c;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      this.detailEl.appendChild(table);
    }

    // Attributed multi-source commentaries (mist64/c64ref: STA, PRG, MS/CBM Source, Mapping the C64, Butterfield, MOS)
    if (item.commentaries && item.commentaries.length > 0) {
      const commSection = doc.createElement("div");
      commSection.className = "ref-commentaries";

      const commHeader = doc.createElement("div");
      commHeader.className = "ref-commentaries-header";
      commHeader.textContent = `Reference Commentary (${item.commentaries.length} ${item.commentaries.length === 1 ? "source" : "sources"})`;
      commSection.appendChild(commHeader);

      const commList = doc.createElement("div");
      commList.className = "ref-commentaries-list";
      for (const c of item.commentaries) {
        const card = doc.createElement("div");
        card.className = `ref-commentary-card is-source-${c.sourceId}`;

        const top = doc.createElement("div");
        top.className = "ref-commentary-top";

        const badgeEl = doc.createElement("span");
        badgeEl.className = "ref-commentary-source";
        badgeEl.textContent = c.sourceName;
        top.appendChild(badgeEl);

        if (c.citation) {
          const citeEl = doc.createElement("span");
          citeEl.className = "ref-commentary-cite";
          citeEl.textContent = c.citation;
          top.appendChild(citeEl);
        }

        const bodyEl = doc.createElement("p");
        bodyEl.className = "ref-commentary-body";
        bodyEl.textContent = c.body;

        card.append(top, bodyEl);
        commList.appendChild(card);
      }
      commSection.appendChild(commList);
      this.detailEl.appendChild(commSection);
    }

    // Example / snippet
    if (item.snippet) {
      const snippetBox = doc.createElement("div");
      snippetBox.className = "ref-detail-snippet-box";

      const snippetHeader = doc.createElement("div");
      snippetHeader.className = "ref-detail-snippet-header";
      const lbl = doc.createElement("span");
      lbl.textContent = "Example / Syntax";

      const btnWrap = doc.createElement("span");
      btnWrap.className = "ref-snippet-actions";

      const insertBtn = doc.createElement("button");
      insertBtn.type = "button";
      insertBtn.className = "btn ref-insert-btn";
      insertBtn.textContent = "Insert";
      insertBtn.title = "Insert example at cursor in the active source editor";
      insertBtn.addEventListener("click", () => {
        this.triggerInsert(item.snippet || "", insertBtn);
      });

      const copyBtn = doc.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn ref-copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(item.snippet || "").catch(() => {});
        }
        copyBtn.textContent = "Copied";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1200);
      });

      btnWrap.append(insertBtn, copyBtn);
      snippetHeader.append(lbl, btnWrap);

      const pre = doc.createElement("pre");
      pre.className = "ref-detail-snippet";
      pre.textContent = item.snippet;

      snippetBox.append(snippetHeader, pre);
      this.detailEl.appendChild(snippetBox);
    }
  }
}
