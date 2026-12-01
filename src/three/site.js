import * as THREE from 'three';
import { buildStrip } from './shape.js';

const D = THREE.MathUtils.degToRad;
const TAU = Math.PI * 2;

/* ──────────────────────────────────────────────────────────────────────────
 * Site réel du stade (IMAGE 1 « SURFACE SANS STADE ») et ciel (IMAGE 2 « CIEL DU SITE »)
 *
 * La photo aérienne est posée au sol, à l'échelle, sans déformation : l'ovale vide
 * (pelouse ceinturée par la route) reçoit le stade en son centre. Calage mesuré
 * au pixel sur la photo (1280 × 761 px) :
 *  - centre de l'ovale : (716,5 ; 369,5) px
 *  - échelle : 0,48 m/px → plus petite valeur où le stade et son parvis tiennent
 *    dans l'ovale sans toucher la route (ce sont les angles qui limitent)
 *  - photo tournée de 180° (rotation pure, pas de miroir) pour que la place pavée
 *    de l'ovale se trouve devant l'entrée principale, face à la caméra.
 * ────────────────────────────────────────────────────────────────────────── */
/** Sol prolongé (en miroir, net) de SITE_EXTEND photo de chaque côté. */
export const SITE_EXTEND = 1;

export const SITE_PHOTO = {
  ground: 'images/site-surface.jpg',
  sky: 'images/site-ciel.jpg',
  w: 1280,
  h: 761,
  cx: 716.5,
  cy: 369.5,
  mpp: 0.48,
};

/** Pixel de la photo → position au sol (x, z) en mètres. */
export function photoToWorld(px, py) {
  return { x: -(px - SITE_PHOTO.cx) * SITE_PHOTO.mpp, z: -(py - SITE_PHOTO.cy) * SITE_PHOTO.mpp };
}

/** Place pavée de l'ovale (photo : 645–689 × 136–174 px) → porte principale. */
export const SITE_GATE = (() => {
  const c = photoToWorld(667, 155);
  const inner = photoToWorld(667, 174); // bord intérieur de la route en anneau
  return { x: c.x, z: c.z, roadInnerZ: inner.z, scale: 0.8 };
})();

/** Soleil accordé aux ombres de la photo : elles tombent vers le bas-gauche
 *  de l'image (≈ 48° de hauteur). Après la rotation de 180° : soleil côté -x / +z. */
export const PHOTO_SUN_DIR = (() => {
  const el = D(48);
  const h = new THREE.Vector2(-0.751, 0.661).normalize();
  return new THREE.Vector3(h.x * Math.cos(el), Math.sin(el), h.y * Math.cos(el)).normalize();
})();

/* ── Texture de grain (herbe de près) ─────────────────────────────────── */
function grainTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const id = g.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const v = 128 + (Math.random() - 0.5) * 120;
    id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v;
    id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function averageColor(img, x, y, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let r = 0;
  let gg = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    gg += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
}

/* ── Sol photographique ───────────────────────────────────────────────── */
function groundMaterial(tex, farColor) {
  const P = SITE_PHOTO;
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uMap: { value: null },
        uGrain: { value: null },
        uA: { value: new THREE.Vector4(P.cx, P.cy, P.w, P.h) },
        uMpp: { value: P.mpp },
        uFar: { value: new THREE.Color() },
        uNight: { value: 0 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vXZ;
      varying float vDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        vDist = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uMap;
      uniform sampler2D uGrain;
      uniform vec4 uA;
      uniform float uMpp;
      uniform vec3 uFar;
      uniform float uNight;
      varying vec2 vXZ;
      varying float vDist;
      void main() {
        // monde → pixel de la photo (rotation de 180°) → uv
        vec2 uv = vec2((uA.x - vXZ.x / uMpp) / uA.z, 1.0 - (uA.y - vXZ.y / uMpp) / uA.w);
        // au-delà du cadre : la photo continue en miroir, aussi nette qu'à l'intérieur
        // (le gradient de l'uv non replié évite les coutures de mipmap)
        vec2 m = 1.0 - abs(mod(uv, 2.0) - 1.0);
        vec3 col = textureGrad(uMap, m, dFdx(uv), dFdy(uv)).rgb;
        // grain de l'herbe vu de près (la photo seule serait floue)
        float green = clamp((col.g - max(col.r, col.b)) * 5.0, 0.0, 1.0);
        float near = 1.0 - smoothstep(25.0, 140.0, vDist);
        float gr = texture2D(uGrain, vXZ / 3.5).r * 0.6 + texture2D(uGrain, vXZ / 0.9).r * 0.4;
        col *= mix(1.0, 0.72 + gr * 0.56, 0.45 * green * near);
        col *= mix(vec3(1.0), vec3(0.06, 0.075, 0.12), uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uMap.value = tex;
  mat.uniforms.uGrain.value = grainTexture();
  mat.uniforms.uFar.value.copy(farColor);
  return mat;
}

/**
 * Sol du site : photo aérienne à l'échelle + couche d'ombres portées (le stade
 * projette son ombre sur la photo) + ombre de contact au pied des façades.
 */
export function buildPhotoGround(root, refs, { img, aniso = 8, facadeO = 27.6 }) {
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  const far = averageColor(img, 0, 0, img.width, img.height);

  const mat = groundMaterial(tex, far);
  // sol : la photo au centre + une photo en miroir de chaque côté (3 × 3)
  const c0 = photoToWorld(0, 0);
  const c1 = photoToWorld(SITE_PHOTO.w, SITE_PHOTO.h);
  const geo = new THREE.PlaneGeometry(Math.abs(c0.x - c1.x) * (1 + 2 * SITE_EXTEND), Math.abs(c0.z - c1.z) * (1 + 2 * SITE_EXTEND));
  geo.rotateX(-Math.PI / 2);
  geo.translate((c0.x + c1.x) / 2, 0, (c0.z + c1.z) / 2);
  const ground = new THREE.Mesh(geo, mat);
  ground.position.y = -0.03;
  ground.userData.noCast = true;
  ground.renderOrder = -1;
  root.add(ground);

  // Ombres portées du stade sur la photo (les ombres des arbres y sont déjà)
  const shadowGeo = new THREE.PlaneGeometry(380, 350);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(0, 0, -5);
  const shadowMat = new THREE.ShadowMaterial({
    color: 0x0b1626,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadows = new THREE.Mesh(shadowGeo, shadowMat);
  shadows.position.y = -0.03;
  shadows.receiveShadow = true;
  shadows.userData.noCast = true;
  root.add(shadows);

  // Ombre de contact (occlusion) au pied du stade, sur le parvis
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 64, 0, 0);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.35, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 64);
  const aoTex = new THREE.CanvasTexture(c);
  const ao = new THREE.Mesh(
    buildStrip([[facadeO + 0.2, 0.035], [facadeO + 5.5, 0.035]], 0, TAU, { step: D(1), vNormalize: true }),
    new THREE.MeshBasicMaterial({ map: aoTex, color: 0x0e1a14, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide })
  );
  ao.userData.noCast = true;
  ao.renderOrder = 1;
  root.add(ao);

  refs.nightFns.push((k) => {
    mat.uniforms.uNight.value = k;
    shadowMat.opacity = 0.55 * (1 - k * 0.7);
  });
  return { ground };
}

/* ── Arbres de la photo en volume ─────────────────────────────────────── */

/**
 * Repère les houppiers sur la photo (pixels ni pelouse claire, ni route, avec des
 * feuilles éclairées : les ombres seules sur la pelouse ne comptent pas).
 * Renvoie des points (px, py) sur une grille de `step` pixels.
 */
function detectTrees(img, step) {
  const W = img.width;
  const H = img.height;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const cls = new Uint8Array(W * H); // 0 pelouse, 1 route / pavés, 2 feuillage éclairé, 3 sombre
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sn = 0;
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4];
    const gg = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    const mx = Math.max(r, gg, b);
    const mn = Math.min(r, gg, b);
    const lum = 0.3 * r + 0.59 * gg + 0.11 * b;
    if ((mx - mn < 30 && lum > 85) || r > gg) cls[i] = 1;
    else if (gg > 105 && gg - b > 95 && r > 35) cls[i] = 0;
    else if (lum < 62) cls[i] = 3;
    else if (gg > b + 10) {
      cls[i] = 2;
      sr += r;
      sg += gg;
      sb += b;
      sn++;
    } else cls[i] = 1;
  }
  const R = 3;
  const pts = [];
  for (let y = R; y < H - R; y += step) {
    for (let x = R; x < W - R; x += step) {
      let tree = 0;
      let lit = 0;
      let road = 0;
      let n = 0;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const k = cls[(y + dy) * W + x + dx];
          n++;
          if (k >= 2) tree++;
          if (k === 2) lit++;
          if (k === 1) road++;
        }
      }
      if (tree / n > 0.62 && lit / n > 0.22 && road / n < 0.08) pts.push([x, y]);
    }
  }
  const avg = sn ? new THREE.Color().setRGB(sr / sn / 255, sg / sn / 255, sb / sn / 255, THREE.SRGBColorSpace) : new THREE.Color(0x3d6b2a);
  return { pts, avg };
}

/**
 * Houppiers 3D posés exactement sur les arbres de la photo. Ils sont texturés par
 * la photo elle-même, projetée d'en haut : vus du ciel ils restent identiques à
 * l'image, vus de côté ils prennent du volume (et le soleil de la scène les modèle).
 * Pas d'ombre portée : celles de la photo, au même soleil, sont déjà au sol.
 */
export function buildPhotoTrees(root, refs, { img, low, clear = [] }) {
  const P = SITE_PHOTO;
  const step = low ? 8 : 6;
  const { pts, avg } = detectTrees(img, step);
  const x0 = photoToWorld(0, 0).x; // bord gauche de la photo (x max, rotation 180°)
  const z0 = photoToWorld(0, 0).z;
  const x1 = photoToWorld(P.w, P.h).x;
  const z1 = photoToWorld(P.w, P.h).z;
  const MIRROR = low ? 70 : 140; // arbres 3D prolongés en miroir au-delà du cadre, comme le sol
  const rnd = (i, k) => {
    const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const list = [];
  pts.forEach(([px, py], i) => {
    const w = photoToWorld(px, py);
    // clairières : axe de vue de l'entrée principale (la photo garde ses arbres au sol)
    if (clear.some((c) => Math.hypot(w.x - c.x, w.z - c.z) < c.r)) return;
    const r = step * P.mpp * (1.15 + rnd(i, 1) * 0.45);
    const t = { x: w.x, z: w.z, r, h: 0.9 + rnd(i, 2) * 0.5, rot: rnd(i, 3) * TAU };
    list.push(t);
    if (!MIRROR) return;
    const mx = [];
    const mz = [];
    if (x0 - w.x < MIRROR) mx.push(2 * x0 - w.x);
    if (w.x - x1 < MIRROR) mx.push(2 * x1 - w.x);
    if (z0 - w.z < MIRROR) mz.push(2 * z0 - w.z);
    if (w.z - z1 < MIRROR) mz.push(2 * z1 - w.z);
    for (const x of mx) list.push({ ...t, x });
    for (const z of mz) list.push({ ...t, z });
    for (const x of mx) for (const z of mz) list.push({ ...t, x, z });
  });

  // Houppier : sphère irrégulière (bruit déterministe → pas de fissures), normales lissées
  let geo = new THREE.IcosahedronGeometry(1, 1);
  geo.deleteAttribute('uv');
  geo = mergeVerticesSimple(geo);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // lobes du houppier + petites bosses
    const n = 1 + 0.22 * Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.9 - y * 1.3) + 0.12 * Math.sin(x * 6.3 + z * 5.1 + y * 2) + 0.05 * Math.sin(x * 13 - z * 11);
    pos.setXYZ(i, x * n, y * n * (y < 0 ? 0.7 : 1), z * n);
  }
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    fog: true,
    defines: low ? { LOW: '' } : {},
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uMap: { value: null },
        uA: { value: new THREE.Vector4(P.cx, P.cy, P.w, P.h) },
        uMpp: { value: P.mpp },
        uSun: { value: PHOTO_SUN_DIR.clone() },
        uAvg: { value: new THREE.Color() },
        uNight: { value: 0 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vXZ;
      varying vec3 vN;
      varying vec3 vW;
      varying float vH;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vH = position.y;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uMap;
      uniform vec4 uA;
      uniform float uMpp;
      uniform vec3 uSun;
      uniform vec3 uAvg;
      uniform float uNight;
      varying vec2 vXZ;
      varying vec3 vN;
      varying vec3 vW;
      varying float vH;
      float hash13(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float vnoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
          mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
          f.z);
      }
      // grappes de feuilles (≈ 60 cm, 25 cm, 10 cm)
      #ifdef LOW
      float leaves(vec3 p) { return vnoise(p * 1.7) * 0.62 + vnoise(p * 5.3) * 0.38; }
      #else
      float leaves(vec3 p) { return vnoise(p * 1.7) * 0.55 + vnoise(p * 4.1) * 0.3 + vnoise(p * 9.3) * 0.15; }
      #endif
      void main() {
        vec2 uv = vec2((uA.x - vXZ.x / uMpp) / uA.z, 1.0 - (uA.y - vXZ.y / uMpp) / uA.w);
        vec2 m = 1.0 - abs(mod(uv, 2.0) - 1.0);
        vec3 photo = texture2D(uMap, m).rgb;
        vec3 n = normalize(vN);
        float L = leaves(vW);
        // silhouette déchiquetée : le contour du houppier se découpe en feuilles
        vec3 V = normalize(cameraPosition - vW);
        float rim = 1.0 - abs(dot(n, V));
        if (L < rim * 1.15 - 0.38) discard;
        // relief des grappes : la normale suit le bruit de feuilles
        #ifdef LOW
        vec3 n2 = n;
        #else
        const float e = 0.16;
        vec3 gr = vec3(leaves(vW + vec3(e, 0.0, 0.0)) - L, leaves(vW + vec3(0.0, e, 0.0)) - L, leaves(vW + vec3(0.0, 0.0, e)) - L) / e;
        vec3 n2 = normalize(n - gr * 0.3);
        #endif
        // dessus = la photo ; flancs = feuillage moyen des arbres de la photo, nuancé
        // un petit arbre déborde sur la route ou la pelouse : on ne garde que les pixels de feuillage
        float leafy = smoothstep(0.015, 0.06, photo.g - max(photo.r, photo.b)) * (1.0 - smoothstep(0.2, 0.3, photo.g));
        vec3 side = uAvg * (0.85 + 0.3 * vnoise(vW * 0.35));
        vec3 col = mix(side, mix(side, photo, leafy), smoothstep(0.15, 0.8, n.y));
        col *= 0.72 + 0.56 * L;
        float ndl = max(dot(n2, normalize(uSun)), 0.0);
        col *= 0.3 + 0.66 * ndl + 0.2 * (0.5 + 0.5 * n2.y);
        col *= mix(0.42, 1.0, smoothstep(0.22, 0.62, L));
        col *= mix(0.5, 1.0, smoothstep(-0.9, 0.35, vH));
        col *= mix(vec3(1.0), vec3(0.06, 0.075, 0.12), uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  mat.uniforms.uMap.value = tex;
  mat.uniforms.uAvg.value.copy(avg);

  // 3 grappes par arbre : silhouette irrégulière, comme un vrai houppier
  const PER = 3;
  const crowns = new THREE.InstancedMesh(geo, mat, list.length * PER);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 6, 1, true);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4a3f33 }), list.length);
  const dummy = new THREE.Object3D();
  list.forEach((t, i) => {
    const ry = t.r * 1.25 * t.h;
    const cy = 2.2 + ry * 0.85;
    for (let k = 0; k < PER; k++) {
      const a = t.rot + (k / PER) * TAU + rnd(i, 10 + k) * 1.2;
      const off = t.r * (k === 0 ? 0.12 : 0.42 + rnd(i, 20 + k) * 0.2);
      const sr = t.r * (k === 0 ? 0.82 : 0.6 + rnd(i, 30 + k) * 0.18);
      dummy.position.set(t.x + Math.cos(a) * off, cy + ry * (k === 0 ? 0.18 : -0.12 + rnd(i, 40 + k) * 0.22), t.z + Math.sin(a) * off);
      dummy.rotation.set(rnd(i, 50 + k) * 0.6, a, rnd(i, 60 + k) * 0.6);
      dummy.scale.set(sr, sr * 1.15 * t.h, sr);
      dummy.updateMatrix();
      crowns.setMatrixAt(i * PER + k, dummy.matrix);
    }
    dummy.position.set(t.x, 0, t.z);
    dummy.scale.set(1, cy, 1);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
  });
  crowns.computeBoundingSphere();
  trunks.computeBoundingSphere();
  crowns.userData.noCast = trunks.userData.noCast = true;
  root.add(crowns, trunks);
  refs.nightFns.push((k) => {
    mat.uniforms.uNight.value = k;
  });
  return { count: list.length };
}

/** Fusionne les sommets confondus (géométrie non indexée → indexée). */
function mergeVerticesSimple(geo) {
  const pos = geo.attributes.position;
  const map = new Map();
  const verts = [];
  const index = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = verts.length / 3;
      map.set(key, k);
      verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    index.push(k);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(index);
  return out;
}

/* ── Ciel photographique ──────────────────────────────────────────────── */

/**
 * Prépare la photo du ciel : on retire la zone du soleil photographié (le soleil
 * est redessiné à la position réelle de la lumière), puis on fond le bord droit
 * dans le bord gauche pour que le ciel fasse le tour de l'horizon sans couture.
 */
function skyTile(img) {
  const x0 = Math.round(img.width * 0.235);
  const W = img.width - x0;
  const H = img.height;
  const ov = Math.round(W * 0.16);
  const T = W - ov;
  const c = document.createElement('canvas');
  c.width = T;
  c.height = H;
  const g = c.getContext('2d');
  g.drawImage(img, x0, 0, T, H, 0, 0, T, H);
  const strip = document.createElement('canvas');
  strip.width = ov;
  strip.height = H;
  const sg = strip.getContext('2d');
  sg.drawImage(img, x0 + T, 0, ov, H, 0, 0, ov, H);
  sg.globalCompositeOperation = 'destination-in';
  const grd = sg.createLinearGradient(0, 0, ov, 0);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = grd;
  sg.fillRect(0, 0, ov, H);
  g.drawImage(strip, 0, 0);
  return c;
}

export function photoSky(img, sunDir) {
  const tile = skyTile(img);
  const tex = new THREE.CanvasTexture(tile);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  const zenith = averageColor(tile, 0, 0, tile.width, 6);
  const low = averageColor(tile, 0, tile.height - 40, tile.width, 40);
  // voile de l'horizon : bleu pâle, issu du bas de la photo
  const haze = low.clone().lerp(new THREE.Color().setRGB(0.8, 0.87, 0.95, THREE.SRGBColorSpace), 0.55);

  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSky: { value: tex },
      uSun: { value: sunDir.clone() },
      uNight: { value: 0 },
      uZenith: { value: zenith },
      uHaze: { value: haze },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform sampler2D uSky;
      uniform vec3 uSun;
      uniform float uNight;
      uniform vec3 uZenith;
      uniform vec3 uHaze;
      uniform float uTime;
      varying vec3 vDir;
      float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float e = asin(clamp(d.y, -1.0, 1.0));
        // 3 répétitions de la photo autour de l'horizon ; bas de la photo ≈ horizon
        float rep = 3.0 / 6.2831853;
        float a1 = atan(d.z, d.x);
        float a2 = atan(-d.z, -d.x);
        vec2 uv = vec2(a1 * rep + uTime * 0.0012, (e - 0.01) / 1.2);
        // dérivées prises sur l'angle continu (pas de trait à la couture de atan)
        vec2 g1 = vec2(dFdx(a1), dFdy(a1));
        vec2 g2 = vec2(dFdx(a2), dFdy(a2));
        vec2 ga = (abs(g1.x) + abs(g1.y) < abs(g2.x) + abs(g2.y)) ? g1 : g2;
        vec2 gx = vec2(ga.x * rep, dFdx(uv.y));
        vec2 gy = vec2(ga.y * rep, dFdy(uv.y));
        vec3 col = textureGrad(uSky, vec2(uv.x, clamp(uv.y, 0.003, 0.997)), gx, gy).rgb;
        col = mix(col, uZenith, smoothstep(0.8, 1.1, uv.y));
        col = mix(col, uHaze, (1.0 - smoothstep(-0.01, 0.32, e)) * 0.72);
        col = mix(col, uHaze, smoothstep(0.0, -0.06, e));

        // Soleil (comme la photo : disque éclatant, halo et rayons)
        vec3 s = normalize(uSun);
        float ang = acos(clamp(dot(d, s), -1.0, 1.0));
        vec3 t1 = normalize(cross(s, vec3(0.0, 1.0, 0.0)));
        vec3 t2 = cross(t1, s);
        float th = atan(dot(d, t2), dot(d, t1));
        float rays = pow(abs(cos(th * 6.0)), 40.0) + 0.6 * pow(abs(cos(th * 9.0 + 0.7)), 70.0) + 0.35 * pow(abs(cos(th * 15.0 + 0.2)), 90.0);
        vec3 sunAdd = vec3(1.0, 0.97, 0.9) * (smoothstep(0.018, 0.010, ang) * 9.0 + exp(-ang * 24.0) * 1.4 + exp(-ang * 6.0) * 0.22 + rays * exp(-ang * 6.5) * 1.1);
        col += sunAdd * (1.0 - uNight);

        // Nuit : dégradé sombre + étoiles (les nuages de la photo restent à peine visibles)
        float h = max(d.y, 0.0);
        vec3 night = mix(vec3(0.010, 0.017, 0.045), vec3(0.0001, 0.0006, 0.004), pow(smoothstep(0.0, 0.75, h), 0.7));
        night += vec3(0.10, 0.03, 0.004) * (1.0 - smoothstep(0.0, 0.18, h)) * 0.5;
        float st = step(0.9975, hash3(floor(d * 380.0))) * smoothstep(0.05, 0.3, h);
        night += vec3(st) * 0.8 + col * 0.015;
        col = mix(col, night, uNight);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { material, haze };
}
