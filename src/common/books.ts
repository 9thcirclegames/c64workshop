// books - the 8bitworkshop books, and which one covers a platform.
// The IDE's Books menu and the VS Code extension's platform picker use it.

import { getBasePlatform, getRootBasePlatform } from "./util";

export interface Book {
  id: string;
  title: string;
  url: string;
  /** cover thumbnail in images/ */
  image: string;
  /** platform ids it covers, without emulator suffix (".mame") or, for the one-word ids, variant ("-asm") */
  platforms: string[];
}

export const BOOKS: Book[] = [
  { id: 'c64', title: 'Making Games for the C-64', url: 'https://www.amazon.com/dp/B0DMKH8NGL', image: 'book_c64.png',
    platforms: ['c64'] },
];

/** The book that covers a platform, if one does. */
export function bookFor(platform: string): Book | undefined {
  var base = getBasePlatform(platform);
  var root = getRootBasePlatform(platform);
  return BOOKS.find(b => b.platforms.includes(base))
    || BOOKS.find(b => b.platforms.includes(root));
}

/** A demo from one of the books: the platform to open and its example file. */
export interface BookDemo {
  /** book id (see BOOKS) */
  book: string;
  platform: string;
  /** workspace id (e.g. examples/side-scroller) */
  workspace: string;
  /** relative path inside examples/ */
  file: string;
}

// The demos a first-time visitor can land on instead of Hello World.
// Each is a book's finished game, so the IDE opens on something that runs.
export const BOOK_DEMOS: BookDemo[] = [
  { book: 'c64', platform: 'c64', workspace: 'examples/side-scroller', file: 'side-scroller/side_scroller.c' },
];

/** A random book demo; rand is injectable so tests are deterministic. */
export function pickRandomBookDemo(rand: () => number = Math.random): BookDemo {
  return BOOK_DEMOS[Math.floor(rand() * BOOK_DEMOS.length) % BOOK_DEMOS.length];
}

/** The parts of the IDE's query string that decide what a first launch opens. */
export interface FirstVisitQuery {
  platform?: string;
  workspace?: string;
  file?: string;
  repo?: string;
  importURL?: string;
  file0_name?: string;
}

/**
 * The demo to open on a first launch, or null to keep the default platform.
 * A query that names its own platform, workspace, file, repo or upload keeps the old
 * behavior (the platform's first preset).
 */
export function firstVisitDemo(query: FirstVisitQuery, firstVisit: boolean, rand?: () => number): BookDemo | null {
  if (!firstVisit) return null;
  if (query.platform || query.workspace || query.file || query.repo || query.importURL || query.file0_name) return null;
  return pickRandomBookDemo(rand);
}
