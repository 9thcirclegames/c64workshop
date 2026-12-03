# Piano: Ambienti di esecuzione C64, rimozione MAME, wiring pannelli e integrazione VirtualC64Web

## Context
Nel codice attuale le voci `Commodore 64` (`c64`) e `Commodore 64 (WASM)` (`c64.wasm`) puntano entrambe alla stessa classe `C64WASMPlatform` (basata su `floooh/chips` in WASM), mentre `Commodore 64 (MAME)` (`c64.mame`) è un wrapper incompleto privo di asset. L'obiettivo è rimuovere MAME, esporre due ambienti chiari (`Commodore 64 (Chips)` per il debug ciclico/veloce e `Commodore 64 (VirtualC64)` basato su `virtualc64web` per l'emulazione fedele di macchina e drive 1541), garantire il funzionamento di tutti i pannelli agganciabili su ciascun ambiente e mostrare come disabilitati (`disabled` con tooltip) gli strumenti non supportati dall'ambiente attivo.

## Approach
1. **Razionalizzazione piattaforme e rimozione MAME:**
   - Rimuovere `C64MAMEPlatform` da `src/platform/c64.ts:108-146` e aggiornare `normalizePlatformID` in `src/ide/ui.ts:3689-3693` affinché i vecchi URL `?platform=c64.mame` e `?platform=c64.wasm` vengano normalizzati o risolti senza errori (mantenendo `PLATFORMS['c64.wasm'] = C64WASMPlatform` come alias retrocompatibile e registrando `PLATFORMS['c64.vc64'] = C64VirtualC64Platform`).
   - Aggiornare il menu `PLATFORMS` in `index.html:121-125` con due sole voci esplicite:
     - `Commodore 64 (Chips)` (`?platform=c64`)
     - `Commodore 64 (VirtualC64)` (`?platform=c64.vc64`)

2. **Wiring completo dei pannelli e stato `disabled` esplicito nelle toolbar (`src/ide/ui.ts`, `src/ide/views/editors.ts`, `src/ide/views/debugviews.ts`):**
   - Modificare `setupToolsBar()` (`src/ide/ui.ts:593-757`) e `setupDebugControls()` (`src/ide/ui.ts:2725-2770`) affinché tutti i pulsanti degli strumenti C64 siano sempre renderizzati nella barra `Tools` (`#disasm`, `#memory`, `#memmap`, `#breakpoints`, `#debugtree`, menu `Probes`) e nella barra `Debug` (`Reset and Debug`, `Step Backwards`, `Single Step`, `Step Over`, `Step Out`, `Next Frame`, `Run To Line`), applicando `disabled = true` e un tooltip esplicativo quando la piattaforma attiva non espone le primitive richieste.
   - Rendere `DisassemblerView` (`src/ide/views/editors.ts:922-960`) utilizzabile su qualsiasi piattaforma che esponga `disassemble` e `readAddress` anche in assenza di `saveState()` completo (usando `lastDebugState?.c?.PC ?? platform.getPC?.() ?? platform.getOriginPC?.() ?? 0x0801`), così che **Disassembly**, **Memory Browser**, **Memory Map**, **Debug Tree** e **l'ispezione hover delle variabili nell'editor** funzionino anche su `VirtualC64`.
   - Proteggere il click sui segmenti in `MemoryMapView.addBlock()` (`src/ide/views/debugviews.ts:316-320`) verificando `projectWindows.isWindow('#memory')`.

3. **Integrazione `C64VirtualC64Platform` (`virtualc64web`):**
   - Aggiungere il runtime WebAssembly di `virtualc64web` (v5.1.3, GPL-3.0: `vc64.js`, `vc64.wasm` e runner iframe same-origin `res/vc64/runner.html`) servito localmente in `res/vc64/`.
   - All'avvio, suddividere `res/c64/c64.bios` (20.480 byte = 8 KB BASIC + 4 KB CHAR + 8 KB KERNAL OpenROMs, `res/README.md:30-34`) e caricare i tre banchi in VirtualC64 tramite `wasm_loadFile`, avviando la macchina senza finestre di dialogo ROM.
   - Aggiungere in `src/worker/server/c1541.ts` l'endpoint `GET /tools/c1541/rom` che cerca la ROM 1541 (`dos1541` / `dos1541II`, 16 KB) nei percorsi di sistema del pacchetto `vice` o in `C64WS_1541_ROM_PATH` (oltre a supportare un eventuale file `1541.rom` nel workspace).
   - Quando la compilazione termina (`setCompileOutput` in `src/ide/ui.ts:1935-1962`), se il progetto ha generato un'immagine `.d64` valida e la ROM 1541 è disponibile, `C64VirtualC64Platform` monta il `.d64` su drive 8 (`wasm_loadFile(name, d64, len, 8)`) ed esegue `LOAD"*",8,1` + `RUN`; altrimenti carica ed esegue direttamente il `.prg` compilato (riportando una nota nel pannello Output qualora il `.d64` abbia fatto fallback a `.prg` per assenza della ROM 1541).
   - Collegare a `C64VirtualC64Platform` i controlli `reset()`, `pause()`, `resume()`, `isRunning()`, `setMuted()`, `readAddress(addr)` (tramite `wasm_peek`), `disassemble(addr, readfn)`, `getDebugTree()` (registri hardware VIC-II/SID/CIA1/CIA2 letti con `wasm_peek`, info ROM da `wasm_rom_info()`, stato disco `wasm_has_disk("drive8")` e cicli CPU `wasm_get_cpu_cycles()`), tastiera e joystick.

## Changes
- `index.html`: aggiornare il menu `#platformsMenuButton` (`lines 121-125`) sostituendo le tre voci attuali con `Commodore 64 (Chips)` (`?platform=c64`) e `Commodore 64 (VirtualC64)` (`?platform=c64.vc64`).
- `src/platform/c64.ts`: rimuovere `C64MAMEPlatform` e l'import di `BaseMAME6502Platform`; registrare `C64VirtualC64Platform` su `PLATFORMS['c64.vc64']` mantenendo `c64` e `c64.wasm` su `C64WASMPlatform`.
- `src/machine/vc64.ts` (nuovo) e `res/vc64/` (nuovo): implementare il bridge TypeScript e l'host per `virtualc64web` (`wasm_loadFile`, `wasm_run`, `wasm_halt`, `wasm_reset`, `wasm_peek`, `wasm_poke`, `wasm_auto_type`, `wasm_key`, `wasm_joystick`, `wasm_rom_info`, `wasm_has_disk`, `wasm_get_cpu_cycles`, gestione audio e caricamento automatico di `res/c64/c64.bios` + `.d64`/`.prg`).
- `src/worker/server/c1541.ts`: aggiungere `resolve1541RomBinary()` e la route `GET /tools/c1541/rom` per servire la ROM del drive 1541 se presente nell'ambiente container/sistema.
- `src/ide/ui.ts`:
  - aggiornare `normalizePlatformID` (`lines 3689-3693`) per accettare `c64`, `c64.wasm` (normalizzato a `c64`) e `c64.vc64`, reindirizzando `c64.mame` a `c64`;
  - aggiornare `setupToolsBar()` (`lines 626-740`) e `setupDebugControls()` (`lines 2742-2767`) per mostrare come `disabled` (con tooltip) i pulsanti non supportati dalla piattaforma attiva;
  - aggiornare `refreshWindowList()` (`lines 853-876`) e `setCompileOutput()` (`lines 1935-1962`) per passare anche l'eventuale artefatto `.d64` alla piattaforma quando supportato (`loadDisk` / `loadROM`).
- `src/ide/views/editors.ts` e `src/ide/views/debugviews.ts`: consentire a `DisassemblerView` di operare con `disassemble + readAddress` anche senza `saveState()`, e verificare `projectWindows.isWindow('#memory')` in `MemoryMapView`.
- `test/unit/testbuildparams.ts`, `test/unit/testurust.ts`, `test/unit/testbooks.ts`, `test/unit/testtoolselect.ts`, `test/unit/testtoolmeta.ts`, `test/unit/testprojectbrowser.ts`: rimuovere i riferimenti a `c64.mame`, aggiungere `c64.vc64` e i test per l'abilitazione/disabilitazione dei tool per piattaforma e per l'endpoint ROM 1541 / fallback `.prg`.

## Risks
- **Assenza della ROM 1541 nel pacchetto Debian `vice` standard:** il pacchetto Debian `vice` in `contrib` spesso non include i file firmware proprietari Commodore in `/usr/share/vice/DRIVES/`. Il piano gestisce questo caso in modo trasparente: se `GET /tools/c1541/rom` e il workspace non contengono una ROM 1541, `C64VirtualC64Platform` esegue automaticamente il fallback al caricamento diretto del `.prg` compilato in RAM e mostra un messaggio chiaro nel pannello Output indicando come fornire `1541.rom` se si desidera l'emulazione del drive 1541.
- **Isolamento WebGL / SDL2 / Audio di `virtualc64web`:** `virtualc64web` utilizza global Emscripten (`Module`, canvas `#canvas`, SDL2 event listeners su `window`). Eseguirlo dentro un iframe same-origin leggero (`res/vc64/runner.html`) evita qualsiasi conflitto con CodeMirror, i listener tastiera dell'IDE e l'istanza WASM di `chips`, permettendo comunque chiamate sincrone dirette a `iframe.contentWindow.Module._wasm_peek(...)` per il Memory Browser, il Disassembler e il Debug Tree.

## UI
```text
Menu PLATFORMS                   Barra Tools su Commodore 64 (VirtualC64)
+----------------------------+   +--------------------------------------------------------+
| ✓ Commodore 64 (Chips)     |   | [Code][Assets] | [Disasm][Mem][Map][BP(off)][Tree] |   |
|   Commodore 64 (VirtualC64)|   | [Probes ▾ (off)] | [Search][Help]                      |
+----------------------------+   +--------------------------------------------------------+
```
- **Viewports da verificare:** Desktop (`1440x900`), Tablet (`1024x768`), Mobile (`390x844`).

## Verification
- `make typecheck`: verifica l'assenza di errori TypeScript su IDE, worker e server.
- `make test`: esegue l'intera suite di test unitari, inclusi i nuovi test su `c64` vs `c64.vc64`, rimozione di `c64.mame`, gating dei pulsanti nella toolbar e fallback `.d64` -> `.prg`.
- Verifica visuale e runtime nel browser (`http://localhost:8000`):
  1. Verificare il menu `PLATFORMS` con le due voci `Commodore 64 (Chips)` e `Commodore 64 (VirtualC64)` e il redirect di `?platform=c64.mame` a `c64`.
  2. Su `Commodore 64 (Chips)`: verificare che tutti i pannelli (`Disassembly`, `Memory Browser`, `Memory Map`, `Breakpoints`, `Debug Tree`, `Probes`, `Debug Info`, `Replay Slider`) siano attivi e funzionanti.
  3. Su `Commodore 64 (VirtualC64)`: verificare l'avvio automatico con OpenROMs, il caricamento di un progetto `.prg` e di un progetto con `.d64`, il funzionamento di `Memory Browser`, `Memory Map`, `Disassembly` e `Debug Tree` tramite `wasm_peek`, e lo stato `disabled` (con tooltip) per `Breakpoints`, `Probes` e controlli di step/time-travel.
