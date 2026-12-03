import assert from "assert";
import { describe, it } from "mocha";
import { compile, initialize, preload } from "../../src/tools/testlib";

// Emscripten glue adds process-wide uncaughtException/unhandledRejection
// handlers each time a tool module is instantiated. Those handlers rethrow or
// abort, which kills a long-lived host (the VS Code extension), and they pile up.
describe("emscripten process listeners", function () {
  this.timeout(60000);

  const counts = () => ({
    uncaught: process.listenerCount('uncaughtException'),
    rejection: process.listenerCount('unhandledRejection'),
  });

  it("stay flat across builds", async function () {
    await preload('cc65', 'c64');
    const before = counts();
    for (let i = 0; i < 12; i++) {
      const result = await compile({
        tool: 'cc65', platform: 'c64', path: 'main.c',
        code: `int main(void) { return ${i}; }\n`,
      });
      assert.ok(result.errors === undefined || result.errors.length === 0, JSON.stringify(result.errors));
    }
    assert.deepStrictEqual(counts(), before);
  });

  it("keeps listeners the host adds itself", async function () {
    await initialize();
    const mine = () => { };
    process.on('unhandledRejection', mine);
    try {
      assert.ok(process.listeners('unhandledRejection').includes(mine));
    } finally {
      process.off('unhandledRejection', mine);
    }
  });
});
