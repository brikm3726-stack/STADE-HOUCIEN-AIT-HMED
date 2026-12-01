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
} from './textures.js';
import { buildRoof } from './roof.js';
import { buildVipLounge, vipPhiRange } from './vip.js';
import { buildStreets } from './streets.js';
import { SITE_PHOTO, SITE_GATE, PHOTO_SUN_DIR, buildPhotoGround, buildPhotoTrees, photoSky } from './site.js';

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
 * Siège de stade.
 * Version détaillée : coque moulée (assise galbée + dossier incliné) sur pied de fixation.
 * Version légère (mobile) : deux pavés.
 */
function seatGeometry(detailed) {
  const parts = [];
  if (detailed) {
    const V = (z, y) => new THREE.Vector2(z, y);
    const shape = new THREE.Shape();
    // Surface d'assise (avant → dossier), en (profondeur, hauteur) ; l'avant du siège est vers +z
    shape.moveTo(0.225, 0.4);
    shape.splineThru([V(0.19, 0.44), V(0.06, 0.43), V(-0.1, 0.435), V(-0.16, 0.48), V(-0.185, 0.62), V(-0.19, 0.78), V(-0.17, 0.86)]);
    // Arrière de la coque (épaisseur ≈ 3,5 cm), retour vers l'avant
    shape.lineTo(-0.205, 0.865);
    shape.splineThru([V(-0.225, 0.78), V(-0.22, 0.62), V(-0.195, 0.47), V(-0.13, 0.395), V(0.06, 0.39), V(0.2, 0.385)]);
    shape.closePath();
    const shell = new THREE.ExtrudeGeometry(shape, { depth: 0.46, bevelEnabled: false, curveSegments: 3 });
    shell.rotateY(-Math.PI / 2);
    shell.translate(0.23, 0, 0);
    parts.push(tint(shell, 1));
    const post = new THREE.BoxGeometry(0.07, 0.4, 0.05);
    post.translate(0, 0.2, -0.05);
    parts.push(tint(post, 0.16));
    const foot = new THREE.BoxGeometry(0.2, 0.03, 0.16);
    foot.translate(0, 0.015, -0.05);
    parts.push(tint(foot, 0.16));
  } else {
    const pan = new THREE.BoxGeometry(0.48, 0.07, 0.42);
    pan.translate(0, 0.38, 0.04);
    const back = new THREE.BoxGeometry(0.48, 0.42, 0.06);
    back.translate(0, 0.62, -0.17);
    parts.push(tint(pan, 1), tint(back, 1));
  }
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.computeVertexNormals();
  return g;
}

/**
 * Écrit un texte avec les sièges d'une tribune basse (mosaïque) :
 * fond jaune, lettres bleu ardoise, comme les lettres « JSK » du stade Hocine-Aït-Ahmed.
 * Les couleurs de base des sièges sont mises à jour (la sélection les restaure correctement).
 */
function paintSeatLetters(refs, { text, blocks, rows }) {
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
  const letter = new THREE.Color('#4b5c93');
  const tmp = new THREE.Color();
  for (const b of list) {
    for (let r = 0; r < rows; r++) {
      for (const s of b.rows[r]) {
        const px = Math.round(((s.pos.x - xMin) / (xMax - xMin)) * (W - 1));
        const py = Math.round((1 - (r + 0.5) / rows) * (H - 1));
        const on = mask[(py * W + px) * 4] > 127;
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
  const pitch = pitchTexture({ low, aniso, logo });
  progress(0.2);
  await tick();

  /* Matériaux ----------------------------------------------------------- */
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9ba19c, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x4c5458, roughness: 0.5, metalness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8eeeb, roughness: 0.4, metalness: 0.3 });

  /* Pelouse ------------------------------------------------------------- */
  const shape = new THREE.Shape();
  for (let k = 0; k <= 180; k++) {
    const p = sep((k / 180) * TAU, 0.2);
    if (k === 0) shape.moveTo(p.x, -p.y);
    else shape.lineTo(p.x, -p.y);
  }
  const infill = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshLambertMaterial({ color: 0xb4c2b3 })
  );
  infill.rotation.x = -Math.PI / 2;
  infill.userData.noCast = true;
  root.add(infill);

  const pitchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(112, 76),
    new THREE.MeshLambertMaterial({ map: pitch })
  );
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0.03;
  pitchMesh.userData.noCast = true;
  root.add(pitchMesh);

  // Buts
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0x222222 });
  const netTex = netTexture();
  const netPlane = (w, h, cell = 0.24) => {
    const t = netTex.clone();
    t.repeat.set(w / cell, h / cell);
    t.needsUpdate = true;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    m.userData.noCast = true;
    return m;
  };
  for (const sx of [-1, 1]) {
    const goal = new THREE.Group();
    const postGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.44, 8);
    for (const z of [-3.66, 3.66]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(0, 1.22, z);
      goal.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7.32, 8), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.y = 2.44;
    goal.add(bar);
    // filet : fond, toit et côtés
    const back = netPlane(7.32, 2.44);
    back.rotation.y = Math.PI / 2;
    back.position.set(sx * 2, 1.22, 0);
    const top = netPlane(2, 7.32);
    top.rotation.x = -Math.PI / 2;
    top.position.set(sx * 1, 2.44, 0);
    goal.add(back, top);
    for (const z of [-3.66, 3.66]) {
      const side = netPlane(2, 2.44);
      side.position.set(sx * 1, 1.22, z);
      goal.add(side);
    }
    const barBack = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 7.32, 6), postMat);
    barBack.rotation.x = Math.PI / 2;
    barBack.position.set(sx * 2, 2.44, 0);
    goal.add(barBack);
    goal.position.set(sx * 52.5, 0, 0);
    root.add(goal);
  }

  /* Panneaux LED bord terrain ----------------------------------------- */
  const ledMat = new THREE.MeshBasicMaterial({ map: led, toneMapped: false, side: THREE.DoubleSide });
  ledMat.color.setScalar(1.35);
  const boards = [
    { len: 90, pos: [0, 0.55, -37.5], ry: 0 },
    { len: 90, pos: [0, 0.55, 37.5], ry: Math.PI },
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
  const seatGeo = seatGeometry(true);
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
  const riserAt = profile.findIndex(([o, y]) => o === UPPER.start && y === CONCOURSE_Y);
  const [vip0, vip1] = vipPhiRange(UPPER.start);
  for (const z of standZones) {
    const a0 = D(z.range[0]);
    const a1 = D(z.range[1]);
    const mid = (a0 + a1) / 2;
    const st = { step: D(low ? 2 : 1) };
    if (z.id === 'nord' && riserAt > 0 && vip0 > a0 && vip1 < a1) {
      root.add(new THREE.Mesh(buildStrip(profile, a0, vip0, st), concrete));
      root.add(new THREE.Mesh(buildStrip(profile.slice(0, riserAt + 1), vip0, vip1, st), concrete));
      root.add(new THREE.Mesh(buildStrip(profile.slice(riserAt + 1), vip0, vip1, st), concrete));
      root.add(new THREE.Mesh(buildStrip(profile, vip1, a1, st), concrete));
    } else root.add(new THREE.Mesh(buildStrip(profile, a0, a1, st), concrete));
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
    rows.forEach((row) => {
      const list = [];
      let phi = a0;
      while (phi < a1) {
        const p = sep(phi, row.o);
        const pn = sep(phi + 1e-3, row.o);
        const speed = p.distanceTo(pn) / 1e-3;
        if ((phi - a0) * speed > 0.9 && (a1 - phi) * speed > 0.9) {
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
  paintSeatLetters(refs, { text: 'J S K', blocks: ['N2', 'N3', 'N4'], rows: LOWER.rows });

  /* Allées blanches entre les blocs (escaliers, comme sur la vidéo) ------ */
  const aisleMat = new THREE.MeshStandardMaterial({ color: 0xeceee9, roughness: 0.85, side: THREE.DoubleSide });
  const aisleProfile = profile.slice(2, -1).map(([o, y]) => [o, y + 0.03]);
  const cuts = new Set(BLOCKS.flatMap((b) => [((b.range[0] % 360) + 360) % 360, ((b.range[1] % 360) + 360) % 360]));
  for (const deg of cuts) {
    const phi = D(deg);
    const dPhi = 0.6 / (A0 + 12);
    root.add(new THREE.Mesh(buildStrip(aisleProfile, phi - dPhi, phi + dPhi, { step: dPhi }), aisleMat));
  }

  /* Tunnel des joueurs + bancs de touche (côté tribune Sud) ---------------- */
  const tunnelMat = new THREE.MeshStandardMaterial({ color: 0xf2f3ef, roughness: 0.5 });
  const tunnelGeo = new THREE.CylinderGeometry(1.6, 1.6, 5.5, 24, 1, false, 0, Math.PI);
  tunnelGeo.rotateX(Math.PI / 2);
  tunnelGeo.rotateZ(Math.PI / 2);
  const tunnel = new THREE.Mesh(tunnelGeo, new THREE.MeshStandardMaterial({ color: 0x12a14b, roughness: 0.45, metalness: 0.1 }));
  tunnel.position.set(0, 0, 40.2);
  const tunnelBand = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.07, 6, 24, Math.PI), new THREE.MeshStandardMaterial({ color: 0xffd21f, roughness: 0.4 }));
  tunnelBand.position.set(0, 0, 37.5);
  root.add(tunnelBand);
  root.add(tunnel);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(1.45, 20, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x111413 }));
  mouth.rotation.y = Math.PI;
  mouth.position.set(0, 0.02, 37.43);
  root.add(mouth);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x12a14b, roughness: 0.5 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xbfd3dc, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.2 });
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(9, 0.4, 2.6), darkMetal);
    base.position.y = 0.2;
    const back = new THREE.Mesh(new THREE.BoxGeometry(9, 2.2, 0.15), tunnelMat);
    back.position.set(0, 1.3, 1.25);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.12, 2.8), canopyMat);
    canopy.position.set(0, 2.45, 0.1);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.5, 0.6), benchMat);
    bench.position.set(0, 0.65, 0.8);
    g.add(base, back, canopy, bench);
    g.position.set(sx * 13, 0, 39.6);
    root.add(g);
  }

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
