/** Keep project paths relative and unambiguous in exported archives. */
export function archivePath(path: string): string {
  if (!path || path.includes('\0') || /^(?:[a-z]:|[\\/])/i.test(path)) {
    throw new Error('The project contains an absolute or invalid file path.');
  }
  const parts = path.replace(/\\/g, '/').split('/');
  if (parts.includes('..')) throw new Error('The project contains a parent-directory path.');
  const clean = parts.filter(part => part && part !== '.').join('/');
  if (!clean) throw new Error('The project contains an empty file path.');
  return clean;
}

export function uniqueArchivePath(path: string, used: Set<string>): string {
  const clean = archivePath(path);
  if (used.has(clean)) throw new Error('The project contains duplicate file paths.');
  used.add(clean);
  return clean;
}

export interface ArchiveFile {
  path: string;
  data: string | Uint8Array;
}

/** Add all files, including empty ones, without flattening nested directories. */
export function addArchiveFiles(zip: { file(path: string, data: any): any }, files: ArchiveFile[]): void {
  const used = new Set<string>();
  for (const file of files) zip.file(uniqueArchivePath(file.path, used), file.data);
}
