# Funzionalità LSP native nell'editor di C64 Workshop

## Contesto

L'editor CodeMirror 6 di C64 Workshop mostra già gli errori di compilazione dal Web Worker e i valori inline del debugger, ma è privo di autocompletamento, hover informativi, salto alla definizione e suggerimento della firma. Poiché nell'ecosistema esterno mancano server LSP per diversi dialetti supportati (64tass, ACME, XA, Oscar64, Wiz) e i restanti richiedono binari nativi locali, l'obiettivo è integrare un motore di language intelligence nativo nel browser che fornisca tutte le capacità LSP principali per tutti i 5 assembler 6502 (`ca65`, `64tass`, `acme`, `dasm`, `xa`) e i compilatori (`cc65`, `sdcc`, `oscar64`, `wiz`).

## Approccio

Costruire un livello di language intelligence puro e testabile in Node (`src/common/lsp/`) collegato alle estensioni CodeMirror 6 nell'editor (`src/ide/lsp/`), riusando l'infrastruttura di ricerca, i metadati delle toolchain e i prodotti di compilazione già presenti:

- **Estrazione simboli e commenti doc multi-dialetto**: estendere `extractSymbols` (`src/common/symbols/index.ts:7`) e `extractDocComment` / `extractTrailingComment` (`src/common/symbols/doccomment.ts:31,141`) per estrarre firme complete, parametri e documentazione (inclusi commenti `;` assembly) da tutti i dialetti 6502 (`ca65`, `64tass`, `acme`, `dasm`, `xa`), C/C++ (`cc65`, `sdcc`, `oscar64`, inclusi prototipi di funzioni negli header `.h` e registri `__sfr`) e `wiz`.
- **Indicizzazione simbolica degli header di sistema**: potenziare `ToolchainSource` (`src/ide/search/toolchainsource.ts:24`) e `ProjectSource` (`src/ide/search/projectsource.ts:28`) affinché mantengano `SymbolRecord` strutturati per ogni file del progetto, libreria di piattaforma (`src/worker/lib/`) e filesystem WASI/preload (`/share/cc65/include`, `/share/cc65/asminc`, `/share/sdcc/include`, `/include`, `/common/$platform`), aggiornando i simboli a ogni modifica nell'editor (`SourceEditor.editorChanged` in `src/ide/views/editors.ts:415`).
- **Knowledge base 6502, dialetti assembly e mappa hardware C64**: affiancare alle tabelle di `src/parser/asmkeywords.ts:8` un catalogo strutturato di istruzioni 6502/65C02/illegali (descrizione, flag `N V - B D I Z C`, modi di indirizzamento, byte e cicli), direttive specifiche per `ca65`, `64tass`, `acme`, `dasm` e `xa`, e la mappa dei registri hardware e vettori KERNAL del C64 (`$D000-$D02E` VIC-II, `$D400-$D41C` SID, `$DC00/$DD00` CIA1/2, `$FF81-$FFF5` KERNAL).
- **Integrazione con i dati runtime del Worker**: arricchire hover e definizioni con gli indirizzi reali di compilazione tramite `lookupSymbol` (`src/common/symbols/symbolfile.ts:21`), `platform.debugSymbols` e `platform.inspect` (`src/ide/views/editors.ts:436`).
- **Estensioni CodeMirror 6 in `SourceEditor` e `HeaderView`**: attivare `@codemirror/autocomplete`, `hoverTooltip` (seguendo il pattern in `src/ide/views/debug.ts:6`), tooltip di signature help e navigazione Go to definition (`F12` e `Mod+Click`) riusando `projectWindows.createOrShow`, `openHeaderFile` (`src/ide/search/searchview.ts:50-70`), `SourceEditor.navigateToLine` (`src/ide/views/editors.ts:523`) e `HeaderView.navigateToLine` (`src/ide/views/editors.ts:1371`).

## Modifiche previste

- `src/common/symbols/doccomment.ts`:
  - Supportare i commenti assembly (`;`, `;;`, `;;;`) sia nei blocchi sopra la dichiarazione (`extractDocComment`) sia a fine riga (`extractTrailingComment`).
- `src/common/symbols/index.ts`:
  - Espandere `extractSymbols(text, filename, editorStyle, source, tool?)` con estrattori accurati per:
    - **6502 Assembly (`ca65`, `64tass`, `acme`, `dasm`, `xa`)**: label con e senza `:`, label locali (`.loop`, `@loop`), equate (`=`, `:=`, `equ`, `.equ`, `.define`), macro con parametri (`.macro`, `!macro`, `mac`), procedure/blocchi/zone (`.proc`, `.scope`, `.struct`, `.enum`, `.block`, `!zone`).
    - **C/C++ (`cc65`, `sdcc`, `oscar64`)**: definizioni e prototipi di funzioni C/C++ (con firma e lista parametri normalizzata per signature help, gestendo qualificatori `__fastcall__`, `__interrupt__`, `inline`), macro `#define` con e senza argomenti, `struct`, `enum`, `typedef`, `extern` e `__sfr`.
    - **Wiz (`wiz`)**: `func`, `let`, `const`, `var`, `struct`, `enum`, `namespace`, `bank`.
- `src/parser/asmkeywords.ts`:
  - Aggiungere le liste di direttive mancanti per `64tass` (`tass64Directives`), `acme` (`acmeDirectives`, con prefisso `!`) e `xa` (`xaDirectives`) in modo che siano condivise tra parser e motore LSP.
- `src/common/lsp/knowledge6502.ts` *(nuovo)*:
  - Metadati completi per tutti gli opcode 6502, 65C02 e non documentati (nome esteso, descrizione, flag modificati, tabella modi di indirizzamento con byte e cicli) e descrizioni/sintassi delle direttive per ciascun assembler (`ca65`, `64tass`, `acme`, `dasm`, `xa`).
- `src/common/lsp/c64memory.ts` *(nuovo)*:
  - Tabella degli indirizzi e intervalli di memoria notevoli del Commodore 64 (porta CPU `$00-$01`, VIC-II `$D000-$D02E`, SID `$D400-$D41C`, Color RAM `$D800`, CIA1 `$DC00-$DC0F`, CIA2 `$DD00-$DD0F`, KERNAL `$FF81-$FFFF`) con nome simbolico, categoria e descrizione sintetica dei bit/registri.
- `src/common/lsp/intel.ts` *(nuovo)*:
  - Funzioni pure (senza dipendenze DOM) per:
    - Analisi del contesto del cursore (posizione mnemonico vs operando in assembly, direttiva `.`/`!`/`#`, `#include "..."`/`<...>`, chiamata `fn(arg1, ...)` per signature help).
    - Generazione e ordinamento dei candidati di completamento per il dialetto/compilatore attivo.
    - Costruzione dei dati di Hover (opcode, direttiva, simbolo con firma/doc/indirizzo compilato, registro hardware C64 per letterali esadecimali `$XXXX` / `0xXXXX` o simboli risolti).
    - Risoluzione di Go to definition (simbolo nel file corrente, in altri file di progetto o negli header della toolchain, più file inclusi) e analisi della chiamata attiva per Signature help (indice parametro attivo).
- `src/ide/search/projectsource.ts`, `src/ide/search/toolchainsource.ts` e `src/ide/search/service.ts`:
  - Mantenere in `ProjectSource` una mappa per file (`Map<string, SymbolRecord[]>`) così che `onFileChanged` sostituisca i simboli del file modificato senza duplicarli, esponendo ricerche rapide per nome ed elenco simboli per l'LSP.
  - Estrarre in `ToolchainSource` i `SymbolRecord` (tramite `extractSymbols`) da tutti gli header caricati dal worker (inclusi gli header della libreria di piattaforma) oltre alla ricerca full-text, esponendo i simboli degli header al motore LSP e alla Search Palette.
- `src/ide/lsp/codemirrorlsp.ts` *(nuovo)*:
  - Adattatore CodeMirror 6 che esporta `createLspExtensions(getContext)` combinando:
    - `autocompletion()` con completamento contestuale e icone/badge per tipo simbolo;
    - `hoverTooltip()` con rendering della scheda informativa per opcode, simboli, macro e indirizzi C64;
    - Signature help tooltip sopra il cursore durante la digitazione dei parametri di funzioni/macro;
    - Keymap `F12` + gestore `Mod+Click` (con classe CSS `.cm-lsp-link` quando `Mod` è premuto) per Go to definition.
- `src/ide/views/editors.ts`, `src/ide/settings.ts`, `src/themes/editorTheme.ts`:
  - Abilitare `createLspExtensions` in `SourceEditor.newEditor` (`src/ide/views/editors.ts:310`) e il supporto a hover + Go to definition anche in `HeaderView` (`src/ide/views/editors.ts:1210`).
  - Notificare `searchService` da `SourceEditor.editorChanged` / `setText` per mantenere l'indice simboli del file attivo sempre sincronizzato.
  - Correggere `HeaderView.navigateToLine` (`src/ide/views/editors.ts:1371`) salvando `pendingNavigateLine` quando il testo dell'header è ancora in caricamento asincrono dal worker, applicando `highlightLines` una volta caricato.
  - Aggiungere in `editorTheme.ts` gli stili per hover card, signature help, menu di autocompletamento e link `Mod+Click` coerenti con il tema scuro `mbo`.

## Rischi e mitigazioni

- **Performance durante la digitazione**: il ricalcolo dei simboli sul file attivo avviene in memoria su file di poche centinaia di righe (< 2 ms) e il caricamento degli header della toolchain in `ToolchainSource` avviene una sola volta per sessione/toolchain in background senza bloccare il thread UI.
- **Differenze sintattiche tra i 5 assembler 6502**: `ca65` usa direttive `.dot`, `acme` usa `!bang` e `+`/`-` per label anonime, `dasm` usa `mac`/`subroutine` e pseudo-op senza punto, `64tass` usa `.proc`/`.pend` e `:=`, `xa` supporta il preprocessore `#define`/`#include`. L'estrattore e il completamento ricevono l'ID del tool attivo (`current_project.getToolForFilename(this.path)`) per proporre solo le direttive e regole del dialetto corrente.
- **Sicurezza DOM nei tooltip**: ogni testo proveniente dal codice sorgente o dai commenti nei tooltip hover e signature help viene inserito tramite `textContent` o nodi DOM creati programmaticamente, evitando qualsiasi `innerHTML` non sanitizzato.

## UI

### Design brief (`flow-frontend-design`)

- **Treatment**: utilitario, denso e ad alta leggibilità, progettato per programmatori retro/6502 e C.
- **Soggetto e scopo**: schede di ispezione in-editor (Autocomplete, Hover Tooltip, Signature Help) che espongono dettagli specifici del mondo C64/6502 (flag del registro di stato `N V - B D I Z C`, cicli per modo di indirizzamento, registri VIC-II/SID/CIA e indirizzi esadecimali `$XXXX`).
- **Azione primaria**: leggere a colpo d'occhio la firma, l'indirizzo risolto o la tabella cicli/flag senza staccare gli occhi dalla riga di codice.
- **Vincoli e palette**: rispetto rigoroso del tema scuro `mbo` (`#202020` / `#2c2c2c` surface, `#4e4e4e` border, `#ffffec` text, `#95958a` muted, `#ffb928` opcode/keyword, `#88eeff` symbol/func, `#00a8c6` macro, `#3abff8` hex address) con font monospace allineato (`tabular-nums`).

### Layout ASCII dei componenti in-editor

```text
1) Hover su Opcode 6502                    2) Hover su Simbolo / Registro C64
+---------------------------------------+  +---------------------------------------+
| LDA  Load Accumulator with Memory     |  | [equate] BORDER_COLOR = $D020         |
| Flags: [N] V - B D I [Z] C            |  | Runtime: $D020: $0E (53280)           |
| ------------------------------------- |  | C64 HW:  VIC-II Border Color (bits0-3)|
| Mode         Syntax     Bytes  Cycles |  | ------------------------------------- |
| Immediate    LDA #$nn     2      2    |  | Colore del bordo esterno dello schermo|
| Zero Page    LDA $nn      2      3    |  | Definito in: main.s:14 (Ctrl+Click)   |
| Absolute,X   LDA $nnnn,X  3      4+   |  +---------------------------------------+
+---------------------------------------+

3) Signature Help + Autocomplete
+-------------------------------------------------------+
| void cbm_k_chrout([unsigned char c]) - Scrive un char |
+-------------------------------------------------------+
  cbm_k_chrout(|)
               +----------------------------------------+
               | [var]   ch_out          main.c:8       |
               | [macro] CH_ENTER  0x0D  cbm.h:112      |
               | [func]  cbm_k_getin()   cbm.h:240      |
               +----------------------------------------+
```

### Viewport da verificare

- Desktop (`1280x800`), Tablet (`768x1024`) e Mobile (`375x812`, verificando che i tooltip non escano dal bordo schermo).

## Verifica

1. **Build e typecheck**:
   - `npm run tsbuild`
   - `npm run esbuild`
2. **Test unitari (Mocha in Node)**:
   - Creare `test/unit/testlsp.ts` ed estendere `test/unit/testsearchsymbols.ts` per verificare:
     - estrazione simboli, firme e commenti doc per tutti i dialetti (`ca65`, `64tass`, `acme`, `dasm`, `xa`, `cc65`, `sdcc`, `oscar64`, `wiz`);
     - suggerimenti di autocompletamento contestuali per ciascun assembler e compilatore C/Wiz;
     - generazione di hover per opcode 6502 (flag, modi, cicli), direttive di dialetto, registri hardware C64 (`$D020`, `$D418`, `$FFD2`) e simboli con indirizzo risolto;
     - risoluzione di Go to definition (file locale, altro file di progetto, header toolchain) e calcolo del parametro attivo in Signature help.
   - Eseguire il test mirato con `npm run test-one gen/test/unit/testlsp.js gen/test/unit/testsearchsymbols.js` e infine la suite con `npm test`.
3. **Verifica visuale nel browser**:
   - Avviare il server locale e ispezionare con Chrome DevTools l'editor su esempi C64 Assembly e C (`cc65`), verificando autocompletamento, hover su opcode/simboli/registri `$D020`, signature help e `F12` / `Mod+Click` verso definizioni di progetto e `HeaderView`.
