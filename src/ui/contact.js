import { CONFIG, hasWhatsApp } from '../config.js';
import { esc } from './util.js';

export const mapsLink = () => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(CONFIG.mapsQuery)}`;
export const mapsEmbed = () => `https://www.google.com/maps?q=${encodeURIComponent(CONFIG.mapsQuery)}&output=embed`;

export function waContactLink(text = `Bonjour ${CONFIG.name} !`) {
  const base = hasWhatsApp() ? `https://wa.me/${CONFIG.whatsapp}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

/** Remplit la section Contact et le pied de page depuis CONFIG. */
export function initContact() {
  document.querySelectorAll('[data-bind="address"]').forEach((el) => (el.textContent = CONFIG.address));
  document.querySelectorAll('[data-bind="maps"]').forEach((el) => (el.href = mapsLink()));
  document.querySelectorAll('[data-bind="wa"]').forEach((el) => (el.href = waContactLink()));

  const hours = document.getElementById('hoursList');
  if (hours) {
    hours.innerHTML = CONFIG.hours.length
      ? CONFIG.hours.map((h) => `<li><span>${esc(h.days)}</span><b>${esc(h.time)}</b></li>`).join('')
      : '<li><span>Horaires bientôt communiqués</span></li>';
  }

  const phoneRow = document.getElementById('phoneRow');
  if (phoneRow) {
    if (CONFIG.phoneDisplay) {
      const a = phoneRow.querySelector('a');
      a.textContent = CONFIG.phoneDisplay;
      a.href = `tel:${CONFIG.phoneDisplay.replace(/\s/g, '')}`;
    } else phoneRow.hidden = true;
  }

  const waRow = document.getElementById('waRow');
  if (waRow) {
    waRow.querySelector('dd').textContent = hasWhatsApp()
      ? `+${CONFIG.whatsapp.replace(/^(\d{3})(\d{3})(\d{2})(\d{2})(\d+)$/, '$1 $2 $3 $4 $5')}`
      : 'Réservation directe depuis le site';
  }

  const social = document.getElementById('social');
  if (social) {
    const names = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };
    const links = Object.entries(CONFIG.social).filter(([, url]) => /^https?:\/\//.test(url));
    social.innerHTML = links.map(([k, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${names[k] || esc(k)}</a>`).join('');
    social.hidden = !links.length;
  }

  document.querySelectorAll('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
}

/** Panneau Contact : s'ouvre depuis la navigation (#contact), sans quitter le stade. */
export function initContactPanel() {
  const panel = document.getElementById('contactPanel');
  if (!panel) return;
  let last = null;
  const open = () => {
    last = document.activeElement;
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('no-scroll');
    const frame = document.getElementById('mapFrame');
    if (frame && !frame.src) frame.src = mapsEmbed();
    setTimeout(() => panel.querySelector('[data-close].iconbtn')?.focus(), 350);
  };
  const close = () => {
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('no-scroll');
    last?.focus?.();
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href="#contact"]');
    if (a) {
      e.preventDefault();
      open();
    }
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('is-open')) close();
  });
  if (location.hash === '#contact') open();
}
