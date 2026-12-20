// Trade icons: one drawing language for all of them.
// Square-capped ink outlines on a 32 grid, plus a flat colour "glaze" printed slightly off-register,
// like the glaze on a hand-made zellige tile. The glaze colour comes from the CSS variable --accent.

const GLAZE_SHIFT = 1.6;

const ICONS = {
  plumber: {
    acc: '<path d="M25 17c0 0 4 4.5 4 7a4 4 0 0 1-8 0c0-2.5 4-7 4-7z"/>',
    ink: '<path d="M3 9h13v12" stroke-width="5"/><path d="M11 21h8"/><path d="M25 17c0 0 4 4.5 4 7a4 4 0 0 1-8 0c0-2.5 4-7 4-7z"/>',
  },
  electrician: {
    acc: '<path d="M19 3 7 18h8l-2 11 12-16h-8z"/>',
    ink: '<path d="M19 3 7 18h8l-2 11 12-16h-8z"/>',
  },
  painter: {
    acc: '<path d="M5 5h19v7H5z"/>',
    ink: '<path d="M5 5h19v7H5z"/><path d="M24 8.5h3v6H14v5"/><path d="M12 19.5h4v9h-4z"/>',
  },
  mason: {
    acc: '<path d="M7 14h10v6H7z"/>',
    ink: '<path d="M3 8h26v18H3z"/><path d="M3 14h26M3 20h26"/><path d="M13 8v6M23 8v6M7 14v6M17 14v6M27 14v6M13 20v6M23 20v6"/>',
  },
  tiler: {
    acc: '<path d="M16 9l7 7-7 7-7-7z"/>',
    ink: '<path d="M4 4h24v24H4z"/><path d="M16 4v24M4 16h24"/><path d="M16 9l7 7-7 7-7-7z"/>',
  },
  carpenter: {
    acc: '<path d="M4 5h17v7H4z"/>',
    ink: '<path d="M4 5h17v7H4z"/><path d="M21 7h6v3h-6z"/><path d="M12.5 12v17" stroke-width="3.5"/>',
  },
  ac: {
    acc: '<path d="M16 10l5 3v6l-5 3-5-3v-6z"/>',
    ink: '<path d="M16 3v26M4.7 9.5l22.6 13M4.7 22.5l22.6-13"/><path d="M13 5l3 3 3-3M13 27l3-3 3 3"/>',
  },
  mechanic: {
    acc: '<path d="M3 22V17l5-2 3-6h11l4 6 3 2v5z"/>',
    ink: '<path d="M3 22V17l5-2 3-6h11l4 6 3 2v5z"/><path d="M11 15h15"/><circle cx="9" cy="23" r="3.5" fill="currentColor"/><circle cx="23" cy="23" r="3.5" fill="currentColor"/>',
  },
  plasterer: {
    acc: '<path d="M3 28 12 10l14 8z"/>',
    ink: '<path d="M3 28 12 10l14 8z"/><path d="M19 14l7-9" stroke-width="3.5"/>',
  },
  aluminum: {
    acc: '<path d="M5 4h11v12H5z"/>',
    ink: '<path d="M5 4h22v24H5z"/><path d="M16 4v24M5 16h22"/><path d="M8 13l4-4"/>',
  },
  welder: {
    acc: '<path d="M16 3l3 10 10 3-10 3-3 10-3-10-10-3 10-3z"/>',
    ink: '<path d="M16 3l3 10 10 3-10 3-3 10-3-10-10-3 10-3z"/><path d="M26 4l1 3M5 26l3-1"/>',
  },
  appliance: {
    acc: '<circle cx="16" cy="18" r="6"/>',
    ink: '<path d="M6 3h20v26H6z"/><path d="M6 9h20"/><circle cx="16" cy="18" r="6"/><path d="M12.5 18c1.2-1.5 2.3-1.5 3.5 0s2.3 1.5 3.5 0"/><circle cx="10" cy="6" r="1" fill="currentColor"/>',
  },
  phone: {
    acc: '<path d="M9 7h14v18H9z"/>',
    ink: '<path d="M9 3h14v26H9z"/><path d="M9 7h14M9 25h14"/><path d="M14 9l4 5-3 3 4 6"/>',
  },
  locksmith: {
    acc: '<circle cx="9.5" cy="16" r="6.5"/>',
    ink: '<circle cx="9.5" cy="16" r="6.5"/><circle cx="9.5" cy="16" r="2" fill="currentColor"/><path d="M16 16h13M24 16v5M29 16v4"/>',
  },
  gardener: {
    acc: '<path d="M16 15C10 15 8 10 8 6c5 0 8 3 8 9z"/><path d="M16 12c0-5 3-8 8-8 0 5-3 8-8 8z"/>',
    ink: '<path d="M9 21h14l-2 8H11z"/><path d="M16 21V11"/><path d="M16 15C10 15 8 10 8 6c5 0 8 3 8 9z"/><path d="M16 12c0-5 3-8 8-8 0 5-3 8-8 8z"/>',
  },
  car_electric: {
    acc: '<path d="M3 11h13v16H3z"/>',
    ink: '<path d="M3 11h26v16H3z"/><path d="M8 8h4v3M20 8h4v3"/><path d="M7 19h6M10 16v6M20 19h6"/>',
  },
  cleaning: {
    acc: '<path d="M11 16l9 5-4 8-11-4z"/>',
    ink: '<path d="M11 16l9 5-4 8-11-4z"/><path d="M25 4 15.5 18.5"/><path d="M26 20v6M23 23h6"/>',
  },
  movers: {
    acc: '<path d="M2 8h17v14H2z"/>',
    ink: '<path d="M2 8h17v14H2z"/><path d="M19 12h6l5 5v5H19z"/><circle cx="9" cy="24" r="3" fill="currentColor"/><circle cx="24" cy="24" r="3" fill="currentColor"/>',
  },
  solar: {
    acc: '<path d="M3 29 8 17h21l-5 12z"/>',
    ink: '<path d="M3 29 8 17h21l-5 12z"/><path d="M15 17l-2 12M22 17l-2 12M5.5 23h21"/><circle cx="23" cy="8" r="3.5"/><path d="M23 1.5v2M30.5 8h-2M16.5 8h2M28.3 2.7l-1.4 1.4M17.7 2.7l1.4 1.4"/>',
  },
  decorator: {
    acc: '<path d="M7 6h18v9H7z"/>',
    ink: '<path d="M7 6h18v9H7z"/><path d="M3 15h26v9H3z"/><path d="M7 24v3M25 24v3"/>',
  },
  other: {
    acc: '<path d="M14 17h4v5h-4z"/>',
    ink: '<path d="M3 12h26v16H3z"/><path d="M11 12V8h10v4"/><path d="M3 19h26"/><path d="M14 17h4v5h-4z"/>',
  },
};

// Returns a <span class="ico"> holding the <svg>. How it looks is decided by CSS through
// document.documentElement.dataset.icons (see css/style.css, "icon styles").
export function tradeIcon(key) {
  const icon = ICONS[key] || ICONS.other;
  const holder = document.createElement('span');
  holder.innerHTML =
    `<span class="ico"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">` +
    `<g class="glaze" transform="translate(${GLAZE_SHIFT} ${GLAZE_SHIFT})" stroke="none">${icon.acc}</g>` +
    `${icon.ink}</svg></span>`;
  return holder.firstChild;
}

// Temporary preview: lets the owner try the icon styles on the live site.
export const ICON_STYLES = [
  ['glaze', 'Current'], ['line', 'A Line'], ['badge', 'B Blue'], ['soft', 'C Soft'], ['bold', 'D Bold'],
];
