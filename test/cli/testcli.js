var assert = require('assert');
var fs = require('fs');
var path = require('path');
var os = require('os');
var { execFileSync } = require('child_process');

const CLI = path.join(__dirname, '../../gen/tools/8bws.js');
const ROM = 'test/roms/c64/climber.c.rom';
const SOURCE = 'test/fixtures/c64-debug.c';

function cli(...args) {
    return execFileSync('node', [CLI, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function cliJSON(...args) { return JSON.parse(cli(...args, '--json')); }
function cliFails(...args) {
    try { cli(...args); } catch (e) { return e; }
    assert.fail('expected the command to fail: ' + args.join(' '));
}

describe('8bws CLI (C64)', function () {
    this.timeout(120000);
    var dir;
    before(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), '8bws-c64-test-')); });
    after(function () { fs.rmSync(dir, { recursive: true, force: true }); });

    it('lists C64 as the only build platform and exposes its tools', function () {
        const platforms = cliJSON('list-platforms');
        assert.ok(platforms.success);
        assert.deepStrictEqual(Object.keys(platforms.data.platforms), ['c64']);
        assert.strictEqual(platforms.data.platforms.c64.arch, '6502');
        const tools = cliJSON('list-tools');
        assert.ok(tools.data.tools.includes('cc65'));
        assert.ok(!tools.data.tools.includes('ecs'));
    });

    it('builds a C64 program to a PRG and reports the output size', function () {
        const out = path.join(dir, 'hello.prg');
        const r = cliJSON('build', '--platform', 'c64', 'examples/hello-c/helloc.c', '-o', out);
        assert.ok(r.success, r.error);
        assert.strictEqual(r.data.tool, 'cc65');
        assert.strictEqual(fs.statSync(out).size, r.data.outputSize);
        assert.deepStrictEqual(Array.from(fs.readFileSync(out).slice(0, 2)), [1, 8]);
    });

    it('checks a program without writing an output file', function () {
        const r = cliJSON('build', '--platform', 'c64', SOURCE, '--check');
        assert.ok(r.success, r.error);
        assert.strictEqual(r.command, 'check');
    });

    it('builds a workspace directory using its nested main and configured toolchain', function () {
        const ws = path.join(dir, 'workspace');
        fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
        fs.writeFileSync(path.join(ws, 'c64workspace.json'), JSON.stringify({ main: 'src/main.dasm', assembler: '64tass', defines: ['BORDER_COLOR=7'] }));
        fs.writeFileSync(path.join(ws, 'src/main.dasm'), '* = $0801\n lda #BORDER_COLOR\n rts\n');
        const out = path.join(dir, 'workspace.prg');
        const result = cliJSON('build', ws, '-o', out);
        assert.strictEqual(result.data.platform, 'c64');
        assert.strictEqual(result.data.tool, '64tass');
        assert.deepStrictEqual(Array.from(fs.readFileSync(out).slice(0, 5)), [1, 8, 0xa9, 7, 0x60]);
        fs.writeFileSync(path.join(ws, 'c64workspace.json'), JSON.stringify({ main: '../warn.c' }));
        assert.ok(cliFails('build', ws).status !== 0);
    });

    it('lists and copies indexed workspace assets from a toolchain root', function () {
        const root = path.join(dir, 'toolchains');
        const example = path.join(root, 'examples', 'demo');
        fs.mkdirSync(example, { recursive: true });
        fs.mkdirSync(path.join(root, 'extension', 'out'), { recursive: true });
        fs.writeFileSync(path.join(example, 'main.c'), 'int main(void) { return 0; }\n');
        fs.writeFileSync(path.join(example, 'asset.bin'), Buffer.from([0, 255, 7]));
        fs.writeFileSync(path.join(example, 'c64workspace.json'), '{"main":"main.c","assembler":"cc65"}');
        const template = { id: 'demo/main.c', saveAs: 'main.c', name: 'Demo', category: 'Examples', tool: 'cc65',
            files: ['demo/asset.bin', 'demo/c64workspace.json'], shared: [] };
        fs.writeFileSync(path.join(root, 'extension', 'out', 'presets.json'), JSON.stringify({ version: 1, headers: {},
            platforms: [{ id: 'c64', name: 'C64', family: 'Computers', dir: '', templates: [template] }] }));
        const call = (...args) => JSON.parse(execFileSync('node', [CLI, ...args, '--json'], {
            encoding: 'utf8', env: { ...process.env, EIGHTBITWORKSHOP_ROOT: root }, stdio: ['ignore', 'pipe', 'pipe'],
        }));
        assert.strictEqual(call('presets', 'c64').data.templates[0].id, 'demo/main.c');
        const dest = path.join(dir, 'copied-workspace');
        assert.strictEqual(call('new', 'c64/main.c', dest).data.main, 'main.c');
        assert.deepStrictEqual(fs.readFileSync(path.join(dest, 'asset.bin')), Buffer.from([0, 255, 7]));
        assert.ok(fs.existsSync(path.join(dest, 'c64workspace.json')));
    });

    it('reports compilation warnings and errors', function () {
        const warn = path.join(dir, 'warn.c');
        fs.writeFileSync(warn, 'int main(void) { const const int x = 3; return x; }\n');
        const r = cliJSON('build', '--platform', 'c64', warn, '--check');
        assert.ok(r.success, r.error);
        assert.ok(r.data.warnings.some(w => w.severity === 'warning'));
        const bad = path.join(dir, 'bad.c');
        fs.writeFileSync(bad, 'int main(void) { return missing_symbol; }\n');
        assert.ok(cliFails('build', '--platform', 'c64', bad).status !== 0);
    });

    it('detects a C64 source file and its evidence', function () {
        const source = path.join(dir, 'detect.c');
        fs.writeFileSync(source, '#include <c64.h>\nvoid main(void) { VIC.bgcolor0 = 0; }\n');
        const r = cliJSON('detect', source);
        assert.ok(r.success);
        assert.strictEqual(r.data.detections[0].platform, 'c64');
        assert.ok(r.data.detections[0].evidence.length);
    });

    for (const [slug, name] of [['hello-sdcc', 'hello'], ['sprite-collision-sdcc', 'sprite_collision']]) {
        it('builds the C64 SDCC ' + name + ' preset as a PRG', function () {
            const out = path.join(dir, name + '-sdcc.prg');
            cli('build', '-p', 'c64', 'examples/' + slug + '/' + name + '-sdcc.c', '-o', out);
            const bin = fs.readFileSync(out);
            assert.strictEqual(bin[0] | bin[1] << 8, 0x801);
            assert.strictEqual(bin[6], 0x9e);
        });
    }

    it('runs a C64 ROM and produces JSON without compiler chatter', function () {
        const r = cliJSON('run', '--platform', 'c64', '--frames', '5', ROM);
        assert.ok(r.success, r.error);
        assert.strictEqual(r.data.frames, 5);
        assert.strictEqual(r.data.width, 392);
        assert.strictEqual(r.data.height, 272);
    });

    it('builds and runs a source file', function () {
        const r = cliJSON('run', '--platform', 'c64', 'examples/hello-c/helloc.c', '--frames', '5');
        assert.ok(r.success, r.error);
        assert.strictEqual(r.data.frames, 5);
    });

    it('writes a screenshot and a frame sequence', function () {
        const shot = path.join(dir, 'shot.png');
        cliJSON('run', '--platform', 'c64', '--frames', '5', '--png', shot, ROM);
        assert.ok(fs.statSync(shot).size > 0);
        const frames = path.join(dir, 'frames');
        fs.mkdirSync(frames);
        const r = cliJSON('run', '--platform', 'c64', '--frames', '3', '--frames-dir', frames, ROM);
        assert.ok(r.success, r.error);
        assert.deepStrictEqual(fs.readdirSync(frames).sort(), ['frame_00000.png', 'frame_00001.png', 'frame_00002.png']);
        assert.ok(/ffmpeg -framerate \d+ -i .*frame_%05d\.png/.test(r.data.ffmpeg));
    });

    it('breaks on a source symbol and disassembles the stopped program', function () {
        const out = cli('run', '--platform', 'c64', SOURCE, '-e', 'break draw_char 600; pc 2');
        assert.match(out, /break \$[0-9A-F]+: HIT/);
        assert.match(out, /_draw_char/);
    });

    it('steps and rewinds instructions, and dumps memory', function () {
        const out = cli('run', '--platform', 'c64', '-e', 'run 5; step 3; back 2; pc 1; mem 0x0400 8', ROM);
        assert.match(out, /back 2: PC=\$[0-9A-F]{4}/);
        assert.match(out, /^0400:( [0-9A-F]{2}){8}/m);
    });

    it('runs commands from a script file', function () {
        const f = path.join(dir, 'test.script');
        fs.writeFileSync(f, '# comment\nrun 5\necho hello-from-script\n');
        assert.match(cli('run', '--platform', 'c64', '--script', f, ROM), /hello-from-script/);
        cliFails('run', '--platform', 'c64', '-e', 'frobnicate', ROM);
    });

    it('rejects unknown platforms and unrecognized ROMs', function () {
        cliFails('run', '--platform', 'nosuchplatform', '--frames', '1', ROM);
        cliFails('run', ROM);
    });

    it('accepts the legacy compile, check and compilerun aliases', function () {
        assert.strictEqual(cliJSON('compile', '--platform', 'c64', SOURCE, '--check').command, 'check');
        assert.strictEqual(cliJSON('check', '--platform', 'c64', SOURCE).command, 'check');
        assert.ok(cliJSON('compilerun', '--platform', 'c64', SOURCE, '--frames', '5').success);
    });

    it('does not ghost joystick 2 into joystick 1', function () {
        const src = path.join(dir, 'joy1.c');
        fs.writeFileSync(src, [
            'void main(void) {',
            '  __asm__("sei");',
            '  *(unsigned char*)0xdc02 = 0xff;',
            '  *(unsigned char*)0xdc00 = 0xff;',
            '  *(unsigned char*)0xdc03 = 0x00;',
            '  for (;;) *(unsigned char*)0x0400 = (~*(unsigned char*)0xdc01) & 0x1f;',
            '}',
        ].join('\n'));
        const out = cli('run', '-p', 'c64', src, '-e', 'run 300; keydown RIGHT; run 10; keydown UP; run 10; mem 0x0400 1');
        assert.match(out, /^0400: 09\b/m);
    });
});
