import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpFromLine,
  Binary, BookOpen, ChevronDown, ChevronRight, ChevronUp, Circle, CircleHelp, CirclePlay,
  CircleX, ClipboardPaste, Clock3, Columns2, Copy, Cpu, Diamond, Disc, Download, Eye, FastForward,
  FileCode2, FilePlus2, FileText, Filter, FlipHorizontal2, FlipVertical2, Folder, FolderOpen,
  FolderPlus, GitBranch, HardDrive, Hash, Import, IndentIncrease, Layers, ListTree, LocateFixed, Menu, Monitor, OctagonPause, Package,
  PaintBucket, Palette, Pause, Pencil, Pipette, Play, Rewind, RotateCcw, RotateCw, Scan, Scissors, Search, Settings2, ShieldCheck, SkipBack, SkipForward,
  Slash, Square, Tag, LogIn, Terminal, Trash2, TriangleAlert, Undo2, Redo2, Upload, Volume2, VolumeX, createElement,
} from 'lucide';

// Keep the existing glyph class names as compatibility hooks for state changes.
// Only the visual glyph is replaced; buttons and their event handlers stay put.
const glyphs = {
  'glyphicon-menu-hamburger': Menu,
  'glyphicon-filter': Filter,
  'glyphicon-folder-open': FolderOpen,
  'glyphicon-download-alt': Download,
  'glyphicon-book': BookOpen,
  'glyphicon-refresh': RotateCcw,
  'glyphicon-repeat': RotateCw,
  // [c64lp] pixel-editor tool/action icons
  'glyphicon-minus': Slash,
  'glyphicon-unchecked': Square,
  'glyphicon-stop': Square, // filled via CSS (.glyphicon-stop .ui-icon { fill })
  'glyphicon-record': Circle,
  'glyphicon-star': Diamond,
  'glyphicon-tint': PaintBucket,
  'glyphicon-eye-open': Pipette,
  'glyphicon-screenshot': Scan,
  'glyphicon-scissors': Scissors,
  'glyphicon-import': Import,
  'glyphicon-export': Upload,
  'glyphicon-undo': Undo2,
  'glyphicon-redo': Redo2,
  'glyphicon-file-code': FileCode2,
  'glyphicon-log-in': LogIn,
  'glyphicon-tag': Tag,
  'glyphicon-pause': Pause,
  'glyphicon-play': Play,
  'glyphicon-play-circle': CirclePlay,
  'glyphicon-fast-backward': Rewind,
  'glyphicon-fast-forward': FastForward,
  'glyphicon-backward': SkipBack,
  'glyphicon-forward': SkipForward,
  'glyphicon-step-backward': SkipBack,
  'glyphicon-step-forward': SkipForward,
  'glyphicon-hand-right': ArrowRight,
  'glyphicon-hand-up': ArrowUpFromLine,
  'glyphicon-save': LocateFixed,
  'glyphicon-search': Search,
  'glyphicon-time': Clock3,
  'glyphicon-fire': Activity,
  'glyphicon-volume-up': Volume2,
  'glyphicon-volume-off': VolumeX,
  // lucide names flippers by axis: FlipVertical2 draws the left/right arrows
  // (a horizontal mirror), FlipHorizontal2 the up/down ones
  'glyphicon-resize-horizontal': FlipVertical2,
  'glyphicon-resize-vertical': FlipHorizontal2,
  'glyphicon-arrow-left': ArrowLeft,
  'glyphicon-arrow-right': ArrowRight,
  'glyphicon-arrow-up': ArrowUp,
  'glyphicon-arrow-down': ArrowDown,
  'glyphicon-copy': Copy,
  'glyphicon-paste': ClipboardPaste,
  'glyphicon-pencil': Pencil,
  'glyphicon-trash': Trash2,
  'glyphicon-alert': TriangleAlert,
  'icon-tool-editor': FileCode2,
  'icon-tool-linenums': Hash,
  'icon-tool-asmgutter': Columns2,
  'icon-tool-assets': Palette,
  'icon-tool-disasm': Cpu,
  'icon-tool-memory': Binary,
  'icon-tool-memmap': Layers,
  'icon-tool-vram': Monitor,
  'icon-tool-breakpoints': OctagonPause,
  'icon-tool-debugtree': ListTree,
  'icon-tool-probes': Activity,
  'icon-tool-indent': IndentIncrease, // [c64lp] IDE sub-toolbar: tabs/spaces toggle
  'icon-tool-c64screen': Monitor,
  'icon-tool-reference': BookOpen,
  'icon-tool-wiki': CircleHelp,
  'icon-tool-help': CircleHelp,
  'icon-tool-artifacts': Package,
  'icon-tool-disk': Disc,
  'icon-folder': Folder,
  'icon-folder-open': FolderOpen,
  'icon-file-code': FileCode2,
  'icon-file-text': FileText,
  'icon-file-binary': HardDrive,
  'icon-chevron-right': ChevronRight,
  'icon-chevron-down': ChevronDown,
  'icon-chevron-up': ChevronUp,
  'icon-eye': Eye,
  'icon-terminal': Terminal,
  'icon-problem-error': CircleX,
  'icon-problem-warning': TriangleAlert,
  'icon-clear': Trash2,
  'icon-verify-disk': ShieldCheck,
  'icon-file-plus': FilePlus2,
  'icon-folder-plus': FolderPlus,
  'icon-upload': Upload,
  'icon-settings': Settings2,
  'icon-git': GitBranch,
  'icon-duplicate': Copy,
};

export type UiIconName = keyof typeof glyphs;

export function createUiIcon(name: UiIconName): SVGElement {
  return createElement(glyphs[name], { class: 'ui-icon', 'aria-hidden': 'true' }) as SVGElement;
}

export function renderGlyphIcons(root: ParentNode): void {
  root.querySelectorAll('.glyphicon').forEach((el) => {
    const name = Array.from(el.classList).find((cls) => cls in glyphs) as UiIconName | undefined;
    if (!name) return;
    const svg = createUiIcon(name);
    el.replaceChildren(svg);
    el.classList.add('has-ui-icon');
  });
}
