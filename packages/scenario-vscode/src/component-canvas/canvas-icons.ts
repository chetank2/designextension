/**
 * Canvas icon helpers — Lucide-based SVG icon library for the component canvas.
 *
 * Used in two places:
 * 1. Server-side HTML assembly (toolbar/static UI)
 * 2. Runtime webview script (`canvasIcon(name, size)`)
 */
export const CANVAS_ICON_PATHS: Record<string, string> = {
          "save": '<path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
          "save-as": '<path d="M17 21H7a2 2 0 01-2-2V5a2 2 0 012-2h7l5 5v11a2 2 0 01-2 2z"/><path d="M21 15v4a2 2 0 01-2 2"/><polyline points="14 3 14 8 8 8"/>',
          "sync": '<path d="M21 12a9 9 0 00-9-9 9.75 9.75 0 00-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 009 9 9.75 9.75 0 006.74-2.74L21 16"/><path d="M16 16h5v5"/>',
          "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
          "zoom-in": '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
          "zoom-out": '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/>',
          "zoom-fit": '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
          "matrix": '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
          "strip": '<rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/>',
          "detail": '<rect x="3" y="3" width="18" height="18" rx="2"/>',
          "row": '<path d="M3 12h18"/><path d="M3 6h18"/><path d="M3 18h18"/>',
          "column": '<path d="M12 3v18"/><path d="M6 3v18"/><path d="M18 3v18"/>',
          "wrap": '<path d="M3 6h18"/><path d="M3 12h15"/><path d="M18 12a3 3 0 010 6H9"/><path d="M12 15l-3 3 3 3"/>',
          "grid": '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
          "flip-h": '<path d="M8 3H5a2 2 0 00-2 2v14c0 1.1.9 2 2 2h3"/><path d="M16 3h3a2 2 0 012 2v14a2 2 0 01-2 2h-3"/><path d="M12 20V4"/>',
          "flip-v": '<path d="M3 8V5a2 2 0 012-2h14a2 2 0 012 2v3"/><path d="M3 16v3a2 2 0 002 2h14a2 2 0 002-2v-3"/><path d="M4 12h16"/>',
          "rotate": '<path d="M21 12a9 9 0 11-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
          "align-left": '<line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/>',
          "align-center": '<line x1="18" y1="10" x2="6" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="18" y1="18" x2="6" y2="18"/>',
          "align-right": '<line x1="21" y1="10" x2="7" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="21" y1="18" x2="7" y2="18"/>',
          "opacity": '<circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 010 20z"/>',
          "radius": '<path d="M3 3h7v7H3z" opacity="0"/><path d="M3 10V5a2 2 0 012-2h5"/>',
          "padding-h": '<path d="M21 12H3"/><path d="M6 9l-3 3 3 3"/><path d="M18 9l3 3-3 3"/>',
          "padding-v": '<path d="M12 3v18"/><path d="M9 6l3-3 3 3"/><path d="M9 18l3 3 3-3"/>',
          "gap": '<path d="M9 3v18"/><path d="M15 3v18"/><path d="M9 12h6"/>',
          "color-pick": '<path d="M12 2.69l5.66 5.66a8 8 0 11-11.31 0z"/>',
          "remove": '<path d="M5 12h14"/>',
          "add": '<path d="M12 5v14"/><path d="M5 12h14"/>',
          "warning": '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
          "placeholder": '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
          "layers": '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
          "chevron-down": '<polyline points="6 9 12 15 18 9"/>',
          "chevron-left": '<polyline points="15 18 9 12 15 6"/>',
          "chevron-right": '<polyline points="9 18 15 12 9 6"/>',
          "preview": '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
          "capture": '<path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/>',
          "edit-data": '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>',
          "brief": '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>',
          "undo": '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13"/>',
          "redo": '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 019-9 9 9 0 016 2.3L21 13"/>'
        };

export function renderCanvasIcon(
  name: string,
  size = 16,
  extraClass = "",
): string {
  const paths = CANVAS_ICON_PATHS[name];
  if (!paths) return "";
  const classAttr = extraClass ? ` class="${extraClass}"` : "";
  return `<svg${classAttr} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function getIconsScript(): string {
  return `
        var CANVAS_ICONS = ${JSON.stringify(CANVAS_ICON_PATHS)};

        function canvasIcon(name, size) {
          var s = size || 16;
          var paths = CANVAS_ICONS[name];
          if (!paths) return "";
          return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
        }
`;
}
