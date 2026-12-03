import { d64SectorOffset, D64FileType, sectorsForD64Track } from "../contract";

export interface D64BuildFile {
    /** Filename in the 1541 directory (up to 16 chars, converted to uppercase PETSCII) */
    name: string;
    /** File type (default: 'PRG') */
    fileType?: D64FileType;
    /** Raw file bytes to write across data sectors (including 2-byte load address for PRG) */
    data: Uint8Array;
    /** Locked flag (`<` in directory) */
    locked?: boolean;
}

export interface D64BuildOptions {
    /** Disk title in BAM header (up to 16 chars, default: 'C64 WORKSHOP') */
    diskName?: string;
    /** 2-character disk ID (default: '64') */
    diskId?: string;
    /** Number of tracks: 35 (174848 bytes) or 40 (196608 bytes) */
    tracks?: 35 | 40;
    /** Files to write into the disk image */
    files: D64BuildFile[];
}

const FILE_TYPE_CODES: Record<D64FileType, number> = {
    DEL: 0x00,
    SEQ: 0x01,
    PRG: 0x02,
    USR: 0x03,
    REL: 0x04,
};

function writePetsciiPadded(target: Uint8Array, offset: number, length: number, text: string) {
    const upper = (text || "").toUpperCase();
    for (let i = 0; i < length; i++) {
        if (i < upper.length) {
            const code = upper.charCodeAt(i);
            target[offset + i] = code >= 0x20 && code <= 0x5f ? code : 0x20;
        } else {
            target[offset + i] = 0xa0; // CBM shifted-space padding
        }
    }
}

function setSectorFree(image: Uint8Array, bamOffset: number, track: number, sector: number, isFree: boolean) {
    if (track < 1 || track > 35) return;
    const entryOffset = bamOffset + 4 + (track - 1) * 4;
    const byteIndex = entryOffset + 1 + (sector >> 3);
    const bitMask = 1 << (sector & 7);
    const currentlyFree = (image[byteIndex] & bitMask) !== 0;
    if (isFree && !currentlyFree) {
        image[byteIndex] |= bitMask;
        image[entryOffset] += 1;
    } else if (!isFree && currentlyFree) {
        image[byteIndex] &= ~bitMask;
        image[entryOffset] -= 1;
    }
}

function isSectorFree(image: Uint8Array, bamOffset: number, track: number, sector: number): boolean {
    if (track < 1 || track > 35) return false;
    const entryOffset = bamOffset + 4 + (track - 1) * 4;
    const byteIndex = entryOffset + 1 + (sector >> 3);
    const bitMask = 1 << (sector & 7);
    return (image[byteIndex] & bitMask) !== 0;
}

function allocateDataSector(
    image: Uint8Array,
    bamOffset: number,
    tracks: 35 | 40
): { track: number; sector: number } {
    // Allocate on tracks 1..17 first, then 19..35 (track 18 is reserved for BAM + Directory)
    const trackOrder: number[] = [];
    for (let t = 17; t >= 1; t--) trackOrder.push(t);
    for (let t = 19; t <= Math.min(tracks, 35); t++) trackOrder.push(t);

    for (const track of trackOrder) {
        const maxSectors = sectorsForD64Track(track);
        for (let sector = 0; sector < maxSectors; sector++) {
            if (isSectorFree(image, bamOffset, track, sector)) {
                setSectorFree(image, bamOffset, track, sector, false);
                return { track, sector };
            }
        }
    }
    throw new Error("D64: disk full (no free data sectors remaining)");
}

/**
 * Build a complete Commodore 1541 `.d64` disk image in memory.
 */
export function buildD64Image(options: D64BuildOptions): Uint8Array {
    const tracks: 35 | 40 = options.tracks === 40 ? 40 : 35;
    const totalBytes = tracks === 40 ? 196608 : 174848;
    const image = new Uint8Array(totalBytes);

    const bamOffset = d64SectorOffset(18, 0, tracks);
    // Track 18, Sector 0: BAM header
    image[bamOffset + 0x00] = 18; // first directory track
    image[bamOffset + 0x01] = 1;  // first directory sector
    image[bamOffset + 0x02] = 0x41; // DOS version 'A'
    image[bamOffset + 0x03] = 0x00;

    // Initialize all sectors on tracks 1..35 as free in BAM
    for (let t = 1; t <= 35; t++) {
        const maxSectors = sectorsForD64Track(t);
        for (let s = 0; s < maxSectors; s++) {
            setSectorFree(image, bamOffset, t, s, true);
        }
    }

    // Reserve (18, 0) BAM and (18, 1) first directory sector
    setSectorFree(image, bamOffset, 18, 0, false);
    setSectorFree(image, bamOffset, 18, 1, false);

    // Fill 0x90..0xAB with 0xA0 (shifted spaces) then write disk name, ID, and DOS type "2A"
    for (let i = 0x90; i <= 0xab; i++) {
        image[bamOffset + i] = 0xa0;
    }
    writePetsciiPadded(image, bamOffset + 0x90, 16, options.diskName || "C64 WORKSHOP");
    writePetsciiPadded(image, bamOffset + 0xa2, 2, options.diskId || "64");
    image[bamOffset + 0xa5] = 0x32; // '2'
    image[bamOffset + 0xa6] = 0x41; // 'A'

    // Initialize first directory sector at (18, 1): nextTrack = 0, nextSector = 0xFF
    let currentDirTrack = 18;
    let currentDirSector = 1;
    let currentDirOffset = d64SectorOffset(currentDirTrack, currentDirSector, tracks);
    image[currentDirOffset + 0x00] = 0x00;
    image[currentDirOffset + 0x01] = 0xff;
    let slotIndex = 0;

    for (const file of options.files || []) {
        if (!file || !file.data || file.data.length === 0) continue;

        if (slotIndex >= 8) {
            // Allocate next directory sector on track 18
            let nextDirSector = -1;
            const maxDirSectors = sectorsForD64Track(18);
            for (let s = 1; s < maxDirSectors; s++) {
                if (isSectorFree(image, bamOffset, 18, s)) {
                    nextDirSector = s;
                    break;
                }
            }
            if (nextDirSector < 0) {
                throw new Error("D64: directory full on track 18");
            }
            setSectorFree(image, bamOffset, 18, nextDirSector, false);
            image[currentDirOffset + 0x00] = 18;
            image[currentDirOffset + 0x01] = nextDirSector;

            currentDirSector = nextDirSector;
            currentDirOffset = d64SectorOffset(18, currentDirSector, tracks);
            image[currentDirOffset + 0x00] = 0x00;
            image[currentDirOffset + 0x01] = 0xff;
            slotIndex = 0;
        }

        // Write file data in 254-byte chunks across allocated data sectors
        const data = file.data;
        let offset = 0;
        let blocks = 0;
        let firstSector: { track: number; sector: number } | null = null;
        let prevSectorOffset = -1;

        while (offset < data.length) {
            const chunkLen = Math.min(254, data.length - offset);
            const alloc = allocateDataSector(image, bamOffset, tracks);
            if (!firstSector) firstSector = alloc;

            const secOffset = d64SectorOffset(alloc.track, alloc.sector, tracks);
            if (prevSectorOffset >= 0) {
                image[prevSectorOffset + 0x00] = alloc.track;
                image[prevSectorOffset + 0x01] = alloc.sector;
            }

            const remainingAfter = data.length - (offset + chunkLen);
            if (remainingAfter === 0) {
                // Last sector: nextTrack = 0, nextSector = index of last valid byte (chunkLen + 1)
                image[secOffset + 0x00] = 0x00;
                image[secOffset + 0x01] = chunkLen + 1;
            }
            image.set(data.subarray(offset, offset + chunkLen), secOffset + 2);

            prevSectorOffset = secOffset;
            offset += chunkLen;
            blocks++;
        }

        // Populate 32-byte directory entry slot
        const entryOffset = currentDirOffset + slotIndex * 32;
        const fType: D64FileType = file.fileType || "PRG";
        const typeByte = 0x80 | (file.locked ? 0x40 : 0x00) | (FILE_TYPE_CODES[fType] ?? 0x02);
        image[entryOffset + 0x02] = typeByte;
        image[entryOffset + 0x03] = firstSector ? firstSector.track : 0;
        image[entryOffset + 0x04] = firstSector ? firstSector.sector : 0;
        writePetsciiPadded(image, entryOffset + 0x05, 16, file.name || "MAIN");
        image[entryOffset + 0x1e] = blocks & 0xff;
        image[entryOffset + 0x1f] = (blocks >> 8) & 0xff;

        slotIndex++;
    }

    return image;
}
