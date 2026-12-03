# C64 Workshop

![Build Status](https://github.com/9thcirclegames/c64workshop/actions/workflows/node.js.yml/badge.svg)

C64 Workshop is a development environment for the Commodore 64. It builds your
code as you type, then runs the result in a built-in emulator.

Based on the open-source [8bitworkshop](https://github.com/8bitworkshop/8bitworkshop) project.

## Use Online

The upstream 8bitworkshop is available at https://8bitworkshop.com/latest/.

## Features

* C64 compilers and assemblers — see [C64 Toolchains](src/docs/toolchains.md)
* Built-in C64 emulator with keyboard and joystick input
* Debugger with breakpoints, stepping, memory browser, and disassembly
* Asset editor for bitmaps and palettes
* Server-backed workspace folders, editable project settings, and examples
* Export program binaries, save screenshots/videos, and share playable links

## Install Locally

Requirements:

* [Node.js](https://nodejs.org/) 24.x
* [npm](https://www.npmjs.com/)
* `make` and `git`
* Python 3 (for the local dev server)
* Access to the private GitHub Packages package `@9thcirclegames/brand-web`
  (a token with `read:packages` and permission to the package). Configure npm
  authentication for `npm.pkg.github.com` in your user configuration or CI
  secret; never put the token in this repository. The project `.npmrc` only
  selects the registry for the `@9thcirclegames` scope.
  For GitHub Actions, grant this repository access under the package's
  **Manage Actions access** settings; the workflows use `GITHUB_TOKEN` with
  `packages: read` and do not store a package token in the repository.

To clone just the main branch, with blobs fetched lazily:

```sh
git clone --filter=blob:none -b main --single-branch \
  git@github.com:9thcirclegames/c64workshop.git
```

Drop the `--filter` option if you want to browse history offline.

To build C64 Workshop:

```sh
# On Windows, use the `UCRT64` shell from https://msys2.org/
# On Linux/macOS, just type:
make
```

`make` initializes git submodules, installs npm dependencies, builds the
TypeScript and lezer grammars, and runs esbuild.

### Workspaces

Each user workspace is a directory under `workspaces/`. The optional
`c64workspace.json` describes its startup file, category and build options.
The directory can be the root of its own Git repository; manage Git using your
preferred external tools. Built-in workspaces in `examples/` are read-only;
duplicate one to keep changes on disk.
The D64 builder can produce a 40-track image, but currently allocates files
only on tracks 1–35; it does not provide extra usable capacity.

The workspace API is intended for a trusted local installation, not as an
authenticated multi-user service. `C64WS_WORKSPACES_DIR` selects a different
workspace root. The server binds to loopback by default; Compose binds its
container interface but publishes the port on host loopback only. Non-loopback
or HTTPS deployments require an explicit `C64WS_ALLOWED_ORIGINS`, a trusted
proxy and external authentication and access controls.

### Develop with VSCode

To fix TypeScript errors in VSCode:
* Open any TypeScript file
* Open the command palette (Cmd+Shift+P)
* Select "TypeScript: Select TypeScript Version"
* Select "Use Workspace Version"

### Start Local Web Server

Start a web server on http://localhost:8000/ while TypeScript compiles
in the background:

```sh
make dev
```

### Run Tests

```sh
# To avoid "API rate limited exceeded" errors, set `TEST8BIT_GITHUB_TOKEN`,
# see: https://github.com > Settings > Developer settings > Personal access tokens
export TEST8BIT_GITHUB_TOKEN="<github_personal_access_token>"

make test
```

## Command-Line Tool

The `8bws` CLI builds and runs projects headlessly, without a browser.
It is useful for scripting, CI, and regression tests.

```sh
# Build a source file to a C64 program file
npm run cli -- build --platform c64 hello.c -o hello.prg --symbols

# Run a C64 program for 200 frames and take a screenshot
npm run cli -- run --platform c64 --frames 200 --png shot.png game.prg

# Run with a debugger script (symbolic addresses come from the build)
npm run cli -- run --platform c64 hello.c -e "break _main; pc 4"

npm run cli -- list-platforms
npm run cli -- list-tools
```

Run scripts (`-e` or `--script <file>`) can `run`, `break`, `step`,
`trace`, `hist`, `key`, `mem`, `screen`, `pc`, `info`, `reset`, and
`echo`. Run `npm run cli -- help` for the full list.

## Documentation

The IDE manual lives in [`src/docs/`](src/docs/index.md):

* [IDE Overview](src/docs/index.md)
* [Managing Files](src/docs/managing-files.md) — workspaces, import and export
* [Build Directives](src/docs/build-directives.md) — multi-file projects
* [C64 Toolchains](src/docs/toolchains.md) — tools and file extensions
* [Debugger](src/docs/breakpoints.md) — breakpoints and stepping
* [Embedding the IDE](src/docs/embedding-ide.md) — iframe embeds

## Contributing

Thank you for your contribution!

The 8bitworkshop IDE is intended for a diverse audience using a wide range of devices.
It likes:
* Running locally
* Vanilla TypeScript against Web APIs
* Stable/mature dependencies
* Running decently on 10-year old Chromebooks
* Working (or degrading gracefully) on 5-year old browsers
* Not changing anything described in the 8bitworkshop books too much

The code samples in `examples/` are intended to be studied by humans.
LLM usage for generating code samples is discouraged, as they tend to hide subtle errors in code and in comments, and it diminishes the human achievement and human-to-human communication aspects of the project.
Please thoroughly review and edit such code.

Adapting third party sample code with permissive licenses and giving credit to the original author(s) is encouraged.

## Credits

8bitworkshop is created and maintained by
[Steven E. Hugg](https://github.com/8bitworkshop).

Major contributors:
* [Fred Sauer](https://github.com/fredsa) - CodeMirror 6 editor migration and general IDE work.
* [Mike DX](https://github.com/MikeDX) - Library code and examples.
* [Micah Cowan](https://github.com/micahcowan) - IDE enhancements.
* NotExactlySiev - Debug-symbol improvements.

The emulators, compilers, assemblers, and libraries that this project
builds on are credited in [Dependencies](#dependencies) and retain their
own licenses (see [License](#license)).

For the complete list of contributors, see the
[GitHub contributors graph](https://github.com/8bitworkshop/8bitworkshop/graphs/contributors).

## License

The original source code in this repository is Copyright © 2016-2026
[Steven E. Hugg](https://github.com/8bitworkshop) and is licensed under the
[GPL-3.0](https://github.com/8bitworkshop/8bitworkshop/blob/master/LICENSE).

This project also bundles and links against third-party components,
including emulators, compilers, and libraries. These components are
**not** covered by the GPL-3.0 license above; they remain under their
own licenses, and you must comply with those terms when redistributing
this project or a modified version of it. 
See the individual dependencies' own license files for details.

All included code samples located in the `examples/` directory are licensed under
[CC0](https://creativecommons.org/publicdomain/zero/1.0/)
unless a different license is explicitly stated within the specific code sample.

## Dependencies

### Emulators

* https://www.mamedev.org/ (BSD-3-Clause)

### Compilers

* https://cc65.github.io/ (zlib)
* http://sdcc.sourceforge.net/ (GPL-2)
* http://mcpp.sourceforge.net/ (BSD-2; used by SDCC)
* https://github.com/wiz-lang/wiz (MIT)
* https://github.com/drmortalwombat/oscar64/ (GPL-3.0)
* https://github.com/sehugg/urust
* https://github.com/llvm-mos/llvm-mos-sdk

### Assemblers/Linkers

* https://dasm-assembler.github.io/ (GPL-2)
* https://www.floodgap.com/retrotech/xa/ (GPL-2)
* https://github.com/8bitworkshop/acme (GPL-2.0)

### Dev Kits / Libraries

* https://github.com/mbitsnbites/liblzg (Zlib)

### Firmware

The emulator cores need system firmware to boot. Only freely
distributable replacement images are included — see
[`mame/roms/README.md`](mame/roms/README.md) for their provenance and
licenses.

### Related Projects

* https://github.com/8bitworkshop/8bit-tools (CC0-1.0)
* https://github.com/8bitworkshop/awesome-8bitgamedev (Public Domain)
* https://github.com/8bitworkshop/8bitworkshop-compilers

## Tool Server (experimental)

This experimental feature uses a Docker container to provide compiler tools
such as [llvm-mos](https://github.com/llvm-mos/llvm-mos-sdk). You must run it
locally and build your own Docker container.

```sh
docker build -t 8bitws-server-debian scripts/docker
docker run -p 3009:3009 8bitws-server-debian
echo '{"REMOTE_URL":"http://localhost:3009/build"}' > remote.json
```

Then add `&tool=llvm-mos` to your URL, for example:
[http://localhost:8000/?platform=c64&file=sprite_collision.c&tool=llvm-mos](http://localhost:8000/?platform=c64&file=sprite_collision.c&tool=llvm-mos).
You can also use the `-llvm.c` suffix to select this toolchain.
