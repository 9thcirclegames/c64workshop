# Verifiche tecniche che condizionano il design

Verifica aggiornata: 10 novembre 2026, macOS arm64. **Gate complessivo: BLOCCATO**: sono stati verificati RetroDebugger MCP, VirtualC64Web WASM e le principali operazioni del monitor VICE, inclusi scrittura, step e snapshot; il caricamento RetroDebugger di PRG/debug va ancora ripetuto e il bridge MCP web non è verificato. Non considerare operative le integrazioni ancora non verificate. Il checkout locale è basato su `f1845f13f5ae8ccd668a69118a43fc721a56a332` e contiene modifiche non committate: i riferimenti locali indicano lo stato osservato, non necessariamente il commit upstream. Il gate legale separato è [LICENSES-MATRIX.md](LICENSES-MATRIX.md).

Legenda: **ESEGUITO** = effettivo comando/prova con risultato osservato; **DOCUMENTATO** = letto nel codice/manuale, non equivale a prova runtime; **BLOCCATO** = prova richiesta non eseguita, con azione necessaria. Non si installano programmi sul sistema per questo documento.

## 1. VICE 3.10 e binary monitor

**ESEGUITO: avvio tramite launcher, letture, scritture, checkpoint, step e snapshot.** Installazione individuata in `~/Applications/Vice`: `x64sc.app/Contents/Info.plist` riporta **3.10**; `VICE.app/Contents/Resources/bin/c1541 -version` è stato eseguito con exit 0 e ha stampato `c1541 (VICE 3.10)`. Il binario `x64sc` installato ha SHA-256 `28ed75c160b565999583af8dcc7d8154d4aaffa6f60197b93eed86aa0e796a83`, uguale a quello del processo lanciato da macOS; questo identifica il binario testato, non dimostra che derivi dal tag seguente. Sorgente stabile: tag ufficiale [3.10.0, `vice/doc/vice.texi`:21605–21699](https://github.com/VICE-Team/svn-mirror/blob/4d283a2e7dd59b7e378524878e81ecc7826b700c/vice/doc/vice.texi#L21605-L21699), commit `4d283a2e7dd59b7e378524878e81ecc7826b700c`; [manuale online §13](https://vice-emu.sourceforge.io/vice_13.html). `git ls-remote --tags https://github.com/VICE-Team/svn-mirror.git '*3.10*'` ha restituito quel commit per `refs/tags/3.10.0`.

**Esempio c1541 eseguito**, non una prova del monitor: usando il binario interno e una directory temporanea, `c1541 -format scratch,id d64 diagnostic.d64` e `c1541 diagnostic.d64 -list` hanno restituito exit 0, `Empty image` e `664 blocks free`. È apparso un avviso sul mancato caricamento di `libopencbm.dylib`, ma la manipolazione dell'immagine D64 è riuscita; questo non verifica l'accesso a drive fisici.

- Protocollo binario **API 2** (`0x02`), su TCP dedicato. Header richiesta: `STX 02 | versione 02 | lunghezza corpo u32 LE | request-id u32 LE | comando u8 | corpo`. La risposta ha tipo, errore e request-id distinti. Eventi asincroni possono usare ID `0xffffffff`; leggere frame completi e correlare risposte, non assumere un'unica `recv`.
- Comandi: memoria **get `0x01` / set `0x02`**; checkpoint **get `0x11`, set `0x12`, delete `0x13`, list `0x14`, toggle `0x15`, condition `0x22`**; registri **get `0x31`, set `0x32`, discovery `0x83`**; snapshot su filesystem dell'emulatore **dump `0x41`, undump `0x42`**; passo istruzioni **`0x71`**, con flag step-over e conteggio u16; execute-until-return `0x73`; continua/exit `0xaa`. `0x86` CPU history è documentato da 3.10. Gli ID registri vanno scoperti, non fissati. Dump/undump sono snapshot della macchina, non dump di byte di memoria.
- Avvio macOS **tentato, non riuscito**: `~/Applications/Vice/VICE.app/Contents/Resources/bin/x64sc -default -binarymonitor -binarymonitoraddress 'ip4://127.0.0.1:36502'`. In un processo con `HOME` e `XDG_CONFIG_HOME` temporanei è terminato per segnale 11, sia con driver SDL predefinito sia con driver `dummy`; non è stato possibile contattare il monitor. Anche `x64sc -version`, tramite binario interno, `VICE.sh` e wrapper `~/Applications/Vice/bin/x64sc`, ha terminato con exit 1 e `failed to retrieve executable path` / `argv[0] is NULL`. Il wrapper esterno non è quindi dimostrato funzionante in questo ambiente. [Opzioni del monitor](https://github.com/VICE-Team/svn-mirror/blob/4d283a2e7dd59b7e378524878e81ecc7826b700c/vice/doc/vice.texi#L9100-L9135).
- **Avvio dal launcher, correzione:** l'utente conferma che `VICE.app` funziona e che il lancio diretto di `x64sc` fallisce anche per lui. Il launcher installato `VICE.app/Contents/Resources/VICE.sh:37–41,55–97` accetta `--program x64sc` e inoltra gli argomenti. L'AppleScript decompilato di `x64sc.app` richiama `open VICE.app --args --program x64sc`, ma i suoi handler `run`/`open` gestiscono avvio e file, non dimostrano l'inoltro generico di opzioni del monitor. Il precedente test `open -n -W -a ~/Applications/Vice/VICE.app --args --program x64sc -config <file-temporaneo> -default -binarymonitor -binarymonitoraddress ip4://127.0.0.1:49952` **è invece riuscito**: il processo `x64sc` era sotto `/private/var/folders/.../AppTranslocation/.../VICE.app/...`, percorso che il controllo basato su `~/Applications/Vice/` non riconosceva. È stato erroneamente riportato come inconcludente; il processo `open` fu terminato ma `x64sc` è rimasto attivo. È l'istanza su cui il monitor è stato verificato dopo la segnalazione dell'utente; non è stata terminata. La translocation è osservata, **non è dimostrato che sia la causa** del crash di avvio diretto.
- **Alternativa da provare manualmente:** aprire `VICE.app` come d'abitudine, scegliere `x64sc`, quindi nel menu SDL **Monitor → Binary remote monitor → Enable binary remote monitor** impostare un indirizzo loopback, ad esempio `ip4://127.0.0.1:6502`. Le voci sono dichiarate nel [menu x64sc](https://github.com/VICE-Team/svn-mirror/blob/4d283a2e7dd59b7e378524878e81ecc7826b700c/vice/src/arch/sdl/x64sc_ui.c#L181-L185) e nel [menu monitor](https://github.com/VICE-Team/svn-mirror/blob/4d283a2e7dd59b7e378524878e81ecc7826b700c/vice/src/arch/sdl/menu_monitor.c#L110-L123); la loro disponibilità nella build installata va confermata. L'attivazione modifica la configurazione dell'istanza: non salvare le impostazioni se non desiderato e ripristinare il toggle al termine. **Non inviare automaticamente comandi a un'istanza dell'utente:** il protocollo può arrestare l'emulazione.
- **Monitor realmente eseguito**, dopo conferma dell'utente, su `127.0.0.1:49952`: inviato ping `02 02 00 00 00 00 01 00 00 00 81`, ricevuta risposta API `0x02`, tipo `0x81`, errore `0`, ID `1`. Prima della risposta il server ha emesso un evento registri `0x31` e uno di arresto `0x62`, entrambi con ID `0xffffffff`. `VICE info` `0x85` ha restituito `3.10.0.0`; discovery registri `0x83` e lettura `0x31` hanno risposto senza errori (PC osservato `$E5D1`); discovery banche `0x82` ha riportato `default`/`cpu`, `ram`, `rom`, `io`, `cart`. `memory get` `0x01` nell'intervallo inclusivo `$0400–$0403` ha restituito `20 20 20 20`; `checkpoint list` `0x14` ha indicato zero checkpoint.
- **Scrittura, passo e snapshot realmente eseguiti**, con autorizzazione dell'utente sulla stessa istanza: stato iniziale fermato dal monitor, lista checkpoint vuota; `dump` `0x41` con `save ROMs=0`, `save disks=0` ha creato uno snapshot temporaneo di 193261 byte. Nel banco `ram`, `memory set` `0x02` a `$C000` ha cambiato `FF` in `A5`, verificato con `memory get`; `register set` `0x32` ha cambiato `A` da `00` a `01`, verificato con `register get`. Un checkpoint di esecuzione a `$0400`, inizialmente disabilitato, è stato creato (`0x12`), elencato, abilitato/disabilitato (`0x15`) e rimosso (`0x13`); la lista è tornata vuota. `advance instructions` `0x71` con step-over 0 e conteggio 1 ha prodotto un nuovo evento stopped `0x62` e il PC è passato da `$E5D1` a `$E5D4`. `undump` `0x42` ha ripristinato lo snapshot: PC, A, X, Y, SP e FL confrontati con i valori iniziali risultavano uguali, così come il byte RAM e l'insieme dei checkpoint. Il comando `exit`/resume `0xaa` è stato **accettato**; l'evento resumed non è stato osservato prima della chiusura della socket. Non si afferma una verifica integrale di tutte le periferiche o dei dischi: ROM e immagini disco non erano incluse nello snapshot.
- La prima esecuzione del test ha verificato RAM e registro A, poi si è interrotta per un errore nello script di diagnostica, non per un errore VICE; snapshot e controlli di ripristino sono riusciti e il comando di ripresa è stato accettato. La prova completa è stata ripetuta con un nuovo snapshot ed è riuscita. Copie di sicurezza lasciate nella directory temporanea `emulator-check-home`; l'ultima è `vice-safety-20261110-015037-6efc215b.vsf`.
- **Azione:** verificare la chiusura affidabile di un'istanza lanciata automaticamente, tenendo conto dei percorsi translocati e senza terminare istanze dell'utente; provare separatamente i casi con dischi/periferiche se richiesti. La causa del crash diretto resta da diagnosticare.

## 2. RetroDebugger

**ESEGUITO parzialmente, integrazione PRG/debug BLOCCATA.** Binario installato: `/Applications/Retro Debugger.app/Contents/MacOS/Retro Debugger`, `Info.plist` e `-version`: `Retro Debugger v1.0.0`, VICE incorporato `3.10`; SHA-256 del binario `fa3b8c34ab72f34afb17609a8b8ac1cd030034b6d2a378e95ac532ef205a6f56`. Questo binario **supporta effettivamente MCP**, come provato sotto. Revisioni sorgenti distinte: tag [v1.0.0](https://github.com/slajerek/RetroDebugger/tree/1a812df30c67702022c74f5af927079539ec9810) commit `1a812df30c67702022c74f5af927079539ec9810`, il cui albero consultato non contiene file MCP; [`master` commit `73e134275992a5fc9e922065b9f04ad5a7511e9c`](https://github.com/slajerek/RetroDebugger/tree/73e134275992a5fc9e922065b9f04ad5a7511e9c) invece li contiene. Il numero di versione non identifica quindi con certezza la build né il commit: confrontare sempre hash e `tools/list`.

### CLI

Il [parser e help, `src/Tools/C64CommandLine.cpp`:109–130, 180–181](https://github.com/slajerek/RetroDebugger/blob/73e134275992a5fc9e922065b9f04ad5a7511e9c/src/Tools/C64CommandLine.cpp#L109-L181) e il [manuale precedente:730–775](https://github.com/slajerek/RetroDebugger/blob/73e134275992a5fc9e922065b9f04ad5a7511e9c/docs/README-C64-65XE-NES-Debugger.txt#L730-L775) descrivono:

| Opzione | Effetto documentato |
|---|---|
| `-prg <file>` | carica il PRG in memoria |
| `-d64 <file>` | inserisce il disco; `-autorundisk` è separato |
| `-symbols <file>` | carica etichette; il manuale cita VICE e 64tass |
| `-debuginfo <file>` | carica simboli/debug `*.dbg` |
| `-breakpoints <file>` | carica breakpoint |
| `-pass` | passa parametri a un'istanza già avviata; il manuale dice che altrimenti ne avvia una |

**ESEGUITO:** l'eseguibile installato con `-version` e `-help` ha restituito exit 0 e confermato tutte le sei opzioni della tabella. **Tentativo non riuscito:** `Retro Debugger --mcp-headless -c64 -prg tiny.prg -symbols tiny.vs -debuginfo tiny.dbg`, con i file temporanei generati da Kick 5.25 e ambiente isolato. L'handshake MCP è riuscito, ma `retro_list_platforms` ha restituito lista vuota e il processo è poi terminato con segnale 11 durante la successiva richiesta `retro_pause`: non è possibile attribuire con certezza il crash a un singolo argomento. Il caricamento dei file non è quindi dimostrato. `-breakpoints` e `-pass` sono confermati dall'help, non esercitati; `-pass` non è stato provato per evitare di inviare comandi a un'eventuale istanza dell'utente. **Azione:** ripetere con diagnostica e backend C64 pronto, verificare separatamente `-prg`, `.vs`, `.dbg`, `-breakpoints` e `-pass` su un'istanza sacrificabile.

### MCP

Il [sorgente `CMCPServer.cpp`:120–180](https://github.com/slajerek/RetroDebugger/blob/73e134275992a5fc9e922065b9f04ad5a7511e9c/src/Remote/MCP/CMCPServer.cpp#L120-L180) implementa JSON-RPC su **stdio**: input JSON per riga o `Content-Length`, output JSON per riga. [`RetroDebuggerAppInit.cpp`:159–165, 241–253](https://github.com/slajerek/RetroDebugger/blob/73e134275992a5fc9e922065b9f04ad5a7511e9c/src/RetroDebuggerAppInit.cpp#L159-L165) prevede `--mcp-server`, `--mcp-headless` e `--mcp-live`. In modalità bridge c'è una connessione verso il debugger; non confondere quel trasporto con un server MCP HTTP. La disponibilità degli strumenti dipende dai backend attivi e dallo stato del bridge.

Elenco dei nomi registrati nel sorgente, **estrazione eseguita** con `git show HEAD:src/Remote/MCP/CMCPServer.cpp | grep -n -E 'tool.name =|tool\.name='` nel clone temporaneo del commit sopra:

```text
retro_list_platforms, retro_cpu_status, retro_cpu_jump, retro_cpu_counters,
retro_memory_read, retro_memory_write, retro_pause, retro_continue, retro_reset,
retro_warp, retro_media_detach, retro_start_platform, retro_stop_platform,
retro_breakpoint_add, retro_breakpoint_remove, retro_breakpoint_list,
retro_memory_breakpoint_add, retro_memory_breakpoint_remove, retro_memory_breakpoint_list,
retro_machine_state, retro_step_instruction, retro_step_cycle, retro_step_subroutine,
retro_load, retro_watch_list, retro_watch_add, retro_watch_remove,
retro_segment_read, retro_segment_write, retro_snapshot_save, retro_snapshot_load,
retro_snapshot_quick_save, retro_snapshot_quick_load, retro_input_joystick,
retro_input_joystick_state, retro_input_key, retro_disassemble, retro_assemble,
retro_code_map, retro_memory_search, retro_search_pattern, retro_screenshot,
retro_transport_diagnostics, retro_reconnect
```

Gli ultimi due sono specifici del bridge. **ESEGUITO sul binario installato:** avviato `--mcp-headless -c64` con HOME temporanea; `initialize` ha risposto `protocolVersion: 2024-11-05`, `serverInfo.version: 1.0.0`; `tools/list` ha restituito **42 strumenti**, quelli elencati sopra esclusi i due specifici del bridge. `retro_list_platforms` ha indicato C64 `running: true`; `retro_memory_read` a `$0400`, lunghezza 4, ha risposto `AAAAAA==` (quattro byte zero). `retro_pause` e `retro_step_instruction` hanno risposto con stato positivo, ma `retro_cpu_status` ha riportato PC zero sia prima sia dopo, mentre `retro_machine_state` riportava un PC differente: **l'ack non prova che lo step o i registri siano corretti**. Il processo di prova è stato terminato e chiuso. Azione: verificare inizializzazione, ROM, stato CPU, input PRG e breakpoint con una sessione stabile; non attribuire questa build a un commit non accertato. Evitare di assumere equivalenza fra strumenti MCP e API WebSocket interne: [guida MCP del commit](https://github.com/slajerek/RetroDebugger/blob/73e134275992a5fc9e922065b9f04ad5a7511e9c/docs/mcp/retrodebugger-mcp-skill.md).

Esempi dei messaggi JSON-RPC effettivamente inviati su stdin, uno per riga dopo l'avvio del processo:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"check","version":"1"}}}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"retro_memory_read","arguments":{"platform":"c64","address":1024,"length":4}}}
```

La risposta del tool era un contenuto testuale JSON con `status: 200`, `byteCount: 4`, `encoding: "base64"` e `data: "AAAAAA=="`; tali byte non dimostrano che un PRG sia stato caricato.

## 3. VirtualC64Web / WASM e distinzione dall'MCP nativo

**ESEGUITO parzialmente sul deployment web; nessun MCP web verificato.** Target scelto: [`vc64web/virtualc64web`, commit `68b837ac2260d69d8137aff143fa131f0597002a`](https://github.com/vc64web/virtualc64web/tree/68b837ac2260d69d8137aff143fa131f0597002a). Il [CMakeLists.txt](https://github.com/vc64web/virtualc64web/blob/68b837ac2260d69d8137aff143fa131f0597002a/CMakeLists.txt) compila con Emscripten, esporta `cwrap`/`ccall` e funzioni `wasm_*`; default `thread_type` è `nonworker`, mentre la configurazione worker richiede attenzione a SharedArrayBuffer e isolamento cross-origin. [js/vc64_ui.js:1631–1667](https://github.com/vc64web/virtualc64web/blob/68b837ac2260d69d8137aff143fa131f0597002a/js/vc64_ui.js#L1631-L1667) collega le funzioni JavaScript. [`mainsdl.cpp:1632–1652`](https://github.com/vc64web/virtualc64web/blob/68b837ac2260d69d8137aff143fa131f0597002a/mainsdl.cpp#L1632-L1652): `wasm_peek` usa `spypeek`, `wasm_poke` usa `poke` e marca lo stato dirty. Espone anche run/halt, caricamento file, snapshot e comandi RetroShell; non è un'API MCP dichiarata. Una ricerca nel sorgente del commit per `mcp` e `model context protocol` non ha trovato risultati. Non equivale a prova che nessun altro servizio esterno possa esporlo.

**Prova browser eseguita**, contesto isolato su `https://vc64web.github.io/`, installando le Open ROM offerte dalla pagina solo nel contesto temporaneo: `wasm_get_core_version()` → `5.1.3`; `wasm_peek`, `wasm_poke` e `wasm_run` presenti. Su `$C000`: lettura iniziale `255`, `wasm_poke(0xc000, 0x5a)`, lettura `90`, ripristino del valore iniziale e rilettura `255`. Il deployment indicava UI `2026_10_28`; il WASM servito aveva SHA-256 `404e9e7dddc49067df33f78dd684ec0ddeb26731aefd65ee91c15801510a955a`. Non è stata stabilita l'identità fra questo deployment e il commit del sorgente sopra. La prova dimostra l'accesso tramite JavaScript locale, non funzionamento MCP, sincronizzazione in worker o completa emulazione/ROM.

Il **VirtualC64 nativo**, distinto dal target web, a [commit `441f00b1c030bbcee9ca96dab3b3110efffc7454`, `McpServer.cpp`:130–338 e 410–439](https://github.com/dirkwhoffmann/virtualc64/blob/441f00b1c030bbcee9ca96dab3b3110efffc7454/VCCore/RemoteServers/McpServer.cpp#L130-L338) documenta MCP su stdio, TCP e HTTP e gli strumenti `retroshell`, `screenshot`, `read_memory`, `get_state`, `write_memory`, `type_text`, `insert_media`, `disassemble`. **Non trasferire questa affermazione a VirtualC64Web.** Se servirà MCP nel browser, progettare e verificare un bridge separato con confini di sicurezza e correlazione delle richieste; finché non esiste, `tools/list` web è **non disponibile/non verificato**, non 8 strumenti implicitamente disponibili. Verificare anche la provenienza e la distribuzione di ROM, asset e build web nella [matrice licenze](LICENSES-MATRIX.md).

## 4. Kick Assembler ufficiale

**ESEGUITO** con archivio ufficiale indicato come [Kick Assembler V5.25](https://theweb.dk/KickAssembler/_FrontPage.html), SHA-256 `9ef752c12b25f64b55bafecfabf23dfc90a8216b1a293548b2147ed7c15f55a6`; [manuale ufficiale](https://theweb.dk/KickAssembler/KickAssembler.pdf). La versione è quella pubblicata nella pagina al momento della verifica, non una promessa sul futuro. La prova locale non autorizza la ridistribuzione: v. gate Kick nella matrice.

In una directory temporanea, con Java e il JAR estratto dall'archivio:

```asm
* = $1000
start: lda #$01
       sta $d020
       rts
```

```sh
java -jar KickAss.jar tiny.asm -debugdump -vicesymbols -asminfo all
```

Exit **0**, banner `Kick Assembler v5.25`. `tiny.prg` = `00 10 a9 01 8d 20 d0 60`; `tiny.vs` = `al C:1000 .start`; `asminfo.txt` inizia con `[version]` e `5.25`. `-asminfo` **richiede un argomento**: l'esecuzione senza `all` è terminata con exit 1 e `Missing parameter for '-asminfo' option`.

`-debugdump` ha prodotto `tiny.dbg`, struttura XML `C64debugger version="1.0"`, sezioni `Sources`, `Segment`/`Block`, `Labels`, `Breakpoints`, `Watchpoints`. Nel caso eseguito la riga `$1000,$1001,1,2,8,2,10` rappresenta `START,END,FILE_IDX,LINE1,COL1,LINE2,COL2`; indice 1 è il sorgente `tiny.asm`, intervallo di indirizzi inclusivo. Il file conteneva il percorso **assoluto** del sorgente: non presumere riproducibilità o portabilità dei path. Questo esempio non dimostra che tutte le direttive, macro o versioni di RetroDebugger consumino il file correttamente.

## 5. Worker, C64 e CLI locali

### Tool nel worker

**ESEGUITO:** `node gen/tools/8bws.js build --platform c64 --check --json presets/c64/helloc.c` ha completato con `success: true`, `tool: cc65`, `outputSize: 1169`; in questo ambiente sono stati usati cc65, ca65 e ld65 WASM. `--check` non ha salvato una ROM nel progetto. Il file generato sotto `gen/` corrisponde alla build locale, non dimostra nulla sulla provenienza legale delle toolchain.

- Registry [`src/worker/workertools.ts:1–27`](src/worker/workertools.ts): nome → funzione; il ciclo [`src/worker/builder.ts:38–62,181–216`](src/worker/builder.ts) riceve `BuildStep`, dispatcha il tool e accetta `WorkerResult` oppure `WorkerNextToolResult` per pipeline. Non è una semplice funzione esterna da chiamare senza caricare filesystem/WASM.
- Esempio concreto [`src/worker/tools/xa.ts:83–139`](src/worker/tools/xa.ts): `gatherFiles`, `staleFiles`, caricamento modulo WASM/WASI, `populateWASIFiles`, argomenti, esecuzione, parsing stderr/listing, `putWorkFile`, ritorno di `output`, `errors`, `listings`, `symbolmap`, `origin`.
- Messaggio e risultati: [`src/common/workertypes.ts:111–193,211–237`](src/common/workertypes.ts). `WorkerMessage` trasporta aggiornamenti `{path,data}` e `buildsteps`; `WorkerError` ha `line`, `msg`, `path` opzionale e `severity` opzionale (`warning` distinto da errore). `CodeListing` è indicizzato per file e contiene `SourceLine` con `line`, `offset`, `insns`, `iscode`; `SourceFile` costruisce mappe per offset e riga con politica **first wins** e ricerca limitata al lookbehind ([righe 32–85](src/common/workertypes.ts)). Macro, include e più indirizzi per riga non sono una corrispondenza biunivoca garantita.
- **Errore eseguito:** un file temporaneo `bad.xa` con `* = $1000` e `bne nowhere`, compilato con `node gen/tools/8bws.js build --platform c64 --tool xa --check --json <bad.xa>`, exit 1, ha restituito `errors: [{"path":"bad.xa","line":2,"msg":"Label 'nowhere' not defined"}]`.
- **Mappa eseguita:** `NODE_PATH="$PWD" node -e 'const t=require("./gen/tools/testlib"); t.compileSourceFile("dasm","c64","presets/c64/hello.dasm").then(r=>console.log(JSON.stringify(r.listings["hello.dasm"].lines.slice(0,1))))'` ha restituito `[{"line":8,"offset":32805,"insns":"20 81 ff","iscode":true}]`, ossia indirizzo `$8025`. Il risultato include anche listing separato per `cartheader.dasm`.

### API della macchina C64

**ESEGUITO:** attraverso `loadPlatform('c64')`, `start()` e `loadROM(test/roms/c64/climber.c.rom)`, una prova Node ha letto RAM `$C000` = `0`, eseguito `machine.write(0xc000, 0x5a)`, riletto `90`, quindi `loadState` dopo `saveState` e riletto `0`. Snapshot `state` di **650224 byte**; `getCPUState()` ha restituito PC `2063`, SP `253`, A/X/Y e flag. Dimensione e valori sono quelli osservati in questa build, non un formato stabile esterno.

```sh
NODE_PATH="$PWD" node - <<'NODE'
const {loadPlatform} = require('./gen/tools/emutarget');
const fs = require('fs');
(async () => {
  const t = await loadPlatform('c64');
  await t.start();
  await t.loadROM(new Uint8Array(fs.readFileSync('test/roms/c64/climber.c.rom')));
  const m = t.machine, state = m.saveState();
  const before = m.read(0xc000);
  m.write(0xc000, 0x5a);
  const written = m.read(0xc000);
  m.loadState(state);
  console.log({before, written, restored: m.read(0xc000), cpu: m.getCPUState()});
})().catch(console.error);
NODE
```

- `C64WASMPlatform.readAddress` usa `machine.readConst` ([`src/platform/c64.ts:73–90`](src/platform/c64.ts)); `BaseWASMMachine.read`, `readConst` e `write` chiamano `machine_mem_read` / `machine_mem_write` ([`src/common/wasmplatform.ts:151–158`](src/common/wasmplatform.ts)). **Non assumere** che `readConst` sia side-effect-free solo per il nome: le due chiamate leggono la stessa export. Non c'è un `writeAddress` generico nella `Platform` pubblica: la prova usa l'oggetto macchina sottostante.
- `C64_WASMMachine.getCPUState`, `saveState`, `loadState`: [`src/machine/c64.ts:187–237`](src/machine/c64.ts). La copia `state` è quella ripristinata; `ram`, CIA, VIC e SID sono viste/copied diagnostiche, non una API stabile per scrivere registri modificandole. Non è stata verificata una API pubblica di scrittura selettiva dei registri CPU; per design va trattata come **bloccata** fino a prova specifica.
- L'IDE usa checkpoint e replay con [`StateRecorderImpl`, `src/common/recorder.ts:9–16,39–55,74–125`](src/common/recorder.ts); [`BaseDebugPlatform.stepBack`, `src/common/baseplatform.ts:606–627`](src/common/baseplatform.ts) è un percorso distinto dal driver headless [`EmuCore`, `src/common/emucore.ts:694–711`](src/common/emucore.ts). Il rewind richiede una storia registrata e replay deterministico, non è un'istruzione inversa nativa.
- **Rewind eseguito:** `node gen/tools/8bws.js run --platform c64 --frames 1 -e 'info; mem $0400 4; pc 1; step 1; now; back 1; now' --json presets/c64/hello.dasm` ha letto `$0400: 20 20 20 20`, osservato `PC=$EA0D`, avanzato a `$EA0F` e ripristinato `$EA0D`, con coordinate da `1:3` a `1:1`. Non generalizzare il risultato a periferiche, input esterni o storia non registrata.

### CLI `8bws`

**ESEGUITO:** `node gen/tools/8bws.js --help` elenca `build`, `run`, `presets`, `new`, `detect`, `dap`, `verify-replay`, `list-platforms`, `list-tools`; alias legacy definiti in [`src/tools/8bws.ts:53–63,730–739`](src/tools/8bws.ts). Gli script di esecuzione comprendono `run`, `break`, `step`, `over`, `out`, `trace`, `hist`, `profile`, `back`, `rewind`, `seek`, `rbreak`, `now`, `mem`, `screen`, `pc`, `info`, input e reset. `dap` è Debug Adapter Protocol, non MCP.

Le prove di `build` e `run` sopra sono riuscite. Una seconda esecuzione di `build --json`, con stdout e stderr catturati separatamente, ha dato JSON valido su stdout (`outputSize: 1169`) e log dei tool su stderr; la prova di errore XA ha prodotto anch'essa JSON su stdout e log su stderr. Questo verifica solo i casi eseguiti: fissare la versione e testare la separazione per ogni backend prima di automatizzarla.

## Checklist per sbloccare le wave

1. **VICE:** ping, lettura/scrittura, checkpoint, step e round-trip dump/undump sono verificati sull'istanza via launcher; resta da rendere affidabile la gestione del ciclo di vita dell'istanza automatizzata e verificare eventuali casi con dischi/periferiche. Risolvere il crash diretto solo se necessario all'integrazione.
2. **RetroDebugger:** collegare l'hash del binario al sorgente; verificare PRG/formati Kick, breakpoint, `-pass`, registri e step con backend pronto. Handshake stdio e `tools/list` della build installata sono già stati provati.
3. **VirtualC64Web:** fissare e costruire una revisione web riproducibile, auditare ROM e asset e verificare sincronizzazione/snapshot; progettare un eventuale bridge MCP distinto, senza assumere le API del nativo. Lettura/scrittura WASM del deployment pubblico sono state provate.
4. **Kick:** provare `.dbg`, `.vs` e breakpoint con il debugger scelto, verificare path/macros/include e ottenere permessi secondo la matrice.
5. **Interno:** definire esplicitamente semantica di lettura mappata/I/O, scrittura registri, limiti dei mapping e riproducibilità del replay; ri-eseguire gli esempi sulla release distribuita.

Il binary monitor VICE ha ora esempi eseguiti di avvio, ping, lettura/scrittura, checkpoint, step e snapshot; restano i limiti indicati sul ciclo di vita e sul ripristino di dischi/periferiche. L'integrazione completa PRG/debug di RetroDebugger è ancora da verificare. Per il target web è stata eseguita una prova WASM, ma non esiste un MCP web verificato; i test mancanti bloccano le rispettive scelte di design.
