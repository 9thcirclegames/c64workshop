import { WASIRunner } from "../../common/wasi/wasishim";
import { defineArgs, extraArgsFor } from "../../common/toolmeta";
import { CodeListing, CodeListingMap, SourceLine, WorkerError } from "../../common/workertypes";
import { BuildStep, BuildStepResult, fixParamsWithDefines, gatherFiles, putWorkFile, staleFiles } from "../builder";
import { re_crlf } from "../listingutils";
import { loadWASMBinary } from "../wasmutils";
import { populateWASIFiles, runWASI } from "../wasiutils";

// File switch banner in `64tass --line-numbers -L`:
// :1	;******  Processing input file: main.tass
// :2	;******  Processing file: inc.tass
// :1	;******  Return to file: main.tass
const re_fileSwitch = /^:\d+\s+;\*{6}\s+(?:Processing (?:input )?file|Return to file):\s+(.+?)\s*$/;

// Listing line with `--line-numbers`:
// 7	.080d	a9 02		lda #$02		lda #$02
// 2	>0801	0b 08 0a 00			.word (+), 10
// 6	.080d					start
const re_listingLine = /^(\d+)\t([.>])([0-9a-f]+)(?:\t([0-9a-f]{2}(?: [0-9a-f]{2})*))?(?:\t+([^\t]*))?(?:\t+(.*))?$/i;

// VICE label format (`--vice-labels -l`):
// al 80d .start
const re_viceLabel = /^al\s+([0-9a-f]+)\s+\.(\S+)/i;

// Native 64tass label format (`-l` without `--vice-labels`):
// start           = $080d
const re_eqLabel = /^([A-Za-z_.$][\w.$]*)\s*=\s*\$([0-9a-f]+)\b/i;

// Diagnostics emitted by 64tass on stderr:
// main.tass:2:6: error: not defined ident 'unknown_sym'
// main.tass:3:8: warning: unused const 'foo' [-Wunused-const]
// main.tass:1:10: fatal error: can't open file 'missing.tass'
// main.tass: note: searched in the global scope
const re_diagnostic = /^([^\s:][^:]*):(?:(\d+):(?:(\d+):)?)?\s*(fatal error|error|warning|note):\s*(.+)$/i;

function normalizePath(p: string): string {
    return p.replace(/^\.\//, "").trim();
}

export function parse64TASSLabels(text: string): { [sym: string]: number } {
    const symbolmap: { [sym: string]: number } = {};
    for (const line of text.split(re_crlf)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(";")) continue;
        const mVice = re_viceLabel.exec(trimmed);
        if (mVice) {
            symbolmap[mVice[2]] = parseInt(mVice[1], 16);
            continue;
        }
        const mEq = re_eqLabel.exec(trimmed);
        if (mEq) {
            symbolmap[mEq[1]] = parseInt(mEq[2], 16);
        }
    }
    return symbolmap;
}

export function parse64TASSListing(
    lsttext: string,
    listings: CodeListingMap,
    defaultPath?: string
): CodeListingMap {
    let currentPath: string | null = defaultPath ? normalizePath(defaultPath) : null;
    let currentListing: CodeListing | null =
        currentPath ? (listings[currentPath] || (listings[currentPath] = { lines: [] })) : null;

    const deferredLabelLines: { path: string; line: SourceLine }[] = [];

    for (const rawLine of lsttext.split(re_crlf)) {
        const mSwitch = re_fileSwitch.exec(rawLine);
        if (mSwitch) {
            currentPath = normalizePath(mSwitch[1]);
            currentListing = listings[currentPath] || (listings[currentPath] = { lines: [] });
            continue;
        }
        const mLine = re_listingLine.exec(rawLine);
        if (!mLine || !currentListing || !currentPath) continue;

        const linenum = parseInt(mLine[1], 10);
        const kind = mLine[2];
        const offset = parseInt(mLine[3], 16);
        const insns = mLine[4] ? mLine[4].trim() : undefined;
        const disasm = mLine[5] ? mLine[5].trim() : "";

        if (insns) {
            currentListing.lines.push({
                path: currentPath,
                line: linenum,
                offset,
                insns,
                iscode: kind === "." && disasm.length > 0,
            });
        } else if (kind === ".") {
            deferredLabelLines.push({
                path: currentPath,
                line: {
                    path: currentPath,
                    line: linenum,
                    offset,
                    iscode: false,
                },
            });
        }
    }

    // Append label-only lines after instruction lines so offset->line maps to
    // the instruction line while line->offset also resolves breakpoints placed
    // directly on a standalone label line.
    for (const item of deferredLabelLines) {
        const lst = listings[item.path];
        if (lst && !lst.lines.some((l) => l.line === item.line.line)) {
            lst.lines.push(item.line);
        }
    }

    return listings;
}

export function parse64TASSErrors(
    stderr: string,
    defaultPath: string
): { errors: WorkerError[]; warnings: WorkerError[] } {
    const errors: WorkerError[] = [];
    const warnings: WorkerError[] = [];

    for (const rawLine of stderr.split(re_crlf)) {
        const m = re_diagnostic.exec(rawLine);
        if (!m) continue;
        const path = normalizePath(m[1]) || defaultPath;
        const line = m[2] ? parseInt(m[2], 10) : 0;
        const col = m[3] ? parseInt(m[3], 10) : undefined;
        const kind = m[4].toLowerCase();
        const msg = m[5].trim();

        if (kind === "note") {
            continue;
        }

        const diag: WorkerError = {
            path,
            line,
            msg,
        };
        if (col != null && col > 0 && line > 0) {
            diag.start = col - 1;
            const quoted = /'([^']+)'/.exec(msg);
            const spanLen = quoted && quoted[1].length > 0 ? quoted[1].length : 1;
            diag.end = diag.start + spanLen;
        }
        if (kind === "warning") {
            diag.severity = "warning";
            warnings.push(diag);
        } else {
            diag.severity = "error";
            errors.push(diag);
        }
    }

    return { errors, warnings };
}

function getListingOrigin(listings: CodeListingMap): number | undefined {
    let origin: number | undefined;
    for (const key in listings) {
        for (const line of listings[key].lines) {
            if (line.insns && (origin === undefined || line.offset < origin)) {
                origin = line.offset;
            }
        }
    }
    return origin;
}

let wasiModule: WebAssembly.Module | null = null;

export function assemble64TASS(step: BuildStep): BuildStepResult {
    gatherFiles(step, { mainFilePath: "main.tass" });
    const binpath = step.prefix + ".prg";
    const lstpath = step.prefix + ".lst";
    const sympath = step.prefix + ".lbl";

    if (staleFiles(step, [binpath])) {
        fixParamsWithDefines(step.path, step.params);
        if (!wasiModule) {
            wasiModule = new WebAssembly.Module(loadWASMBinary("64tass"));
        }
        const wasi = new WASIRunner();
        wasi.initSync(wasiModule);
        populateWASIFiles(wasi, step);

        const extraArgs = extraArgsFor("64tass", step.params && step.params.buildArgs);
        const hasFormatArg = extraArgs.some(
            (a) => a === "--nostart" || a === "-b" || a === "--cbm-prg" || a === "--atari-xex" || a === "--apple-ii"
        );

        const args = ["64tass"];
        if (!hasFormatArg) {
            args.push("--cbm-prg");
        }
        args.push(
            "--line-numbers",
            "-o", binpath,
            "-L", lstpath,
            "--vice-labels",
            "-l", sympath
        );
        if (step.params?.symbols?.assembler) {
            args.push(...defineArgs("64tass", step.params.symbols.assembler));
        }
        if (extraArgs.length) {
            args.push(...extraArgs);
        }
        args.push(step.path);

        wasi.setArgs(args);
        const runtimeErrors: WorkerError[] = [];
        runWASI(wasi, runtimeErrors);

        const stderr = wasi.fds[2].getBytesAsString();
        const { errors, warnings } = parse64TASSErrors(stderr, step.path);
        errors.push(...runtimeErrors);

        if (errors.length) {
            return { errors: warnings.concat(errors) };
        }

        const lstout = wasi.fs.getFile("./" + lstpath)?.getBytesAsString() || "";
        const symout = wasi.fs.getFile("./" + sympath)?.getBytesAsString() || "";
        const output = wasi.fs.getFile("./" + binpath)?.getBytes();

        if (!output) {
            return {
                errors: warnings.concat([
                    { path: step.path, line: 0, msg: "64tass did not produce an output file" },
                ]),
            };
        }

        const listings: CodeListingMap = {};
        for (const path of step.files) {
            listings[path] = { lines: [] };
        }
        parse64TASSListing(lstout, listings, step.path);
        if (listings[step.path]) {
            listings[step.path].text = lstout;
        }

        putWorkFile(binpath, output);
        putWorkFile(lstpath, lstout);
        putWorkFile(sympath, symout);

        return {
            output,
            warnings,
            listings,
            symbolmap: parse64TASSLabels(symout),
            origin: getListingOrigin(listings),
        } as any;
    }
}
