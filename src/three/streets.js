import * as THREE from 'three';
import { sep, outward, buildStrip, perimeter } from './shape.js';
import { glowTexture } from './textures.js';

const TAU = Math.PI * 2;
const D = THREE.MathUtils.degToRad;

/* ── Emprise autour du stade (distance « o » depuis le bord de la pelouse) ── */
export const SITE = {
  plazaIn: 27.6, // pied de façade
  plazaOut: 43, // fin du parvis
  walkIn: 46, // trottoir intérieur 43 → 46
  roadOut: 56, // boulevard 46 → 56 (2 × 2 voies)
  walkOut: 59, // trottoir extérieur 56 → 59
  edge: 64, // fin de l'emprise (pelouse 59 → 64)
  fade: 80, // le sol s'estompe très vite au-delà
};
/** Rues d'accès (angles en degrés) : est, sud (entrée principale), ouest, nord */
export const ACCESS = [0, 90, 180, 270];
/** Petit stade d'athlétisme voisin (au nord) */
export const SMALL = { x: 0, z: -285 };

/* ── Textures ─────────────────────────────────────────────────────── */
function makeTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Chaussée : enrobé grenu, traces de roulement, marquages (12 m de long × 10 m de large). */
function roadTexture() {
  const S = 32; // px par mètre
  return makeTex(12 * S, 10 * S, (g, w, h) => {
    g.fillStyle = '#3b3e42';
    g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 26;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    // traces de roulement (plus sombres au centre des voies)
    for (const lane of [1.25, 3.75, 6.25, 8.75]) {
      for (const off of [-0.7, 0.7]) {
        g.fillStyle = 'rgba(20,22,24,0.18)';
        g.fillRect(0, (lane + off - 0.25) * S, w, 0.5 * S);
      }
    }
    g.fillStyle = 'rgba(245,245,240,0.95)';
    // lignes de rive continues
    g.fillRect(0, 0.25 * S, w, 0.15 * S);
    g.fillRect(0, 9.6 * S, w, 0.15 * S);
    // double ligne centrale continue
    g.fillRect(0, 4.83 * S, w, 0.12 * S);
    g.fillRect(0, 5.05 * S, w, 0.12 * S);
    // lignes de voie discontinues (3 m tracés / 3 m vides)
    for (const v of [2.5, 7.5]) {
      for (let u = 0; u < 12; u += 6) g.fillRect(u * S, (v - 0.06) * S, 3 * S, 0.12 * S);
    }
  });
}

/** Route à 2 voies : rives continues, axe discontinu (12 m × 8 m). */
function road2Texture() {
  const S = 32;
  return makeTex(12 * S, 8 * S, (g, w, h) => {
    g.fillStyle = '#3d4044';
    g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 24;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    for (const lane of [2, 6]) {
      for (const off of [-0.7, 0.7]) {
        g.fillStyle = 'rgba(20,22,24,0.16)';
        g.fillRect(0, (lane + off - 0.25) * S, w, 0.5 * S);
      }
    }
    g.fillStyle = 'rgba(245,245,240,0.95)';
    g.fillRect(0, 0.25 * S, w, 0.14 * S);
    g.fillRect(0, 7.6 * S, w, 0.14 * S);
    for (let u = 0; u < 12; u += 6) g.fillRect(u * S, 3.94 * S, 3 * S, 0.12 * S);
  });
}

/** Piste d'athlétisme : anneau rouge à 8 couloirs, terrain central tondu. */
function trackTexture() {
  const S = 4;
  return makeTex(190 * S, 104 * S, (g, w, h) => {
    g.fillStyle = '#c9ccc4';
    g.fillRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const half = (84.39 / 2) * S;
    const lane = 1.22 * S;
    const shape = (r) => {
      g.beginPath();
      g.arc(cx - half, cy, r, Math.PI / 2, (Math.PI * 3) / 2);
      g.lineTo(cx + half, cy - r);
      g.arc(cx + half, cy, r, -Math.PI / 2, Math.PI / 2);
      g.closePath();
    };
    shape(36.5 * S + 8 * lane);
    g.fillStyle = '#b9533b';
    g.fill();
    shape(36.5 * S);
    g.fillStyle = '#3f8f3a';
    g.fill();
    g.save();
    shape(36.5 * S);
    g.clip();
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
      g.fillRect(cx - 50 * S + i * 7.2 * S, 0, 7.2 * S, h);
    }
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    g.strokeRect(cx - 48 * S, cy - 30 * S, 96 * S, 60 * S);
    g.beginPath();
    g.moveTo(cx, cy - 30 * S);
    g.lineTo(cx, cy + 30 * S);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 9 * S, 0, TAU);
    g.stroke();
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1.2;
    for (let i = 1; i < 8; i++) {
      shape(36.5 * S + i * lane);
      g.stroke();
    }
  });
}

/** Petit stade d'athlétisme voisin : piste, tribune couverte, gradins, projecteurs. */
function smallStadium(root, { x, z }) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const flatMesh = (geo, mat, y) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    m.userData.noCast = true;
    return m;
  };
  g.add(flatMesh(new THREE.PlaneGeometry(214, 132), new THREE.MeshLambertMaterial({ color: 0xc2c3bc }), 0.03));
  g.add(flatMesh(new THREE.PlaneGeometry(190, 104), new THREE.MeshLambertMaterial({ map: trackTexture() }), 0.05));
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f3ef, roughness: 0.6 });
  const greenSeats = new THREE.MeshStandardMaterial({ color: 0x12a14b, roughness: 0.6 });
  const yellowSeats = new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x9ba19c, roughness: 0.85 });
  // tribune principale couverte (côté nord)
  const body = new THREE.Mesh(new THREE.BoxGeometry(96, 9, 8), white);
  body.position.set(0, 4.5, -64);
  const seats = new THREE.Mesh(new THREE.BoxGeometry(92, 0.6, 13), greenSeats);
  seats.position.set(0, 4.6, -56.5);
  seats.rotation.x = -0.5;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(100, 0.5, 17), white);
  roof.position.set(0, 13.2, -58);
  roof.rotation.x = 0.06;
  g.add(body, seats, roof);
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 13, 8), white);
    col.position.set(i * 22, 6.5, -66);
    g.add(col);
  }
  // gradins découverts (côté sud) et virages
  const south = new THREE.Mesh(new THREE.BoxGeometry(84, 0.5, 8), yellowSeats);
  south.position.set(0, 1.8, 59);
  south.rotation.x = 0.4;
  const southBase = new THREE.Mesh(new THREE.BoxGeometry(84, 2.4, 8), grey);
  southBase.position.set(0, 0.9, 60);
  g.add(southBase, south);
  for (const sx of [-1, 1]) {
    const end = new THREE.Mesh(new THREE.BoxGeometry(6, 1.6, 60), grey);
    end.position.set(sx * 103, 0.8, 0);
    g.add(end);
  }
  // 4 mâts d'éclairage
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x4c5458, roughness: 0.5, metalness: 0.6 });
  for (const [mx, mz] of [[-100, -60], [100, -60], [-100, 60], [100, 60]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 26, 8), mastMat);
    mast.position.set(mx, 13, mz);
    const head = new THREE.Mesh(new THREE.BoxGeometry(5, 2.5, 0.6), mastMat);
    head.position.set(mx, 26.5, mz);
    head.lookAt(0, 0, 0);
    g.add(mast, head);
  }
  root.add(g);
}

/** Trottoir : petites dalles grises (tuile de 2 m). */
function sidewalkTexture() {
  const S = 64;
  return makeTex(2 * S, 2 * S, (g, w) => {
    g.fillStyle = '#b9b6ae';
    g.fillRect(0, 0, w, w);
    const n = 4;
    const sz = w / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = 188 + Math.random() * 22;
        g.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
        g.fillRect(x * sz + 1.5, y * sz + 1.5, sz - 3, sz - 3);
      }
    }
  });
}

/** Parvis : grandes dalles claires (tuile de 4 m). */
export function pavingTexture() {
  return makeTex(256, 256, (g) => {
    g.fillStyle = '#cfc9bb';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const v = 204 + Math.random() * 26;
        g.fillStyle = `rgb(${v + 8},${v + 3},${v - 8})`;
        g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.16)';
    for (let i = 0; i < 8; i++) g.fillRect(i * 32 + 1, i * 32 + 1, 30, 30);
  });
}

function grassTexture() {
  return makeTex(128, 128, (g) => {
    g.fillStyle = '#5f8f3e';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.5 ? 'rgba(40,80,25,0.35)' : 'rgba(140,180,90,0.25)';
      g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
    }
  });
}

function zebraTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(245,245,242,0.96)';
  for (let i = 0; i < 8; i++) g.fillRect(i * 32 + 5, 0, 18, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ── Géométries utilitaires ───────────────────────────────────────── */

/** Anneau extrudé en coupant les secteurs des rues d'accès (gaps en mètres). */
function ringWithGaps(profile, gapHalfM, o, opts) {
  const parts = [];
  const cuts = ACCESS.map((deg) => {
    const phi = D(deg);
    const p = sep(phi, o);
    const pn = sep(phi + 1e-3, o);
    const speed = p.distanceTo(pn) / 1e-3;
    return [phi - gapHalfM / speed, phi + gapHalfM / speed];
  });
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i][1];
    let b = cuts[(i + 1) % cuts.length][0];
    if (b <= a) b += TAU;
    parts.push(buildStrip(profile, a, b, opts));
  }
  return parts;
}

/** Bande droite (rue d'accès) avec dégradé de transparence à son extrémité. */
function fadingRoad(p0, dir, length, width, fadeFrom) {
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const n = 24;
  const pos = [];
  const uv = [];
  const col = [];
  const idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const c = p0.clone().addScaledVector(dir, length * t);
    const a = 1 - THREE.MathUtils.smoothstep(length * t, fadeFrom, length);
    for (const s of [-1, 1]) {
      const v = c.clone().addScaledVector(perp, (s * width) / 2);
      pos.push(v.x, v.y, v.z);
      uv.push(length * t, s < 0 ? 0 : width);
      col.push(1, 1, 1, a);
    }
    if (i < n) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function fountain(root, refs, { x, z, r, low, glow }) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const stone = new THREE.MeshStandardMaterial({ color: 0xebe7de, roughness: 0.55 });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.35, r + 0.45, 0.7, 40), stone);
  wall.position.y = 0.35;
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2e8fc6, roughness: 0.04, metalness: 0.35, emissive: 0x2fa8ff, emissiveIntensity: 0.05 });
  const water = new THREE.Mesh(new THREE.CircleGeometry(r, 40), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.72;
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.22, 1.4, 20), stone);
  ped.position.y = 1.2;
  g.add(wall, water, ped);
  root.add(g);
  const N = low ? 120 : 260;
  const pos = new Float32Array(N * 3);
  const seeds = Array.from({ length: N }, () => ({ off: Math.random(), ang: Math.random() * TAU }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0xeaf7ff, size: 0.3, map: glow, transparent: true, opacity: 0.9, depthWrite: false })
  );
  pts.position.set(x, 0, z);
  pts.frustumCulled = false;
  root.add(pts);
  const H = r * 1.1;
  refs.animated.push((dt, time) => {
    for (let i = 0; i < N; i++) {
      const s = seeds[i];
      const t = (time * 0.55 + s.off) % 1;
      const rr = t * r * 0.3;
      pos[i * 3] = Math.cos(s.ang) * rr;
      pos[i * 3 + 1] = 2 + 4 * H * t * (1 - t);
      pos[i * 3 + 2] = Math.sin(s.ang) * rr;
    }
    geo.attributes.position.needsUpdate = true;
  });
  refs.nightFns.push((k) => {
    waterMat.emissiveIntensity = 0.05 + k * 0.9;
  });
}

/* ── Abords du stade : parvis, trottoirs, boulevard, rues d'accès ──────── */
/**
 * photo = true : le site réel (photo aérienne, site.js) fournit le sol, les routes et la
 * végétation ; on ne garde ici que le parvis propre au stade.
 */
export function buildStreets(root, refs, { low, gateZ, gateX = 0, photo = false, gatePathZ = 0 }) {
  const glow = glowTexture();
  const dummy = new THREE.Object3D();
  const step = { step: D(low ? 1.5 : 0.75) };

  if (!photo) {
  // Sol de l'emprise (pelouse) + fondu vers l'horizon
  const grass = grassTexture();
  grass.repeat.set(0.12, 0.12);
  const grassMat = new THREE.MeshLambertMaterial({ map: grass, side: THREE.DoubleSide });
  const verge = new THREE.Mesh(buildStrip([[SITE.walkOut, 0.02], [SITE.edge, 0.02]], 0, TAU, step), grassMat);
  verge.receiveShadow = true;
  verge.userData.noCast = true;
  root.add(verge);
  const groundTex = grassTexture();
  groundTex.repeat.set(320, 320);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1300, 64), new THREE.MeshLambertMaterial({ map: groundTex, color: 0xe2ead8 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  ground.userData.noCast = true;
  root.add(ground);
  }

  // Parvis pavé
  const pave = pavingTexture();
  pave.repeat.set(0.25, 0.25);
  const plaza = new THREE.Mesh(buildStrip([[SITE.plazaIn, 0.02], [SITE.plazaOut, 0.02]], 0, TAU, step), new THREE.MeshLambertMaterial({ map: pave, side: THREE.DoubleSide }));
  plaza.receiveShadow = true;
  plaza.userData.noCast = true;
  root.add(plaza);

  // Trottoirs surélevés avec bordures (le trottoir extérieur s'interrompt aux carrefours)
  const walk = sidewalkTexture();
  walk.repeat.set(0.5, 0.5);
  const walkMat = new THREE.MeshLambertMaterial({ map: walk, side: THREE.DoubleSide });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xd9d7d0, roughness: 0.7, side: THREE.DoubleSide });
  const inner = new THREE.Mesh(buildStrip([[SITE.plazaOut, 0.17], [SITE.walkIn - 0.25, 0.17]], 0, TAU, step), walkMat);
  const innerCurb = new THREE.Mesh(buildStrip([[SITE.walkIn - 0.25, 0.17], [SITE.walkIn, 0.17], [SITE.walkIn, 0.02]], 0, TAU, step), curbMat);
  root.add(inner, innerCurb);
  // Chemin pavé du parvis à la place d'entrée (photo), à travers la pelouse
  if (photo && gatePathZ) {
    const z0 = SITE.walkIn + 43 - 4;
    const pg = new THREE.PlaneGeometry(17, gatePathZ + 0.6 - z0);
    pg.rotateX(-Math.PI / 2);
    const pt = pavingTexture();
    pt.repeat.set(17 / 4, (gatePathZ + 0.6 - z0) / 4);
    const path = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: pt }));
    path.position.set(gateX, 0.025, (z0 + gatePathZ + 0.6) / 2);
    path.receiveShadow = true;
    path.userData.noCast = true;
    root.add(path);
  }
  if (!photo) {
  for (const g of ringWithGaps([[SITE.roadOut, 0.02], [SITE.roadOut, 0.17], [SITE.roadOut + 0.25, 0.17]], 6, SITE.roadOut, step)) root.add(new THREE.Mesh(g, curbMat));
  for (const g of ringWithGaps([[SITE.roadOut + 0.25, 0.17], [SITE.walkOut, 0.17], [SITE.walkOut, 0.02]], 6, SITE.roadOut, step)) root.add(new THREE.Mesh(g, walkMat));

  // Boulevard circulaire 2 × 2 voies (marquages intégrés à la texture)
  const road = roadTexture();
  const P = perimeter(SITE.walkIn);
  road.repeat.set(1 / 12, 1 / 10);
  const roadMat = new THREE.MeshLambertMaterial({ map: road, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(buildStrip([[SITE.walkIn, 0.03], [SITE.roadOut, 0.03]], 0, TAU, { step: D(low ? 1 : 0.5), uScale: (Math.round(P / 12) * 12) / P }), roadMat);
  ring.receiveShadow = true;
  ring.userData.noCast = true;
  root.add(ring);

  // Rues d'accès (s'estompent vers l'horizon)
  const accessMat = new THREE.MeshLambertMaterial({ map: road, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const zebra = zebraTexture();
  const zebraMat = new THREE.MeshBasicMaterial({ map: zebra, transparent: true, depthWrite: false });
  // passage piéton : largeur w le long de l'axe (ax, az), bandes perpendiculaires
  const crossing = (x, z, ax, az, w = 10, d = 4) => {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, zebraMat);
    m.rotation.y = Math.atan2(-az, ax);
    m.position.set(x, 0.06, z);
    m.renderOrder = 2;
    m.userData.noCast = true;
    root.add(m);
  };
  for (const deg of ACCESS) {
    const phi = D(deg);
    const n = outward(phi, SITE.roadOut);
    const dir = new THREE.Vector3(n.x, 0, n.y).normalize();
    const start = sep(phi, SITE.roadOut - 0.3);
    const len = deg === 270 ? Math.abs(start.y - SMALL.z) - 66 : 480;
    const g = fadingRoad(new THREE.Vector3(start.x, 0.035, start.y), dir, len, 10, deg === 270 ? len + 1 : 330);
    const m = new THREE.Mesh(g, accessMat);
    m.renderOrder = 1;
    m.userData.noCast = true;
    root.add(m);
    // passages piétons : sur le boulevard (devant l'entrée) et sur la rue d'accès
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const onRing = sep(phi, (SITE.walkIn + SITE.roadOut) / 2);
    for (const side of [-1, 1]) {
      const pRing = new THREE.Vector3(onRing.x, 0, onRing.y).addScaledVector(perp, side * 9);
      crossing(pRing.x, pRing.z, dir.x, dir.z, 10, 4);
    }
    const pAcc = sep(phi, SITE.walkOut + 5);
    crossing(pAcc.x, pAcc.y, perp.x, perp.z, 10, 4);
  }

  // Seconde boucle (2 voies) qui relie les rues d'accès, et routes en diagonale
  const road2 = road2Texture();
  road2.repeat.set(1 / 12, 1 / 8);
  const loopO = 118;
  const P2 = perimeter(loopO);
  const loop = new THREE.Mesh(
    buildStrip([[loopO, 0.03], [loopO + 8, 0.03]], 0, TAU, { step: D(low ? 1 : 0.5), uScale: (Math.round(P2 / 12) * 12) / P2 }),
    new THREE.MeshLambertMaterial({ map: road2, side: THREE.DoubleSide })
  );
  loop.receiveShadow = true;
  loop.userData.noCast = true;
  root.add(loop);
  const diagMat = new THREE.MeshLambertMaterial({ map: road2, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  for (const deg of [45, 135, 225, 315]) {
    const phi = D(deg);
    const n = outward(phi, loopO + 8);
    const st = sep(phi, loopO + 7.7);
    const m = new THREE.Mesh(fadingRoad(new THREE.Vector3(st.x, 0.036, st.y), new THREE.Vector3(n.x, 0, n.y).normalize(), 420, 8, 280), diagMat);
    m.renderOrder = 1;
    m.userData.noCast = true;
    root.add(m);
  }

  // Petit stade voisin (au nord, relié par la rue d'accès)
  smallStadium(root, SMALL);
  }

  // Lampadaires LED (trottoirs) + potelets le long du parvis
  const lamps = [];
  const addRing = (o, every, skipGap, sign) => {
    const L = perimeter(o);
    const count = Math.round(L / every);
    for (let k = 0; k < count; k++) {
      const phi = (k / count) * TAU;
      if (skipGap) {
        const nearAccess = ACCESS.some((deg) => {
          let d = Math.abs(((phi - D(deg) + Math.PI) % TAU + TAU) % TAU - Math.PI);
          const p = sep(phi, o);
          return d * Math.hypot(p.x, p.y) < skipGap;
        });
        if (nearAccess) continue;
      }
      const p = sep(phi, o);
      lamps.push({ x: p.x, z: p.y, phi, sign });
    }
  };
  // sur le site réel, les bras des lampadaires se tournent vers le parvis
  addRing(SITE.walkIn - 1.2, 24, 0, photo ? -1 : 1);
  if (!photo) addRing(SITE.walkOut - 0.9, 24, 8, -1);
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.15, 9, 8);
  poleGeo.translate(0, 4.5, 0);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 2.2);
  armGeo.translate(0, 8.9, 1.0);
  const headGeo = new THREE.BoxGeometry(0.45, 0.16, 1.1);
  headGeo.translate(0, 8.82, 1.9);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.35, metalness: 0.75 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, emissive: 0xfff2d0, emissiveIntensity: 0.1 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, lamps.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
  const glowPos = [];
  lamps.forEach(({ x, z, phi, sign }, i) => {
    const n = outward(phi, SITE.walkIn);
    const toRoad = sign; // bras orienté vers la chaussée
    dummy.position.set(x, 0.17, z);
    dummy.rotation.set(0, Math.atan2(n.x * toRoad, n.y * toRoad), 0);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    arms.setMatrixAt(i, dummy.matrix);
    heads.setMatrixAt(i, dummy.matrix);
    glowPos.push(x + n.x * toRoad * 1.9, 8.7, z + n.y * toRoad * 1.9);
  });
  for (const m of [poles, arms, heads]) {
    m.castShadow = true;
    root.add(m);
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
  const glowMat = new THREE.PointsMaterial({ map: glow, color: 0xffe2a8, size: 9, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  root.add(new THREE.Points(glowGeo, glowMat));

  const bollardPos = [];
  const L = perimeter(SITE.plazaOut - 0.6);
  const bc = Math.round(L / 3);
  for (let k = 0; k < bc; k++) {
    const phi = (k / bc) * TAU;
    const p = sep(phi, SITE.plazaOut - 0.6);
    if ((Math.abs(p.x) < 8 || (photo && Math.abs(p.x - gateX) < 10)) && p.y > 0) continue; // passages vers les entrées
    bollardPos.push(p);
  }
  const bollards = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.13, 0.9, 8).translate(0, 0.45, 0), poleMat, bollardPos.length);
  bollardPos.forEach((p, i) => {
    dummy.position.set(p.x, 0.02, p.y);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bollards.setMatrixAt(i, dummy.matrix);
  });
  root.add(bollards);

  // Fontaines de part et d'autre de l'entrée principale
  for (const sx of [-1, 1]) fountain(root, refs, { x: sx * 27, z: gateZ - 1.5, r: 3.6, low, glow });

  refs.nightFns.push((k) => {
    glowMat.opacity = k * 0.95;
    headMat.emissiveIntensity = 0.1 + k * 4;
  });
}
