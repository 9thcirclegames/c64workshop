import DOMPurify = require("dompurify");
import { createUiIcon } from "../icons";
import { DocsSource } from "../search/docssource";

export interface WikiTopic {
  id: string;
  title: string;
  category?: string;
  html: string;
}

export interface WikiHeading {
  id: string;
  text: string;
  level: number;
}

export interface WikiPaneOptions {
  topics: WikiTopic[];
  initialTopicId?: string;
  onNavigateTopic?: (topicId: string, sectionId?: string) => void;
}

function sanitizeWikiToFragment(html: string, doc: Document): DocumentFragment {
  const dp: any = DOMPurify;
  const ownerWin = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const purifier = typeof dp.sanitize === "function"
    ? dp
    : (typeof dp === "function" && ownerWin ? dp(ownerWin) : null);
  if (purifier && typeof purifier.sanitize === "function") {
    return purifier.sanitize(html, { RETURN_DOM_FRAGMENT: true }) as DocumentFragment;
  }
  const frag = doc.createDocumentFragment();
  return frag;
}

export function slugifyHeading(text: string): string {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "section";
}

export function expandWikiLinksInHtml(html: string): string {
  const parts = String(html || "").split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/gi);
  return parts
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      return segment.replace(
        /\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g,
        (_m, rawPage, rawAnchor, rawLabel) => {
          const page = String(rawPage || "").trim().replace(/\.md$/i, "");
          const anchor = rawAnchor ? `#${slugifyHeading(String(rawAnchor))}` : "";
          const label = String(rawLabel || rawPage || "").trim();
          const escLabel = label
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
          return `<a href="${page}.md${anchor}" class="wiki-internal-link">${escLabel}</a>`;
        }
      );
    })
    .join("");
}

export function rewriteWikiLinks(
  root: HTMLElement,
  resolveTopicId: (id: string) => string
): void {
  const links = root.querySelectorAll("a[href]");
  links.forEach((a) => {
    const href = a.getAttribute("href");
    if (!href) return;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
      return;
    }
    if (href.startsWith("/")) return;
    if (href.startsWith("#help/") || href === "#help") {
      a.removeAttribute("target");
      return;
    }
    if (href.startsWith("#")) {
      a.removeAttribute("target");
      return;
    }
    const hashIdx = href.indexOf("#");
    const path = hashIdx >= 0 ? href.substring(0, hashIdx) : href;
    const rawFragment = hashIdx >= 0 ? href.substring(hashIdx + 1) : "";
    if (!path.endsWith(".md")) return;
    const topicId = resolveTopicId(path);
    const fragment = rawFragment ? `#${slugifyHeading(rawFragment)}` : "";
    a.setAttribute("href", `#help/${topicId}${fragment}`);
    a.removeAttribute("target");
  });
}

export function renderWikiArticle(
  container: HTMLElement,
  rawHtml: string,
  resolveTopicId: (id: string) => string
): WikiHeading[] {
  const expanded = expandWikiLinksInHtml(rawHtml);
  const frag = sanitizeWikiToFragment(expanded, container.ownerDocument);
  container.replaceChildren(frag);
  rewriteWikiLinks(container, resolveTopicId);

  const headings: WikiHeading[] = [];
  const seen: Record<string, number> = Object.create(null);
  const headingNodes = container.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6");
  headingNodes.forEach((h) => {
    const text = (h.textContent || "").trim();
    let slug = slugifyHeading(text);
    if (seen[slug] !== undefined) {
      seen[slug] += 1;
      slug = `${slug}-${seen[slug]}`;
    } else {
      seen[slug] = 0;
    }
    h.id = slug;
    const level = parseInt(h.tagName.substring(1), 10) || 2;
    if (level >= 2 && level <= 3 && text) {
      headings.push({ id: slug, text, level });
    }
  });

  return headings;
}

export class WikiPaneView {
  private rootEl: HTMLElement | null = null;
  private topicSelect: HTMLSelectElement | null = null;
  private tocSelect: HTMLSelectElement | null = null;
  private searchInput: HTMLInputElement | null = null;
  private searchResultsEl: HTMLElement | null = null;
  private breadcrumbCategoryEl: HTMLElement | null = null;
  private breadcrumbTitleEl: HTMLElement | null = null;
  private articleEl: HTMLElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;

  private topics: WikiTopic[];
  private topicMap: Map<string, WikiTopic> = new Map();
  private activeTopicId: string;
  private activeHeadings: WikiHeading[] = [];
  private docsSource: DocsSource;
  private searchSeq = 0;
  private onNavigateTopic?: (topicId: string, sectionId?: string) => void;

  constructor(opts: WikiPaneOptions) {
    this.topics = opts.topics || [];
    for (const t of this.topics) {
      this.topicMap.set(t.id, t);
    }
    this.docsSource = new DocsSource(this.topics);
    this.onNavigateTopic = opts.onNavigateTopic;
    this.activeTopicId = this.resolveTopicId(opts.initialTopicId || "index");
  }

  resolveTopicId(raw: string): string {
    let s = (raw || "").trim();
    if (s.startsWith("#")) s = s.substring(1);
    if (s.startsWith("help")) s = s.substring("help".length);
    if (s.startsWith("/")) s = s.substring(1);
    const hashIdx = s.indexOf("#");
    if (hashIdx >= 0) s = s.substring(0, hashIdx);
    const slashIdx = s.indexOf("/");
    if (slashIdx >= 0) s = s.substring(0, slashIdx);
    if (s.endsWith(".md")) s = s.substring(0, s.length - 3);
    s = s.replace(/^\.\//, "");
    if (this.topicMap.has(s)) return s;
    return this.topics[0]?.id || "index";
  }

  getActiveTopicId(): string {
    return this.activeTopicId;
  }

  mount(parent: HTMLElement): HTMLElement {
    const doc = parent.ownerDocument;
    const root = doc.createElement("div");
    root.className = "wiki-pane";

    // Header: topic picker + TOC picker + search input
    const header = doc.createElement("div");
    header.className = "wiki-pane-header";

    const navRow = doc.createElement("div");
    navRow.className = "wiki-pane-nav-row";

    const topicSelect = doc.createElement("select");
    topicSelect.name = "wiki_topic";
    topicSelect.className = "form-control wiki-topic-select";
    topicSelect.setAttribute("aria-label", "Select documentation guide");
    this.populateTopicSelect(topicSelect);
    topicSelect.addEventListener("change", () => {
      this.openTopic(topicSelect.value, undefined, true);
    });
    this.topicSelect = topicSelect;

    const tocSelect = doc.createElement("select");
    tocSelect.name = "wiki_toc";
    tocSelect.className = "form-control wiki-toc-select";
    tocSelect.setAttribute("aria-label", "On this page sections");
    tocSelect.addEventListener("change", () => {
      const secId = tocSelect.value;
      if (secId) {
        this.scrollToSection(secId);
        tocSelect.value = "";
      }
    });
    this.tocSelect = tocSelect;

    navRow.append(topicSelect, tocSelect);

    const searchRow = doc.createElement("div");
    searchRow.className = "wiki-pane-search-row";
    const searchIcon = doc.createElement("span");
    searchIcon.className = "wiki-search-icon";
    searchIcon.appendChild(createUiIcon("glyphicon-search"));

    const searchInput = doc.createElement("input");
    searchInput.type = "search";
    searchInput.name = "wiki_search";
    searchInput.className = "form-control wiki-search-input";
    searchInput.placeholder = "Search wiki guides & sections...";
    searchInput.setAttribute("aria-label", "Search documentation");
    searchInput.addEventListener("input", () => {
      this.updateSearchResults(searchInput.value);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && searchInput.value) {
        e.stopPropagation();
        searchInput.value = "";
        this.updateSearchResults("");
      }
    });
    this.searchInput = searchInput;
    searchRow.append(searchIcon, searchInput);

    const searchResults = doc.createElement("div");
    searchResults.className = "wiki-search-results";
    searchResults.hidden = true;
    this.searchResultsEl = searchResults;

    header.append(navRow, searchRow, searchResults);

    // Scrollable main content
    const scrollWrap = doc.createElement("div");
    scrollWrap.className = "wiki-pane-scroll vertical-scroll";

    const breadcrumb = doc.createElement("div");
    breadcrumb.className = "wiki-breadcrumb";
    const catBadge = doc.createElement("span");
    catBadge.className = "wiki-category-badge";
    const sep = doc.createElement("span");
    sep.className = "wiki-breadcrumb-sep";
    sep.textContent = "/";
    const titleSpan = doc.createElement("span");
    titleSpan.className = "wiki-breadcrumb-title";
    breadcrumb.append(catBadge, sep, titleSpan);
    this.breadcrumbCategoryEl = catBadge;
    this.breadcrumbTitleEl = titleSpan;

    const article = doc.createElement("article");
    article.className = "wiki-article help-view";
    article.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      const link = target && target.closest ? target.closest("a[href]") : null;
      if (!link) return;
      const href = link.getAttribute("href") || "";
      if (href.startsWith("#help/") || href === "#help") {
        e.preventDefault();
        const rest = href.replace(/^#help\/?/, "");
        const hashIdx = rest.indexOf("#");
        const topicPart = hashIdx >= 0 ? rest.substring(0, hashIdx) : rest;
        const secPart = hashIdx >= 0 ? rest.substring(hashIdx + 1) : undefined;
        this.openTopic(topicPart || "index", secPart, true);
      } else if (href.startsWith("#") && href.length > 1) {
        e.preventDefault();
        this.scrollToSection(decodeURIComponent(href.substring(1)));
      }
    });
    this.articleEl = article;

    // Prev / Next navigation footer
    const footer = doc.createElement("nav");
    footer.className = "wiki-pane-footer";
    footer.setAttribute("aria-label", "Wiki page navigation");

    const prevBtn = doc.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn wiki-nav-btn wiki-nav-prev";
    prevBtn.addEventListener("click", () => {
      const targetId = prevBtn.dataset.targetId;
      if (targetId) this.openTopic(targetId, undefined, true);
    });
    this.prevBtn = prevBtn;

    const nextBtn = doc.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn wiki-nav-btn wiki-nav-next";
    nextBtn.addEventListener("click", () => {
      const targetId = nextBtn.dataset.targetId;
      if (targetId) this.openTopic(targetId, undefined, true);
    });
    this.nextBtn = nextBtn;

    footer.append(prevBtn, nextBtn);
    scrollWrap.append(breadcrumb, article, footer);

    root.append(header, scrollWrap);
    parent.replaceChildren(root);
    this.rootEl = root;

    this.renderCurrentTopic();
    return root;
  }

  openTopic(topicIdOrRoute: string, sectionId?: string, notify = false): void {
    let resolvedSection = sectionId;
    if (!resolvedSection && topicIdOrRoute.includes("#")) {
      const idx = topicIdOrRoute.lastIndexOf("#");
      if (idx > 0) {
        resolvedSection = topicIdOrRoute.substring(idx + 1);
      }
    }
    this.activeTopicId = this.resolveTopicId(topicIdOrRoute);
    this.renderCurrentTopic(resolvedSection);
    if (notify && this.onNavigateTopic) {
      this.onNavigateTopic(this.activeTopicId, resolvedSection);
    }
  }

  scrollToSection(sectionId: string): void {
    if (!this.articleEl || !sectionId) return;
    const norm = slugifyHeading(sectionId);
    const heading =
      this.articleEl.querySelector<HTMLElement>(`#${CSS && CSS.escape ? CSS.escape(sectionId) : sectionId}`) ||
      this.articleEl.querySelector<HTMLElement>(`#${CSS && CSS.escape ? CSS.escape(norm) : norm}`);
    if (heading && typeof heading.scrollIntoView === "function") {
      heading.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  private populateTopicSelect(select: HTMLSelectElement): void {
    const doc = select.ownerDocument;
    select.replaceChildren();
    const groups = new Map<string, WikiTopic[]>();
    for (const topic of this.topics) {
      const cat = topic.category || "Guides";
      let list = groups.get(cat);
      if (!list) {
        list = [];
        groups.set(cat, list);
      }
      list.push(topic);
    }

    for (const [cat, items] of groups.entries()) {
      const optgroup = doc.createElement("optgroup");
      optgroup.label = cat;
      for (const item of items) {
        const opt = doc.createElement("option");
        opt.value = item.id;
        opt.textContent = item.title;
        optgroup.appendChild(opt);
      }
      select.appendChild(optgroup);
    }
  }

  private renderCurrentTopic(sectionId?: string): void {
    if (!this.articleEl) return;
    const topic = this.topicMap.get(this.activeTopicId) || this.topics[0];
    if (!topic) return;

    if (this.topicSelect) {
      this.topicSelect.value = topic.id;
    }
    if (this.breadcrumbCategoryEl) {
      this.breadcrumbCategoryEl.textContent = topic.category || "Guides";
    }
    if (this.breadcrumbTitleEl) {
      this.breadcrumbTitleEl.textContent = topic.title;
    }

    this.activeHeadings = renderWikiArticle(
      this.articleEl,
      topic.html,
      (id) => this.resolveTopicId(id)
    );

    this.populateTocSelect();
    this.updatePrevNextButtons(topic.id);

    const scrollContainer = this.articleEl.parentElement;
    if (sectionId) {
      this.scrollToSection(sectionId);
    } else if (scrollContainer) {
      scrollContainer.scrollTop = 0;
    }
  }

  private populateTocSelect(): void {
    if (!this.tocSelect) return;
    const doc = this.tocSelect.ownerDocument;
    this.tocSelect.replaceChildren();

    const placeholder = doc.createElement("option");
    placeholder.value = "";
    placeholder.textContent = this.activeHeadings.length
      ? `On this page (${this.activeHeadings.length})`
      : "No subsections";
    this.tocSelect.appendChild(placeholder);
    this.tocSelect.disabled = this.activeHeadings.length === 0;

    for (const h of this.activeHeadings) {
      const opt = doc.createElement("option");
      opt.value = h.id;
      opt.textContent = h.level === 3 ? `  · ${h.text}` : h.text;
      this.tocSelect.appendChild(opt);
    }
  }

  private updatePrevNextButtons(currentId: string): void {
    const idx = this.topics.findIndex((t) => t.id === currentId);
    const prev = idx > 0 ? this.topics[idx - 1] : null;
    const next = idx >= 0 && idx + 1 < this.topics.length ? this.topics[idx + 1] : null;

    if (this.prevBtn) {
      if (prev) {
        this.prevBtn.hidden = false;
        this.prevBtn.dataset.targetId = prev.id;
        this.prevBtn.textContent = `← ${prev.title}`;
        this.prevBtn.title = `Previous guide: ${prev.title}`;
      } else {
        this.prevBtn.hidden = true;
        delete this.prevBtn.dataset.targetId;
      }
    }

    if (this.nextBtn) {
      if (next) {
        this.nextBtn.hidden = false;
        this.nextBtn.dataset.targetId = next.id;
        this.nextBtn.textContent = `${next.title} →`;
        this.nextBtn.title = `Next guide: ${next.title}`;
      } else {
        this.nextBtn.hidden = true;
        delete this.nextBtn.dataset.targetId;
      }
    }
  }

  private async updateSearchResults(query: string): Promise<void> {
    if (!this.searchResultsEl) return;
    const q = (query || "").trim();
    const doc = this.searchResultsEl.ownerDocument;
    const seq = ++this.searchSeq;

    if (!q) {
      this.searchResultsEl.replaceChildren();
      this.searchResultsEl.hidden = true;
      return;
    }

    const hits = await this.docsSource.query(q, 12);
    if (seq !== this.searchSeq || !this.searchResultsEl) return;
    this.searchResultsEl.replaceChildren();
    this.searchResultsEl.hidden = false;

    if (hits.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "wiki-search-empty";
      empty.textContent = `No matching guides for «${q}».`;
      this.searchResultsEl.appendChild(empty);
      return;
    }

    for (const hit of hits) {
      const rec = hit.record;
      const topicId = this.resolveTopicId(rec.url || rec.id.split(":")[0]);
      const topic = this.topicMap.get(topicId);
      const isSection = !rec.id.endsWith(":0");
      const sectionSlug = isSection ? slugifyHeading(rec.name) : undefined;

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "wiki-search-hit";

      const topRow = doc.createElement("div");
      topRow.className = "wiki-search-hit-top";

      const titleEl = doc.createElement("span");
      titleEl.className = "wiki-search-hit-title";
      titleEl.textContent = rec.name;

      const metaEl = doc.createElement("span");
      metaEl.className = "wiki-search-hit-meta";
      metaEl.textContent = topic ? `${topic.category || "Guide"} · ${topic.title}` : (rec.file || "");

      topRow.append(titleEl, metaEl);
      btn.appendChild(topRow);

      if (rec.brief) {
        const briefEl = doc.createElement("div");
        briefEl.className = "wiki-search-hit-brief";
        briefEl.textContent = rec.brief;
        btn.appendChild(briefEl);
      }

      btn.addEventListener("click", () => {
        if (this.searchInput) this.searchInput.value = "";
        this.updateSearchResults("");
        this.openTopic(topicId, sectionSlug, true);
      });

      this.searchResultsEl.appendChild(btn);
    }
  }
}
