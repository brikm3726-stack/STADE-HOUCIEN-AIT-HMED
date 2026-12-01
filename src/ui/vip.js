import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { BLOCKS, CATEGORIES } from '../data/zones.js';
import { CONFIG, formatPrice } from '../config.js';

gsap.registerPlugin(ScrollTrigger);

/** Étapes du parcours (bornes en avancement 0 → 1 du scroll). */
const STEPS = [
  { from: 0, to: 0.28, kicker: '01 · Approche', title: 'La loge VIP', text: 'Au centre de la tribune d’honneur, face au terrain.' },
  { from: 0.28, to: 0.64, kicker: '02 · Ouverture', title: 'Les baies vitrées s’ouvrent', text: 'Six panneaux de verre coulissent dans leurs logements.' },
  { from: 0.64, to: 0.86, kicker: '03 · Intérieur', title: 'Bienvenue dans la loge', text: 'Éclairage LED chaleureux, vue directe sur la pelouse.' },
  { from: 0.86, to: 1.01, kicker: '04 · Fauteuils', title: 'Cuir bleu nuit', text: 'Accoudoirs rembourrés, porte-gobelets, finitions chromées.' },
];

/**
 * Expérience VIP : le défilement de la page pilote la caméra et l'ouverture des vitres.
 * Le reste du site (stade plein écran, billetterie) est mis en pause pendant le parcours,
 * puis retrouvé tel quel à la sortie.
 */
export function initVip({ stage, arena, webgl, reduced }) {
  const sec = document.getElementById('vip');
  const hud = document.getElementById('vipHud');
  const stepsEl = document.getElementById('vipSteps');
  const bar = document.getElementById('vipProgress');
  const hint = document.getElementById('vipHint');
  const cta = document.getElementById('vipCta');
  const vipBlock = BLOCKS.find((b) => b.cat === 'vip');
  const cat = CATEGORIES.vip;
  document.getElementById('vipPrice').innerHTML = `${cat.label} · <b>${formatPrice(cat.price)}</b>${CONFIG.demoPrices ? ' <small>(prix indicatif)</small>' : ''}`;
  stepsEl.innerHTML = STEPS.map((s) => `<li><small>${s.kicker}</small><b>${s.title}</b><span>${s.text}</span></li>`).join('');
  const items = [...stepsEl.children];

  let on = false;
  let busy = false;
  let tween = null;
  const state = { p: 0 };
  let current = -1;

  const update = (p) => {
    stage.setVip(p);
    bar.style.transform = `scaleX(${p})`;
    const i = STEPS.findIndex((s) => p >= s.from && p < s.to);
    if (i !== current) {
      current = i;
      items.forEach((el, k) => el.classList.toggle('is-on', k === i));
    }
    hint.classList.toggle('is-off', p > 0.02);
    cta.classList.toggle('is-on', p > 0.9);
    hud.classList.toggle('is-end', p > 0.9);
  };

  async function enter() {
    if (on || busy || !webgl) return;
    busy = true;
    on = true;
    arena.disable();
    document.body.classList.remove('nav-open');
    document.documentElement.classList.add('is-vip');
    sec.hidden = false;
    hud.hidden = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
    state.p = 0;
    update(0);
    const ok = await stage.enterVip();
    if (!ok || !on) {
      busy = false;
      if (on) exit();
      return;
    }
    tween = gsap.to(state, {
      p: 1,
      ease: 'none',
      onUpdate: () => update(state.p),
      scrollTrigger: { trigger: sec, start: 'top top', end: 'bottom bottom', scrub: reduced ? true : 0.9 },
    });
    ScrollTrigger.refresh();
    busy = false;
  }

  function exit({ book = false } = {}) {
    if (!on || busy) return;
    on = false;
    tween?.scrollTrigger?.kill();
    tween?.kill();
    tween = null;
    stage.exitVip();
    document.documentElement.classList.remove('is-vip');
    sec.hidden = true;
    hud.hidden = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
    arena.enable(true);
    if (book && vipBlock) arena.openBlock(vipBlock.id, 0);
    else arena.reset();
    // les vitres se referment doucement derrière nous
    gsap.to(state, { p: 0, duration: reduced ? 0 : 1.6, ease: 'power2.inOut', onUpdate: () => stage.setVip(state.p) });
  }

  hud.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vip]');
    if (!b) return;
    exit({ book: b.dataset.vip === 'book' });
  });
  document.addEventListener('keydown', (e) => {
    if (on && e.key === 'Escape') exit();
  });
  document.addEventListener('vip:enter', enter);
  document.querySelectorAll('a[href="#vip"]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      enter();
    })
  );
  // « Stade » ou « Contact » dans la navigation : on quitte le parcours
  document.querySelectorAll('a[href="#stade"], a[href="#contact"]').forEach((a) => a.addEventListener('click', () => on && exit()));

  return { enter, exit, isOn: () => on };
}
