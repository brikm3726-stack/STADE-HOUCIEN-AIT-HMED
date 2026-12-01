import * as THREE from 'three';
import { sep, outward } from './shape.js';

const TAU = Math.PI * 2;

/** Drapeau vert / jaune (sans texte). */
function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = '#ffd21f';
  g.fillRect(0, 0, 128, 40);
  g.fillStyle = '#12a14b';
  g.fillRect(0, 40, 128, 40);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Matériau de tissu qui ondule (drapeaux) : déformation dans le vertex shader. */
export function wavingMaterial(params, uniforms, length = 4) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, ...params });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float w = clamp(position.x / ${length.toFixed(2)}, 0.0, 1.0);
        float ph = 0.0;
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
        #endif
        transformed.z += sin(position.x * 1.7 - uTime * 5.5 + ph) * 0.32 * w;
        transformed.y += sin(position.x * 1.1 - uTime * 3.7 + ph) * 0.08 * w - w * w * 0.25;`
      );
  };
  return m;
}

/**
 * Toiture tendue moderne (inspirée de l'image de référence) :
 * panneaux de membrane alternés vert / blanc, mâts inclinés avec câbles,
 * anneaux de compression, anneau LED sous la rive intérieure, drapeaux en tête de mât.
 */
export function buildRoof(root, refs, { low, panels = 48, oIn = 12, oOut = 31.5, yIn = 30.5, yOut = 27.2, flagTextures = [] }) {
  const sub = low ? 4 : 8;
  const radial = low ? 8 : 14;

  /* Texture d'un panneau : bande intérieure blanche aux vagues nettes, extérieur vert,
     coutures de membrane (comme la photo du stade de Tizi Ouzou) */
  const panelTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#7ccb8b';
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#f4f6f2';
    g.beginPath();
    g.moveTo(0, 0);
    for (let x = 0; x <= 256; x += 4) g.lineTo(x, 512 * (0.32 + 0.26 * Math.sin((Math.PI * x) / 256)));
    g.lineTo(256, 0);
    g.closePath();
    g.fill();
    // coutures radiales et nervures de bord
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1;
    for (let x = 32; x < 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 512);
      g.stroke();
    }
    g.fillStyle = 'rgba(235,240,236,0.95)';
    g.fillRect(0, 0, 3, 512);
    g.fillRect(253, 0, 3, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.anisotropy = 8;
    return t;
  })();

  /* Membrane ------------------------------------------------------------ */
  const pos = [];
  const col = [];
  const uvs = [];
  const idx = [];
  for (let pnl = 0; pnl < panels; pnl++) {
    const base = pos.length / 3;
    for (let k = 0; k <= sub; k++) {
      // léger chevauchement entre panneaux : pas d'interstice dans l'ombre portée
      const phi = ((pnl - 0.02 + (1.04 * k) / sub) / panels) * TAU;
      const across = Math.sin((Math.PI * k) / sub); // creux au milieu du panneau
      for (let j = 0; j <= radial; j++) {
        const u = j / radial;
        // bord intérieur festonné : arches entre les nervures (comme la photo du stade)
        const oInK = oIn + 2.4 * across;
        const o = oInK + (oOut - oInK) * u;
        const p = sep(phi, o);
        const y = yIn + (yOut - yIn) * u - 1.15 * across * (0.3 + 0.7 * Math.sin(Math.PI * u)) + 0.6 * Math.sin(Math.PI * u);
        pos.push(p.x, y, p.y);
        // dessin du panneau via la texture ; nuance légère un panneau sur deux
        const tint = pnl % 2 ? 1 : 0.95;
        col.push(tint, tint, tint);
        uvs.push(k / sub, u);
      }
    }
    for (let k = 0; k < sub; k++) {
      for (let j = 0; j < radial; j++) {
        const a = base + k * (radial + 1) + j;
        const b = a + radial + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const membrane = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: panelTex, vertexColors: true, roughness: 0.55, metalness: 0.04, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide })
  );
  root.add(membrane);

  /* Anneaux métalliques -------------------------------------------------- */
  const steel = new THREE.MeshStandardMaterial({ color: 0xf1f3f2, roughness: 0.28, metalness: 0.75 });
  const ringCurve = (o, y) =>
    new THREE.CatmullRomCurve3(
      Array.from({ length: 192 }, (_, i) => {
        const p = sep((i / 192) * TAU, o);
        return new THREE.Vector3(p.x, y, p.y);
      }),
      true
    );
  root.add(new THREE.Mesh(new THREE.TubeGeometry(ringCurve(oIn, yIn), 384, 0.38, 8, true), steel));
  root.add(new THREE.Mesh(new THREE.TubeGeometry(ringCurve(oOut, yOut), 384, 0.5, 8, true), steel));

  // Anneau LED sous la rive intérieure (discret le jour, éclatant la nuit)
  const ledRingMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3c4, emissiveIntensity: 0.25, roughness: 0.3 });
  const ledRing = new THREE.Mesh(new THREE.TubeGeometry(ringCurve(oIn + 0.3, yIn - 0.55), 384, 0.14, 6, true), ledRingMat);
  ledRing.userData.noCast = true;
  root.add(ledRing);

  /* Mâts inclinés + câbles ----------------------------------------------- */
  const mastLen = 15;
  const mastGeo = new THREE.CylinderGeometry(0.16, 0.36, mastLen, 10);
  mastGeo.translate(0, mastLen / 2, 0);
  const masts = new THREE.InstancedMesh(mastGeo, steel, panels);
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const cables = [];
  const tops = [];
  for (let k = 0; k < panels; k++) {
    const phi = (k / panels) * TAU;
    const b = sep(phi, oOut + 0.4);
    const n = outward(phi, oOut);
    const base = new THREE.Vector3(b.x, yOut + 0.2, b.y);
    const dir = new THREE.Vector3(n.x * 0.22, 1, n.y * 0.22).normalize();
    dummy.position.copy(base);
    dummy.quaternion.setFromUnitVectors(up, dir);
    dummy.updateMatrix();
    masts.setMatrixAt(k, dummy.matrix);
    const top = base.clone().addScaledVector(dir, mastLen);
    tops.push({ top, phi, n });
    // câbles : vers la rive intérieure, vers le milieu de la membrane, et haubans arrière
    const inner = sep(phi, oIn + 0.5);
    const midP = sep(phi, (oIn + oOut) / 2);
    const back = sep(phi + TAU / panels / 2, oOut + 0.3);
    const back2 = sep(phi - TAU / panels / 2, oOut + 0.3);
    cables.push(top.x, top.y, top.z, inner.x, yIn + 0.2, inner.y);
    cables.push(top.x, top.y, top.z, midP.x, (yIn + yOut) / 2 + 0.7, midP.y);
    cables.push(top.x, top.y, top.z, back.x, yOut, back.y);
    cables.push(top.x, top.y, top.z, back2.x, yOut, back2.y);
  }
  masts.castShadow = true;
  root.add(masts);
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));
  root.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: 0xc9cfcc, transparent: true, opacity: 0.32 })));

  /* Drapeaux animés en tête de mât --------------------------------------- */
  const flagUniforms = { uTime: { value: 0 } };
  // Drapeaux en alternance : Algérie, JSK (sinon drapeau vert / jaune)
  const texs = flagTextures.length ? flagTextures : [flagTexture()];
  const flagGeo = new THREE.PlaneGeometry(4, 2.65, 16, 6);
  flagGeo.translate(2, -1.32, 0);
  const every = low ? 4 : 2;
  const flagCount = Math.ceil(panels / every);
  const flagSets = texs.map((map) => ({ mesh: new THREE.InstancedMesh(flagGeo, wavingMaterial({ map }, flagUniforms, 4), flagCount), n: 0 }));
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 4, 6);
  poleGeo.translate(0, 2, 0);
  const poles = new THREE.InstancedMesh(poleGeo, steel, flagCount);
  let f = 0;
  for (let k = 0; k < panels; k += every) {
    const { top, phi } = tops[k];
    const t = sep(phi + 0.01, 40);
    const t0 = sep(phi, 40);
    const tangent = Math.atan2(-(t.y - t0.y), t.x - t0.x);
    dummy.position.copy(top);
    dummy.quaternion.identity();
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    poles.setMatrixAt(f, dummy.matrix);
    dummy.position.set(top.x, top.y + 4, top.z);
    dummy.rotation.set(0, tangent, 0);
    dummy.updateMatrix();
    const set = flagSets[f % flagSets.length];
    set.mesh.setMatrixAt(set.n++, dummy.matrix);
    f++;
  }
  for (const set of flagSets) {
    set.mesh.count = set.n;
    root.add(set.mesh);
  }
  poles.count = f;
  root.add(poles);
  refs.animated.push((dt, time) => {
    flagUniforms.uTime.value = time;
  });
  refs.flagUniforms = flagUniforms;

  // Nuit : l'anneau LED s'illumine
  refs.nightFns.push((k) => {
    ledRingMat.emissiveIntensity = 0.25 + k * 3.2;
  });

  return { membrane, masts };
}
