import type { WASIRunner } from "../common/wasi/wasishim";
import type { ToolStdioEntry } from "../common/workertypes";

export const MAX_STDIO_STREAM_CHARS = 16384;
export const MAX_STDIO_ENTRIES = 32;

let buildStdioEntries: ToolStdioEntry[] = [];

interface ActiveEmscriptenCapture {
  tool: string;
  command: string;
  stdout: string;
  stderr: string;
}

let activeEmscripten: ActiveEmscriptenCapture | null = null;

export function formatCommandLine(argv: string[]): string {
  return argv
    .map((arg) => {
      arg = arg.replace(/[\x00-\x1f\x7f]/g, c => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
      if (arg === "") return '""';
      if (/[\s"'\\]/.test(arg)) {
        return '"' + arg.replace(/([\\"])/g, "\\$1") + '"';
      }
      return arg;
    })
    .join(" ");
}

export function clampStdioStream(raw?: string): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  if (!normalized) return undefined;
  if (normalized.length <= MAX_STDIO_STREAM_CHARS) return normalized;
  return normalized.slice(0, MAX_STDIO_STREAM_CHARS) + "\n… [output troncato]";
}

export function resetBuildStdio(): void {
  buildStdioEntries = [];
  activeEmscripten = null;
}

export function pushToolStdio(entry: ToolStdioEntry): void {
  if (buildStdioEntries.length >= MAX_STDIO_ENTRIES) return;
  const stdout = clampStdioStream(entry.stdout);
  const stderr = clampStdioStream(entry.stderr);
  const normalized: ToolStdioEntry = {
    channel: entry.channel,
    tool: clampStdioStream(entry.tool) || "",
    command: clampStdioStream(entry.command) || "",
  };
  if (stdout !== undefined) normalized.stdout = stdout;
  if (stderr !== undefined) normalized.stderr = stderr;
  if (entry.exitCode !== undefined) normalized.exitCode = entry.exitCode;
  buildStdioEntries.push(normalized);
}

export function recordWasiStdio(
  wasi: WASIRunner,
  fallbackTool?: string,
  fallbackArgs?: string[]
): void {
  const argv =
    wasi.argv && wasi.argv.length > 0
      ? wasi.argv
      : fallbackTool
        ? [fallbackTool, ...(fallbackArgs || [])]
        : ["wasi"];
  const tool = argv[0] || fallbackTool || "wasi";
  const stdout = wasi.fds[1] ? wasi.fds[1].getBytesAsString() : "";
  const stderr = wasi.fds[2] ? wasi.fds[2].getBytesAsString() : "";
  const exitCode = wasi.exited ? wasi.getErrno() : -1;
  pushToolStdio({
    channel: "wasm",
    tool,
    command: formatCommandLine(argv),
    stdout,
    stderr,
    exitCode,
  });
}

export function beginEmscriptenStdio(tool: string, args: string[]): void {
  activeEmscripten = {
    tool,
    command: formatCommandLine([tool, ...args]),
    stdout: "",
    stderr: "",
  };
}

function appendLine(current: string, line: string): string {
  if (current.length > MAX_STDIO_STREAM_CHARS) return current;
  const prefix = current ? "\n" : "";
  return current + prefix + line.slice(0, MAX_STDIO_STREAM_CHARS + 2 - current.length - prefix.length);
}

export function appendEmscriptenStdout(line: string): void {
  if (activeEmscripten && line != null) {
    activeEmscripten.stdout = appendLine(activeEmscripten.stdout, String(line));
  }
}

export function appendEmscriptenStderr(line: string): void {
  if (activeEmscripten && line != null) {
    activeEmscripten.stderr = appendLine(activeEmscripten.stderr, String(line));
  }
}

export function endEmscriptenStdio(exitCode = 0): void {
  if (!activeEmscripten) return;
  const cur = activeEmscripten;
  activeEmscripten = null;
  pushToolStdio({
    channel: "wasm",
    tool: cur.tool,
    command: cur.command,
    stdout: cur.stdout,
    stderr: cur.stderr,
    exitCode,
  });
}

export function consumeBuildStdio(): ToolStdioEntry[] {
  const out = buildStdioEntries.slice();
  buildStdioEntries = [];
  activeEmscripten = null;
  return out;
}
