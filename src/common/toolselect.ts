
// toolselect - which tool builds a file, by platform and filename.
// The one table the IDE's platform objects, the CLI, and the VS Code
// extension all use. Keep this module free of emulator imports so build-only
// code can use it without pulling in CPU cores.

import { getBasePlatform, getRootBasePlatform } from "./util";

export type ToolSelector = (fn: string) => string;

export function getToolForFilename_6502(fn: string): string {
  if (fn.endsWith("-llvm.c")) return "remote:llvm-mos";
  if (fn.endsWith("-sdcc.c") || fn.endsWith(".sdcc")) return "sdcc";   // SDCC 4.x mos6502 backend
  if (fn.endsWith(".c")) return "cc65";
  if (fn.endsWith(".h")) return "cc65";
  if (fn.endsWith(".s")) return "ca65";
  if (fn.endsWith(".ca65")) return "ca65";
  if (fn.endsWith(".dasm")) return "dasm";
  if (fn.endsWith(".acme")) return "acme";
  if (fn.endsWith(".xa")) return "xa";
  if (fn.endsWith(".tass") || fn.endsWith(".64tass")) return "64tass";
  if (fn.endsWith(".wiz")) return "wiz";
  if (fn.endsWith(".cpp")) return "oscar64";
  if (fn.endsWith(".cc")) return "oscar64";
  if (fn.endsWith(".o64")) return "oscar64";
  if (fn.endsWith(".rs")) return "urust";
  return "dasm"; // .a
}

const PLATFORM_TOOLS: { [platform: string]: ToolSelector } = {
  'c64': getToolForFilename_6502,
};

export function getToolSelector(platform: string): ToolSelector | undefined {
  return PLATFORM_TOOLS[platform]
    || PLATFORM_TOOLS[getBasePlatform(platform)]
    || PLATFORM_TOOLS[getRootBasePlatform(platform)];
}

/** The tool that builds `fn` on `platform`. Unknown platforms get the C64 tools. */
export function getToolForPlatform(platform: string, fn: string): string {
  return (getToolSelector(platform) || getToolForFilename_6502)(fn);
}
