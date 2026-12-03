import { createUiIcon, UiIconName } from './icons';

export interface ExplorerEntry {
  id: string;
  path: string;
  kind: 'source' | 'binary' | 'generated' | 'header';
  main?: boolean;
  title?: string;
  badge?: string;
}

export interface ExplorerWorkspaceBanner {
  readOnly?: boolean;
  hasGit?: boolean;
  modifiedInMemory?: boolean;
  workspaceName?: string;
  onDuplicate?: () => void;
}

export interface ExplorerEmptyState {
  title: string;
  detail: string;
  onNewWorkspace?: () => void;
  onOpenWorkspace?: () => void;
}

export interface ProjectExplorerOptions {
  entries: ExplorerEntry[];
  folders?: string[];
  activeId?: string;
  selectedFolder?: string;
  collapsedFolders: Set<string>;
  workspaceBanner?: ExplorerWorkspaceBanner;
  emptyState?: ExplorerEmptyState;
  onSelect(id: string): void;
  onSelectFolder?(folderPath: string): void;
  onToggleFolder?(folderPath: string, collapsed: boolean): void;
}

interface FolderNode {
  name: string;
  fullPath: string;
  folders: Map<string, FolderNode>;
  files: ExplorerEntry[];
  generatedOnly: boolean;
  fileCount: number;
}

function createFolderNode(name: string, fullPath: string): FolderNode {
  return {
    name,
    fullPath,
    folders: new Map(),
    files: [],
    generatedOnly: true,
    fileCount: 0,
  };
}

function iconForEntry(entry: ExplorerEntry): UiIconName {
  if (entry.kind === 'binary') return 'icon-file-binary';
  if (entry.kind === 'generated') {
    if (entry.path.endsWith('.d64')) return 'icon-tool-disk';
    if (entry.path.endsWith('.prg') || entry.path.endsWith('.bin')) return 'icon-file-binary';
    return 'icon-file-text';
  }
  if (entry.path.endsWith('.json') || entry.path.endsWith('.md') || entry.path.endsWith('.txt')) {
    return 'icon-file-text';
  }
  return 'icon-file-code';
}

function entryHref(id: string): string {
  return id.startsWith('#') ? id : '#' + encodeURIComponent(id);
}

function finalizeFolderStats(node: FolderNode, explicitFolders: Set<string>): { generatedOnly: boolean; count: number } {
  let count = node.files.length;
  const explicitlyCreated = node.fullPath !== '' && explicitFolders.has(node.fullPath);
  let allGenerated = !explicitlyCreated && node.files.every(f => f.kind === 'generated');
  for (const child of node.folders.values()) {
    const sub = finalizeFolderStats(child, explicitFolders);
    count += sub.count;
    if (!sub.generatedOnly) allGenerated = false;
  }
  node.fileCount = count;
  node.generatedOnly = count > 0 && allGenerated;
  return { generatedOnly: node.generatedOnly, count };
}

/**
 * Render the project's file hierarchy as an accessible DOM tree.
 * All names use textContent so imported repository paths are never parsed as HTML.
 */
export function createProjectExplorer(options: ProjectExplorerOptions): HTMLElement {
  const container = document.createElement('div');
  container.className = 'project-explorer';

  if (options.emptyState) {
    const emptyBox = document.createElement('div');
    emptyBox.className = 'explorer-empty-state';
    const titleEl = document.createElement('strong');
    titleEl.textContent = options.emptyState.title;
    const detailEl = document.createElement('p');
    detailEl.textContent = options.emptyState.detail;
    emptyBox.append(titleEl, detailEl);
    if (options.emptyState.onNewWorkspace || options.emptyState.onOpenWorkspace) {
      const actionsEl = document.createElement('div');
      actionsEl.className = 'explorer-empty-actions';
      if (options.emptyState.onNewWorkspace) {
        const newBtn = document.createElement('button');
        newBtn.type = 'button';
        newBtn.className = 'btn btn-primary btn-xs';
        newBtn.textContent = 'New Workspace...';
        newBtn.addEventListener('click', () => options.emptyState!.onNewWorkspace!());
        actionsEl.appendChild(newBtn);
      }
      if (options.emptyState.onOpenWorkspace) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'btn btn-default btn-xs';
        openBtn.textContent = 'Open Workspace...';
        openBtn.addEventListener('click', () => options.emptyState!.onOpenWorkspace!());
        actionsEl.appendChild(openBtn);
      }
      emptyBox.appendChild(actionsEl);
    }
    container.appendChild(emptyBox);
    return container;
  }

  if (options.workspaceBanner && (options.workspaceBanner.readOnly || options.workspaceBanner.hasGit)) {
    const banner = document.createElement('div');
    banner.className = 'explorer-ws-banner';
    const status = document.createElement('span');
    status.className = 'explorer-ws-status';
    if (options.workspaceBanner.readOnly) {
      status.textContent = options.workspaceBanner.modifiedInMemory
        ? 'Read-only (edited in memory)'
        : 'Read-only example';
    } else if (options.workspaceBanner.hasGit) {
      status.textContent = 'Git repository';
    }
    banner.appendChild(status);
    if (options.workspaceBanner.readOnly && options.workspaceBanner.onDuplicate) {
      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'explorer-dup-btn';
      dupBtn.textContent = 'Duplicate';
      dupBtn.title = 'Copy into a writable user workspace';
      dupBtn.addEventListener('click', () => options.workspaceBanner!.onDuplicate!());
      banner.appendChild(dupBtn);
    }
    container.appendChild(banner);
  }

  const treeRoot = createFolderNode('', '');
  const headerEntries: ExplorerEntry[] = [];
  const explicitFolderSet = new Set<string>();

  for (const rawFolder of options.folders || []) {
    const cleanFolder = rawFolder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleanFolder) continue;
    const segments = cleanFolder.split('/').filter(Boolean);
    let current = treeRoot;
    for (const seg of segments) {
      const subPath = current.fullPath ? `${current.fullPath}/${seg}` : seg;
      explicitFolderSet.add(subPath);
      let next = current.folders.get(seg);
      if (!next) {
        next = createFolderNode(seg, subPath);
        current.folders.set(seg, next);
      }
      current = next;
    }
  }

  for (const entry of options.entries) {
    if (entry.kind === 'header') {
      headerEntries.push(entry);
      continue;
    }
    const clean = entry.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const segments = clean.split('/').filter(Boolean);
    let current = treeRoot;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      const subPath = current.fullPath ? `${current.fullPath}/${seg}` : seg;
      let next = current.folders.get(seg);
      if (!next) {
        next = createFolderNode(seg, subPath);
        current.folders.set(seg, next);
      }
      current = next;
    }
    current.files.push(entry);
  }

  finalizeFolderStats(treeRoot, explicitFolderSet);

  function renderFileItem(entry: ExplorerEntry, depth: number): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'explorer-node explorer-file-node';
    li.setAttribute('role', 'none');

    const link = document.createElement('a');
    link.className = 'explorer-item explorer-file';
    if (entry.kind === 'generated') link.classList.add('is-generated');
    if (entry.id === options.activeId) {
      link.classList.add('explorer-item-active', 'dropdown-item-checked');
      link.setAttribute('aria-current', 'page');
    }
    link.href = entryHref(entry.id);
    link.dataset.viewId = entry.id;
    link.setAttribute('role', 'treeitem');
    link.style.paddingLeft = `${8 + depth * 14}px`;
    if (entry.title) link.title = entry.title;

    const iconWrap = document.createElement('span');
    iconWrap.className = 'explorer-icon';
    iconWrap.appendChild(createUiIcon(iconForEntry(entry)));

    const label = document.createElement('span');
    label.className = 'explorer-name';
    const leafName = entry.kind === 'header'
      ? entry.path
      : (entry.path.replace(/\\/g, '/').split('/').pop() || entry.path);
    label.textContent = leafName;

    link.append(iconWrap, label);

    if (entry.main) {
      const badge = document.createElement('span');
      badge.className = 'explorer-badge explorer-badge-main';
      badge.textContent = 'main';
      link.appendChild(badge);
    } else if (entry.badge) {
      const badge = document.createElement('span');
      badge.className = 'explorer-badge';
      badge.textContent = entry.badge;
      link.appendChild(badge);
    }

    link.addEventListener('click', (e) => {
      e.preventDefault();
      options.onSelect(entry.id);
    });

    li.appendChild(link);
    return li;
  }

  function renderFolderItem(folder: FolderNode, depth: number): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'explorer-node explorer-folder-node';
    li.setAttribute('role', 'none');

    let isCollapsed = options.collapsedFolders.has(folder.fullPath);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'explorer-item explorer-folder';
    if (folder.generatedOnly) toggle.classList.add('is-generated-folder');
    if (!folder.generatedOnly && options.selectedFolder === folder.fullPath) {
      toggle.classList.add('is-selected-folder');
    }
    toggle.dataset.folderPath = folder.fullPath;
    toggle.setAttribute('role', 'treeitem');
    toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    toggle.style.paddingLeft = `${8 + depth * 14}px`;
    toggle.title = folder.generatedOnly
      ? `${folder.fullPath}/ (${folder.fileCount} build output files)`
      : `${folder.fullPath}/`;

    const chevron = document.createElement('span');
    chevron.className = 'explorer-chevron';
    const folderIcon = document.createElement('span');
    folderIcon.className = 'explorer-icon';

    function syncFolderIcons() {
      chevron.replaceChildren(createUiIcon(isCollapsed ? 'icon-chevron-right' : 'icon-chevron-down'));
      folderIcon.replaceChildren(createUiIcon(isCollapsed ? 'icon-folder' : 'icon-folder-open'));
    }
    syncFolderIcons();

    const label = document.createElement('span');
    label.className = 'explorer-name';
    label.textContent = folder.name;

    toggle.append(chevron, folderIcon, label);

    if (folder.generatedOnly) {
      const badge = document.createElement('span');
      badge.className = 'explorer-badge explorer-badge-output';
      badge.textContent = String(folder.fileCount);
      toggle.appendChild(badge);
    }

    const group = document.createElement('ul');
    group.className = 'explorer-group';
    group.setAttribute('role', 'group');
    group.hidden = isCollapsed;

    populateDirectoryChildren(group, folder, depth + 1);

    toggle.addEventListener('click', () => {
      isCollapsed = !isCollapsed;
      if (isCollapsed) options.collapsedFolders.add(folder.fullPath);
      else options.collapsedFolders.delete(folder.fullPath);
      toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      group.hidden = isCollapsed;
      syncFolderIcons();
      if (!folder.generatedOnly && folder.fullPath !== '__headers__') {
        options.onSelectFolder?.(folder.fullPath);
      }
      options.onToggleFolder?.(folder.fullPath, isCollapsed);
    });

    li.append(toggle, group);
    return li;
  }

  function populateDirectoryChildren(listEl: HTMLUListElement, node: FolderNode, depth: number) {
    const folders = Array.from(node.folders.values());
    const sourceFolders = folders.filter(f => !f.generatedOnly).sort((a, b) => a.name.localeCompare(b.name));
    const generatedFolders = folders.filter(f => f.generatedOnly).sort((a, b) => a.name.localeCompare(b.name));

    const sortedFiles = node.files.slice().sort((a, b) => {
      if (Boolean(a.main) !== Boolean(b.main)) return a.main ? -1 : 1;
      if ((a.kind === 'generated') !== (b.kind === 'generated')) return a.kind === 'generated' ? 1 : -1;
      return a.path.localeCompare(b.path);
    });

    for (const sf of sourceFolders) {
      listEl.appendChild(renderFolderItem(sf, depth));
    }
    for (const file of sortedFiles) {
      listEl.appendChild(renderFileItem(file, depth));
    }
    for (const gf of generatedFolders) {
      listEl.appendChild(renderFolderItem(gf, depth));
    }
  }

  const rootList = document.createElement('ul');
  rootList.className = 'explorer-tree';
  rootList.setAttribute('role', 'tree');
  rootList.setAttribute('aria-label', 'Project files');
  populateDirectoryChildren(rootList, treeRoot, 0);
  container.appendChild(rootList);

  if (headerEntries.length > 0) {
    const hdrFolder: FolderNode = {
      name: 'Toolchain headers',
      fullPath: '__headers__',
      folders: new Map(),
      files: headerEntries.slice().sort((a, b) => a.path.localeCompare(b.path)),
      generatedOnly: false,
      fileCount: headerEntries.length,
    };
    const hdrList = document.createElement('ul');
    hdrList.className = 'explorer-tree explorer-headers-tree';
    hdrList.setAttribute('role', 'tree');
    hdrList.setAttribute('aria-label', 'Opened toolchain headers');
    hdrList.appendChild(renderFolderItem(hdrFolder, 0));
    container.appendChild(hdrList);
  }

  return container;
}

export function syncExplorerActiveItem(root: ParentNode, activeId: string): void {
  root.querySelectorAll<HTMLAnchorElement>('a.explorer-file').forEach((link) => {
    const isActive = link.dataset.viewId === activeId;
    link.classList.toggle('explorer-item-active', isActive);
    link.classList.toggle('dropdown-item-checked', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}
