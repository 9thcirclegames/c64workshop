import {
    C64WorkspaceConfig,
    SupportedAssemblerId,
    WorkspaceCrunchConfig,
    WorkspaceDiskConfig,
    WorkspaceLanguage,
    WorkspaceOutputConfig,
} from "./pipeline/workspaceconfig";

export type WorkspaceScope = "user" | "examples";

export interface WorkspaceSummary {
    id: string;
    scope: WorkspaceScope;
    slug: string;
    name: string;
    category: string;
    language: WorkspaceLanguage;
    main: string;
    assembler: SupportedAssemblerId;
    readOnly: boolean;
    hasConfig: boolean;
    hasGit: boolean;
    sourceCount: number;
    otherCount: number;
    displayPath: string;
}

export interface WorkspaceFileEntry {
    path: string;
    encoding: "utf8" | "base64";
    data: string;
    size: number;
}

export interface WorkspaceSnapshot {
    summary: WorkspaceSummary;
    config: C64WorkspaceConfig;
    files: WorkspaceFileEntry[];
    folders: string[];
}

export interface CreateWorkspaceRequest {
    slug?: string;
    name: string;
    category?: string;
    language?: WorkspaceLanguage;
    main?: string;
    assembler?: SupportedAssemblerId;
    flags?: string[];
    defines?: string[];
    crunch?: Partial<WorkspaceCrunchConfig>;
    disk?: Partial<WorkspaceDiskConfig>;
    output?: Partial<WorkspaceOutputConfig>;
    duplicateFrom?: string;
}

export function formatWorkspaceId(scope: WorkspaceScope, slug: string): string {
    return `${scope}/${slug}`;
}

export function parseWorkspaceId(raw: string): { scope: WorkspaceScope; slug: string } | null {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
    const slash = trimmed.indexOf("/");
    if (slash <= 0 || slash === trimmed.length - 1) return null;
    const scope = trimmed.slice(0, slash);
    const slug = trimmed.slice(slash + 1);
    if ((scope !== "user" && scope !== "examples") || slug.includes("/")) {
        return null;
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(slug) || slug === "." || slug === "..") {
        return null;
    }
    return { scope, slug };
}
