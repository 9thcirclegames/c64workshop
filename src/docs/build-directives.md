# Build Directives

A project can contain multiple files. The build system decides how each
file is used based on directives in your source, and each file's
extension selects the tool that compiles or assembles it.

## Projects with multiple files

All files in a project must be referenced from the main project file with
one of these reference types:

- **Include file** — a source file embedded in another using an
  `#include` or similar directive.
- **Linked file** — a source file compiled/assembled and linked into the
  project alongside the main file, using the `//#link` or `;#link`
  directive. A binary file can be included in an assembly project with the
  `incbin` directive.
- **Resource file** — a file that must be included in the project but is
  neither included nor linked from the main file (for example it is
  included from a non-main file). Use the `//#resource` or `;#resource`
  directive.

Here's a C example:

```c
//#link "lzg.c"
#include "lzg.h"
```

If a file cannot be found, check the syntax. Often double quotes are
required, e.g. `#include "file.inc"`.

Only system files that are part of the compiler toolchain can be found
with the `<foo.h>` syntax.

Assembler files can include files using the `.include` or `.incbin`
directives:

```
.segment "CHARS"
.incbin "tileset.chr"
```

With DASM, make sure to quote the filename in `incbin`.

## C preprocessor defines

The preprocessor macro `__MAIN__` is defined when compiling the main C
file of a project. You can use this to run tests on your module files:

```c
//#link "file_needed_for_test.c"
#ifdef __MAIN__
#include "file_needed_for_test.h"
void main() {
    test_my_module();
}
#endif
```

The macro `__8BITWORKSHOP__` is defined on all C files.

## Build directives

Build directives are comment lines that tell the build system how to
compile, assemble, or link a project. They can appear in any source file
and are never seen by the toolchain:

- C sources mark them with `//`.
- Assembly sources mark them with `;`.

The keyword follows the comment marker and a `#`, and the line must
begin with the comment (leading whitespace is allowed).

### `//#symbol` — define a symbol

Defines a preprocessor macro, an assembler symbol, or a linker symbol:

~~~c
//#symbol [<phase>] NAME[=VALUE]
~~~

The optional *phase* is one of:

| Phase | Meaning |
| --- | --- |
| `c`, `cc`, `compiler` | C preprocessor define (default) |
| `as`, `asm`, `assembler` | assembler symbol |
| `ld`, `link`, `linker` | linker symbol |

A compiler define takes a text value (`cc65 -D`, `sdcc -D`). Assembler
and linker symbols take an integer expression:

~~~c
//#symbol VERSION=3
//#symbol as START=$8000
//#symbol ld BUILD_LIMIT=24
~~~

A compiler define set in the main file applies to every C file in the
project, so a library can size its storage from a macro the game sets
(`//#symbol MAX_ENTITIES=24`, with an `#ifndef` default in the library
header). A linker symbol is only a link-time value: it can supply a
count read at run time but cannot size a C array, and SDCC needs a
leading underscore (`//#symbol ld _LIMIT=24` for `extern char LIMIT`).

A linker symbol defined by a source file replaces (rather than
duplicates) a symbol of the same name that the platform already defines.
Linker values must be integer expressions; a text value is reported as a
build error rather than passed to the linker.

### `//#flag` — pass a raw argument

Passes arguments straight to one tool phase, with no interpretation:

~~~c
//#flag <phase> <arg> [<arg> ...]
~~~

~~~c
//#flag c <compiler-specific-flag>
//#flag as <assembler-specific-flag>
//#flag ld -m map.txt
~~~

Arguments may be quoted with single or double quotes when they contain
spaces. This is an escape hatch that the build system cannot validate.

If an argument names an uploaded file, also list it as a resource so the
IDE and CLI copy it into the build filesystem:

~~~c
//#resource "tables.bin"
~~~

### `//#tooldef` — set a typed build parameter

Sets a named build parameter that the build system understands:

~~~c
//#tooldef <phase> NAME=VALUE
~~~

The supported parameters are:

| Phase | Name | Meaning |
| --- | --- | --- |
| `ld` | `cfgfile` | linker configuration file to use (e.g. for CC65's ld65) |
| `ld` | `libargs` | comma-separated list of library/symbol arguments |
| `ld` | `code_start`, `data_start` | where SDCC's linker places the code and the RAM data (e.g. `0x4000`) |

~~~c
//#tooldef ld cfgfile=custom.cfg
//#tooldef ld libargs=<linker-arguments>
//#tooldef ld code_start=0x080d
//#tooldef ld data_start=0xc000
~~~

### Commenting out a directive

To disable a directive, break the marker; for example, use `////#` in C
or `;;#` in assembly. A directive that is already commented out is
deliberately *not* recognized.

### Legacy `#define` directives

For backwards compatibility the build system still understands the older
`#define`-based forms:

| Legacy form | Same as |
| --- | --- |
| `#define CFGFILE <file>` | `//#tooldef ld cfgfile=<file>` |
| `#define LIBARGS <a,b,...>` | `//#tooldef ld libargs=<a,b,...>` |
| `#define CC65_FLAGS <a,b,...>` | `//#flag c <a> <b> ...` |

These may be prefixed with `;` or `/` as well (for example `;#define`),
so they can appear in assembly sources. New code should prefer the
explicit `//#` directives above.

## CC65 custom config files

CC65's linker is controlled with
[configuration files](https://www.cc65.org/doc/ld65-5.html) that define
memory areas and the layout of the final binary or ROM.

Tell the linker to use a custom config file from your main C program:

~~~c
//#tooldef ld cfgfile=custom.cfg
//#resource "custom.cfg"
~~~

The legacy form is also supported:

~~~c
#define CFGFILE custom.cfg
//#resource "custom.cfg"
~~~

Note the lack of quotes around the file name.

## CC65 `#embed` directive

You can include binary files directly in
CC65 `.c` files, a feature not available from the CC65 command line. For
example, given an uploaded file `sprite.bin`:

~~~c
const char sprite[] = {
#embed "sprite.bin"
};
~~~

This creates a byte array named `sprite` with the contents of the binary
file.

The `#embed` directive is also supported in Oscar64 and Wiz files.

## File extensions

The extension of your source file determines the tool used to assemble
or compile it. Common C64 cases:

| Extension | File type | C64 tool |
| --- | --- | --- |
| `.c` | C source file | cc65 |
| `-sdcc.c`, `.sdcc` | C source file using the 6502 backend | SDCC |
| `.cpp`, `.cc`, `.o64` | C/C++ source file | Oscar64 |
| `.s`, `.ca65` | 6502 assembly | ca65 |
| `.dasm`, `.a` | 6502 assembly | DASM |
| `.acme` | 6502 assembly | ACME |
| `.xa` | 6502 assembly | XA |
| `.wiz` | Wiz source file | Wiz |
| `.rs` | Rust subset source file | urust |

Other extensions, including `.inc`, fall back to DASM.

See [C64 Toolchains](toolchains.md) for the tool and file-extension reference.
