export interface C64HardwareEntry {
  addr: number;
  endAddr?: number;
  name: string;
  chip: 'CPU' | 'ZP' | 'RAM' | 'VIC-II' | 'SID' | 'COLOR' | 'CIA1' | 'CIA2' | 'KERNAL';
  description: string;
}

const C64_ENTRIES: C64HardwareEntry[] = [
  // CPU Port & Zero Page
  { addr: 0x0000, name: "D6510", chip: "CPU", description: "Registro direzione dati porta I/O 6510 (default $2F)" },
  { addr: 0x0001, name: "R6510", chip: "CPU", description: "Porta I/O 6510 e configurazione banchi RAM/ROM (bit 0: LORAM, bit 1: HIRAM, bit 2: CHAREN)" },
  { addr: 0x00a2, name: "TIME", chip: "ZP", description: "Orologio software jiffy a 24 bit ($00A0-$00A2), incrementato a 60 Hz dall'IRQ" },
  { addr: 0x00c5, name: "LSTX", chip: "ZP", description: "Codice matrice dell'ultimo tasto premuto ($40 = nessun tasto)" },
  { addr: 0x00c6, name: "NDX", chip: "ZP", description: "Numero di caratteri presenti nel buffer tastiera ($0277-$0280)" },
  { addr: 0x0314, endAddr: 0x0315, name: "CINV", chip: "RAM", description: "Vettore IRQ hardware in RAM ($0314/$0315, default $EA31)" },
  { addr: 0x0316, endAddr: 0x0317, name: "CBINV", chip: "RAM", description: "Vettore istruzione BRK ($0316/$0317, default $FE66)" },
  { addr: 0x0318, endAddr: 0x0319, name: "NMINV", chip: "RAM", description: "Vettore NMI in RAM ($0318/$0319, default $FE47)" },
  { addr: 0x0400, endAddr: 0x07e7, name: "SCREEN_RAM", chip: "RAM", description: "Memoria video di default (40x25 caratteri, 1000 byte)" },
  { addr: 0x07f8, endAddr: 0x07ff, name: "SPRITE_PTRS", chip: "RAM", description: "Puntatori ai dati dei 8 sprite (8 byte: valore * 64 = offset nel banco VIC)" },

  // VIC-II ($D000 - $D02E)
  { addr: 0xd000, name: "VIC_SPR0_X", chip: "VIC-II", description: "Coordinata X dello Sprite 0 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd001, name: "VIC_SPR0_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 0" },
  { addr: 0xd002, name: "VIC_SPR1_X", chip: "VIC-II", description: "Coordinata X dello Sprite 1 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd003, name: "VIC_SPR1_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 1" },
  { addr: 0xd004, name: "VIC_SPR2_X", chip: "VIC-II", description: "Coordinata X dello Sprite 2 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd005, name: "VIC_SPR2_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 2" },
  { addr: 0xd006, name: "VIC_SPR3_X", chip: "VIC-II", description: "Coordinata X dello Sprite 3 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd007, name: "VIC_SPR3_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 3" },
  { addr: 0xd008, name: "VIC_SPR4_X", chip: "VIC-II", description: "Coordinata X dello Sprite 4 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd009, name: "VIC_SPR4_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 4" },
  { addr: 0xd00a, name: "VIC_SPR5_X", chip: "VIC-II", description: "Coordinata X dello Sprite 5 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd00b, name: "VIC_SPR5_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 5" },
  { addr: 0xd00c, name: "VIC_SPR6_X", chip: "VIC-II", description: "Coordinata X dello Sprite 6 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd00d, name: "VIC_SPR6_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 6" },
  { addr: 0xd00e, name: "VIC_SPR7_X", chip: "VIC-II", description: "Coordinata X dello Sprite 7 (bit 0-7; bit 8 in $D010)" },
  { addr: 0xd00f, name: "VIC_SPR7_Y", chip: "VIC-II", description: "Coordinata Y dello Sprite 7" },
  { addr: 0xd010, name: "VIC_SPR_HI_X", chip: "VIC-II", description: "Bit 8 (MSB) della coordinata X per gli Sprite 0-7" },
  { addr: 0xd011, name: "VIC_CTRL1", chip: "VIC-II", description: "Controllo VIC 1: YSCROLL (0-2), RSEL 24/25 righe (3), DEN (4), BMM bitmap (5), ECM (6), RASTER bit 8 (7)" },
  { addr: 0xd012, name: "VIC_RASTER", chip: "VIC-II", description: "Linea raster corrente (lettura) / linea per interrupt raster (scrittura, bit 0-7)" },
  { addr: 0xd013, name: "VIC_LPEN_X", chip: "VIC-II", description: "Posizione X della penna ottica" },
  { addr: 0xd014, name: "VIC_LPEN_Y", chip: "VIC-II", description: "Posizione Y della penna ottica" },
  { addr: 0xd015, name: "VIC_SPR_ENA", chip: "VIC-II", description: "Abilitazione visibilità Sprite 0-7 (1 bit per sprite)" },
  { addr: 0xd016, name: "VIC_CTRL2", chip: "VIC-II", description: "Controllo VIC 2: XSCROLL (0-2), CSEL 38/40 col (3), MCM multicolor (4), RES (5)" },
  { addr: 0xd017, name: "VIC_SPR_EXP_Y", chip: "VIC-II", description: "Espansione verticale (2x altezza) per gli Sprite 0-7" },
  { addr: 0xd018, name: "VIC_VIDEO_ADR", chip: "VIC-II", description: "Puntatori memoria VIC: bit 1-3 base charset/bitmap, bit 4-7 base Screen RAM" },
  { addr: 0xd019, name: "VIC_IRR", chip: "VIC-II", description: "Registro stato interrupt VIC-II (bit 0: Raster, 1: Spr-Data, 2: Spr-Spr, 3: Lightpen, 7: IRQ; scrivi 1 per fare ack)" },
  { addr: 0xd01a, name: "VIC_IMR", chip: "VIC-II", description: "Maschera abilitazione interrupt VIC-II (bit 0: Raster, bit 1: Spr-Data, bit 2: Spr-Spr, bit 3: Lightpen)" },
  { addr: 0xd01b, name: "VIC_SPR_BG_PRIO", chip: "VIC-II", description: "Priorità Sprite rispetto allo sfondo (0 = davanti al testo, 1 = dietro)" },
  { addr: 0xd01c, name: "VIC_SPR_MCOLOR", chip: "VIC-II", description: "Modalità Multicolor per gli Sprite 0-7 (1 bit per sprite)" },
  { addr: 0xd01d, name: "VIC_SPR_EXP_X", chip: "VIC-II", description: "Espansione orizzontale (2x larghezza) per gli Sprite 0-7" },
  { addr: 0xd01e, name: "VIC_SPR_COLL", chip: "VIC-II", description: "Collisione Sprite-Sprite (azzerato alla lettura)" },
  { addr: 0xd01f, name: "VIC_SPR_BG_COLL", chip: "VIC-II", description: "Collisione Sprite-Sfondo (azzerato alla lettura)" },
  { addr: 0xd020, name: "VIC_BORDERCOLOR", chip: "VIC-II", description: "Colore del bordo dello schermo (bit 0-3, colori 0-15)" },
  { addr: 0xd021, name: "VIC_BG_COLOR0", chip: "VIC-II", description: "Colore di sfondo 0 dello schermo (bit 0-3, colori 0-15)" },
  { addr: 0xd022, name: "VIC_BG_COLOR1", chip: "VIC-II", description: "Colore di sfondo 1 (usato in modalità Multicolor ed Extended Color)" },
  { addr: 0xd023, name: "VIC_BG_COLOR2", chip: "VIC-II", description: "Colore di sfondo 2 (usato in modalità Multicolor ed Extended Color)" },
  { addr: 0xd024, name: "VIC_BG_COLOR3", chip: "VIC-II", description: "Colore di sfondo 3 (usato in modalità Extended Background Color)" },
  { addr: 0xd025, name: "VIC_SPR_MCOLOR0", chip: "VIC-II", description: "Colore condiviso Multicolor 0 degli Sprite" },
  { addr: 0xd026, name: "VIC_SPR_MCOLOR1", chip: "VIC-II", description: "Colore condiviso Multicolor 1 degli Sprite" },
  { addr: 0xd027, endAddr: 0xd02e, name: "VIC_SPR_COLOR", chip: "VIC-II", description: "Colore individuale degli Sprite 0-7 ($D027 = Sprite 0 ... $D02E = Sprite 7)" },

  // SID ($D400 - $D41C)
  { addr: 0xd400, endAddr: 0xd401, name: "SID_V1_FREQ", chip: "SID", description: "Frequenza Voce 1 SID (16 bit: $D400 low, $D401 high)" },
  { addr: 0xd402, endAddr: 0xd403, name: "SID_V1_PW", chip: "SID", description: "Pulse Width (duty cycle) Voce 1 SID (12 bit: $D402 low, $D403 high)" },
  { addr: 0xd404, name: "SID_V1_CTRL", chip: "SID", description: "Controllo Voce 1 SID: Gate (0), Sync (1), RingMod (2), Test (3), Tri (4), Saw (5), Pulse (6), Noise (7)" },
  { addr: 0xd405, name: "SID_V1_AD", chip: "SID", description: "Inviluppo Voce 1 SID: Attack (bit 4-7), Decay (bit 0-3)" },
  { addr: 0xd406, name: "SID_V1_SR", chip: "SID", description: "Inviluppo Voce 1 SID: Sustain (bit 4-7), Release (bit 0-3)" },
  { addr: 0xd407, endAddr: 0xd408, name: "SID_V2_FREQ", chip: "SID", description: "Frequenza Voce 2 SID (16 bit: $D407 low, $D408 high)" },
  { addr: 0xd409, endAddr: 0xd40a, name: "SID_V2_PW", chip: "SID", description: "Pulse Width Voce 2 SID (12 bit: $D409 low, $D40A high)" },
  { addr: 0xd40b, name: "SID_V2_CTRL", chip: "SID", description: "Controllo Voce 2 SID: Gate (0), Sync (1), RingMod (2), Test (3), Tri (4), Saw (5), Pulse (6), Noise (7)" },
  { addr: 0xd40c, name: "SID_V2_AD", chip: "SID", description: "Inviluppo Voce 2 SID: Attack (bit 4-7), Decay (bit 0-3)" },
  { addr: 0xd40d, name: "SID_V2_SR", chip: "SID", description: "Inviluppo Voce 2 SID: Sustain (bit 4-7), Release (bit 0-3)" },
  { addr: 0xd40e, endAddr: 0xd40f, name: "SID_V3_FREQ", chip: "SID", description: "Frequenza Voce 3 SID (16 bit: $D40E low, $D40F high)" },
  { addr: 0xd410, endAddr: 0xd411, name: "SID_V3_PW", chip: "SID", description: "Pulse Width Voce 3 SID (12 bit: $D410 low, $D411 high)" },
  { addr: 0xd412, name: "SID_V3_CTRL", chip: "SID", description: "Controllo Voce 3 SID: Gate (0), Sync (1), RingMod (2), Test (3), Tri (4), Saw (5), Pulse (6), Noise (7)" },
  { addr: 0xd413, name: "SID_V3_AD", chip: "SID", description: "Inviluppo Voce 3 SID: Attack (bit 4-7), Decay (bit 0-3)" },
  { addr: 0xd414, name: "SID_V3_SR", chip: "SID", description: "Inviluppo Voce 3 SID: Sustain (bit 4-7), Release (bit 0-3)" },
  { addr: 0xd415, endAddr: 0xd416, name: "SID_FLT_FC", chip: "SID", description: "Frequenza di taglio del filtro SID (11 bit)" },
  { addr: 0xd417, name: "SID_FLT_CTRL", chip: "SID", description: "Risonanza filtro SID (bit 4-7) e routing voci 1-3 nel filtro (bit 0-2)" },
  { addr: 0xd418, name: "SID_AMP", chip: "SID", description: "Volume master SID (bit 0-3, 0-15) e selezione filtro LP/BP/HP/3Off (bit 4-7)" },
  { addr: 0xd419, name: "SID_ADCONV1", chip: "SID", description: "Ingresso analogico Paddle X (sola lettura)" },
  { addr: 0xd41a, name: "SID_ADCONV2", chip: "SID", description: "Ingresso analogico Paddle Y (sola lettura)" },
  { addr: 0xd41b, name: "SID_NOISE", chip: "SID", description: "Uscita oscillatore Voce 3 (usata come generatore di numeri casuali, sola lettura)" },
  { addr: 0xd41c, name: "SID_READ3", chip: "SID", description: "Uscita inviluppo ADSR Voce 3 (sola lettura)" },

  // Color RAM ($D800 - $DBE7)
  { addr: 0xd800, endAddr: 0xdbe7, name: "COLOR_RAM", chip: "COLOR", description: "RAM Colore (1000 nibble da 4 bit per i caratteri su schermo)" },

  // CIA 1 ($DC00 - $DC0F)
  { addr: 0xdc00, name: "CIA1_PRA", chip: "CIA1", description: "Porta A CIA1: colonne matrice tastiera e Joystick Porta 2 (bit 0-3 dir, bit 4 fuoco)" },
  { addr: 0xdc01, name: "CIA1_PRB", chip: "CIA1", description: "Porta B CIA1: righe matrice tastiera e Joystick Porta 1 (bit 0-3 dir, bit 4 fuoco)" },
  { addr: 0xdc02, name: "CIA1_DDRA", chip: "CIA1", description: "Direzione dati Porta A CIA1 (0 = input, 1 = output)" },
  { addr: 0xdc03, name: "CIA1_DDRB", chip: "CIA1", description: "Direzione dati Porta B CIA1 (0 = input, 1 = output)" },
  { addr: 0xdc04, endAddr: 0xdc05, name: "CIA1_TA", chip: "CIA1", description: "Timer A CIA1 (16 bit: $DC04 low, $DC05 high)" },
  { addr: 0xdc06, endAddr: 0xdc07, name: "CIA1_TB", chip: "CIA1", description: "Timer B CIA1 (16 bit: $DC06 low, $DC07 high)" },
  { addr: 0xdc0d, name: "CIA1_ICR", chip: "CIA1", description: "Controllo/stato interrupt CIA1 (IRQ; scrivi $7F per disabilitare tutti i timer IRQ)" },
  { addr: 0xdc0e, name: "CIA1_CRA", chip: "CIA1", description: "Registro controllo Timer A CIA1" },
  { addr: 0xdc0f, name: "CIA1_CRB", chip: "CIA1", description: "Registro controllo Timer B CIA1" },

  // CIA 2 ($DD00 - $DD0F)
  { addr: 0xdd00, name: "CIA2_PRA", chip: "CIA2", description: "Porta A CIA2: selezione banco memoria VIC-II (bit 0-1 invertiti: 11=$0000, 10=$4000, 01=$8000, 00=$C000) e bus seriale IEC" },
  { addr: 0xdd01, name: "CIA2_PRB", chip: "CIA2", description: "Porta B CIA2: User Port / RS-232" },
  { addr: 0xdd02, name: "CIA2_DDRA", chip: "CIA2", description: "Direzione dati Porta A CIA2" },
  { addr: 0xdd03, name: "CIA2_DDRB", chip: "CIA2", description: "Direzione dati Porta B CIA2" },
  { addr: 0xdd04, endAddr: 0xdd05, name: "CIA2_TA", chip: "CIA2", description: "Timer A CIA2 (16 bit)" },
  { addr: 0xdd06, endAddr: 0xdd07, name: "CIA2_TB", chip: "CIA2", description: "Timer B CIA2 (16 bit)" },
  { addr: 0xdd0d, name: "CIA2_ICR", chip: "CIA2", description: "Controllo/stato interrupt CIA2 (genera NMI; scrivi $7F per disabilitare)" },
  { addr: 0xdd0e, name: "CIA2_CRA", chip: "CIA2", description: "Registro controllo Timer A CIA2" },
  { addr: 0xdd0f, name: "CIA2_CRB", chip: "CIA2", description: "Registro controllo Timer B CIA2" },

  // KERNAL Jump Table & Hardware Vectors
  { addr: 0xff81, name: "CINT", chip: "KERNAL", description: "KERNAL: Inizializza editor schermo e chip VIC-II" },
  { addr: 0xff84, name: "IOINIT", chip: "KERNAL", description: "KERNAL: Inizializza dispositivi I/O, timer CIA e SID" },
  { addr: 0xff87, name: "RAMTAS", chip: "KERNAL", description: "KERNAL: Azzera la RAM e imposta i puntatori di memoria" },
  { addr: 0xff8a, name: "RESTOR", chip: "KERNAL", description: "KERNAL: Ripristina i vettori I/O di default ($0314-$0333)" },
  { addr: 0xff9f, name: "SCNKEY", chip: "KERNAL", description: "KERNAL: Scansiona la matrice tastiera e aggiorna il buffer" },
  { addr: 0xffba, name: "SETLFS", chip: "KERNAL", description: "KERNAL: Imposta numero file logico (A), device (X) e indirizzo secondario (Y)" },
  { addr: 0xffbd, name: "SETNAM", chip: "KERNAL", description: "KERNAL: Imposta lunghezza nome file (A) e puntatore stringa (X=low, Y=high)" },
  { addr: 0xffc0, name: "OPEN", chip: "KERNAL", description: "KERNAL: Apre un canale file logico configurato con SETLFS/SETNAM" },
  { addr: 0xffc3, name: "CLOSE", chip: "KERNAL", description: "KERNAL: Chiude il file logico specificato in A" },
  { addr: 0xffc6, name: "CHKIN", chip: "KERNAL", description: "KERNAL: Imposta il file logico X come canale di input" },
  { addr: 0xffc9, name: "CHKOUT", chip: "KERNAL", description: "KERNAL: Imposta il file logico X come canale di output" },
  { addr: 0xffcc, name: "CLRCHN", chip: "KERNAL", description: "KERNAL: Ripristina i canali I/O di default (tastiera e schermo)" },
  { addr: 0xffcf, name: "CHRIN", chip: "KERNAL", description: "KERNAL: Legge un carattere dal canale di input corrente in A" },
  { addr: 0xffd2, name: "CHROUT", chip: "KERNAL", description: "KERNAL: Stampa/invia il carattere PETSCII contenuto in A ($FFD2 / BSOUT)" },
  { addr: 0xffd5, name: "LOAD", chip: "KERNAL", description: "KERNAL: Carica in RAM (A=0) o verifica (A=1) un file; X/Y = indirizzo se SA=0" },
  { addr: 0xffd8, name: "SAVE", chip: "KERNAL", description: "KERNAL: Salva la regione di RAM puntata da ZP (A) fino a X/Y" },
  { addr: 0xffe1, name: "STOP", chip: "KERNAL", description: "KERNAL: Controlla la pressione del tasto RUN/STOP (Z=1 se premuto)" },
  { addr: 0xffe4, name: "GETIN", chip: "KERNAL", description: "KERNAL: Estrae un carattere dalla coda tastiera in A (0 se vuota, non bloccante)" },
  { addr: 0xfff0, name: "PLOT", chip: "KERNAL", description: "KERNAL: Legge (C=1) o imposta (C=0) la posizione del cursore (X=riga, Y=colonna)" },
  { addr: 0xfffa, endAddr: 0xfffb, name: "NMI_VECTOR", chip: "KERNAL", description: "Vettore hardware NMI del 6510 ($FFFA/$FFFB)" },
  { addr: 0xfffc, endAddr: 0xfffd, name: "RESET_VECTOR", chip: "KERNAL", description: "Vettore hardware RESET del 6510 ($FFFC/$FFFD)" },
  { addr: 0xfffe, endAddr: 0xffff, name: "IRQ_VECTOR", chip: "KERNAL", description: "Vettore hardware IRQ/BRK del 6510 ($FFFE/$FFFF)" },
];

export function getAllC64HardwareEntries(): C64HardwareEntry[] {
  return C64_ENTRIES.slice();
}

export function lookupC64Address(addr: number): C64HardwareEntry | null {
  if (!Number.isFinite(addr) || addr < 0 || addr > 0xffff) return null;
  for (const entry of C64_ENTRIES) {
    if (entry.endAddr != null) {
      if (addr >= entry.addr && addr <= entry.endAddr) return entry;
    } else if (entry.addr === addr) {
      return entry;
    }
  }
  return null;
}

/** Parse an assembly or C numeric literal ('$D020', '0xD020', '53280', '%1010') into a 16-bit address if valid. */
export function parseAddressLiteral(token: string): number | null {
  const s = token.trim().replace(/^#/, '');
  if (/^\$[0-9a-fA-F]{1,4}$/.test(s)) {
    return parseInt(s.slice(1), 16);
  }
  if (/^0x[0-9a-fA-F]{1,4}$/i.test(s)) {
    return parseInt(s.slice(2), 16);
  }
  if (/^\d{1,5}$/.test(s)) {
    const n = parseInt(s, 10);
    return n >= 0 && n <= 0xffff ? n : null;
  }
  return null;
}
