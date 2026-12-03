# C64 Workshop — Quick Guide

Write C or assembly, build as you type, and run the result on a Commodore 64.

## Start and save

- Pick an example in **Project Select**, or choose **New project** from the menu.
- **Project & workspace files** shows the loaded project and files saved in this browser workspace.
- Changes are saved automatically in the current workspace. Use **Download** to save a source file, compiled program, or ZIP to your computer.
- **Import files** copies files into the workspace. Imported files are not linked to the originals on your computer.

See [Managing Files](managing-files.md) for import, export, and GitHub sync.

## Run and debug

Click the screen to use the keyboard and joystick. The toolbar can reset, pause,
resume, step, and rewind the emulator. Click a source-line gutter to add a
breakpoint. **F1** opens help for the active view.

## Explore the sidebar

Hover a sidebar item for a short explanation. Press **F1** for the active
view's full guide.

| View | Use it to… |
| --- | --- |
| [Editor](editor.md) | Edit source files and inspect listings or headers |
| [Disassembly](disasm.md) | Follow CPU instructions |
| [Memory Browser](memory.md) | Inspect memory in hexadecimal |
| [Memory Map](memmap.md) | See code and data locations |
| [Memory Probe](memprobe.md) | Explore memory activity |
| [CRT Probe](crtprobe.md) | See activity across the screen raster |
| [Probe Log](probelog.md) | Trace CPU and memory events |
| [Scanline I/O](scanlineio.md) | Inspect I/O by scanline |
| [Symbol Profiler](symbols.md) | Count activity per symbol |
| [Call Graph](callgraph.md) | Explore calls and CPU time |
| [Debug Tree](debugtree.md) | Inspect emulator state |
| [Breakpoints](breakpoints.md) | Manage execution stops |
| [Asset Editor](asseteditor.md) | Edit source-backed graphics and palettes |

## Learn more

- [Build Directives](build-directives.md) — include and link files.
- [C64 Toolchains](toolchains.md) — compilers, assemblers, and file extensions.
- [Editor](editor.md) — editing and keyboard shortcuts.
- [Upstream: 8bitworkshop](https://github.com/8bitworkshop/8bitworkshop) — the project C64 Workshop builds on.
