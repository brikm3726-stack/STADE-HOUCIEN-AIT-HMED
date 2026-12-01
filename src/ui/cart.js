import gsap from 'gsap';
import { CONFIG, formatPrice, hasWhatsApp } from '../config.js';
import { CATEGORIES, blockById, zoneById } from '../data/zones.js';
import { esc } from './util.js';

const STORE_KEY = 'stadefood.tickets.v1';
const CUSTOMER_KEY = 'stadefood.customer.v1';

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage indisponible : le panier reste en mémoire */
  }
}

export const ticketKey = (t) => `${t.block}-${t.row}-${t.seat}`;

/** Infos d'affichage d'un billet { block, row, seat } (row/seat commencent à 1). */
export function ticketInfo(t) {
  const b = blockById.get(t.block);
  if (!b) return null;
  const z = zoneById.get(b.zone);
  const cat = CATEGORIES[b.cat];
  return { ...t, key: ticketKey(t), b, z, cat, price: cat.price };
}

/* ── Store ─────────────────────────────────────────────────────────────── */
class TicketStore {
  constructor() {
    this.items = new Map();
    const saved = readJSON(STORE_KEY, []);
    if (Array.isArray(saved)) {
      for (const t of saved) {
        if (t && blockById.has(t.block) && Number.isInteger(t.row) && Number.isInteger(t.seat)) {
          this.items.set(ticketKey(t), { block: t.block, row: t.row, seat: t.seat });
        }
      }
    }
    this.subs = new Set();
  }
  subscribe(fn) {
    this.subs.add(fn);
    fn(this);
    return () => this.subs.delete(fn);
  }
  emit(change) {
    writeJSON(STORE_KEY, [...this.items.values()]);
    for (const fn of this.subs) fn(this, change);
  }
  has(t) {
    return this.items.has(ticketKey(t));
  }
  add(t) {
    if (this.items.size >= CONFIG.maxTickets || this.has(t)) return false;
    this.items.set(ticketKey(t), { block: t.block, row: t.row, seat: t.seat });
    this.emit({ type: 'add', t });
    return true;
  }
  remove(key) {
    this.items.delete(key);
    this.emit({ type: 'remove', key });
  }
  clear() {
    this.items.clear();
    this.emit({ type: 'clear' });
  }
  get lines() {
    return [...this.items.values()].map(ticketInfo).filter(Boolean);
  }
  get count() {
    return this.items.size;
  }
  get total() {
    return this.lines.reduce((s, l) => s + (l.price || 0), 0);
  }
}

export const tickets = new TicketStore();

/* ── Animation « vol vers le panier » ─────────────────────────────────── */
export function flyToCart(sourceEl) {
  const target = document.getElementById('cartOpen');
  if (!sourceEl || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = sourceEl.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  if (!r.width || !t.width) return; // bouton du panier masqué : pas d'animation de vol
  const ghost = sourceEl.cloneNode(true);
  ghost.classList.add('fly-ghost');
  Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  document.body.appendChild(ghost);
  gsap.to(ghost, {
    x: t.left + t.width / 2 - (r.left + r.width / 2),
    y: t.top + t.height / 2 - (r.top + r.height / 2),
    scale: 0.08,
    opacity: 0.4,
    duration: 0.8,
    ease: 'power3.in',
    onComplete: () => ghost.remove(),
  });
}

/* ── Toast ─────────────────────────────────────────────────────────────── */
let toastTimer;
export function toast(html) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.innerHTML = html;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2800);
}

// rang 0 = fauteuil de la loge VIP
export const ticketLabel = (l) => (l.row === 0 ? `Loge VIP · Bloc ${l.block} · Fauteuil ${l.seat}` : `Bloc ${l.block} · Rang ${l.row} · Place ${l.seat}`);

/* ── Tiroir « Mes billets » ───────────────────────────────────────────── */
export function initCart() {
  const drawer = document.getElementById('drawer');
  const panel = drawer.querySelector('.drawer__panel');
  const list = document.getElementById('cartList');
  const empty = document.getElementById('cartEmpty');
  const totalEl = document.getElementById('cartTotal');
  const countEl = document.getElementById('cartCount');
  const btnNext = document.getElementById('drawerNext');
  const btnBack = document.getElementById('drawerBack');
  const form = document.getElementById('orderForm');
  const recap = document.getElementById('recap');
  const done = document.getElementById('orderDone');
  const steps = drawer.querySelectorAll('.steps-ind span');
  const panes = drawer.querySelectorAll('.pane');
  const openBtn = document.getElementById('cartOpen');
  let step = 'cart';
  let lastFocus = null;

  const saved = readJSON(CUSTOMER_KEY, {});
  for (const k of ['name', 'phone']) {
    if (typeof saved[k] === 'string' && form.elements[k]) form.elements[k].value = saved[k];
  }

  const renderList = () => {
    const lines = tickets.lines;
    empty.hidden = lines.length > 0;
    list.innerHTML = lines
      .map(
        (l) => `<li class="tline" style="--cat:${l.cat.color}">
        <div class="tline__info">
          <span class="tline__cat">${esc(l.cat.label)}</span>
          <strong>${esc(ticketLabel(l))}</strong>
          <span>${esc(l.z.label)} · Porte ${esc(l.b.gate)}</span>
        </div>
        <div class="tline__end">
          <b>${formatPrice(l.price)}</b>
          <button type="button" class="iconbtn iconbtn--sm" data-remove="${esc(l.key)}" aria-label="Retirer le billet ${esc(ticketLabel(l))}">
            <svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>
          </button>
        </div>
      </li>`
      )
      .join('');
  };

  const render = (store, change) => {
    totalEl.textContent = formatPrice(store.total);
    countEl.textContent = store.count;
    openBtn.classList.toggle('has-items', store.count > 0);
    if (change && change.type === 'add') {
      gsap.fromTo(openBtn, { scale: 1 }, { scale: 1.12, duration: 0.18, yoyo: true, repeat: 1, ease: 'power2.out' });
    }
    renderList();
    if (!store.count && (step === 'info' || step === 'recap')) go('cart');
    updateFooter();
  };

  const formData = () => {
    const fd = new FormData(form);
    return {
      name: String(fd.get('name') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      note: String(fd.get('note') || '').trim(),
    };
  };

  const buildMessage = (d) => {
    const sep = '━━━━━━━━━━━━━━━';
    const out = [
      `*DEMANDE DE RÉSERVATION — ${CONFIG.name}*`,
      sep,
      ...tickets.lines.map((l) => `🎟️ ${l.z.label} · ${ticketLabel(l)} · Porte ${l.b.gate}\n     ${l.cat.label} — ${formatPrice(l.price)}`),
      sep,
      `*${tickets.count} billet${tickets.count > 1 ? 's' : ''} — TOTAL : ${formatPrice(tickets.total)}*`,
      '',
      `👤 Nom : ${d.name}`,
      `📞 Téléphone : ${d.phone}`,
    ];
    if (d.note) out.push(`📝 Note : ${d.note}`);
    out.push('', 'Envoyé depuis le site STADE FOOD');
    return out.join('\n');
  };

  const waLink = (text) => {
    const base = hasWhatsApp() ? `https://wa.me/${CONFIG.whatsapp}` : 'https://wa.me/';
    return `${base}?text=${encodeURIComponent(text)}`;
  };

  const renderRecap = () => {
    const d = formData();
    recap.innerHTML = `
      <div class="recap">
        <div class="recap__head"><span>Récapitulatif</span><b>${tickets.count} billet${tickets.count > 1 ? 's' : ''}</b></div>
        <ul class="recap__lines">${tickets.lines
          .map((l) => `<li><span>${esc(l.z.label)} · ${esc(ticketLabel(l))}</span><b>${formatPrice(l.price)}</b></li>`)
          .join('')}</ul>
        <div class="recap__total"><span>Total</span><b>${formatPrice(tickets.total)}</b></div>
        ${CONFIG.demoPrices ? '<p class="recap__hint">Prix indicatifs : le tarif définitif vous sera confirmé sur WhatsApp.</p>' : ''}
        <dl class="recap__who">
          <div><dt>Nom</dt><dd>${esc(d.name)}</dd></div>
          <div><dt>Téléphone</dt><dd>${esc(d.phone)}</dd></div>
          ${d.note ? `<div><dt>Note</dt><dd>${esc(d.note)}</dd></div>` : ''}
        </dl>
      </div>
      <p class="recap__wa">En validant, WhatsApp s’ouvre avec votre demande de réservation pré-remplie : il ne reste qu’à appuyer sur « Envoyer ».</p>`;
  };

  const WA_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" class="wa-ico"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.8-1.1-4.6-4-4.8-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.7 1.2 1.6 2 1.1 1 2 1.3 2.3 1.4.3.2.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.7-.1 1.2Z"/></svg>`;

  const updateFooter = () => {
    const isEmpty = tickets.count === 0;
    btnBack.hidden = step === 'cart' || step === 'done';
    btnNext.classList.toggle('btn--wa', step === 'recap');
    if (step === 'cart') {
      btnNext.textContent = 'Continuer';
      btnNext.disabled = isEmpty;
    } else if (step === 'info') {
      btnNext.textContent = 'Voir le récapitulatif';
      btnNext.disabled = isEmpty;
    } else if (step === 'recap') {
      btnNext.innerHTML = `${WA_ICON}<span>Réserver sur WhatsApp</span>`;
      btnNext.disabled = isEmpty;
    } else {
      btnNext.textContent = 'Nouvelle réservation';
      btnNext.disabled = false;
    }
  };

  const go = (s) => {
    step = s;
    const order = ['cart', 'info', 'recap', 'done'];
    const idx = order.indexOf(s);
    panes.forEach((p) => {
      const on = p.dataset.pane === s;
      p.hidden = !on;
      if (on) gsap.fromTo(p, { opacity: 0, x: 18 }, { opacity: 1, x: 0, duration: 0.35, ease: 'power2.out' });
    });
    steps.forEach((el, i) => {
      el.classList.toggle('is-on', i === Math.min(idx, 2));
      el.classList.toggle('is-done', i < idx);
    });
    if (s === 'recap') renderRecap();
    updateFooter();
    drawer.querySelector('.drawer__body').scrollTop = 0;
  };

  btnNext.addEventListener('click', () => {
    if (step === 'cart') go('info');
    else if (step === 'info') {
      if (!form.reportValidity()) return;
      const d = formData();
      writeJSON(CUSTOMER_KEY, { name: d.name, phone: d.phone });
      go('recap');
    } else if (step === 'recap') {
      const url = waLink(buildMessage(formData()));
      done.querySelector('[data-wa-retry]').href = url;
      window.open(url, '_blank', 'noopener');
      go('done');
    } else {
      tickets.clear();
      go('cart');
    }
  });
  btnBack.addEventListener('click', () => {
    if (step === 'info') go('cart');
    else if (step === 'recap') go('info');
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    btnNext.click();
  });

  const open = () => {
    lastFocus = document.activeElement;
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('no-scroll');
    if (step === 'done') go('cart');
    setTimeout(() => panel.querySelector('button, [href], input')?.focus(), 350);
  };
  const close = () => {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('no-scroll');
    lastFocus?.focus?.();
  };
  openBtn.addEventListener('click', open);
  drawer.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (!drawer.classList.contains('is-open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const f = [...panel.querySelectorAll('button:not([disabled]), [href], input, textarea')].filter((el) => el.offsetParent);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener('click', (e) => {
    const rem = e.target.closest('[data-remove]');
    if (rem) {
      const li = rem.closest('li');
      const key = rem.dataset.remove;
      if (li) gsap.to(li, { opacity: 0, x: 40, duration: 0.25, onComplete: () => tickets.remove(key) });
      else tickets.remove(key);
    }
    if (e.target.closest('[data-open-cart]')) open();
  });

  tickets.subscribe(render);
  go('cart');
  return { open, close };
}
