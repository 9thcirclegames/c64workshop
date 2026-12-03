
import { C64_WASMMachine, C64_JOYPORT_AUTO, C64_JOYPORT_1, C64_JOYPORT_2, C64_JOYPORT_BOTH } from "../machine/c64";
import { BaseC64VirtualC64Platform } from "../machine/vc64";
import { Platform, Base6502MachinePlatform, Preset } from "../common/baseplatform";
import { PLATFORMS } from "../common/emu";

const C64_PRESETS : Preset[] = [
  {id:'hello-c/helloc.c', name:'Hello World', category:'Tutorials: C'},
  {id:'screen-ram/screen_ram.c', name:'Screen RAM'},
  {id:'sprite-movement/joymove.c', name:'Sprite Movement'},
  {id:'sprite-collision/sprite_collision.c', name:'Sprite Collision'},
  {id:'scrolling-single-buffer/scroll1.c', name:'Scrolling (Single Buffer)'},
  {id:'scrolling-double-buffer/scroll2.c', name:'Scrolling (Double Buffer)'},
  {id:'scrolling-multidirectional/scroll3.c', name:'Scrolling (Multidirectional)'},
  {id:'scrolling-color-ram/scroll4.c', name:'Scrolling (Color RAM Buffering)'},
  {id:'scrolling-camera/scroll5.c', name:'Scrolling (Camera Following)'},
  {id:'raster-interrupts/test_setirq.c', name:'Raster Interrupts'},
  {id:'raster-irq-library/test_display_list.c', name:'Raster IRQ Library'},
  {id:'big-scrolling-text/scrolling_text.c', name:'Big Scrolling Text'},
  {id:'sprite-retriggering/test_multiplex.c', name:'Sprite Retriggering'},
  {id:'sprite-multiplexing/test_multispritelib.c', name:'Sprite Multiplexing Library'},
  {id:'multicolor-bitmap/mcbitmap.c', name:'Multicolor Bitmap Mode'},
  {id:'lz4-bitmap/testlz4.c', name:'LZ4 Bitmap Compression'},
  {id:'music-player/musicplayer.c', name:'Music Player'},
  {id:'sid-player/siddemo.c', name:'SID Player Demo'},
  {id:'digi-sound/digisound.c', name:'Digi Sound Player'},
  {id:'sprites-in-borders/test_border_sprites.c', name:'Sprites in the Borders'},
  {id:'sprite-stretching/sprite_stretch.c', name:'Sprite Stretching'},
  {id:'linecrunch/linecrunch.c', name:'Linecrunch'},
  {id:'flexible-line-distance/fld.c', name:'Flexible Line Distance'},
  {id:'hello-64tass/hello.tass', name:'Hello World (64tass)', category:'Tutorials: Assembly'},
  {id:'hello-dasm/hello.dasm', name:'Hello World (DASM)'},
  {id:'hello-acme/hello.acme', name:'Hello World (ACME)'},
  {id:'hello-xa/hello.xa', name:'Hello World (XA)'},
  {id:'hello-oscar64/hello.cpp', name:'Hello Oscar64 (C++)', category:'Tutorials: Other Languages'},
  {id:'hello-sdcc/hello-sdcc.c', name:'Hello World (SDCC)'},
  {id:'sprite-collision-sdcc/sprite_collision-sdcc.c', name:'Sprite Collision (SDCC)'},
  {id:'hello-wiz/hello.wiz', name:'Hello Wiz'},
  {id:'side-scroller/side_scroller.c', name:'Side-Scrolling Game', category:'Examples: Games & Demos (C)'},
  {id:'fullscroll-game/fullscrollgame.c', name:'Full-Scrolling Game'},
  {id:'siege-game/siegegame.c', name:'Siege Game'},
  {id:'climber-game/climber.c', name:'Climber Game'},
  {id:'23-matches/23matches.c', name:'23 Matches'},
  {id:'plasma-demo/plasma.c', name:'Plasma Demo'},
  {id:'tgi-graphics/tgidemo.c', name:'TGI Graphics Demo'},
  {id:'up-and-away/upandaway.c', name:'Up, Up and Away'},
  {id:'eliza/eliza.c', name:'ELIZA'},
  {id:'joystick-game/main.c', name:'Joystick Game'},
  {id:'mandelbrot/mandel.c', name:'Mandelbrot'},
  {id:'scrolling-map/scrollingmap1.c', name:'Scrolling Map'},
  {id:'border-sprites-legacy/spritesinborder.c', name:'Sprites in Borders (Original)'},
  {id:'sprite-multiplexing-legacy/main.c', name:'Sprite Multiplexing (Original)'},
  {id:'fireworks/particles.cpp', name:'Fireworks (Oscar64)', category:'Examples: C++ & SDCC'},
  {id:'lunar-lander/lander.cpp', name:'Lunar Lander (Oscar64)'},
  {id:'fullscroll-game-sdcc/fullscrollgame-sdcc.c', name:'Full-Scrolling Game (SDCC)'},
  {id:'sid-tune/sidtune.dasm', name:'SID Tune (DASM)', category:'Examples: Assembly Demos'},
  {id:'bad-space-robots/viewer-badspacerobots-c64.multi.asm', name:'Bad Space Robots Bitmap Viewer'},
  {id:'dasm-grammar/main.dasm', name:'DASM Grammar Fixture'},
];

const C64_MEMORY_MAP = { main:[
  {name:'6510 Registers',start:0x0,  size:0x2,type:'io'},
  {name:'BIOS Reserved', start:0x200,   size:0xa7},
  {name:'Default Screen RAM', start:0x400,   size:1024,type:'ram'},
  //{name:'RAM',          start:0x2,   size:0x7ffe,type:'ram'},
  {name:'Cartridge ROM',start:0x8000,size:0x2000,type:'rom'},
  {name:'BASIC ROM',    start:0xa000,size:0x2000,type:'rom'},
  {name:'Upper RAM',    start:0xc000,size:0x1000,type:'ram'},
  {name:'Character ROM',start:0xd000,size:0x1000,type:'rom'},
  {name:'VIC-II I/O',   start:0xd000,size:0x0400,type:'io'},
  {name:'SID',          start:0xd400,size:0x0400,type:'io'},
  {name:'Color RAM',    start:0xd800,size:0x0400,type:'io'},
  {name:'CIA 1',        start:0xdc00,size:0x0100,type:'io'},
  {name:'CIA 2',        start:0xdd00,size:0x0100,type:'io'},
  {name:'I/O 1',        start:0xde00,size:0x0100,type:'io'},
  {name:'I/O 2',        start:0xdf00,size:0x0100,type:'io'},
  {name:'KERNAL ROM',   start:0xe000,size:0x2000,type:'rom'},
] }

// WASM C64 platform
class C64WASMPlatform extends Base6502MachinePlatform<C64_WASMMachine> implements Platform {
  private configuredJoystickPort: string = 'auto';

  // ?options=joyport=1|2|both|auto picks which joystick port(s) the
  // keyboard-joystick keys feed (default auto: both until port 2 is detected)
  newMachine()          {
    const m = new C64_WASMMachine('c64');
    this.applyJoystickPortToMachine(m, this.options.joyport || this.configuredJoystickPort);
    return m;
  }

  private applyJoystickPortToMachine(m: C64_WASMMachine | undefined, portPref?: string) {
    if (!m) return;
    const jp = String(portPref || '').toLowerCase();
    if (jp == '1') m.setJoystickPort(C64_JOYPORT_1);
    else if (jp == '2') m.setJoystickPort(C64_JOYPORT_2);
    else if (jp == 'both') m.setJoystickPort(C64_JOYPORT_BOTH);
    else m.setJoystickPort(C64_JOYPORT_AUTO);
  }

  applyRuntimeConfig(cfg: { joystickPort?: string }) {
    if (cfg?.joystickPort) {
      this.configuredJoystickPort = cfg.joystickPort;
    }
    const effectivePort = this.options?.joyport || this.configuredJoystickPort || 'auto';
    this.applyJoystickPortToMachine(this.machine, effectivePort);
  }

  getPlatformName()     { return "Commodore 64 (Chips)"; }
  getPresets()          { return C64_PRESETS; }
  readAddress(a)        { return this.machine.readConst(a); }
  getMemoryMap()        { return C64_MEMORY_MAP; }
  showHelp()            { return "https://8bitworkshop.com/docs/platforms/c64/" }
  getROMExtension(rom:Uint8Array) {
    /*
    if (rom && rom[0] == 0x00 && rom[1] == 0x80 && rom[2+4] == 0xc3 && rom[2+5] == 0xc2) return ".crt";
    */
    if (rom && rom[0] == 0x01 && rom[1] == 0x08) return ".prg";
    else return ".bin";
  }
}

// VirtualC64Web full-fidelity C64 platform
class C64VirtualC64Platform extends BaseC64VirtualC64Platform {
  getPresets()   { return C64_PRESETS; }
  getMemoryMap() { return C64_MEMORY_MAP; }
}

PLATFORMS['c64'] = C64WASMPlatform;
PLATFORMS['c64.wasm'] = C64WASMPlatform;
PLATFORMS['c64.vc64'] = C64VirtualC64Platform;
