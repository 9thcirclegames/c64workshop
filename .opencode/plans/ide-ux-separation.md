# Separazione UX tra Explorer, barra Tools, controlli C64 e pannello Build Artifacts

## Contesto

Oggi tre funzioni convivono compresse. La colonna sinistra (`#sidebar`) mescola nello stesso elenco piatto i file sorgente, i listing generati e tutti i tool di analisi, mentre la barra `.workspace-subheader` ospita i comandi di esecuzione dell'emulatore lontano dallo schermo C64. Separare queste quattro superfici rende l'ambiente leggibile e lascia spazio nella barra superiore ai tool delle prossime wave: gli output compilati compaiono sia sotto `build/` nell'Explorer sia con metadati completi (`.prg`, BAM e directory `.d64`, crunch, download) sotto il monitor C64.

## Approccio

- **File Explorer gerarchico in `#sidebar`:** estrarre un componente DOM puro `createProjectExplorer` (modellato su `createProjectBrowser` in `src/ide/projectbrowser.ts:12-76`) alimentato da `CodeProject.iterateFiles` (`src/ide/project.ts:308-312`) e da una mappa separata di file generati di sola lettura `CodeProject.generatedFiles` popolata in `processBuildResult` (`src/ide/project.ts:374-378`) sotto `build/` (configurabile tramite `output.dir` in `src/common/pipeline/workspaceconfig.ts:48-54`). Cliccare un file sorgente o generato apre la rispettiva vista in `ProjectWindows.createOrShow` (`src/ide/windows.ts:67-104`).
- **Barra Tools con pittogrammi in `.workspace-subheader`:** sostituire nella subheader i controlli runtime con `#tools_bar`, riusando `renderGlyphIcons` (`src/ide/icons.ts:50-58`) e `viewTip` (`src/ide/viewtips.ts:25-37`). Esporre come pittogrammi diretti `Editor` (ritorno rapido al sorgente), `Asset Editor`, `Disassembly`, `Memory Browser`, `Memory Map`, `Breakpoints` e `Debug Tree`, raccogliendo i 6 strumenti di analisi dinamica (`CRT Probe`, `Memory Probe`, `Scanline I/O`, `Probe Log`, `Symbol Profiler`, `Call Graph`, più `Timing` e `Trace Lines`) nel menu compatto `Probes` e lasciando `Search` e `Help` a destra. Ricliccare il tool attivo riporta all'ultimo file sorgente aperto.
- **Controlli runtime sopra il monitor C64 e pannello Build Artifacts sotto:** spostare `#toolbar` (`setupDebugControls` in `src/ide/ui.ts:2052-2098`), `#speed_bar`, `#verilog_bar` e `#compile_spinner` dentro `.emulator-runtime-bar` in testa a `#emulator`, mantenendo invariati gli ID DOM e le scorciatoie (`Toolbar` in `src/ide/toolbar.ts:35-102`). Sotto `#emuscreen` e `#emucontrols`, montare `#artifacts_dock` con un `ArtifactsView` (`src/ide/views/artifactsview.ts:32-208`) aggiornato ad ogni `setCompileOutput` (`src/ide/ui.ts:1283-1345`), dotato di testata collassabile, riepilogo BAM/directory 1541 (`parseD64Directory` in `src/common/contract/index.ts:659` e `formatD64DirectoryPreview` in `src/common/pipeline/artifacts.ts:6-24`) e pulsanti di download singoli e `.zip`.

## Modifiche

- `src/common/pipeline/workspaceconfig.ts`: aggiungere `dir?: string` (default `"build"`, validato come segmento relativo sicuro senza `..`) in `WorkspaceOutputConfig` e `parseWorkspaceConfig`.
- `src/ide/project.ts`: aggiungere `generatedFiles` su `CodeProject`, popolato in `processBuildResult` con `build/<entry.filename>` (`.prg`, `.dbg`, `.vs`, `.d64`) e `build/<listing>.lst`, senza riversarli in `filedata` né in LocalForage o GitHub sync.
- `src/ide/explorer.ts` *(nuovo)*: albero gerarchico cartelle/file con stato di espansione per cartella, indicatore `main` sul file principale, cartella `build/` per gli output generati, sezione opzionale per gli header toolchain aperti (`openHeaderViews`) e rendering testuale sicuro (`textContent`).
- `index.html`: aggiornare `.workspace-subheader` per ospitare `#tools_bar`; ristrutturare `#sidebar` come `Explorer`; ristrutturare `#emulator` in tre fasce verticali (`.emulator-runtime-bar` con `#toolbar`/`#speed_bar`/`#compile_spinner`, `.emulator-stage` con `#replaydiv`/`#emuscreen`/`#emucontrols`, `#artifacts_dock` sotto lo schermo C64).
- `src/ide/icons.ts` e `src/ide/viewtips.ts`: aggiungere i pittogrammi Lucide per i tool (`FileCode2`, `Palette`, `Cpu`, `Binary`, `Layers`, `OctagonPause`, `ListTree`, `Activity`, `CircleHelp`, `Folder`, `FolderOpen`, `FileText`, `Package`, `ChevronRight`, `ChevronDown`) e il tip per `#artifacts`.
- `src/ide/ui.ts`: separare `refreshWindowList()` in `refreshExplorer()` + `setupToolsBar()` + sincronizzazione dello stato attivo tra Explorer e barra Tools; montare e aggiornare `ArtifactsView` dentro `#artifacts_dock` (mantenendo il supporto all'hash `#artifacts` che espande e porta in vista il dock); adattare `hideControlsForEmbed()` per `?embed=1`.
- `src/ide/views/artifactsview.ts`: rifinire il componente per l'uso come dock collassabile sotto il monitor C64 (header compatto con toggle espandi/comprimi, badge stato pipeline, metadati `.prg` load/end/SYS, riepilogo `.d64` con blocchi BAM liberi/occupati e directory ispezionabile, download singolo e `.zip`, apertura rapida del file generato nell'editor/hex viewer).
- `src/ide/theme.css` e `css/ui.css`: stili con token `--ide-*` per `.workspace-subheader` (pulsanti pittogramma `30x30`, stato `.is-active`, dropdown `Probes`), albero `.project-explorer`, `.emulator-runtime-bar`, riduzione del margine superiore superfluo di `.emuvideo` e layout flessibile scrollabile per `#artifacts_dock` senza tagli su schermi bassi.
- `test/unit/`: aggiungere test unitari JSDOM per `explorer.ts`, barra Tools/icone, `output.dir` in `workspaceconfig.ts` e rendering metadati/BAM/download di `ArtifactsView`; aggiornare `testicons.ts` e `testprojectbrowser.ts`.

## Rischi

- **Loop di compilazione o inquinamento dello storage/GitHub sync:** tenere i file di `build/` in `CodeProject.generatedFiles` invece che in `filedata` evita che il salvataggio automatico su IndexedDB, `resolveDependencies` o il push GitHub trattino `.prg` e `.d64` come sorgenti utente.
- **Compatibilità con test E2E e modalità embed (`?embed=1`):** conservare gli ID `#toolbar`, `#compile_spinner`, `#speed_bar`, `#emuscreen`, `.emuvideo`, `#workspace` e `#mobiletabs` preserva tutti i selettori usati da `test/web/testembed.js`; in modalità `embed=1` `#artifacts_dock` parte compresso per lasciare priorità visiva al monitor C64.
- **Altezza verticale ridotta nella colonna destra:** rendere `#emulator` un contenitore flex con `.emulator-runtime-bar` fissa in alto e scorrimento verticale fluido per stage + `#artifacts_dock` (collassabile a `34px`) impedisce che il canvas C64 o la tabella artefatti vengano tagliati su schermi da portatile.
- **Sicurezza XSS sui nomi file:** come in `projectbrowser.ts`, tutti i percorsi nell'Explorer e in `ArtifactsView` usano esclusivamente `textContent` e nodi DOM espliciti.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment:** utilitario ad alta densità, coerente con il design system scuro 9th Circle Studio (`--ide-bg`, `--ide-panel`, `--ide-raised`, `--ide-border`, `--ide-accent`, font `9CS Jost` e monospace per indirizzi esadecimali, taglie e blocchi BAM).
- **Subject:** ambiente di sviluppo Commodore 64 con ispezione immediata degli artefatti hardware reali (`$0801` BASIC `SYS`, settori BAM su traccia 18 e directory 1541).
- **Purpose:** tenere distinti i file del progetto, la selezione degli strumenti di analisi, il governo dell'esecuzione C64 e l'ispezione/download degli artefatti compilati.
- **Primary action:** scrivere codice nell'editor centrale osservando in tempo reale l'esecuzione sul monitor C64 e gli artefatti prodotti sotto lo schermo.
- **Audience and tone:** sviluppatori C64/6502; tono tecnico, asciutto, leggibile a colpo d'occhio (`tabular-nums` su byte, indirizzi e blocchi disco).
- **Content inventory:** 1) Editor/Tool attivo (`#workspace`), 2) Monitor C64 con barra runtime dedicata sopra e dock Build Artifacts sotto (`#emulator`), 3) Barra Tools a pittogrammi nella subheader, 4) Albero file Explorer a sinistra (`#sidebar`).
- **Constraints:** token CSS esistenti in `src/ide/theme.css`, icone `lucide` (`16px`), Split.js a 3 colonne su desktop e tab `#mobiletabs` sotto `760px`.
- **Reference:** densità e rigore da IDE desktop moderno (stile VS Code / Linear dark) innestati sulla palette carbon/signal-red di 9th Circle.

### Schema ASCII del layout (desktop >= 761px)

```text
+--------------------------------------------------------------------------------------------------+
| [9CS C64 Workshop]  [Menu v] [Platforms v] [helloc.c (Preset)        v] [Filter]        [Books v]|
+--------------------------------------------------------------------------------------------------+
| Tools: [Code][Asset] | [Disasm][Mem][Map][Brk][Tree] | [Probes v] | [Search][Help]   (wave slot) |
+-------------------+----------------------------------------------+-------------------------------+
| Explorer     [O][v]| main.tass                                    | [Rst][Pau][Run][Mut] [<<][>|] |
|-------------------|----------------------------------------------| [>>][Out][Frm][Lin] 60fps (o) |
| v project         |   1  * = $0801                               +-------------------------------+
|   * main.tass     |   2    .word (+), 10                         |  +-------------------------+  |
|     sprites.bin   |   3    .null $9e, format("%d", start)        |  |                         |  |
|     c64workspace  |   4  + .word 0                               |  |       C64 MONITOR       |  |
| v build/      [4] |   5  start                                   |  |      (392 x 272 px)     |  |
|     main.prg      |   6    lda #$05                              |  +-------------------------+  |
|     main.d64      |   7    sta $d020                             |   [Arrows / Space: Joystick]  |
|     main.dbg      |   8    jmp start                             +-------------------------------+
|     main.vs       |                                              | v Build Artifacts [4] [ZIP v] |
|     main.lst      |                                              |  [64tass] -> [D64: 662 free]  |
|                   |                                              |  main.prg  $0801-$0815  [DL]  |
|                   |                                              |  main.d64  35T BAM 662f [Isp] |
|                   |                                              |  main.dbg  XML 8 span   [DL]  |
|                   |                                              |  main.vs   4 symbols    [DL]  |
+-------------------+----------------------------------------------+-------------------------------+
| [F8 Pause] [Cmd+Shift+R Reset]                                                   stopped PC=$080D|
+--------------------------------------------------------------------------------------------------+
```

### Viewport da verificare

- **Desktop (`1280×800` e `1440×900`):** tre colonne Split.js affiancate, barra Tools su singola riga con ampio spazio residuo a destra, controlli runtime sopra il monitor C64 e dock Build Artifacts leggibile sotto lo schermo.
- **Tablet (`768×1024`):** tre colonne compatte senza sovrapposizioni nella barra Tools né tagli nella barra runtime dell'emulatore.
- **Mobile (`375×812`, `< 760px`):** layout a tab `#mobiletabs` (`Explorer`, `Workspace`, `Emulator`) con target touch >= `44px` sui tab, barra Tools che commuta automaticamente sul tab `Workspace` e tab `Emulator` che mostra barra runtime + schermo C64 + dock Build Artifacts.

## Verifica

1. **Build e controlli statici nel container:**
   - `make build`
   - `make typecheck`
2. **Test automatici:**
   - Nuovi test unitari in `test/unit/testexplorer.ts` (albero cartelle, sottocartella `build/`, selezione file, XSS safety con `textContent`) e `test/unit/testartifactsview.ts` (metadati `.prg`, preview BAM/directory `.d64`, toggle compressione dock, configurazione `output.dir`).
   - Suite completa: `make test`
3. **Verifica visiva e interattiva (`flow-visual-loop` con Chrome DevTools MCP su `http://localhost:8000`):**
   - Controllo screenshot e DOM a `1280×800`, `768×1024` e `375×812` (incluso `?embed=1&platform=c64&importURL=/presets/c64/hello.tass`).
   - Verifica funzionale: apertura file in `build/` dall'Explorer, commutazione dei pittogrammi Tools e del menu `Probes`, comandi Pause/Step/Reset sopra il monitor C64, ispezione BAM/directory `.d64` e download da `#artifacts_dock`, zero errori in console.
