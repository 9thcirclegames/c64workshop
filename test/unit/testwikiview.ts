import assert from "assert";
import { describe, it } from "mocha";
import {
  expandWikiLinksInHtml,
  renderWikiArticle,
  slugifyHeading,
  WikiPaneView,
  WikiTopic,
} from "../../src/ide/views/wikiview";
import {
  isRightPaneCollapsed,
  setRightPaneCollapsed,
  setupSplits,
} from "../../src/ide/layout";

const { JSDOM } = require("jsdom");

const SAMPLE_TOPICS: WikiTopic[] = [
  {
    id: "index",
    title: "Quick Guide",
    category: "Getting Started",
    html: [
      "<h1>Quick Guide</h1>",
      "<p>Welcome to C64 Workshop. Read [[editor|Source Editor]] or [[memory#hex-inspection|Hex Inspection]].</p>",
      "<h2>Start and save</h2>",
      "<p>Pick a workspace from the header selector.</p>",
      "<h2>Run and debug</h2>",
      "<p>Use the runtime controls above the C64 monitor.</p>",
    ].join(""),
  },
  {
    id: "editor",
    title: "Source Editor",
    category: "Getting Started",
    html: [
      "<h1>Source Editor</h1>",
      "<p>CodeMirror 6 editor with 6502 completion. See <a href=\"memory.md#hex-inspection\">Memory Browser</a>.</p>",
      "<h2>Gutter</h2>",
      "<p>Shows address, hex bytes and cycle badges.</p>",
      "<h3>Gutter</h3>",
      "<p>Duplicate heading should receive deduplicated slug id.</p>",
    ].join(""),
  },
  {
    id: "memory",
    title: "Memory Browser",
    category: "Debugging & Memory",
    html: [
      "<h1>Memory Browser</h1>",
      "<p>Inspect the 64 KB address space of the Commodore 64.</p>",
      "<h2>Hex inspection</h2>",
      "<p>Jump to any address such as $D020 or $0400.</p>",
    ].join(""),
  },
];

describe("Wiki reader helpers & WikiPaneView", function () {
  it("slugifies headings and expands [[wiki]] syntax outside code blocks", function () {
    assert.strictEqual(slugifyHeading("Start & Save!"), "start-save");
    const html = expandWikiLinksInHtml(
      "<p>See [[editor|Source Editor]] and [[memory#Hex inspection]] but not <code>[[raw]]</code>.</p>"
    );
    assert.ok(html.includes('<a href="editor.md" class="wiki-internal-link">Source Editor</a>'));
    assert.ok(html.includes('<a href="memory.md#hex-inspection" class="wiki-internal-link">memory</a>'));
    assert.ok(html.includes("<code>[[raw]]</code>"));
  });

  it("sanitizes HTML, assigns deduplicated heading ids, rewrites .md links and extracts TOC", function () {
    const dom = new JSDOM("<!doctype html><html><body><div id=\"host\"></div></body></html>");
    const oldDocument = global.document;
    const oldWindow = (global as any).window;
    const oldGetComputedStyle = (global as any).getComputedStyle;
    global.document = dom.window.document;
    (global as any).window = dom.window;
    (global as any).getComputedStyle = dom.window.getComputedStyle;
    try {
      const host = dom.window.document.getElementById("host") as HTMLElement;
      const headings = renderWikiArticle(
        host,
        SAMPLE_TOPICS[1].html + '<img src=x onerror="window.__xss=1">',
        (id) => id.replace(/\.md$/, "")
      );
      assert.strictEqual((dom.window as any).__xss, undefined);
      assert.deepStrictEqual(headings, [
        { id: "gutter", text: "Gutter", level: 2 },
        { id: "gutter-1", text: "Gutter", level: 3 },
      ]);
      const link = host.querySelector("a[href]") as HTMLAnchorElement;
      assert.ok(link);
      assert.strictEqual(link.getAttribute("href"), "#help/memory#hex-inspection");
    } finally {
      global.document = oldDocument;
      (global as any).window = oldWindow;
      (global as any).getComputedStyle = oldGetComputedStyle;
      dom.window.close();
    }
  });

  it("renders categorized topic selector, TOC, search results and prev/next navigation", async function () {
    const dom = new JSDOM("<!doctype html><html><body><div id=\"pane\"></div></body></html>");
    const oldDocument = global.document;
    const oldWindow = (global as any).window;
    const oldGetComputedStyle = (global as any).getComputedStyle;
    global.document = dom.window.document;
    (global as any).window = dom.window;
    (global as any).getComputedStyle = dom.window.getComputedStyle;
    try {
      const navigated: Array<{ topicId: string; sectionId?: string }> = [];
      const host = dom.window.document.getElementById("pane") as HTMLElement;
      const view = new WikiPaneView({
        topics: SAMPLE_TOPICS,
        initialTopicId: "index",
        onNavigateTopic: (topicId, sectionId) => navigated.push({ topicId, sectionId }),
      });
      view.mount(host);

      const optgroups = host.querySelectorAll(".wiki-topic-select optgroup");
      assert.strictEqual(optgroups.length, 2);
      assert.strictEqual(optgroups[0].getAttribute("label"), "Getting Started");
      assert.strictEqual(optgroups[1].getAttribute("label"), "Debugging & Memory");

      const tocOptions = host.querySelectorAll(".wiki-toc-select option");
      assert.strictEqual(tocOptions.length, 3); // placeholder + 2 h2 sections

      // Prev is hidden on first topic; Next points to "editor"
      const prevBtn = host.querySelector(".wiki-nav-prev") as HTMLButtonElement;
      const nextBtn = host.querySelector(".wiki-nav-next") as HTMLButtonElement;
      assert.strictEqual(prevBtn.hidden, true);
      assert.strictEqual(nextBtn.hidden, false);
      nextBtn.click();
      assert.strictEqual(view.getActiveTopicId(), "editor");
      assert.strictEqual(navigated[navigated.length - 1].topicId, "editor");

      // Search inside the wiki pane and click a hit
      const searchInput = host.querySelector(".wiki-search-input") as HTMLInputElement;
      searchInput.value = "D020";
      searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const hits = host.querySelectorAll<HTMLButtonElement>(".wiki-search-hit");
      assert.ok(hits.length >= 1, "should find Memory Browser section mentioning $D020");
      hits[0].click();
      assert.strictEqual(view.getActiveTopicId(), "memory");
    } finally {
      global.document = oldDocument;
      (global as any).window = oldWindow;
      (global as any).getComputedStyle = oldGetComputedStyle;
      dom.window.close();
    }
  });

  it("toggles right pane collapse and restores split sizes in layout.ts", function () {
    const dom = new JSDOM(
      "<!doctype html><html><body><div id=\"notebook\"><div id=\"sidebar\"></div><div id=\"workspace\"></div><div id=\"emulator\"></div></div></body></html>"
    );
    const oldDocument = global.document;
    const oldWindow = (global as any).window;
    const oldGetComputedStyle = (global as any).getComputedStyle;
    global.document = dom.window.document;
    (global as any).window = dom.window;
    (global as any).getComputedStyle = dom.window.getComputedStyle;
    try {
      let resizePlatformCalls = 0;
      let resizeWindowsCalls = 0;
      setupSplits({
        getPlatformId: () => "c64",
        isEmbed: false,
        hasLocalStorage: false,
        resizePlatform: () => { resizePlatformCalls++; },
        resizeWindows: () => { resizeWindowsCalls++; },
      });

      assert.strictEqual(isRightPaneCollapsed(), false);
      assert.strictEqual(dom.window.document.body.classList.contains("right-pane-closed"), false);

      setRightPaneCollapsed(true);
      assert.strictEqual(isRightPaneCollapsed(), true);
      assert.strictEqual(dom.window.document.body.classList.contains("right-pane-closed"), true);
      assert.strictEqual(dom.window.document.getElementById("emulator")?.getAttribute("aria-hidden"), "true");
      assert.strictEqual(resizePlatformCalls, 1);
      assert.strictEqual(resizeWindowsCalls, 1);

      setRightPaneCollapsed(false);
      assert.strictEqual(isRightPaneCollapsed(), false);
      assert.strictEqual(dom.window.document.body.classList.contains("right-pane-closed"), false);
      assert.strictEqual(dom.window.document.getElementById("emulator")?.getAttribute("aria-hidden"), "false");
      assert.strictEqual(resizePlatformCalls, 2);
      assert.strictEqual(resizeWindowsCalls, 2);
    } finally {
      global.document = oldDocument;
      (global as any).window = oldWindow;
      (global as any).getComputedStyle = oldGetComputedStyle;
      dom.window.close();
    }
  });
});
