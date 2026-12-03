import { SupportedAssemblerId, WorkspaceLanguage } from "./workspaceconfig";

export interface WorkspaceLanguageInfo {
    id: WorkspaceLanguage;
    label: string;
    defaultToolchain: SupportedAssemblerId;
}

export interface WorkspaceToolchainInfo {
    id: SupportedAssemblerId;
    label: string;
    languages: WorkspaceLanguage[];
    defaultMainExt: Record<string, string>;
    headerExt: string;
    remote?: boolean;
}

export const WORKSPACE_LANGUAGES: WorkspaceLanguageInfo[] = [
    { id: "asm", label: "6502 Assembly", defaultToolchain: "64tass" },
    { id: "c", label: "C", defaultToolchain: "cc65" },
    { id: "cpp", label: "C++", defaultToolchain: "oscar64" },
    { id: "wiz", label: "Wiz", defaultToolchain: "wiz" },
    { id: "rust", label: "Rust (urust)", defaultToolchain: "urust" },
];

export const WORKSPACE_TOOLCHAINS: WorkspaceToolchainInfo[] = [
    {
        id: "64tass",
        label: "64tass (Turbo Assembler Macro)",
        languages: ["asm"],
        defaultMainExt: { asm: ".tass" },
        headerExt: ".tass",
    },
    {
        id: "dasm",
        label: "DASM",
        languages: ["asm"],
        defaultMainExt: { asm: ".dasm" },
        headerExt: ".inc",
    },
    {
        id: "acme",
        label: "ACME",
        languages: ["asm"],
        defaultMainExt: { asm: ".acme" },
        headerExt: ".acme",
    },
    {
        id: "ca65",
        label: "ca65 + ld65 (cc65 suite)",
        languages: ["asm"],
        defaultMainExt: { asm: ".s" },
        headerExt: ".inc",
    },
    {
        id: "xa",
        label: "XA (6502 Cross Assembler)",
        languages: ["asm"],
        defaultMainExt: { asm: ".xa" },
        headerExt: ".xa",
    },
    {
        id: "cc65",
        label: "cc65",
        languages: ["c"],
        defaultMainExt: { c: ".c" },
        headerExt: ".h",
    },
    {
        id: "oscar64",
        label: "Oscar64 (Optimizing C / C++)",
        languages: ["c", "cpp"],
        defaultMainExt: { c: ".c", cpp: ".cpp" },
        headerExt: ".h",
    },
    {
        id: "sdcc",
        label: "SDCC (mos6502)",
        languages: ["c"],
        defaultMainExt: { c: ".c" },
        headerExt: ".h",
    },
    {
        id: "remote:llvm-mos",
        label: "LLVM-MOS (Server toolchain)",
        languages: ["c", "cpp"],
        defaultMainExt: { c: ".c", cpp: ".cpp" },
        headerExt: ".h",
        remote: true,
    },
    {
        id: "wiz",
        label: "Wiz",
        languages: ["wiz"],
        defaultMainExt: { wiz: ".wiz" },
        headerExt: ".wiz",
    },
    {
        id: "urust",
        label: "urust (6502 Subset Rust)",
        languages: ["rust"],
        defaultMainExt: { rust: ".rs" },
        headerExt: ".rs",
    },
];

export function getToolchainsForLanguage(language: WorkspaceLanguage): WorkspaceToolchainInfo[] {
    return WORKSPACE_TOOLCHAINS.filter((t) => t.languages.includes(language));
}

export function getDefaultMainFilename(
    language: WorkspaceLanguage,
    toolchain: SupportedAssemblerId,
    stem = "main"
): string {
    const info = WORKSPACE_TOOLCHAINS.find((t) => t.id === toolchain);
    const ext = info?.defaultMainExt[language] || Object.values(info?.defaultMainExt || {})[0] || ".tass";
    const cleanStem = (stem || "main").replace(/\.[^./\\]+$/, "") || "main";
    return cleanStem + ext;
}

export function getStarterSourceForToolchain(
    toolchain: SupportedAssemblerId,
    language: WorkspaceLanguage,
    projectName = "C64 Project"
): string {
    const banner = projectName.toUpperCase().replace(/[^A-Z0-9 !._-]/g, "").slice(0, 28) || "HELLO C64!";
    switch (toolchain) {
        case "64tass":
            return `; ${banner} (64tass)
* = $0801
\t.word (+), 10
\t.null $9e, format("%d", Start)
+\t.word 0

Start
\tlda #$0e
\tsta $d020
\tlda #$06
\tsta $d021
\tjsr $e544
\tldy #0
Loop
\tlda Message,y
\tbeq Done
\tsta $0400 + 40 * 12 + 6,y
\tlda #$01
\tsta $d800 + 40 * 12 + 6,y
\tiny
\tbne Loop
Done
\tjmp Done

Message
\t.enc "screen"
\t.text "${banner}", 0
\t.enc "none"
`;
        case "dasm":
            return `\tprocessor 6502
\t.org $07ff
\t.word $0801
\t.org $0801
\t.word BasicEnd, 10
\t.byte $9e, " 2062", 0
BasicEnd:
\t.word 0

Start:
\tlda #$0e
\tsta $d020
\tjsr $e544
\tldy #0
.Loop:
\tlda Message,y
\tbeq .Done
\tjsr $ffd2
\tiny
\tbne .Loop
.Done:
\tjmp .Done

Message:
\t.byte "${banner}", 13, 0
`;
        case "acme":
            return `; ${banner} (ACME)
* = $0801
\t!word BasicEnd, 10
\t!byte $9e
\t!text "2061"
\t!byte 0
BasicEnd:
\t!word 0

Start:
\tlda #$0e
\tsta $d020
\tjsr $e544
\tldy #0
Loop:
\tlda Message,y
\tbeq Done
\tsta $0400 + 40 * 12 + 6,y
\tiny
\tbne Loop
Done:
\tjmp Done

Message:
\t!scr "${banner.toLowerCase()}", 0
`;
        case "ca65":
            return `; ${banner} (ca65 + ld65)
.forceimport __STARTUP__
.export _main

.segment "CODE"
.proc _main
\tlda #$0e
\tsta $d020
\tjsr $e544
\tldy #$00
loop:
\tlda message,y
\tbeq done
\tjsr $ffd2
\tiny
\tbne loop
done:
\tjmp done
.endproc

.segment "RODATA"
message:
\t.byte "${banner}", 13, 0
`;
        case "xa":
            return `; ${banner} (XA)
* = $07ff
\t.word $0801
* = $0801
\t.word BasicEnd
\t.word 10
\t.byt $9e, "2061", 0
BasicEnd
\t.word 0

Start
\tlda #$0e
\tsta $d020
\tjsr $e544
\tldy #0
Loop
\tlda Message,y
\tbeq Done
\tjsr $ffd2
\tiny
\tbne Loop
Done
\tjmp Done

Message
\t.asc "${banner}"
\t.byt 13, 0
`;
        case "sdcc":
            return `#include <stdint.h>

#define SCREEN     ((volatile uint8_t *)0x0400)
#define COLOR_RAM  ((volatile uint8_t *)0xd800)
#define BORDER     (*(volatile uint8_t *)0xd020)
#define BACKGROUND (*(volatile uint8_t *)0xd021)

const uint8_t message[] = { 8, 5, 12, 12, 15, 32, 3, 54, 52 };

void main(void) {
    uint16_t i;
    BORDER = 14;
    BACKGROUND = 6;
    for (i = 0; i < 1000; i++) {
        SCREEN[i] = 32;
        COLOR_RAM[i] = 1;
    }
    for (i = 0; i < sizeof(message); i++) {
        SCREEN[12 * 40 + 15 + i] = message[i];
    }
    for (;;) {}
}
`;
        case "oscar64":
            if (language === "cpp") {
                return `#include <stdio.h>
#include <conio.h>
#include <c64/vic.h>

int main(void) {
    vic.color_border = VCOL_LT_BLUE;
    vic.color_back = VCOL_BLUE;
    clrscr();
    textcolor(VCOL_WHITE);
    gotoxy(8, 12);
    printf(p"${banner}");
    for (;;) {
        vic_waitFrame();
    }
    return 0;
}
`;
            }
            return `#include <stdio.h>
#include <conio.h>

int main(void) {
    clrscr();
    textcolor(COLOR_LT_BLUE);
    gotoxy(8, 12);
    putchar(14);
    printf(p"${banner}");
    for (;;) {}
    return 0;
}
`;
        case "remote:llvm-mos":
            return `#include <stdio.h>

int main(void) {
    puts("${banner}");
    for (;;) {}
    return 0;
}
`;
        case "wiz":
            return `bank zeropage @ 0x02 : [vardata; 254];
bank textscrn @ 0x0400 : [vardata; 0x0400];
bank prghdr @ 0x07ff : [prgdata; 2];
bank prg @ 0x0801 : [varinitdata; 0x7000];

in textscrn {
    var scrn : [u8; 40 * 25];
}

in prghdr {
    const prgstart : u16 = 0x0801;
}

in prg {
    namespace prgheader {
        const nextline = &BASIC_END;
        const linenum : u16 = 10;
        const sysstmt = "\\x9e 2062\\0";
    BASIC_END:
        const hdrend : u16 = 0;
    }
    *(0xd020 as *u8) = a = 14;
    *(0xd021 as *u8) = a = 6;
    for x in 0..255 {
        a = message[x];
        break if zero;
        a += 0xc0;
        (&scrn[40 * 12 + 8])[x] = a;
    }
    while true {}
    const message = "${banner}\\0";
}
`;
        case "urust":
            return `fn main() {
    let border = 0xd020 as *mut u8;
    unsafe {
        *border = 14;
    }
    loop {}
}
`;
        case "cc65":
        default:
            return `#include <conio.h>
#include <c64.h>
#include <cbm_petscii_charmap.h>

int main(void) {
    VIC.bordercolor = COLOR_LIGHTBLUE;
    VIC.bgcolor0 = COLOR_BLUE;
    textcolor(COLOR_WHITE);
    clrscr();
    cputsxy(8, 12, "${banner}");
    for (;;) {}
    return 0;
}
`;
    }
}

export type WorkspaceNewFileKind = "source" | "header" | "asm" | "data";

export interface NewFileKindOption {
    kind: WorkspaceNewFileKind;
    label: string;
    description: string;
    defaultExtension(language: WorkspaceLanguage, toolchain: SupportedAssemblerId): string;
    initialContent(filename: string, language: WorkspaceLanguage, toolchain: SupportedAssemblerId): string;
}

export const NEW_FILE_KIND_OPTIONS: NewFileKindOption[] = [
    {
        kind: "source",
        label: "Source file",
        description: "Primary code module for the workspace language",
        defaultExtension(language, toolchain) {
            return getDefaultMainFilename(language, toolchain, "module").replace(/^module/, "");
        },
        initialContent(filename, language) {
            if (language === "c" || language === "cpp") {
                return `// ${filename}\n\n`;
            }
            if (language === "rust") {
                return `// ${filename}\n\n`;
            }
            if (language === "wiz") {
                return `// ${filename}\n\n`;
            }
            return `; ${filename}\n\n`;
        },
    },
    {
        kind: "header",
        label: "Header / Include",
        description: "Declarations, constants, or shared macros",
        defaultExtension(_language, toolchain) {
            const info = WORKSPACE_TOOLCHAINS.find((t) => t.id === toolchain);
            return info?.headerExt || ".h";
        },
        initialContent(filename, language) {
            if (language === "c" || language === "cpp") {
                const guard = filename
                    .replace(/^.*\//, "")
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "_") + "_";
                return `#ifndef ${guard}\n#define ${guard}\n\n#endif\n`;
            }
            return `; ${filename}\n\n`;
        },
    },
    {
        kind: "asm",
        label: "Assembly routine",
        description: "6502 assembly module (.tass, .s, .dasm, .acme)",
        defaultExtension(_language, toolchain) {
            if (toolchain === "cc65" || toolchain === "ca65") return ".s";
            if (toolchain === "dasm") return ".dasm";
            if (toolchain === "acme") return ".acme";
            if (toolchain === "xa") return ".xa";
            return ".tass";
        },
        initialContent(filename) {
            return `; ${filename}\n\n`;
        },
    },
    {
        kind: "data",
        label: "Config / Notes",
        description: "Linker config, documentation, or JSON data (.cfg, .md, .txt)",
        defaultExtension() {
            return ".md";
        },
        initialContent(filename) {
            if (filename.endsWith(".md")) {
                const title = filename.replace(/^.*\//, "").replace(/\.md$/i, "");
                return `# ${title}\n\n`;
            }
            return "";
        },
    },
];

export function slugifyWorkspaceName(name: string): string {
    const base = String(name || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .replace(/^([._-])/, "ws$1");
    return (base || "new-workspace").slice(0, 64);
}
