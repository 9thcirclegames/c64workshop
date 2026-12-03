import { ValidationResult } from "../contract";

export type SupportedAssemblerId =
    | "64tass"
    | "ca65"
    | "dasm"
    | "acme"
    | "xa"
    | "cc65"
    | "sdcc"
    | "oscar64"
    | "wiz"
    | "urust"
    | "remote:llvm-mos";

export type WorkspaceLanguage = "asm" | "c" | "cpp" | "wiz" | "rust";

export const DEFAULT_USER_WORKSPACE_CATEGORY = "Workspaces";

export interface WorkspaceCrunchConfig {
    enabled: boolean;
    mode: "sfx" | "mem";
    target?: number | "sys" | "basic";
    flags?: string[];
}

export interface WorkspaceDiskFileEntry {
    /** Project file path to include on the disk */
    path: string;
    /** 1541 PETSCII filename (up to 16 chars; defaults to uppercase stem of path) */
    name?: string;
    /** File type on disk (default: 'PRG') */
    type?: "PRG" | "SEQ" | "USR";
    /** Optional 2-byte load address to prepend if `path` is a raw `.bin` file */
    loadAddress?: number;
}

export interface WorkspaceDiskConfig {
    enabled: boolean;
    /** Disk header name (up to 16 chars, default: 'C64 WORKSHOP') */
    name: string;
    /** 2-character disk ID (default: '64') */
    id: string;
    /** Main program name in the 1541 directory (default: uppercase basename) */
    prgName?: string;
    /** 35 or 40 tracks (default: 35) */
    tracks: 35 | 40;
    /** Additional project files to pack onto the .d64 image */
    files: WorkspaceDiskFileEntry[];
}

export interface WorkspaceOutputConfig {
    dir: string;
    basename?: string;
    prg: boolean;
    dbg: boolean;
    vs: boolean;
    d64: boolean;
}

export interface C64WorkspaceConfig {
    name?: string;
    category?: string;
    language?: WorkspaceLanguage;
    main?: string;
    assembler?: SupportedAssemblerId;
    flags: string[];
    defines: string[];
    crunch: WorkspaceCrunchConfig;
    disk: WorkspaceDiskConfig;
    output: WorkspaceOutputConfig;
}

const VALID_LANGUAGES = new Set<string>(["asm", "c", "cpp", "wiz", "rust"]);

export function inferWorkspaceLanguage(
    assembler?: string,
    mainPath?: string
): WorkspaceLanguage {
    const ext = (mainPath || "").toLowerCase().match(/\.[^./\\]+$/)?.[0] || "";
    if (ext === ".rs" || assembler === "urust") return "rust";
    if (ext === ".wiz" || assembler === "wiz") return "wiz";
    if (ext === ".cpp" || ext === ".cc" || ext === ".cxx" || ext === ".o64") return "cpp";
    if (ext === ".c" || ext === ".sdcc") return "c";
    if (assembler === "cc65" || assembler === "sdcc") return "c";
    if (assembler === "oscar64" || assembler === "remote:llvm-mos" || assembler === "llvm-mos") {
        return ext === ".c" ? "c" : "cpp";
    }
    return "asm";
}

const VALID_ASSEMBLERS = new Set<string>([
    "64tass",
    "ca65",
    "dasm",
    "acme",
    "xa",
    "cc65",
    "sdcc",
    "oscar64",
    "wiz",
    "urust",
    "llvm-mos",
    "remote:llvm-mos",
]);

function parseAddressValue(val: unknown, context: string): number {
    if (typeof val === "number") {
        if (!Number.isInteger(val) || val < 0 || val > 0xffff) {
            throw new Error(`${context}: address ${val} out of range 0x0000..0xFFFF`);
        }
        return val;
    }
    if (typeof val === "string") {
        const t = val.trim();
        let parsed = NaN;
        if (/^\$[0-9a-f]+$/i.test(t)) parsed = parseInt(t.slice(1), 16);
        else if (/^0x[0-9a-f]+$/i.test(t)) parsed = parseInt(t.slice(2), 16);
        else if (/^\d+$/.test(t)) parsed = parseInt(t, 10);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 0xffff) {
            return parsed;
        }
    }
    throw new Error(`${context}: invalid address "${String(val)}"`);
}

export function parseWorkspaceConfig(raw: string | Record<string, any>): C64WorkspaceConfig {
    let obj: any;
    if (typeof raw === "string") {
        try {
            obj = JSON.parse(raw);
        } catch (e: any) {
            throw new Error(`c64workspace.json: invalid JSON (${e?.message || e})`);
        }
    } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        obj = raw;
    } else {
        throw new Error("c64workspace.json: expected a JSON object");
    }

    const name = obj.name != null ? String(obj.name).trim() || undefined : undefined;
    let category: string | undefined;
    if (obj.category != null) {
        const rawCat = String(obj.category).trim();
        if (/[\r\n\0]/.test(rawCat)) {
            throw new Error("c64workspace.json: category cannot contain control characters");
        }
        category = rawCat || undefined;
    }
    const main = obj.main != null ? String(obj.main).trim() || undefined : undefined;

    let assembler: SupportedAssemblerId | undefined;
    const rawTool = obj.assembler ?? obj.tool;
    if (rawTool != null && String(rawTool).trim() !== "") {
        const norm = String(rawTool).trim();
        if (!VALID_ASSEMBLERS.has(norm)) {
            throw new Error(`c64workspace.json: unsupported assembler/tool "${norm}"`);
        }
        assembler = (norm === "llvm-mos" ? "remote:llvm-mos" : norm) as SupportedAssemblerId;
    }

    let language: WorkspaceLanguage | undefined;
    if (obj.language != null && String(obj.language).trim() !== "") {
        const normLang = String(obj.language).trim().toLowerCase();
        if (!VALID_LANGUAGES.has(normLang)) {
            throw new Error(`c64workspace.json: unsupported language "${obj.language}"`);
        }
        language = normLang as WorkspaceLanguage;
    } else if (assembler || main) {
        language = inferWorkspaceLanguage(assembler, main);
    }

    const flags: string[] = Array.isArray(obj.flags)
        ? obj.flags.map((f: any) => String(f))
        : [];
    const defines: string[] = Array.isArray(obj.defines)
        ? obj.defines.map((d: any) => String(d))
        : [];

    // Parse crunch section
    let crunch: WorkspaceCrunchConfig = {
        enabled: false,
        mode: "sfx",
        flags: [],
    };
    if (typeof obj.crunch === "boolean") {
        crunch.enabled = obj.crunch;
    } else if (obj.crunch && typeof obj.crunch === "object") {
        const c = obj.crunch;
        const enabled = c.enabled !== undefined ? Boolean(c.enabled) : true;
        const mode = c.mode != null ? String(c.mode).toLowerCase() : "sfx";
        if (mode !== "sfx" && mode !== "mem") {
            throw new Error(`c64workspace.json: crunch.mode must be "sfx" or "mem", got "${c.mode}"`);
        }
        let target: number | "sys" | "basic" | undefined;
        if (c.target != null) {
            const tStr = String(c.target).trim().toLowerCase();
            if (mode === "sfx" && (tStr === "sys" || tStr === "basic")) {
                target = tStr;
            } else {
                target = parseAddressValue(c.target, "c64workspace.json crunch.target");
            }
        }
        const cFlags = Array.isArray(c.flags) ? c.flags.map((f: any) => String(f)) : [];
        crunch = { enabled, mode, target, flags: cFlags };
    }

    // Parse disk section
    let disk: WorkspaceDiskConfig = {
        enabled: false,
        name: "C64 WORKSHOP",
        id: "64",
        tracks: 35,
        files: [],
    };
    if (typeof obj.disk === "boolean") {
        disk.enabled = obj.disk;
    } else if (obj.disk && typeof obj.disk === "object") {
        const d = obj.disk;
        const enabled = d.enabled !== undefined ? Boolean(d.enabled) : true;
        const diskName = d.name != null ? String(d.name).toUpperCase().slice(0, 16) : "C64 WORKSHOP";
        const diskId = d.id != null ? String(d.id).toUpperCase().slice(0, 2).padEnd(2, "0") : "64";
        const prgName = d.prgName != null ? String(d.prgName).toUpperCase().slice(0, 16) : undefined;
        const tracks = d.tracks != null ? Number(d.tracks) : 35;
        if (tracks !== 35 && tracks !== 40) {
            throw new Error(`c64workspace.json: disk.tracks must be 35 or 40, got ${d.tracks}`);
        }
        const files: WorkspaceDiskFileEntry[] = [];
        if (Array.isArray(d.files)) {
            for (const entry of d.files) {
                if (typeof entry === "string") {
                    files.push({ path: entry, type: "PRG" });
                } else if (entry && typeof entry === "object" && typeof entry.path === "string") {
                    const fType = entry.type != null ? String(entry.type).toUpperCase() : "PRG";
                    if (fType !== "PRG" && fType !== "SEQ" && fType !== "USR") {
                        throw new Error(`c64workspace.json: disk.files[].type must be PRG, SEQ, or USR`);
                    }
                    files.push({
                        path: entry.path,
                        name: entry.name ? String(entry.name).toUpperCase().slice(0, 16) : undefined,
                        type: fType as "PRG" | "SEQ" | "USR",
                        loadAddress:
                            entry.loadAddress != null
                                ? parseAddressValue(entry.loadAddress, `c64workspace.json disk.files[${entry.path}].loadAddress`)
                                : undefined,
                    });
                } else {
                    throw new Error("c64workspace.json: each disk.files entry must have a string path");
                }
            }
        }
        disk = { enabled, name: diskName, id: diskId, prgName, tracks, files };
    }

    // Parse output section
    const rawOut = obj.output && typeof obj.output === "object" ? obj.output : {};
    let outDir = "build";
    if (rawOut.dir != null) {
        const rawDir = String(rawOut.dir).trim();
        if (!rawDir || rawDir.includes("\0") || /^(?:[a-z]:|[\\/])/i.test(rawDir)) {
            throw new Error(`c64workspace.json: invalid output.dir "${rawDir}"`);
        }
        const parts = rawDir.replace(/\\/g, "/").split("/");
        if (parts.includes("..")) {
            throw new Error(`c64workspace.json: output.dir cannot contain ".."`);
        }
        const cleaned = parts.filter((p) => p && p !== ".").join("/");
        if (!cleaned) {
            throw new Error(`c64workspace.json: invalid output.dir "${rawDir}"`);
        }
        outDir = cleaned;
    }
    let basename: string | undefined;
    if (rawOut.basename != null) {
        const rawBase = String(rawOut.basename).trim();
        if (!rawBase || rawBase.includes("\0") || /[\\/]/.test(rawBase) || rawBase === "." || rawBase === "..") {
            throw new Error(`c64workspace.json: invalid output.basename "${rawBase}"`);
        }
        basename = rawBase;
    }
    const d64Enabled = rawOut.d64 !== undefined ? Boolean(rawOut.d64) : disk.enabled;
    if (d64Enabled && !disk.enabled) {
        disk.enabled = true;
    }
    const output: WorkspaceOutputConfig = {
        dir: outDir,
        basename,
        prg: rawOut.prg !== undefined ? Boolean(rawOut.prg) : true,
        dbg: rawOut.dbg !== undefined ? Boolean(rawOut.dbg) : true,
        vs: rawOut.vs !== undefined ? Boolean(rawOut.vs) : true,
        d64: d64Enabled,
    };

    return {
        name,
        category,
        language,
        main,
        assembler,
        flags,
        defines,
        crunch,
        disk,
        output,
    };
}

export function serializeWorkspaceConfig(raw: Record<string, any>): string {
    const cfg = parseWorkspaceConfig(raw);
    const out: Record<string, any> = {};
    if (cfg.name) out.name = cfg.name;
    if (cfg.category) out.category = cfg.category;
    if (cfg.language) out.language = cfg.language;
    if (cfg.main) out.main = cfg.main;
    if (cfg.assembler) out.assembler = cfg.assembler;
    out.flags = cfg.flags;
    out.defines = cfg.defines;
    const crunchOut: Record<string, any> = {
        enabled: cfg.crunch.enabled,
        mode: cfg.crunch.mode,
    };
    if (cfg.crunch.target !== undefined) {
        crunchOut.target =
            typeof cfg.crunch.target === "number"
                ? "$" + cfg.crunch.target.toString(16).padStart(4, "0")
                : cfg.crunch.target;
    }
    if (cfg.crunch.flags && cfg.crunch.flags.length > 0) {
        crunchOut.flags = cfg.crunch.flags;
    }
    out.crunch = crunchOut;
    const diskOut: Record<string, any> = {
        enabled: cfg.disk.enabled,
        name: cfg.disk.name,
        id: cfg.disk.id,
    };
    if (cfg.disk.prgName) diskOut.prgName = cfg.disk.prgName;
    diskOut.tracks = cfg.disk.tracks;
    diskOut.files = cfg.disk.files.map((f) => {
        const item: Record<string, any> = { path: f.path };
        if (f.name) item.name = f.name;
        if (f.type) item.type = f.type;
        if (f.loadAddress !== undefined) {
            item.loadAddress = "$" + f.loadAddress.toString(16).padStart(4, "0");
        }
        return item;
    });
    out.disk = diskOut;
    const outputObj: Record<string, any> = {
        dir: cfg.output.dir,
    };
    if (cfg.output.basename) outputObj.basename = cfg.output.basename;
    outputObj.prg = cfg.output.prg;
    outputObj.dbg = cfg.output.dbg;
    outputObj.vs = cfg.output.vs;
    outputObj.d64 = cfg.output.d64;
    out.output = outputObj;
    return JSON.stringify(out, null, 2) + "\n";
}

export function validateWorkspaceConfig(
    raw: string | Record<string, any>
): ValidationResult<C64WorkspaceConfig> {
    try {
        return { valid: true, value: parseWorkspaceConfig(raw) };
    } catch (err: any) {
        return { valid: false, error: err instanceof Error ? err.message : String(err) };
    }
}

const re_diskDirective = /^[ \t]*(?:;|\/\/)[ \t]*(?:@(?:c64lp|c64workshop):disk|#disk)\b([^\r\n]*)/i;

/**
 * Parse an inline `; @c64lp:disk [DISK NAME]` / `; @c64workshop:disk [DISK NAME]` /
 * `;#disk [DISK NAME]` directive from source code.
 */
export function parseDiskDirective(code: string): WorkspaceDiskConfig | null {
    if (!code) return null;
    for (const line of code.split("\n")) {
        const m = re_diskDirective.exec(line);
        if (!m) continue;
        const raw = m[1].trim().replace(/^["']|["']$/g, "");
        const diskName = (raw || "C64 WORKSHOP").toUpperCase().slice(0, 16);
        return {
            enabled: true,
            name: diskName,
            id: "64",
            tracks: 35,
            files: [],
        };
    }
    return null;
}
