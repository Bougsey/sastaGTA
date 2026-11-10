/**
 * Procedural travel props: an airliner (original design: a twin-engine narrow-body with a
 * swept wing and a T-less conventional tail), a car ferry, the terminal sign textures.
 * Built once per city; every mesh shares a few materials.
 */
import * as THREE from 'three';

export interface Built {
  group: THREE.Group;
  disposables: { dispose(): void }[];
}

/** A flat, extruded planform: points (x, z) in the horizontal plane, `t` thick, centred on y. */
function planform(pts: [number, number][], t: number): THREE.ExtrudeGeometry {
  // shape lives in (x, -z) so that rotating it flat keeps +z where we drew it
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  g.translate(0, 0, -t / 2);
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Airliner, nose toward +z, wheels on y = 0. About 30 m long with a 27 m span.
 * `livery` tints the tail, the engine cowls and the cheat line.
 */
export function buildAirliner(livery: number): Built {
  const group = new THREE.Group();
  group.name = 'airliner';
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.35, metalness: 0.15 });
  const paint = new THREE.MeshStandardMaterial({ color: livery, roughness: 0.4, metalness: 0.1 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, roughness: 0.5, metalness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a2330, roughness: 0.2, metalness: 0.6 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xff3030, toneMapped: false });
  const geos: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true) => {
    geos.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    group.add(mesh);
    return mesh;
  };
  const R = 1.9, Y = 3.1, LEN = 20;
  add(new THREE.CylinderGeometry(R, R, LEN, 24).rotateX(Math.PI / 2), white, 0, Y, 0);
  // nose: a stretched half-sphere with a dark cockpit band
  add(new THREE.SphereGeometry(R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 2.1), white, 0, Y, LEN / 2);
  add(new THREE.BoxGeometry(2.6, 0.45, 0.9).rotateX(-0.5), dark, 0, Y + 0.95, LEN / 2 + 2.2, false);
  // tail cone, swept up
  const tail = add(new THREE.ConeGeometry(R, 7.5, 24, 1, true).rotateX(-Math.PI / 2), white, 0, Y + 0.45, -LEN / 2 - 3.6);
  tail.scale.set(1, 0.85, 1);
  // window band + cheat line (both sides)
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.06, 0.32, LEN - 2), dark, s * (R + 0.01), Y + 0.55, 0.3, false);
    add(new THREE.BoxGeometry(0.06, 0.22, LEN + 3), paint, s * (R - 0.03), Y - 0.2, 0.6, false);
  }
  // swept wings (low wing) with engines
  for (const s of [-1, 1]) {
    const pts: [number, number][] = [[0, 3.4], [s * 13.5, -3.2], [s * 13.5, -4.6], [0, -2.6]];
    if (s < 0) pts.reverse();
    add(planform(pts, 0.35), white, 0, Y - 1.2, 0);
    add(new THREE.BoxGeometry(0.2, 1.4, 1.2), paint, s * 13.4, Y - 0.6, -4.1); // winglet
    const eng = add(new THREE.CylinderGeometry(0.95, 0.8, 3.6, 16).rotateX(Math.PI / 2), paint, s * 5.2, Y - 2.1, 2.8);
    eng.castShadow = true;
    add(new THREE.CircleGeometry(0.85, 16), dark, s * 5.2, Y - 2.1, 4.61, false);
    add(new THREE.BoxGeometry(0.25, 0.8, 1.6), grey, s * 5.2, Y - 1.5, 2.2, false); // pylon
    add(new THREE.SphereGeometry(0.12, 6, 4), lamp, s * 13.6, Y - 1.0, -3.4, false);
  }
  // tailplane + fin
  for (const s of [-1, 1]) {
    const pts: [number, number][] = [[0, -LEN / 2 - 2.6], [s * 5.4, -LEN / 2 - 6.4], [s * 5.4, -LEN / 2 - 7.4], [0, -LEN / 2 - 6.2]];
    if (s < 0) pts.reverse();
    add(planform(pts, 0.25), white, 0, Y + 0.6, 0);
  }
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-5.2, 6.2), new THREE.Vector2(-7.4, 6.2), new THREE.Vector2(-6.6, 0)]);
  const fin = new THREE.ExtrudeGeometry(finShape, { depth: 0.3, bevelEnabled: false }).translate(0, 0, -0.15).rotateY(-Math.PI / 2);
  fin.computeVertexNormals();
  add(fin, paint, 0, Y + 1.2, -LEN / 2 - 0.6);
  // landing gear
  const wheel = new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12).rotateZ(Math.PI / 2);
  const strut = new THREE.CylinderGeometry(0.12, 0.12, 1.6, 6);
  geos.push(wheel, strut);
  for (const [x, z] of [[0, LEN / 2 + 0.5], [-2.2, -1], [2.2, -1]]) {
    for (const dx of [-0.32, 0.32]) {
      const w = new THREE.Mesh(wheel, tyre);
      w.position.set(x + dx, 0.55, z);
      group.add(w);
    }
    const st = new THREE.Mesh(strut, grey);
    st.position.set(x, 1.3, z);
    group.add(st);
  }
  return { group, disposables: [...geos, white, paint, grey, dark, tyre, lamp] };
}

/** Car ferry, bow toward +z, waterline at y = 0. */
export function buildFerry(length: number, beam: number, livery: number): Built {
  const group = new THREE.Group();
  group.name = 'ferry';
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x1d2c44, roughness: 0.6, metalness: 0.2 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xa3261e, roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: 0xeef0f0, roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.15, metalness: 0.7, emissive: 0x332a10, emissiveIntensity: 0.6 });
  const paint = new THREE.MeshStandardMaterial({ color: livery, roughness: 0.5 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const bowGeo = new THREE.CylinderGeometry(beam / 2, beam / 2, 3.4, 20, 1, false, -Math.PI / 2, Math.PI);
  const funnel = new THREE.CylinderGeometry(1.1, 1.3, 3.4, 14);
  const part = (m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, g: THREE.BufferGeometry = box) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    group.add(mesh);
  };
  const L = length - beam / 2;
  part(redMat, 0, -1.2, -beam / 4, beam, 1.2, L);
  part(hullMat, 0, 0.9, -beam / 4, beam, 3.0, L);
  // rounded bow
  part(hullMat, 0, 0.6, L / 2 - beam / 4, 1, 1, 1, bowGeo);
  // decks
  part(white, 0, 3.4, -beam / 4 - 2, beam * 0.92, 2.0, L * 0.7);
  part(glass, 0, 3.5, -beam / 4 - 2, beam * 0.94, 0.7, L * 0.66);
  part(white, 0, 5.4, -beam / 4 - 4, beam * 0.75, 2.0, L * 0.42);
  part(glass, 0, 5.6, -beam / 4 - 4 + L * 0.21, beam * 0.7, 0.8, 0.3); // bridge windows
  part(paint, 0, 2.45, -beam / 4, beam + 0.05, 0.35, L + 0.05); // stripe
  part(paint, 0, 7.6, -beam / 4 - 8, 1, 1, 1, funnel);
  return { group, disposables: [hullMat, redMat, white, glass, paint, box, bowGeo, funnel] };
}

/** A sign board texture: big title, small subtitle. */
export function signTexture(title: string, sub: string, fg = '#ffd166', bg = '#0f1722'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 40px Rajdhani, system-ui, sans-serif';
  g.fillText(title, 256, sub ? 36 : 48, 496);
  if (sub) {
    g.fillStyle = '#d8dee6';
    g.font = '600 22px Rajdhani, system-ui, sans-serif';
    g.fillText(sub, 256, 74, 496);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Runway markings (one texture stretched over the strip: threshold bars, centre dashes). */
export function runwayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2b2d31';
  g.fillRect(0, 0, 64, 1024);
  g.fillStyle = '#e9e9e4';
  for (const y0 of [8, 1024 - 40]) for (let x = 6; x < 60; x += 8) g.fillRect(x, y0, 4, 32);
  for (let y = 70; y < 1024 - 70; y += 36) g.fillRect(31, y, 2, 20);
  g.fillRect(2, 0, 2, 1024);
  g.fillRect(60, 0, 2, 1024);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
