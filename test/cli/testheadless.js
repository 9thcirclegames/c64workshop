
var assert = require('assert');
var { loadPlatform } = require('../../gen/tools/emutarget.js');

// Platforms must start without the IDE: no #emuoverlay, no jQuery, and no
// main element (loadPlatform passes null, like the CLI and the extension).
describe('headless platform start', function () {
    it('should start C64 without the IDE', async function () {
        var target = await loadPlatform('c64');
        await target.start();
        var video = target.getVideo();
        assert.equal(video.width, 392);
        assert.equal(video.height, 272);
    });
});
