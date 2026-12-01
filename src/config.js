/**
 * ─────────────────────────────────────────────────────────────
 *  STADE FOOD — Configuration
 *  Modifiez ce fichier pour mettre à jour les infos du site.
 * ─────────────────────────────────────────────────────────────
 */
export const CONFIG = {
  name: 'STADE FOOD',
  tagline: "L'expérience au cœur du football.",

  address: 'Stade Hocine Aït Ahmed, Tizi Ouzou, Algérie',
  mapsQuery: 'Stade Hocine Aït Ahmed, Tizi Ouzou, Algérie',

  /**
   * Numéro WhatsApp qui reçoit les réservations, au format international
   * SANS « + », sans espaces. Exemple : '213555123456'.
   * Tant qu'il est vide, WhatsApp s'ouvre et le client choisit le destinataire.
   */
  whatsapp: '',

  /** Numéro affiché sur le site (format lisible). Laisser vide pour le masquer. */
  phoneDisplay: '',

  /** Horaires d'ouverture des guichets. Exemple : [{ days: 'Jours de match', time: '10h00 – 18h00' }] */
  hours: [],

  /** Réseaux sociaux (URL complètes). Les entrées vides sont masquées. */
  social: {
    instagram: '',
    facebook: '',
    tiktok: '',
  },

  currency: 'DA',

  /** Nombre maximum de billets par réservation. */
  maxTickets: 10,

  /**
   * true = les prix des billets (src/data/zones.js) sont des EXEMPLES :
   * un badge « Prix indicatif » est affiché. Passez à false avec les vrais tarifs.
   */
  demoPrices: false,
};

export const hasWhatsApp = () => /^\d{8,15}$/.test(CONFIG.whatsapp);

export function formatPrice(value) {
  if (value == null || Number.isNaN(value)) return '— ' + CONFIG.currency;
  return new Intl.NumberFormat('fr-FR').format(value).replace(/ | /g, ' ') + ' ' + CONFIG.currency;
}
