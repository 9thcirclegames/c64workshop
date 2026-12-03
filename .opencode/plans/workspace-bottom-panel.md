# Pannello inferiore del workspace per Problems e Output unificato

## Contesto

Serve un banco diagnostico dedicato. Oggi l'area centrale (`#workspace`) ospita solo l'editor o il tool attivo: gli errori di compilazione coprono il monitor C64 con il banner flottante `#error_alert`, i warning restano confinati nel margine dell'editor e gli stream `stdout`/`stderr` dei compilatori WASM e dei tool sul server (`c1541`, `llvm-mos`) finiscono solo nella console del browser o vengono scartati. Introduciamo sotto l'editor un pannello inferiore collassabile e ridimensionabile in stile VS Code con due schede prive di ridondanze: `Problems` (errori e warning strutturati cliccabili) e `Output` (flusso cronologico unificato per eventi IDE, toolchain WASM e tool del server filtrabile per canale).

## Approccio

- **Cattura centralizzata dello `stdio` nel worker e sul tool server:** estendere `WorkerOutputResult` e `WorkerErrorResult` (`src/common/workertypes.ts:217-284`) con `stdio?: ToolStdioEntry[]`. Raccogliere comando, `stdout`, `stderr` ed `exitCode` direttamente nei punti di esecuzione condivisi: `runWASITool` (`src/worker/wasiutils.ts:96-122`), `execMain`/`print_fn` (`src/worker/wasmutils.ts:91-97,238-241`), `assemble64TASS` (`src/worker/tools/tass64.ts:198-258`), `crunchWithExomizer` (`src/worker/tools/exomizer.ts:196-279`) e `Builder.executeBuildSteps` (`src/worker/builder.ts:250-366`).
- **Endpoint `c1541` su richiesta e `stdio` da `:3009`:** estendere `ServerBuildEnv.build` (`src/worker/server/buildenv.ts:245-284`) affinché restituisca `stdio` nei risultati `/build`, ed esporre `POST /tools/c1541` in `src/worker/server/server.ts:59-72` riusando `resolveC1541Binary` e `parseC1541ListOutput` (`src/common/contract/d64server.ts:27-137`) con `execFile` senza shell. Aggiungere sulla card `.d64` di `ArtifactsView` (`src/ide/views/artifactsview.ts:307-336`) il pulsante esplicito `c1541` che invia l'immagine `.d64` al server, apre la scheda `Output` e mostra comando `$ c1541 <file.d64> -list`, directory restituita ed esito.
- **Suddivisione verticale di `#workspace` e sostituzione di `#error_alert` su desktop:** suddividere `#workspace` (`index.html:198-199`) in `#workspace_main` (contenitore passato a `ProjectWindows` in `src/ide/ui.ts:285`) e `#workspace_bottom` (istanza di `BottomPanelView` modellata su `ArtifactsView` in `src/ide/views/artifactsview.ts:50-198`), separati da una maniglia di ridimensionamento verticale che invoca `projectWindows.resize()` (`src/ide/windows.ts:169-176`). Nell'IDE desktop (`!isEmbed`), gli errori aprono automaticamente la scheda `Problems` usando `appendErrorText`/`appendErrorHelp` (`src/ide/views/errormarkup.ts:9-40`) e `jumpToError` (`src/ide/ui.ts:1739-1746`), lasciando `#error_alert` attivo solo per `?embed=1`.

## Modifiche

- `src/common/workertypes.ts`: aggiungere l'interfaccia `ToolStdioEntry` (`channel: 'wasm' | 'server'`, `tool`, `command`, `stdout?`, `stderr?`, `exitCode?`) e il campo opzionale `stdio?: ToolStdioEntry[]` su `WorkerOutputResult` e `WorkerErrorResult`.
- `src/worker/stdio.ts` *(nuovo)*, `src/worker/wasiutils.ts`, `src/worker/wasmutils.ts`, `src/worker/listingutils.ts`, `src/worker/tools/tass64.ts`, `src/worker/tools/exomizer.ts`, `src/worker/builder.ts`: buffer `stdio` per singola build (con tetto di sicurezza sui caratteri per evitare payload eccessivi), popolato ad ogni invocazione WASM/Emscripten/remota e allegato al `WorkerResult` finale.
- `src/worker/server/buildenv.ts` e `src/worker/server/server.ts`: allegare `stdio` alle risposte di `/build` (sanificando i percorsi locali della sessione) e aggiungere `POST /tools/c1541` che valida la taglia `.d64` (`VALID_D64_SIZES`), esegue `execFile` su `c1541 <temp.d64> -list` con timeout `10s` e rimuove la directory temporanea in `finally`.
- `src/ide/views/bottompanel.ts` *(nuovo)*: componente DOM puro `BottomPanelView` con testata collassabile, maniglia di resize verticale con persistenza in `localStorage`, scheda `Problems` (errori di build, `lastWarnings`, halt runtime e violazioni contratto artefatti, cliccabili verso file e riga) e scheda `Output` (voci cronologiche con timestamp, filtri `Tutti` / `IDE` / `WASM` / `Server` e pulsante `Pulisci`).
- `src/ide/icons.ts` e `src/ide/views/artifactsview.ts`: registrare le icone Lucide mancanti (`Terminal`, `CircleX`, `ShieldCheck`) e aggiungere sulle card `.d64` il pulsante `c1541` (con `aria-label` coerente col testo visibile per rispettare WCAG `label-content-name-mismatch`) che interroga `http://<host>:3009/tools/c1541`.
- `index.html`, `src/ide/ui.ts`, `src/ide/theme.css` e `css/ui.css`: inserire `#workspace_main` e `#workspace_bottom` dentro `#workspace`; collegare `setCompileOutput`, `showErrorAlert` e `hideControlsForEmbed` a `BottomPanelView` (nascosto in `?embed=1`, dove `#error_alert` resta il canale d'errore); definire gli stili con i token `--ide-*`.
- `test/unit/`: aggiungere `test/unit/testbottompanel.ts` (JSDOM: tab `Problems` con salto a riga, filtri canale in `Output`, `Pulisci`, collasso, XSS safety con `textContent`) e test su raccolta `stdio` WASM e rotta `/tools/c1541`; aggiornare `test/unit/testicons.ts`.

## Rischi

- **Command injection e path traversal su `/tools/c1541` (CWE-78 / CWE-22):** eseguire `c1541` esclusivamente tramite `child_process.execFile` (mai `shell: true`) su un file temporaneo con nome fisso `disk.d64` creato con `fs.mkdtemp`, validando prima il buffer contro `VALID_D64_SIZES` e rimuovendo la directory in `finally`.
- **XSS su output raw dei compilatori o percorsi sorgente (CWE-79):** renderizzare tutte le righe di `Output` e i percorsi in `Problems` tramite `textContent` e i soli messaggi diagnostici con `appendErrorText`/`appendErrorHelp`.
- **Compatibilità con `test/web/testembed.js` e viste `VirtualList`:** mantenere `#workspace` come pannello centrale di Split.js e conservare `#error_alert` per `?embed=1`; invocare `projectWindows.resize()` al termine del drag e al toggle di `#workspace_bottom` affinché `MemoryView` e `DisassemblerView` ricalcolino l'altezza utile.
- **Tool server `:3009` spento o esecuzione statica:** la chiamata `c1541` usa `AbortSignal.timeout` e, qualora il server non risponda, registra in `Output` (canale `Server`) un messaggio diagnostico leggibile senza generare eccezioni non gestite.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment:** utilitario ad alta densità per ambiente di sviluppo desktop, integrato nella palette scura 9th Circle Studio (`--ide-bg`, `--ide-panel`, `--ide-raised`, `--ide-border`, `--ide-accent`).
- **Subject:** banco di diagnostica e console di toolchain per Commodore 64 (`64tass`, `cc65`, `exomizer`, `c1541` 1541 disk utility).
- **Purpose:** consultare in un solo colpo d'occhio errori/warning cliccabili e output completo degli strumenti WASM e server senza coprire né l'editor né il monitor C64.
- **Primary action:** cliccare un problema per saltare alla riga sorgente o filtrare il flusso `Output` per ispezionare l'esecuzione del compilatore o di `c1541`.
- **Audience and tone:** sviluppatori 6502/C64; tono asciutto, tecnico, con font monospace e `tabular-nums` per righe, indirizzi, byte e timestamp.
- **Content inventory:** 1) Barra tab compatta (`Problems [err/warn]`, `Output`) con controlli contestuali a destra (filtri canale `Tutti | IDE | WASM | Server`, `Pulisci`, toggle comprimi/espandi), 2) Lista problemi cliccabile o log `stdio` scrollabile internamente.
- **Constraints:** altezza minima editor preservata, maniglia di resize verticale fluida, pannello nascosto in `?embed=1`, piena usabilità nel tab `Workspace` sotto `860px`.
- **Reference:** pannello inferiore di VS Code adattato al linguaggio visivo carbon/signal-red di C64 Workshop.

### Schema ASCII del layout (`#workspace` con pannello inferiore)

```text
+-------------------+----------------------------------------------+-------------------------------+
| Explorer     [O][v]| 1   .include "basicheader.tass"              | [Rst][Pau][Run][Mut] [<<][>|] |
|-------------------| 2   Temp = $02                               +-------------------------------+
| * hello.tass main | 3   Start                                    |  +-------------------------+  |
|   basicheader.tass| 4     sei                                    |  |       C64 MONITOR       |  |
|   c64workspace    | 5     jsr $e544                              |  +-------------------------+  |
| v build        [5]|======== maniglia resize verticale ===========+-------------------------------+
|   hello.d64  .d64 | Problems [0] | Output  [Tutti|IDE|WASM|Srv] [Clr][v] | v Build Artifacts [4] |
|   hello.prg  .prg |----------------------------------------------|  build/hello.d64 [BAM][c1541] |
|   hello.lst  .lst | 14:05:12 [WASM · 64tass] $ 64tass --cbm-prg  |  BAM 35T · 1 usati / 663 lib. |
|                   |   64tass Turbo Assembler Macro V1.59.3120    |                               |
|                   | 14:05:12 [IDE] ROM caricata: $0801-$0859     |                               |
|                   | 14:05:18 [Server · c1541] $ c1541 disk -list |                               |
|                   |   0 "HELLO           " 64 2A / 663 FREE.     |                               |
+-------------------+----------------------------------------------+-------------------------------+
```

### Viewport da verificare

- **Desktop (`1280×800`):** `#workspace` diviso tra editor (~72%) e pannello inferiore (~28%), resize verticale fluido, compressione a barra singola (`34px`) e auto-apertura di `Problems` su errore di sintassi.
- **Tablet (`768×1024`, `<= 860px`):** scheda `Workspace` con editor sopra e pannello `Problems`/`Output` sotto senza overflow orizzontale.
- **Mobile (`375×812`):** filtri canale compatti a scorrimento/wrap pulito, target touch adeguati e scorrimento confinato nel corpo del pannello inferiore.
- **Embed (`?embed=1` a `600×900` e `1280×800`):** `#workspace_bottom` nascosto e `#error_alert` preservato.

## Verifica

1. **Build e controlli statici nel container:**
   - `make build`
   - `make typecheck`
2. **Test automatici:**
   - Nuovi test in `test/unit/testbottompanel.ts` (rendering `Problems` per errori e warning, click-to-line, filtri canale `Tutti`/`IDE`/`WASM`/`Server`, `Pulisci`, toggle collasso, sicurezza XSS) e test per `stdio` nel worker e validazione/esecuzione `c1541` sul server.
   - Suite completa: `make test`
3. **Verifica visiva e funzionale (`flow-visual-loop` su `http://localhost:8000` + `:3009`):**
   - Controllo screenshot e DOM a `1280×800`, `768×1024`, `375×812` e `?embed=1`.
   - Test interattivo: introdurre un errore in `hello.tass` verificando l'apertura automatica di `Problems` e il salto alla riga cliccando la voce; correggere il file verificando il log `64tass` in `Output`; cliccare `c1541` sulla card `.d64` verificando la risposta live di `:3009/tools/c1541` nel canale `Server`; zero errori in console.
