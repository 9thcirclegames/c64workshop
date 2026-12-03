export interface ProjectBrowserFile {
  path: string;
  main: boolean;
}

export interface ProjectBrowserActions {
  openProjectFile(path: string): void;
  openWorkspaceFile(path: string): void;
}

/** Render names as text: project paths may come from an imported repository. */
export function createProjectBrowser(
  projectFiles: ProjectBrowserFile[], workspaceFiles: string[], actions: ProjectBrowserActions,
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'project-browser';
  const intro = document.createElement('p');
  intro.className = 'project-browser-intro';
  intro.textContent = 'Changes save in this workspace. Download a ZIP to keep a separate copy.';
  const label = document.createElement('label');
  label.htmlFor = 'project-browser-search';
  label.textContent = 'Find a file';
  const search = document.createElement('input');
  search.id = 'project-browser-search';
  search.type = 'search';
  search.placeholder = 'Filter by name or path';
  search.autocomplete = 'off';
  const results = document.createElement('div');
  results.className = 'project-browser-results';
  const current = new Set(projectFiles.map(f => f.path));
  const files = projectFiles.slice().sort((a, b) => Number(b.main) - Number(a.main) || a.path.localeCompare(b.path));
  const workspace = [...new Set(workspaceFiles)].filter(path => !current.has(path)).sort((a, b) => a.localeCompare(b));

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    results.replaceChildren();
    function section(title: string, entries: ProjectBrowserFile[], open: (path: string) => void, action: string) {
      const shown = entries.filter(entry => entry.path.toLocaleLowerCase().includes(query));
      const heading = document.createElement('h4');
      heading.textContent = `${title} (${shown.length})`;
      results.appendChild(heading);
      if (!shown.length) {
        const empty = document.createElement('p');
        empty.className = 'project-browser-empty';
        empty.textContent = query ? 'No matching files.' : 'No files here yet.';
        results.appendChild(empty);
        return;
      }
      const list = document.createElement('ul');
      for (const entry of shown) {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'project-browser-file';
        button.title = action + ': ' + entry.path;
        const name = document.createElement('span');
        name.className = 'project-browser-path';
        name.textContent = entry.path;
        const detail = document.createElement('span');
        detail.className = 'project-browser-action';
        detail.textContent = entry.main ? 'Main file' : action;
        button.append(name, detail);
        button.addEventListener('click', () => open(entry.path));
        li.appendChild(button);
        list.appendChild(li);
      }
      results.appendChild(list);
    }
    section('Current project', files, actions.openProjectFile, 'Open file');
    section('Other workspace files', workspace.map(path => ({ path, main: false })), actions.openWorkspaceFile, 'Open as project');
  }
  search.addEventListener('input', render);
  root.append(intro, label, search, results);
  render();
  return root;
}
