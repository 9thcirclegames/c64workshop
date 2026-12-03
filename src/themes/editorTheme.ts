import { EditorView } from "@codemirror/view";

// TODO: Move remaining colors into themes.
export const editorTheme = EditorView.theme({
    "&": {
        height: "100%",
    },
    ".cm-currentpc": {
        backgroundColor: "#7e2a70 !important",
    },
    ".currentpc-span-blocked": {
        backgroundColor: "#7e2a70 !important",
    },
    ".currentpc-marker-blocked": {
        color: "#ffee33",
    },
    ".highlight-lines": {
        backgroundColor: "#003399 !important",
    },
    // Executed-line heat map: cold (rarely run) -> hot (frequently run).
    ".cm-traced-line": {},
    ".cm-traced-line-h0": {
        backgroundColor: "rgba(70, 120, 255, 0.18)",
    },
    ".cm-traced-line-h1": {
        backgroundColor: "rgba(80, 210, 170, 0.20)",
    },
    ".cm-traced-line-h2": {
        backgroundColor: "rgba(255, 200, 60, 0.22)",
    },
    ".cm-traced-line-h3": {
        backgroundColor: "rgba(255, 70, 50, 0.28)",
    },
    ".cm-error-span": {
        textDecoration: "underline wavy red",
        backgroundColor: "rgba(255, 0, 0, 0.15)",
    },
    ".cm-warning-span": {
        textDecoration: "underline wavy #ffcc44",
        backgroundColor: "rgba(255, 204, 68, 0.15)",
    },
    ".gutter-offset .cm-gutterElement": {
        paddingRight: "0.35em",
        fontVariantNumeric: "tabular-nums",
    },
    ".gutter-bytes .cm-gutterElement": {
        paddingLeft: "0.35em",
        paddingRight: "0.35em",
        fontVariantNumeric: "tabular-nums",
    },
    ".gutter-currentpc .cm-gutterElement": {
        color: "#ff66ee",
    },
    ".gutter-clock": {
        borderLeft: "1px solid rgba(255, 255, 255, 0.14)",
    },
    ".gutter-clock .cm-gutterElement": {
        paddingLeft: "0.35em",
        paddingRight: "0.35em",
        textAlign: "right",
        fontVariantNumeric: "tabular-nums",
    },
    ".gutter-clock-badge": {
        display: "inline-block",
        padding: "0 4px",
        borderRadius: "3px",
        backgroundColor: "rgba(255, 185, 40, 0.16)",
        border: "1px solid rgba(255, 185, 40, 0.36)",
        color: "#ffb928",
        fontWeight: "600",
        fontSize: "0.92em",
        lineHeight: "1.25",
        letterSpacing: "0.01em",
        fontVariantNumeric: "tabular-nums",
    },
    ".cm-tooltip": {
        backgroundColor: "#202020",
        color: "#ffffec",
        border: "1px solid #4e4e4e",
        borderRadius: "6px",
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
        fontFamily: '"Andale Mono", "Menlo", "Lucida Console", monospace',
        fontSize: "12px",
        maxHeight: "240px",
    },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
        backgroundColor: "#354a66",
        color: "#ffffec",
    },
    ".cm-completionDetail": {
        color: "#95958a",
        fontStyle: "normal",
        marginLeft: "8px",
    },
    ".cm-lsp-hover": {
        padding: "8px 12px",
        maxWidth: "460px",
        fontFamily: '"Andale Mono", "Menlo", "Lucida Console", monospace',
        fontSize: "12px",
        lineHeight: "1.45",
        color: "#ffffec",
    },
    ".cm-lsp-hover-header": {
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "8px",
        marginBottom: "4px",
    },
    ".cm-lsp-badge": {
        display: "inline-block",
        padding: "1px 6px",
        borderRadius: "4px",
        fontSize: "10px",
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        backgroundColor: "#383838",
        color: "#ffb928",
        border: "1px solid #525252",
    },
    ".cm-lsp-badge-symbol": {
        color: "#88eeff",
    },
    ".cm-lsp-badge-address": {
        color: "#3abff8",
    },
    ".cm-lsp-title": {
        color: "#ffffec",
        backgroundColor: "transparent",
        padding: "0",
        fontWeight: "bold",
        fontSize: "12px",
    },
    ".cm-lsp-subtitle": {
        color: "#95958a",
        fontSize: "11px",
        marginLeft: "auto",
    },
    ".cm-lsp-def-link": {
        color: "#88eeff",
        cursor: "pointer",
        textDecoration: "underline",
    },
    ".cm-lsp-runtime": {
        color: "#3abff8",
        fontSize: "11px",
        marginBottom: "4px",
        fontVariantNumeric: "tabular-nums",
    },
    ".cm-lsp-hw": {
        color: "#dadada",
        fontSize: "11px",
        marginBottom: "4px",
    },
    ".cm-lsp-summary": {
        color: "#e2e2d8",
        marginTop: "4px",
    },
    ".cm-lsp-detail": {
        color: "#95958a",
        fontSize: "11px",
        marginTop: "4px",
    },
    ".cm-lsp-flags": {
        display: "flex",
        alignItems: "center",
        gap: "4px",
        marginTop: "6px",
        paddingTop: "6px",
        borderTop: "1px solid #3a3a3a",
    },
    ".cm-lsp-flags-label": {
        color: "#95958a",
        fontSize: "11px",
        marginRight: "4px",
    },
    ".cm-lsp-flag": {
        display: "inline-block",
        minWidth: "18px",
        textAlign: "center",
        padding: "0 4px",
        borderRadius: "3px",
        fontSize: "11px",
        color: "#6e6e66",
        backgroundColor: "#2a2a2a",
    },
    ".cm-lsp-flag-active": {
        color: "#202020",
        backgroundColor: "#ffb928",
        fontWeight: "bold",
    },
    ".cm-lsp-modes-table": {
        width: "100%",
        marginTop: "6px",
        borderCollapse: "collapse",
        fontSize: "11px",
        fontVariantNumeric: "tabular-nums",
    },
    ".cm-lsp-modes-table th": {
        textAlign: "left",
        color: "#95958a",
        fontWeight: "600",
        padding: "2px 6px 2px 0",
        borderBottom: "1px solid #3a3a3a",
    },
    ".cm-lsp-modes-table td": {
        padding: "2px 6px 2px 0",
        color: "#ffffec",
    },
    ".cm-lsp-signature": {
        padding: "4px 8px",
        fontFamily: '"Andale Mono", "Menlo", "Lucida Console", monospace',
        fontSize: "12px",
        maxWidth: "460px",
    },
    ".cm-lsp-signature-code": {
        color: "#dadada",
    },
    ".cm-lsp-param-active": {
        color: "#ffb928",
        fontWeight: "bold",
        textDecoration: "underline",
    },
    ".cm-lsp-signature-brief": {
        color: "#95958a",
        fontSize: "11px",
        marginTop: "2px",
    },
    ".cm-lsp-link": {
        textDecoration: "underline",
        color: "#88eeff !important",
        cursor: "pointer",
    },
});