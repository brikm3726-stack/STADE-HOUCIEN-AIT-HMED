import './styles/main.css';
import gsap from 'gsap';
import { Stage, NullStage } from './three/stage.js';
import { initCart } from './ui/cart.js';
import { initArena } from './ui/arena.js';
import { initContact, initContactPanel } from './ui/contact.js';
import { initVip } from './ui/vip.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Qualité 3D : automatique, ou forcée avec ?q=low / ?q=high dans l'URL (?q=test pour les tests automatisés)
const forced = (new URLSearchParams(location.search).get('q') || '').split(',');
const small = matchMedia('(max-width: 820px), (pointer: coarse)').matches;
const low =
  forced.includes('low') ||
  (!forced.includes('high') && (small || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4));
if (forced.includes('test')) gsap.ticker.lagSmoothing(0);

/* Fine barre de progression pendant la construction du stade (pas d'intro) */
const bootBar = document.querySelector('#boot i');
const progress = (p) => bootBar && (bootBar.style.transform = `scaleX(${p})`);

function initNav(arena) {
  const toggle = document.getElementById('navToggle');
  const nav = document.getElementById('nav');
  const setOpen = (open) => {
    document.body.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  };
  toggle.addEventListener('click', () => setOpen(!document.body.classList.contains('nav-open')));
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && setOpen(false));
  // « Stade » et le logo : retour à la vue du ciel
  document.querySelectorAll('a[href="#stade"]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      arena.reset();
    })
  );
}

async function boot() {
  initContact();
  initContactPanel();
  initCart();

  const canvas = document.getElementById('stage');
  let stage;
  let webgl = true;
  try {
    stage = new Stage(canvas, { low, reduced });
  } catch (err) {
    console.warn('[STADE FOOD] WebGL indisponible, mode sans 3D.', err);
    stage = new NullStage();
    webgl = false;
  }
  // ?q=high : qualité maximale imposée (pas de réduction automatique)
  if (forced.includes('high')) stage.noAdapt = true;
  if (forced.includes('test')) window.__stage = stage; // tests automatisés uniquement
  const arena = initArena({ stage, section: document.getElementById('stade') });
  initNav(arena);

  if (webgl) {
    try {
      await stage.build(progress);
      stage.jumpTo(stage.shot('overview'));
      stage.start();
      // la vue du ciel tourne doucement : le stade vit en temps réel
      stage.flyTo(stage.shot('overview'), { duration: 0.01 });
    } catch (err) {
      console.error('[STADE FOOD] Échec de la construction 3D.', err);
      webgl = false;
    }
  }
  if (!webgl) document.documentElement.classList.add('no-webgl');



  arena.enable(true);
  // Expérience VIP : parcours au scroll (vitres qui coulissent, caméra jusqu'aux fauteuils)
  initVip({ stage, arena, webgl, reduced });
  if (!webgl) document.querySelectorAll('a[href="#vip"]').forEach((a) => (a.hidden = true));
  progress(1);
  document.documentElement.classList.remove('is-loading');
  gsap.to('#boot', { opacity: 0, duration: 0.6, delay: 0.2, onComplete: () => document.getElementById('boot')?.remove() });
  gsap.fromTo('#stage', { opacity: 0 }, { opacity: 1, duration: reduced ? 0 : 1.2, ease: 'power2.out' });
  // clearProps : le CSS reprend la main ensuite (barres masquées selon le mode)
  gsap.from('.hdr, .legend, .zonebar', { opacity: 0, y: -12, duration: 0.9, stagger: 0.08, ease: 'expo.out', delay: 0.3, clearProps: 'opacity,transform' });
}

boot();
