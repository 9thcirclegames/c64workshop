var assert = require('assert');
var fs = require('fs');
var { loadPlatform } = require('../../gen/tools/emutarget.js');
var { KeyFlags } = require('../../gen/common/emu.js');

describe('C64 platform', function () {
  this.timeout(60000);

  it('runs a C64 program and accepts joystick input', async function () {
    var target = await loadPlatform('c64');
    await target.start();
    await target.loadROM(new Uint8Array(fs.readFileSync('test/roms/c64/climber.c.rom')));
    for (var i = 0; i < 62; i++) target.advanceFrame();
    target.setKeyInput(40, 40, KeyFlags.KeyDown);
    for (var i = 0; i < 30; i++) target.advanceFrame();
    var video = target.getVideo();
    assert.ok(video);
    assert.strictEqual(video.width, 392);
    assert.strictEqual(video.height, 272);
    assert.strictEqual(target.frameCount, 92);
    assert.ok(target.getPC() >= 0);
  });
});
