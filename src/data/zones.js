/**
 * ─────────────────────────────────────────────────────────────
 *  BILLETTERIE — tribunes, blocs et catégories de places
 * ─────────────────────────────────────────────────────────────
 *  ⚠️ Les prix ci-dessous sont des EXEMPLES. Remplacez-les par les vrais
 *     tarifs puis passez `demoPrices: false` dans src/config.js.
 *
 *  `range` = secteur angulaire de la tribune en degrés
 *  (0° = virage Est, 90° = tribune Sud, 180° = virage Ouest, 270° = Nord).
 *  Chaque tribune est découpée en blocs de taille égale, dans l'ordre de `blocks`.
 */

export const CATEGORIES = {
  vip: { label: 'Loge VIP', short: 'VIP', color: '#f5c451', price: 5000 },
  honneur: { label: 'Tribune d’honneur', short: 'Honneur', color: '#2ee88a', price: 2000 },
  laterale: { label: 'Tribune latérale', short: 'Latérale', color: '#4cc9f0', price: 1000 },
  virage: { label: 'Virage', short: 'Virage', color: '#b197fc', price: 500 },
};

export const ZONES = [
  {
    id: 'nord',
    label: 'Tribune Nord',
    stand: 'Tribune d’honneur · Loges VIP',
    gate: '1',
    prefix: 'N',
    range: [217, 323],
    blocks: ['laterale', 'honneur', 'vip', 'honneur', 'laterale'],
    desc: 'La tribune d’honneur, face aux caméras, avec les loges VIP vitrées au centre.',
  },
  {
    id: 'sud',
    label: 'Tribune Sud',
    stand: 'Tribune principale',
    gate: '2',
    prefix: 'S',
    range: [37, 143],
    blocks: ['laterale', 'honneur', 'honneur', 'honneur', 'laterale'],
    desc: 'Grande tribune latérale, vue complète sur le terrain dans l’axe de la ligne médiane.',
  },
  {
    id: 'est',
    label: 'Virage Est',
    stand: 'Virage',
    gate: '3',
    prefix: 'E',
    range: [-37, 37],
    blocks: ['virage', 'virage', 'virage'],
    desc: 'Derrière le but, au cœur de l’ambiance des supporters.',
  },
  {
    id: 'ouest',
    label: 'Virage Ouest',
    stand: 'Virage',
    gate: '4',
    prefix: 'O',
    range: [143, 217],
    blocks: ['virage', 'virage', 'virage'],
    desc: 'Derrière le but, sous l’écran géant.',
  },
  {
    id: 'contact',
    label: 'Contact',
    stand: 'Porte principale',
    kind: 'contact',
    desc: 'Adresse, itinéraire et réservation directe sur WhatsApp.',
  },
];

/** Blocs calculés à partir des tribunes. */
export const BLOCKS = ZONES.filter((z) => z.range).flatMap((z) => {
  const [a0, a1] = z.range;
  const w = (a1 - a0) / z.blocks.length;
  return z.blocks.map((cat, i) => ({
    id: `${z.prefix}${i + 1}`,
    zone: z.id,
    cat,
    gate: z.gate,
    range: [a0 + i * w, a0 + (i + 1) * w],
  }));
});

export const zoneById = new Map(ZONES.map((z) => [z.id, z]));
export const blockById = new Map(BLOCKS.map((b) => [b.id, b]));
export const blocksOfZone = (zoneId) => BLOCKS.filter((b) => b.zone === zoneId);
