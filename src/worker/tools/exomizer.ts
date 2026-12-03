import { WASIRunner } from "../../common/wasi/wasishim";
import { CrunchReport, WorkerError } from "../../common/workertypes";
import { BuildError, BuildStep, BuildStepResult, getWorkFileAsString, putWorkFile } from "../builder";
import { re_crlf } from "../listingutils";
import { loadWASMBinary } from "../wasmutils";
import { runWASI } from "../wasiutils";

export type ExomizerMode = "sfx" | "mem";

export interface ExomizerCrunchOptions {
    mode: ExomizerMode;
    /**
     * For `sfx`: jump target address (e.g. 0x0810), or `'sys'` / `'basic'`.
     * For `mem`: optional load address override (`-l`).
     */
    target?: number | "sys" | "basic";
    /** Extra CLI flags passed to exomizer (e.g. `['-n']`) */
    flags?: string[];
}

export interface ExomizerCrunchResult {
    output?: Uint8Array;
    report?: CrunchReport;
    errors: WorkerError[];
}

// Matches directives in assembly (`;`) or C/C++ (`//`) comments:
//   ; @c64lp:crunch sfx $0810
//   ; @c64workshop:crunch sfx $0810
//   // @c64lp:crunch sfx sys
//   ;#crunch mem
//   //#crunch sfx $080d -n
const re_crunchDirective = /^[ \t]*(?:;|\/\/)[ \t]*(?:@(?:c64lp|c64workshop):crunch|#crunch)\b([^\r\n]*)/i;

export function parseAddressToken(token: string): number | undefined {
    const t = token.trim();
    if (/^\$[0-9a-f]+$/i.test(t)) {
        return parseInt(t.slice(1), 16);
    }
    if (/^0x[0-9a-f]+$/i.test(t)) {
        return parseInt(t.slice(2), 16);
    }
    if (/^\d+$/.test(t)) {
        return parseInt(t, 10);
    }
    return undefined;
}

/**
 * Parse a `; @c64lp:crunch ...` / `; @c64workshop:crunch ...` / `;#crunch ...`
 * directive from source code. Returns null when no crunch directive is present.
 * Throws BuildError when a crunch directive is present but malformed.
 */
export function parseCrunchDirective(code: string): ExomizerCrunchOptions | null {
    if (!code) return null;
    for (const line of code.split("\n")) {
        const m = re_crunchDirective.exec(line);
        if (!m) continue;
        const raw = m[1].trim();
        if (!raw) {
            throw new BuildError("crunch directive error: expected mode 'sfx' or 'mem'");
        }
        const tokens = raw.split(/\s+/);
        const modeTok = tokens[0].toLowerCase();
        if (modeTok !== "sfx" && modeTok !== "mem") {
            throw new BuildError(`crunch directive error: unsupported mode '${tokens[0]}' (expected 'sfx' or 'mem')`);
        }
        const mode: ExomizerMode = modeTok;
        let target: number | "sys" | "basic" | undefined;
        const flags: string[] = [];

        for (let i = 1; i < tokens.length; i++) {
            const tok = tokens[i];
            if (tok.startsWith("-")) {
                flags.push(tok);
                continue;
            }
            if (target === undefined) {
                const lower = tok.toLowerCase();
                if (mode === "sfx" && (lower === "sys" || lower === "basic")) {
                    target = lower;
                    continue;
                }
                const addr = parseAddressToken(tok);
                if (addr !== undefined && addr >= 0 && addr <= 0xffff) {
                    target = addr;
                    continue;
                }
                throw new BuildError(`crunch directive error: invalid target address '${tok}'`);
            } else {
                flags.push(tok);
            }
        }

        return { mode, target, flags };
    }
    return null;
}

/**
 * Inspect a 2-byte-header `.prg` image to determine its load address and, if
 * it begins with a BASIC stub (`10 SYS xxxx`), the decoded SYS start address.
 */
export function inspectPrgAddresses(prg: Uint8Array): { loadAddress: number; sysAddress?: number } {
    if (!prg || prg.length < 2) {
        return { loadAddress: 0 };
    }
    const loadAddress = prg[0] | (prg[1] << 8);
    if (loadAddress === 0x0801 && prg.length >= 8) {
        // Scan first BASIC line for SYS token (0x9e)
        for (let i = 6; i < Math.min(prg.length, 24); i++) {
            if (prg[i] === 0x9e) {
                let j = i + 1;
                while (j < prg.length && prg[j] === 0x20) j++;
                let addr = 0;
                let digits = 0;
                while (j < prg.length && prg[j] >= 0x30 && prg[j] <= 0x39 && digits < 5) {
                    addr = addr * 10 + (prg[j] - 0x30);
                    j++;
                    digits++;
                }
                if (digits > 0 && addr <= 0xffff) {
                    return { loadAddress, sysAddress: addr };
                }
                break;
            }
            if (prg[i] === 0x00) break;
        }
    }
    return { loadAddress };
}

let wasiModule: WebAssembly.Module | null = null;

function formatHex16(addr: number): string {
    return "$" + addr.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Crunch a `.prg` binary buffer using the WASI-compiled Exomizer (`sfx` or `mem`).
 */
export function crunchWithExomizer(
    prgData: Uint8Array,
    options: ExomizerCrunchOptions,
    sourcePath: string = "main.prg"
): ExomizerCrunchResult {
    const errors: WorkerError[] = [];
    if (!prgData || prgData.byteLength < 3) {
        return {
            errors: [{ path: sourcePath, line: 0, msg: "exomizer: input .prg is empty or missing 2-byte load address" }],
        };
    }

    if (!wasiModule) {
        wasiModule = new WebAssembly.Module(loadWASMBinary("exomizer"));
    }

    const { loadAddress: origLoad, sysAddress: origSys } = inspectPrgAddresses(prgData);
    const inFile = "input.prg";
    const outFile = "output.prg";

    const args: string[] = ["exomizer", options.mode];
    let resolvedStartAddress = origSys ?? origLoad;

    if (options.mode === "sfx") {
        if (typeof options.target === "number") {
            args.push(formatHex16(options.target));
            resolvedStartAddress = options.target;
        } else if (options.target === "basic") {
            args.push("basic");
            resolvedStartAddress = origLoad;
        } else if (options.target === "sys") {
            args.push("sys");
            resolvedStartAddress = origSys ?? origLoad;
        } else if (origLoad === 0x0801 && origSys !== undefined) {
            args.push("sys");
            resolvedStartAddress = origSys;
        } else {
            args.push(formatHex16(origLoad));
            resolvedStartAddress = origLoad;
        }
    } else {
        // mem mode
        if (typeof options.target === "number") {
            args.push("-l", formatHex16(options.target));
            resolvedStartAddress = options.target;
        }
    }

    if (options.flags && options.flags.length) {
        args.push(...options.flags);
    }

    args.push("-o", outFile, inFile);

    const runOnce = (extraFlags: string[]) => {
        const runArgs = args.slice(0, args.length - 3).concat(extraFlags, ["-o", outFile, inFile]);
        const wasi = new WASIRunner();
        wasi.initSync(wasiModule!);
        wasi.fs.putFile("./" + inFile, new Uint8Array(prgData));
        wasi.addPreopenDirectory(".");
        wasi.setArgs(runArgs);
        const runErrors: WorkerError[] = [];
        runWASI(wasi, runErrors);
        return {
            wasi,
            runErrors,
            stdout: wasi.fds[1].getBytesAsString(),
            stderr: wasi.fds[2].getBytesAsString(),
            output: wasi.fs.getFile("./" + outFile)?.getBytes(),
        };
    };

    let attempt = runOnce([]);
    // On very small ~50B crunched payloads, Exomizer's default lower-right char
    // effect hook (`i_effect=0` at $07E7) can oscillate `transfer_len` across
    // the 3-byte `jmp stage2start` threshold ("Parse failure."). Retry with `-n`.
    if (
        (!attempt.output || attempt.output.byteLength < 2) &&
        options.mode === "sfx" &&
        !args.includes("-n") &&
        /Parse failure/i.test(attempt.stderr)
    ) {
        attempt = runOnce(["-n"]);
    }

    errors.push(...attempt.runErrors);
    const stdout = attempt.stdout;
    const stderr = attempt.stderr;

    if (stderr.trim()) {
        for (const line of stderr.split(re_crlf)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            if (/^error:/i.test(trimmed)) {
                errors.push({ path: sourcePath, line: 0, msg: "exomizer: " + trimmed.replace(/^error:\s*/i, "") });
            }
        }
    }

    if (errors.length) {
        return { errors };
    }

    const output = attempt.output;
    if (!output || output.byteLength < 2) {
        return {
            errors: [{
                path: sourcePath,
                line: 0,
                msg: "exomizer did not produce an output .prg" + (stderr.trim() ? ` (${stderr.trim()})` : ""),
            }],
        };
    }

    const { loadAddress: crunchedLoad, sysAddress: crunchedSys } = inspectPrgAddresses(output);
    const originalSize = prgData.byteLength;
    const crunchedSize = output.byteLength;
    const savedBytes = originalSize - crunchedSize;
    const ratio = originalSize > 0 ? crunchedSize / originalSize : 1;
    const pct = (ratio * 100).toFixed(1);

    const summary =
        `Exomizer ${options.mode} (start ${formatHex16(resolvedStartAddress)}` +
        (crunchedSys ? `, decruncher SYS ${crunchedSys}` : "") +
        `): ${originalSize}B -> ${crunchedSize}B (${savedBytes >= 0 ? "-" + savedBytes : "+" + (-savedBytes)}B, ${pct}%), load ${formatHex16(crunchedLoad)}`;

    const report: CrunchReport = {
        tool: "exomizer",
        mode: options.mode,
        originalSize,
        crunchedSize,
        savedBytes,
        ratio,
        startAddress: resolvedStartAddress,
        loadAddress: crunchedLoad,
        decruncherSysAddress: crunchedSys,
        summary,
        rawOutput: stdout,
    };

    return {
        output,
        report,
        errors: [],
    };
}

/**
 * Scan the files involved in a build for a crunch directive (`; @c64lp:crunch ...`),
 * or check `step.params.crunch`, and if present crunch the resulting `.prg` output.
 */
export function findBuildCrunchOptions(paths: string[], params?: any): { options: ExomizerCrunchOptions; sourcePath: string } | null {
    if (params && params.crunch) {
        return { options: params.crunch as ExomizerCrunchOptions, sourcePath: paths[0] || "main.prg" };
    }
    for (const p of paths) {
        if (!p) continue;
        try {
            const text = getWorkFileAsString(p);
            if (!text) continue;
            const opts = parseCrunchDirective(text);
            if (opts) {
                return { options: opts, sourcePath: p };
            }
        } catch {
            // Binary file in workfs, skip
        }
    }
    return null;
}

export function crunchBuildStep(step: BuildStep): BuildStepResult {
    const path = step.path || (step.files && step.files[0]) || "main.prg";
    const opts: ExomizerCrunchOptions = (step.params && step.params.crunch) || { mode: "sfx", target: "sys" };
    const input = step.files && step.files[0] ? (putWorkFile as any) : null;
    void input;
    return {
        errors: [{ path, line: 0, msg: "Use crunchWithExomizer or ; @c64lp:crunch directive" }],
    };
}
