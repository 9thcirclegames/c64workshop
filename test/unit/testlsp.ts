import assert from "assert";
import { describe, it } from "mocha";
import { extractSymbols } from "../../src/common/symbols";
import {
  findDefinition,
  getCompletions,
  getHoverInfo,
  getSignatureHelp,
  IntelContext,
} from "../../src/common/lsp/intel";
import { lookupC64Address } from "../../src/common/lsp/c64memory";
import { getDirectivesForTool, getOpcodeInfo } from "../../src/common/lsp/knowledge6502";

describe("LSP Language Intelligence", function () {
  describe("Multi-dialect Symbol Extraction", function () {
    it("should extract ca65 procs, scopes, macros, equates, labels and semicolon doc comments", function () {
      const code = [
        "; Colore del bordo VIC-II",
        "BORDER_COLOR = $D020",
        "",
        "; Copia un byte da src a dst",
        ".macro copy_byte src, dst",
        "  lda src",
        "  sta dst",
        ".endmacro",
        "",
        ".proc init_screen",
        "  lda #$00",
        "@clear_loop: ; azzera la pagina",
        "  sta $0400,x",
        "  dex",
        "  bne @clear_loop",
        "  rts",
        ".endproc",
      ].join("\n");

      const syms = extractSymbols(code, "main.s", "6502", "project");
      const border = syms.find((s) => s.name === "BORDER_COLOR");
      assert.ok(border);
      assert.strictEqual(border.kind, "equate");
      assert.strictEqual(border.brief, "Colore del bordo VIC-II");

      const mac = syms.find((s) => s.name === "copy_byte");
      assert.ok(mac);
      assert.strictEqual(mac.kind, "macro");
      assert.strictEqual(mac.signature, ".macro copy_byte src, dst");
      assert.strictEqual(mac.brief, "Copia un byte da src a dst");

      const proc = syms.find((s) => s.name === "init_screen");
      assert.ok(proc);
      assert.strictEqual(proc.kind, "proc");

      const localLbl = syms.find((s) => s.name === "@clear_loop");
      assert.ok(localLbl);
      assert.strictEqual(localLbl.kind, "label");
      assert.strictEqual(localLbl.brief, "azzera la pagina");
    });

    it("should extract 64tass, ACME, DASM and XA constructs", function () {
      const tassCode = [
        "SCREEN := $0400",
        "set_vic .macro reg, val",
        "  lda #\\val",
        "  sta \\reg",
        ".endm",
        "main_loop .proc",
        "  rts",
        ".pend",
      ].join("\n");
      const tassSyms = extractSymbols(tassCode, "game.64tass", "6502", "project");
      assert.ok(tassSyms.find((s) => s.name === "SCREEN" && s.kind === "equate"));
      assert.ok(tassSyms.find((s) => s.name === "set_vic" && s.kind === "macro"));
      assert.ok(tassSyms.find((s) => s.name === "main_loop" && s.kind === "proc"));

      const acmeCode = [
        "!zone sprites",
        "!macro spr_pos .x, .y {",
        "  lda .x",
        "}",
      ].join("\n");
      const acmeSyms = extractSymbols(acmeCode, "spr.acme", "6502", "project");
      assert.ok(acmeSyms.find((s) => s.name === "sprites" && s.kind === "module"));
      assert.ok(acmeSyms.find((s) => s.name === "spr_pos" && s.kind === "macro"));

      const dasmCode = [
        "  mac sleep_cycles",
        "  nop",
        "  endm",
        "draw_frame subroutine",
        "  rts",
      ].join("\n");
      const dasmSyms = extractSymbols(dasmCode, "kern.dasm", "6502", "project");
      assert.ok(dasmSyms.find((s) => s.name === "sleep_cycles" && s.kind === "macro"));
      assert.ok(dasmSyms.find((s) => s.name === "draw_frame" && s.kind === "proc"));
    });

    it("should extract cc65, SDCC, Oscar64 and Wiz declarations with signatures", function () {
      const cHeader = [
        "/* Output a character to current channel */",
        "void __fastcall__ cbm_k_chrout (unsigned char c);",
        "__sfr __at(0xd020) VIC_BORDER;",
        "#define COLOR_WHITE 1",
        "struct __vic2 {",
        "  unsigned char spr0_x;",
        "};",
      ].join("\n");

      const cSyms = extractSymbols(cHeader, "/share/cc65/include/cbm.h", "text/x-csrc", "toolchain");
      const fn = cSyms.find((s) => s.name === "cbm_k_chrout");
      assert.ok(fn);
      assert.strictEqual(fn.kind, "func");
      assert.strictEqual(fn.signature, "void cbm_k_chrout(unsigned char c)");
      assert.strictEqual(fn.brief, "Output a character to current channel");

      const sfr = cSyms.find((s) => s.name === "VIC_BORDER");
      assert.ok(sfr);
      assert.strictEqual(sfr.kind, "var");

      const wizCode = [
        "namespace c64 {",
        "  let BORDER = 0xd020;",
        "  func clear_screen(fill_byte : u8) {",
        "  }",
        "}",
      ].join("\n");
      const wizSyms = extractSymbols(wizCode, "main.wiz", "text/x-wiz", "project");
      assert.ok(wizSyms.find((s) => s.name === "c64" && s.kind === "module"));
      assert.ok(wizSyms.find((s) => s.name === "BORDER" && s.kind === "var"));
      assert.ok(wizSyms.find((s) => s.name === "clear_screen" && s.kind === "func"));
    });

    it("associates cc65 header comments following a prototype with that prototype", function () {
      const code = 'char bgcolor(unsigned char c);\n/* Set the background color. */\n\nchar bordercolor(unsigned char c);\n/* Set the border color. */';
      const records = extractSymbols(code, 'conio.h', 'text/x-csrc', 'toolchain');
      assert.strictEqual(records.find(s => s.name === 'bgcolor')?.brief, 'Set the background color.');
      assert.strictEqual(records.find(s => s.name === 'bordercolor')?.brief, 'Set the border color.');
      assert.strictEqual(extractSymbols('unsigned char color(void);', 'a.h', 'text/x-csrc', 'toolchain')[0]?.signature, 'unsigned char color(void)');
    });

    it("does not mistake comment delimiters inside C strings for comments", function () {
      const code = 'const char *marker = "/*";\nvoid target(void);';
      assert.ok(extractSymbols(code, 'main.c', 'text/x-csrc', 'project').some(s => s.name === 'target'));
    });
  });

  describe("6502 Knowledge Base & C64 Memory Map", function () {
    it("should return opcode metadata and dialect directives", function () {
      const lda = getOpcodeInfo("lda");
      assert.ok(lda);
      assert.strictEqual(lda.mnemonic, "LDA");
      assert.strictEqual(lda.flags, "N Z");
      assert.ok(lda.modes.length >= 8);

      const acmeDirs = getDirectivesForTool("acme");
      assert.ok(acmeDirs.some((d) => d.name === "!byte"));
      assert.ok(acmeDirs.some((d) => d.name === "!zone"));

      const tassDirs = getDirectivesForTool("64tass");
      assert.ok(tassDirs.some((d) => d.name === ".proc"));
      assert.ok(tassDirs.some((d) => d.name === ".pend"));
    });

    it("should lookup C64 hardware registers and KERNAL vectors", function () {
      const border = lookupC64Address(0xd020);
      assert.ok(border);
      assert.strictEqual(border.chip, "VIC-II");
      assert.strictEqual(border.name, "VIC_BORDERCOLOR");

      const chrout = lookupC64Address(0xffd2);
      assert.ok(chrout);
      assert.strictEqual(chrout.chip, "KERNAL");
      assert.strictEqual(chrout.name, "CHROUT");
    });
  });

  describe("Autocomplete, Hover, Go to Definition & Signature Help", function () {
    const toolchainSyms = extractSymbols(
      [
        "/* Output a char */",
        "void __fastcall__ cbm_k_chrout (unsigned char c);",
        "/* Set file name */",
        "void __fastcall__ cbm_k_setnam (unsigned char len, const char* name);",
        "#define COLOR_BLUE 6",
      ].join("\n"),
      "/share/cc65/include/cbm.h",
      "text/x-csrc",
      "toolchain"
    );

    it("should complete 6502 opcodes, dialect directives, and operand symbols", function () {
      const doc = "BORDER = $D020\nstart:\n  ld\n  !by\n  sta BOR";
      const baseCtx: Omit<IntelContext, "pos"> = {
        docText: doc,
        filePath: "main.acme",
        editorStyle: "6502",
        toolId: "acme",
        platformId: "c64",
        projectSymbols: extractSymbols(doc, "main.acme", "6502", "project"),
        toolchainSymbols: [],
      };

      // Mnemonic slot: `  ld|`
      const mnemonicPos = doc.indexOf("  ld") + 4;
      const opComp = getCompletions({ ...baseCtx, pos: mnemonicPos });
      assert.ok(opComp);
      const opLabels = opComp.items.map((i) => i.label);
      assert.ok(opLabels.includes("lda"));
      assert.ok(opLabels.includes("ldx"));
      assert.ok(opLabels.includes("ldy"));

      // ACME directive slot: `  !by|`
      const dirPos = doc.indexOf("  !by") + 5;
      const dirComp = getCompletions({ ...baseCtx, pos: dirPos });
      assert.ok(dirComp);
      assert.ok(dirComp.items.some((i) => i.label === "!byte"));

      // Operand slot: `  sta BOR|`
      const operandPos = doc.length;
      const symComp = getCompletions({ ...baseCtx, pos: operandPos });
      assert.ok(symComp);
      assert.ok(symComp.items.some((i) => i.label === "BORDER"));
    });

    it("should complete C headers, toolchain functions and local variables", function () {
      const doc = '#include <cb\n#include <cbm.h>\nvoid main(void) {\n  unsigned char player_x = 10;\n  cbm_k_\n  play\n}';
      const baseCtx: Omit<IntelContext, "pos"> = {
        docText: doc,
        filePath: "main.c",
        editorStyle: "text/x-csrc",
        toolId: "cc65",
        platformId: "c64",
        projectSymbols: [],
        toolchainSymbols: toolchainSyms,
        includeFiles: ["/share/cc65/include/cbm.h", "/share/cc65/include/c64.h"],
      };

      // Header path completion
      const incPos = doc.indexOf("<cb") + 3;
      const incComp = getCompletions({ ...baseCtx, pos: incPos });
      assert.ok(incComp);
      assert.ok(incComp.items.some((i) => i.label === "cbm.h"));

      // Toolchain symbol completion
      const fnPos = doc.indexOf("cbm_k_") + 6;
      const fnComp = getCompletions({ ...baseCtx, pos: fnPos });
      assert.ok(fnComp);
      assert.ok(fnComp.items.some((i) => i.label === "cbm_k_chrout"));

      // Local variable completion
      const localPos = doc.indexOf("  play") + 6;
      const localComp = getCompletions({ ...baseCtx, pos: localPos });
      assert.ok(localComp);
      assert.ok(localComp.items.some((i) => i.label === "player_x"));
    });

    it("should provide hover info for opcodes, C64 hardware addresses, and symbols", function () {
      const doc = "BORDER = $D020\n  lda #$00\n  sta $D020\n  sta BORDER\n";
      const projectSymbols = extractSymbols(doc, "main.s", "6502", "project");
      const baseCtx: Omit<IntelContext, "pos"> = {
        docText: doc,
        filePath: "main.s",
        editorStyle: "6502",
        toolId: "ca65",
        platformId: "c64",
        projectSymbols,
        toolchainSymbols: [],
        symbolMap: { BORDER: 0xd020 },
        readMemory: (addr) => (addr === 0xd020 ? 0x0e : 0),
      };

      // Hover on `lda`
      const opHover = getHoverInfo({ ...baseCtx, pos: doc.indexOf("lda") + 1 });
      assert.ok(opHover);
      assert.strictEqual(opHover.kind, "opcode");
      assert.strictEqual(opHover.flags, "N Z");
      assert.ok(opHover.modes && opHover.modes.length > 0);

      // Hover on `$D020` address literal
      const addrHover = getHoverInfo({ ...baseCtx, pos: doc.indexOf("sta $D020") + 6 });
      assert.ok(addrHover);
      assert.strictEqual(addrHover.kind, "address");
      assert.strictEqual(addrHover.c64Hw?.name, "VIC_BORDERCOLOR");
      assert.strictEqual(addrHover.runtimeValue, undefined);

      // Hover on `BORDER` symbol (resolves both symbol definition and C64 HW register!)
      const symHover = getHoverInfo({ ...baseCtx, pos: doc.indexOf("sta BORDER") + 6 });
      assert.ok(symHover);
      assert.strictEqual(symHover.kind, "symbol");
      assert.strictEqual(symHover.c64Hw?.name, "VIC_BORDERCOLOR");
      assert.strictEqual(symHover.definition?.file, "main.s");
      assert.strictEqual(symHover.definition?.line, 1);
    });

    it("does not read C64 I/O registers or treat immediate values as addresses", function () {
      const doc = "IOREG = $DC0D\n  lda #$10\n  lda $DC0D\n  lda IOREG";
      const reads: number[] = [];
      const ctx: Omit<IntelContext, "pos"> = {
        docText: doc, filePath: "main.s", editorStyle: "6502", toolId: "ca65",
        platformId: "c64", projectSymbols: [], toolchainSymbols: [],
        symbolMap: { IOREG: 0xdc0d },
        readMemory: addr => { reads.push(addr); return 0; },
        inspectSymbol: () => { throw new Error("must not inspect an I/O register"); },
      };
      const immediate = getHoverInfo({ ...ctx, pos: doc.indexOf("#$10") + 2 });
      assert.strictEqual(immediate?.badge, "imm");
      assert.ok(getHoverInfo({ ...ctx, pos: doc.indexOf("$DC0D", doc.indexOf("lda")) + 2 }));
      assert.ok(getHoverInfo({ ...ctx, pos: doc.lastIndexOf("IOREG") + 2 }));
      assert.deepStrictEqual(reads, []);
    });

    it("recognizes C-style immediate hexadecimal operands", function () {
      const doc = '  lda #0xD020';
      const hover = getHoverInfo({ docText: doc, pos: doc.length - 2, filePath: 'main.s',
        editorStyle: '6502', platformId: 'c64', projectSymbols: [], toolchainSymbols: [] });
      assert.strictEqual(hover?.badge, 'imm');
      assert.strictEqual(hover?.c64Hw, undefined);
    });

    it("does not offer editor actions inside multiline C comments", function () {
      const doc = 'void target(void);\n/*\n#include <other.h>\ntarget\n*/';
      const ctx: IntelContext = { docText: doc, pos: doc.lastIndexOf('target') + 4,
        filePath: 'main.c', editorStyle: 'text/x-csrc', projectSymbols: [], toolchainSymbols: [] };
      assert.strictEqual(getCompletions(ctx), null);
      assert.strictEqual(getHoverInfo(ctx), null);
      assert.strictEqual(findDefinition(ctx), null);
      assert.strictEqual(findDefinition({ ...ctx, pos: doc.indexOf('other.h') + 2 }), null);
    });

    it("does not resolve symbols inside C strings", function () {
      const doc = 'void target(void);\nconst char *s = "target";';
      const ctx: IntelContext = { docText: doc, pos: doc.lastIndexOf('target') + 4,
        filePath: 'main.c', editorStyle: 'text/x-csrc', projectSymbols: [], toolchainSymbols: [] };
      assert.strictEqual(getCompletions(ctx), null);
      assert.strictEqual(getHoverInfo(ctx), null);
      assert.strictEqual(findDefinition(ctx), null);
    });

    it("ignores commas in string literals when counting function arguments", function () {
      const doc = 'void fn(char *a, int b, int c);\nvoid main(void) { fn("one,two", 1';
      const help = getSignatureHelp({ docText: doc, pos: doc.length, filePath: 'main.c',
        editorStyle: 'text/x-csrc', projectSymbols: [], toolchainSymbols: [] });
      assert.strictEqual(help?.activeParameter, 1);
    });

    it("resolves a local declaration only inside its own C scope", function () {
      const doc = 'void first(void) {\n int score;\n}\nvoid second(void) {\n int score;\n score = 1;\n}\nvoid third(void) {\n score = 2;\n}';
      const ctx: IntelContext = { docText: doc, pos: doc.indexOf('score = 1') + 2,
        filePath: 'main.c', editorStyle: 'text/x-csrc', projectSymbols: [], toolchainSymbols: [] };
      assert.strictEqual(findDefinition(ctx)?.line, 5);
      assert.strictEqual(findDefinition({ ...ctx, pos: doc.indexOf('score = 2') + 2 }), null);
    });

    it("should resolve Go to Definition for project symbols, toolchain headers and #include lines", function () {
      const doc = '#include <cbm.h>\nvoid helper(void) {}\nvoid main(void) {\n  helper();\n  cbm_k_chrout(65);\n}\n';
      const projectSymbols = extractSymbols(doc, "main.c", "text/x-csrc", "project");
      const baseCtx: Omit<IntelContext, "pos"> = {
        docText: doc,
        filePath: "main.c",
        editorStyle: "text/x-csrc",
        toolId: "cc65",
        platformId: "c64",
        projectSymbols,
        toolchainSymbols: toolchainSyms,
      };

      // Definition of #include <cbm.h>
      const incDef = findDefinition({ ...baseCtx, pos: 5 });
      assert.ok(incDef);
      assert.strictEqual(incDef.kind, "include");
      assert.strictEqual(incDef.file, "cbm.h");
      assert.strictEqual(incDef.system, true);

      // Definition of `helper()` in project
      const projDef = findDefinition({ ...baseCtx, pos: doc.indexOf("  helper()") + 4 });
      assert.ok(projDef);
      assert.strictEqual(projDef.kind, "symbol");
      assert.strictEqual(projDef.source, "project");
      assert.strictEqual(projDef.file, "main.c");
      assert.strictEqual(projDef.line, 2);

      // Definition of `cbm_k_chrout` in toolchain header
      const toolDef = findDefinition({ ...baseCtx, pos: doc.indexOf("cbm_k_chrout") + 4 });
      assert.ok(toolDef);
      assert.strictEqual(toolDef.kind, "symbol");
      assert.strictEqual(toolDef.source, "toolchain");
      assert.strictEqual(toolDef.file, "/share/cc65/include/cbm.h");
      assert.strictEqual(toolDef.line, 2);
    });

    it("should compute Signature Help and active parameter index for C functions and assembly macros", function () {
      const cDoc = '#include <cbm.h>\nvoid main(void) {\n  cbm_k_setnam(4, "TEST");\n}';
      const callIdx = cDoc.indexOf('"TEST"');
      const sig = getSignatureHelp({
        docText: cDoc,
        pos: callIdx,
        filePath: "main.c",
        editorStyle: "text/x-csrc",
        toolId: "cc65",
        platformId: "c64",
        projectSymbols: [],
        toolchainSymbols: toolchainSyms,
      });
      assert.ok(sig);
      assert.strictEqual(sig.name, "cbm_k_setnam");
      assert.strictEqual(sig.activeParameter, 1);
      assert.deepStrictEqual(sig.parameters, ["unsigned char len", "const char* name"]);

      const asmDoc = ".macro poke addr, val\n  lda #val\n  sta addr\n.endmacro\n  poke $d020, $01";
      const asmSyms = extractSymbols(asmDoc, "main.s", "6502", "project");
      const asmSig = getSignatureHelp({
        docText: asmDoc,
        pos: asmDoc.length,
        filePath: "main.s",
        editorStyle: "6502",
        toolId: "ca65",
        platformId: "c64",
        projectSymbols: asmSyms,
        toolchainSymbols: [],
      });
      assert.ok(asmSig);
      assert.strictEqual(asmSig.name, "poke");
      assert.strictEqual(asmSig.activeParameter, 1);
      assert.deepStrictEqual(asmSig.parameters, ["addr", "val"]);
    });
  });
});
