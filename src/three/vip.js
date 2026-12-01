import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sep } from './shape.js';

/* ──────────────────────────────────────────────────────────────────────────
 * Loge VIP (image de référence « zone vip ») : creusée entre la tribune basse et
 * la tribune haute, au centre de la tribune d'honneur (bloc N3, côté Nord).
 * Façade de verre en 6 panneaux coulissants (vrais objets 3D qui glissent dans
 * des logements), rang de 14 fauteuils en cuir bleu nuit groupés par deux avec
 * tables basses, plantes, mur logo, lattes de bois, éclairage LED chaud, bandeau
 * LED bleu au-dessus de la vitre.
 *
 * Repère local : x le long de la façade, y vers le haut (0 = sol de la coursive),
 * z vers le terrain (0 = plan de la façade, l'intérieur est en z < 0).
 * ────────────────────────────────────────────────────────────────────────── */
const D = THREE.MathUtils.degToRad;
const TAU = Math.PI * 2;
export const VIP = { W: 20, H: 2.65, D: 5.2 };

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Angles (rad) de la façade couvrant x ∈ [-half, half] (côté Nord, autour de 270°). */
export function vipPhiRange(o, half = VIP.W / 2 + 0.1) {
  const solve = (x) => {
    let a = D(200);
    let b = D(340);
    for (let k = 0; k < 40; k++) {
      const m = (a + b) / 2;
      if (sep(m, o).x < x) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  return [solve(-half), solve(half)];
}

/* ── Textures procédurales ──────────────────────────────────────────── */
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Cuir : grain + capitonnage horizontal surpiqué → carte de normales et de rugosité. */
function leatherMaps(S = 512) {
  const [c, g] = canvas(S, S);
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 14000; i++) {
    const v = 95 + Math.random() * 70;
    g.fillStyle = `rgba(${v},${v},${v},0.55)`;
    g.beginPath();
    g.arc(Math.random() * S, Math.random() * S, 0.8 + Math.random() * 2.6, 0, TAU);
    g.fill();
  }
  g.filter = 'blur(0.8px)';
  g.drawImage(c, 0, 0);
  g.filter = 'none';
  // capitons : sillons + surpiqûres de part et d'autre
  for (const v of [0.25, 0.5, 0.75]) {
    const y = v * S;
    const grd = g.createLinearGradient(0, y - 7, 0, y + 7);
    grd.addColorStop(0, 'rgba(128,128,128,0)');
    grd.addColorStop(0.5, 'rgba(30,30,30,0.95)');
    grd.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = grd;
    g.fillRect(0, y - 7, S, 14);
    g.fillStyle = 'rgba(190,190,190,0.9)';
    for (let x = 2; x < S; x += 9) {
      g.fillRect(x, y - 11, 5, 1.6);
      g.fillRect(x, y + 10, 5, 1.6);
    }
  }
  const src = g.getImageData(0, 0, S, S).data;
  const hgt = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const [nc, ng] = canvas(S, S);
  const [rc, rg] = canvas(S, S);
  const nd = ng.createImageData(S, S);
  const rd = rg.createImageData(S, S);
  const k = 3.2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hgt(x + 1, y) - hgt(x - 1, y)) * k;
      const dy = (hgt(x, y + 1) - hgt(x, y - 1)) * k;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      nd.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      nd.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      nd.data[i + 2] = (1 / l) * 255;
      nd.data[i + 3] = 255;
      // creux du grain un peu plus mats, sommets plus satinés
      const r = 0.36 + (0.5 - hgt(x, y)) * 0.35;
      rd.data[i] = rd.data[i + 1] = rd.data[i + 2] = Math.max(0, Math.min(255, r * 255));
      rd.data[i + 3] = 255;
    }
  }
  ng.putImageData(nd, 0, 0);
  rg.putImageData(rd, 0, 0);
  return { normal: tex(nc, { srgb: false, repeat: true }), rough: tex(rc, { srgb: false, repeat: true }) };
}

/** Lattes de bois verticales (murs latéraux). */
function woodSlatTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#20140c';
  g.fillRect(0, 0, 512, 512);
  const n = 16;
  for (let i = 0; i < n; i++) {
    const x = (i * 512) / n;
    const w = 512 / n - 6;
    const base = 0.85 + Math.random() * 0.25;
    const grd = g.createLinearGradient(x, 0, x + w, 0);
    grd.addColorStop(0, `rgb(${110 * base},${72 * base},${42 * base})`);
    grd.addColorStop(0.5, `rgb(${150 * base},${100 * base},${60 * base})`);
    grd.addColorStop(1, `rgb(${96 * base},${62 * base},${36 * base})`);
    g.fillStyle = grd;
    g.fillRect(x + 3, 0, w, 512);
    g.strokeStyle = 'rgba(60,34,16,0.35)';
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      const gx = x + 5 + Math.random() * (w - 8);
      g.moveTo(gx, 0);
      for (let y = 0; y <= 512; y += 32) g.lineTo(gx + Math.sin(y * 0.02 + k) * 1.5, y);
      g.stroke();
    }
  }
  return tex(c, { repeat: true });
}

/** Petit emblème du stade (tracé au trait) dessiné dans un contexte 2D. */
function drawStadiumIcon(g, cx, cy, w, color, lw = 3) {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.beginPath();
  g.ellipse(cx, cy, w / 2, w / 6, 0, 0, TAU);
  g.stroke();
  g.beginPath();
  g.ellipse(cx, cy - w * 0.06, w / 2.6, w / 9, 0, 0, TAU);
  g.stroke();
  // toiture : arches
  for (let i = -6; i <= 6; i++) {
    const x = cx + (i / 6) * (w / 2.2);
    g.beginPath();
    g.moveTo(x, cy - w * 0.05);
    g.lineTo(x * 0.98 + cx * 0.02, cy - w * 0.17);
    g.stroke();
  }
  g.beginPath();
  g.ellipse(cx, cy - w * 0.17, w / 2.3, w / 13, 0, Math.PI, TAU);
  g.stroke();
  g.restore();
}

/** Bandeau LED bleu au-dessus de la vitre (comme la photo). */
function bannerTexture() {
  const W = 2048;
  const H = 108;
  const [c, g] = canvas(W, H);
  const bg = g.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#0a1f8f');
  bg.addColorStop(0.5, '#06156b');
  bg.addColorStop(1, '#0b2aa8');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // traînées lumineuses en biais
  for (const [x0, a] of [
    [40, 0.55],
    [130, 0.35],
    [1780, 0.45],
    [1880, 0.6],
    [1960, 0.35],
  ]) {
    const grd = g.createLinearGradient(x0, 0, x0 + 120, 0);
    grd.addColorStop(0, 'rgba(60,170,255,0)');
    grd.addColorStop(0.5, `rgba(80,190,255,${a})`);
    grd.addColorStop(1, 'rgba(60,170,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(x0 + 60, 0);
    g.lineTo(x0 + 150, 0);
    g.lineTo(x0 + 70, H);
    g.lineTo(x0 - 20, H);
    g.closePath();
    g.fill();
  }
  drawStadiumIcon(g, 420, 58, 190, 'rgba(255,255,255,0.95)', 2.5);
  // Djurdjura au trait
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(1500, 80);
  g.lineTo(1560, 46);
  g.lineTo(1590, 62);
  g.lineTo(1640, 22);
  g.lineTo(1690, 58);
  g.lineTo(1720, 44);
  g.lineTo(1790, 80);
  g.stroke();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 44px "Segoe UI", Arial, sans-serif';
  g.fillText('STADE HOCINE AÏT AHMED', W / 2, 40);
  g.font = '500 24px "Segoe UI", Arial, sans-serif';
  if ('letterSpacing' in g) g.letterSpacing = '8px';
  g.fillText('TIZI OUZOU', W / 2, 80);
  // liseré LED
  g.fillStyle = 'rgba(90,200,255,0.95)';
  g.fillRect(0, H - 5, W, 3);
  return tex(c);
}

/** Mur du fond : panneau sombre avec l'emblème et le nom du stade. */
function logoWallTextures() {
  const W = 1024;
  const H = 384;
  const [c, g] = canvas(W, H);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2b2a2c');
  bg.addColorStop(1, '#161618');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // halo chaud du lèche-mur
  const halo = g.createRadialGradient(W / 2, 0, 10, W / 2, 0, H * 1.1);
  halo.addColorStop(0, 'rgba(255,200,130,0.35)');
  halo.addColorStop(1, 'rgba(255,200,130,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, W, H);
  const [ec, eg] = canvas(W, H);
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, W, H);
  for (const ctx of [g, eg]) {
    drawStadiumIcon(ctx, W / 2, 78, 170, '#f1e3c8', 3);
    ctx.fillStyle = '#f1e3c8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 46px "Segoe UI", Arial, sans-serif';
    ctx.fillText('STADE HOCINE AÏT AHMED', W / 2, 160);
    ctx.font = '500 24px "Segoe UI", Arial, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '9px';
    ctx.fillText('TIZI OUZOU', W / 2, 202);
  }
  return { map: tex(c), emissive: tex(ec) };
}

/** Feuille de palmier (alpha). */
function frondTexture() {
  const [c, g] = canvas(128, 512);
  g.clearRect(0, 0, 128, 512);
  g.strokeStyle = '#3f6b2a';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(64, 512);
  g.lineTo(64, 0);
  g.stroke();
  for (let y = 20; y < 500; y += 14) {
    const len = 54 * Math.sin((Math.PI * (512 - y)) / 560);
    for (const s of [-1, 1]) {
      const grd = g.createLinearGradient(64, y, 64 + s * len, y - 30);
      grd.addColorStop(0, '#356b22');
      grd.addColorStop(1, '#5d9a3a');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + s * len * 0.6, y - 18, 64 + s * len, y - 34);
      g.quadraticCurveTo(64 + s * len * 0.5, y - 8, 64, y + 6);
      g.fill();
    }
  }
  return tex(c);
}

/**
 * Ambiance lumineuse de la loge (carte d'environnement dédiée) : plafond à gorges LED
 * chaudes, murs sombres, grande baie claire côté terrain. Les matériaux intérieurs la
 * reflètent → cuir, chromes et bois éclairés « chaud » sans lampes supplémentaires.
 */
export function vipEnvScene() {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 3, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.07, 0.045, 0.03), side: THREE.BackSide }));
  scene.add(room);
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 2.2) });
  for (const z of [-2, 0, 2]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.35), strip);
    m.rotation.x = Math.PI / 2;
    m.position.set(0, 1.45, z);
    scene.add(m);
  }
  const back = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.6, 0.35) }));
  back.position.set(0, 0.6, -2.95);
  scene.add(back);
  const bay = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.75, 0.9, 1.1) }));
  bay.rotation.y = Math.PI;
  bay.position.set(0, 0, 2.95);
  scene.add(bay);
  return scene;
}

/* ── Fauteuil VIP (cuir, accoudoirs, porte-gobelets, finitions chromées) ── */
function chairParts() {
  const leather = [];
  const chrome = [];
  const dark = [];
  const emblem = [];
  const rb = (w, h, d, r, x, y, z, rx = 0) => {
    const geo = new RoundedBoxGeometry(w, h, d, 3, r);
    if (rx) geo.rotateX(rx);
    geo.translate(x, y, z);
    return geo;
  };
  const tilt = -0.16; // dossier légèrement incliné
  leather.push(rb(0.62, 0.3, 0.62, 0.06, 0, 0.27, 0)); // caisson d'assise
  leather.push(rb(0.56, 0.14, 0.56, 0.06, 0, 0.47, 0.03)); // coussin
  leather.push(rb(0.6, 0.74, 0.2, 0.08, 0, 0.86, -0.27, tilt)); // dossier
  leather.push(rb(0.5, 0.42, 0.08, 0.04, 0, 0.78, -0.15, tilt)); // coussin lombaire
  leather.push(rb(0.44, 0.2, 0.12, 0.05, 0, 1.14, -0.2, tilt)); // appui-tête
  leather.push(rb(0.54, 0.24, 0.07, 0.03, 0, 0.2, 0.32)); // repose-jambes
  for (const s of [-1, 1]) {
    leather.push(rb(0.15, 0.5, 0.66, 0.05, s * 0.37, 0.45, 0)); // accoudoir
    leather.push(rb(0.17, 0.07, 0.6, 0.03, s * 0.37, 0.72, -0.01)); // manchette rembourrée
    const ring = new THREE.TorusGeometry(0.043, 0.007, 8, 24);
    ring.rotateX(Math.PI / 2);
    ring.translate(s * 0.37, 0.757, 0.21);
    chrome.push(ring); // porte-gobelet
    const cup = new THREE.CylinderGeometry(0.04, 0.035, 0.03, 20);
    cup.translate(s * 0.37, 0.745, 0.21);
    dark.push(cup);
    const trim = new THREE.BoxGeometry(0.006, 0.025, 0.56);
    trim.translate(s * 0.447, 0.52, 0);
    chrome.push(trim); // filet chromé
  }
  const base = new THREE.BoxGeometry(0.64, 0.05, 0.58);
  base.translate(0, 0.025, 0);
  dark.push(base);
  const kick = new THREE.BoxGeometry(0.6, 0.018, 0.012);
  kick.translate(0, 0.055, 0.29);
  chrome.push(kick);
  const em = new THREE.CircleGeometry(0.05, 24);
  em.rotateX(tilt);
  em.translate(0, 1.145, -0.137);
  emblem.push(em);
  return {
    leather: mergeGeometries(leather),
    chrome: mergeGeometries(chrome),
    dark: mergeGeometries(dark),
    emblem: mergeGeometries(emblem),
  };
}

/**
 * Construit la loge. Renvoie refs.vip = { group, setOpen(k), path(p) }.
 * - setOpen(k) : 0 = vitres fermées, 1 = panneaux rangés dans leurs logements
 * - path(p) : position / cible de caméra le long du parcours au scroll (0 → 1)
 */
export function buildVipLounge(root, refs, { low, o, y0, blockId = 'N3' }) {
  const { W, H } = VIP;
  const DEP = VIP.D;
  const f = sep(D(270), o);
  const g = new THREE.Group();
  g.position.set(0, y0, f.y);
  root.add(g);
  const add = (mesh, x, y, z) => {
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };

  /* Matériaux -------------------------------------------------------- */
  const interior = []; // matériaux éclairés par l'ambiance chaude de la loge
  const I = (m) => (interior.push(m), m);
  const { normal: lNormal, rough: lRough } = leatherMaps(low ? 256 : 512);
  lNormal.repeat.set(1, 1);
  const leatherParams = {
    color: 0x1a2240,
    roughness: 1,
    roughnessMap: lRough,
    normalMap: lNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    metalness: 0,
  };
  const leatherMat = I(low
    ? new THREE.MeshStandardMaterial(leatherParams)
    : new THREE.MeshPhysicalMaterial({ ...leatherParams, clearcoat: 0.35, clearcoatRoughness: 0.32, sheen: 0.4, sheenColor: new THREE.Color(0x5a6ca8), sheenRoughness: 0.55 }));
  const chromeMat = I(new THREE.MeshStandardMaterial({ color: 0xe3e7ec, metalness: 1, roughness: 0.16 }));
  const darkMat = I(new THREE.MeshStandardMaterial({ color: 0x14161b, metalness: 0.55, roughness: 0.38 }));
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, metalness: 0.85, roughness: 0.32 });
  const warm = (k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.55).multiplyScalar(k), toneMapped: false });
  // sans lampes ponctuelles (mobile), l'intérieur reçoit une lueur chaude dans ses matériaux
  const glowWarm = low ? 0.1 : 0;

  /* Coque : sol, plafond, murs ---------------------------------------- */
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, DEP + 0.2),
    I(new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.32, metalness: 0.1, emissive: 0x2a1708, emissiveIntensity: glowWarm }))
  );
  floor.rotation.x = -Math.PI / 2;
  add(floor, 0, 0.012, -DEP / 2 + 0.1);
  const ceilMat = I(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.85, side: THREE.DoubleSide }));
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, DEP), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  add(ceil, 0, H, -DEP / 2);
  // caisson central plus haut (faux plafond), éclairé par des gorges LED
  const recess = new THREE.Mesh(new THREE.BoxGeometry(W - 3, 0.12, DEP - 2.4), ceilMat);
  add(recess, 0, H - 0.06, -DEP / 2 - 0.2);
  const cove = warm(2.4);
  for (const z of [-1.0, -DEP + 0.6]) add(new THREE.Mesh(new THREE.BoxGeometry(W - 3, 0.025, 0.05), cove), 0, H - 0.135, z);
  for (const x of [-(W - 3) / 2, (W - 3) / 2]) add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, DEP - 2.4), cove), x, H - 0.135, -DEP / 2 - 0.2);
  // spots encastrés
  const spotGeo = new THREE.CircleGeometry(0.055, 18);
  spotGeo.rotateX(Math.PI / 2);
  const spots = new THREE.InstancedMesh(spotGeo, warm(3), 2 * 16);
  const dm = new THREE.Object3D();
  let si = 0;
  for (const z of [-0.55, -DEP + 0.35]) {
    for (let i = 0; i < 16; i++) {
      dm.position.set(-W / 2 + 0.8 + (i * (W - 1.6)) / 15, H - 0.004, z);
      dm.updateMatrix();
      spots.setMatrixAt(si++, dm.matrix);
    }
  }
  g.add(spots);

  const wood = woodSlatTexture();
  const woodMat = (rx) => {
    const t = wood.clone();
    t.repeat.set(rx, 1);
    t.needsUpdate = true;
    return I(new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, emissive: 0x3a1c08, emissiveIntensity: glowWarm * 1.5 }));
  };
  // mur du fond : panneau logo au centre, lattes de bois de part et d'autre, filets LED verticaux
  const LW = 7.2;
  const { map: wallMap, emissive: wallEm } = logoWallTextures();
  const logoWall = new THREE.Mesh(
    new THREE.PlaneGeometry(LW, H),
    I(new THREE.MeshStandardMaterial({ map: wallMap, emissiveMap: wallEm, emissive: 0xffd9a8, emissiveIntensity: 0.9, roughness: 0.7 }))
  );
  add(logoWall, 0, H / 2, -DEP);
  const sideW = (W - LW) / 2;
  for (const s of [-1, 1]) {
    add(new THREE.Mesh(new THREE.PlaneGeometry(sideW, H), woodMat(sideW / 2.2)), s * (LW / 2 + sideW / 2), H / 2, -DEP + 0.01);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.04, H - 0.1, 0.03), warm(2.6)), s * (LW / 2 + 0.03), H / 2, -DEP + 0.03);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.04, H - 0.1, 0.03), warm(2.2)), s * (LW / 2 + sideW * 0.55), H / 2, -DEP + 0.03);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(DEP, H), woodMat(DEP / 2.2));
    side.rotation.y = -s * (Math.PI / 2);
    add(side, s * (W / 2), H / 2, -DEP / 2);
  }

  /* Fauteuils : 7 paires, tables basses entre les paires ---------------- */
  const parts = chairParts();
  const emblemTex = (() => {
    const [c, eg] = canvas(128, 128);
    eg.fillStyle = '#10162c';
    eg.fillRect(0, 0, 128, 128);
    drawStadiumIcon(eg, 64, 70, 96, '#dfe6f5', 4);
    return tex(c);
  })();
  const seatsX = [];
  const PAIR = 2.63;
  for (let k = 0; k < 7; k++) for (const s of [-1, 1]) seatsX.push((k - 3) * PAIR + s * 0.47);
  const zc = -2.1;
  const mk = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, seatsX.length);
    seatsX.forEach((x, i) => {
      dm.position.set(x, 0, zc);
      dm.rotation.set(0, 0, 0);
      dm.updateMatrix();
      m.setMatrixAt(i, dm.matrix);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    g.add(m);
    return m;
  };
  const chairMesh = mk(parts.leather, leatherMat);
  // couleur par fauteuil (survol / sélection)
  const white = new THREE.Color(1, 1, 1);
  seatsX.forEach((x, i) => chairMesh.setColorAt(i, white));
  chairMesh.instanceColor.needsUpdate = true;
  // places de la loge (monde) : centre de l'assise + normale sortante (vers le fond de la loge)
  const chairs = seatsX.map((x, i) => ({ i, pos: new THREE.Vector3(x, y0 + 0.5, f.y + zc), n: new THREE.Vector2(0, -1) }));
  mk(parts.chrome, chromeMat);
  mk(parts.dark, darkMat);
  mk(parts.emblem, I(new THREE.MeshStandardMaterial({ map: emblemTex, roughness: 0.5 })));

  // tables basses : pied chromé, plateau en verre fumé, petit bouquet blanc
  const tableMat = I(new THREE.MeshPhysicalMaterial({ color: 0x0f1114, roughness: 0.08, metalness: 0.3, clearcoat: low ? 0 : 1 }));
  const vaseMat = I(new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.3 }));
  const leafMat = I(new THREE.MeshStandardMaterial({ color: 0x3f7a2c, roughness: 0.7 }));
  const flowerMat = I(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.05 }));
  for (let k = 0; k < 6; k++) {
    const x = (k - 2.5) * PAIR;
    const t = new THREE.Group();
    t.position.set(x, 0, zc + 0.08);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 40), tableMat);
    top.position.y = 0.56;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.54, 12), chromeMat);
    leg.position.y = 0.28;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.02, 32), chromeMat);
    foot.position.y = 0.01;
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.12, 20), vaseMat);
    vase.position.y = 0.635;
    t.add(top, leg, foot, vase);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const lf = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), leafMat);
      lf.position.set(Math.cos(a) * 0.05, 0.72, Math.sin(a) * 0.05);
      lf.scale.set(1, 0.6, 1);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), flowerMat);
      fl.position.set(Math.cos(a + 0.4) * 0.035, 0.76 + (i % 2) * 0.02, Math.sin(a + 0.4) * 0.035);
      t.add(lf, fl);
    }
    g.add(t);
  }

  // plantes en pot aux deux extrémités
  const frond = frondTexture();
  const frondMat = I(new THREE.MeshStandardMaterial({ map: frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }));
  const frondGeo = new THREE.PlaneGeometry(0.34, 1.15, 1, 8);
  {
    const p = frondGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = (p.getY(i) + 0.575) / 1.15;
      p.setZ(i, v * v * 0.45); // feuille qui retombe
    }
    frondGeo.translate(0, 0.575, 0);
    frondGeo.computeVertexNormals();
  }
  const potMat = I(new THREE.MeshStandardMaterial({ color: 0x232427, roughness: 0.5, metalness: 0.2 }));
  for (const s of [-1, 1]) {
    const pl = new THREE.Group();
    pl.position.set(s * (W / 2 - 0.75), 0, zc - 0.2);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.6, 28), potMat);
    pot.position.y = 0.3;
    pl.add(pot);
    for (let i = 0; i < 13; i++) {
      const lf = new THREE.Mesh(frondGeo, frondMat);
      lf.position.y = 0.55;
      lf.rotation.set(-0.35 - (i % 3) * 0.22, (i / 13) * TAU, 0, 'YXZ');
      pl.add(lf);
    }
    g.add(pl);
  }

  /* Façade : châssis fixe + 6 panneaux coulissants ---------------------- */
  const frameZ = -0.12;
  const noCast = (m) => {
    m.userData.noCast = true;
    return m;
  };
  add(noCast(new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.16, 0.22), steelMat)), 0, H - 0.08, frameZ); // traverse haute
  add(noCast(new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.08, 0.24), steelMat)), 0, 0.04, frameZ); // seuil
  for (const s of [-1, 1]) add(noCast(new THREE.Mesh(new THREE.BoxGeometry(0.14, H, 0.24), steelMat)), s * (W / 2 + 0.07), H / 2, frameZ);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f2f6,
    metalness: 0,
    roughness: 0.03,
    transparent: true,
    opacity: 0.2,
    envMapIntensity: 1.8,
    specularIntensity: 1,
    ior: 1.52,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  // 14 panneaux = 7 paires, une paire devant chaque paire de fauteuils
  const PN = 14;
  const PAIRS = PN / 2;
  const pw = W / PN;
  const ph = H - 0.2;
  const panels = [];
  const paneGeo = new THREE.PlaneGeometry(pw - 0.05, ph - 0.06);
  const stileGeo = new THREE.BoxGeometry(0.04, ph, 0.05);
  const railGeo = new THREE.BoxGeometry(pw, 0.055, 0.05);
  const handleGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.8, 10);
  const slideRoot = new THREE.Group();
  slideRoot.userData.dynamic = true; // matrices mises à jour (les autres objets sont figés)
  g.add(slideRoot);
  for (let i = 0; i < PN; i++) {
    const pair = Math.floor(i / 2);
    const leftLeaf = i % 2 === 0; // vantail gauche de sa paire (glisse vers la gauche)
    const half = i < PN / 2;
    const rank = half ? i : PN - 1 - i; // 0 = au bord … 6 = au centre (rangement complet)
    const panel = new THREE.Group();
    const pane = new THREE.Mesh(paneGeo, glassMat);
    pane.renderOrder = 3;
    panel.add(pane);
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(stileGeo, steelMat);
      st.position.x = sx * (pw / 2 - 0.02);
      panel.add(noCast(st));
    }
    for (const sy of [-1, 1]) {
      const rl = new THREE.Mesh(railGeo, steelMat);
      rl.position.y = sy * (ph / 2 - 0.028);
      panel.add(noCast(rl));
    }
    // poignées au centre de chaque paire
    const handle = new THREE.Mesh(handleGeo, chromeMat);
    handle.position.set((leftLeaf ? 1 : -1) * (pw / 2 - 0.1), -0.15, 0.05);
    panel.add(noCast(handle));
    const x0 = -W / 2 + pw * (i + 0.5);
    // rails : vantaux gauches devant, vantaux droits derrière → ils glissent l'un sur l'autre
    const zPair = frameZ + (leftLeaf ? 0.03 : -0.05);
    const zRank = frameZ + 0.05 - rank * 0.045;
    panel.position.set(x0, 0.1 + ph / 2, zPair);
    panels.push({
      panel,
      x0,
      pair,
      rank,
      zPair,
      zRank,
      slide: (leftLeaf ? -1 : 1) * pw * 0.94, // ouverture de la paire : un à gauche, un à droite
      pocket: (half ? -1 : 1) * (pw * (rank + 1) + 0.08), // rangement complet (parcours VIP)
    });
    slideRoot.add(panel);
  }
  const pairK = new Float32Array(PAIRS);
  let allK = 0;
  const applyPanels = () => {
    for (const p of panels) {
      // rangement complet : les panneaux du centre partent les premiers
      const delay = (6 - p.rank) * 0.035;
      const t = smooth(delay, delay + 0.75, allK);
      const k = smooth(0, 1, pairK[p.pair]) * (1 - t);
      p.panel.position.x = p.x0 + p.pocket * t + p.slide * k;
      p.panel.position.z = p.zPair + (p.zRank - p.zPair) * smooth(0, 0.12, t);
    }
  };
  /** Ouverture complète (parcours au scroll) : 0 → 1. */
  const setOpen = (k) => {
    allK = k;
    applyPanels();
  };
  /** Ouverture d'une paire (0 → 1) : vantail gauche vers la gauche, vantail droit vers la droite. */
  const setPair = (pair, k) => {
    if (pair < 0 || pair >= PAIRS) return;
    pairK[pair] = k;
    applyPanels();
  };
  /** Paire de vitres devant un fauteuil. */
  const pairOfChair = (i) => Math.min(PAIRS - 1, Math.max(0, Math.floor((seatsX[i] + W / 2) / (2 * pw))));
  setOpen(0);

  /* Bandeau LED bleu au-dessus de la vitre ------------------------------ */
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(W + 1.4, 1.05), new THREE.MeshBasicMaterial({ map: bannerTexture(), toneMapped: false }));
  banner.material.color.setScalar(1.05);
  add(noCast(banner), 0, H + 0.53, 0.07);
  add(noCast(new THREE.Mesh(new THREE.BoxGeometry(W + 1.4, 0.035, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.8, 1).multiplyScalar(2), toneMapped: false }))), 0, H + 0.01, 0.08);

  /* Garde-corps inox au bord de la coursive ----------------------------- */
  const railZ = o - 11.55; // haut de la tribune basse
  const inox = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, metalness: 0.9, roughness: 0.25 });
  const posts = Math.round((W + 2) / 1.6);
  const postGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 10);
  postGeo.translate(0, 0.5, 0);
  const postMesh = new THREE.InstancedMesh(postGeo, inox, posts + 1);
  for (let i = 0; i <= posts; i++) {
    dm.position.set(-(W + 2) / 2 + (i * (W + 2)) / posts, 0, railZ);
    dm.rotation.set(0, 0, 0);
    dm.updateMatrix();
    postMesh.setMatrixAt(i, dm.matrix);
  }
  g.add(postMesh);
  for (const y of [1.0, 0.5]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(y > 0.9 ? 0.028 : 0.015, y > 0.9 ? 0.028 : 0.015, W + 2, 12), inox);
    r.rotation.z = Math.PI / 2;
    add(r, 0, y, railZ);
  }

  /* Éclairage intérieur chaud (ordinateur) ------------------------------ */
  if (!low) {
    for (const x of [-5.2, 5.2]) {
      const l = new THREE.PointLight(0xffc68e, 7, 10, 2);
      add(l, x, H - 0.45, -2.4);
    }
  }

  /* Parcours de caméra au scroll (repère local → monde) ------------------- */
  const L = (x, y, z) => new THREE.Vector3(x, y + y0, z + f.y);
  const posCurve = new THREE.CatmullRomCurve3([L(17, 30, 68), L(5, 6.4, 25), L(1.4, 2.15, 7.2), L(1.75, 1.45, -0.35), L(0.95, 1.18, -1.12)], false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3([L(0, 2.2, -1), L(0, 1.6, -1.6), L(0, 1.4, -2.1), L(-0.25, 0.78, -2.1), L(-0.45, 0.7, -2.15)], false, 'centripetal');
  // étapes : approche / ouverture des vitres / entrée / fauteuils
  const KP = [0, 0.3, 0.65, 0.85, 1];
  const toT = (p) => {
    for (let i = 0; i < 4; i++) {
      if (p <= KP[i + 1]) return (i + (p - KP[i]) / (KP[i + 1] - KP[i])) / 4;
    }
    return 1;
  };
  const out = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  const path = (p) => {
    const t = toT(clamp01(p));
    posCurve.getPoint(t, out.pos);
    tgtCurve.getPoint(t, out.target);
    return out;
  };

  /* Détection : tout le volume de la loge (survol → vitres ouvertes, clic → fauteuil) */
  const hit = new THREE.Mesh(new THREE.BoxGeometry(W, 3.6, DEP + 1.7), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, 1.8, (1.7 - DEP) / 2);
  hit.userData = { zone: 'nord', block: blockId, vip: true };
  g.add(hit);
  refs.hitTargets.push(hit);

  refs.vip = { group: g, setOpen, setPair, pairOfChair, pairs: PAIRS, path, openAt: (p) => smooth(0.3, 0.64, p), interior, chairMesh, chairs, blockId };
  return refs.vip;
}
