import * as THREE from 'three';

/**
 * Headwear and sunglasses from the character creator, built from a few primitives. Built in
 * metres around the top of the head (origin), +z = the way the face points, y up.
 * 1 cap · 2 beanie · 3 fedora · 4 straw hat · 5 bandana · 6 ski mask (street crooks only)
 */

const geo = {
  dome: new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  disc: new THREE.CylinderGeometry(1, 1, 1, 20),
  crown: new THREE.CylinderGeometry(0.9, 1, 1, 16),
  ring: new THREE.TorusGeometry(1, 0.12, 6, 20),
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.SphereGeometry(1, 16, 12),
};

function part(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = true;
  return mesh;
}

/** `mats` collects the materials made so the caller can dispose them. */
export function makeHeadwear(kind: number, color: number, mats: THREE.Material[]): THREE.Group | null {
  if (kind < 1 || kind > 6) return null;
  const g = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ color: kind === 4 ? 0xd8bd78 : color, roughness: kind === 3 ? 0.6 : 0.85 });
  const band = new THREE.MeshStandardMaterial({ color: kind === 4 ? color : 0x1a1a1a, roughness: 0.7 });
  mats.push(main, band);
  switch (kind) {
    case 1: // baseball cap, peak forward
      g.add(part(geo.dome, main, 0, -0.05, -0.005, 0.105, 0.085, 0.11));
      g.add(part(geo.disc, main, 0, -0.048, 0.1, 0.085, 0.008, 0.07));
      g.add(part(geo.box, band, 0, 0.034, -0.005, 0.014, 0.012, 0.014));
      break;
    case 2: // beanie with a rolled cuff
      g.add(part(geo.dome, main, 0, -0.055, -0.005, 0.108, 0.11, 0.112));
      g.add(part(geo.ring, main, 0, -0.055, -0.005, 0.104, 0.108, 0.13).rotateX(Math.PI / 2));
      break;
    case 3: // fedora
      g.add(part(geo.crown, main, 0, -0.005, -0.005, 0.088, 0.09, 0.095));
      g.add(part(geo.disc, main, 0, -0.048, -0.005, 0.165, 0.008, 0.17));
      g.add(part(geo.disc, band, 0, -0.033, -0.005, 0.092, 0.02, 0.098));
      break;
    case 4: // wide straw hat
      g.add(part(geo.crown, main, 0, -0.01, -0.005, 0.092, 0.08, 0.098));
      g.add(part(geo.disc, main, 0, -0.046, -0.005, 0.22, 0.008, 0.22));
      g.add(part(geo.disc, band, 0, -0.035, -0.005, 0.095, 0.018, 0.1));
      break;
    case 5: // bandana tied at the back
      g.add(part(geo.dome, main, 0, -0.06, -0.005, 0.106, 0.07, 0.11));
      g.add(part(geo.box, main, 0, -0.07, -0.12, 0.035, 0.03, 0.03));
      break;
    case 6: { // ski mask: the whole head, with a light band where the eyes look out
      g.add(part(geo.ball, main, 0, -0.115, 0.004, 0.094, 0.135, 0.112));
      band.color.setHex(0xb9b2a6);
      g.add(part(geo.box, band, 0, -0.108, 0.1, 0.088, 0.02, 0.022));
      break;
    }
  }
  return g;
}

/** Dark lenses at eye level (about 11 cm under the top of the head). */
export function makeShades(mats: THREE.Material[]): THREE.Group {
  const g = new THREE.Group();
  const lens = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.15, metalness: 0.6 });
  mats.push(lens);
  for (const x of [-0.033, 0.033]) g.add(part(geo.box, lens, x, -0.112, 0.098, 0.044, 0.026, 0.008));
  g.add(part(geo.box, lens, 0, -0.105, 0.1, 0.03, 0.006, 0.006));
  for (const x of [-0.064, 0.064]) g.add(part(geo.box, lens, x, -0.106, 0.05, 0.005, 0.006, 0.1));
  return g;
}
