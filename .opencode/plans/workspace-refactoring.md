# Refactoring dei workspace chrooted, riorganizzazione esempi e modali di progetto

## Contesto

Serve un modello a workspace. Oggi l'ambiente mescola in un unico spazio ibrido una novantina di file sfusi sotto `presets/c64/` e lo store IndexedDB del browser, rendendo confusa la distinzione tra esempi, tutorial e progetti dell'utente. Ogni workspace diventa una cartella autonoma e chrooted sul server (con eventuale repo `.git` alla radice e manifesto `c64workspace.json` contenente anche la `category`), gestibile da menu in stile VS Code, dalla dropdown rapida multi-livello e dalle nuove azioni su file e cartelle nell'Explorer.

## Approccio

- **Due radici chrooted sul server Express e reverse proxy locale:** introdurre `src/worker/server/workspaces.ts` montato su `/api/workspaces` in `src/worker/server/server.ts:22-95` (risolvendo le directory prima di `process.chdir` alla riga `91`). Separare gli esempi/tutorial di sistema in `examples/<slug>/` (`readOnly: true`, tracciati nel repo) e i progetti utente in `workspaces/<slug>/` (`readOnly: false`, ignorati dal `.gitignore` principale affinché ogni cartella possa ospitare il proprio `.git` indipendente). Inoltrare `/api/*`, `/build` e `/info` da `scripts/serveit.py:6-20` verso `server:3009` (`docker-compose.yml:16-20`) così il browser opera sulla stessa origine `:8000`.
- **Estensione di `c64workspace.json` e migrazione di `presets/c64/`:** aggiungere `category?: string` e `language?: WorkspaceLanguage` a `C64WorkspaceConfig` (`src/common/pipeline/workspaceconfig.ts:57-66,103-261`) più `serializeWorkspaceConfig` (riutilizzata da `generateDefaultWorkspaceJson` in `src/common/pipeline/artifacts.ts:26-60`). Migrare tutti gli esempi e i tutorial di `C64_PRESETS` (`src/platform/c64.ts:7-53`) in cartelle autonome `examples/<slug>/`, copiando per ciascuno le dipendenze risolte con `resolveDependencies` (`src/common/projectcore.ts:127-182`) e assegnando categorie distinte `Tutorials: ...` ed `Examples: ...`; rimuovere la vecchia directory piatta `presets/`.
- **Filesystem client sul server e ciclo di vita del workspace nell'IDE:** implementare `ServerWorkspaceFilesystem` su `ProjectFilesystem` (`src/ide/project.ts:8-12`) per caricare l'intero albero chrooted (file e sottocartelle, incluse quelle vuote, escludendo `.git/` e `output.dir`), salvare con debounce sugli spazi utente e consentire modifiche in memoria sugli esempi con azione rapida `Duplicate Workspace...`. Sostituire in `src/ide/ui.ts:876-925,1366-1528,3030-3123` il caricamento basato su `?file=` con `?workspace=<scope>/<slug>` (più stato chiuso `?workspace=none`), popolando `#preset_select` e `#preset_filter_menu` (`src/ide/presetfilter.ts:17-36`) dalle categorie lette dal server; mantenere il fallback in memoria solo per `?embed=1`.
- **Menu, Explorer e modali strutturate (inglese):** sostituire le voci legacy e il menu `Sync` Firebase in `index.html:45-83` con le azioni di workspace (`New Workspace...`, `Open Workspace...`, `Workspace Settings...`, `Duplicate Workspace...`, `Close Workspace`, `Delete Workspace...`). Nell'header di `#sidebar` (`index.html:185-195`) sostituire le due vecchie icone con `New File...`, `New Folder...`, `Import Files...` e `Workspace Settings...`, estendendo `createProjectExplorer` (`src/ide/explorer.ts:74-268`) alle cartelle vuote e alla cartella attiva. Creare in `src/ide/workspacedialogs.ts` la modale completa di creazione/impostazioni workspace basata su `TOOL_META` (`src/common/toolmeta.ts:383-577`), le modali compatte `New File` e `New Folder`, e il selettore ricercabile `Open Workspace` che evolve `src/ide/projectbrowser.ts:12-76`.

## Modifiche

- `src/common/pipeline/workspaceconfig.ts`, `src/common/pipeline/artifacts.ts`, `src/common/pipeline/workspacetemplates.ts` *(nuovo)*: campi `category` e `language` su `C64WorkspaceConfig`, serializzazione canonica JSON, fallback su `wsConfig.main` e template iniziali autocontenuti per ogni linguaggio/toolchain C64 (`64tass`, `dasm`, `acme`, `ca65`, `xa`, `cc65`, `oscar64`, `sdcc`, `wiz`, `urust`, `remote:llvm-mos`).
- `src/worker/server/workspaces.ts` *(nuovo)* e `src/worker/server/server.ts`: servizio chrooted e rotte REST `GET/POST /api/workspaces`, `GET/DELETE /api/workspaces/:scope/:slug`, `PUT .../config`, `PUT .../file`, `POST .../folder`, `POST .../rename`, `DELETE .../entry` (con blocco `403` sulle scritture in `examples/`, generazione `.gitignore` con `build/` nei nuovi workspace e rilevamento di `.git`).
- `scripts/serveit.py`, `docker-compose.yml`, `.gitignore`: proxy HTTP trasparente per `/api/*`, `/build` e `/info` verso `C64WS_SERVER_URL`; regola `/workspaces/*` in `.gitignore` con `/workspaces/.gitkeep`.
- `examples/<slug>/` *(migrazione)* e rimozione di `presets/`: trasformazione dei preset C64 in cartelle workspace autonome con `c64workspace.json` (`Tutorials: C`, `Tutorials: Assembly`, `Tutorials: Other Languages`, `Examples: Games & Demos (C)`, `Examples: Games & Demos (C++ / SDCC)`, `Examples: Assembly Demos`) e relative risorse locali; allineamento dei path in `src/common/books.ts`, `src/tools/testlib.ts`, `src/tools/buildpresets.ts`, `extension/scripts/presetindex.ts` e negli 8 file di test che leggevano `presets/c64/`.
- `src/ide/workspaceclient.ts` *(nuovo)*, `src/ide/workspacedialogs.ts` *(nuovo)*, `src/ide/projectbrowser.ts`: client tipizzato per `/api/workspaces`, `ServerWorkspaceFilesystem`, modale `New Workspace` / `Workspace Settings` (collegata anche a `onOpenWorkspaceConfig` in `ArtifactsView`), modali compatte `New File` (scelta tipo file, cartella e nome) e `New Folder`, e catalogo ricercabile `Open Workspace`.
- `index.html`, `src/ide/icons.ts`, `src/ide/explorer.ts`, `src/ide/presetfilter.ts`, `src/ide/ui.ts`, `src/ide/theme.css`: nuove voci menu workspace e `File`, nuove icone Lucide (`FilePlus2`, `FolderPlus`, `Upload`, `Settings2`, `GitBranch`, `Copy`), rendering cartelle vuote, banner `Read-only example` con pulsante `Duplicate`, vista empty state a workspace chiuso e stili a sezioni per la modale di progetto.
- `test/unit/`: nuovi test per `workspaces.ts` (CRUD, chroot traversal, protezione `.git` ed `examples/`), `workspaceconfig.ts` (`category`/`language`), `explorer.ts` (cartelle vuote e selezione directory) e `workspacedialogs.ts` (JSDOM).

## Rischi

- **Path traversal, symlink escape ed esposizione di `.git` (CWE-22, CWE-59):** validare `slug` con regex stretta, risolvere ogni path relativo dentro la radice del workspace verificando `realpath` del padre, rifiutare `\0`, `..` e qualsiasi accesso al segmento `.git` tramite le API file dell'IDE (consentendo `.gitignore`).
- **Modifica accidentale degli esempi forniti col sistema:** `examples/` rifiuta scritture lato server (`403`); lato IDE l'utente può sperimentare liberamente in memoria nell'editor/emulatore e salvare in un clic tramite `Duplicate Workspace...` dentro `workspaces/`.
- **Retrocompatibilità di `?embed=1` e suite CLI:** la modalità embed (`test/web/testembed.js`, `player.html`) conserva il filesystem isolato in memoria/LocalForage per `importURL` e `file0_name`; `NodeFileProvider` (`src/tools/testlib.ts:127-148`) risolve già per prima la directory del file sorgente, quindi ogni `examples/<slug>/<main>` compila senza dipendere da `presets/`.
- **Sicurezza XSS su nomi di workspace, categorie e percorsi (CWE-79):** costruire tutte le opzioni di `#preset_select`, l'albero Explorer e le modali tramite API DOM ed esclusivo uso di `textContent`.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment:** utilitario ad alta densità, fedele al sistema visivo scuro 9th Circle Studio (`--ide-bg`, `--ide-panel`, `--ide-raised`, `--ide-border`, `--ide-accent`, font `9CS Jost` e monospace per path, flag e indirizzi C64).
- **Subject:** gestione di workspace Commodore 64 su filesystem chrooted e configurazione visuale della catena di build (`64tass`/`cc65`/`oscar64`, simboli, crunch Exomizer SFX/MEM, immagine disco 1541 `.d64`).
- **Purpose:** creare, aprire, configurare e chiudere workspace ordinati su disco, manipolando file e sottocartelle direttamente dal pannello Explorer.
- **Primary action:** scegliere o creare un workspace con opzioni di compilazione chiare e operare subito sui suoi file sorgente.
- **Audience and tone:** sviluppatori 6502/C64; interfaccia inglese tecnica, asciutta e priva di fronzoli, con sezioni orizzontali scandite da etichette maiuscole compatte.
- **Content inventory:** 1) Menu principale con azioni Workspace + dropdown rapida a gruppi `category`, 2) Header Explorer con 4 azioni sul filesystem chrooted (`New File`, `New Folder`, `Import`, `Settings`) e albero con cartelle vuote e badge `main`/`.git`, 3) Modale `New Workspace / Workspace Settings` a sezioni (`Workspace`, `Toolchain`, `Defines & Flags`, `Exomizer Crunch`, `Disk 1541 & Output`), 4) Modali rapide `New File`, `New Folder` e `Open Workspace`.
- **Constraints:** token `--ide-*` esistenti in `src/ide/theme.css`, icone `lucide` a `16px`, Bootstrap modal e layout responsivo a 3 colonne / `#mobiletabs`.
- **Reference:** flusso workspace ed Explorer di VS Code unito all'impaginazione scura a sezioni della schermata di riferimento fornita dall'utente.

### Schema ASCII (Explorer + modale Workspace Settings + modale New File)

```text
Explorer (#sidebar)                 Modal: WORKSPACE SETTINGS / NEW WORKSPACE
+----------------------------+      +----------------------------------------------------------+
| Explorer    [+F][+D][Up][*]|      | [*] WORKSPACE SETTINGS  side-scroller                [x] |
|----------------------------|      |----------------------------------------------------------|
| [Read-only]   [Duplicate]  |      | WORKSPACE                                                |
| v src                      |      | Name                  Startup file                       |
|   * main.tass       [main] |      | [Side-Scrolling Game] [main.tass                       ] |
|     irq.tass               |      | Category              Workspace path                     |
| > assets                   |      | [Workspaces        v] workspaces/side-scroller/c64...    |
|   c64workspace.json        |      |----------------------------------------------------------|
| v build                [4] |      | LANGUAGE & TOOLCHAIN                                     |
|     main.prg          .prg |      | Language              Compiler / Assembler               |
|     main.d64          .d64 |      | [6502 Assembly     v] [64tass (Turbo Assembler)        v]|
+----------------------------+      | Defines (.define / -D)                                   |
                                    | [DEBUG, PAL, LIVES=$05                                 ] |
Modal: NEW FILE                     | Extra flags                                              |
+----------------------------+      | [--case-sensitive                                      ] |
| New File               [x] |      |----------------------------------------------------------|
|----------------------------|      | EXOMIZER & 1541 DISK                                     |
| Type                       |      | [x] Crunch (Exomizer) Mode [SFX v] Target [sys ($0801) ] |
| ([Source] [Header] [Data]) |      | [x] Build .d64 image  Disk [SIDE SCROLLER  ] Tracks [35v]|
| Folder       File name     |      | Outputs: [x] .prg  [x] .dbg  [x] .vs  Dir [build       ] |
| [/src     v] [player.tass] |      |----------------------------------------------------------|
|          [Cancel] [Create] |      |                                 [Cancel] [Save Settings] |
+----------------------------+      +----------------------------------------------------------+
```

### Viewport da verificare

- **Desktop (`1280x800` e `1440x900`):** header con dropdown workspace multi-livello e filtro categorie, Explorer con le 4 azioni allineate, modale `Workspace Settings` a due colonne senza scroll orizzontale.
- **Tablet (`768x1024`):** griglia della modale adattiva e pulsanti Explorer leggibili senza collisioni.
- **Mobile (`375x812`):** campi della modale impilati su colonna singola, target touch di almeno `44px` e piena usabilità dal tab `Explorer`.

## Verifica

1. **Build e controlli statici nel container:**
   - `make build`
   - `make typecheck`
2. **Test automatici:**
   - Nuovi test unitari in `test/unit/testworkspaceserver.ts` (API REST, isolamento chroot, blocco scritture su `examples/`, creazione cartelle vuote, rinomina `main`, esclusione `.git`), `test/unit/testworkspacedialogs.ts` (modale creazione/impostazioni, filtro toolchain per linguaggio, modale `New File`, `Open Workspace`) ed estensione di `test/unit/testexplorer.ts` e `test/unit/testunifiedpipeline.ts`.
   - Verifica compilazione di tutti i workspace migrati in `examples/` tramite `npm run buildpresets` (nel container) e suite completa `make test`.
3. **Verifica visiva e end-to-end (`flow-visual-loop` su `http://localhost:8000` + `:3009`):**
   - Controllo screenshot e DOM a `1280x800`, `768x1024` e `375x812`.
   - Flusso completo: selezione di un tutorial e di un esempio dalla dropdown categorizzata, duplicazione in workspace utente, creazione di un nuovo workspace dalla modale (verifica di `workspaces/<slug>/c64workspace.json` e `.gitignore` su disco), creazione di sottocartella e nuovo file dalle icone dell'Explorer con compilazione live sull'emulatore C64, modifica impostazioni Exomizer/`.d64`, chiusura workspace (`Close Workspace`) ed eliminazione di un workspace di test, con zero errori in console.
