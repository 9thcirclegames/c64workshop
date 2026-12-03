import assert from "assert";
import { describe, it } from "mocha";
import {
  C64_COLOR_PALETTE,
  filterReferenceItems,
  getReferenceSections,
  resolveReferenceSectionId,
} from "../../src/common/c64reference";
import { ReferencePaneView } from "../../src/ide/views/referenceview";

const { JSDOM } = require("jsdom");

describe("C64 Reference catalog & ReferencePaneView", function () {
  it("provides grouped reference catalogs and filters across single or all sections", function () {
    const sections = getReferenceSections();
    assert.ok(sections.length >= 8);
    assert.strictEqual(C64_COLOR_PALETTE.length, 16);
    assert.strictEqual(resolveReferenceSectionId("#reference/memory-map"), "memory-map");
    assert.strictEqual(resolveReferenceSectionId("unknown-sec"), "all");

    const borderMatches = filterReferenceItems("memory-map", "VIC-II", "$D020");
    assert.strictEqual(borderMatches.length, 1);
    assert.strictEqual(borderMatches[0].title, "VIC_BORDERCOLOR");
    assert.strictEqual(borderMatches[0].insertText, "$D020");
    assert.ok((borderMatches[0].commentaries || []).length >= 2);

    const r6510Matches = filterReferenceItems("memory-map", "CPU", "$0001");
    assert.strictEqual(r6510Matches.length, 1);
    assert.strictEqual((r6510Matches[0].commentaries || []).length, 5, "R6510 carries all 5 mist64/c64ref commentaries");

    const kernalSec = sections.find((s) => s.id === "kernal-rom");
    assert.ok(kernalSec);
    assert.strictEqual(kernalSec!.items.length, 39, "includes all 39 standard C64 KERNAL routines ($FF81-$FFF3)");

    const crossMatches = filterReferenceItems("all", "all", "CHROUT");
    assert.ok(crossMatches.some((m) => m.sectionId === "kernal-rom"));
  });

  it("renders ReferencePaneView with grouped <select> catalog, sub-filter, search and detail view", function () {
    const dom = new JSDOM("<!doctype html><html><body><div id=\"ref_host\"></div></body></html>");
    const oldDocument = global.document;
    const oldWindow = (global as any).window;
    global.document = dom.window.document;
    (global as any).window = dom.window;
    try {
      const inserted: string[] = [];
      const host = dom.window.document.getElementById("ref_host") as HTMLElement;
      const view = new ReferencePaneView({
        initialSectionId: "asm-directives",
        defaultDialect: "64tass",
        onInsertText: (text) => inserted.push(text),
      });
      view.mount(host);

      const sectionSelect = host.querySelector(".ref-section-select") as HTMLSelectElement;
      const subSelect = host.querySelector(".ref-subfilter-select") as HTMLSelectElement;
      assert.strictEqual(sectionSelect.value, "asm-directives");
      assert.strictEqual(subSelect.value, "64tass", "preselects active project dialect");

      // Switch to VIC-II 16-Color Palette and check swatch selection + double-click insert
      view.openSection("colors-vic2");
      const colorGrid = host.querySelector(".ref-color-grid") as HTMLElement;
      assert.strictEqual(colorGrid.hidden, false);
      const swatches = colorGrid.querySelectorAll<HTMLButtonElement>(".ref-color-swatch");
      assert.strictEqual(swatches.length, 16);
      swatches[14].click(); // Light Blue ($0E)
      const detailCode = host.querySelector(".ref-detail-code");
      assert.ok(detailCode?.textContent?.includes("$0E"));
      swatches[14].dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "$0E");

      // Switch to memory-map and filter for $D011 (which has bitfields table + mist64/c64ref commentaries)
      view.openSection("memory-map");
      view.setFilterQuery("$D011");
      const rows = host.querySelectorAll<HTMLElement>(".ref-list-row");
      assert.strictEqual(rows.length, 1);
      rows[0].dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "$D011", "double-clicking memory row inserts hex address");

      const tableRows = host.querySelectorAll<HTMLElement>(".ref-detail-table tbody tr");
      assert.strictEqual(tableRows.length, 6, "$D011 should display its 6 bitfield descriptions");
      const commCards = host.querySelectorAll(".ref-commentary-card");
      assert.strictEqual(commCards.length, 2, "$D011 displays PRG and Mapping the C64 commentaries");
      // Bit 4 (DEN) is index 2 -> #%00010000
      tableRows[2].dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "#%00010000", "double-clicking bitfield row inserts binary mask");

      // Switch to opcodes-6502, filter for LDA, double-click master row and Immediate addressing mode row
      view.openSection("opcodes-6502");
      view.setFilterQuery("LDA");
      const ldaRow = host.querySelector<HTMLElement>(".ref-list-row");
      assert.ok(ldaRow);
      ldaRow!.dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "lda ");

      const modeRows = host.querySelectorAll<HTMLElement>(".ref-detail-table tbody tr");
      assert.ok(modeRows.length >= 1);
      modeRows[0].dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "lda #$nn");

      // Switch to petscii-codes and double-click Clear Screen ($93)
      view.openSection("petscii-codes");
      view.setFilterQuery("$93");
      const clrRow = host.querySelector<HTMLElement>(".ref-list-row");
      assert.ok(clrRow);
      clrRow!.dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
      assert.strictEqual(inserted[inserted.length - 1], "$93");
    } finally {
      global.document = oldDocument;
      (global as any).window = oldWindow;
      dom.window.close();
    }
  });
});
