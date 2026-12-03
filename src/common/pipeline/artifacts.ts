import { parseD64Directory, validateD64, validateDbg, validatePrg, validateVs } from "../contract";
import { ArtifactEntry, BuildArtifacts, CodeListingMap, CrunchReport } from "../workertypes";
import { buildD64Image, D64BuildFile } from "./d64builder";
import {
    DEFAULT_USER_WORKSPACE_CATEGORY,
    serializeWorkspaceConfig,
    WorkspaceDiskConfig,
    WorkspaceOutputConfig,
} from "./workspaceconfig";

export function formatD64DirectoryPreview(bytes: Uint8Array): string {
    try {
        const info = parseD64Directory(bytes);
        const lines: string[] = [
            `0 "${info.diskName.padEnd(16, " ")}" ${info.diskId} ${info.dosType}`,
        ];
        for (const e of info.entries) {
            const blocks = String(e.sizeInBlocks).padEnd(5, " ");
            const quoted = `"${e.name}"`.padEnd(18, " ");
            const lock = e.locked ? "<" : " ";
            const closed = e.closed ? " " : "*";
            lines.push(`${blocks}${quoted}${closed}${e.fileType}${lock}`);
        }
        lines.push(`${info.freeBlocks} BLOCKS FREE.`);
        return lines.join("\n");
    } catch (err: any) {
        return `Invalid D64 image: ${err?.message || err}`;
    }
}

export function generateDefaultWorkspaceJson(
    mainPath: string,
    assembler: string,
    options?: { name?: string; category?: string }
): string {
    const stem = (mainPath || "main").replace(/^.*\//, "").replace(/\.[^.]+$/, "") || "main";
    return serializeWorkspaceConfig({
        name: options?.name || stem,
        category: options?.category || DEFAULT_USER_WORKSPACE_CATEGORY,
        main: mainPath || "main.tass",
        assembler: assembler || "64tass",
        flags: [],
        defines: [],
        crunch: {
            enabled: false,
            mode: "sfx",
            target: "sys",
        },
        disk: {
            enabled: true,
            name: stem.toUpperCase().slice(0, 16),
            id: "64",
            prgName: stem.toUpperCase().slice(0, 16),
            tracks: 35,
            files: [],
        },
        output: {
            dir: "build",
            basename: stem,
            prg: true,
            dbg: true,
            vs: true,
            d64: true,
        },
    });
}

export interface DbgGenerationOptions {
    mainPath: string;
    listings?: CodeListingMap;
    symbolmap?: { [sym: string]: number };
    prg: Uint8Array;
}

export interface VsGenerationOptions {
    symbolmap?: { [sym: string]: number };
    fallbackAddress?: number;
}

export interface BuildArtifactsInput {
    basename: string;
    mainPath: string;
    assembler: string;
    rawOutput: Uint8Array;
    origin?: number;
    listings?: CodeListingMap;
    symbolmap?: { [sym: string]: number };
    crunch?: CrunchReport;
    diskConfig?: WorkspaceDiskConfig | null;
    extraDiskFiles?: D64BuildFile[];
    outputConfig?: Partial<WorkspaceOutputConfig>;
    workspaceConfigPath?: string;
}

function hex4(addr: number): string {
    return (addr & 0xffff).toString(16).toLowerCase().padStart(4, "0");
}

function escapeXmlAttr(s: string): string {
    return s
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function sanitizeLabelName(name: string): string {
    const cleaned = name.replace(/^\.+/, "").replace(/[^A-Za-z0-9_.$@]/g, "_");
    if (!cleaned) return "_sym";
    return /^[A-Za-z_.$@]/.test(cleaned) ? cleaned : "_" + cleaned;
}

/**
 * Ensure the binary has a valid 2-byte little-endian C64 `.prg` load address header.
 * Tools like `64tass --cbm-prg` and `cc65`/`ld65` already prepend the 2-byte header;
 * tools like `xa` or `acme` (without explicit `!word` header in source) may emit raw bytes
 * with `origin` set.
 */
export function ensureValidPrg(rawOutput: Uint8Array, origin?: number): Uint8Array {
    if (!rawOutput || rawOutput.length === 0) {
        const addr = origin !== undefined ? origin & 0xffff : 0x0801;
        return new Uint8Array([addr & 0xff, (addr >> 8) & 0xff, 0x60]);
    }
    if (rawOutput.length >= 3) {
        const headerAddr = rawOutput[0] | (rawOutput[1] << 8);
        const payloadLen = rawOutput.length - 2;
        if (origin !== undefined && headerAddr !== origin && origin + rawOutput.length <= 0x10000) {
            // Raw binary without 2-byte load-address prefix
            const prefixed = new Uint8Array(rawOutput.length + 2);
            prefixed[0] = origin & 0xff;
            prefixed[1] = (origin >> 8) & 0xff;
            prefixed.set(rawOutput, 2);
            if (validatePrg(prefixed).valid) {
                return prefixed;
            }
        }
        if (headerAddr + payloadLen <= 0x10000 && validatePrg(rawOutput).valid) {
            return rawOutput;
        }
    }
    const loadAddr = origin !== undefined && origin >= 0 && origin + rawOutput.length <= 0x10000 ? origin : 0x0801;
    const maxPayload = Math.min(rawOutput.length, 0x10000 - loadAddr);
    const out = new Uint8Array(2 + Math.max(1, maxPayload));
    out[0] = loadAddr & 0xff;
    out[1] = (loadAddr >> 8) & 0xff;
    if (maxPayload > 0) {
        out.set(rawOutput.subarray(0, maxPayload), 2);
    } else {
        out[2] = 0x60; // RTS fallback
    }
    return out;
}

/**
 * Generate a KickAssembler-compatible `<C64debugger version="1.0">` `.dbg` XML document
 * from the worker's listings, symbol map, and `.prg` image.
 */
export function generateDbgXml(options: DbgGenerationOptions): string {
    const prgCheck = validatePrg(options.prg);
    const defaultLoad = prgCheck.valid ? prgCheck.value.loadAddress : 0x0801;
    const defaultEnd = prgCheck.valid ? prgCheck.value.endAddress : defaultLoad;

    const sourceFiles: string[] = [];
    const sourceIndexMap = new Map<string, number>();
    const addSource = (path: string): number => {
        const clean = (path || options.mainPath || "main.asm")
            .replace(/[\r\n\0]+/g, " ")
            .replace(/,/g, "_")
            .trim() || "main.asm";
        let idx = sourceIndexMap.get(clean);
        if (idx === undefined) {
            idx = sourceFiles.length;
            sourceIndexMap.set(clean, idx);
            sourceFiles.push(clean);
        }
        return idx;
    };

    addSource(options.mainPath || "main.asm");

    const spanLines: string[] = [];
    if (options.listings) {
        for (const [lstKey, lst] of Object.entries(options.listings)) {
            if (!lst || !Array.isArray(lst.lines)) continue;
            for (const line of lst.lines) {
                if (line.offset == null || line.offset < 0 || line.offset > 0xffff) continue;
                const fileIdx = addSource(line.path || lstKey || options.mainPath);
                const startAddr = line.offset & 0xffff;
                let byteLen = 1;
                if (line.insns) {
                    const hexBytes = line.insns.trim().split(/\s+/).filter((t) => /^[0-9a-f]{2}$/i.test(t));
                    if (hexBytes.length > 0) byteLen = hexBytes.length;
                }
                const endAddr = Math.min(0xffff, Math.max(startAddr, startAddr + byteLen - 1));
                const line1 = Math.max(1, line.line || 1);
                const line2 = line1;
                const col1 = line.start != null && line.start >= 0 ? line.start + 1 : 1;
                const col2 = line.end != null && line.end >= col1 ? line.end : Math.max(col1, 1);
                spanLines.push(
                    `$${hex4(startAddr)},$${hex4(endAddr)},${fileIdx},${line1},${col1},${line2},${col2}`
                );
            }
        }
    }

    if (spanLines.length === 0) {
        spanLines.push(`$${hex4(defaultLoad)},$${hex4(defaultEnd)},0,1,1,1,1`);
    }

    const labelLines: string[] = [];
    const seenLabels = new Set<string>();
    if (options.symbolmap) {
        const sorted = Object.entries(options.symbolmap)
            .filter(([, addr]) => typeof addr === "number" && Number.isInteger(addr) && addr >= 0 && addr <= 0xffff)
            .sort((a, b) => a[1] - b[1]);
        for (const [rawName, addr] of sorted) {
            const name = sanitizeLabelName(rawName);
            if (seenLabels.has(name)) continue;
            seenLabels.add(name);
            labelLines.push(`Default,$${hex4(addr)},${name}`);
        }
    }
    if (labelLines.length === 0) {
        labelLines.push(`Default,$${hex4(defaultLoad)},start`);
    }

    const sourcesBody = sourceFiles.map((f, i) => `      ${i},${escapeXmlAttr(f)}`).join("\n");
    const blocksBody = spanLines.map((s) => `         ${s}`).join("\n");
    const labelsBody = labelLines.map((l) => `      ${l}`).join("\n");

    return [
        `<C64debugger version="1.0">`,
        `   <Sources values="INDEX,FILE">`,
        sourcesBody,
        `   </Sources>`,
        `   <Segment name="Default" dest="" values="START,END,FILE_IDX,LINE1,COL1,LINE2,COL2">`,
        `      <Block name="Code">`,
        blocksBody,
        `      </Block>`,
        `   </Segment>`,
        `   <Labels values="SEGMENT,ADDRESS,NAME">`,
        labelsBody,
        `   </Labels>`,
        `   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">`,
        `   </Breakpoints>`,
        `   <Watchpoints values="SEGMENT,ADDRESS1,ADDRESS2,ARGUMENT">`,
        `   </Watchpoints>`,
        `</C64debugger>`,
    ].join("\n");
}

/**
 * Generate a VICE monitor symbol file (`.vs`) conforming to `FILE-CONTRACT.md`.
 */
export function generateVsFile(options: VsGenerationOptions): string {
    const lines: string[] = [
        "# VICE symbol file generated by C64 Workshop Unified Build Pipeline",
    ];
    const seen = new Set<string>();
    if (options.symbolmap) {
        const sorted = Object.entries(options.symbolmap)
            .filter(([, addr]) => typeof addr === "number" && Number.isInteger(addr) && addr >= 0 && addr <= 0xffff)
            .sort((a, b) => a[1] - b[1]);
        for (const [rawName, addr] of sorted) {
            const name = sanitizeLabelName(rawName);
            if (seen.has(name)) continue;
            seen.add(name);
            lines.push(`al C:${hex4(addr)} .${name}`);
        }
    }
    if (lines.length === 1) {
        const fallback = options.fallbackAddress !== undefined ? options.fallbackAddress & 0xffff : 0x0801;
        lines.push(`al C:${hex4(fallback)} .start`);
    }
    return lines.join("\n") + "\n";
}

function validationErr<T>(res: { valid: boolean; error?: string } & Record<string, any>): string | undefined {
    return res.valid ? undefined : String(res.error || "invalid artifact");
}

/**
 * Package and validate the canonical FILE-CONTRACT artifacts (`.prg`, `.dbg`, `.vs`,
 * and optional `.d64`) for a completed build.
 */
export function buildPipelineArtifacts(input: BuildArtifactsInput): BuildArtifacts {
    const rawStem = (input.outputConfig?.basename || input.basename || "main")
        .replace(/\\/g, "/")
        .split("/")
        .pop() || "main";
    const basename = rawStem.replace(/\.[^.]+$/, "").replace(/\0/g, "") || "main";
    const prg = ensureValidPrg(input.rawOutput, input.origin);
    const prgValidation = validatePrg(prg);

    const fallbackAddr = prgValidation.valid
        ? prgValidation.value.sysAddress ?? prgValidation.value.loadAddress
        : input.origin ?? 0x0801;

    const dbg = generateDbgXml({
        mainPath: input.mainPath,
        listings: input.listings,
        symbolmap: input.symbolmap,
        prg,
    });
    const dbgValidation = validateDbg(dbg);

    const vs = generateVsFile({
        symbolmap: input.symbolmap,
        fallbackAddress: fallbackAddr,
    });
    const vsValidation = validateVs(vs);

    const entries: ArtifactEntry[] = [];

    if (input.outputConfig?.prg !== false) {
        const prgErr = validationErr(prgValidation);
        const prgDesc = prgValidation.valid
            ? `Load $${hex4(prgValidation.value.loadAddress).toUpperCase()}–$${hex4(prgValidation.value.endAddress).toUpperCase()}` +
              (prgValidation.value.sysAddress ? ` (BASIC SYS ${prgValidation.value.sysAddress})` : "")
            : prgErr!;
        entries.push({
            filename: `${basename}.prg`,
            format: "prg",
            mimeType: "application/octet-stream",
            size: prg.byteLength,
            data: prg,
            valid: prgValidation.valid,
            validationError: prgErr,
            description: prgDesc,
        });
    }

    if (input.outputConfig?.dbg !== false) {
        const dbgBytes = new TextEncoder().encode(dbg).byteLength;
        const dbgErr = validationErr(dbgValidation);
        const dbgDesc = dbgValidation.valid
            ? `KickAssembler XML (${dbgValidation.value.sources.length} file, ${dbgValidation.value.spans.length} span, ${dbgValidation.value.labels.length} label)`
            : dbgErr!;
        entries.push({
            filename: `${basename}.dbg`,
            format: "dbg",
            mimeType: "application/xml",
            size: dbgBytes,
            data: dbg,
            valid: dbgValidation.valid,
            validationError: dbgErr,
            description: dbgDesc,
        });
    }

    if (input.outputConfig?.vs !== false) {
        const vsBytes = new TextEncoder().encode(vs).byteLength;
        const vsErr = validationErr(vsValidation);
        const vsDesc = vsValidation.valid
            ? `VICE Monitor symbols (${vsValidation.value.labels.length} simboli)`
            : vsErr!;
        entries.push({
            filename: `${basename}.vs`,
            format: "vs",
            mimeType: "text/plain",
            size: vsBytes,
            data: vs,
            valid: vsValidation.valid,
            validationError: vsErr,
            description: vsDesc,
        });
    }

    let d64: Uint8Array | undefined;
    const diskEnabled = Boolean(input.diskConfig?.enabled || input.outputConfig?.d64);
    if (diskEnabled) {
        const mainPrgName = (input.diskConfig?.prgName || basename).toUpperCase().slice(0, 16);
        const diskFiles: D64BuildFile[] = [
            {
                name: mainPrgName,
                fileType: "PRG",
                data: prg,
            },
            ...(input.extraDiskFiles || []),
        ];
        d64 = buildD64Image({
            diskName: input.diskConfig?.name || "C64 WORKSHOP",
            diskId: input.diskConfig?.id || "64",
            tracks: input.diskConfig?.tracks || 35,
            files: diskFiles,
        });
        const d64Validation = validateD64(d64);
        const d64Err = validationErr(d64Validation);
        const d64Desc = d64Validation.valid
            ? `1541 Disk "${d64Validation.value.diskName}" (${d64Validation.value.entries.length} file, ${d64Validation.value.freeBlocks} blocchi liberi)`
            : d64Err!;
        entries.push({
            filename: `${basename}.d64`,
            format: "d64",
            mimeType: "application/octet-stream",
            size: d64.byteLength,
            data: d64,
            valid: d64Validation.valid,
            validationError: d64Err,
            description: d64Desc,
        });
    }

    const outputDir = (input.outputConfig?.dir || "build").replace(/^\/+|\/+$/g, "") || "build";

    return {
        basename,
        outputDir,
        prg,
        dbg,
        vs,
        d64,
        entries,
        pipeline: {
            assembler: input.assembler,
            crunched: Boolean(input.crunch),
            crunch: input.crunch,
            diskCreated: Boolean(d64),
            diskName: d64 ? (input.diskConfig?.name || "C64 WORKSHOP") : undefined,
            workspaceConfigPath: input.workspaceConfigPath,
        },
    };
}
