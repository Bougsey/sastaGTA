import * as THREE from 'three';
import type { VehicleConfig } from './configs';
import type { PartId } from './parts';
import { vehicleShared, type VehicleMeshParts } from './VehicleMesh';

/**
 * Original special vehicles: a light propeller plane (parked at every airport, flyable) and
 * a battle tank (military base). Same parts interface as the cars: no drawn wheels, no
 * breakable panels. `rotor` is the propeller (plane) or the turret (tank).
 */

function emptyDetachables(door: THREE.Group): Record<PartId, THREE.Group> {
  const d = {} as Record<PartId, THREE.Group>;
  for (const id of ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'] as PartId[]) {
    d[id] = id === 'door' ? door : new THREE.Group();
  }
  return d;
}

function box(root: THREE.Object3D, m: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number, w: number, h: number, d: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = true;
  root.add(mesh);
  return mesh;
}

/** Four-seat high-wing prop plane ("Kite 172"-style original): fuselage, wing, tail, tricycle gear. */
export function buildPlaneMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = vehicleShared();
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  let bodyGeo = s.bodyGeos.get(cfg.id);
  if (!bodyGeo) {
    bodyGeo = new THREE.BoxGeometry(1.3, 1.3, 7.2, 3, 2, 10);
    const pos = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z > 2.2) {
        // nose: taper to the spinner
        const k = (z - 2.2) / 1.4;
        pos.setX(i, pos.getX(i) * (1 - 0.45 * k));
        pos.setY(i, pos.getY(i) * (1 - 0.4 * k));
      } else if (z < 0) {
        // tail cone: narrows and rises
        const k = -z / 3.6;
        pos.setX(i, pos.getX(i) * (1 - 0.8 * k));
        pos.setY(i, pos.getY(i) * (1 - 0.7 * k) + 0.35 * k);
      }
    }
    bodyGeo.computeVertexNormals();
    s.bodyGeos.set(cfg.id, bodyGeo);
  }
  const geo = bodyGeo.clone();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.35 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  root.add(body);
  const accent = new THREE.MeshStandardMaterial({ color: 0xc8322b, roughness: 0.45, metalness: 0.3 });
  // windscreen + side windows
  const cabin = box(root, s.glass, s.lightGeo, 0, 0.35, 1.0, 1.24, 0.6, 1.9);
  // high wing with struts, red tips
  box(root, bodyMat, s.lightGeo, 0, 0.78, 0.7, 10.6, 0.14, 1.5);
  for (const sx of [-1, 1]) {
    box(root, accent, s.lightGeo, sx * 5.1, 0.78, 0.7, 0.5, 0.15, 1.5);
    const strut = box(root, s.trim, s.lightGeo, sx * 1.55, 0.1, 0.8, 0.06, 1.5, 0.1);
    strut.rotation.z = sx * 0.95;
  }
  // tailplane + fin
  box(root, bodyMat, s.lightGeo, 0, 0.42, -3.25, 3.4, 0.1, 0.9);
  const fin = box(root, accent, s.lightGeo, 0, 1.05, -3.2, 0.1, 1.3, 1.0);
  fin.rotation.x = -0.25;
  // cheat line
  box(root, accent, s.lightGeo, 0, -0.1, 0.3, 1.32, 0.12, 5.2);
  // tricycle gear
  const tyre = new THREE.CylinderGeometry(0.26, 0.26, 0.16, 14).rotateZ(Math.PI / 2);
  for (const [x, z] of [[0, 2.5], [-1.0, 0.3], [1.0, 0.3]] as const) {
    box(root, s.trim, s.lightGeo, x, -0.75, z, 0.07, 0.5, 0.07);
    const w = new THREE.Mesh(tyre, s.tire);
    w.position.set(x, -0.98, z);
    root.add(w);
  }
  // propeller: `rotor` spins about its local Y, so stand it on end facing forward
  const hub = new THREE.Group();
  hub.position.set(0, 0, 3.65);
  hub.rotation.x = Math.PI / 2;
  const rotor = new THREE.Group();
  box(rotor, s.chrome, s.lightGeo, 0, 0, 0, 0.3, 0.35, 0.3);
  box(rotor, s.trim, s.lightGeo, 0, 0.05, 0, 2.3, 0.04, 0.16);
  box(rotor, s.trim, s.lightGeo, 0, 0.05, 0, 0.16, 0.04, 2.3);
  hub.add(rotor);
  root.add(hub);
  const tailRotor = new THREE.Group();
  root.add(tailRotor);
  const door = new THREE.Group();
  door.position.set(0.66, 0.1, 1.5);
  const doorMesh = new THREE.Mesh(s.lightGeo, bodyMat);
  doorMesh.scale.set(0.04, 1.0, 1.0);
  doorMesh.position.set(0, 0, -0.5);
  door.add(doorMesh);
  root.add(door);
  const hl = box(root, s.head, s.lightGeo, 0, -0.35, 3.3, 0.2, 0.1, 0.1);
  hl.castShadow = false;
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  box(root, tailMat, s.lightGeo, 0, 1.7, -3.5, 0.1, 0.1, 0.1);
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels: [], wheelSpin: [], door, tailMat, lightBar: null, basePositions, detachables: emptyDetachables(door), rotor, tailRotor, lodMid: [], lodFar: [] };
}

/** Battle tank: hull, track pods with road wheels, a turret that follows the camera, long gun. */
export function buildTankMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = vehicleShared();
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const [hx, , hz] = cfg.halfExtents;
  let bodyGeo = s.bodyGeos.get(cfg.id);
  if (!bodyGeo) {
    bodyGeo = new THREE.BoxGeometry(hx * 2 - 1.0, 0.95, hz * 2 - 0.2, 2, 2, 6);
    const pos = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // sloped glacis at the front, undercut at the back
      const z = pos.getZ(i), y = pos.getY(i);
      if (z > hz - 1.4 && y > 0) pos.setY(i, y - 0.5 * ((z - (hz - 1.4)) / 1.3));
      if (z < -hz + 0.9 && y < 0) pos.setY(i, y + 0.3);
    }
    bodyGeo.computeVertexNormals();
    s.bodyGeos.set(cfg.id, bodyGeo);
  }
  const geo = bodyGeo.clone();
  geo.translate(0, 0.1, 0);
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.15 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  root.add(body);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1a, roughness: 0.95 });
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.5, 12).rotateZ(Math.PI / 2);
  for (const sx of [-1, 1]) {
    box(root, dark, s.lightGeo, sx * (hx - 0.32), -0.3, 0, 0.64, 0.95, hz * 2);
    box(root, bodyMat, s.lightGeo, sx * (hx - 0.32), 0.25, 0, 0.74, 0.1, hz * 2 + 0.1);
    for (let k = 0; k < 6; k++) {
      const w = new THREE.Mesh(wheelGeo, s.trim);
      w.position.set(sx * (hx - 0.05), -0.42, -hz + 0.7 + k * ((hz * 2 - 1.4) / 5));
      root.add(w);
    }
  }
  // turret (yaws with the camera) + gun + hatch + machine-gun stub
  const rotor = new THREE.Group();
  rotor.position.set(0, 0.6, -0.2);
  const turretGeo = new THREE.CylinderGeometry(1.15, 1.4, 0.75, 10);
  const turret = new THREE.Mesh(turretGeo, bodyMat);
  turret.position.y = 0.38;
  turret.scale.set(1, 1, 1.25);
  turret.castShadow = true;
  rotor.add(turret);
  const barrelGeo = new THREE.CylinderGeometry(0.11, 0.13, 4.4, 10).rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, dark);
  barrel.position.set(0, 0.42, 3.4);
  barrel.castShadow = true;
  rotor.add(barrel);
  box(rotor, dark, s.lightGeo, 0, 0.42, 5.55, 0.34, 0.34, 0.5);
  box(rotor, dark, s.lightGeo, 0.45, 0.82, -0.3, 0.6, 0.12, 0.6);
  box(rotor, dark, s.lightGeo, -0.5, 0.95, 0.1, 0.08, 0.08, 0.9);
  root.add(rotor);
  const tailRotor = new THREE.Group();
  root.add(tailRotor);
  const cabin = new THREE.Mesh(s.lightGeo, s.glass);
  cabin.scale.set(0.5, 0.12, 0.05);
  cabin.position.set(0.5, 0.5, hz - 1.5);
  root.add(cabin);
  const door = new THREE.Group();
  root.add(door);
  const hl = box(root, s.head, s.lightGeo, hx - 0.9, 0.4, hz - 0.4, 0.25, 0.14, 0.1);
  hl.castShadow = false;
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  box(root, tailMat, s.lightGeo, hx - 0.9, 0.35, -hz + 0.1, 0.25, 0.12, 0.08);
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels: [], wheelSpin: [], door, tailMat, lightBar: null, basePositions, detachables: emptyDetachables(door), rotor, tailRotor, lodMid: [], lodFar: [] };
}
