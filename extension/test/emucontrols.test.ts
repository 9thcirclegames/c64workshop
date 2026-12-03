import * as assert from 'assert';
import { describeControls, getLastKeycodeMap, clearLastKeycodeMap, Keys, makeKeycodeMap, newKeyboardHandler } from '../../src/common/emu';
import { PLATFORM_CONTROLS, controlsText } from '../../src/common/controls';

describe('emulator controls hint', function () {
  it('describes a controller from its registered key map', function () {
    clearLastKeycodeMap();
    var map = makeKeycodeMap([[Keys.UP, 0, 1], [Keys.A, 0, 2], [Keys.START, 0, 4]]);
    newKeyboardHandler([0], map);
    var hint = controlsText(describeControls(getLastKeycodeMap()));
    assert.ok(hint.startsWith('\u2190\u2191\u2193\u2192 Joystick'), hint);
    assert.ok(hint.includes('Enter Start'), hint);
    clearLastKeycodeMap();
  });

  it('has hand-written C64 controls', function () {
    assert.equal(controlsText(PLATFORM_CONTROLS.c64), '\u2190\u2191\u2193\u2192 Joystick \u00b7 Space Button');
  });
});
