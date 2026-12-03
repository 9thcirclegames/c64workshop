import { WorkerError } from "../../common/workertypes";
import { getRootBasePlatform } from "../../common/util";
import { EmscriptenModule, emglobal, execMain, loadNative, moduleInstFn, print_fn, setupFS } from "../wasmutils";
import { BuildStep, BuildStepResult, gatherFiles, staleFiles, populateFiles, putWorkFile, populateExtraFiles } from "../builder";
import { makeErrorMatcher } from "../listingutils";

export function compileWiz(step: BuildStep): BuildStepResult {
    loadNative("wiz");
    var params = step.params;
    gatherFiles(step, { mainFilePath: "main.wiz" });
    var destpath = step.prefix + (params.wiz_rom_ext || ".bin");
    var errors: WorkerError[] = [];
    if (staleFiles(step, [destpath])) {
        var wiz: EmscriptenModule = emglobal.wiz({
            instantiateWasm: moduleInstFn('wiz'),
            noInitialRun: true,
            print: print_fn,
            //test.wiz:2: error: expected statement, but got identifier `test`
            printErr: makeErrorMatcher(errors, /(.+?):(\d+):\s*(.+)/, 2, 3, step.path, 1),
        });
        var FS = wiz.FS;
        setupFS(FS, 'wiz');
        populateFiles(step, FS);
        populateExtraFiles(step, FS, params.extra_compile_files);
        const FWDIR = '/share/common';
        var args = [
            '-o', destpath,
            '-I', FWDIR + '/' + (params.wiz_inc_dir || getRootBasePlatform(step.platform)),
            '-s', 'wla',
            '--color=none',
            step.path];
        args.push('--system', params.wiz_sys_type || params.arch);
        execMain(step, wiz, args);
        if (errors.length)
            return { errors: errors };
        var binout = FS.readFile(destpath, { encoding: 'binary' });
        putWorkFile(destpath, binout);
        var dbgout = FS.readFile(step.prefix + '.sym', { encoding: 'utf8' });
        var symbolmap = {};
        for (var s of dbgout.split("\n")) {
            var toks = s.split(/ /);
            // 00:4008 header.basic_start
            if (toks && toks.length >= 2) {
                var tokrange = toks[0].split(':');
                var start = parseInt(tokrange[1], 16);
                var sym = toks[1];
                symbolmap[sym] = start;
            }
        }
        return {
            output: binout, //.slice(0),
            errors: errors,
            symbolmap: symbolmap,
        };
    }
}
