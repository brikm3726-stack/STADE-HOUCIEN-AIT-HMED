import * as THREE from 'three';
import gsap from 'gsap';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildStadium, SUN_DIR } from './stadium.js';
import { vipEnvScene } from './vip.js';
import { sep } from './shape.js';

/** Plans aériens : cadrés pour ne montrer que le site photographié. */
const AERIAL = new Set(['overview', 'complex', 'drone', 'topdown']);

const TAU = Math.PI * 2;
const wrap = (a) => {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Scène 3D : rendu, caméra cinématique (coordonnées sphériques autour d'une cible),
 * plans de caméra, survol / sélection des zones.
 */
export class Stage {
  constructor(canvas, { low = false, reduced = false } = {}) {
    this.canvas = canvas;
    this.night = { k: 0 };
    this.low = low;
    this.reduced = reduced;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.25 : 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    // Tone mapping neutre : les photos du site (sol, ciel) gardent leurs vraies couleurs
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcfe3f2);
    this.scene.fog = new THREE.FogExp2(0xd3e2ec, 0.0007);
    this.fogDay = new THREE.Color(0xd3e2ec);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.3, 6000);

    this.cur = { tx: 0, ty: 0, tz: 0, az: -1.1, el: 1.25, dist: 700 };
    this.spinSpeed = 0;
    this.par = { x: 0, y: 0, tx: 0, ty: 0 };
    this.shift = { x: 0, y: 0 };
    this.fx = { hero: 0, weight: 0 };
    this.throttle = false;
    this.frameCount = 0;
    this.time = 0;
    this.last = 0;
    this.listeners = new Set();
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this._v = new THREE.Vector3();
    this.hover = null;
    this.selected = null;
    this.accent = new THREE.Color(0xffffff).multiplyScalar(0.78);

    this.addLights();
    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    this.onResize();
  }

  addLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x5d6b45, 0.75);
    s.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.7);
    sun.position.copy(SUN_DIR).multiplyScalar(320);
    sun.castShadow = true;
    const sh = sun.shadow;
    sh.mapSize.set(this.low ? 2048 : 3072, this.low ? 2048 : 3072);
    sh.camera.left = -135;
    sh.camera.right = 135;
    sh.camera.top = 135;
    sh.camera.bottom = -135;
    sh.camera.near = 20;
    sh.camera.far = 700;
    sh.bias = -0.0004;
    sh.normalBias = 0.35;
    s.add(sun, sun.target);
    this.sun = sun;
  }

  async build(progress = () => {}) {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const { root, refs } = await buildStadium({ low: this.low, aniso, progress });
    this.scene.add(root);
    this.refs = refs;
    // brume de l'horizon = voile du ciel photographié (raccord sol / ciel invisible)
    if (refs.haze) this.fogDay.copy(refs.haze);

    // Projecteurs (éclairage professionnel du terrain, allumés la nuit)
    this.spots = refs.floodHeads.map((h) => {
      const spot = new THREE.SpotLight(0xf4f9ff, 0, 0, 0.62, 0.7, 0);
      spot.position.copy(h.pos);
      spot.target.position.copy(h.target);
      this.scene.add(spot, spot.target);
      return spot;
    });
    this.buildEnvironmentMaps();
    this.applyNight(0);

    // Décor statique : matrices figées (moins de calcul à chaque image), ombres rendues une fois
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      let dyn = false;
      for (let p = o; p; p = p.parent) if (p.userData.dynamic) dyn = true;
      if (!dyn) o.matrixAutoUpdate = false;
    });
    this.renderer.shadowMap.needsUpdate = true;

    this.setupComposer();
    this.applyCamera();
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch (e) {
      /* compile est une optimisation, jamais bloquante */
    }
    progress(1);
  }

  /** Cartes d'environnement (reflets sur le verre, l'eau, le métal) : jour et nuit. */
  buildEnvironmentMaps() {
    const sky = this.refs?.sky;
    if (!sky) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), sky.material));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: 0x55683f }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3;
    envScene.add(ground);
    const u = sky.material.uniforms.uNight;
    u.value = 0;
    this.envDay = pmrem.fromScene(envScene, 0.035, 0.1, 200).texture;
    u.value = 1;
    ground.material.color.set(0x0b0f0b);
    this.envNight = pmrem.fromScene(envScene, 0.035, 0.1, 200).texture;
    u.value = 0;
    // loge VIP : reflets d'un intérieur chaud (gorges LED), indépendants du ciel
    if (this.refs.vip?.interior) {
      const env = pmrem.fromScene(vipEnvScene(), 0.03, 0.1, 50).texture;
      for (const m of this.refs.vip.interior) {
        m.envMap = env;
        m.envMapIntensity = 1.15;
        m.needsUpdate = true;
      }
    }
    pmrem.dispose();
    this.scene.environment = this.envDay;
  }

  /** Jour (0) → nuit (1) : ciel, soleil / lune, projecteurs, LED, lampadaires. */
  applyNight(k) {
    this.night.k = k;
    const c = (a, b) => new THREE.Color(a).lerp(new THREE.Color(b), k);
    this.hemi.intensity = lerp(0.7, 0.22, k);
    this.hemi.color.copy(c(0xe2ecf5, 0x3a4a6a));
    this.hemi.groundColor.copy(c(0x5d6b45, 0x0c100c));
    this.sun.intensity = lerp(2.7, 0.3, k);
    this.sun.color.copy(c(0xfff1dc, 0x9fb4ff));
    this.scene.fog.color.copy(this.fogDay).lerp(new THREE.Color(0x0a1220), k);
    this.scene.background.copy(this.fogDay).lerp(new THREE.Color(0x050b16), k);
    this.renderer.toneMappingExposure = lerp(1.0, 1.3, k);
    if (this.envDay) {
      this.scene.environment = k > 0.5 ? this.envNight : this.envDay;
      // le ciel photographié est très bleu : reflets dosés pour garder des blancs neutres
      this.scene.environmentIntensity = lerp(0.55, 0.6, k);
    }
    for (const sp of this.spots || []) sp.intensity = k * 2.6;
    for (const fn of this.refs?.nightFns || []) fn(k);
  }

  setNight(on) {
    gsap.to(this.night, {
      k: on ? 1 : 0,
      duration: this.reduced ? 0.01 : 2.4,
      ease: 'power2.inOut',
      onUpdate: () => this.applyNight(this.night.k),
    });
    return on;
  }

  get isNight() {
    return this.night.k > 0.5;
  }

  /** Occlusion ambiante (GTAO) sur ordinateur : profondeur et réalisme des volumes. */
  setupComposer() {
    if (this.low) return;
    try {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      const composer = new EffectComposer(this.renderer, rt);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = 0.85;
      gtao.updateGtaoMaterial({ radius: 1.8, distanceExponent: 1.4, thickness: 1.5, scale: 1.1, samples: 12, distanceFallOff: 1 });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      composer.addPass(gtao);
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.gtao = gtao;
      this.onResize();
    } catch (err) {
      console.warn('[STADE FOOD] Occlusion ambiante indisponible.', err);
      this.composer = null;
    }
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.baseFov = w / h < 0.8 ? 55 : 40;
    this.camera.fov = this.baseFov * (this.fovK || 1);
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  /* ── Plans de caméra ─────────────────────────────────────────────── */

  get portrait() {
    return this.camera.aspect < 0.9;
  }

  fit(halfW) {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return Math.max(halfW / (t * this.camera.aspect), (halfW * 0.75) / t);
  }

  fromPositions(name, pos, target) {
    const d = pos.clone().sub(target);
    const dist = d.length();
    return { name, t: target.toArray(), az: Math.atan2(d.x, d.z), el: Math.asin(d.y / dist), dist };
  }

  shot(name, id, tier = 0) {
    const p = this.portrait;
    const r = this.refs;
    const z = id && r ? r.zones[id] : null;
    const bl = id && r ? r.blocks[id] : null;
    switch (name) {
      case 'topdown':
        // Même cadrage que la dernière image de la vidéo d'intro (vue verticale sur la pelouse)
        return { name, t: [0, 0, 0], az: 0, el: 1.47, dist: this.fit(p ? 44 : 78) };
      case 'overview':
        return { name, t: [0, 0, p ? 0 : 4], az: p ? Math.PI / 2 : 0, el: 1.05, dist: this.fit(p ? 108 : 138), spin: 0.012 };
      case 'complex':
        // tout le site photographié (stade, ovale, routes, bois)
        return { name, t: [25, 0, -10], az: 0.35, el: 0.95, dist: this.fit(p ? 150 : 250), spin: 0.01 };
      case 'drone':
        return { name, t: [0, 10, 0], az: -0.75, el: 0.5, dist: p ? 240 : 170, spin: 0.03 };
      case 'exterior':
        return { name, t: [6, 8, 76], az: 0.24, el: 0.42, dist: p ? 130 : 105, spin: 0.012 };
      case 'stands': {
        const pp = sep(5.2, 23);
        return this.fromPositions(name, new THREE.Vector3(pp.x, 17.5, pp.y), new THREE.Vector3(8, 2, 6));
      }
      case 'field':
        return this.fromPositions(name, new THREE.Vector3(-6, 1.7, 16), new THREE.Vector3(10, 7, -60));
      case 'pano':
        return { name, t: [0, 13, 0], az: 0, el: -0.08, dist: 0.6, spin: 0.09 };
      case 'zone':
        if (!z) return null;
        if (id === 'contact') return { name, t: z.focusTarget.toArray(), az: z.focusAz, el: 0.16, dist: p ? 92 : 56 };
        return { name, t: z.focusTarget.toArray(), az: z.focusAz, el: 0.42, dist: p ? 125 : 78 };
      case 'block':
        if (!bl) return null;
        return { name, t: bl.focusTarget.toArray(), az: bl.focusAz, el: 0.34, dist: p ? 70 : 44 };
      case 'blockview': {
        // le bloc entier (niveau bas ou haut), vu depuis le terrain, avant de choisir un siège
        const t = bl?.tiers?.[tier];
        if (!t) return null;
        return { name, t: t.center.toArray(), az: Math.atan2(-t.n.x, -t.n.z), el: tier ? 0.3 : 0.36, dist: p ? 62 : 36 };
      }
      case 'loungeview': {
        // la loge VIP entière, vitres fermées, face aux fauteuils
        const v = r?.vip;
        if (!v) return null;
        const c = v.group.position;
        return { name, t: [c.x, c.y + 1.2, c.z - 1.6], az: 0, el: 0.1, dist: p ? 40 : 22 };
      }
      case 'seatclose': {
        // Siège choisi, vu de face (côté terrain), légèrement en plongée
        const seat = this.seatInfo();
        if (!seat) return null;
        return {
          name,
          t: seat.pos.clone().add(new THREE.Vector3(0, 0.5, 0)).toArray(),
          // bien en face du siège ; pour la loge, la caméra reste devant la vitre
          az: Math.atan2(-seat.n.x, -seat.n.y),
          el: seat.lounge ? 0.16 : 0.4,
          dist: seat.lounge ? (p ? 8.5 : 6) : p ? 6 : 3.4,
        };
      }
      case 'seat': {
        if (id === 'contact' && z) return this.fromPositions(name, z.eye, z.focusTarget);
        const seat = this.seatInfo();
        if (!seat) return null;
        // vue à la première personne : la caméra reste assise, on tourne le regard autour
        const eye = seat.pos.clone().add(new THREE.Vector3(0, seat.eyeH ?? 1.65, 0));
        const f = new THREE.Vector3(seat.pos.x * 0.15, 5.5, seat.pos.z * 0.15).sub(eye).normalize();
        return { name, t: eye.toArray(), az: Math.atan2(-f.x, -f.z), el: Math.asin(-f.y), dist: 0.05, firstPerson: true };
      }
      case 'contact': {
        const c = r?.zones.contact;
        if (!c) return null;
        return { name, t: c.focusTarget.toArray(), az: 0.42, el: 0.15, dist: p ? 96 : 58, spin: 0.01 };
      }
      default:
        return null;
    }
  }

  /**
   * Vues aériennes : le cadre de l'écran reste sur le sol du site (photo + prolongement),
   * dans TOUTES les orientations : tourner le stade ne change donc jamais le zoom.
   */
  siteOk(tx, ty, tz, d, e) {
    const r = this.refs?.siteRect;
    if (!r) return true;
    const M = 3; // marge (m) à l'intérieur du sol
    const ty2 = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tx2 = ty2 * this.camera.aspect;
    const f = new THREE.Vector3();
    const rt = new THREE.Vector3();
    const up = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    const ce = Math.cos(e);
    for (let k = 0; k < 16; k++) {
      const az = (k / 16) * Math.PI * 2;
      const px = tx + d * ce * Math.sin(az);
      const py = ty + d * Math.sin(e);
      const pz = tz + d * ce * Math.cos(az);
      f.set(tx - px, ty - py, tz - pz).normalize();
      rt.crossVectors(f, Y).normalize();
      up.crossVectors(rt, f);
      // les 4 coins de l'écran doivent toucher le sol
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          dir.copy(f).addScaledVector(rt, sx * tx2).addScaledVector(up, sy * ty2);
          if (dir.y > -1e-3) return false;
          const s = -py / dir.y;
          const hx = px + dir.x * s;
          const hz = pz + dir.z * s;
          if (hx < r.x0 + M || hx > r.x1 - M || hz < r.z0 + M || hz > r.z1 - M) return false;
        }
    }
    return true;
  }

  /** Valeur sûre la plus proche de `want` (safe = valeur connue valable). */
  static bisect(safe, want, good) {
    for (let i = 0; i < 14; i++) {
      const m = (safe + want) / 2;
      if (good(m)) safe = m;
      else want = m;
    }
    return safe;
  }

  /** Plan aérien corrigé si besoin : on redresse un peu la vue, puis on rapproche. */
  fitSite(tx, ty, tz, dist, el) {
    if (this.siteOk(tx, ty, tz, dist, el)) return { dist, el };
    const B = Stage.bisect;
    if (this.siteOk(tx, ty, tz, dist, 1.45)) return { dist, el: B(1.45, el, (e) => this.siteOk(tx, ty, tz, dist, e)) };
    return { dist: B(40, dist, (d) => this.siteOk(tx, ty, tz, d, 1.45)), el: 1.45 };
  }

  get siteClamp() {
    return AERIAL.has(this.shotName) && !this.vipOn;
  }

  flyTo(shot, { duration = 2.4, lift = 0, ease = 'power3.inOut' } = {}) {
    if (!shot) return null;
    this.shotName = shot.name;
    if (AERIAL.has(shot.name)) {
      const fit = this.fitSite(shot.t[0], shot.t[1], shot.t[2], shot.dist, shot.el);
      shot = { ...shot, dist: fit.dist, el: fit.el };
    }
    // Intègre l'effet de scroll du hero dans l'état courant (pas de saut)
    if (this.fx.weight) {
      const k = this.fx.hero * this.fx.weight;
      this.cur.dist *= 1 - 0.28 * k;
      this.cur.el -= 0.16 * k;
      this.fx.weight = 0;
    }
    gsap.killTweensOf(this.fx);
    const from = { ...this.cur };
    const to = {
      tx: shot.t[0],
      ty: shot.t[1],
      tz: shot.t[2],
      az: from.az + wrap(shot.az - from.az),
      el: shot.el,
      dist: shot.dist,
    };
    this.tween?.kill();
    this.spinTween?.kill();
    this.spinSpeed = 0;
    const d = this.reduced ? Math.min(duration, 0.5) : duration;
    const p = { v: 0 };
    this.tweening = true;
    this.tween = gsap.to(p, {
      v: 1,
      duration: d,
      ease,
      onUpdate: () => {
        const k = p.v;
        for (const key in to) this.cur[key] = from[key] + (to[key] - from[key]) * k;
        this.cur.dist += Math.sin(Math.PI * k) * lift;
      },
      onComplete: () => {
        this.tweening = false;
        if (shot.spin && !this.reduced) {
          this.spinTween = gsap.to(this, { spinSpeed: shot.spin, duration: 2.5, ease: 'sine.inOut' });
        }
      },
    });
    if (shot.name === 'hero') gsap.to(this.fx, { weight: 1, duration: d, ease: 'sine.inOut' });
    return this.tween;
  }

  jumpTo(shot) {
    if (!shot) return;
    this.shotName = shot.name;
    this.tween?.kill();
    this.tweening = false;
    Object.assign(this.cur, { tx: shot.t[0], ty: shot.t[1], tz: shot.t[2], az: shot.az, el: shot.el, dist: shot.dist });
    this.applyCamera();
  }

  setHeroProgress(p) {
    this.fx.hero = p;
  }

  setPointer(nx, ny) {
    if (this.reduced) return;
    this.par.tx = nx;
    this.par.ty = ny;
  }

  rotate(dAz) {
    if (this.tweening) return;
    this.cur.az += dAz;
    this.spinSpeed = 0;
    this.spinTween?.kill();
  }

  /** Incline la caméra (voir le ciel en baissant la vue) */
  tilt(dEl, min = -0.5, max = 1.45) {
    if (this.tweening) return;
    const c = this.cur;
    const el = clamp(c.el + dEl, min, max);
    // vue aérienne : on s'arrête avant de voir le bord du sol
    if (this.siteClamp && el < c.el && !this.siteOk(c.tx, c.ty, c.tz, c.dist, el)) {
      if (this.siteOk(c.tx, c.ty, c.tz, c.dist, c.el)) c.el = Stage.bisect(c.el, el, (e) => this.siteOk(c.tx, c.ty, c.tz, c.dist, e));
      return;
    }
    c.el = el;
  }

  /** Zoom (molette / pincement) */
  zoom(factor, min = 2, max = 900) {
    if (this.tweening) return;
    this.cur.dist = clamp(this.cur.dist * factor, min, max);
    // vue aérienne : le zoom arrière s'arrête avant le bord du sol
    const c = this.cur;
    if (this.siteClamp && factor > 1 && !this.siteOk(c.tx, c.ty, c.tz, c.dist, c.el)) {
      const prev = c.dist / factor;
      c.dist = this.siteOk(c.tx, c.ty, c.tz, prev, c.el) ? Stage.bisect(prev, c.dist, (d) => this.siteOk(c.tx, c.ty, c.tz, d, c.el)) : Math.min(prev, c.dist);
    }
  }

  /* ── Expérience VIP (parcours au scroll) ─────────────────────────── */

  /** Avancement 0 → 1 : vitres (coulissent) + caméra (si le parcours est actif). */
  setVip(p) {
    this.vipP = p;
    const v = this.refs?.vip;
    if (v) v.setOpen(v.openAt(p));
  }

  /** Vol jusqu'au début du parcours, puis la caméra suit le scroll. */
  async enterVip() {
    const v = this.refs?.vip;
    if (!v) return false;
    this.vipPairs?.forEach((o, p) => {
      gsap.killTweensOf(o);
      o.k = 0;
      v.setPair(p, 0);
    });
    this.vipPairOpen = -1;
    this.setVip(0);
    const { pos, target } = v.path(0);
    const tw = this.flyTo(this.fromPositions('vip', pos.clone(), target.clone()), { duration: this.reduced ? 0.3 : 1.5, lift: 0, ease: 'power2.inOut' });
    if (tw) await tw;
    this.vipOn = true;
    return true;
  }

  /** Rend la main à la caméra orbitale, depuis la position exacte du parcours (pas de saut). */
  exitVip() {
    const v = this.refs?.vip;
    if (!this.vipOn || !v) return;
    this.vipOn = false;
    this.vipPairOpen = -1;
    const { pos, target } = v.path(this.vipP || 0);
    const s = this.fromPositions('vip', pos.clone(), target.clone());
    Object.assign(this.cur, { tx: s.t[0], ty: s.t[1], tz: s.t[2], az: s.az, el: s.el, dist: s.dist });
  }

  /** Zoom « jumelles » (vue depuis un siège) : on resserre le champ sans bouger. */
  zoomFov(factor) {
    this.setFovK(clamp((this.fovK || 1) * factor, 0.35, 1.3));
  }

  setFovK(k) {
    this.fovK = k;
    this.camera.fov = this.baseFov * k;
    this.camera.updateProjectionMatrix();
  }

  frameShift(x, y) {
    gsap.to(this.shift, { x, y, duration: this.reduced ? 0.2 : 1.4, ease: 'power3.inOut' });
  }

  /* ── Zones ───────────────────────────────────────────────────────── */

  pick(x, y) {
    if (!this.refs) return null;
    this.ndc.set((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.refs.hitTargets, false)[0];
    const u = hit?.object.userData;
    return hit ? { zone: u.zone, block: u.block || null, tier: u.tier ?? null, vip: !!u.vip } : null;
  }

  /** Siège sous le pointeur : { block, row, seat } (indices à partir de 0) ou null */
  pickSeat(x, y, zone = null) {
    if (!this.refs) return null;
    this.ndc.set((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const meshes = Object.values(this.refs.blocks)
      .filter((b) => !zone || b.zone === zone)
      .map((b) => b.seats);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit || hit.instanceId == null) return null;
    const b = this.refs.blocks[hit.object.userData.block];
    const rs = b.lookup[hit.instanceId];
    return rs ? { block: b.id, row: rs[0], seat: rs[1], d: hit.distance } : null;
  }

  /** Éclaircit le siège survolé (hors siège sélectionné) */
  setSeatHover(t) {
    const key = t ? `${t.block}-${t.row}-${t.seat}` : null;
    if (key === this.seatHoverKey) return;
    const prev = this.seatHover;
    if (prev && !(this.seat && this.seat.i === prev.i && this.seat.block === prev.block)) {
      const b = this.refs.blocks[prev.block];
      b.seats.setColorAt(prev.i, b.baseColors[prev.i]);
      b.seats.instanceColor.needsUpdate = true;
    }
    this.seatHover = null;
    this.seatHoverKey = key;
    if (!t || !this.refs) return;
    const b = this.refs.blocks[t.block];
    const s = b?.rows[t.row]?.[t.seat];
    if (!s || (this.seat && this.seat.i === s.i && this.seat.block === t.block)) return;
    this._c = (this._c || new THREE.Color()).copy(b.baseColors[s.i]).multiplyScalar(1.6);
    b.seats.setColorAt(s.i, this._c);
    b.seats.instanceColor.needsUpdate = true;
    this.seatHover = { block: t.block, i: s.i };
  }

  /** Survol : { zone, block } ou null */
  setHover(target) {
    const key = target ? `${target.block || target.zone}:${target.tier ?? ''}` : null;
    if (key === this.hoverKey) return;
    const prevBlock = this.hover?.block;
    this.hoverKey = key;
    this.hover = target;
    if (this.hoverTier) this.paintTier(this.hoverTier.block, this.hoverTier.tier, false);
    this.hoverTier = null;
    if (target?.block && target.tier != null) {
      this.paintTier(target.block, target.tier, true);
      this.hoverTier = { block: target.block, tier: target.tier };
    }
    if (prevBlock !== target?.block) this.updateHighlights();
    this.syncVipGlass();
  }

  /* ── Loge VIP : vitres au survol, fauteuils sélectionnables ─────────── */

  /** Seule la paire de vitres devant le fauteuil choisi s'ouvre (un vantail à gauche, un à droite). */
  syncVipGlass() {
    const v = this.refs?.vip;
    if (!v || this.vipOn) return;
    const want = this.seat?.lounge ? v.pairOfChair(this.seat.i) : -1;
    if (want === this.vipPairOpen) return;
    this.vipPairOpen = want;
    this.vipPairs = this.vipPairs || Array.from({ length: v.pairs }, () => ({ k: 0 }));
    this.vipPairs.forEach((o, p) => {
      const to = p === want ? 1 : 0;
      if (o.k === to) return;
      gsap.to(o, {
        k: to,
        duration: this.reduced ? 0.01 : to ? 1.2 : 0.9,
        delay: to ? this.vipOpenDelay ?? 0.25 : 0,
        ease: 'power2.inOut',
        overwrite: true,
        onUpdate: () => v.setPair(p, o.k),
      });
    });
  }

  /** Fauteuil de la loge sous le pointeur : { i (0…13), d (distance) } ou null. */
  pickLoungeChair(x, y) {
    const v = this.refs?.vip;
    if (!v) return null;
    this.ndc.set((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObject(v.chairMesh, false)[0];
    return hit && hit.instanceId != null ? { i: hit.instanceId, d: hit.distance } : null;
  }

  paintChair(i, k) {
    const m = this.refs?.vip?.chairMesh;
    if (!m || i == null) return;
    m.setColorAt(i, (this._cc = this._cc || new THREE.Color()).setScalar(k));
    m.instanceColor.needsUpdate = true;
  }

  /** Éclaircit le fauteuil survolé (hors fauteuil choisi). */
  setLoungeHover(i) {
    if (i === this.loungeHover) return;
    const sel = this.seat?.lounge ? this.seat.i : null;
    if (this.loungeHover != null && this.loungeHover !== sel) this.paintChair(this.loungeHover, 1);
    this.loungeHover = i;
    if (i != null && i !== sel) this.paintChair(i, 2.2);
  }

  /** Choisit un fauteuil de la loge : surbrillance, balise, vitres ouvertes. */
  setLoungeSeat(i, { openDelay = 1 } = {}) {
    // la paire de vitres s'ouvre quand la caméra est arrivée devant le fauteuil
    this.vipOpenDelay = this.reduced ? 0 : openDelay;
    const v = this.refs?.vip;
    const c = v?.chairs[i];
    if (!c) return;
    this.setSeatHover(null);
    this.clearSeat();
    this.seat = { block: v.blockId, row: -1, seat: i, i, pos: c.pos, n: c.n, lounge: true, eyeH: 0.72 };
    this.paintChair(i, 3);
    this.refs.beacon.position.copy(c.pos).add(new THREE.Vector3(0, 0.03, 0));
    this.refs.beacon.visible = true;
    this.syncVipGlass();
  }

  /** Éclaircit un seul niveau d'un bloc (survol : tribune basse ou haute). */
  paintTier(blockId, tier, on) {
    const b = this.refs?.blocks[blockId];
    const rt = this.refs?.rowTier;
    if (!b || !rt) return;
    const c = (this._tc = this._tc || new THREE.Color());
    b.rows.forEach((list, r) => {
      if (rt[r] !== tier) return;
      for (const st of list) {
        if (this.seat && this.seat.block === blockId && this.seat.i === st.i) continue;
        c.copy(b.baseColors[st.i]);
        if (on) c.multiplyScalar(1.75);
        b.seats.setColorAt(st.i, c);
      }
    });
    b.seats.instanceColor.needsUpdate = true;
  }

  /** Premier rang d'un niveau (0 = bas, 1 = haut) et nombre de rangs de ce niveau. */
  tierRows(tier) {
    const rt = this.refs?.rowTier || [];
    const first = rt.indexOf(tier);
    return { first: Math.max(0, first), count: rt.filter((t) => t === tier).length };
  }


  /** Tribune mise en avant (mode tribune) */
  setFocusZone(id) {
    this.focusZone = id;
    this.updateHighlights();
  }

  /** Bloc sélectionné */
  setBlock(id) {
    if (id === this.selBlock) return;
    this.clearSeat();
    this.selBlock = id;
    this.updateHighlights();
  }

  /** Masque les supporters autour d'un point (vue depuis un siège), ou rétablit tout (null). */
  setCrowdHide(pos, radius = 1.7) {
    const u = this.refs?.crowd?.uniforms;
    if (!u) return;
    if (pos) u.uHide.value.copy(pos);
    u.uHideR.value = pos ? radius : 0;
  }

  /** Une place est libre si aucun supporter n'y est assis. */
  isFree(blockId, row, seat) {
    const b = this.refs?.blocks[blockId];
    const s = b?.rows[row]?.[seat];
    return !!s && !(b.occupied && b.occupied.has(s.i));
  }

  /** Place libre la plus proche (même rang d'abord, puis rangs voisins). */
  nearestFree(blockId, row, seat) {
    const b = this.refs?.blocks[blockId];
    if (!b) return null;
    const rows = b.rows.length;
    for (let dr = 0; dr < rows; dr++) {
      for (const r of dr ? [row + dr, row - dr] : [row]) {
        if (r < 0 || r >= rows) continue;
        const n = b.rows[r].length;
        const start = Math.min(Math.max(0, seat), n - 1);
        for (let ds = 0; ds < n; ds++) {
          for (const s of ds ? [start + ds, start - ds] : [start]) {
            if (s >= 0 && s < n && this.isFree(blockId, r, s)) return { block: blockId, row: r, seat: s };
          }
        }
      }
    }
    return null;
  }

  rowLength(blockId, row) {
    return this.refs?.blocks[blockId]?.rows[row]?.length || 0;
  }

  get rowCount() {
    return this.refs?.rowCount || 26;
  }

  /** Place choisie : rangée (0 = bord du terrain) et numéro (0 = premier) */
  setSeat(blockId, row, seat) {
    const b = this.refs?.blocks[blockId];
    if (!b) return;
    this.setSeatHover(null);
    this.clearSeat();
    const s = b.rows[row]?.[seat];
    if (!s) return;
    this.seat = { block: blockId, row, seat, i: s.i, pos: s.pos, n: s.n };
    b.seats.setColorAt(s.i, this.accent);
    b.seats.instanceColor.needsUpdate = true;
    this.refs.beacon.position.copy(s.pos).add(new THREE.Vector3(0, 0.03, 0));
    this.refs.beacon.visible = true;
  }

  clearSeat() {
    if (!this.seat || !this.refs) return;
    if (this.seat.lounge) {
      this.paintChair(this.seat.i, 1);
      this.refs.beacon.visible = false;
      this.seat = null;
      this.syncVipGlass();
      return;
    }
    const b = this.refs.blocks[this.seat.block];
    b.seats.setColorAt(this.seat.i, b.baseColors[this.seat.i]);
    b.seats.instanceColor.needsUpdate = true;
    this.refs.beacon.visible = false;
    this.seat = null;
  }

  seatInfo() {
    return this.seat;
  }

  updateHighlights() {
    if (!this.refs) return;
    const hb = this.hover?.block;
    for (const b of Object.values(this.refs.blocks)) {
      const sel = b.id === this.selBlock;
      const hov = b.id === hb;
      const inZone = this.focusZone && b.zone === this.focusZone;
      const dim = (this.focusZone && !inZone) || (this.selBlock && !sel && !hov) ? 0.38 : 1;
      const e = sel ? 0.05 : hov ? (this.hover?.tier != null ? 0.12 : 0.55) : inZone ? 0.22 : 0;
      gsap.to(b.seatMat, { emissiveIntensity: e, duration: 0.4 });
      gsap.to(b.seatMat.color, { r: dim, g: dim, b: dim, duration: 0.5 });
      gsap.to(b.glowMat, { opacity: sel || hov ? 1 : inZone ? 0.4 : 0, duration: 0.35 });
    }
    const gate = this.refs.zones.contact?.gateGlowMat;
    const gateOn = this.hover?.zone === 'contact' || this.focusZone === 'contact';
    if (gate) gsap.to(gate, { opacity: gateOn ? 0.95 : 0.35, duration: 0.4 });
  }

  anchorOf(id) {
    return this.refs?.zones[id]?.anchor || this.refs?.blocks[id]?.anchor;
  }

  project(v) {
    this._v.copy(v).project(this.camera);
    return {
      x: ((this._v.x + 1) / 2) * this.w,
      y: ((1 - this._v.y) / 2) * this.h,
      visible: this._v.z < 1 && Math.abs(this._v.x) < 1.15 && Math.abs(this._v.y) < 1.15,
    };
  }

  onFrame(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /* ── Boucle ──────────────────────────────────────────────────────── */

  applyCamera() {
    if (this.vipOn && this.refs?.vip) {
      const { pos, target } = this.refs.vip.path(this.vipP || 0);
      this.camera.position.copy(pos);
      this.camera.lookAt(target);
      if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
      return;
    }
    const c = this.cur;
    const k = this.fx.hero * this.fx.weight;
    const dist = c.dist * (1 - 0.28 * k);
    const az = c.az + this.par.x * 0.04;
    const el = clamp(c.el - 0.16 * k + this.par.y * 0.025, -0.6, 1.45);
    const ce = Math.cos(el);
    this.camera.position.set(c.tx + dist * ce * Math.sin(az), c.ty + dist * Math.sin(el), c.tz + dist * ce * Math.cos(az));
    this.camera.lookAt(c.tx, c.ty, c.tz);
    if (Math.abs(this.shift.x) > 0.5 || Math.abs(this.shift.y) > 0.5) {
      this.camera.setViewOffset(this.w, this.h, this.shift.x, this.shift.y, this.w, this.h);
    } else if (this.camera.view && this.camera.view.enabled) {
      this.camera.clearViewOffset();
    }
  }

  /** Qualité adaptative : si l'appareil ne suit pas, on coupe l'occlusion ambiante et on baisse la résolution. */
  adapt(rawDt) {
    if (this.adapted || this.frameCount < 30) return;
    this.perf = this.perf || { sum: 0, n: 0 };
    this.perf.sum += rawDt;
    this.perf.n++;
    if (this.perf.n < 120) return;
    this.adapted = true;
    const fps = this.perf.n / this.perf.sum;
    if (fps < 50 && !this.noAdapt) {
      this.composer = null;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      this.onResize();
      console.info('[STADE FOOD] Qualité adaptée (' + Math.round(fps) + ' i/s).');
    }
  }

  start() {
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  frame() {
    const now = performance.now();
    const rawDt = (now - this.last) / 1000;
    const dt = Math.min(rawDt, 0.05);
    this.adapt(rawDt);
    this.last = now;
    this.time += dt;
    if (!this.tweening) this.cur.az += this.spinSpeed * dt;
    const lerp = Math.min(1, dt * 2.5);
    this.par.x += (this.par.tx - this.par.x) * lerp;
    this.par.y += (this.par.ty - this.par.y) * lerp;
    if (this.refs) {
      const led = this.refs.ledTex;
      led.offset.x = (led.offset.x + dt * 0.035) % 1;
      for (const fn of this.refs.animated) fn(dt, this.time);
    }
    this.applyCamera();
    // LOD : piétons du parvis masqués quand la caméra est très loin
    if (this.refs?.lods && this.frameCount % 10 === 0) {
      const d = this.camera.position.length();
      for (const l of this.refs.lods) l.obj.visible = d < l.max;
    }
    this.frameCount++;
    if (!this.paused && !(this.throttle && this.frameCount % 2)) {
      if (this.composer) this.composer.render(dt);
      else this.renderer.render(this.scene, this.camera);
    }
    for (const fn of this.listeners) fn();
  }
}

/** Remplaçant sans 3D (WebGL indisponible) : même interface, aucune action. */
export class NullStage {
  constructor() {
    this.portrait = window.innerWidth / window.innerHeight < 0.9;
    this.rowCount = 26;
  }
  build() {}
  start() {}
  shot() {
    return null;
  }
  flyTo() {
    return null;
  }
  jumpTo() {}
  setNight() {
    return false;
  }
  setPointer() {}
  rotate() {}
  tilt() {}
  zoom() {}
  frameShift() {}
  pick() {
    return null;
  }
  setHover() {}
  setVip() {}
  pickLoungeChair() {
    return null;
  }
  setLoungeHover() {}
  setLoungeSeat() {}
  enterVip() {
    return Promise.resolve(false);
  }
  exitVip() {}
  zoomFov() {}
  setFovK() {}
  tierRows(tier) {
    return tier ? { first: 12, count: 14 } : { first: 0, count: 12 };
  }
  setFocusZone() {}
  setBlock() {}
  isFree() {
    return true;
  }
  nearestFree(b, r, s) {
    return { block: b, row: r, seat: s };
  }
  rowLength() {
    return 20;
  }
  setSeat() {}
  pickSeat() {
    return null;
  }
  setSeatHover() {}
  setCrowdHide() {}
  clearSeat() {}
  seatInfo() {
    return null;
  }
  anchorOf() {
    return null;
  }
  project() {
    return { x: 0, y: 0, visible: false };
  }
  onFrame() {
    return () => {};
  }
}
