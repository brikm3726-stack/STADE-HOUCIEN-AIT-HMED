import { ZONES, CATEGORIES, zoneById, blockById } from '../data/zones.js';
import { CONFIG, formatPrice } from '../config.js';
import { tickets, toast } from './cart.js';
import { esc } from './util.js';
import { initTicket } from './ticket.js';

const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const TICKET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4Z"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>';
const ICON = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
/** Vues caméra disponibles (icône + libellé en infobulle). */
const VIEWS = [
  { id: 'overview', label: 'Stade vu du ciel', icon: ICON('<rect x="3" y="6" width="18" height="12" rx="5"/><rect x="7.5" y="9.5" width="9" height="5" rx="1"/>') },
  { id: 'complex', label: 'Vue aérienne avec les rues', icon: ICON('<path d="M3 20h18M5 20V9l4-3 4 3v11M13 20v-7h6v7"/>') },
  { id: 'drone', label: 'Vue drone', icon: ICON('<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><rect x="9" y="9" width="6" height="6" rx="1.5"/>') },
  { id: 'exterior', label: 'Vue extérieure', icon: ICON('<path d="M3 20h18M4 20v-8h16v8M7 12V8h10v4M10 20v-4h4v4"/>') },
  { id: 'stands', label: 'Vue des tribunes', icon: ICON('<path d="M4 20h16M4 16h12M4 12h8M4 8h4"/>') },
  { id: 'field', label: 'Vue depuis le terrain', icon: ICON('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M12 5v14"/><circle cx="12" cy="12" r="2.5"/>') },
  { id: 'pano', label: 'Panoramique 360°', icon: ICON('<ellipse cx="12" cy="12" rx="9" ry="4"/><path d="M12 3v3M12 18v3M17 9l2-2"/>') },
  { id: 'vip', label: 'Expérience VIP (au scroll)', icon: ICON('<path d="M6 19v-2M18 19v-2M5 17h14M6 13V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6"/><path d="M4 11h2v4H4zM18 11h2v4h-2zM6 13h12v4H6z"/>') },
];
const NEAR_VIEWS = new Set(['stands', 'field', 'pano']);
const TIER_LABEL = ['Tribune basse', 'Tribune haute'];
const VIP_ID = [...blockById.values()].find((b) => b.cat === 'vip')?.id;
const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

/**
 * Billetterie immersive :
 * vue aérienne → survol d'un bloc → clic : la caméra plonge sur un siège du bloc →
 * clic sur n'importe quel autre siège : la caméra s'y déplace directement.
 * Deux petits boutons seulement : « Vue du siège » et « Acheter un ticket ».
 */
export function initArena({ stage, section }) {
  const bar = document.getElementById('zoneBar');
  const tip = document.getElementById('zoneTip');
  const seatbar = document.getElementById('seatbar');
  const legend = document.getElementById('legend');
  const viewsEl = document.getElementById('views');
  // billet de la place : sort en vue du siège, sans cacher la vue
  const ticket = initTicket({ stage, section, seatbar });
  let view = 'overview';

  /* Vues caméra ------------------------------------------------------------------ */
  // barre des vues retirée du site : le code reste inactif si l'élément n'existe pas
  if (viewsEl) viewsEl.innerHTML = VIEWS.map(
    (v) => `<button type="button" class="vbtn" data-view="${v.id}" aria-pressed="${v.id === 'overview'}" aria-label="${v.label}" data-tip="${v.label}">${v.icon}</button>`
  ).join('');
  viewsEl?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) setView(b.dataset.view);
  });
  function setView(id) {
    // l'expérience VIP a son propre parcours (piloté par le scroll)
    if (id === 'vip') {
      document.dispatchEvent(new CustomEvent('vip:enter'));
      return;
    }
    if (!active) enable(true);
    if (mode !== 'overview') closeAll({ fly: false });
    view = id;
    viewsEl?.querySelectorAll('.vbtn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === id)));
    const shot = stage.shot(id);
    stage.flyTo(shot, { duration: id === 'pano' ? 3.2 : 2.6, lift: NEAR_VIEWS.has(id) ? 8 : 30 });
  }
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

  let active = false;
  let mode = 'overview'; // overview | zone | pick (bloc affiché) | block (siège choisi) | seat
  let zoneId = null;
  let sel = null; // { block, row, seat } indices à partir de 0
  let lookHint = false;
  let picking = null; // bloc affiché (mode pick)
  let seatAz0 = 0;

  /* Légende ------------------------------------------------------------------ */
  legend.innerHTML =
    Object.values(CATEGORIES)
      .map((c) => `<li style="--cat:${c.color}"><i></i><span>${esc(c.label)}</span><b>${formatPrice(c.price)}</b></li>`)
      .join('') + (CONFIG.demoPrices ? '<li class="legend__demo">Prix indicatifs (exemple)</li>' : '');

  /* Barre des tribunes ---------------------------------------------------------- */
  bar.innerHTML = ZONES.filter((z) => z.range)
    .map((z) => `<button type="button" class="zbtn" data-zone="${z.id}" aria-pressed="false"><span class="zbtn__dot"></span>${esc(z.label)}</button>`)
    .join('');
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.zbtn');
    if (!b) return;
    if (b.dataset.zone === zoneId && mode === 'zone') closeAll();
    else openZone(b.dataset.zone);
  });

  /* Infobulle -------------------------------------------------------------------- */
  let tipKey = null;
  const showTip = (key, html, x, y) => {
    if (key !== tipKey) {
      tipKey = key;
      if (key) tip.innerHTML = html;
      tip.classList.toggle('is-on', !!key);
    }
    if (key) tip.style.transform = `translate3d(${x + 18}px, ${y + 18}px, 0)`;
  };

  const hoverBlock = (t, x, y) => {
    stage.setHover(t);
    section.classList.toggle('is-pointing', !!t);
    bar.querySelectorAll('.zbtn').forEach((b) => b.classList.toggle('is-hot', !!t && b.dataset.zone === t.zone));
    // loge VIP : les vitres s'ouvrent (stage), on peut viser un fauteuil directement
    const chair = t?.vip && x != null ? stage.pickLoungeChair(x, y) : null;
    stage.setLoungeHover(chair ? chair.i : null);
    if (t?.vip) {
      const c = CATEGORIES.vip;
      showTip(
        chair ? `chair:${chair.i}` : 'vip',
        chair
          ? `<b>Loge VIP · Fauteuil ${chair.i + 1}</b><span>Cuir bleu nuit · cliquez pour afficher la loge</span><em style="--cat:${c.color}">${formatPrice(c.price)} ${ARROW}</em>`
          : `<b>Loge VIP</b><span>14 fauteuils · Tribune d’honneur · cliquez pour l’afficher</span><em style="--cat:${c.color}">${formatPrice(c.price)} ${ARROW}</em>`,
        x,
        y
      );
    } else if (t?.block) {
      const b = blockById.get(t.block);
      const c = CATEGORIES[b.cat];
      const lvl = t.tier != null ? ` · ${TIER_LABEL[t.tier]}` : '';
      showTip(
        `${t.block}:${t.tier}`,
        `<b>Bloc ${esc(b.id)}</b><span>${esc(zoneById.get(b.zone).label)}${lvl} · ${esc(c.label)}</span><em style="--cat:${c.color}">${formatPrice(c.price)} ${ARROW}</em>`,
        x,
        y
      );
    } else showTip(null);
  };

  const hoverSeat = (t, x, y) => {
    stage.setSeatHover(t);
    section.classList.toggle('is-pointing', !!t);
    if (t) {
      const free = stage.isFree(t.block, t.row, t.seat);
      showTip(`${t.block}-${t.row}-${t.seat}`, `<b>${esc(t.block)} · Rang ${t.row + 1} · Place ${t.seat + 1}</b>${free ? '' : '<span>Place occupée</span>'}`, x, y);
    }
    else showTip(null);
  };

  const hoverChair = (c, x, y) => {
    stage.setLoungeHover(c ? c.i : null);
    if (!c) return;
    section.classList.add('is-pointing');
    const cat = CATEGORIES.vip;
    showTip(`chair:${c.i}`, `<b>Loge VIP · Fauteuil ${c.i + 1}</b><span>${esc(cat.label)} · ${formatPrice(cat.price)}</span>`, x, y);
  };

  const isUI = (el) => !!el.closest('button, a, input, .seatbar, .zonebar, .legend, .tkt');

  /* Pointeur : survol, glisser pour tourner, clic ---------------------------------- */
  let down = null;
  const pointers = new Map();
  let pinch = 0;
  const zoomRange = () => (mode === 'block' ? [1.8, 14] : mode === 'pick' ? [10, 160] : NEAR_VIEWS.has(view) && mode === 'overview' ? [0.5, 90] : [40, 900]);
  // Molette : zoom (la page ne défile plus, le stade occupe tout l'écran)
  section.addEventListener(
    'wheel',
    (e) => {
      if (!active) return;
      e.preventDefault();
      if (mode === 'seat') stage.zoomFov(Math.exp(e.deltaY * 0.0012));
      else stage.zoom(Math.exp(e.deltaY * 0.0012), ...zoomRange());
    },
    { passive: false }
  );
  let lastPick = 0;
  section.addEventListener('pointerdown', (e) => {
    if (!active || isUI(e.target)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      down = null;
      return;
    }
    down = { x: e.clientX, y: e.clientY, last: e.clientX, lastY: e.clientY, moved: 0, id: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!active) return;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) {
        if (mode === 'seat') stage.zoomFov(pinch / d);
        else stage.zoom(pinch / d, ...zoomRange());
      }
      pinch = d;
      return;
    }
    if (down && e.pointerId === down.id) {
      const dx = e.clientX - down.last;
      const dy = e.clientY - down.lastY;
      down.last = e.clientX;
      down.lastY = e.clientY;
      down.moved += Math.abs(dx) + Math.abs(dy);
      if (down.moved > 6 && mode === 'seat') {
        // depuis le siège : on tourne le regard (tout le terrain, à 360°)
        const k = stage.fovK || 1;
        stage.rotate(dx * 0.0032 * k);
        // on garde le terrain dans le champ : ±100° autour de l'axe du siège
        const d = Math.atan2(Math.sin(stage.cur.az - seatAz0), Math.cos(stage.cur.az - seatAz0));
        const lim = 1.75;
        if (Math.abs(d) > lim) stage.cur.az -= d - Math.sign(d) * lim;
        stage.tilt(-dy * 0.003 * k, -0.45, 1.05);
        section.classList.add('is-dragging');
      } else if (down.moved > 6) {
        if (mode === 'overview' || mode === 'zone') hoverBlock(null);
        const close = mode === 'block' || mode === 'pick';
        stage.rotate(-dx * (close ? 0.006 : 0.0045));
        const near = NEAR_VIEWS.has(view) && mode === 'overview';
        stage.tilt(near ? -dy * 0.003 : dy * 0.004, close ? 0.05 : near ? -0.5 : 0.24, close ? 1.3 : near ? 0.9 : 1.45);
        section.classList.add('is-dragging');
      }
    }
    if (!fine || (down && down.moved > 6)) return;
    const now = performance.now();
    if (now - lastPick < 40) return;
    lastPick = now;
    const over = section.contains(e.target) && !isUI(e.target);
    if (mode === 'overview' || mode === 'zone') hoverBlock(over ? stage.pick(e.clientX, e.clientY) : null, e.clientX, e.clientY);
    else if (mode === 'block' || mode === 'pick') {
      const s = over ? stage.pickSeat(e.clientX, e.clientY, zoneId) : null;
      const c = over ? stage.pickLoungeChair(e.clientX, e.clientY) : null;
      if (c && (!s || c.d < s.d)) {
        hoverSeat(null);
        hoverChair(c, e.clientX, e.clientY);
      } else {
        hoverChair(null);
        hoverSeat(s, e.clientX, e.clientY);
      }
    }
  });
  const endDrag = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (!down || e.pointerId !== down.id) return;
    const click = down.moved < 6 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8;
    down = null;
    section.classList.remove('is-dragging');
    if (!click || e.type !== 'pointerup') return;
    if (mode === 'overview' || mode === 'zone') {
      const t = stage.pick(e.clientX, e.clientY);
      // d'abord le bloc (ou la loge) s'affiche ; le zoom vient au clic sur un siège
      if (t?.vip) showLounge();
      else if (t?.block) openBlock(t.block, t.tier || 0);
    } else if (mode === 'block' || mode === 'pick') {
      const t = stage.pickSeat(e.clientX, e.clientY);
      const c = stage.pickLoungeChair(e.clientX, e.clientY);
      if (c && (!t || c.d < t.d)) selectLounge(c.i);
      else if (t) selectSeat(t);
    }
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  /* Petite barre du siège -------------------------------------------------------------- */
  function renderSeatbar() {
    if (!sel) return;
    const b = blockById.get(sel.block);
    const c = CATEGORIES[b.cat];
    const t = { block: sel.block, row: sel.row + 1, seat: sel.seat + 1 };
    const inCart = tickets.has(t);
    const first =
      mode === 'seat'
        ? `<button type="button" class="sbtn" data-act="back">${BACK}<span>Retour au siège</span></button>`
        : `<button type="button" class="sbtn" data-act="view">${EYE}<span>Vue du siège</span></button>`;
    seatbar.style.setProperty('--cat', c.color);
    seatbar.innerHTML = `
      <button type="button" class="sbtn sbtn--icon" data-act="close" aria-label="Retour au stade">${CLOSE}</button>
      <span class="seatbar__info" title="${esc(c.label)}"><i></i>${sel.lounge ? `Loge VIP · Fauteuil ${t.seat}` : `${esc(b.id)} · R${t.row} · P${t.seat}`}</span>
      ${first}
      <button type="button" class="sbtn sbtn--buy${inCart ? ' is-in' : ''}" data-act="buy">${TICKET}<span>${
        inCart ? 'Dans mes billets ✓' : `Acheter un ticket · ${formatPrice(c.price)}`
      }</span></button>`;
    seatbar.hidden = false;
    if (mode === 'seat') ticket.update(sel);
    ticket.place();
  }

  seatbar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') closeAll();
    else if (act === 'view') seatView();
    else if (act === 'back') backToSeat();
    else if (act === 'buy') buy();
  });

  function buy() {
    if (!sel) return;
    const t = { block: sel.block, row: sel.row + 1, seat: sel.seat + 1 };
    if (!tickets.has(t) && !tickets.add(t)) {
      toast(`<span>Maximum ${CONFIG.maxTickets} billets par réservation</span>`);
      return;
    }
    document.getElementById('cartOpen').click();
  }
  tickets.subscribe(() => renderSeatbar());

  /* Navigation ------------------------------------------------------------------------ */
  const updateState = () => {
    bar.querySelectorAll('.zbtn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.zone === zoneId)));
    section.dataset.mode = mode;
    if (mode === 'overview' || mode === 'zone') seatbar.hidden = true;
  };

  const ensureActive = () => {
    if (!active) enable(true);
  };

  function openZone(id) {
    if (!zoneById.get(id)) return;
    ensureActive();
    zoneId = id;
    sel = null;
    picking = null;
    mode = 'zone';
    hoverBlock(null);
    stage.setBlock(null);
    stage.clearSeat();
    stage.setFocusZone(id);
    stage.flyTo(stage.shot('zone', id), { duration: 1.3, lift: 14 });
    updateState();
  }

  function openBlock(id, tier = 0) {
    if (!blockById.get(id)) return;
    ensureActive();
    showPick({ block: id, tier }, stage.shot('blockview', id, tier));
  }

  /** La loge VIP entière s'affiche (vitres fermées) ; on choisit ensuite un fauteuil. */
  function showLounge() {
    if (!VIP_ID) return;
    ensureActive();
    showPick({ block: VIP_ID, lounge: true }, stage.shot('loungeview'));
  }

  /** Mode « bloc affiché » : caméra sur le bloc, aucun siège choisi, petit bandeau d'aide. */
  function showPick(target, shot) {
    const b = blockById.get(target.block);
    if (!b || !shot) return;
    zoneId = b.zone;
    sel = null;
    picking = target;
    mode = 'pick';
    hoverBlock(null);
    stage.clearSeat();
    stage.setFocusZone(b.zone);
    stage.setBlock(target.block);
    stage.flyTo(shot, { duration: 1.1, lift: 6, ease: 'power2.inOut' });
    renderPickbar();
    updateState();
  }

  function renderPickbar() {
    if (!picking) return;
    const b = blockById.get(picking.block);
    const c = CATEGORIES[b.cat];
    const what = picking.lounge ? 'Loge VIP · 14 fauteuils' : `Bloc ${esc(b.id)} · ${TIER_LABEL[picking.tier || 0]}`;
    seatbar.style.setProperty('--cat', c.color);
    seatbar.innerHTML = `
      <button type="button" class="sbtn sbtn--icon" data-act="close" aria-label="Retour au stade">${CLOSE}</button>
      <span class="seatbar__info" title="${esc(c.label)}"><i></i>${what}</span>
      <span class="seatbar__hint">${picking.lounge ? 'Choisissez un fauteuil' : 'Choisissez votre siège'} · ${formatPrice(c.price)}</span>`;
    seatbar.hidden = false;
  }

  /** Sélectionne un siège et y déplace la caméra. */
  function selectSeat(target, { dive = false } = {}) {
    let t = { ...target };
    const b = blockById.get(t.block);
    if (!b) return;
    const n = stage.rowLength(t.block, t.row);
    if (!n) return;
    t.seat = Math.min(Math.max(0, t.seat), n - 1);
    if (!stage.isFree(t.block, t.row, t.seat)) {
      const free = stage.nearestFree(t.block, t.row, t.seat);
      if (!free) return;
      t = free;
    }
    const far = !sel || sel.block !== t.block;
    picking = null;
    zoneId = b.zone;
    sel = t;
    mode = 'block';
    ticket.hide();
    hoverBlock(null);
    hoverSeat(null);
    stage.setFocusZone(b.zone);
    stage.setBlock(t.block);
    stage.setSeat(t.block, t.row, t.seat);
    stage.flyTo(
      stage.shot('seatclose'),
      dive ? { duration: 1.25, lift: 10, ease: 'power2.inOut' } : { duration: far ? 1 : 0.55, lift: far ? 1.5 : 0.3, ease: 'power2.inOut' }
    );
    renderSeatbar();
    updateState();
  }

  /** Choisit directement un fauteuil de la loge VIP (vitres ouvertes, caméra sur le fauteuil). */
  function selectLounge(i, { dive = false } = {}) {
    if (!VIP_ID || i == null) return;
    ensureActive();
    const far = !sel || !sel.lounge;
    picking = null;
    zoneId = blockById.get(VIP_ID).zone;
    sel = { block: VIP_ID, row: -1, seat: Math.min(13, Math.max(0, i)), lounge: true };
    mode = 'block';
    ticket.hide();
    stage.setFocusZone(zoneId);
    stage.setBlock(VIP_ID);
    const dur = dive ? 1.25 : far ? 1 : 0.55;
    // la paire de vitres s'ouvre quand la caméra arrive devant le fauteuil
    stage.setLoungeSeat(sel.seat, { openDelay: dur * 0.9 });
    stage.setLoungeHover(null);
    hoverBlock(null);
    hoverSeat(null);
    stage.flyTo(
      stage.shot('seatclose'),
      { duration: dur, lift: dive ? 4 : far ? 0.5 : 0.1, ease: 'power2.inOut' }
    );
    renderSeatbar();
    updateState();
  }

  function seatView() {
    if (!sel) return;
    mode = 'seat';
    hoverSeat(null);
    stage.setCrowdHide(stage.seatInfo()?.pos || null);
    const shot = stage.shot('seat');
    seatAz0 = shot?.az || 0;
    stage.flyTo(shot, { duration: 0.95, lift: 0, ease: 'power2.inOut' });
    // le billet sort quand la caméra arrive à la place
    ticket.show(sel, { delay: 700 });
    if (!lookHint) {
      lookHint = true;
      toast(`<span>${fine ? 'Glissez la souris' : 'Glissez le doigt'} pour regarder tout le terrain · ${fine ? 'molette' : 'pincez'} pour zoomer</span>`);
    }
    renderSeatbar();
    updateState();
  }

  function backToSeat() {
    if (!sel) return;
    mode = 'block';
    ticket.hide();
    stage.setCrowdHide(null);
    stage.setFovK(1);
    stage.flyTo(stage.shot('seatclose'), { duration: 0.9, lift: 0, ease: 'power2.inOut' });
    renderSeatbar();
    updateState();
  }

  function closeAll({ fly = true } = {}) {
    stage.setCrowdHide(null);
    stage.setFovK(1);
    zoneId = null;
    sel = null;
    picking = null;
    mode = 'overview';
    ticket.hide();
    hoverSeat(null);
    stage.setBlock(null);
    stage.clearSeat();
    stage.setFocusZone(null);
    stage.frameShift(0, 0);
    seatbar.hidden = true;
    if (fly) stage.flyTo(stage.shot(view === 'overview' || NEAR_VIEWS.has(view) ? 'overview' : view), { duration: 1.4, lift: 14 });
    if (fly && NEAR_VIEWS.has(view)) {
      view = 'overview';
      viewsEl?.querySelectorAll('.vbtn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === 'overview')));
    }
    updateState();
  }

  /* Clavier : flèches = place / rang, Échap = retour ----------------------------------- */
  document.addEventListener('keydown', (e) => {
    if (!active || document.documentElement.classList.contains('no-scroll')) return;
    if (e.key === 'Escape') {
      if (mode === 'seat') backToSeat();
      else if (mode !== 'overview') closeAll();
      return;
    }
    if (mode !== 'block' || !sel) return;
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (sel.lounge) {
      if (d[1]) selectLounge(sel.seat + d[1]);
      return;
    }
    const row = Math.min(stage.rowCount - 1, Math.max(0, sel.row + d[0]));
    selectSeat({ block: sel.block, row, seat: sel.seat + d[1] });
  });

  /* Activation par le scroll ---------------------------------------------------------- */
  function enable(skipFly = false) {
    if (active) return;
    active = true;
    document.body.classList.add('is-arena');
    if (!skipFly && mode === 'overview') stage.flyTo(stage.shot('overview'), { duration: 2.6, lift: 30 });
  }
  function disable() {
    if (!active) return;
    active = false;
    document.body.classList.remove('is-arena');
    hoverBlock(null);
    if (mode !== 'overview') closeAll({ fly: false });
  }

  /** Retour à la vue du ciel */
  function reset() {
    view = 'overview';
    viewsEl?.querySelectorAll('.vbtn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === 'overview')));
    closeAll();
  }

  return { enable, disable, openZone, openBlock, reset, isActive: () => active };
}
