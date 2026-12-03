import fs from "fs";
import path from "path";
import express, { Request, Response, Router } from "express";
import { getToolForFilename_6502 } from "../../common/toolselect";
import { isProbablyBinary } from "../../common/util";
import {
    C64WorkspaceConfig,
    DEFAULT_USER_WORKSPACE_CATEGORY,
    inferWorkspaceLanguage,
    parseWorkspaceConfig,
    serializeWorkspaceConfig,
    SupportedAssemblerId,
    WorkspaceLanguage,
} from "../../common/pipeline/workspaceconfig";
import {
    getDefaultMainFilename,
    getStarterSourceForToolchain,
    slugifyWorkspaceName,
} from "../../common/pipeline/workspacetemplates";
import {
    CreateWorkspaceRequest,
    formatWorkspaceId,
    parseWorkspaceId,
    WorkspaceFileEntry,
    WorkspaceScope,
    WorkspaceSnapshot,
    WorkspaceSummary,
} from "../../common/workspaceapi";

const SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

// The workspace API is a local, unauthenticated filesystem API. Never grant
// CORS access to it; accept only the browser's own origin on a trusted host.
function workspaceOriginAllowed(req: Request): boolean {
    const host = req.get("host");
    if (!host || !/^(?:[a-z0-9.-]+|\[::1\])(?::[0-9]{1,5})?$/i.test(host)) return false;
    let requestUrl: URL;
    try { requestUrl = new URL(`http://${host}`); } catch { return false; }
    const configured = (process.env.C64WS_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const allowedOrigins = configured.filter((origin) => {
        try { const u = new URL(origin); return u.origin === origin && (u.protocol === "http:" || u.protocol === "https:"); }
        catch { return false; }
    });
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(requestUrl.hostname.toLowerCase());
    if (!loopback && !allowedOrigins.some((origin) => new URL(origin).host === requestUrl.host)) return false;
    const origin = req.get("origin");
    if (origin) {
        // HTTP is the local proxy's transport. TLS-terminating deployments
        // must explicitly opt in to the exact HTTPS origin.
        return (loopback && origin === requestUrl.origin) ||
            (allowedOrigins.includes(origin) && new URL(origin).host === requestUrl.host);
    }
    const fetchSite = req.get("sec-fetch-site");
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
    // Same-origin browser mutations include Origin. A non-browser client may
    // omit it, but a browser without it must not mutate through navigation.
    if (fetchSite && !["GET", "HEAD", "OPTIONS"].includes(req.method)) return false;
    return true;
}

const SOURCE_EXTENSIONS = new Set([
    ".tass",
    ".64tass",
    ".dasm",
    ".acme",
    ".s",
    ".ca65",
    ".xa",
    ".asm",
    ".a",
    ".inc",
    ".c",
    ".cpp",
    ".cc",
    ".o64",
    ".h",
    ".wiz",
    ".rs",
]);

const PRIMARY_MAIN_EXTENSIONS = [
    ".tass",
    ".64tass",
    ".c",
    ".cpp",
    ".dasm",
    ".acme",
    ".s",
    ".ca65",
    ".xa",
    ".wiz",
    ".rs",
    ".asm",
];

export class WorkspaceHttpError extends Error {
    constructor(public readonly status: number, message: string, public readonly code?: string) {
        super(message);
    }
}

export interface WorkspaceServiceOptions {
    examplesRoot: string;
    workspacesRoot: string;
}

function isSourceExtension(relPath: string): boolean {
    const ext = path.posix.extname(relPath.toLowerCase());
    return SOURCE_EXTENSIONS.has(ext);
}

function inferAssemblerFromMain(mainPath: string): SupportedAssemblerId {
    const tool = getToolForFilename_6502(mainPath);
    if (
        tool === "64tass" ||
        tool === "ca65" ||
        tool === "dasm" ||
        tool === "acme" ||
        tool === "xa" ||
        tool === "cc65" ||
        tool === "sdcc" ||
        tool === "oscar64" ||
        tool === "wiz" ||
        tool === "urust" ||
        tool === "remote:llvm-mos"
    ) {
        return tool;
    }
    return "64tass";
}

function pickFallbackMain(filePaths: string[]): string {
    const rootFiles = filePaths.filter((p) => !p.includes("/"));
    const candidates = rootFiles.length > 0 ? rootFiles : filePaths;
    for (const ext of PRIMARY_MAIN_EXTENSIONS) {
        const exactMain = candidates.find((f) => f.toLowerCase() === `main${ext}`);
        if (exactMain) return exactMain;
    }
    for (const ext of PRIMARY_MAIN_EXTENSIONS) {
        const anyExt = candidates.find((f) => f.toLowerCase().endsWith(ext));
        if (anyExt) return anyExt;
    }
    const nonJson = candidates.find(
        (f) => f !== "c64workspace.json" && f !== ".gitignore" && !f.toLowerCase().endsWith(".md")
    );
    return nonJson || "main.tass";
}

export class WorkspaceService {
    readonly examplesRoot: string;
    readonly workspacesRoot: string;

    constructor(options: WorkspaceServiceOptions) {
        this.examplesRoot = path.resolve(options.examplesRoot);
        this.workspacesRoot = path.resolve(options.workspacesRoot);
        fs.mkdirSync(this.workspacesRoot, { recursive: true });
    }

    validateSlug(raw: string): string {
        const slug = typeof raw === "string" ? raw : "";
        if (!SLUG_RE.test(slug) || slug === "." || slug === "..") {
            throw new WorkspaceHttpError(
                400,
                `Invalid workspace folder name "${raw}". Use letters, numbers, hyphens, underscores, or dots.`,
                "INVALID_SLUG"
            );
        }
        return slug;
    }

    normalizeRelativePath(raw: string): string {
        if (typeof raw !== "string") {
            throw new WorkspaceHttpError(400, "Path is required.", "INVALID_PATH");
        }
        if (!raw || raw.length > 4096 || /[\x00-\x1f\x7f\\]/.test(raw)) {
            throw new WorkspaceHttpError(400, "Invalid relative path.", "INVALID_PATH");
        }
        try { encodeURIComponent(raw); } catch {
            throw new WorkspaceHttpError(400, "Path contains invalid Unicode.", "INVALID_PATH");
        }
        if (/^(?:[a-z]:|\/)/i.test(raw)) {
            throw new WorkspaceHttpError(400, "Absolute paths are not allowed.", "INVALID_PATH");
        }
        const segments = raw.split("/");
        for (const seg of segments) {
            if (!seg || seg === "." || seg === ".." || Buffer.byteLength(seg, "utf8") > 255) {
                throw new WorkspaceHttpError(400, "Relative path cannot contain empty or '..' segments.", "INVALID_PATH");
            }
        }
        if (segments.some((seg) => seg.toLowerCase() === ".git")) {
            throw new WorkspaceHttpError(403, "Direct access to .git metadata is not permitted.", "GIT_PROTECTED");
        }
        return segments.join("/");
    }

    private rootForScope(scope: WorkspaceScope): string {
        if (scope === "examples") return this.examplesRoot;
        if (scope === "user") return this.workspacesRoot;
        throw new WorkspaceHttpError(400, `Unknown workspace scope "${scope}".`, "INVALID_SCOPE");
    }

    private ensureWritable(scope: WorkspaceScope): void {
        if (scope !== "user") {
            throw new WorkspaceHttpError(
                403,
                "Built-in example and tutorial workspaces are read-only. Duplicate this workspace to modify its files on disk.",
                "READ_ONLY_WORKSPACE"
            );
        }
    }

    private validateConfigInput(raw: any): void {
        const invalid = () => { throw new WorkspaceHttpError(400, "Invalid workspace configuration value.", "INVALID_CONFIG"); };
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid();
        for (const key of ["name", "category", "main", "language", "assembler", "tool"]) {
            if (raw[key] != null && typeof raw[key] !== "string") invalid();
        }
        for (const key of ["flags", "defines"]) {
            if (raw[key] != null && (!Array.isArray(raw[key]) || raw[key].some((item: any) => typeof item !== "string"))) invalid();
        }
        if (raw.main != null && (raw.main !== raw.main.trim() || !raw.main)) invalid();
        if (raw.main) this.normalizeRelativePath(raw.main);
        for (const key of ["crunch", "disk", "output"]) {
            const value = raw[key];
            if (value == null) continue;
            if (typeof value === "boolean" && key !== "output") continue;
            if (typeof value !== "object" || Array.isArray(value)) invalid();
            for (const booleanKey of key === "output" ? ["prg", "dbg", "vs", "d64"] : ["enabled"]) {
                if (value[booleanKey] != null && typeof value[booleanKey] !== "boolean") invalid();
            }
        }
        if (raw.output && typeof raw.output === "object" && raw.output.dir != null) {
            this.normalizeRelativePath(raw.output.dir);
            if (raw.output.dir !== raw.output.dir.trim()) invalid();
        }
        if (raw.output?.basename != null && typeof raw.output.basename !== "string") invalid();
        if (raw.crunch && typeof raw.crunch === "object") {
            const crunch = raw.crunch;
            if (crunch.mode != null && typeof crunch.mode !== "string") invalid();
            if (crunch.target != null && !["string", "number"].includes(typeof crunch.target)) invalid();
            if (crunch.flags != null && (!Array.isArray(crunch.flags) || crunch.flags.some((item: any) => typeof item !== "string"))) invalid();
        }
        if (raw.disk && typeof raw.disk === "object") {
            const disk = raw.disk;
            for (const key of ["name", "id", "prgName"]) if (disk[key] != null && typeof disk[key] !== "string") invalid();
            if (disk.tracks != null && !["string", "number"].includes(typeof disk.tracks)) invalid();
            if (disk.files != null) {
                if (!Array.isArray(disk.files)) invalid();
                for (const file of disk.files) {
                    if (typeof file === "string") continue;
                    if (!file || typeof file !== "object" || Array.isArray(file) || typeof file.path !== "string") invalid();
                    if (file.name != null && typeof file.name !== "string" || file.type != null && typeof file.type !== "string") invalid();
                    if (file.loadAddress != null && !["string", "number"].includes(typeof file.loadAddress)) invalid();
                }
            }
        }
    }

    private validateConfigPaths(config: C64WorkspaceConfig): void {
        if (config.main) {
            const main = this.normalizeRelativePath(config.main);
            if (["c64workspace.json", ".gitignore"].includes(main.toLowerCase())) {
                throw new WorkspaceHttpError(400, "Startup file cannot be workspace metadata.", "INVALID_MAIN");
            }
        }
        this.normalizeRelativePath(config.output.dir);
        for (const file of config.disk.files) this.normalizeRelativePath(file.path);
        if (config.main && (config.main === config.output.dir || config.main.startsWith(config.output.dir + "/"))) {
            throw new WorkspaceHttpError(400, "Startup file cannot be inside the output directory.", "INVALID_MAIN");
        }
    }

    private ensureNoNestedGit(absPath: string): void {
        const stat = fs.lstatSync(absPath);
        if (!stat.isDirectory()) return;
        for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
            if (entry.name.toLowerCase() === ".git") {
                throw new WorkspaceHttpError(403, "Folder contains protected .git metadata.", "GIT_PROTECTED");
            }
            if (entry.isDirectory()) this.ensureNoNestedGit(path.join(absPath, entry.name));
        }
    }

    private writeRegularFile(absPath: string, data: string | Buffer, createOnly = false): void {
        const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW |
            (createOnly ? fs.constants.O_EXCL : fs.constants.O_TRUNC);
        const fd = fs.openSync(absPath, flags, 0o666);
        try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
    }

    private resolveWorkspaceDir(scope: WorkspaceScope, rawSlug: string, mustExist = true): { slug: string; dir: string; realDir: string } {
        const slug = this.validateSlug(rawSlug);
        const scopeRoot = this.rootForScope(scope);
        const dir = path.resolve(scopeRoot, slug);
        if (!dir.startsWith(scopeRoot + path.sep)) {
            throw new WorkspaceHttpError(400, "Workspace path escapes root.", "PATH_ESCAPE");
        }
        if (mustExist) {
            if (!fs.existsSync(dir)) {
                throw new WorkspaceHttpError(404, `Workspace "${scope}/${slug}" not found.`, "NOT_FOUND");
            }
            const stat = fs.lstatSync(dir);
            if (stat.isSymbolicLink() || !stat.isDirectory()) {
                throw new WorkspaceHttpError(400, "Invalid workspace directory.", "INVALID_WORKSPACE");
            }
            const realScopeRoot = fs.realpathSync(scopeRoot);
            const realDir = fs.realpathSync(dir);
            if (!realDir.startsWith(realScopeRoot + path.sep)) {
                throw new WorkspaceHttpError(403, "Workspace escapes root directory.", "PATH_ESCAPE");
            }
            return { slug, dir, realDir };
        }
        return { slug, dir, realDir: dir };
    }

    private resolveChrootedEntry(realWsDir: string, rawRelPath: string): { relPath: string; absPath: string } {
        const relPath = this.normalizeRelativePath(rawRelPath);
        const absPath = path.resolve(realWsDir, ...relPath.split("/"));
        if (!absPath.startsWith(realWsDir + path.sep)) {
            throw new WorkspaceHttpError(403, "Path escapes workspace chroot.", "PATH_ESCAPE");
        }
        // lstat every component, including dangling links and ancestors of an
        // existing target. existsSync/realpath of only the leaf is not enough.
        let cursor = realWsDir;
        for (const segment of relPath.split("/")) {
            cursor = path.join(cursor, segment);
            try {
                if (fs.lstatSync(cursor).isSymbolicLink()) {
                    throw new WorkspaceHttpError(403, "Symbolic links inside workspaces are not permitted.", "SYMLINK_FORBIDDEN");
                }
            } catch (err: any) {
                if (err?.code === "ENOENT") break;
                if (err?.code === "ENOTDIR") throw new WorkspaceHttpError(409, "Path ancestor is not a folder.", "INVALID_PATH");
                throw err;
            }
        }
        return { relPath, absPath };
    }

    private scanWorkspaceTree(realWsDir: string): { filePaths: string[]; folderPaths: string[] } {
        const filePaths: string[] = [];
        const folderPaths: string[] = [];

        const walk = (currentAbs: string, prefix: string) => {
            const entries = fs.readdirSync(currentAbs, { withFileTypes: true });
            entries.sort((a, b) => a.name.localeCompare(b.name));
            for (const entry of entries) {
                if (entry.name === ".DS_Store" || entry.name.endsWith("~")) continue;
                if (entry.name.toLowerCase() === ".git") continue;
                const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
                if (entry.isSymbolicLink()) continue;
                const childAbs = path.join(currentAbs, entry.name);
                if (entry.isDirectory()) {
                    folderPaths.push(rel);
                    walk(childAbs, rel);
                } else if (entry.isFile()) {
                    filePaths.push(rel);
                }
            }
        };

        walk(realWsDir, "");
        return { filePaths, folderPaths };
    }

    private inspectWorkspace(scope: WorkspaceScope, slug: string, realWsDir: string): {
        summary: WorkspaceSummary;
        config: C64WorkspaceConfig;
        filePaths: string[];
        folderPaths: string[];
    } {
        const configPath = this.resolveChrootedEntry(realWsDir, "c64workspace.json").absPath;
        let rawCfg: C64WorkspaceConfig | null = null;
        let hasConfig = false;
        if (fs.existsSync(configPath) && fs.lstatSync(configPath).isFile()) {
            try {
                const fd = fs.openSync(configPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
                let rawJson: string;
                try {
                    const stat = fs.fstatSync(fd);
                    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error("Workspace config is too large.");
                    rawJson = fs.readFileSync(fd, "utf8");
                } finally { fs.closeSync(fd); }
                rawCfg = parseWorkspaceConfig(rawJson);
                hasConfig = true;
            } catch {
                // Tolerate malformed user edits so the workspace can still be opened and repaired
                rawCfg = null;
                hasConfig = true;
            }
        }

        const outDir = rawCfg?.output?.dir || "build";
        const { filePaths, folderPaths } = this.scanWorkspaceTree(realWsDir);

        const main = rawCfg?.main || pickFallbackMain(filePaths);
        const assembler = rawCfg?.assembler || inferAssemblerFromMain(main);
        const language: WorkspaceLanguage = rawCfg?.language || inferWorkspaceLanguage(assembler, main);
        const defaultCategory = scope === "user" ? DEFAULT_USER_WORKSPACE_CATEGORY : "Examples";
        const category = rawCfg?.category || defaultCategory;
        const name = rawCfg?.name || slug;

        const config: C64WorkspaceConfig = rawCfg
            ? {
                  ...rawCfg,
                  name,
                  category,
                  language,
                  main,
                  assembler,
              }
            : parseWorkspaceConfig({
                  name,
                  category,
                  language,
                  main,
                  assembler,
                  disk: { enabled: true, name: slug.toUpperCase().slice(0, 16), id: "64", tracks: 35, files: [] },
                  output: { dir: outDir, prg: true, dbg: true, vs: true, d64: true },
              });

        let sourceCount = 0;
        let otherCount = 0;
        for (const fp of filePaths) {
            if (fp === "c64workspace.json" || fp === ".gitignore") continue;
            if (isSourceExtension(fp)) sourceCount++;
            else otherCount++;
        }

        const hasGit = fs.existsSync(path.join(realWsDir, ".git"));
        const summary: WorkspaceSummary = {
            id: formatWorkspaceId(scope, slug),
            scope,
            slug,
            name,
            category,
            language,
            main,
            assembler,
            readOnly: scope === "examples",
            hasConfig,
            hasGit,
            sourceCount,
            otherCount,
            displayPath: `${scope === "user" ? "workspaces" : "examples"}/${slug}`,
        };

        return { summary, config, filePaths, folderPaths };
    }

    listWorkspaces(): WorkspaceSummary[] {
        const results: WorkspaceSummary[] = [];
        const scopes: Array<{ scope: WorkspaceScope; root: string }> = [
            { scope: "user", root: this.workspacesRoot },
            { scope: "examples", root: this.examplesRoot },
        ];

        for (const { scope, root } of scopes) {
            if (!fs.existsSync(root)) continue;
            const entries = fs.readdirSync(root, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.name.startsWith(".") || !SLUG_RE.test(entry.name)) continue;
                if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
                try {
                    const { realDir } = this.resolveWorkspaceDir(scope, entry.name, true);
                    const { summary } = this.inspectWorkspace(scope, entry.name, realDir);
                    results.push(summary);
                } catch {
                    // Skip unreadable directories
                }
            }
        }

        results.sort((a, b) => {
            if (a.scope !== b.scope) return a.scope === "user" ? -1 : 1;
            const catOrder = categoryRank(a.category) - categoryRank(b.category);
            if (catOrder !== 0) return catOrder;
            if (a.category !== b.category) return a.category.localeCompare(b.category);
            return a.name.localeCompare(b.name);
        });

        return results;
    }

    getWorkspace(scope: WorkspaceScope, rawSlug: string): WorkspaceSnapshot {
        const { slug, realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        const { summary, config, filePaths, folderPaths } = this.inspectWorkspace(scope, slug, realDir);

        const files: WorkspaceFileEntry[] = [];
        for (const relPath of filePaths) {
            const absPath = this.resolveChrootedEntry(realDir, relPath).absPath;
            const fd = fs.openSync(absPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
            let buf: Buffer;
            try {
                const stat = fs.fstatSync(fd);
                if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
                    throw new WorkspaceHttpError(413, `File is not regular or exceeds ${MAX_FILE_BYTES} bytes.`, "FILE_TOO_LARGE");
                }
                buf = fs.readFileSync(fd);
            } finally { fs.closeSync(fd); }
            const bytes = new Uint8Array(buf);
            if (isProbablyBinary(relPath, bytes)) {
                files.push({
                    path: relPath,
                    encoding: "base64",
                    data: buf.toString("base64"),
                    size: buf.byteLength,
                });
            } else {
                files.push({
                    path: relPath,
                    encoding: "utf8",
                    data: buf.toString("utf8"),
                    size: buf.byteLength,
                });
            }
        }

        return { summary, config, files, folders: folderPaths };
    }

    createWorkspace(req: CreateWorkspaceRequest): WorkspaceSnapshot {
        if (!req || typeof req !== "object" || Array.isArray(req) || typeof req.name !== "string") {
            throw new WorkspaceHttpError(400, "Workspace name must be a string.", "MISSING_NAME");
        }
        const rawName = req.name.trim();
        if (!rawName || rawName.length > 255 || /[\x00-\x1f\x7f]/.test(rawName)) {
            throw new WorkspaceHttpError(400, "Workspace name is required.", "MISSING_NAME");
        }
        for (const field of ["slug", "category", "language", "assembler", "main", "duplicateFrom"] as const) {
            if (req[field] != null && typeof req[field] !== "string") {
                throw new WorkspaceHttpError(400, `${field} must be a string.`, "INVALID_DATA");
            }
        }
        const slug = this.validateSlug(req.slug ? req.slug : slugifyWorkspaceName(rawName));
        const { dir } = this.resolveWorkspaceDir("user", slug, false);
        if (fs.existsSync(dir)) {
            throw new WorkspaceHttpError(
                409,
                `A workspace folder named "${slug}" already exists.`,
                "ALREADY_EXISTS"
            );
        }

        if (req.duplicateFrom) {
            const parsedSrc = parseWorkspaceId(req.duplicateFrom);
            if (!parsedSrc) {
                throw new WorkspaceHttpError(400, `Invalid source workspace "${req.duplicateFrom}".`, "INVALID_SOURCE");
            }
            const srcSnap = this.getWorkspace(parsedSrc.scope, parsedSrc.slug);
            try { fs.mkdirSync(dir); } catch (err: any) {
                if (err?.code === "EEXIST") throw new WorkspaceHttpError(409, "Workspace already exists.", "ALREADY_EXISTS");
                throw err;
            }
            const realDir = fs.realpathSync(dir);
            try {
                for (const folder of srcSnap.folders) {
                    const { absPath } = this.resolveChrootedEntry(realDir, folder);
                    fs.mkdirSync(absPath, { recursive: true });
                }
                for (const f of srcSnap.files) {
                    if (f.path === "c64workspace.json") continue;
                    const { absPath } = this.resolveChrootedEntry(realDir, f.path);
                    fs.mkdirSync(path.dirname(absPath), { recursive: true });
                    if (f.encoding === "base64") {
                        fs.writeFileSync(absPath, Buffer.from(f.data, "base64"));
                    } else {
                        fs.writeFileSync(absPath, f.data, "utf8");
                    }
                }
                const dupCfgJson = serializeWorkspaceConfig({
                    ...srcSnap.config,
                    name: rawName,
                    category: (req.category && req.category.trim()) || DEFAULT_USER_WORKSPACE_CATEGORY,
                });
                this.validateConfigPaths(parseWorkspaceConfig(dupCfgJson));
                fs.writeFileSync(path.join(realDir, "c64workspace.json"), dupCfgJson, "utf8");
                const gitignorePath = path.join(realDir, ".gitignore");
                if (!fs.existsSync(gitignorePath)) {
                    fs.writeFileSync(gitignorePath, `${srcSnap.config.output.dir}/\n`, "utf8");
                }
            } catch (err) {
                fs.rmSync(dir, { recursive: true, force: true });
                throw err;
            }
            return this.getWorkspace("user", slug);
        }

        const language: WorkspaceLanguage = req.language || inferWorkspaceLanguage(req.assembler, req.main);
        const assembler: SupportedAssemblerId = req.assembler || (language === "c" ? "cc65" : language === "cpp" ? "oscar64" : language === "wiz" ? "wiz" : language === "rust" ? "urust" : "64tass");
        const rawMain = req.main ? this.normalizeRelativePath(req.main) : getDefaultMainFilename(language, assembler, "main");
        if (["c64workspace.json", ".gitignore"].includes(rawMain.toLowerCase())) {
            throw new WorkspaceHttpError(400, "Startup file cannot be workspace metadata.", "INVALID_MAIN");
        }
        const category = (req.category && req.category.trim()) || DEFAULT_USER_WORKSPACE_CATEGORY;
        const stem = path.posix.basename(rawMain).replace(/\.[^.]+$/, "") || slug;

        this.validateConfigInput(req);

        let serializedConfig: string;
        try {
            serializedConfig = serializeWorkspaceConfig({
                name: rawName,
                category,
                language,
                main: rawMain,
                assembler,
                flags: req.flags || [],
                defines: req.defines || [],
                crunch: req.crunch || { enabled: false, mode: "sfx", target: "sys" },
                disk: req.disk || {
                    enabled: true,
                    name: rawName.toUpperCase().slice(0, 16),
                    id: "64",
                    prgName: stem.toUpperCase().slice(0, 16),
                    tracks: 35,
                    files: [],
                },
                output: req.output || {
                    dir: "build",
                    basename: stem,
                    prg: true,
                    dbg: true,
                    vs: true,
                    d64: true,
                },
            });
        } catch (err: any) {
            throw new WorkspaceHttpError(400, err?.message || String(err), "INVALID_CONFIG");
        }

        const parsedCfg = parseWorkspaceConfig(serializedConfig);
        this.validateConfigPaths(parsedCfg);
        try { fs.mkdirSync(dir); } catch (err: any) {
            if (err?.code === "EEXIST") throw new WorkspaceHttpError(409, "Workspace already exists.", "ALREADY_EXISTS");
            throw err;
        }
        const realDir = fs.realpathSync(dir);
        try {
            const { absPath: mainAbs } = this.resolveChrootedEntry(realDir, rawMain);
            fs.mkdirSync(path.dirname(mainAbs), { recursive: true });
            const starterCode = getStarterSourceForToolchain(assembler, language, rawName);
            fs.writeFileSync(mainAbs, starterCode, "utf8");
            fs.writeFileSync(path.join(realDir, "c64workspace.json"), serializedConfig, "utf8");
            fs.writeFileSync(path.join(realDir, ".gitignore"), `${parsedCfg.output.dir}/\n`, "utf8");
        } catch (err) {
            fs.rmSync(dir, { recursive: true, force: true });
            throw err;
        }

        return this.getWorkspace("user", slug);
    }

    updateConfig(
        scope: WorkspaceScope,
        rawSlug: string,
        rawPatch: Record<string, any>
    ): { summary: WorkspaceSummary; config: C64WorkspaceConfig; rawJson: string } {
        this.ensureWritable(scope);
        const { slug, realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        if (!rawPatch || typeof rawPatch !== "object" || Array.isArray(rawPatch)) {
            throw new WorkspaceHttpError(400, "Config must be an object.", "INVALID_CONFIG");
        }
        this.validateConfigInput(rawPatch);
        if (rawPatch?.main != null) {
            const normalizedMain = this.normalizeRelativePath(rawPatch.main);
            rawPatch = { ...rawPatch, main: normalizedMain };
        }
        let rawJson: string;
        try {
            rawJson = serializeWorkspaceConfig(rawPatch);
            this.validateConfigPaths(parseWorkspaceConfig(rawJson));
        } catch (err: any) {
            if (err instanceof WorkspaceHttpError) throw err;
            throw new WorkspaceHttpError(400, err?.message || String(err), "INVALID_CONFIG");
        }
        const configPath = this.resolveChrootedEntry(realDir, "c64workspace.json").absPath;
        this.writeRegularFile(configPath, rawJson);
        const { summary, config } = this.inspectWorkspace(scope, slug, realDir);
        return { summary, config, rawJson };
    }

    deleteWorkspace(scope: WorkspaceScope, rawSlug: string): void {
        this.ensureWritable(scope);
        const { realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        fs.rmSync(realDir, { recursive: true, force: true });
    }

    writeFile(
        scope: WorkspaceScope,
        rawSlug: string,
        params: { path: string; encoding?: "utf8" | "base64"; data: string; createOnly?: boolean }
    ): WorkspaceFileEntry {
        this.ensureWritable(scope);
        const { realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        if (!params || typeof params !== "object" || Array.isArray(params)) throw new WorkspaceHttpError(400, "Invalid file request.", "INVALID_DATA");
        const { relPath, absPath } = this.resolveChrootedEntry(realDir, params.path);

        if (fs.existsSync(absPath)) {
            const st = fs.lstatSync(absPath);
            if (st.isDirectory()) {
                throw new WorkspaceHttpError(409, `"${relPath}" is an existing folder.`, "IS_DIRECTORY");
            }
            if (!st.isFile()) throw new WorkspaceHttpError(400, "Target is not a regular file.", "INVALID_PATH");
            if (params.createOnly) {
                throw new WorkspaceHttpError(409, `File "${relPath}" already exists.`, "ALREADY_EXISTS");
            }
        }

        if (params.encoding != null && params.encoding !== "base64" && params.encoding !== "utf8") {
            throw new WorkspaceHttpError(400, "Unsupported file encoding.", "INVALID_DATA");
        }
        if (params.createOnly != null && typeof params.createOnly !== "boolean") throw new WorkspaceHttpError(400, "createOnly must be boolean.", "INVALID_DATA");
        const encoding = params.encoding === "base64" ? "base64" : "utf8";
        if (typeof params.data !== "string") {
            throw new WorkspaceHttpError(400, "File data must be a string.", "INVALID_DATA");
        }

        if (encoding === "base64" && (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(params.data))) {
            throw new WorkspaceHttpError(400, "Invalid base64 data.", "INVALID_DATA");
        }
        const buf = encoding === "base64" ? Buffer.from(params.data, "base64") : Buffer.from(params.data, "utf8");
        if (encoding === "base64" && buf.toString("base64") !== params.data) {
            throw new WorkspaceHttpError(400, "Invalid base64 data.", "INVALID_DATA");
        }
        if (buf.byteLength > MAX_FILE_BYTES) {
            throw new WorkspaceHttpError(413, `File exceeds maximum size of ${MAX_FILE_BYTES} bytes.`, "FILE_TOO_LARGE");
        }

        if (relPath.toLowerCase() === "c64workspace.json") {
            try {
                this.validateConfigInput(JSON.parse(buf.toString("utf8")));
                this.validateConfigPaths(parseWorkspaceConfig(buf.toString("utf8")));
            } catch (err: any) {
                if (err instanceof WorkspaceHttpError) throw err;
                throw new WorkspaceHttpError(400, err?.message || String(err), "INVALID_CONFIG");
            }
        }

        fs.mkdirSync(path.dirname(absPath), { recursive: true });
        try { this.writeRegularFile(absPath, buf, params.createOnly); } catch (err: any) {
            if (err?.code === "EEXIST") throw new WorkspaceHttpError(409, `File "${relPath}" already exists.`, "ALREADY_EXISTS");
            throw err;
        }

        return {
            path: relPath,
            encoding,
            data: encoding === "base64" ? buf.toString("base64") : buf.toString("utf8"),
            size: buf.byteLength,
        };
    }

    createFolder(scope: WorkspaceScope, rawSlug: string, folderPath: string): { path: string } {
        this.ensureWritable(scope);
        const { realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        const { relPath, absPath } = this.resolveChrootedEntry(realDir, folderPath);

        if (fs.existsSync(absPath)) {
            const st = fs.lstatSync(absPath);
            if (!st.isDirectory()) {
                throw new WorkspaceHttpError(409, `A file named "${relPath}" already exists.`, "ALREADY_EXISTS");
            }
            throw new WorkspaceHttpError(409, `Folder "${relPath}" already exists.`, "ALREADY_EXISTS");
        }

        fs.mkdirSync(absPath, { recursive: true });
        return { path: relPath };
    }

    renameEntry(
        scope: WorkspaceScope,
        rawSlug: string,
        oldRawPath: string,
        newRawPath: string
    ): { oldPath: string; newPath: string; updatedMain?: string } {
        this.ensureWritable(scope);
        const { slug, realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        const src = this.resolveChrootedEntry(realDir, oldRawPath);
        const dst = this.resolveChrootedEntry(realDir, newRawPath);

        if (src.relPath.toLowerCase() === "c64workspace.json" || dst.relPath.toLowerCase() === "c64workspace.json") {
            throw new WorkspaceHttpError(400, "Cannot rename c64workspace.json.", "PROTECTED_FILE");
        }
        if (!fs.existsSync(src.absPath)) {
            throw new WorkspaceHttpError(404, `"${src.relPath}" does not exist.`, "NOT_FOUND");
        }
        if (fs.existsSync(dst.absPath)) {
            throw new WorkspaceHttpError(409, `"${dst.relPath}" already exists.`, "ALREADY_EXISTS");
        }
        if (dst.relPath.startsWith(src.relPath + "/")) {
            throw new WorkspaceHttpError(400, "Cannot move a folder inside itself.", "INVALID_RENAME");
        }

        this.ensureNoNestedGit(src.absPath);
        // Check before moving anything: a linked config must not cause a
        // partial rename or redirect the subsequent config write outside.
        const cfgFile = this.resolveChrootedEntry(realDir, "c64workspace.json").absPath;

        fs.mkdirSync(path.dirname(dst.absPath), { recursive: true });
        fs.renameSync(src.absPath, dst.absPath);

        // Keep c64workspace.json main synchronized if the main file moved
        let updatedMain: string | undefined;
        if (fs.existsSync(cfgFile)) {
            const { config } = this.inspectWorkspace(scope, slug, realDir);
            if (config.main === src.relPath) {
                updatedMain = dst.relPath;
            } else if (config.main && config.main.startsWith(src.relPath + "/")) {
                updatedMain = dst.relPath + config.main.slice(src.relPath.length);
            }
            if (updatedMain) {
                const nextJson = serializeWorkspaceConfig({ ...config, main: updatedMain });
                this.writeRegularFile(cfgFile, nextJson);
            }
        }

        return { oldPath: src.relPath, newPath: dst.relPath, updatedMain };
    }

    deleteEntry(scope: WorkspaceScope, rawSlug: string, targetRawPath: string): { deleted: string } {
        this.ensureWritable(scope);
        const { realDir } = this.resolveWorkspaceDir(scope, rawSlug, true);
        const { relPath, absPath } = this.resolveChrootedEntry(realDir, targetRawPath);
        if (relPath.toLowerCase() === "c64workspace.json") throw new WorkspaceHttpError(403, "Cannot delete workspace metadata.", "PROTECTED_FILE");
        if (!fs.existsSync(absPath)) {
            throw new WorkspaceHttpError(404, `"${relPath}" does not exist.`, "NOT_FOUND");
        }
        this.ensureNoNestedGit(absPath);
        fs.rmSync(absPath, { recursive: true });
        return { deleted: relPath };
    }
}

function categoryRank(category: string): number {
    const lower = category.toLowerCase();
    if (lower === "workspaces" || lower.startsWith("workspace")) return 0;
    if (lower.startsWith("tutorial")) return 10;
    if (lower.startsWith("example")) return 20;
    return 5;
}

function sendServiceError(res: Response, err: unknown): void {
    if (err instanceof WorkspaceHttpError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
    }
    console.error("[workspaces]", err);
    res.status(500).json({ error: "Workspace operation failed." });
}

function parseScopeParam(raw: string): WorkspaceScope {
    if (raw === "user" || raw === "examples") return raw;
    throw new WorkspaceHttpError(400, `Invalid workspace scope "${raw}".`, "INVALID_SCOPE");
}

export function createWorkspaceRouter(service: WorkspaceService): Router {
    const router = express.Router();

    router.use((req, res, next) => {
        if (!workspaceOriginAllowed(req)) {
            res.status(403).json({ error: "Workspace access requires a trusted same-origin request.", code: "ORIGIN_FORBIDDEN" });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        next();
    });

    router.get("/", (_req: Request, res: Response) => {
        try {
            res.json({ workspaces: service.listWorkspaces() });
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.post("/", (req: Request, res: Response) => {
        try {
            const snapshot = service.createWorkspace(req.body || {});
            res.status(201).json(snapshot);
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.get("/:scope/:slug", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            res.json(service.getWorkspace(scope, req.params.slug));
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.put("/:scope/:slug/config", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            res.json(service.updateConfig(scope, req.params.slug, req.body || {}));
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.delete("/:scope/:slug", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            service.deleteWorkspace(scope, req.params.slug);
            res.json({ ok: true });
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.put("/:scope/:slug/file", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            const entry = service.writeFile(scope, req.params.slug, req.body || {});
            res.json(entry);
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.post("/:scope/:slug/folder", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            const result = service.createFolder(scope, req.params.slug, req.body?.path);
            res.status(201).json(result);
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.post("/:scope/:slug/rename", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            const result = service.renameEntry(
                scope,
                req.params.slug,
                req.body?.oldPath,
                req.body?.newPath
            );
            res.json(result);
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    router.delete("/:scope/:slug/entry", (req: Request, res: Response) => {
        try {
            const scope = parseScopeParam(req.params.scope);
            const targetPath = req.query.path ?? req.body?.path ?? "";
            const result = service.deleteEntry(scope, req.params.slug, targetPath as string);
            res.json(result);
        } catch (err) {
            sendServiceError(res, err);
        }
    });

    return router;
}
