# Ristrutturazione della barra strumenti, toggle del pannello destro, Wiki reader e Reference C64

## Contesto

Oggi la lente di ricerca (`#dbg_search`) si trova isolata all'estremità destra della barra `Tools` e l'apertura della guida (`#help`, tasto `F1` o risultati documentali della ricerca) sostituisce l'editor nel pannello centrale `#workspace_main`, nascondendo il codice sorgente mentre si legge la documentazione. Inoltre manca un pannello di consultazione rapida per le tabelle tecniche del Commodore 64 ispirato a C64IDE. Spostiamo la ricerca a sinistra insieme agli strumenti dell'editor, trasformiamo la colonna destra in un'area condivisa e richiudibile tramite toggle tra **C64 Screen**, **C64 Reference** e **Wiki & Docs**, e adottiamo un reader Wiki basato su `markdown-it` + `MiniSearch` affiancato a un browser di Reference modulare pensato per crescere nel tempo senza affollare l'interfaccia con tab orizzontali.

## Approccio

- **Spostamento di `#dbg_search` nel gruppo strumenti dell'editor a sinistra:** in `setupToolsBar()` (`src/ide/ui.ts:668-703,837-850`), spostare il pulsante `#dbg_search` (`Mod+Shift+F`) dentro `.tools-group-code` accanto a `Source Editor`, `Asset Editor`, `Toggle Line Numbers` e `Toggle Assembly & Cycles Gutter`.
- **Colonna destra condivisa e richiudibile tramite toggle in `.tools-group-util`:** posizionare a destra nella barra `Tools` tre pulsanti di modalità per il pannello destro (`#emulator`): **C64 Screen** (`#toggle_right_c64`), **C64 Reference** (`#toggle_right_reference`) e **Wiki & Docs** (`#toggle_right_wiki`, scorciatoia `F1`). Cliccare una modalità diversa commuta istantaneamente il contenuto del pannello destro (aprendolo se era chiuso); ricliccare il pulsante della modalità già attiva chiude l'intero pannello destro portando la terza colonna di Split.js a `0%` in `src/ide/layout.ts:60-156` (e salvando la larghezza precedente per il ripristino), così l'editor centrale si espande a tutta larghezza.
- **Preservazione del runtime emulatore e deviazione di `#help` sul pannello destro:** mantenere `.emulator-runtime-bar`, `.emulator-stage` e `#artifacts_dock` dentro `#emulator` (`index.html:189-242`) e affiancarvi il contenitore `<div id="right_pane_docs" class="right-pane-docs" hidden></div>`. Quando la modalità attiva è `reference` o `wiki`, i blocchi dell'emulatore vengono nascosti via DOM senza distruggere il canvas né l'istanza WebAssembly di Chips o VirtualC64. Tutte le rotte `#help`, `#help/<id>`, `#reference`, `#reference/<id>`, il tasto `F1` (`showContextHelp` in `src/ide/ui.ts:3019-3032`) e i risultati `docs` di `openSearchHit` (`src/ide/search/searchview.ts:82-90`) aprono il pannello destro senza mai sostituire la vista attiva in `projectWindows` (`#workspace_main`).
- **Wiki Reader basato su `markdown-it` + `DOMPurify` + `MiniSearch`:** estendere `scripts/md-loader.mjs` e `src/ide/views/helpview.ts` per generare automaticamente slug `id` sugli heading `h1..h4`, supportare wikilink `[[pagina]]` / `[[pagina|Testo]]` e link `.md#ancora`, ed estrarre l'indice delle sezioni (TOC). Implementare `WikiPaneView` (`src/ide/views/wikiview.ts`) con selettore/albero dei capitoli divisi per categoria, ricerca istantanea `MiniSearch`, menu «On this page» per i titoli del capitolo e navigazione sequenziale Previous/Next a piè di pagina.
- **C64 Reference separata e scalabile senza barra di tab fissa:** creare il catalogo modulare `src/common/c64reference.ts` (che unifica ed espande `src/common/lsp/knowledge6502.ts` e `src/common/lsp/c64memory.ts` con i dati in stile C64IDE: `6502 Opcodes`, `Assembler Directives`, `Memory Map $0000-$FFFF`, `VIC-II Registers`, `SID Registers`, `CIA 1 & 2`, `KERNAL Routines`, `BASIC V2 Keywords`, `C64 Color Palette`, `PETSCII & Screen Codes`, `Monitor & Debugger Commands`). In `ReferencePaneView` (`src/ide/views/referenceview.ts`), usare un selettore categorizzato `<select>` con `<optgroup>` (più opzione trasversale `All References`), un campo di filtro istantaneo, un sotto-filtro contestuale (es. dialetto assembler sincronizzato col progetto attivo) e una vista master-detail (tabella compatta sopra e scheda tecnica dettagliata sotto, più griglia visiva per i 16 colori C64).

## Modifiche

- `index.html`: aggiungere `<div id="right_pane_docs" class="right-pane-docs" style="display:none" aria-label="Documentation and C64 reference"></div>` dentro `#emulator` (`index.html:241`) e aggiornare l'etichetta del tab mobile destro (`#mobiletabs`).
- `src/ide/icons.ts` e `src/ide/viewtips.ts`: registrare le icone Lucide per i toggle del pannello destro e la navigazione Wiki/Reference (`icon-tool-c64screen` -> `Monitor`, `icon-tool-reference` -> `BookOpen`, `icon-tool-wiki` -> `CircleHelp`) e aggiornare i tooltip.
- `src/ide/layout.ts`: aggiungere il controllo di apertura/chiusura e ridimensionamento del pannello destro (`setRightPaneCollapsed(collapsed: boolean)`, `isRightPaneCollapsed()`), salvando le dimensioni a 3 colonne in `localStorage`, nascondendo il gutter destro di Split.js quando il pannello è chiuso e invocando `hooks.resizeWindows()` e `hooks.resizePlatform()`.
- `scripts/md-loader.mjs` e `src/ide/views/helpview.ts`:
  - convertire i wikilink `[[slug]]` / `[[slug|label]]` in link interni `#help/<slug>` e assegnare attributi `id` deterministici agli heading `h1..h4`;
  - arricchire `HELP_TOPICS` con `category` e `summary`, esportare `extractTopicHeadings(html)` per il TOC del capitolo e mantenere `renderHelpBody()` sanitizzato con `DOMPurify`.
- `src/ide/views/wikiview.ts` *(nuovo)*: componente Wiki Reader per il pannello destro con barra superiore (selettore capitolo raggruppato per categoria, ricerca live tramite `DocsSource` / `MiniSearch`, selettore rapido TOC «On this page»), corpo articolo con ancore scrollabili, blocchi codice copiabili e barra inferiore Previous / Next capitolo.
- `src/common/c64reference.ts` *(nuovo)*: catalogo strutturato ed estensibile di sezioni Reference (`ReferenceSection`, `ReferenceEntry`), riusando `getAllOpcodes` / `getDirectivesForDialect` (`src/common/lsp/knowledge6502.ts:200,320`) e `C64_ENTRIES` (`src/common/lsp/c64memory.ts:9`), aggiungendo bitfield dei registri VIC-II/SID/CIA, firme I/O della jump table KERNAL, comandi BASIC V2, palette dei 16 colori VIC-II con codici hex/POKE, codici di controllo PETSCII/Screen Codes e comandi del monitor di debug.
- `src/ide/views/referenceview.ts` *(nuovo)*: componente C64 Reference per il pannello destro con selettore di sezione `<select>` raggruppato per dominio (`All Sections` + gruppi), input di ricerca immediata, sotto-filtro contestuale (dialetto assembler / chip), lista master scorrevole e pannello di dettaglio strutturato in basso (più griglia swatch per la sezione `Colors`).
- `src/ide/ui.ts` e `src/ide/search/searchview.ts`:
  - spostare `#dbg_search` dentro `codeGrp` a sinistra in `setupToolsBar()`;
  - aggiungere in `utilGrp` a destra i tre toggle `#toggle_right_c64`, `#toggle_right_reference` e `#toggle_right_wiki` con logica di commutazione/chiusura (`setRightPaneMode`, `toggleRightPaneMode`);
  - intercettare `#help`, `#help/<id>`, `#reference` e `#reference/<id>` in `installHashChangeHandler()`, `navigateToInitialHash()`, `showContextHelp()` e `openSearchHit()` affinché aprano la Wiki o la Reference nel pannello destro lasciando intatto l'editor in `#workspace_main`.
- `src/ide/theme.css` e `css/ui.css`: stili per `.right-pane-docs`, stato `.right-pane-closed` (occultamento gutter Split.js destro), tipografia e TOC del Wiki Reader, selettore e vista master-detail della Reference C64 e griglia palette a 16 colori.
- `test/unit/`: aggiungere `test/unit/testwikiview.ts` e `test/unit/testreferenceview.ts` (JSDOM: rendering capitoli Wiki, TOC, wikilink, ricerca, filtro sezioni Reference, toggle apertura/chiusura del pannello destro e posizionamento di `#dbg_search` nel gruppo sinistro) e aggiornare `test/unit/testsearchdocs.ts` e `test/unit/testicons.ts`.

## Rischi

- **Interruzione dell'emulatore o rottura dei selettori E2E:** nascondere `.emulator-runtime-bar`, `.emulator-stage` e `#artifacts_dock` solo con `display: none` quando si passa a Wiki o Reference (e usare la larghezza Split.js `0%` quando si chiude il pannello destro) mantiene vivo il contesto WebGL/WASM dell'emulatore e preserva tutti gli ID DOM attesi da `test/web/testembed.js`.
- **Perdita del codice visibile durante l'apertura di link `#help/...`:** rimuovere l'apertura di `HelpView` come finestra sostitutiva di `#workspace_main` e gestire `#help/<id>` nel controller del pannello destro garantisce che l'editor sorgente o il tool di analisi rimanga sempre visibile al centro.
- **Crescita futura delle tabelle di Reference:** l'uso di un selettore categorizzato `<select>` con `<optgroup>` e ricerca trasversale al posto di una striscia di tab orizzontali permette di aggiungere decine di nuove tabelle di reference senza mai causare overflow o troncamenti nel pannello destro.
- **Sicurezza DOM su Markdown e filtri Reference (CWE-79):** tutto il contenuto Markdown continua a passare da `DOMPurify.sanitize`, mentre il catalogo Reference e i risultati di ricerca costruiscono i nodi DOM esclusivamente con `textContent`.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment:** utilitario ad alta densità, coerente con il design system scuro 9th Circle Studio (`--ide-bg`, `--ide-panel`, `--ide-raised`, `--ide-border`, `--ide-accent`, font `9CS Jost` per la prosa della Wiki e monospace con `tabular-nums` per opcode, indirizzi esadecimali `$XXXX`, bitfield e cicli).
- **Subject:** banco di documentazione e prontuario hardware/assembly Commodore 64 affiancato all'editor di codice.
- **Purpose:** consultare i manuali dell'IDE e le tabelle tecniche del C64 (6502, direttive, registri VIC-II/SID/CIA, KERNAL, colori, PETSCII) nel pannello di destra senza mai coprire il file sorgente su cui si sta lavorando, o chiudere del tutto il pannello destro per dedicare l'intera finestra al codice.
- **Primary action:** passare con un clic tra schermo C64, Reference tecnica e Wiki (o chiudere il pannello destro) e filtrare all'istante un opcode, un indirizzo `$D020` o un capitolo della guida.
- **Audience and tone:** programmatori 6502/C64; tono tecnico, asciutto, ad alta leggibilità.
- **Content inventory:** 1) Barra `Tools` con `Search` nel gruppo editor a sinistra e i tre toggle `[C64] [Ref] [Wiki]` a destra, 2) Vista `C64 Reference` con selettore di catalogo raggruppato, barra di filtro, lista compatta e scheda di dettaglio inferiore, 3) Vista `Wiki & Docs` con selettore capitolo categorizzato, ricerca rapida, menu «On this page» (TOC), corpo Markdown formattato e link Previous/Next.
- **Constraints:** token `--ide-*` esistenti in `src/ide/theme.css`, larghezza variabile della colonna destra di Split.js (`250px` min su desktop, collassabile a `0px`), layout a tab sotto `860px`.
- **Reference:** pannello Reference e manuale di `DNSGeek/C64IDE-OpenSource` rielaborati con selettore di catalogo scalabile e temi scuri di C64 Workshop.

### Schema ASCII del layout

```text
Barra Tools (Search spostato a sinistra; toggle pannello destro a destra):
+--------------------------------------------------------------------------------------------------+
| Tools: [Code][Asset][#][080D][Search] | [Disasm][Mem][Map][Brk][Tree] | [Probes v]   [C64][Ref][?]|
+--------------------------------------------------------------------------------------------------+

Pannello destro in modalità 1: C64 Reference       Pannello destro in modalità 2: Wiki & Docs
+----------------------------------------------+   +----------------------------------------------+
| Section: [VIC-II Registers ($D000) v] [Chip] |   | Guide: [Debugging > Memory Probe v]  [TOC v] |
| [Filter: $d020, border, raster...          ] |   | [Search wiki articles and sections...      ] |
|----------------------------------------------|   |----------------------------------------------|
| $D011  VIC_CTRL1     Control & Raster Bit 8  |   | # Memory Probe                               |
| $D012  VIC_RASTER    Raster Counter / IRQ    |   | Inspect read/write heatmaps across the 64 KB |
| $D015  VIC_SPR_ENA   Sprite Enable 0-7       |   | address space during frame execution.        |
|>$D020  VIC_BORDER    Border Color (bits 0-3)<|   |                                              |
| $D021  VIC_BG_COLOR0 Background Color 0      |   | ## Using the heatmap                         |
|==============================================|   | See also [[crtprobe|CRT Probe]] and          |
| $D020 (53280) · VIC_BORDERCOLOR      [Copy]  |   | [[breakpoints|Breakpoints]].                 |
| Chip: VIC-II · Bits 0-3: Color index (0-15)  |   |----------------------------------------------|
| Example: lda #$00 / sta $d020                |   | [< Memory Map]                [CRT Probe >]  |
+----------------------------------------------+   +----------------------------------------------+
```

### Viewport da verificare

- **Desktop (`1280×800` e `1440×900`):** lente `Search` nel primo gruppo a sinistra; commutazione fluida del pannello destro tra `C64 Screen`, `C64 Reference` e `Wiki & Docs`; chiusura completa del pannello destro ricliccando il toggle attivo con espansione dell'editor a tutta larghezza e successiva riapertura.
- **Tablet (`768×1024`, `<= 860px`):** commutazione sul tab destro quando si preme `C64`, `Ref`, `Wiki` o `F1`, senza overflow orizzontale.
- **Mobile (`375×812`):** selettori di sezione e capitolo impilati in modo pulito, tabelle scorrevoli e target touch adeguati.
- **Embed (`?embed=1`):** funzionamento invariato del player C64.

## Verifica

1. **Build e controlli statici:**
   - `npm run tsbuild`
   - `npm run esbuild`
2. **Test automatici (Mocha in Node / JSDOM):**
   - Nuovi test in `test/unit/testwikiview.ts` e `test/unit/testreferenceview.ts` (posizionamento di `#dbg_search` nel gruppo `.tools-group-code`, toggle dei 3 stati e collasso del pannello destro, rendering Wiki con slug/TOC/wikilink, filtro per sezione e ricerca trasversale in Reference).
   - Esecuzione mirata e suite completa con `npm test`.
3. **Verifica visiva e interattiva (`flow-visual-loop` su `http://localhost:8000`):**
   - Verifica a `1280×800`, `768×1024` e `375×812`.
   - Controllo interattivo: clic su `Search` a sinistra; passaggio tra `C64 Screen`, `C64 Reference` (cambio sezione dal menu a tendina, filtro per `$D020` e `LDA`, vista palette colori) e `Wiki & Docs` (navigazione capitoli, TOC, link interni e `F1`) verificando che il codice nell'editor centrale resti sempre visibile; chiusura e riapertura del pannello destro con il toggle attivo; zero errori in console.
