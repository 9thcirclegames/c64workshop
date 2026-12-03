// presets - the examples and blank programs index (presets.json, written by
// extension/scripts/presetindex.ts) and copying one into a directory. Shared
// by the 8bws `presets` and `new` commands and the VS Code extension's
// "new project" flow.

import * as fs from 'fs';
import * as path from 'path';
import type { PlatformInfo, PresetIndex, TemplateInfo } from './presettypes';
import { UNSUPPORTED_PLATFORMS } from './exclusions';
import { getRootBasePlatform } from '../common/util';

export type { PlatformInfo, PresetIndex, TemplateInfo };

/** presets.json: next to the bundle (npm, extension), else a checkout's build. */
export function findPresetIndex(root: string, bundleDir: string): string | null {
  for (const file of [path.join(bundleDir, 'presets.json'), path.join(root, 'extension', 'out', 'presets.json')]) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/**
 * The index minus what this install can't build: unsupported platforms (cpc.6128
 * counts as cpc), and with `providesTool` the examples whose tool is missing.
 */
export function readPresetIndex(file: string, providesTool: (tool: string) => boolean = () => true): PresetIndex {
  const index: PresetIndex = JSON.parse(fs.readFileSync(file, 'utf-8'));
  index.platforms = index.platforms.filter((p) => !UNSUPPORTED_PLATFORMS.includes(getRootBasePlatform(p.id)));
  for (const p of index.platforms) p.templates = p.templates.filter((t) => providesTool(t.tool.replace(/^remote:/, '')));
  return index;
}

/** The source file a template is saved as: blank programs get main.<ext>. */
export function savedName(t: TemplateInfo): string {
  return t.saveAs || t.id;
}

/**
 * The files to copy, as [name in the asset root, name in the copy]. Workspace
 * examples store paths under their slug but must be copied relative to it.
 * Older indexes with flat filenames retain their original behaviour.
 */
export function templateFiles(t: TemplateInfo, libraries: boolean): [string, string][] {
  const files: [string, string][] = [[t.id, savedName(t)]];
  const prefix = t.saveAs && t.id.includes('/') ? t.id.slice(0, t.id.lastIndexOf('/') + 1) : '';
  for (const f of t.files.concat(libraries ? t.shared : []))
    files.push([f, prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f]);
  return files;
}

/**
 * A template by its workspace path or filename, with or without extension,
 * case ignored. Throws, listing the matches,
 * if it names none or more than one.
 */
export function findTemplate(index: PresetIndex, spec: string): { platform: PlatformInfo, template: TemplateInfo } {
  const slash = spec.indexOf('/');
  if (slash <= 0 || slash === spec.length - 1) throw new Error(`Name a preset as <platform>/<file>, like c64/helloc.c. Try: 8bws presets`);
  const platform = index.platforms.find((p) => p.id === spec.slice(0, slash).toLowerCase());
  if (!platform) throw new Error(`No platform '${spec.slice(0, slash)}'. Try: 8bws presets`);
  const want = spec.slice(slash + 1).toLowerCase();
  const stem = (s: string) => s.toLowerCase().replace(/\.[^./]+$/, '');
  const exact = platform.templates.filter((t) => t.id.toLowerCase() === want);
  const basename = (s: string) => s.slice(s.lastIndexOf('/') + 1).toLowerCase();
  const found = exact.length ? exact : platform.templates.filter((t) =>
    basename(t.id) === want || stem(t.id) === want || stem(basename(t.id)) === want);
  if (found.length === 1) return { platform, template: found[0] };
  const names = (found.length ? found : platform.templates).map((t) => t.id).join(', ');
  throw new Error(found.length
    ? `'${spec}' matches ${found.length} presets (${names}); give the extension.`
    : `No preset '${spec.slice(slash + 1)}' for ${platform.id}. Available: ${names}`);
}

/**
 * Copy a template from `presetsDir` (the asset root's presets/) into `dir`,
 * creating it. Refuses to replace existing files unless `force`. Returns the
 * files written, relative to `dir`, main file first.
 */
export function copyTemplate(presetsDir: string, platform: PlatformInfo, t: TemplateInfo, dir: string,
  opts: { libraries?: boolean, force?: boolean } = {}): string[] {
  const src = path.join(presetsDir, platform.dir);
  const files = templateFiles(t, !!opts.libraries)
    .map(([from, to]) => ({ from: path.resolve(src, from), to, dest: path.resolve(dir, to) }));
  for (const f of files) {
    // names come from our own index, but keep a bad one from leaving `dir`
    if (path.relative(path.resolve(dir), f.dest).startsWith('..')) throw new Error(`Bad file name in preset: ${f.to}`);
  }
  for (const f of files) {
    if (!f.from.startsWith(path.resolve(src) + path.sep)) throw new Error(`Bad source name in preset: ${f.from}`);
    if (!fs.existsSync(f.from) || !fs.statSync(f.from).isFile()) throw new Error(`${f.from} isn't in ${src}`);
  }
  const clash = files.filter((f) => fs.existsSync(f.dest)).map((f) => f.to);
  if (clash.length && !opts.force) throw new Error(`${clash.join(', ')} already in ${dir}. Use --force to overwrite, or pick another directory.`);
  for (const f of files) {
    fs.mkdirSync(path.dirname(f.dest), { recursive: true });
    fs.copyFileSync(f.from, f.dest);
  }
  return files.map((f) => f.to);
}
