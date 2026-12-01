import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ZONES, BLOCKS, CATEGORIES } from '../data/zones.js';
import {
  pitchTexture,
  ledTexture,
  facadeTexture,
  vipTexture,
  floodTexture,
  signTexture,
  glowTexture,
  ScreenBoard,
  glassFacadeTextures,
  loadImage,
  algeriaFlagTexture,
  jskFlagTexture,
  netTexture,
  grassDetailTexture,
  concreteTexture,
} from './textures.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildRoof } from './roof.js';
import { buildVipLounge, vipPhiRange } from './vip.js';
import { buildStreets } from './streets.js';
import { SITE_PHOTO, SITE_EXTEND, SITE_GATE, PHOTO_SUN_DIR, photoToWorld, buildPhotoGround, buildPhotoTrees, photoSky } from './site.js';

const D = THREE.MathUtils.degToRad;
const TAU = Math.PI * 2;

import { A0, B0, NEXP, sep, outward, perimeter, buildStrip } from './shape.js';
export { A0, B0, sep, outward, buildStrip };

/* ── Profil des tribunes ──────────────────────────────────────────────── */
export const LOWER = { start: 0.6, rows: 12, depth: 0.9, rise: 0.45, base: 1.2 };
export const UPPER = { start: 14.4, rows: 14, depth: 0.9, rise: 0.6, base: 10.2 };
const CONCOURSE_Y = LOWER.base + LOWER.rows * LOWER.rise; // 6.6
const TOP_O = UPPER.start + UPPER.rows * UPPER.depth; // 27.0
const TOP_Y = UPPER.base + (UPPER.rows - 1) * UPPER.rise; // 18.0
const WALL_Y = 21.5;
const FACADE_O = 27.6;

/** Ouverture des tunnels sous la tribune basse : hauteur libre, palier au-dessus, profondeur. */
const PORTAL = { h: 2.7, y: LOWER.base + 4 * LOWER.rise, o: LOWER.start + 5 * LOWER.depth, rows: 5, back: 9 };
/** deg = position sur l'anneau (90° = Sud, 270° = Nord) ; half = demi-largeur (m) ; main = tunnel des joueurs. */
const TUNNELS = [
  { deg: 90, half: 2.6, main: true },
  { deg: 270, half: 2.6, main: true },
  // face à chaque drapeau de corner (point de la tribune le plus proche du corner)
  { deg: 33.4, half: 2, main: false },
  { deg: 146.6, half: 2, main: false },
  { deg: 213.4, half: 2, main: false },
  { deg: 326.6, half: 2, main: false },
];

/** Angle atteint en parcourant `len` mètres le long du bord de la tribune (o = 0) depuis phi. */
function phiAtArc(phi, len, o = 0) {
  const h = D(0.02) * Math.sign(len);
  let acc = 0;
  let p = sep(phi, o);
  while (acc < Math.abs(len)) {
    const q = sep(phi + h, o);
    acc += p.distanceTo(q);
    p = q;
    phi += h;
  }
  return phi;
}

/** Longueur d'arc entre deux angles à la distance o. */
function arcLength(p0, p1, o) {
  let L = 0;
  let prev = sep(p0, o);
  for (let k = 1; k <= 24; k++) {
    const p = sep(p0 + ((p1 - p0) * k) / 24, o);
    L += p.distanceTo(prev);
    prev = p;
  }
  return L;
}

/** Polygone vertical (o, y) posé sur le rayon d'angle phi (parois latérales des tunnels). */
function rayShape(phi, pts) {
  const shape = new THREE.Shape(pts.map(([o, y]) => new THREE.Vector2(o, y)));
  const geo = new THREE.ShapeGeometry(shape);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const o = pos.getX(i);
    const y = pos.getY(i);
    const p = sep(phi, o);
    pos.setXYZ(i, p.x, y, p.y);
  }
  geo.computeVertexNormals();
  return geo;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Tunnels creusés sous la tribune basse : ouverture encadrée vert / jaune, couloir éclairé
 * (sol, parois, plafond lumineux, fond avec porte lumineuse), palier vitré au-dessus.
 * Tunnels des joueurs : galerie télescopique en arceaux jusqu'au bord de la pelouse.
 */
function buildTunnels(root, tunnels, { low }) {
  const H = PORTAL.h;
  const Y = PORTAL.y;
  const B = PORTAL.back;
  const DS = THREE.DoubleSide;
  const green = new THREE.MeshStandardMaterial({ color: 0x0f8f45, roughness: 0.42, metalness: 0.15, side: DS });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.4, metalness: 0.1, side: DS });
  // le couloir est éclairé de l'intérieur (néons) : une part d'émissif garde les teintes à l'ombre
  const floor = new THREE.MeshStandardMaterial({ color: 0x35503f, roughness: 0.92, emissive: 0x1d2a22, side: DS });
  const ceil = new THREE.MeshStandardMaterial({ color: 0x4a5250, roughness: 0.8, emissive: 0x2a302e, side: DS });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe4e6, roughness: 0.25, metalness: 0.85, side: DS });
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfd8e2, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, side: DS, depthWrite: false });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff1d0, toneMapped: false, side: DS });
  lamp.color.multiplyScalar(1.6);
  // parois : soubassement vert, filet jaune, enduit blanc (uv = mètres, 3 m de haut)
  const wallTex = canvasTex(4, 128, (g, w, h) => {
    const yPx = (y) => h - (y / 3) * h;
    g.fillStyle = '#eef0ec';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0f8f45';
    g.fillRect(0, yPx(1.1), w, h - yPx(1.1));
    g.fillStyle = '#f2c014';
    g.fillRect(0, yPx(1.22), w, yPx(1.1) - yPx(1.22));
  });
  wallTex.repeat.set(1, 1 / 3);
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  const wall = new THREE.MeshStandardMaterial({ map: wallTex, emissiveMap: wallTex, emissive: 0xffffff, emissiveIntensity: 0.38, roughness: 0.6, side: DS });
  // fond du couloir : porte lumineuse vers les vestiaires
  const backTex = canvasTex(256, 128, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#20262a');
    grd.addColorStop(1, '#2c3431');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    const dw = w * 0.36;
    const dh = h * 0.82;
    const x = (w - dw) / 2;
    const y = h - dh;
    const lg = g.createLinearGradient(0, y, 0, h);
    lg.addColorStop(0, '#fff6e0');
    lg.addColorStop(1, '#d8cfb4');
    g.fillStyle = lg;
    g.fillRect(x, y, dw, dh);
    g.fillStyle = '#0f8f45';
    g.fillRect(x - 6, y - 6, dw + 12, 6);
  });
  const backMat = new THREE.MeshBasicMaterial({ map: backTex, side: DS });

  const add = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    if (!cast) m.userData.noCast = true;
    root.add(m);
    return m;
  };
  for (const t of tunnels) {
    const { p0, p1, phi } = t;
    const stp = { step: D(0.5) };
    // couloir : sol, plafond, fond, parois latérales
    add(buildStrip([[0, 0.06], [B, 0.06]], p0, p1, stp), floor, false);
    add(buildStrip([[B, H], [0, H]], p0, p1, stp), ceil);
    add(buildStrip([[B, 0], [B, H]], p0, p1, { step: D(0.5), uScale: 1 / arcLength(p0, p1, B), vNormalize: true }), backMat, false);
    for (const e of [p0, p1]) add(rayShape(e, [[0, 0], [B, 0], [B, H], [PORTAL.o, H], [PORTAL.o, PORTAL.y], [0, PORTAL.y]]), wall);
    // plafond lumineux : deux rampes LED
    for (const k of [-0.3, 0.3]) {
      const c = phiAtArc(phi, k * t.half * 1.4);
      add(buildStrip([[0.4, H - 0.02], [B - 0.4, H - 0.02]], phiAtArc(c, -0.09), phiAtArc(c, 0.09), stp), lamp, false);
    }
    // encadrement : piliers verts, linteau vert souligné de jaune
    const f0 = phiAtArc(p0, -0.35);
    const f1 = phiAtArc(p1, 0.35);
    for (const [a, b] of [[f0, p0], [p1, f1]]) add(buildStrip([[-0.08, 0], [-0.08, Y + 0.08], [0.02, Y + 0.08]], a, b, stp), green);
    add(buildStrip([[-0.08, H - 0.02], [-0.08, Y + 0.08]], f0, f1, stp), green);
    add(buildStrip([[-0.1, H - 0.02], [-0.1, H + 0.09]], f0, f1, stp), yellow);
    // palier au-dessus : garde-corps vitré, main courante chromée
    const RY = Y + 1.05;
    add(buildStrip([[0.08, Y], [0.08, RY]], p0, p1, stp), glass, false);
    add(buildStrip([[0.03, RY], [0.03, RY + 0.06], [0.13, RY + 0.06], [0.13, RY]], p0, p1, stp), chrome);
    for (const e of [p0, p1]) {
      add(rayShape(e, [[0.08, Y], [PORTAL.o, Y], [PORTAL.o, RY], [0.08, RY]]), glass, false);
      add(rayShape(e, [[0.03, RY], [PORTAL.o, RY], [PORTAL.o, RY + 0.06], [0.03, RY + 0.06]]), chrome);
    }

    // galerie : télescopique (4 sections) pour les joueurs, auvent court aux corners
    const p = sep(phi, 0);
    const n = outward(phi, 0);
    const grp = new THREE.Group();
    grp.position.set(p.x, 0, p.y);
    grp.rotation.y = Math.atan2(n.x, n.y); // +z local = vers la tribune, -z = vers la pelouse
    const sections = t.main ? 4 : 1;
    const secLen = t.main ? 1.75 : 1.3;
    for (let i = 0; i < sections; i++) {
      const W = (t.main ? 4.5 : 3.4) - i * 0.14;
      const Hs = (t.main ? 2.62 : 2.5) - i * 0.07;
      const zFront = 0.1 - i * (secLen - 0.15) - secLen; // avant de la section (côté pelouse)
      const shell = new THREE.Mesh(archGeometry(W, Hs, 0.07, secLen, low), green);
      shell.position.z = zFront;
      grp.add(shell);
      // cerclage jaune à l'avant de chaque section
      const ring = new THREE.Mesh(archGeometry(W + 0.06, Hs + 0.04, 0.1, 0.12, low), yellow);
      ring.position.z = zFront - 0.01;
      grp.add(ring);
      // nervures chromées
      for (const f of [0.4, 0.75]) {
        const rib = new THREE.Mesh(archGeometry(W + 0.02, Hs + 0.015, 0.05, 0.06, low), chrome);
        rib.position.z = zFront + secLen * f;
        grp.add(rib);
      }
      if (t.main) {
        // roulettes : la galerie se replie le long du sol
        for (const sx of [-1, 1]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10), chrome);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set((sx * (W - 0.1)) / 2, 0.09, zFront + 0.25);
          grp.add(wheel);
        }
      }
    }
    // tapis foncé jusqu'à la sortie
    const len = sections * (secLen - 0.15) + 0.35;
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(t.main ? 3.8 : 2.8, len), floor);
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(0, 0.075, -len / 2 + 0.1);
    mat.userData.noCast = true;
    grp.add(mat);
    root.add(grp);
  }
}

/** Cylindre (tube) de a à b, sans uv, prêt à fusionner. */
function rodGeometry(a, b, r, seg = 6) {
  const d = new THREE.Vector3().subVectors(b, a);
  const geo = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  geo.deleteAttribute('uv');
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  geo.applyQuaternion(q);
  const m = a.clone().addScaledVector(d, 0.5);
  geo.translate(m.x, m.y, m.z);
  return geo;
}

/**
 * Escaliers des allées : sur chaque rang de gradin, une demi-marche (2 marches par rang,
 * comme dans un vrai stade), nez de marche jaunes et main courante centrale avec potelets.
 */
function buildAisleStairs(root, { profile, aisles, mat, low }) {
  const AW = 1.12; // largeur de l'allée
  const treads = [];
  for (let k = 0; k + 2 < profile.length; k++) {
    const [oA, yA] = profile[k];
    const [oB, yB] = profile[k + 1];
    const [oC, yC] = profile[k + 2];
    const rise = yC - yB;
    if (Math.abs(yA - yB) < 1e-6 && oB > oA && Math.abs(oC - oB) < 1e-6 && rise > 0 && rise < 0.7) treads.push({ oA, oB, y: yA, rise });
  }
  const nose = new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.5 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd9dee0, roughness: 0.3, metalness: 0.8 });
  const steps = [];
  const noses = [];
  const rods = [];
  const dummy = new THREE.Object3D();
  const place = (list, phi, o, y, w, h, d) => {
    const p = sep(phi, o);
    const n = outward(phi, o);
    dummy.position.set(p.x, y, p.y);
    dummy.rotation.set(0, Math.atan2(n.x, n.y), 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };
  const Y0 = 0.03; // l'allée peinte est posée 3 cm au-dessus du béton
  for (const { phi, minO } of aisles) {
    const tiers = [[], []];
    for (const t of treads) {
      if (t.oA < minO - 1e-6) continue;
      const half = Math.min(0.45, (t.oB - t.oA) / 2);
      const o0 = t.oB - half;
      // demi-marche à l'arrière du giron
      place(steps, phi, (o0 + t.oB) / 2, t.y + Y0 + t.rise / 4, AW, t.rise / 2, t.oB - o0);
      // nez de marche (bord avant de la demi-marche et du giron)
      place(noses, phi, o0 + 0.03, t.y + Y0 + t.rise / 2 + 0.006, AW + 0.004, 0.016, 0.06);
      place(noses, phi, t.oA + 0.03, t.y + Y0 + 0.006, AW + 0.004, 0.016, 0.06);
      tiers[t.y < UPPER.base - 0.1 ? 0 : 1].push(t);
    }
    // main courante centrale, parallèle à la pente de chaque tribune
    for (const list of tiers) {
      if (list.length < 3) continue;
      const H = 0.95;
      const at = (t, f) => {
        const o = t.oA + (t.oB - t.oA) * f;
        const p = sep(phi, o);
        return new THREE.Vector3(p.x, t.y + Y0 + t.rise * 0.25 + H, p.y);
      };
      const first = list[0];
      const last = list[list.length - 1];
      const a = at(first, 0.55);
      const b = at(last, 0.55);
      rods.push(rodGeometry(a, b, 0.024, low ? 5 : 8));
      list.forEach((t, i) => {
        if (i % 3 !== 0 && i !== list.length - 1) return;
        const top = at(t, 0.3);
        const p = sep(phi, t.oA + (t.oB - t.oA) * 0.3);
        rods.push(rodGeometry(new THREE.Vector3(p.x, t.y + Y0, p.y), top, 0.018, low ? 4 : 6));
      });
    }
  }
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const addInst = (list, m) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(cube, m, list.length);
    list.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    root.add(im);
  };
  addInst(steps, mat);
  addInst(noses, nose);
  if (rods.length) root.add(new THREE.Mesh(mergeGeometries(rods), chrome));
}

/**
 * Bancs de touche (remplaçants + staff), d'après la photo : coque vitrée cintrée sur arceaux
 * en aluminium, plancher en gazon synthétique sur châssis à roulettes, sièges baquets
 * (assise et dossier rembourrés, appui-tête). Les 2 sièges côté ligne médiane (entraîneur,
 * adjoint) sont jaunes, les autres verts.
 */
export const DUGOUT = { seats: 14, pitch: 0.6, cx: 9.4, z: 41.75 };
function buildDugouts(root, { low }) {
  const L = DUGOUT.seats * DUGOUT.pitch + 0.5;
  const alu = new THREE.MeshStandardMaterial({ color: 0xc8cdd0, roughness: 0.32, metalness: 0.85 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xdcebf0, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false });
  const turf = new THREE.MeshStandardMaterial({ color: 0x2c7d37, roughness: 1 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.02 });
  // profil de la coque (z, y) : dos vertical, toit cintré, lèvre avant (+z = vers la pelouse)
  const arcPts = [
    [-0.86, 0.14],
    [-0.88, 1.15],
    [-0.8, 1.7],
    [-0.5, 2.02],
    [0.0, 2.14],
    [0.5, 2.1],
    [0.86, 1.94],
  ].map(([z, y]) => new THREE.Vector2(z, y));
  const arc2 = new THREE.SplineCurve(arcPts);
  const arc = arc2.getSpacedPoints(low ? 12 : 24);

  // siège baquet (pièces arrondies) + pied
  const RB = (w, h, d, r, x, y, z, rx = 0) => {
    const g = new RoundedBoxGeometry(w, h, d, low ? 1 : 2, r);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    return g;
  };
  const recline = -0.16;
  const seatParts = [
    RB(0.5, 0.11, 0.48, 0.045, 0, 0.5, 0.02),
    RB(0.07, 0.07, 0.44, 0.03, -0.22, 0.575, 0.02),
    RB(0.07, 0.07, 0.44, 0.03, 0.22, 0.575, 0.02),
    RB(0.48, 0.6, 0.11, 0.045, 0, 0.86, -0.23, recline),
    RB(0.08, 0.52, 0.13, 0.035, -0.23, 0.84, -0.2, recline),
    RB(0.08, 0.52, 0.13, 0.035, 0.23, 0.84, -0.2, recline),
    RB(0.32, 0.2, 0.1, 0.045, 0, 1.3, -0.3, recline),
  ];
  const seatGeo = mergeGeometries(seatParts);
  const legParts = [new THREE.CylinderGeometry(0.035, 0.045, 0.3, 10).translate(0, 0.3, -0.02), new THREE.BoxGeometry(0.3, 0.02, 0.26).translate(0, 0.155, -0.02)];
  legParts.forEach((g) => g.deleteAttribute('uv'));
  const legGeo = mergeGeometries(legParts);

  const GREEN = new THREE.Color('#14a04a');
  const YELLOW = new THREE.Color('#f2c014');
  for (const side of [-1, 1]) {
    const grp = new THREE.Group();
    grp.position.set(side * DUGOUT.cx, 0, DUGOUT.z);
    grp.rotation.y = Math.PI; // +z local → vers la pelouse (−z monde)
    // châssis + plancher gazon + roulettes
    const base = new THREE.Mesh(new THREE.BoxGeometry(L, 0.12, 1.78), alu);
    base.position.set(0, 0.07, 0.02);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(L - 0.08, 0.025, 1.7), turf);
    floor.position.set(0, 0.14, 0.02);
    grp.add(base, floor);
    for (const x of [-L / 2 + 0.25, L / 2 - 0.25])
      for (const z of [-0.7, 0.75]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12), alu);
        w.rotation.z = Math.PI / 2;
        w.position.set(x, 0.06, z);
        grp.add(w);
      }
    // coque vitrée (polycarbonate)
    const pos = [];
    const idx = [];
    arc.forEach((p, i) => {
      pos.push(-L / 2, p.y, p.x, L / 2, p.y, p.x);
      if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
    });
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    shellGeo.setIndex(idx);
    shellGeo.computeVertexNormals();
    const shell = new THREE.Mesh(shellGeo, glass);
    shell.renderOrder = 2;
    grp.add(shell);
    // flancs vitrés
    const sidePts = [...arc.map((p) => [p.x, p.y]), [0.3, 0.9], [-0.2, 0.14]];
    const sideShape = new THREE.Shape(sidePts.map(([z, y]) => new THREE.Vector2(z, y)));
    for (const x of [-L / 2, L / 2]) {
      const sg = new THREE.ShapeGeometry(sideShape);
      const sp = sg.attributes.position;
      for (let i = 0; i < sp.count; i++) sp.setXYZ(i, x, sp.getY(i), sp.getX(i));
      sg.computeVertexNormals();
      const sm = new THREE.Mesh(sg, glass);
      sm.renderOrder = 2;
      grp.add(sm);
    }
    // arceaux, lisses longitudinales et cadre des flancs (aluminium)
    const rods = [];
    const R = (a, b, r = 0.022) => rods.push(rodGeometry(a, b, r, low ? 5 : 8));
    const ribs = low ? 4 : 7;
    for (let k = 0; k <= ribs; k++) {
      const x = -L / 2 + (L * k) / ribs;
      for (let i = 1; i < arc.length; i++) R(new THREE.Vector3(x, arc[i - 1].y, arc[i - 1].x), new THREE.Vector3(x, arc[i].y, arc[i].x), k === 0 || k === ribs ? 0.03 : 0.022);
    }
    for (const t of [0, 0.42, 0.62, 1]) {
      const p = arc2.getPointAt(t);
      R(new THREE.Vector3(-L / 2, p.y, p.x), new THREE.Vector3(L / 2, p.y, p.x), 0.02);
    }
    for (const x of [-L / 2, L / 2]) {
      const tip = arc[arc.length - 1];
      R(new THREE.Vector3(x, tip.y, tip.x), new THREE.Vector3(x, 0.9, 0.3), 0.026);
      R(new THREE.Vector3(x, 0.9, 0.3), new THREE.Vector3(x, 0.14, -0.2), 0.026);
    }
    grp.add(new THREE.Mesh(mergeGeometries(rods), alu));
    // sièges : entraîneur et adjoint (jaunes) du côté de la ligne médiane
    const seats = new THREE.InstancedMesh(seatGeo, seatMat, DUGOUT.seats);
    const legs = new THREE.InstancedMesh(legGeo, alu, DUGOUT.seats);
    const dm = new THREE.Object3D();
    for (let i = 0; i < DUGOUT.seats; i++) {
      const lx = -L / 2 + 0.25 + DUGOUT.pitch * (i + 0.5);
      dm.position.set(lx, 0, -0.12);
      dm.updateMatrix();
      seats.setMatrixAt(i, dm.matrix);
      legs.setMatrixAt(i, dm.matrix);
      const worldX = side * DUGOUT.cx - lx; // rotation de 180°
      const rank = Math.abs(worldX);
      const staff = rank < Math.abs(DUGOUT.cx) - L / 2 + 0.25 + DUGOUT.pitch * 2;
      seats.setColorAt(i, (staff ? YELLOW : GREEN).clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.02));
    }
    seats.instanceMatrix.needsUpdate = true;
    seats.instanceColor.needsUpdate = true;
    legs.instanceMatrix.needsUpdate = true;
    seats.computeBoundingSphere();
    legs.computeBoundingSphere();
    grp.add(seats, legs);
    root.add(grp);
  }
}

/** Arceau de tunnel : parois droites + voûte elliptique, ouvert en bas, extrudé sur `len`. */
function archGeometry(W, Hh, th, len, low) {
  const seg = low ? 10 : 20;
  const wall = Hh * 0.62;
  const curve = (w, h) => {
    const list = [[-w / 2, 0], [-w / 2, wall]];
    for (let k = 1; k < seg; k++) {
      const a = Math.PI - (k / seg) * Math.PI;
      list.push([(Math.cos(a) * w) / 2, wall + Math.sin(a) * (h - wall)]);
    }
    list.push([w / 2, wall], [w / 2, 0]);
    return list;
  };
  const pts = [...curve(W, Hh), ...curve(W - 2 * th, Hh - th).reverse()];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, curveSegments: 1 });
}

function standProfile() {
  const p = [
    [0, 0],
    [0, LOWER.base],
  ];
  for (let i = 0; i < LOWER.rows; i++) {
    const o = LOWER.start + (i + 1) * LOWER.depth;
    const y = LOWER.base + i * LOWER.rise;
    p.push([o, y], [o, y + LOWER.rise]);
  }
  p.push([UPPER.start, CONCOURSE_Y], [UPPER.start, UPPER.base]);
  for (let j = 0; j < UPPER.rows; j++) {
    const o = UPPER.start + (j + 1) * UPPER.depth;
    const y = UPPER.base + j * UPPER.rise;
    p.push([o, y]);
    if (j < UPPER.rows - 1) p.push([o, y + UPPER.rise]);
  }
  p.push([TOP_O, WALL_Y], [FACADE_O, WALL_Y]);
  return p;
}

function seatRows() {
  const rows = [];
  for (let i = 0; i < LOWER.rows; i++) {
    rows.push({ o: LOWER.start + i * LOWER.depth + 0.45, y: LOWER.base + i * LOWER.rise, tier: 0, i });
  }
  for (let j = 0; j < UPPER.rows; j++) {
    rows.push({ o: UPPER.start + j * UPPER.depth + 0.45, y: UPPER.base + j * UPPER.rise, tier: 1, i: j });
  }
  return rows;
}

/** Attribue une couleur de sommet uniforme (multipliée par la couleur d'instance). */
function tint(geo, v) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(v), 3));
  return g;
}

/**
 * Siège de stade moulé (comme la photo) : coque en plastique d'une pièce, assise creusée,
 * haut dossier galbé aux coins arrondis, fixée par une console à la contremarche arrière.
 * L'avant du siège est vers +z ; la contremarche du rang suivant est à z = -0.45.
 */
function seatGeometry(detailed) {
  const NS = detailed ? 10 : 6; // segments le long du profil
  const NW = detailed ? 4 : 2; // segments dans la largeur
  const T = 0.035; // épaisseur de la coque
  const line = new THREE.SplineCurve([
    new THREE.Vector2(0.215, 0.405),
    new THREE.Vector2(0.15, 0.44),
    new THREE.Vector2(0.02, 0.445),
    new THREE.Vector2(-0.1, 0.452),
    new THREE.Vector2(-0.172, 0.505),
    new THREE.Vector2(-0.196, 0.62),
    new THREE.Vector2(-0.205, 0.75),
    new THREE.Vector2(-0.2, 0.845),
  ]);
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // demi-largeur le long du profil : avant arrondi, dossier légèrement rétréci, haut arrondi
  const halfW = (s) => {
    let w = 0.232 - 0.03 * smooth(0.45, 1, s);
    if (s < 0.1) w *= 0.88 + 0.12 * (s / 0.1);
    if (s > 0.8) w *= Math.sqrt(1 - 0.62 * ((s - 0.8) / 0.2) ** 4);
    return w;
  };
  const front = [];
  const back = [];
  for (let i = 0; i <= NS; i++) {
    const s = i / NS;
    const p = line.getPointAt(s);
    const t = line.getTangentAt(s);
    const nz = t.y;
    const ny = -t.x; // normale côté assis (vers le haut sur l'assise, vers l'avant sur le dossier)
    const wb = smooth(0.38, 0.62, s); // 0 = assise, 1 = dossier
    const hw = halfW(s);
    for (let j = 0; j <= NW; j++) {
      const u = -1 + (2 * j) / NW;
      const x = u * hw;
      const z = p.x + 0.045 * u * u * wb; // dossier enveloppant : les bords avancent
      const y = p.y + 0.022 * u * u * (1 - wb); // assise creusée : les bords remontent
      front.push([x, y, z]);
      back.push([x * (1 - T / hw / 2), y - T * ny, z - T * nz]);
    }
  }
  const V = (i, j) => i * (NW + 1) + j;
  const surface = (pts, flip) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    const idx = [];
    for (let i = 0; i < NS; i++)
      for (let j = 0; j < NW; j++) {
        const a = V(i, j);
        const b = V(i + 1, j);
        const c = V(i, j + 1);
        const d = V(i + 1, j + 1);
        if (flip) idx.push(a, b, c, c, b, d);
        else idx.push(a, c, b, c, d, b);
      }
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  // tranche de la coque : chaque quad est orienté vers l'extérieur
  const rimPos = [];
  const center = new THREE.Vector3(0, 0.55, -0.05);
  const quad = (a, b) => {
    const A = new THREE.Vector3(...front[a]);
    const B = new THREE.Vector3(...front[b]);
    const C = new THREE.Vector3(...back[b]);
    const Dd = new THREE.Vector3(...back[a]);
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(Dd, A));
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const out = mid.clone().sub(center);
    const tris = n.dot(out) >= 0 ? [A, B, Dd, B, C, Dd] : [A, Dd, B, B, Dd, C];
    for (const v of tris) rimPos.push(v.x, v.y, v.z);
  };
  for (let j = 0; j < NW; j++) {
    quad(V(0, j), V(0, j + 1));
    quad(V(NS, j), V(NS, j + 1));
  }
  for (let i = 0; i < NS; i++) {
    quad(V(i, 0), V(i + 1, 0));
    quad(V(i, NW), V(i + 1, NW));
  }
  const rim = new THREE.BufferGeometry();
  rim.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
  rim.computeVertexNormals();

  const parts = [tint(surface(front, false), 1), tint(surface(back, true), 0.86), tint(rim, 0.92)];
  // console métallique vissée dans la contremarche arrière
  const box = (w, h, d, x, y, z) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.deleteAttribute('uv');
    b.translate(x, y, z);
    return tint(b, 0.2);
  };
  parts.push(box(0.05, 0.04, 0.42, 0, 0.385, -0.235));
  if (detailed) {
    parts.push(box(0.15, 0.24, 0.02, 0, 0.28, -0.44));
    parts.push(box(0.3, 0.025, 0.07, 0, 0.405, -0.06));
  }
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

/**
 * Écrit un texte avec les sièges d'une tribune basse (mosaïque) :
 * fond jaune, lettres bleu ardoise, comme les lettres « JSK » du stade Hocine-Aït-Ahmed.
 * Les couleurs de base des sièges sont mises à jour (la sélection les restaure correctement).
 */
function paintSeatLetters(refs, { text, blocks, rows, rowStart = 0 }) {
  const list = blocks.map((id) => refs.blocks[id]).filter(Boolean);
  if (!list.length) return;
  // étendue horizontale (x) de la zone, rangs 0 → rows-1 (rang 1 en bas)
  let xMin = Infinity;
  let xMax = -Infinity;
  for (const b of list) {
    for (let r = 0; r < rows; r++) {
      for (const s of b.rows[r]) {
        xMin = Math.min(xMin, s.pos.x);
        xMax = Math.max(xMax, s.pos.x);
      }
    }
  }
  const W = 1200;
  const H = 120;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${H * 0.92}px "Arial Black", Arial, sans-serif`;
  // lettres larges et espacées sur toute la longueur de la zone
  g.save();
  g.translate(W / 2, H / 2 + 4);
  g.scale(2.2, 1);
  g.fillText(text, 0, 0);
  g.restore();
  const mask = g.getImageData(0, 0, W, H).data;
  const yellow = new THREE.Color('#f2c014');
  const letter = new THREE.Color('#0f9a43'); // uniquement les couleurs du stade : vert sur jaune
  const tmp = new THREE.Color();
  for (const b of list) {
    for (let r = 0; r < rows; r++) {
      for (const s of b.rows[r]) {
        const px = Math.round(((s.pos.x - xMin) / (xMax - xMin)) * (W - 1));
        // les lettres occupent les rangs au-dessus du tunnel ; dessous, fond jaune
        const py = Math.round((1 - (r - rowStart + 0.5) / (rows - rowStart)) * (H - 1));
        const on = r >= rowStart && mask[(py * W + px) * 4] > 127;
        tmp.copy(on ? letter : yellow).offsetHSL(0, 0, (Math.random() - 0.5) * 0.03);
        b.baseColors[s.i].copy(tmp);
        b.seats.setColorAt(s.i, tmp);
      }
    }
    b.seats.instanceColor.needsUpdate = true;
  }
}

/* ── Construction ─────────────────────────────────────────────────────── */

/**
 * Construit le stade complet. Étapes asynchrones pour laisser respirer
 * l'écran de chargement. Retourne { root, refs }.
 */
export async function buildStadium({ low, aniso, progress = () => {} }) {
  const tick = () => new Promise((r) => requestAnimationFrame(() => r()));
  const root = new THREE.Group();
  const refs = { zones: {}, hitTargets: [], animated: [], ledTex: null, beacon: null, nightFns: [], lods: [], floodHeads: [] };

  /* Textures ------------------------------------------------------------ */
  const glow = glowTexture();
  const led = ledTexture();
  refs.ledTex = led;
  progress(0.1);
  await tick();
  // Logo de la JSK (rond central, écrans géants, drapeaux, entrée principale)
  // + photos du site réel : sol (IMAGE 1) et ciel (IMAGE 2) ; sans elles, décor procédural
  const [logo, siteImg, skyImg] = await Promise.all([loadImage('images/jsk-logo.png'), loadImage(SITE_PHOTO.ground), loadImage(SITE_PHOTO.sky)]);
  const pitch = pitchTexture({ low, aniso, W: 124, H: 90 }); // rond central sans logo
  progress(0.2);
  await tick();

  /* Matériaux ----------------------------------------------------------- */
  // béton clair des gradins (grain, pores, traces) ; uv des bandes = mètres
  const concreteMap = concreteTexture();
  concreteMap.anisotropy = aniso;
  // teinte légèrement chaude + reflet du ciel atténué : le béton reste blanc à l'ombre (pas bleu)
  const concrete = new THREE.MeshStandardMaterial({ color: 0xf4efe6, map: concreteMap, roughness: 0.92, metalness: 0, envMapIntensity: 0.45, emissive: 0x1c1a16, side: THREE.DoubleSide });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x4c5458, roughness: 0.5, metalness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8eeeb, roughness: 0.4, metalness: 0.3 });

  /* Pelouse : herbe naturelle jusqu'au pied des tribunes ------------------ */
  const PW = 124;
  const PH = 90;
  const pitchMat = new THREE.MeshLambertMaterial({ map: pitch });
  // brins d'herbe en gros plan (deux échelles), neutres vus de loin
  const grassDetail = grassDetailTexture();
  pitchMat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: grassDetail };
    sh.fragmentShader = 'uniform sampler2D uDetail;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float gd = texture2D(uDetail, vMapUv * vec2(${(PW / 0.7).toFixed(1)}, ${(PH / 0.7).toFixed(1)})).r;
      float gd2 = texture2D(uDetail, vMapUv * vec2(${(PW / 2.9).toFixed(1)}, ${(PH / 2.9).toFixed(1)})).r;
      diffuseColor.rgb *= 0.84 + 0.32 * mix(gd2, gd, 0.6);`
    );
  };
  const pitchMesh = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0.03;
  pitchMesh.userData.noCast = true;
  root.add(pitchMesh);

  // Buts : cadre réglementaire 7,32 × 2,44 m, arceaux arrière et vrai filet en volume
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0x222222 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xd9dcdc, roughness: 0.4, metalness: 0.5 });
  const netTex = netTexture();
  netTex.anisotropy = aniso;
  const netMat = new THREE.MeshLambertMaterial({
    map: netTex,
    transparent: true,
    alphaTest: 0.04,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const NET_CELL = 0.2; // maille de 20 cm
  const GW = 7.32 / 2;
  const GH = 2.44;
  // profil du filet (profondeur, hauteur) : toit légèrement tombant, fond bombé jusqu'au sol
  const netProfile = (t) => {
    if (t < 0.4) {
      const k = t / 0.4;
      return [k * 1.3, GH - 0.12 * k - 0.05 * Math.sin(k * Math.PI)];
    }
    const k = (t - 0.4) / 0.6;
    return [1.3 + 0.75 * Math.sin((k * Math.PI) / 2) + 0.12 * Math.sin(k * Math.PI), (GH - 0.12) * (1 - k)];
  };
  const netGeometry = () => {
    const NU = 30;
    const NT = 24;
    const pos = [];
    const uv = [];
    const idx = [];
    // nappe toit + fond (largeur × profil), avec un léger affaissement entre les supports
    let len = 0;
    const arc = [0];
    for (let j = 1; j <= NT; j++) {
      const [d0, h0] = netProfile((j - 1) / NT);
      const [d1, h1] = netProfile(j / NT);
      len += Math.hypot(d1 - d0, h1 - h0);
      arc.push(len);
    }
    for (let j = 0; j <= NT; j++) {
      const [d, h] = netProfile(j / NT);
      for (let i = 0; i <= NU; i++) {
        const u = i / NU;
        const z = -GW + u * 2 * GW;
        const sag = 0.1 * Math.sin(u * Math.PI) * Math.sin((j / NT) * Math.PI);
        pos.push(d + sag, h - sag * 0.4, z);
        uv.push((z + GW) / NET_CELL, arc[j] / NET_CELL);
      }
    }
    for (let j = 0; j < NT; j++)
      for (let i = 0; i < NU; i++) {
        const a = j * (NU + 1) + i;
        idx.push(a, a + NU + 1, a + 1, a + 1, a + NU + 1, a + NU + 2);
      }
    // côtés : du poteau jusqu'au profil
    for (const z of [-GW, GW]) {
      const base = pos.length / 3;
      for (let j = 0; j <= NT; j++) {
        const [d, h] = netProfile(j / NT);
        const hs = Math.min(h, GH);
        pos.push(0, hs, z, d, h, z);
        uv.push(0, hs / NET_CELL, d / NET_CELL, h / NET_CELL);
      }
      for (let j = 0; j < NT; j++) {
        const a = base + j * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      // bas du côté (sous le fond) : du poteau au pied du filet
      const b2 = pos.length / 3;
      const [dEnd] = netProfile(1);
      pos.push(0, 0, z, dEnd, 0, z, 0, Math.min(netProfile(1)[1], GH), z);
      uv.push(0, 0, dEnd / NET_CELL, 0, 0, 0);
      idx.push(b2, b2 + 1, b2 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  const netGeo = netGeometry();
  for (const sx of [-1, 1]) {
    const goal = new THREE.Group();
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, GH, 12);
    for (const z of [-GW, GW]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(0, GH / 2, z);
      goal.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7.32 + 0.12, 12), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.y = GH;
    goal.add(bar);
    // arceaux arrière (tubes fins) qui tiennent le filet
    const tube = (a, b, r = 0.025) => {
      const d = new THREE.Vector3().subVectors(b, a);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), frameMat);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      return m;
    };
    const [dTop, hTop] = netProfile(0.4);
    const [dEnd] = netProfile(1);
    for (const z of [-GW, GW]) {
      goal.add(tube(new THREE.Vector3(0, GH - 0.02, z), new THREE.Vector3(dTop, hTop, z)));
      goal.add(tube(new THREE.Vector3(dTop, hTop, z), new THREE.Vector3(dEnd, 0.02, z)));
      goal.add(tube(new THREE.Vector3(0, 0.02, z), new THREE.Vector3(dEnd, 0.02, z), 0.02));
    }
    goal.add(tube(new THREE.Vector3(dTop, hTop, -GW), new THREE.Vector3(dTop, hTop, GW)));
    goal.add(tube(new THREE.Vector3(dEnd, 0.02, -GW), new THREE.Vector3(dEnd, 0.02, GW), 0.02));
    const net = new THREE.Mesh(netGeo, netMat);
    net.renderOrder = 1;
    net.userData.noCast = true;
    goal.add(net);
    goal.position.set(sx * 52.5, 0, 0);
    if (sx < 0) goal.rotation.y = Math.PI;
    root.add(goal);
  }

  /* Panneaux LED bord terrain ----------------------------------------- */
  const ledMat = new THREE.MeshBasicMaterial({ map: led, toneMapped: false, side: THREE.DoubleSide });
  ledMat.color.setScalar(1.35);
  const boards = [
    // ouverture au milieu pour la sortie des tunnels des joueurs
    { len: 41.5, pos: [-24.25, 0.55, -37.5], ry: 0 },
    { len: 41.5, pos: [24.25, 0.55, -37.5], ry: 0 },
    // côté Sud : ouverture pour le tunnel et les deux bancs de touche
    { len: 29.5, pos: [-30.25, 0.55, 37.5], ry: Math.PI },
    { len: 29.5, pos: [30.25, 0.55, 37.5], ry: Math.PI },
    { len: 56, pos: [56, 0.55, 0], ry: -Math.PI / 2 },
    { len: 56, pos: [-56, 0.55, 0], ry: Math.PI / 2 },
  ];
  // Face LED côté pelouse uniquement ; dos sombre visible depuis les tribunes
  const boardMat = ledMat.clone();
  boardMat.side = THREE.FrontSide;
  for (const b of boards) {
    const geo = new THREE.PlaneGeometry(b.len, 1);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (b.len / 16));
    const grp = new THREE.Group();
    const face = new THREE.Mesh(geo, boardMat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(b.len, 1.04, 0.12), darkMetal);
    back.position.z = -0.08;
    grp.add(face, back);
    grp.position.set(...b.pos);
    grp.rotation.y = b.ry;
    root.add(grp);
  }

  progress(0.3);
  await tick();

  /* Tribunes (béton) ----------------------------------------------------- */
  const profile = standProfile();
  const rows = seatRows();
  const seatGeo = seatGeometry(!low);
  const spacing = low ? 1.05 : 0.62;
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  // Couleurs du stade : damier vert / jaune (bloc par bloc, tribunes basse et haute inversées)
  const SEAT_GREEN = new THREE.Color('#0f9a43');
  const SEAT_YELLOW = new THREE.Color('#f2c014');
  const standZones = ZONES.filter((z) => z.range);
  refs.blocks = {};
  refs.rowCount = rows.length;
  refs.rowTier = rows.map((r) => r.tier);

  // Loge VIP (tribune Nord) : le mur entre les deux tribunes est ouvert sur sa largeur
  const [vip0, vip1] = vipPhiRange(UPPER.start);
  // Tunnels sous la tribune basse : 2 au milieu des tribunes latérales (joueurs),
  // 4 face aux corners. Les rangs 1 à PORTAL.rows sont remplacés par un palier.
  const landAt = profile.findIndex(([o, y]) => Math.abs(o - PORTAL.o) < 1e-6 && Math.abs(y - PORTAL.y) < 1e-6);
  const cutProfile = [[0, PORTAL.h], [0, PORTAL.y], ...profile.slice(landAt)];
  const tunnels = TUNNELS.map((t) => ({ ...t, phi: D(t.deg), p0: phiAtArc(D(t.deg), -t.half), p1: phiAtArc(D(t.deg), t.half) }));
  /** Tunnels ramenés près de l'angle ref (gestion du passage 360° → 0°). */
  const tunnelsNear = (ref) =>
    tunnels.map((t) => {
      const k = TAU * Math.round((ref - t.phi) / TAU);
      return { ...t, phi: t.phi + k, p0: t.p0 + k, p1: t.p1 + k };
    });
  for (const z of standZones) {
    const a0 = D(z.range[0]);
    const a1 = D(z.range[1]);
    const mid = (a0 + a1) / 2;
    const st = { step: D(low ? 2 : 1) };
    const zt = tunnelsNear(mid).filter((t) => t.p1 > a0 && t.p0 < a1);
    const hasVip = z.id === 'nord' && vip0 > a0 && vip1 < a1;
    const cuts = [a0, a1, ...(hasVip ? [vip0, vip1] : []), ...zt.flatMap((t) => [Math.max(a0, t.p0), Math.min(a1, t.p1)])].sort((p, q) => p - q);
    for (let k = 0; k < cuts.length - 1; k++) {
      const s0 = cuts[k];
      const s1 = cuts[k + 1];
      if (s1 - s0 < 1e-6) continue;
      const m = (s0 + s1) / 2;
      const P = zt.some((t) => m > t.p0 && m < t.p1) ? cutProfile : profile;
      const r = P.findIndex(([o, y]) => o === UPPER.start && y === CONCOURSE_Y);
      if (hasVip && m > vip0 && m < vip1 && r > 0) {
        root.add(new THREE.Mesh(buildStrip(P.slice(0, r + 1), s0, s1, st), concrete));
        root.add(new THREE.Mesh(buildStrip(P.slice(r + 1), s0, s1, st), concrete));
      } else root.add(new THREE.Mesh(buildStrip(P, s0, s1, st), concrete));
    }
    const S = sep(mid, 12);
    const N = outward(mid, 12);
    const anchorP = sep(mid, 21);
    refs.zones[z.id] = {
      id: z.id,
      anchor: new THREE.Vector3(anchorP.x, 27, anchorP.y),
      focusTarget: new THREE.Vector3(S.x, 7, S.y),
      focusAz: Math.atan2(-N.x, -N.y),
    };
  }
  progress(0.36);
  await tick();

  /* Blocs : sièges, liseré, détection ------------------------------------ */
  let done = 0;
  for (const [bi, b] of BLOCKS.entries()) {
    const a0 = D(b.range[0]);
    const a1 = D(b.range[1]);
    const mid = (a0 + a1) / 2;
    const catColor = new THREE.Color(CATEGORIES[b.cat].color);

    const glowMat = new THREE.MeshBasicMaterial({
      color: catColor.clone().multiplyScalar(2.2),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const glowStrip = new THREE.Mesh(buildStrip([[-0.04, 0.15], [-0.04, 1.15]], a0 + D(0.5), a1 - D(0.5), { step: D(2) }), glowMat);
    glowStrip.renderOrder = 2;
    root.add(glowStrip);

    // Détection séparée : tribune basse (tier 0) et tribune haute (tier 1)
    const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
    const split = [UPPER.start - 1.6, CONCOURSE_Y + 1.2];
    [
      [[-1, 0], split],
      [split, [UPPER.start, 9], [FACADE_O + 1, WALL_Y + 1]],
    ].forEach((prof, tier) => {
      const hit = new THREE.Mesh(buildStrip(prof, a0, a1, { step: D(2) }), hitMat);
      hit.userData = { zone: b.zone, block: b.id, tier };
      root.add(hit);
      refs.hitTargets.push(hit);
    });

    // Sièges, rangée par rangée (rang 1 = bord du terrain), numérotés dans le sens de phi
    const mats = [];
    const cols = [];
    const rowSeats = [];
    const bt = tunnelsNear(mid).filter((t) => t.p1 > a0 - 0.1 && t.p0 < a1 + 0.1);
    rows.forEach((row) => {
      const list = [];
      let phi = a0;
      while (phi < a1) {
        const p = sep(phi, row.o);
        const pn = sep(phi + 1e-3, row.o);
        const speed = p.distanceTo(pn) / 1e-3;
        const overTunnel = row.tier === 0 && row.i < PORTAL.rows && bt.some((t) => (phi - t.p0) * speed > -0.4 && (t.p1 - phi) * speed > -0.4);
        if ((phi - a0) * speed > 0.9 && (a1 - phi) * speed > 0.9 && !overTunnel) {
          const n = outward(phi, row.o);
          dummy.position.set(p.x, row.y, p.y);
          dummy.rotation.set(0, Math.atan2(-n.x, -n.y), 0);
          dummy.updateMatrix();
          mats.push(dummy.matrix.clone());
          const yellow = (bi + row.tier) % 2 === 0;
          tmpColor.copy(yellow ? SEAT_YELLOW : SEAT_GREEN).offsetHSL(0, 0, (Math.random() - 0.5) * 0.04);
          cols.push(tmpColor.clone());
          list.push({ i: mats.length - 1, pos: new THREE.Vector3(p.x, row.y, p.y), n: n.clone() });
        }
        phi += spacing / speed;
      }
      rowSeats.push(list);
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.05,
      emissive: catColor,
      emissiveIntensity: 0,
    });
    const seats = new THREE.InstancedMesh(seatGeo, seatMat, mats.length);
    mats.forEach((m, i) => seats.setMatrixAt(i, m));
    cols.forEach((c, i) => seats.setColorAt(i, c));
    seats.instanceMatrix.needsUpdate = true;
    seats.instanceColor.needsUpdate = true;
    seats.computeBoundingSphere();
    seats.userData.block = b.id;
    root.add(seats);
    // instanceId → [rang, place] pour la sélection au clic
    const lookup = [];
    rowSeats.forEach((list, r) => list.forEach((st, k) => (lookup[st.i] = [r, k])));

    const S = sep(mid, 10);
    const N = outward(mid, 10);
    const anchorP = sep(mid, 14);
    refs.blocks[b.id] = {
      id: b.id,
      zone: b.zone,
      seatMat,
      seats,
      glowMat,
      baseColors: cols,
      rows: rowSeats,
      lookup,
      anchor: new THREE.Vector3(anchorP.x, 15, anchorP.y),
      focusTarget: new THREE.Vector3(S.x, 6, S.y),
      focusAz: Math.atan2(-N.x, -N.y),
      // centre de chaque niveau + normale sortante
      tiers: [
        [LOWER.start + (LOWER.rows * LOWER.depth) / 2, LOWER.base + (LOWER.rows * LOWER.rise) / 2],
        [UPPER.start + (UPPER.rows * UPPER.depth) / 2, UPPER.base + (UPPER.rows * UPPER.rise) / 2],
      ].map(([o, y]) => {
        const c = sep(mid, o);
        const n = outward(mid, o);
        return { center: new THREE.Vector3(c.x, y, c.y), n: new THREE.Vector3(n.x, 0, n.y) };
      }),
    };
    done++;
    if (done % 3 === 0) {
      progress(0.36 + 0.36 * (done / BLOCKS.length));
      await tick();
    }
  }

  /* « J S K » écrit avec les sièges (tribune basse Nord, comme au vrai stade) ---- */
  paintSeatLetters(refs, { text: 'J S K', blocks: ['N2', 'N3', 'N4'], rows: LOWER.rows, rowStart: PORTAL.rows });

  /* Allées entre les blocs : vrais escaliers (2 marches par rang) ---------- */
  const aisleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: concreteMap, roughness: 0.85, envMapIntensity: 0.45, emissive: 0x24221e, side: THREE.DoubleSide });
  const stairs = [];
  const aisleProfile = profile.slice(2, -1).map(([o, y]) => [o, y + 0.03]);
  const cuts = new Set(BLOCKS.flatMap((b) => [((b.range[0] % 360) + 360) % 360, ((b.range[1] % 360) + 360) % 360]));
  const aisleAbove = aisleProfile.filter(([o]) => o >= PORTAL.o - 1e-6);
  for (const deg of cuts) {
    const phi = D(deg);
    const dPhi = 0.6 / (A0 + 12);
    const hit = tunnelsNear(phi).some((t) => phi + dPhi > t.p0 && phi - dPhi < t.p1);
    root.add(new THREE.Mesh(buildStrip(hit ? aisleAbove : aisleProfile, phi - dPhi, phi + dPhi, { step: dPhi }), aisleMat));
    stairs.push({ phi, minO: hit ? PORTAL.o : 0 });
  }
  buildAisleStairs(root, { profile, aisles: stairs, mat: aisleMat, low });

  /* Tunnels (joueurs au milieu, accès aux corners) ----------------------- */
  buildTunnels(root, tunnels, { low });

  /* Bancs de touche : remplaçants et staff (côté tribune Sud) ------------- */
  buildDugouts(root, { low });

  /* Drapeaux de coin ------------------------------------------------------- */
  const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6);
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xffd21f, side: THREE.DoubleSide });
  for (const [x, z] of [[-52.5, -34], [52.5, -34], [-52.5, 34], [52.5, 34]]) {
    const pole = new THREE.Mesh(poleGeo, postMat);
    pole.position.set(x, 0.8, z);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.32), flagMat);
    flag.position.set(x + 0.23, 1.42, z);
    root.add(pole, flag);
  }

  /* Bandeau jaune entre les deux étages (comme au vrai stade) ------------ */
  const P = perimeter(UPPER.start);
  const ribbon = new THREE.Mesh(
    buildStrip([[UPPER.start - 0.03, 9.62], [UPPER.start - 0.03, 10.18]], 0, TAU, {
      step: D(0.5),
      uScale: Math.round(P / 9) / P,
      vNormalize: true,
    }),
    new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide })
  );
  root.add(ribbon);

  /* Loges VIP (tribune d'honneur, côté Nord) ---------------------------- */
  const vipBlock = BLOCKS.find((b) => b.cat === 'vip') || { range: [255, 285] };
  const vip = vipTexture();
  const vipMat = new THREE.MeshBasicMaterial({ map: vip, toneMapped: false });
  vipMat.color.setScalar(1.15);
  // Loge 3D (image de référence) ; l'ancienne bande peinte reste pour les autres loges éventuelles
  if (vipBlock.zone === 'nord') buildVipLounge(root, refs, { low, o: UPPER.start, y0: CONCOURSE_Y, blockId: vipBlock.id });
  else {
    root.add(
      new THREE.Mesh(
        buildStrip([[UPPER.start - 0.04, CONCOURSE_Y + 0.15], [UPPER.start - 0.04, 9.5]], D(vipBlock.range[0]), D(vipBlock.range[1]), { step: D(0.5), uScale: 1 / 40, vNormalize: true }),
        vipMat
      )
    );
  }

  /* Façade + toit + poteaux --------------------------------------------- */
  const glass = glassFacadeTextures(WALL_Y);
  const facadeMat = new THREE.MeshStandardMaterial({
    map: glass.map,
    emissiveMap: glass.emissive,
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
    roughness: 0.12,
    metalness: 0.6,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
  });
  root.add(
    new THREE.Mesh(
      buildStrip([[FACADE_O, WALL_Y], [FACADE_O, 0]], 0, TAU, { step: D(low ? 1 : 0.5), uScale: 1 / 8, vNormalize: true }),
      facadeMat
    )
  );
  refs.nightFns.push((k) => {
    facadeMat.emissiveIntensity = 0.35 + k * 1.9;
  });

  // Coursives extérieures (2 niveaux) avec garde-corps vitrés
  const slabMat = new THREE.MeshStandardMaterial({ color: 0xf1f2ee, roughness: 0.6, side: THREE.DoubleSide });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xbcd7e3, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
  for (const y of [7, 14]) {
    root.add(new THREE.Mesh(buildStrip([[FACADE_O, y], [FACADE_O + 2.8, y], [FACADE_O + 2.8, y + 0.45], [FACADE_O, y + 0.45]], 0, TAU, { step: D(low ? 1.5 : 0.75) }), slabMat));
    const rail = new THREE.Mesh(buildStrip([[FACADE_O + 2.75, y + 0.45], [FACADE_O + 2.75, y + 1.5]], 0, TAU, { step: D(low ? 1.5 : 0.75) }), railMat);
    rail.userData.noCast = true;
    root.add(rail);
  }

  // Tours d'escalier vitrées
  const towerMat = facadeMat.clone();
  towerMat.map = glass.map.clone();
  towerMat.emissiveMap = glass.emissive.clone();
  for (const t of [towerMat.map, towerMat.emissiveMap]) {
    t.repeat.set(3, 1);
    t.needsUpdate = true;
  }
  refs.nightFns.push((k) => {
    towerMat.emissiveIntensity = 0.35 + k * 1.9;
  });
  for (let k = 0; k < 8; k++) {
    const phi = D(22.5 + k * 45);
    const p = sep(phi, FACADE_O + 5.2);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, WALL_Y + 1.5, 28, 1, true), towerMat);
    tower.position.set(p.x, (WALL_Y + 1.5) / 2, p.y);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.45, 0.6, 28), slabMat);
    cap.position.set(p.x, WALL_Y + 1.8, p.y);
    root.add(tower, cap);
  }

  // Entrées monumentales : auvents vitrés + piliers + LED vert / jaune
  const canopyGlass = new THREE.MeshStandardMaterial({ color: 0xdfeef4, roughness: 0.08, metalness: 0.4, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const ledGreen = new THREE.MeshStandardMaterial({ color: 0x12a14b, emissive: 0x12d45e, emissiveIntensity: 0.5 });
  const ledYellow = new THREE.MeshStandardMaterial({ color: 0xffd21f, emissive: 0xffd21f, emissiveIntensity: 0.5 });
  refs.nightFns.push((k) => {
    ledGreen.emissiveIntensity = ledYellow.emissiveIntensity = 0.5 + k * 3;
  });
  for (const deg of [0, 90, 180, 270]) {
    const phi = D(deg);
    const n = outward(phi, FACADE_O);
    const p = sep(phi, FACADE_O + 4.2);
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.y);
    g.rotation.y = Math.atan2(n.x, n.y);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(22, 0.3, 8.5), canopyGlass);
    canopy.position.y = 9.2;
    canopy.rotation.x = 0.06;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.6, 0.6), slabMat);
    frame.position.set(0, 9.2, 4.1);
    const stripG = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.18, 0.12), ledGreen);
    stripG.position.set(0, 9.0, 4.45);
    const stripY = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.18, 0.12), ledYellow);
    stripY.position.set(0, 9.4, 4.45);
    g.add(canopy, frame, stripG, stripY);
    for (const sx of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.2, 0.7), slabMat);
      pil.position.set(sx * 10.6, 4.6, 3.7);
      g.add(pil);
    }
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x1d2b33, roughness: 0.05, metalness: 0.8, emissive: 0xffd9a0, emissiveIntensity: 0.15 });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(16, 6.5), doorMat);
    door.position.set(0, 3.25, -4.1);
    refs.nightFns.push((k) => {
      doorMat.emissiveIntensity = 0.15 + k * 0.8;
    });
    g.add(door);
    root.add(g);
  }

  // Tribunes ouvertes (comme la vidéo) : simple couronne blanche au sommet
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f1, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
  root.add(new THREE.Mesh(buildStrip([[TOP_O - 0.05, WALL_Y], [TOP_O - 0.05, WALL_Y + 1.3], [FACADE_O + 0.35, WALL_Y + 1.3], [FACADE_O + 0.35, WALL_Y - 0.6]], 0, TAU, { step: D(low ? 1.5 : 0.75) }), rimMat));

  const colCount = 48;
  const columns = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, WALL_Y + 1, 1.1), white, colCount);
  refs.columns = columns;
  for (let k = 0; k < colCount; k++) {
    const phi = (k / colCount) * TAU;
    const p = sep(phi, FACADE_O + 0.5);
    const nn = outward(phi, FACADE_O);
    dummy.position.set(p.x, (WALL_Y + 1) / 2, p.y);
    dummy.rotation.set(0, Math.atan2(nn.x, nn.y), 0);
    dummy.updateMatrix();
    columns.setMatrixAt(k, dummy.matrix);
  }
  root.add(columns);

  /* Toiture tendue moderne ------------------------------------------------ */
  buildRoof(root, refs, { low, flagTextures: [algeriaFlagTexture(), jskFlagTexture(logo)] });

  progress(0.78);
  await tick();

  /* Écrans géants -------------------------------------------------------- */
  for (const side of [-1, 1]) {
    const board = new ScreenBoard(logo);
    const grp = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(23, 10, 0.8), darkMetal);
    frame.position.z = -0.45;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(22, 9), new THREE.MeshBasicMaterial({ map: board.texture, toneMapped: false }));
    grp.add(frame, screen);
    const x = side * (A0 + 18.6);
    grp.position.set(x, 20, 0);
    grp.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    root.add(grp);
    refs.animated.push((dt) => board.update(dt));
  }

  /* Projecteurs ---------------------------------------------------------- */
  const flood = floodTexture();
  const floodPanelMat = new THREE.MeshStandardMaterial({ map: flood, roughness: 0.3, metalness: 0.2, emissiveMap: flood, emissive: 0xffffff, emissiveIntensity: 0 });
  refs.nightFns.push((k) => {
    floodPanelMat.emissiveIntensity = k * 3.5;
  });
  const mastGeo = new THREE.CylinderGeometry(0.45, 0.8, 50, 10);
  refs.floodHeads = [];
  for (const deg of [35, 145, 215, 325]) {
    const p = sep(D(deg), 36);
    const mast = new THREE.Mesh(mastGeo, darkMetal);
    mast.position.set(p.x, 25, p.y);
    root.add(mast);
    const head = new THREE.Group();
    head.position.set(p.x, 51, p.y);
    head.lookAt(0, 0, 0);
    const box = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 1), darkMetal);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 5.4), floodPanelMat);
    panel.position.z = 0.52;
    head.add(box, panel);
    root.add(head);
    refs.floodHeads.push({ pos: head.position.clone(), target: new THREE.Vector3(p.x * 0.12, 0, p.y * 0.12) });
  }

  /* Porte principale (Contact) ----------------------------------------- */
  const gate = new THREE.Group();
  // Sur le site réel, la porte se dresse sur la place pavée de l'ovale (photo)
  const gateZ0 = B0 + FACADE_O + 10;
  const gateX = siteImg ? SITE_GATE.x : 0;
  const gateZ = siteImg ? SITE_GATE.z : gateZ0;
  gate.position.set(gateX, 0, gateZ);
  if (siteImg) gate.scale.setScalar(SITE_GATE.scale);
  const pylonGeo = new THREE.BoxGeometry(3, 16, 3);
  const edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dffa0).multiplyScalar(2), toneMapped: false });
  for (const sx of [-1, 1]) {
    const pylon = new THREE.Mesh(pylonGeo, darkMetal);
    pylon.position.set(sx * 11, 8, 0);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 15.6, 0.18), edgeMat);
    edge.position.set(sx * 11 - sx * 1.55, 8, 1.55);
    gate.add(pylon, edge);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(28, 4, 2.4), darkMetal);
  lintel.position.y = 16;
  const signMat = new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false });
  signMat.color.setScalar(1.3);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.25), signMat);
  sign.position.set(0, 16, 1.25);
  gate.add(lintel, sign);
  if (logo) {
    const lt = new THREE.Texture(logo);
    lt.colorSpace = THREE.SRGBColorSpace;
    lt.anisotropy = 4;
    lt.needsUpdate = true;
    const badge = new THREE.Mesh(new THREE.CircleGeometry(3.4, 48), new THREE.MeshBasicMaterial({ map: lt, transparent: true }));
    badge.position.set(0, 21.6, 1.25);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.7, 0.5, 48), darkMetal);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(0, 21.6, 0.9);
    gate.add(disc, badge);
  }
  const plazaGlow = new THREE.Mesh(
    new THREE.CircleGeometry(22, 48),
    new THREE.MeshBasicMaterial({ map: glow, color: 0x3dffa0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  plazaGlow.rotation.x = -Math.PI / 2;
  plazaGlow.position.set(0, 0.06, 4);
  gate.add(plazaGlow);
  const gateHit = new THREE.Mesh(new THREE.BoxGeometry(30, 20, 8), new THREE.MeshBasicMaterial({ visible: false }));
  gateHit.position.y = 10;
  gateHit.userData.zone = 'contact';
  gate.add(gateHit);
  refs.hitTargets.push(gateHit);
  root.add(gate);
  const gateGlowMat = plazaGlow.material;
  refs.zones.contact = {
    id: 'contact',
    gateGlowMat,
    anchor: new THREE.Vector3(gateX, 22, gateZ),
    focusTarget: new THREE.Vector3(gateX, 9, gateZ),
    focusAz: 0.42,
    eye: new THREE.Vector3(gateX, 1.7, gateZ + 34),
  };

  /* Balise « votre place » ------------------------------------------------ */
  const beacon = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.34, 0.42, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dffa0).multiplyScalar(1.3), toneMapped: false, transparent: true, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x3dffa0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.set(1.1, 1.1, 1);
  halo.position.y = 0.55;
  beacon.add(ring, halo);
  beacon.visible = false;
  beacon.userData.dynamic = true;
  root.add(beacon);
  refs.beacon = beacon;
  refs.animated.push((dt, t) => {
    if (!beacon.visible) return;
    const s = 1 + Math.sin(t * 3.2) * 0.18;
    ring.scale.setScalar(s);
    halo.material.opacity = 0.25 + Math.sin(t * 3.2) * 0.12;
  });

  /* Abords du stade : parvis, trottoirs, boulevard, rues ----------------------- */
  buildEnvironment(root, { low, refs, skyImg });
  if (siteImg) {
    buildPhotoGround(root, refs, { img: siteImg, aniso, facadeO: FACADE_O });
    // emprise du sol (photo + prolongement) : la caméra aérienne ne voit jamais au-delà
    const c0 = photoToWorld(0, 0);
    const c1 = photoToWorld(SITE_PHOTO.w, SITE_PHOTO.h);
    const ex = Math.abs(c0.x - c1.x) * SITE_EXTEND;
    const ez = Math.abs(c0.z - c1.z) * SITE_EXTEND;
    refs.siteRect = { x0: Math.min(c0.x, c1.x) - ex, x1: Math.max(c0.x, c1.x) + ex, z0: Math.min(c0.z, c1.z) - ez, z1: Math.max(c0.z, c1.z) + ez };
    buildPhotoTrees(root, refs, { img: siteImg, low, clear: [{ x: gateX, z: gateZ + 12, r: 12 }, { x: gateX, z: gateZ + 30, r: 12 }] });
  }
  buildStreets(root, refs, { low, gateZ: gateZ0, gateX, photo: !!siteImg, gatePathZ: siteImg ? SITE_GATE.roadInnerZ : 0 });

  /* Ombres : tout reçoit, les volumes portent l'ombre (sauf sièges, sol, décor lointain) */
  root.traverse((o) => {
    if (!o.isMesh || (o.isInstancedMesh && o !== refs.columns)) return;
    o.receiveShadow = true;
    if (!o.userData.noCast && o.material && o.material.visible !== false && !o.material.transparent) o.castShadow = true;
  });
  progress(0.95);
  await tick();

  return { root, refs };
}

/* ── Environnement de jour : sol, routes, parkings, ville, arbres, Djurdjura, ciel ── */
// Soleil accordé aux ombres de la photo aérienne (voir site.js)
export const SUN_DIR = PHOTO_SUN_DIR.clone();

function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const x = 40 + Math.random() * 176;
    const y = 50 + Math.random() * 40 - Math.abs(x - 128) * 0.12;
    const r = 18 + Math.random() * 30;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildEnvironment(root, { low, refs, skyImg }) {
  // Ciel réel (IMAGE 2) : photo enroulée sur le dôme, soleil redessiné à la position de la lumière
  if (skyImg) {
    const { material, haze } = photoSky(skyImg, SUN_DIR);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), material);
    sky.userData.noCast = true;
    root.add(sky);
    refs.sky = sky;
    refs.haze = haze;
    refs.animated.push((dt, time) => {
      material.uniforms.uTime.value = time;
    });
    refs.nightFns.push((k) => {
      material.uniforms.uNight.value = k;
    });
    return;
  }
  // Ciel de jour (dégradé + soleil)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(2600, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uSun: { value: SUN_DIR.clone() }, uNight: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uSun;
        uniform float uNight;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
        void main() {
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 zenith = mix(vec3(0.17, 0.45, 0.85), vec3(0.01, 0.025, 0.07), uNight);
          vec3 horizon = mix(vec3(0.80, 0.90, 0.97), vec3(0.10, 0.14, 0.24), uNight);
          vec3 col = mix(horizon, zenith, pow(smoothstep(0.0, 0.75, h), 0.7));
          col += vec3(0.35, 0.18, 0.05) * uNight * (1.0 - smoothstep(0.0, 0.18, h)) * 0.6;
          float s = max(dot(normalize(vDir), normalize(uSun)), 0.0);
          col += (1.0 - uNight) * vec3(1.0, 0.93, 0.78) * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.18);
          vec3 q = floor(vDir * 380.0);
          float st = step(0.9975, hash(q)) * smoothstep(0.05, 0.3, h);
          col += vec3(st) * uNight * 0.9;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  sky.userData.noCast = true;
  root.add(sky);
  refs.sky = sky;

  // Nuages qui dérivent lentement (loin du stade, visibles dès qu'on regarde l'horizon)
  const cloudTex = cloudTexture();
  const clouds = new THREE.Group();
  const cloudCount = low ? 16 : 30;
  for (let i = 0; i < cloudCount; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.85, fog: false }));
    const a = Math.random() * TAU;
    const r = 700 + Math.random() * 1300;
    s.position.set(Math.cos(a) * r, 180 + Math.random() * 320, Math.sin(a) * r);
    const w = 220 + Math.random() * 380;
    s.scale.set(w, w * 0.42, 1);
    clouds.add(s);
  }
  clouds.userData.dynamic = true;
  root.add(clouds);
  refs.animated.push((dt) => {
    clouds.rotation.y += dt * 0.004;
  });
  refs.nightFns.push((k) => {
    sky.material.uniforms.uNight.value = k;
    clouds.children.forEach((c) => {
      c.material.opacity = 0.85 - k * 0.65;
      c.material.color.setScalar(1 - k * 0.75);
    });
  });
}
