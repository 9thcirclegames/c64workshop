
//var IDEURL = 'https://8bitworkshop.com/dev/';
var IDEURL = 'http://localhost:8000/';

function testCompile(browser, platform_id, platform_name) {
  // wait for page to load
  browser
    .waitForElementVisible('body')
    .waitForElementVisible('#booksMenuButton')
    .waitForElementVisible('#preset_select')
    .assert.containsText('#platformsMenuButton', platform_name)
    .waitForElementNotVisible('#compile_spinner', time=10000)
    .waitForElementNotVisible('#error_alert')
    .waitForElementNotPresent('.bootbox-alert');

  browser.waitForElementVisible('#emuscreen');
  browser.waitForElementVisible('.emuvideo');
  browser.waitForElementVisible('a[href="#memmap"]');
}

function testDebugging(browser, platform_id) {
    // do some debugging
    browser
      .waitForElementVisible('#dbg_go.btn_active')
      .click('#dbg_step')
      .waitForElementVisible('#dbg_step.btn_stopped')
      .waitForElementVisible('#mem_info')
      .click('#dbg_restart')
      .waitForElementVisible('#dbg_restart.btn_stopped')
      .waitForElementVisible('#mem_info')
      .click('#dbg_tovsync')
      .waitForElementVisible('#dbg_tovsync.btn_stopped')
      .waitForElementVisible('#mem_info')
      .click('#dbg_go')
      .waitForElementVisible('#dbg_go.btn_active')
      .waitForElementNotVisible('#mem_info');
      /*
      .click('a[href="#disasm"]')
      .click('a[href="#memory"]')
      .click('a[href="#memmap"]')
      */
}

function testTourDialog(browser) {
    // tour dialog dismiss
    browser
      .waitForElementVisible('#step-0')
      .click('button[data-role="end"]');
}

function testInitialLoad(exports, platform_id) {
  exports['load '+platform_id+' none'] = function(browser) {
    browser.url(IDEURL + '?platform='+platform_id+"&file=NOEXIST");
    browser.waitForElementVisible('.bootbox-alert'); // test unknown file alert (TODO: check text)
    browser.waitForElementNotVisible('#error_alert'); // but it will build anyway
    testTourDialog(browser);
  }
}

function testPlatform(exports, platform_id, platform_name, numPresets) {
  testInitialLoad(exports, platform_id);
  for (let i=1; i<=numPresets; i++) {
    exports['load '+platform_id+' '+i] = function(browser) {
      browser.click('#preset_select option:nth-child('+(i+1)+')');
      testCompile(browser, platform_id, platform_name);
      browser.getTitle( (title) => { console.log(title); } );
      testDebugging(browser, platform_id);
    }
  }
  exports['end '+platform_id] = function(browser) {
    browser.end();
  }
  exports['@tags'].push(platform_id);
}

///

var ex = module.exports;
ex['@tags'] = []

testPlatform(ex, 'c64', 'Commodore 64', 16);
