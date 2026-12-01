const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Échappe une chaîne pour insertion dans du HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAP[c]);

/** Code-barres décoratif (style billet). */
export function barcode(seed = 'STADE', bars = 42) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  let out = '';
  for (let i = 0; i < bars; i++) {
    h = (h * 1103515245 + 12345) >>> 0;
    const w = 1 + (h % 3);
    out += `<i style="width:${w}px"></i>`;
  }
  return out;
}
