# Piano: toggle dei gutter nell'editor, stile cicli di clock e nuovo menu impostazioni

## Context

L'editor sorgente (`SourceEditor`) mostra a sinistra le colonne con indirizzo esadecimale (`.gutter-offset`), byte assemblati (`.gutter-bytes`) e cicli di clock della CPU (`.gutter-clock`), ma non permette di nasconderle rapidamente né offre un pulsante immediato per attivare o disattivare i numeri di riga. Inoltre i cicli di clock condividono colore e tipografia con i byte dell'istruzione risultando poco leggibili, mentre il menu `Settings` apre ancora il vecchio popup di 8bitworkshop privo dei parametri runtime di VirtualC64 (`c64.vc64`), di Chips (`c64`) e delle opzioni dell'ambiente C64 Workshop. L'obiettivo è introdurre due toggle immediati nella barra `Tools` (sincronizzati con le impostazioni), evidenziare i cicli con un badge ambra con suffisso «c» e rifondare il dialogo `Settings` con una finestra a schede che pilota dal vivo editor, emulatore VirtualC64/Chips e ambiente di build, mantenendo intatto il manifesto di progetto `c64workspace.json`.

## Approach

1. **Gutter riconfigurabili tramite CodeMirror `Compartment` e toggle nella barra `Tools`**:
   - Estendere `EditorSettings` in `src/ide/settings.ts:22-46` con `showAsmGutter: boolean` (default `true`) e impostazioni runtime dell'emulatore/ambiente, migrando la chiave `localStorage` a `"c64workshop/settings"` con fallback di lettura da `"8bitworkshop/editorSettings"`.
   - Sostituire l'inserimento statico di `offset`, `bytes` e `clock` in `SourceEditor.newEditor` (`src/ide/views/editors.ts:374-385`) e `HeaderView.createDiv` (`src/ide/views/editors.ts:1304-1305`) con una funzione `createListingGutterExtension(opts: { isAsm: boolean; minimalGutters: boolean })` avvolta in un `Compartment` dedicato registrato insieme all'istanza dell'editor, eliminando anche il doppio `lineNumbers()` sui file JSON (`src/ide/views/editors.ts:291,339`).
   - Aggiungere in `setupToolsBar()` (`src/ide/ui.ts:648-652`) due pulsanti toggle con `aria-pressed` nel gruppo `tools-group-code`: **Line Numbers** (`showLineNumbers`) e **Assembly / Cycles Gutter** (`showAsmGutter`), che aggiornano `saveSettings`, `applySettingsToAll` e lo stato visivo della barra.
   - Chiamare `unregisterEditor` quando una vista editor viene distrutta o sostituita (`src/ide/views/editors.ts:467-468`).

2. **Evidenziazione del conteggio dei cicli di clock (`.gutter-clock`)**:
   - In `ClockMarker.toDOM()` (`src/ide/views/gutter.ts:174-183`), assegnare la classe `.gutter-clock-badge` e formattare il valore numerico con suffisso `c` (es. `2c`, `4c`), mantenendo il tooltip descrittivo (`Estimated CPU cycles: N`).
   - In `src/themes/editorTheme.ts:45-55`, `src/themes/mbo.ts:38-40` e `css/ui.css:1503-1545`, stilizzare `.gutter-clock` con bordo verticale sinistro di separazione dai byte esadecimali (`1px solid rgba(255, 255, 255, 0.12)`), `font-variant-numeric: tabular-nums`, allineamento a destra e badge pillola ambra (`color: #ffb928`, `background: rgba(255, 185, 40, 0.14)`, `border-radius: 3px`, `padding: 0 4px`).

3. **Riorganizzazione del menu `Settings` a schede e cablaggio runtime VirtualC64 / Chips / Toolchain**:
   - Sostituire il form HTML grezzo di `openSettings()` (`src/ide/settings.ts:95-141`) con un componente DOM strutturato a 3 schede che riusa i componenti e le classi CSS di `src/ide/workspacedialogs.ts:68-119` (`ws-settings-form`, `ws-modal-section`, `ws-toggle-row`, `ws-grid-2`, `ws-field`):
     - **Scheda 1 (`Editor`)**: mostra/nascondi numeri di riga (`showLineNumbers`), mostra/nascondi colonna assemblato e cicli (`showAsmGutter`), dimensione tab (`tabSize`), spazi con Tab (`tabsToSpaces`), chiusura automatica parentesi (`closeBrackets`), evidenziazione spazi/spazi finali/caratteri speciali, barra scorciatoie inferiore (`showStatusBar`) e ritardo di ricompilazione automatica (`autoCompileDelayMs`: `150` / `300` / `600` / `1000` ms, letto da `SourceEditor.refreshDelayMsec` in `src/ide/views/editors.ts:207`). Rimosso il toggle obsoleto `debugHighlightTags` e rimosso dal menu `Download` in `index.html:73` l'item obsoleto `Legacy browser files (.zip)`.
     - **Scheda 2 (`Emulatore & VirtualC64`)**: opzioni persistite e applicate subito sia a `BaseC64VirtualC64Platform` (`src/machine/vc64.ts:22-43,289-335`) + `res/vc64/runner.html:265-308,450-481,551-613` sia a `C64WASMPersistentPlatform` (`src/platform/c64.ts:80-117`, `src/machine/c64.ts:18-39`):
       - **Modello VIC-II / Standard video** (`vc64VideoStandard`): `PAL 50Hz 6569 R3` (default), `PAL 50Hz 8565`, `PAL 50Hz 6569`, `NTSC 60Hz 6567`, `NTSC 60Hz 8562`, `NTSC 60Hz 6567 R56A` tramite `wasm_configure`.
       - **Palette colori** (`vc64Palette`): `color`, `amber`, `green`, `sepia`, `black white`, `paper white` tramite `wasm_set_color_palette`.
       - **Bordi schermo VIC-II** (`vc64Borderless`): schermo intero con bordi o ritaglio borderless tramite `wasm_set_borderless(0 | 1)`.
       - **Modello chip SID** (`vc64SidModel`): `6581` o `8580` tramite `wasm_set_sid_model`.
       - **Qualità motore ReSID** (`vc64SidEngine`): `ReSID fast`, `ReSID interpolate`, `ReSID resample` tramite `wasm_set_sid_engine`.
       - **Secondo chip SID (Dual SID)** (`vc64SecondSidAddress`): disabilitato (`0`), `$D420`, `$D440`, `$D500`, `$DE00`, `$DF00` tramite `wasm_set_2nd_sid`.
       - **Porta Joystick da tastiera** (`joystickPort`): `auto`, `2` (Port 2), `1` (Port 1), `both` (entrambi), cablato sia su Chips (`C64_WASMMachine.joystickPort`) sia su VirtualC64 (`runner.html` `wasm_joystick`).
       - **Modalità Warp 1541** (`vc64WarpMode`): `0` (Auto durante caricamento disco), `1` (Mai), `2` (Sempre) tramite `wasm_configure("OPT_C64_WARP_MODE", val)`.
       - **Espansione memoria REU / GeoRAM e Run-Ahead** (`vc64ReuKb`, `vc64GeoramKb`, `vc64RunAhead`): configurati via `wasm_configure("REU", kb)`, `wasm_configure("GeoRAM", kb)` e `wasm_configure("OPT_EMU_RUN_AHEAD", frames)`.
     - **Scheda 3 (`Toolchain & Progetto`)**:
       - Scelta della piattaforma C64 predefinita all'avvio (`defaultPlatform`: `c64` Chips oppure `c64.vc64` VirtualC64) quando l'URL non specifica `?platform=`.
       - Esposizione completa di tutti i linguaggi e compilatori supportati dal manifesto `c64workspace.json` anche nel selettore `WORKSPACE_LANGUAGES` / `WORKSPACE_TOOLCHAINS` (`src/common/pipeline/workspacetemplates.ts:18-97`, aggiungendo `rust` / `urust` oggi presenti nello schema ma mancanti nella UI).
       - Riepilogo del manifesto `c64workspace.json` attivo (linguaggio, compilatore/assembler, Exomizer, disco `.d64`) con pulsante diretto **Apri Workspace Settings (`c64workspace.json`)** che richiama `openWorkspaceSettings(false)` (`src/ide/ui.ts:1191`).

## Changes

- `src/ide/settings.ts`:
  - Definizione di `EditorSettings` estesa con `showAsmGutter`, `autoCompileDelayMs` e il blocco `emulator` (`joystickPort`, `vc64VideoStandard`, `vc64Palette`, `vc64Borderless`, `vc64SidModel`, `vc64SidEngine`, `vc64SecondSidAddress`, `vc64WarpMode`, `vc64ReuKb`, `vc64GeoramKb`, `vc64RunAhead`, `defaultPlatform`).
  - Gestione per-editor del compartment per il gutter di compilazione (`offset` + `bytes` + `clock`) così che `applySettingsToAll` attivi o disattivi istantaneamente sia i numeri di riga sia l'intero blocco assemblato/cicli.
  - Helper `toggleLineNumbersSetting()` e `toggleAsmGutterSetting()` richiamabili dalla barra `Tools`.
  - Nuovo dialogo `openSettings(options?)` a 3 schede (`Editor`, `Emulator & VirtualC64`, `Toolchain & Workspace`) costruito con gli helper di stile di `workspacedialogs.ts`.
- `src/ide/views/gutter.ts`:
  - Aggiornamento di `ClockMarker.toDOM()` (`gutter.ts:174-183`) per aggiungere `.gutter-clock-badge` e il suffisso `c` (es. `2c`, `4/5c`).
- `src/themes/editorTheme.ts`, `src/themes/mbo.ts`, `css/ui.css`:
  - Stili per `.gutter-clock`, `.gutter-clock-badge` (ambra `#ffb928`, sfondo pillola, filetto separatore, `tabular-nums`) e stili per le schede `.ws-tabs` / `.ws-tab-btn` della finestra `Settings` e per lo stato attivo dei toggle gutter nella barra `Tools`.
- `src/ide/views/editors.ts`:
  - Rimozione del doppio `lineNumbers()` statico (`editors.ts:291,339`), delegando la visibilità a `lineNumbersCompartment`.
  - Passaggio di `{ isAsm, minimalGutters }` a `registerEditor(this.editor, ...)` per riconfigurare dal vivo `offset`, `bytes` e `clock` tramite compartment.
  - Uso di `loadSettings().autoCompileDelayMs` per `refreshDelayMsec` nei tool locali (`editors.ts:207`).
- `src/ide/icons.ts` & `src/ide/ui.ts` & `index.html`:
  - Aggiunta delle icone `Hash` / `ListOrdered` (`icon-tool-linenums`) e `Binary` / `Cpu` (`icon-tool-asmgutter`) in `src/ide/icons.ts`.
  - Aggiunta dei due pulsanti toggle in `setupToolsBar()` (`src/ide/ui.ts:648-652`) con sincronizzazione di `aria-pressed` e classe `.is-active`.
  - Connessione di `applySettingsToAll` al runtime emulatore attivo (`platform.applyRuntimeSettings?.(settings)`) e rimozione della voce obsoleta `#item_download_allzip` da `index.html:73`.
- `res/vc64/runner.html`, `src/machine/vc64.ts`, `src/machine/c64.ts`, `src/platform/c64.ts`:
  - Binding in `res/vc64/runner.html` di `wasm_configure`, `wasm_get_config`, `wasm_set_color_palette`, `wasm_set_sid_model`, `wasm_set_sid_engine`, `wasm_set_2nd_sid` e aggiunta del metodo `vc64Host.applyConfig(cfg)` (incluso il routing configurabile della porta joystick `1`, `2` o `both`).
  - Metodo `applyRuntimeSettings(settings)` su `BaseC64VirtualC64Platform` e `C64WASMPersistentPlatform` chiamato all'avvio di `start()` e ad ogni salvataggio delle impostazioni.
- `src/common/pipeline/workspacetemplates.ts`:
  - Aggiunta di `rust` (`urust`) a `WORKSPACE_LANGUAGES` e `WORKSPACE_TOOLCHAINS` per allineare la UI alle opzioni già validate in `c64workspace.json`.
- `test/unit/testsettings.ts`, `test/unit/testvc64runtime.ts`, `test/unit/testworkspacedialogs.ts`:
  - Test unitari per persistenza/migrazione impostazioni, toggle live di numeri di riga e gutter assembly/cicli, formattazione di `ClockMarker`, applicazione della configurazione `vc64Host.applyConfig` e presenza di tutte le toolchain nel selettore workspace.

## Risks

- **Duplicazione o perdita dei marker nei gutter durante il toggle**: in CodeMirror 6 i `StateField` (`offsetField`, `bytesField`, `clockField`) mantengono i marker nello stato del documento; rimuovere o aggiungere solo le estensioni visuali `offset.gutter`, `bytes.gutter` e `clock.gutter` dentro il compartment preserva i dati compilati senza dover ricompilare quando si riapre la colonna.
- **Compatibilità con le preferenze salvate in precedenza**: `loadSettings()` leggerà prima `"c64workshop/settings"` e, se assente, migrerà i campi validi da `"8bitworkshop/editorSettings"`.
- **Priorità dei parametri URL e di `c64workspace.json`**: i parametri espliciti nella query string (es. `?joyport=1` o `?platform=c64.vc64`) continuano a prevalere sul default globale, e tutte le impostazioni di build per-progetto restano governate da `c64workspace.json`.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment:** utilitario, denso e tecnico, coerente con il tema scuro di C64 Workshop (`#171719` / `#202024` / `#2c2c2c`) e con il linguaggio visivo già introdotto per `Workspace Settings` (`ws-settings-form`).
- **Subject:** ambiente di sviluppo integrato per Commodore 64 (assembly 6502, C/C++, Wiz, Rust) ed emulazione hardware ciclo-esatta (Chips e VirtualC64).
- **Purpose:** permettere allo sviluppatore di controllare con un clic i gutter dell'editor, leggere a colpo d'occhio il costo in cicli di ogni istruzione 6502 e configurare hardware C64 (VIC-II, SID, palette, joystick, warp, REU) ed editor da un unico pannello ordinato.
- **Primary action:** nell'editor, i due pulsanti toggle nella barra `Tools` e la lettura immediata del badge cicli `Nc`; nel dialogo `Settings`, la selezione della scheda e il pulsante primario `Save Settings`.
- **Audience and tone:** programmatori C64 e demomaker; tono tecnico, asciutto, con terminologia hardware autentica (`MOS 6581`, `MOS 8580`, `VIC-II 6569 R3`, `ReSID`, `1541 Warp`).
- **Constraints:** dark mode nativo, font monospace dell'editor per indirizzi/byte/cicli con `font-variant-numeric: tabular-nums`, griglia responsive per desktop (`1280px`), tablet (`768px`) e mobile (`375px`).
- **Reference:** finestra `Workspace Settings` (`src/ide/workspacedialogs.ts`) e stile del pannello ispettore hardware dell'IDE.

### Sketch ASCII

```text
1) Barra Tools + Gutter dell'editor (aperto vs chiuso)

[Code]  [# Line Numbers (ON)] [080D Asm/Cycles (ON)] | [Disasm] [Memory] ...
+------+------+----------+------+------------------------------------------+
|   12 | 080D | A9 00    | [2c] |   lda #$00        ; azzera accumulatore  |
|   13 | 080F | 8D 20 D0 | [4c] |   sta $d020       ; bordo nero           |
|   14 | 0812 | D0 FB    | [3c] |   bne loop                               |
+------+------+----------+------+------------------------------------------+
  ^num   ^pc    ^bytes     ^badge ambra (#ffb928) con filetto separatore

2) Finestra Settings a schede

+--------------------------------------------------------------------------+
| Settings                                                               x |
+--------------------------------------------------------------------------+
| [ Editor ]  [ Emulator & VirtualC64 ]  [ Toolchain & Workspace ]         |
+--------------------------------------------------------------------------+
| VISTE E GUTTER                                                           |
| (o) Show line numbers in left gutter                                     |
| (o) Show compiled address, hex bytes and CPU cycles                      |
| (o) Show keyboard shortcuts status bar                                   |
|                                                                          |
| DIGITAZIONE E COMPILAZIONE                                               |
| Tab size              [ 8      ]   Auto-build delay   [ 300 ms       v ] |
| (o) Insert spaces when pressing Tab                                      |
| ( ) Automatically close brackets and quotes                              |
+--------------------------------------------------------------------------+
| [Workspace Settings (c64workspace.json)...]         [ Cancel ]  [ Save ] |
+--------------------------------------------------------------------------+
```

### Viewport da verificare

- Desktop (`1280×800`), Tablet (`768×1024`), Mobile (`375×812`).

## Verification

1. **Typecheck e build**:
   - `npm run tsbuild`
   - `npm run esbuild`
2. **Test unitari**:
   - `npx mocha --require mocha-suppress-logs gen/test/unit/testsettings.js gen/test/unit/testvc64runtime.js gen/test/unit/testworkspacedialogs.js gen/test/unit/testunifiedpipeline.js`
   - `npm test`
3. **Verifica visiva e funzionale end-to-end**:
   - Avviare il server locale e verificare a `1280px`, `768px` e `375px` che i pulsanti toggle nella barra `Tools` aprano e chiudano dal vivo la colonna dei numeri di riga e la colonna assemblato (`offset` + `bytes` + `clock`) senza ricaricare l'editor.
   - Verificare su un file assembly C64 che i cicli di clock a destra dei byte siano renderizzati con il badge ambra `Nc` e separatore verticale netto.
   - Aprire `Settings`, verificare le tre schede (`Editor`, `Emulator & VirtualC64`, `Toolchain & Workspace`), modificare i parametri VirtualC64 (es. modello SID `8580`, palette `amber`, standard `NTSC`, porta joystick) e verificare che vengano applicati al runtime e salvati in `localStorage`.
