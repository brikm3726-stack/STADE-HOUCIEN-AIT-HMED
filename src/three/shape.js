import * as THREE from 'three';

const D = THREE.MathUtils.degToRad;
const TAU = Math.PI * 2;

/* ── Forme du stade : super-ellipse autour de la pelouse ─────────────── */
export const A0 = 60;
export const B0 = 43;
export const NEXP = 5;

/** Point (x, z) de la super-ellipse décalée de `o` mètres vers l'extérieur. */
export function sep(phi, o = 0) {
  const a = A0 + o;
  const b = B0 + o;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const r = Math.pow(Math.pow(Math.abs(c) / a, NEXP) + Math.pow(Math.abs(s) / b, NEXP), -1 / NEXP);
  return new THREE.Vector2(r * c, r * s);
}

/** Normale sortante (x, z) en un point de la courbe. */
export function outward(phi, o = 0) {
  const e = 1e-3;
  const p1 = sep(phi - e, o);
  const p2 = sep(phi + e, o);
  const tx = p2.x - p1.x;
  const tz = p2.y - p1.y;
  const l = Math.hypot(tx, tz);
  return new THREE.Vector2(tz / l, -tx / l);
}

export function perimeter(o, steps = 720) {
  let L = 0;
  let prev = sep(0, o);
  for (let k = 1; k <= steps; k++) {
    const p = sep((k / steps) * TAU, o);
    L += p.distanceTo(prev);
    prev = p;
  }
  return L;
}

/**
 * Extrude un profil (liste de [o, y]) le long de la courbe entre phi0 et phi1.
 * Chaque segment du profil a ses propres sommets → arêtes nettes (marches).
 */
export function buildStrip(profile, phi0, phi1, { step = D(1), uScale = 1, vNormalize = false } = {}) {
  const samples = Math.max(2, Math.ceil(Math.abs(phi1 - phi0) / step) + 1);
  const positions = [];
  const uvs = [];
  const indices = [];
  let vTotal = 0;
  for (let s = 0; s < profile.length - 1; s++) {
    vTotal += Math.hypot(profile[s + 1][0] - profile[s][0], profile[s + 1][1] - profile[s][1]);
  }
  let vBase = 0;
  for (let s = 0; s < profile.length - 1; s++) {
    const [o0, y0] = profile[s];
    const [o1, y1] = profile[s + 1];
    const segLen = Math.hypot(o1 - o0, y1 - y0);
    const base = positions.length / 3;
    let arc = 0;
    let prev = null;
    for (let k = 0; k < samples; k++) {
      const phi = phi0 + ((phi1 - phi0) * k) / (samples - 1);
      const p0 = sep(phi, o0);
      const p1 = sep(phi, o1);
      if (prev) arc += Math.hypot(p0.x - prev.x, p0.y - prev.y);
      prev = p0;
      positions.push(p0.x, y0, p0.y, p1.x, y1, p1.y);
      const va = vNormalize ? vBase / vTotal : vBase;
      const vb = vNormalize ? (vBase + segLen) / vTotal : vBase + segLen;
      uvs.push(arc * uScale, va, arc * uScale, vb);
    }
    for (let k = 0; k < samples - 1; k++) {
      const a = base + k * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    vBase += segLen;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

