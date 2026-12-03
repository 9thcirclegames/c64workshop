# Contratto dei File C64 Workshop (`FILE-CONTRACT.md`)

Questo documento definisce il contratto formale per i formati di file scambiati tra compilatori/assembler nel worker, emulatore C64 WASM, server backend, editor di asset e strumenti di analisi/tutoraggio in **C64 Workshop**.

L'implementazione TypeScript di riferimento si trova in [`src/common/contract/index.ts`](src/common/contract/index.ts) e [`src/common/contract/d64server.ts`](src/common/contract/d64server.ts), e poggia su librerie e strumenti consolidati:
- **`binary-parser` (MIT)**: definizione dichiarativa degli struct binari per `.prg`, `.sid` (PSID/RSID v1–v4), `.spd` (SpritePad), `.ctm` (CharPad) e settori BAM/directory `.d64`;
- **`fast-xml-parser` (MIT)**: validazione sintattica e parsing strutturato dell'XML `<C64debugger>` per `.dbg`;
- **`parseSymbolFile`** ([`src/common/symbols/symbolfile.ts`](src/common/symbols/symbolfile.ts)): parser interno per le tabelle simboli `.vs` di VICE;
- **`c1541` (VICE 3.10 CLI lato server)**: ispezione e manipolazione di immagini `.d64` tramite `inspectD64WithC1541` / `parseC1541ListOutput`.

---

## Sintesi rapida dei formati

| Estensione | Tipo | Produttori principali | Consumatori principali | Validazione minima |
|---|---|---|---|---|
| **`.prg`** | Binario eseguibile C64 con load address | Worker (`cc65`, `ca65`, `dasm`, `acme`, `xa`, `sdcc`, `oscar64`, `wiz`, `llvm-mos`), CLI `8bws build`, import utente | Emulatore C64 WASM, CLI `8bws run`, builder `.d64`, export download | `length >= 3`; `loadAddress = u16le(0..1)`; `loadAddress + payloadLength <= 0x10000`; se stub BASIC a `$0801`, target `SYS` valido |
| **`.dbg`** | Debug info XML (formato KickAssembler `<C64debugger>`) | KickAssembler (`-debugdump`), VMA (`--dbg`), generatore debug info del server/worker | Adapter di debug, mapper sorgente↔PC, tutor AI | XML `<C64debugger>` ben formato; `<Sources>` con `INDEX,FILE`; `<Segment>`/`<Block>` con range `$XXXX` in `0x0000..0xFFFF`, `start <= end`, `fileIdx` esistente in `<Sources>`; `<Labels>` con indirizzi validi |
| **`.vs`** | Simboli e breakpoint in formato monitor VICE | KickAssembler (`-vicesymbols`), `ld65 -Ln`, VMA (`--vs`), `8bws build` | Loader simboli IDE/CLI (`parseSymbolFile`), Disassembly, Memory Map, Symbol Profiler, Breakpoints | Righe `al`/`add_label [C:]<hex> .<name>` e `bk`/`break [C:]<hex>`; indirizzi in `0x0000..0xFFFF`; nomi simbolo validi; nessuna direttiva sconosciuta o malformata |
| **`.d64`** | Immagine disco floppy Commodore 1541 | Tool `c1541` / generatore disco interno, import utente | Emulatore C64 (drive 8), ispettore directory disco, test/autograding | Taglia standard 35/40 tracce (`174848`, `175531`, `196608`, `197376` byte); BAM su traccia 18 settore 0 con DOS version `0x41`; catena directory su traccia 18 senza cicli né puntatori `(track, sector)` fuori geometria |
| **`.spd`** | Sprite sheet SpritePad | SpritePad, Asset Editor / convertitore sprite | Importatore asset IDE, pipeline di build | Header `"SPD"` (v1/v2+, versione `1..5`, conteggio sprite `>= 1` e payload coerente) oppure formato legacy v1 (`3` byte colori `0..15` + `N * 64` byte con `N >= 1`) |
| **`.ctm`** | Progetto caratteri / tile / mappa CharPad | CharPad, editor di charset/tilemap | Importatore asset IDE, pipeline di build | Magic ASCII `"CTM"` nei primi 3 byte; versione `1..9`; byte colori C64 in `0..15`; lunghezza superiore all'header più almeno un carattere (`8` byte) |
| **`.sid`** | Musica C64 con header PSID o RSID | Tracker C64 (GoatTracker, SID Factory II, CheeseCutter), HVSC | Player/ispettore SID, pipeline di build (`.incbin` / linker), emulatore C64 | Magic `"PSID"` o `"RSID"`; `version` in `1..4`; `dataOffset` (`0x0076` per v1, `0x007C` per v2+); `songs >= 1`, `1 <= startSong <= songs`; `effectiveLoadAddress + payloadLength <= 0x10000`; vincoli specifici `RSID` (`headerLoadAddress == 0`, `playAddress == 0`, `effectiveLoadAddress >= 0x07E8`) |
| **`.bin`** | Blocco binario grezzo (senza load address) | Qualsiasi tool/editor (charset, sprite raw, tabelle, bitmap raw) | Direttive `.incbin` / `#embed`, linker, caricamento diretto in RAM | `1 <= length <= 65536`; se associato a un `loadAddress`, `loadAddress + length <= 0x10000` (più eventuale allineamento a multipli di `8` o `64` byte quando richiesto dal tipo di asset) |

---

## 1. `.prg` — Programma eseguibile C64 con indirizzo di caricamento

### Produttori e consumatori
- **Chi lo produce:** tutte le toolchain C64 del worker (`cc65`, `ca65`, `dasm`, `acme`, `xa`, `sdcc`, `oscar64`, `wiz`, `llvm-mos`), la CLI `8bws build` e l'utente tramite upload di file compilati.
- **Chi lo consuma:** l'emulatore C64 WASM (`C64WASMPlatform` / `C64_WASMMachine`), la CLI `8bws run`, i tool di creazione disco `.d64` e la funzione di download del browser.

### Struttura binaria
| Offset | Dimensione | Descrizione |
|---|---|---|
| `0x00` | 2 byte (LE) | `loadAddress`: indirizzo di partenza in memoria C64 (`0x0000..0xFFFF`), tipicamente `0x0801` per i programmi avviabili con `RUN` |
| `0x02` | `N` byte (`N >= 1`) | `payload`: immagine binaria copiata in `[loadAddress .. loadAddress + N - 1]` |

### Regole di validazione minima (`parsePrg` / `validatePrg`)
1. Il buffer deve contenere almeno **3 byte** (2 byte di `loadAddress` + almeno 1 byte di payload).
2. `loadAddress + payload.length <= 0x10000`: il programma non può sforare il limite di 64 KiB dello spazio di indirizzamento 6510 (`endAddress = loadAddress + payload.length - 1 <= 0xFFFF`).
3. **Riconoscimento opzionale dello stub BASIC (`hasBasicSysStub`)**: se `loadAddress === 0x0801` e i primi byte del payload contengono un puntatore di riga successivo valido, un numero di riga BASIC, il token `SYS` (`0x9E`) e cifre decimali ASCII seguite da `0x00`, il parser estrae `sysAddress` e verifica che `0x0000 <= sysAddress <= 0xFFFF`. Se `requireBasicSysStub` è richiesto nelle opzioni di validazione, l'`entry` deve inoltre cadere dentro il range `[loadAddress, endAddress]`.

---

## 2. `.dbg` — Debug info canonico (formato KickAssembler XML)

### Produttori e consumatori
- **Chi lo produce:** KickAssembler (`java -jar KickAss.jar ... -debugdump`), VMA (`vma build ... --dbg`), o l'esportatore di debug info del server/worker.
- **Chi lo consuma:** l'adapter di debug (risoluzione riga sorgente ↔ indirizzo PC, simboli, breakpoint e watchpoint) e il tutor AI (per correlare il codice sorgente dell'utente con gli indirizzi effettivamente assemblati).

### Struttura testuale (XML)
```xml
<C64debugger version="1.0">
   <Sources values="INDEX,FILE">
      0,main.asm
   </Sources>
   <Segment name="Default" dest="" values="START,END,FILE_IDX,LINE1,COL1,LINE2,COL2">
      <Block name="BasicStub">
         $0801,$080c,0,1,1,1,10
      </Block>
   </Segment>
   <Labels values="SEGMENT,ADDRESS,NAME">
      Default,$080d,start
   </Labels>
   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">
      Default,$080d,
   </Breakpoints>
   <Watchpoints values="SEGMENT,ADDRESS1,ADDRESS2,ARGUMENT">
      Default,$d020,,
   </Watchpoints>
</C64debugger>
```

### Regole di validazione minima (`parseDbg` / `validateDbg`)
1. Presenza del nodo radice `<C64debugger ...>` chiuso da `</C64debugger>`, con attributo `version` non vuoto.
2. Ogni riga in `<Sources>` deve avere formato `INDEX,FILE` con `INDEX` intero `>= 0` univoco e percorso `FILE` non vuoto.
3. Ogni riga nei `<Block>` di `<Segment>` deve avere 7 campi `START,END,FILE_IDX,LINE1,COL1,LINE2,COL2`:
   - `START` e `END` in esadecimale (`$XXXX` o `0xXXXX`), `0x0000 <= START <= END <= 0xFFFF`;
   - `FILE_IDX` intero presente nella mappa `<Sources>`;
   - `LINE1 >= 1`, `LINE2 >= LINE1`, `COL1 >= 1`, `COL2 >= 1`.
4. Ogni riga in `<Labels>` deve avere `SEGMENT,ADDRESS,NAME` con `ADDRESS` in `0x0000..0xFFFF` e `NAME` non vuoto.
5. Eventuali righe in `<Breakpoints>` e `<Watchpoints>` devono avere indirizzi esadecimali validi in `0x0000..0xFFFF`.

---

## 3. `.vs` — File simboli e comandi monitor VICE

### Produttori e consumatori
- **Chi lo produce:** KickAssembler (`-vicesymbols`), `ld65 -Ln`, VMA (`--vs`), CLI `8bws`.
- **Chi lo consuma:** loader simboli dell'IDE e della CLI (`src/common/symbols/symbolfile.ts`), viste Disassembly, Memory Map, Symbol Profiler e Breakpoints.

### Struttura testuale
Righe ASCII/UTF-8 (commenti che iniziano con `;` o `#` e righe vuote ignorati):
```text
al C:080d .start
al 0815 .loop
bk C:080d
```

### Regole di validazione minima (`parseVs` / `validateVs`)
1. Ogni riga non vuota e non di commento deve essere un comando riconosciuto:
   - `al [C:]<hex_addr> <label>` oppure `add_label [C:]<hex_addr> <label>`
   - `bk [C:]<hex_addr>` oppure `break [C:]<hex_addr>`
2. `<hex_addr>` deve essere un indirizzo esadecimale valido compreso tra `0x0000` e `0xFFFF`.
3. `<label>` (con o senza `.` iniziale, normalizzato nel campo `name` senza il punto iniziale e conservato in `rawName`) deve rispettare la sintassi di un identificatore (`^[A-Za-z_.$@][A-Za-z0-9_.$@]*$`).
4. Il file deve contenere almeno un simbolo (o breakpoint) valido se `allowEmpty` non è abilitato.

---

## 4. `.d64` — Immagine disco Commodore 1541

### Produttori e consumatori
- **Chi lo produce:** `c1541` (VICE), `cc1541`, VMA (`--d64`), o il generatore di immagini disco dell'ambiente.
- **Chi lo consuma:** emulatore C64 (mount su unità 8), ispettore directory disco dell'IDE e strumenti di verifica automatica.

### Struttura binaria
- Settori da **256 byte**.
- Geometria standard:
  - Tracce `1..17`: 21 settori/traccia (`0..20`)
  - Tracce `18..24`: 19 settori/traccia (`0..18`)
  - Tracce `25..30`: 18 settori/traccia (`0..17`)
  - Tracce `31..35` (e `36..40` nei dischi a 40 tracce): 17 settori/traccia (`0..16`)
- Taglie ammesse:
  - `174848` byte (35 tracce, 683 settori, nessun error byte)
  - `175531` byte (35 tracce + 683 error byte)
  - `196608` byte (40 tracce, 768 settori, nessun error byte)
  - `197376` byte (40 tracce + 768 error byte)
- **Traccia 18, Settore 0** (offset `0x16500` = `91392`):
  - `0x00..0x01`: traccia/settore del primo blocco directory (tipicamente `18, 1`)
  - `0x02`: versione formato DOS (`0x41` = `'A'`)
  - `0x04..0x8F`: BAM per le tracce `1..35` (4 byte per traccia: byte 0 = settori liberi sulla traccia, byte 1..3 = bitmap)
  - `0x90..0x9F`: nome del disco in PETSCII (16 byte, paddati con `0xA0`)
  - `0xA2..0xA3`: ID disco (2 byte PETSCII)
  - `0xA5..0xA6`: tipo DOS (2 byte PETSCII, es. `"2A"`)
- **Catena directory** (a partire da traccia 18, settore 1):
  - Ogni settore di 256 byte contiene 8 entry da 32 byte.
  - Nei primi 2 byte del settore (`entry 0`, offset `0x00..0x01`): `(nextTrack, nextSector)`. `nextTrack === 0` indica l'ultimo settore della directory.
  - Per ogni entry (`offset = i * 32`):
    - `+0x02`: file type byte (`0x00` = slot vuoto/cancellato; bit `0..3`: `0=DEL`, `1=SEQ`, `2=PRG`, `3=USR`, `4=REL`; bit `6` = `locked`; bit `7` = `closed`)
    - `+0x03..0x04`: `(startTrack, startSector)` del primo blocco dati
    - `+0x05..0x14`: nome file in PETSCII (16 byte, terminato/paddato con `0xA0`)
    - `+0x1E..0x1F`: dimensione in blocchi da 254 byte (uint16 LE)

### Regole di validazione minima (`parseD64Directory` / `validateD64` / `inspectD64WithC1541`)
1. La dimensione del buffer deve coincidere esattamente con una delle 4 taglie standard `.d64`.
2. **Lato server (`inspectD64WithC1541`)**: delega l'ispezione della directory al binario ufficiale `c1541` di VICE (`c1541 <image.d64> -list`) e ne interpreta l'output tramite `parseC1541ListOutput`.
3. **In memoria (`parseD64Directory` con schema `binary-parser`)**:
   - Il byte di versione DOS in `(18, 0)` a `+0x02` deve essere `0x41` (`'A'`), e ogni entry BAM per le tracce `1..35` deve avere `freeSectors <= maxSectorsForTrack(track)`.
   - Il puntatore iniziale della directory (quando `nextTrack !== 0`) e tutti i puntatori `(nextTrack, nextSector)` della catena directory devono riferirsi a coppie `(track, sector)` valide nella geometria del disco, **senza cicli** (rilevamento di settori già visitati).
   - Per ogni entry attiva della directory (`fileType !== 'DEL'` e slot allocato), il tipo file deve essere nell'intervallo `0..4` e, se il file punta a un blocco iniziale (`startTrack !== 0`), `(startTrack, startSector)` deve essere una coordinata valida nel disco.

---

## 5. `.spd` — SpritePad sprite data

### Produttori e consumatori
- **Chi lo produce:** SpritePad (v1.x / v2.x+) o l'editor/convertitore di sprite dell'IDE.
- **Chi lo consuma:** l'importatore asset dell'IDE e la pipeline di build.

### Struttura binaria e validazione minima (`parseSpd` / `validateSpd`)
Sono supportate le due varianti diffuse di `.spd`:
1. **Formato con header `"SPD"`**:
   - Byte `0..2`: ASCII `"SPD"` (`0x53, 0x50, 0x44`).
   - Byte `3`: versione (`1 <= version <= 5`).
   - Per `version === 1`: byte `4` = `spriteCount - 1` (`spriteCount = byte[4] + 1`), byte `5` = `animCount - 1`, byte `6..8` = colori `[bgColor, mc1Color, mc2Color]` (`0..15`), seguiti da `spriteCount * 64` byte di dati sprite (63 byte bitmap + 1 byte attributo/colore per sprite) ed eventuali dati di animazione.
   - Per `version >= 2`: byte `4` = flag, byte `5..6` = `spriteCount` (uint16 LE, `>= 1`), byte `7..8` = `tileCount` (uint16 LE), byte `9` = `animCount`, byte `10..12` = colori `[bgColor, mc1Color, mc2Color]` (`0..15`), seguiti da almeno `spriteCount * 64` byte.
2. **Formato legacy headerless (SpritePad 1.x raw)**:
   - Byte `0..2`: `[bgColor, mc1Color, mc2Color]` ciascuno in `0..15`.
   - Byte `3..fine`: `spriteCount * 64` byte con `spriteCount >= 1` e `(length - 3) % 64 === 0`.

---

## 6. `.ctm` — CharPad character / tile / map file

### Produttori e consumatori
- **Chi lo produce:** CharPad o tool compatibili di editing charset/tilemap.
- **Chi lo consuma:** importatore charset/mappe dell'IDE e pipeline di build.

### Struttura binaria e validazione minima (`parseCtm` / `validateCtm`)
1. Byte `0..2`: magic ASCII `"CTM"` (`0x43, 0x54, 0x4D`).
2. Byte `3`: versione del formato (`1 <= version <= 9`).
3. Byte `4..7`: colori C64 (background/multicolor/char color, ciascuno in `0..15`).
4. Dimensione totale minima di almeno **28 byte** (header + almeno un carattere 8×8 da 8 byte).

---

## 7. `.sid` — Modulo musicale PSID / RSID

### Produttori e consumatori
- **Chi lo produce:** tracker C64 (GoatTracker, SID Factory II, CheeseCutter, ecc.) e archivio HVSC.
- **Chi lo consuma:** ispettore/player SID dell'IDE, pipeline di build e caricamento nell'emulatore C64.

### Struttura dell'header (Big-Endian)
| Offset | Dimensione | Campo | Note |
|---|---|---|---|
| `0x00` | 4 byte | `magic` | `"PSID"` (`0x50534944`) oppure `"RSID"` (`0x52534944`) |
| `0x04` | uint16 BE | `version` | `1`, `2`, `3` o `4` |
| `0x06` | uint16 BE | `dataOffset` | `0x0076` (118) per v1; `0x007C` (124) per v2, v3, v4 |
| `0x08` | uint16 BE | `loadAddress` | `0` significa che i primi 2 byte a `dataOffset` (LE) contengono `effectiveLoadAddress` |
| `0x0A` | uint16 BE | `initAddress` | Indirizzo routine di init (`0` = uguale a `effectiveLoadAddress`) |
| `0x0C` | uint16 BE | `playAddress` | Indirizzo routine di play (`0` se il brano installa il proprio IRQ; obbligatorio `0` per `RSID`) |
| `0x0E` | uint16 BE | `songs` | Numero di subtune (`1..256`) |
| `0x10` | uint16 BE | `startSong` | Subtune predefinita (`1 <= startSong <= songs`) |
| `0x12` | uint32 BE | `speed` | Bitmask velocità (0 = VBI 50/60 Hz, 1 = CIA 1 timer) |
| `0x16` | 32 byte | `name` | Titolo brano (ASCII/Latin-1, zero-padded) |
| `0x36` | 32 byte | `author` | Autore (ASCII/Latin-1, zero-padded) |
| `0x56` | 32 byte | `released` | Anno/gruppo di rilascio (ASCII/Latin-1, zero-padded) |
| `0x76` | uint16 BE | `flags` | Presente se `version >= 2` (standard video PAL/NTSC, modello SID 6581/8580, ecc.) |

### Regole di validazione minima (`parseSidHeader` / `validateSid`)
1. `magic` deve essere `"PSID"` o `"RSID"`, `version` in `{1, 2, 3, 4}`.
2. `dataOffset` deve essere `0x0076` per `version === 1` e `0x007C` per `version >= 2`; il file deve contenere l'intero header più i byte del payload musicale.
3. Se `loadAddress === 0`, devono esistere almeno 3 byte a partire da `dataOffset` (2 byte LE per `effectiveLoadAddress` + almeno 1 byte di dati musicali).
4. `songs >= 1` e `1 <= startSong <= songs`.
5. `effectiveLoadAddress + payloadLength <= 0x10000`.
6. Per `RSID`: `loadAddress` nell'header deve essere `0`, `playAddress` deve essere `0` e `effectiveLoadAddress >= 0x07E8`.

---

## 8. `.bin` — Blocco binario grezzo

### Produttori e consumatori
- **Chi lo produce:** editor di caratteri, sprite, mappe, generatori di tabelle o compilazione assembly raw.
- **Chi lo consuma:** direttive `.incbin` / `#embed`, linker o caricamento diretto in memoria.

### Regole di validazione minima (`parseBin` / `validateBin`)
1. Il buffer non può essere vuoto (`length >= 1`) e non può superare la dimensione della memoria C64 (`length <= 65536`).
2. Se viene fornito un `loadAddress` (`0x0000..0xFFFF`), deve valere `loadAddress + length <= 0x10000`.
3. Se viene fornito un vincolo `byteAlignment` (es. `8` per un character set o `64` per sprite raw), `length % byteAlignment === 0`.
