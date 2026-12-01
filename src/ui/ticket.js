import { CATEGORIES, zoneById, blockById } from '../data/zones.js';
import { CONFIG, formatPrice } from '../config.js';
import { esc } from './util.js';

/**
 * Billet de la place choisie, d'après le vrai billet du stade (papier jaune pâle à motifs,
 * talon détachable, textes français / arabe). Il « sort » quand on passe en vue du siège,
 * reste compact (coin bas gauche, au-dessus de la barre) et peut être réduit au talon.
 * C'est un APERÇU : le vrai billet est remis après confirmation de la réservation.
 */
export function initTicket({ stage, section, seatbar }) {
  const el = document.createElement('aside');
  el.className = 'tkt';
  el.id = 'seatTicket';
  el.hidden = true;
  el.setAttribute('aria-label', 'Aperçu du billet');
  section.appendChild(el);

  let min = false;
  try {
    min = sessionStorage.getItem('tkt-min') === '1';
  } catch {}
  let hideTimer = 0;
  let showTimer = 0;
  let current = null;

  const pad = (n) => String(n).padStart(2, '0');

  function html(sel) {
    const b = blockById.get(sel.block);
    const c = CATEGORIES[b.cat];
    const z = zoneById.get(b.zone);
    const lounge = !!sel.lounge;
    const level = lounge ? 'LOGE' : (stage.refs?.rowTier?.[sel.row] ?? 0) === 1 ? '02' : '01';
    const row = sel.row + 1;
    const seat = sel.seat + 1;
    const price = `${formatPrice(c.price)}${CONFIG.demoPrices ? '<small>prix indicatif</small>' : ''}`;
    return `
      <div class="tkt__paper">
        <div class="tkt__stub">
          <span class="tkt__lab">${lounge ? 'FAUTEUIL' : 'PLACE'}<i class="ar">المقعد</i></span>
          <b class="tkt__seat">${pad(seat)}</b>
          <span class="tkt__lab">${lounge ? 'LOGE VIP' : `RANG ${pad(row)}`}${lounge ? '' : '<i class="ar">الصف</i>'}</span>
          <span class="tkt__preview">APERÇU</span>
        </div>
        <div class="tkt__main">
          <div class="tkt__top">
            <div><small>CATÉGORIE <i class="ar">الفئة</i></small><b>${esc(c.label)}</b></div>
            <div><small>TRIBUNE <i class="ar">المدرج</i></small><b>${esc(z?.label || '')}</b></div>
          </div>
          <div class="tkt__mid">
            <div class="tkt__club">
              <img src="images/jsk-logo.png" alt="" width="40" height="40" />
              <b>JSK</b><span class="ar">ش. القبائل</span>
            </div>
            <div class="tkt__big">
              <small>${lounge ? 'LOGE VIP' : `BLOC ${esc(b.id)}`}</small>
              <b>${lounge ? `F${pad(seat)}` : `R${pad(row)} · P${pad(seat)}`}</b>
            </div>
          </div>
          <div class="tkt__line">
            <span><b>STADE</b> Stade Hocine Aït-Ahmed · Tizi Ouzou</span>
            <span class="ar">ملعب حسين آيت أحمد - تيزي وزو <b>الملعب</b></span>
          </div>
          <div class="tkt__bottom">
            <div><small>ZONE <i class="ar">المنطقة</i></small><b>BLOC ${esc(b.id)} - ${lounge ? 'LOGE' : `NIVEAU ${level}`}</b></div>
            <div><small>PORTE <i class="ar">البوابة</i></small><b>${esc(b.gate || z?.gate || '')}</b></div>
            <div class="tkt__price"><small>PRIX <i class="ar">السعر</i></small><b>${price}</b></div>
          </div>
        </div>
        <button type="button" class="tkt__toggle" aria-label="Réduire le billet" title="Réduire"></button>
      </div>
      <p class="tkt__note">Aperçu · le billet est remis après confirmation de la réservation</p>`;
  }

  /** Place le billet juste au-dessus de la barre du siège (elle change de hauteur sur mobile). */
  function place() {
    if (el.hidden) return;
    const r = section.getBoundingClientRect();
    const s = seatbar.hidden ? null : seatbar.getBoundingClientRect();
    const bottom = s ? r.bottom - s.top + 10 : 20;
    el.style.bottom = `${Math.max(12, bottom)}px`;
  }

  function apply() {
    el.classList.toggle('is-min', min);
    el.querySelector('.tkt__toggle')?.setAttribute('aria-label', min ? 'Afficher le billet' : 'Réduire le billet');
  }

  function show(sel, { delay = 0 } = {}) {
    if (!sel) return;
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    current = sel;
    const run = () => {
      el.innerHTML = html(sel);
      apply();
      const fresh = el.hidden;
      el.hidden = false;
      place();
      if (fresh) {
        el.classList.remove('is-out');
        void el.offsetWidth; // relance l'animation de sortie du billet
        el.classList.add('is-in');
      }
    };
    if (delay) showTimer = setTimeout(run, delay);
    else run();
  }

  function hide() {
    clearTimeout(showTimer);
    current = null;
    if (el.hidden) return;
    el.classList.remove('is-in');
    el.classList.add('is-out');
    hideTimer = setTimeout(() => {
      el.hidden = true;
      el.classList.remove('is-out');
    }, 320);
  }

  el.addEventListener('click', (e) => {
    // clic sur le bouton, ou sur le talon quand le billet est réduit
    if (!e.target.closest('.tkt__toggle') && !(min && e.target.closest('.tkt__stub'))) return;
    min = !min;
    try {
      sessionStorage.setItem('tkt-min', min ? '1' : '0');
    } catch {}
    apply();
  });
  // le glisser pour regarder autour ne doit pas partir du billet
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  window.addEventListener('resize', place);

  return { show, hide, update: (sel) => current && show(sel), place };
}
