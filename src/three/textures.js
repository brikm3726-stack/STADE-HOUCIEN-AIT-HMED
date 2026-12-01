import * as THREE from 'three';

export const FONT = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = false, aniso = 1 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Halo radial pour sprites / lampadaires. */
export function glowTexture() {
  const [c, g] = makeCanvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.65)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.15)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}

/**
 * Pelouse naturelle (comme la photo du vrai terrain) : tonte en damier aux teintes d'herbe,
 * passages de tondeuse, nuances et usure légère, puis tracés réglementaires et zones techniques.
 * Le canevas couvre W × H m (jusqu'aux tribunes) ; le terrain de 105 × 68 m est centré.
 */
export function pitchTexture({ low, aniso, W = 124, H = 90 }) {
  const PX = low ? 11 : 20;
  const [c, g] = makeCanvas(Math.round(W * PX), Math.round(H * PX));
  const m = (v) => v * PX;
  const ox = m((W - 105) / 2);
  const oy = m((H - 68) / 2);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // 1. Damier de tonte aligné sur le terrain : 20 bandes sur la longueur, 10 sur la largeur
  const cw = m(105 / 20);
  const ch = m(68 / 10);
  const iMin = Math.floor(-ox / cw) - 1;
  const iMax = Math.ceil((c.width - ox) / cw) + 1;
  const jMin = Math.floor(-oy / ch) - 1;
  const jMax = Math.ceil((c.height - oy) / ch) + 1;
  for (let i = iMin; i < iMax; i++) {
    for (let j = jMin; j < jMax; j++) {
      const light = (((i + j) % 2) + 2) % 2 === 0;
      const x = Math.floor(ox + i * cw);
      const y = Math.floor(oy + j * ch);
      g.fillStyle = light ? '#67a447' : '#427f35';
      g.fillRect(x, y, Math.ceil(cw) + 1, Math.ceil(ch) + 1);
      // passages de la tondeuse (≈ 53 cm) : stries très douces dans le sens de la tonte
      g.fillStyle = light ? 'rgba(255,255,220,0.035)' : 'rgba(0,30,0,0.05)';
      const pass = m(0.53);
      if (light) for (let k = 0; k < ch; k += pass * 2) g.fillRect(x, y + k, Math.ceil(cw) + 1, pass);
      else for (let k = 0; k < cw; k += pass * 2) g.fillRect(x + k, y, pass, Math.ceil(ch) + 1);
    }
  }
  // 2. Nuances naturelles (taches plus sèches / plus grasses)
  for (let k = 0; k < (low ? 50 : 110); k++) {
    const x = rnd() * c.width;
    const y = rnd() * c.height;
    const r = m(2 + rnd() * 9);
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, rnd() < 0.5 ? 'rgba(150,140,60,0.07)' : 'rgba(10,50,10,0.07)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 3. Usure légère : surfaces de but, points de penalty, rond central
  const wear = (x, y, rx, ry, a) => {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    grd.addColorStop(0, `rgba(140,118,62,${a})`);
    grd.addColorStop(1, 'rgba(140,118,62,0)');
    g.fillStyle = grd;
    g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
  };
  for (const side of [0, 1]) {
    const gx = side ? ox + m(105) : ox;
    const dir = side ? -1 : 1;
    wear(gx + dir * m(2.5), oy + m(34), m(4.5), m(5.5), 0.22);
    wear(gx + dir * m(11), oy + m(34), m(1.6), m(1.6), 0.18);
  }
  wear(ox + m(52.5), oy + m(34), m(3), m(3), 0.1);
  // 4. Grain de l'herbe (pixel ≈ 5 cm)
  if (!low) {
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 16;
      d[i] += n * 0.55;
      d[i + 1] += n;
      d[i + 2] += n * 0.35;
    }
    g.putImageData(img, 0, 0);
  }

  // 5. Tracés
  g.save();
  g.translate(ox, oy);
  g.strokeStyle = 'rgba(250,252,246,0.94)';
  g.fillStyle = 'rgba(250,252,246,0.94)';
  g.lineWidth = Math.max(2, m(0.12));
  g.strokeRect(0, 0, m(105), m(68));
  g.beginPath();
  g.moveTo(m(52.5), 0);
  g.lineTo(m(52.5), m(68));
  g.stroke();
  g.beginPath();
  g.arc(m(52.5), m(34), m(9.15), 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(m(52.5), m(34), m(0.3), 0, Math.PI * 2);
  g.fill();
  const k = Math.acos(5.5 / 9.15);
  for (const side of [0, 1]) {
    const x0 = side ? m(105) : 0;
    const dir = side ? -1 : 1;
    g.strokeRect(Math.min(x0, x0 + dir * m(16.5)), m(34 - 20.16), m(16.5), m(40.32));
    g.strokeRect(Math.min(x0, x0 + dir * m(5.5)), m(34 - 9.16), m(5.5), m(18.32));
    g.beginPath();
    g.arc(x0 + dir * m(11), m(34), m(0.25), 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    if (side === 0) g.arc(m(11), m(34), m(9.15), -k, k);
    else g.arc(m(105 - 11), m(34), m(9.15), Math.PI - k, Math.PI + k);
    g.stroke();
  }
  const corners = [
    [0, 0, 0, Math.PI / 2],
    [m(105), 0, Math.PI / 2, Math.PI],
    [m(105), m(68), Math.PI, Math.PI * 1.5],
    [0, m(68), Math.PI * 1.5, Math.PI * 2],
  ];
  for (const [x, y, a0, a1] of corners) {
    g.beginPath();
    g.arc(x, y, m(1), a0, a1);
    g.stroke();
  }
  g.restore();

  // 6. Zones techniques devant les bancs (pointillés, 1 m du bord du terrain)
  g.save();
  g.strokeStyle = 'rgba(250,252,246,0.85)';
  g.lineWidth = Math.max(2, m(0.1));
  g.setLineDash([m(0.6), m(0.45)]);
  const X = (x) => m(x + W / 2);
  const Z = (z) => m(z + H / 2);
  for (const s of [-1, 1]) {
    const xa = X(s * TECH_AREA.x0);
    const xb = X(s * TECH_AREA.x1);
    g.beginPath();
    g.moveTo(xa, Z(TECH_AREA.z1));
    g.lineTo(xa, Z(TECH_AREA.z0));
    g.lineTo(xb, Z(TECH_AREA.z0));
    g.lineTo(xb, Z(TECH_AREA.z1));
    g.stroke();
  }
  g.restore();

  return toTexture(c, { aniso });
}

/** Zone technique de chaque banc (m, côté tribune Sud) : |x| de x0 à x1, z de z0 à z1. */
export const TECH_AREA = { x0: 3.95, x1: 14.85, z0: 35, z1: 40.8 };

/** Brins d'herbe en niveaux de gris, répétés en gros plan (détail sous la caméra). */
export function grassDetailTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let k = 0; k < 2600; k++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const v = Math.floor(60 + rnd() * 140);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 0.8 + rnd() * 0.8;
    const a = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
    const l = 2 + rnd() * 4;
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l);
        g.stroke();
      }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Béton clair des gradins (comme sur la photo) : grain, pores, légères traces. 1 tuile = 3 m. */
export function concreteTexture() {
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#d5d7d2';
  g.fillRect(0, 0, S, S);
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  // traces et nuances de coffrage
  for (let k = 0; k < 40; k++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 10 + rnd() * 40;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, rnd() < 0.6 ? 'rgba(120,118,108,0.035)' : 'rgba(255,255,250,0.04)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        g.fillStyle = grd;
        g.save();
        g.translate(dx, dy);
        g.fillRect(x - r, y - r, r * 2, r * 2);
        g.restore();
      }
  }
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let n = (rnd() - 0.5) * 14;
    if (rnd() < 0.006) n -= 50; // pores
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n * 0.95;
  }
  g.putImageData(img, 0, 0);
  const t = toTexture(c, { repeat: true });
  t.repeat.set(1 / 3, 1 / 3);
  return t;
}

/* Couleurs du stade */
export const STADIUM_GREEN = '#12a14b';
export const STADIUM_YELLOW = '#ffd21f';

/** Bandeau LED défilant : chevrons vert / jaune, sans texte. */
export function ledTexture() {
  const [c, g] = makeCanvas(1024, 64);
  g.fillStyle = '#010302';
  g.fillRect(0, 0, c.width, c.height);
  const cell = 64;
  for (let i = 0; i < c.width / cell; i++) {
    const x = i * cell;
    g.fillStyle = i % 2 ? STADIUM_YELLOW : STADIUM_GREEN;
    g.beginPath();
    g.moveTo(x, 8);
    g.lineTo(x + 30, 8);
    g.lineTo(x + 52, 32);
    g.lineTo(x + 30, 56);
    g.lineTo(x, 56);
    g.lineTo(x + 22, 32);
    g.closePath();
    g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.38)';
  for (let i = 0; i < c.width; i += 4) g.fillRect(i, 0, 1, c.height);
  for (let j = 0; j < c.height; j += 4) g.fillRect(0, j, c.width, 1);
  return toTexture(c, { repeat: true });
}

/** Façade : ailettes vertes et jaunes éclairées. */
export function facadeTexture() {
  const [c, g] = makeCanvas(256, 256);
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#f4f5f2');
  bg.addColorStop(0.5, '#e2e6e1');
  bg.addColorStop(1, '#c9cfca');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 8; k++) {
    const x = k * 32;
    const col = k % 2 ? '255,210,31' : '18,161,75';
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, `rgba(${col},0.95)`);
    gr.addColorStop(1, `rgba(${col},0.12)`);
    g.fillStyle = gr;
    g.fillRect(x + 12, 0, 8, 256);
  }
  g.fillStyle = STADIUM_YELLOW;
  g.fillRect(0, 0, 256, 6);
  g.fillStyle = STADIUM_GREEN;
  g.fillRect(0, 248, 256, 8);
  return toTexture(c, { repeat: true });
}

/** Loges VIP vitrées : intérieur chaud, fauteuils en silhouette. */
export function vipTexture() {
  const [c, g] = makeCanvas(1024, 128);
  const bg = g.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, '#7a3d12');
  bg.addColorStop(0.35, '#ffb25c');
  bg.addColorStop(1, '#ffcf8a');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 128);
  const boxW = 128;
  for (let b = 0; b < 8; b++) {
    const x0 = b * boxW;
    // spots au plafond
    for (let s = 0; s < 3; s++) {
      const sx = x0 + 28 + s * 36;
      const sp = g.createRadialGradient(sx, 8, 0, sx, 8, 30);
      sp.addColorStop(0, 'rgba(255,255,230,0.95)');
      sp.addColorStop(1, 'rgba(255,255,230,0)');
      g.fillStyle = sp;
      g.fillRect(sx - 30, 0, 60, 40);
    }
    // fauteuils
    g.fillStyle = 'rgba(40,18,6,0.92)';
    for (let s = 0; s < 4; s++) {
      const sx = x0 + 14 + s * 27;
      roundRect(g, sx, 74, 20, 34, 6);
      g.fill();
      roundRect(g, sx - 2, 92, 24, 18, 5);
      g.fill();
    }
    // montants vitrés
    g.fillStyle = '#120a05';
    g.fillRect(x0, 0, 5, 128);
    // reflet
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath();
    g.moveTo(x0 + 40, 0);
    g.lineTo(x0 + 70, 0);
    g.lineTo(x0 + 30, 128);
    g.lineTo(x0 + 0, 128);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#120a05';
  g.fillRect(0, 0, 1024, 4);
  g.fillRect(0, 118, 1024, 10);
  return toTexture(c, { repeat: true });
}

/** Panneau de projecteur (matrice de lampes). */
export function floodTexture() {
  const [c, g] = makeCanvas(256, 128);
  g.fillStyle = '#0b0d0c';
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 6; x++) {
      const cx = 24 + x * 42;
      const cy = 22 + y * 42;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 18);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.6, '#eaf6ff');
      gr.addColorStop(1, '#7d8a92');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, 16, 0, Math.PI * 2);
      g.fill();
    }
  }
  return toTexture(c);
}

/** Enseigne de la porte principale : bandes vert / jaune lumineuses. */
export function signTexture() {
  const [c, g] = makeCanvas(512, 64);
  g.fillStyle = '#030605';
  g.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 ? STADIUM_YELLOW : STADIUM_GREEN;
    g.beginPath();
    g.moveTo(i * 32 + 6, 54);
    g.lineTo(i * 32 + 22, 10);
    g.lineTo(i * 32 + 34, 10);
    g.lineTo(i * 32 + 18, 54);
    g.closePath();
    g.fill();
  }
  return toTexture(c);
}

/** Écran géant : vagues vert / jaune animées, sans texte. */
export class ScreenBoard {
  constructor(logo = null) {
    [this.canvas, this.g] = makeCanvas(logo ? 768 : 512, logo ? 312 : 208);
    this.texture = toTexture(this.canvas);
    this.logo = logo;
    this.t = 0;
    this.acc = 0;
    this.draw();
  }
  update(dt) {
    this.t += dt;
    this.acc += dt;
    if (this.acc > 1 / 15) {
      this.acc = 0;
      this.draw();
    }
  }
  draw() {
    const { g, canvas: c, t } = this;
    g.fillStyle = '#010302';
    g.fillRect(0, 0, c.width, c.height);
    const bands = 18;
    const w = c.width / bands;
    for (let i = 0; i < bands; i++) {
      const h = (0.35 + 0.65 * Math.abs(Math.sin(t * 1.6 + i * 0.55))) * c.height * 0.8;
      const grd = g.createLinearGradient(0, c.height, 0, c.height - h);
      const col = i % 2 ? STADIUM_YELLOW : STADIUM_GREEN;
      grd.addColorStop(0, col);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(i * w + 3, c.height - h, w - 6, h);
    }
    // Logo du club au centre de l'écran, avec une légère pulsation
    if (this.logo) {
      const s = c.height * (0.82 + Math.sin(t * 2) * 0.025);
      const glow = g.createRadialGradient(c.width / 2, c.height / 2, s * 0.2, c.width / 2, c.height / 2, s * 0.75);
      glow.addColorStop(0, 'rgba(0,0,0,0.85)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(this.logo, (c.width - s) / 2, (c.height - s) / 2, s, s);
    }
    g.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 0; i < c.width; i += 4) g.fillRect(i, 0, 1, c.height);
    for (let j = 0; j < c.height; j += 4) g.fillRect(0, j, c.width, 1);
    this.texture.needsUpdate = true;
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/**
 * Façade en verre : montants, dalles d'étage (7 m et 14 m), lumière intérieure
 * et bandes LED vert / jaune. Le haut de la texture = le haut de la façade.
 */
export function glassFacadeTextures(wallY = 21.5) {
  const W = 256;
  const H = 512;
  const row = (y) => H * (1 - y / wallY);
  const [c, g] = makeCanvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#6f97a8');
  grd.addColorStop(0.5, '#456b7b');
  grd.addColorStop(1, '#2c4855');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // reflets obliques
  g.fillStyle = 'rgba(255,255,255,0.07)';
  for (let i = -2; i < 6; i++) {
    g.beginPath();
    g.moveTo(i * 70, H);
    g.lineTo(i * 70 + 40, H);
    g.lineTo(i * 70 + 200, 0);
    g.lineTo(i * 70 + 160, 0);
    g.closePath();
    g.fill();
  }
  // montants verticaux
  g.fillStyle = '#e3e7e5';
  for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 3, H);
  // dalles d'étage + couronnement
  g.fillStyle = '#eef0ec';
  for (const y of [7, 14]) g.fillRect(0, row(y) - 9, W, 18);
  g.fillRect(0, 0, W, 16);
  g.fillStyle = '#cfd4d1';
  g.fillRect(0, H - 6, W, 6);

  const [ce, ge] = makeCanvas(W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  // lumière intérieure (chaude) par travée et par étage
  const floors = [
    [0, 7],
    [7, 14],
    [14, wallY - 1],
  ];
  for (const [y0, y1] of floors) {
    for (let x = 0; x < W; x += 32) {
      const a = 0.15 + Math.random() * 0.45;
      ge.fillStyle = `rgba(255,214,150,${a})`;
      ge.fillRect(x + 4, row(y1) + 10, 26, row(y0) - row(y1) - 20);
    }
  }
  // bandes LED sous les dalles
  ge.fillStyle = '#12d45e';
  ge.fillRect(0, row(7) + 9, W, 4);
  ge.fillStyle = '#ffd21f';
  ge.fillRect(0, row(14) + 9, W, 4);
  ge.fillStyle = '#ffffff';
  ge.fillRect(0, 16, W, 3);

  const map = toTexture(c, { repeat: true });
  const emissive = toTexture(ce, { repeat: true });
  map.flipY = emissive.flipY = false;
  return { map, emissive };
}

/** Filet de but : mailles en losange (cordes blanches + léger voile pour la lecture de loin). */
export function netTexture() {
  const [c, g] = makeCanvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.1)';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 5;
  g.lineCap = 'square';
  g.beginPath();
  for (const o of [-64, 0, 64]) {
    g.moveTo(o, 0);
    g.lineTo(o + 64, 64);
    g.moveTo(o + 64, 0);
    g.lineTo(o, 64);
  }
  g.stroke();
  // nœuds
  g.fillStyle = '#fff';
  for (const [x, y] of [[0, 0], [64, 0], [0, 64], [64, 64], [32, 32]]) {
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
  }
  return toTexture(c, { repeat: true });
}

/** Charge une image (logo) ; résout null si indisponible. */
export function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Drapeau de l'Algérie : vert / blanc, croissant et étoile rouges. */
export function algeriaFlagTexture() {
  const W = 300;
  const H = 200;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = '#006233';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = '#ffffff';
  g.fillRect(W / 2, 0, W / 2, H);
  // croissant : disque rouge évidé par un disque décalé
  const [cc, cg] = makeCanvas(W, H);
  cg.fillStyle = '#d21034';
  cg.beginPath();
  cg.arc(W / 2, H / 2, H / 4, 0, Math.PI * 2);
  cg.fill();
  cg.globalCompositeOperation = 'destination-out';
  cg.beginPath();
  cg.arc(W / 2 + H / 16, H / 2, H / 5, 0, Math.PI * 2);
  cg.fill();
  cg.globalCompositeOperation = 'source-over';
  // étoile à 5 branches dans l'ouverture du croissant
  const sx = W / 2 + H / 9.5;
  const sy = H / 2;
  const R = H / 8;
  cg.fillStyle = '#d21034';
  cg.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? R * 0.4 : R;
    const a = Math.PI + (i * Math.PI) / 5;
    cg.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
  }
  cg.closePath();
  cg.fill();
  g.drawImage(cc, 0, 0);
  return toTexture(c);
}

/** Drapeau de la JSK : bandes jaune / vert, logo du club au centre. */
export function jskFlagTexture(logo) {
  const W = 300;
  const H = 200;
  const [c, g] = makeCanvas(W, H);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#12a14b' : '#ffd21f';
    g.fillRect((i * W) / 6, 0, W / 6 + 1, H);
  }
  if (logo) {
    const s = H * 0.86;
    g.drawImage(logo, (W - s) / 2, (H - s) / 2, s, s);
  }
  return toTexture(c);
}
