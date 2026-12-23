import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ExtraKind } from './extraKinds';

/**
 * Geometry for the optional rig extras (see extraKinds.ts). Coordinates are in the local
 * frame of the rig part each extra follows: pelvis (origin at the hip joint), chest (origin at
 * the waist, torso up to +0.5) or head (origin at the neck top, skull centre at y 0.12).
 * +Z is forward, +X the character's left.
 */

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

/** a flat strip (cloth band) from a to b */
function strip(a: [number, number, number], b: [number, number, number], width: number, thick = 0.012): THREE.BufferGeometry {
  _a.set(...a);
  _b.set(...b);
  const len = _a.distanceTo(_b);
  const g = new THREE.BoxGeometry(width, len, thick);
  _q.setFromUnitVectors(Y, _b.clone().sub(_a).normalize());
  g.applyQuaternion(_q);
  g.translate((_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2);
  return g.toNonIndexed();
}

/** an open lathe skirt from (radius, y) pairs, top first; flattened front-to-back */
function skirt(profile: [number, number][], depth = 0.88): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y)).reverse();
  return new THREE.LatheGeometry(pts, 18).scale(1, 1, depth);
}

function geometryFor(kind: ExtraKind): THREE.BufferGeometry {
  switch (kind) {
    case 'skirtLong':
      return skirt([[0.15, 0.08], [0.178, 0.0], [0.195, -0.12], [0.21, -0.35], [0.245, -0.62], [0.29, -0.87]]);
    case 'wrapLong':
      return skirt([[0.15, 0.08], [0.18, 0.0], [0.19, -0.2], [0.195, -0.5], [0.215, -0.8]], 0.9);
    case 'tunic':
      return skirt([[0.15, 0.08], [0.18, 0.0], [0.198, -0.18], [0.215, -0.48]], 0.86);
    case 'pallu':
      // from the right hip across the chest, over the left shoulder, hanging down the back
      return mergeGeometries([
        strip([-0.15, 0.02, 0.125], [0.0, 0.28, 0.14], 0.15),
        strip([0.0, 0.28, 0.14], [0.15, 0.46, 0.07], 0.14),
        strip([0.15, 0.46, 0.07], [0.16, 0.49, -0.03], 0.13),
        strip([0.16, 0.49, -0.03], [0.12, 0.1, -0.13], 0.16),
        strip([0.12, 0.1, -0.13], [0.1, -0.3, -0.15], 0.17),
      ])!;
    case 'dupatta':
      // a V across the chest, the ends thrown back over both shoulders
      return mergeGeometries([
        strip([0.15, 0.47, 0.05], [0.0, 0.3, 0.135], 0.1),
        strip([0.0, 0.3, 0.135], [-0.15, 0.47, 0.05], 0.1),
        ...[1, -1].flatMap((sx) => [
          strip([sx * 0.15, 0.47, 0.05], [sx * 0.16, 0.49, -0.04], 0.1),
          strip([sx * 0.16, 0.49, -0.04], [sx * 0.14, 0.02, -0.13], 0.11),
        ]),
      ])!;
    case 'pendant':
      return mergeGeometries([
        strip([0.055, 0.47, 0.065], [0.0, 0.37, 0.124], 0.006, 0.004),
        strip([-0.055, 0.47, 0.065], [0.0, 0.37, 0.124], 0.006, 0.004),
        new THREE.BoxGeometry(0.008, 0.034, 0.005).translate(0, 0.35, 0.126).toNonIndexed(),
        new THREE.BoxGeometry(0.022, 0.008, 0.005).translate(0, 0.356, 0.126).toNonIndexed(),
      ])!;
    case 'turban': {
      // a wrapped dome over the skull, with the folds meeting in a peak above the forehead
      const dome = new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58).scale(1, 0.95, 1.1).translate(0, 0.14, -0.008);
      const peak = new THREE.BoxGeometry(0.1, 0.1, 0.03).rotateZ(Math.PI / 4).scale(1, 0.9, 1).translate(0, 0.2, 0.1);
      const band = new THREE.CylinderGeometry(0.118, 0.112, 0.06, 16, 1, true).scale(1, 1, 1.08).translate(0, 0.15, -0.005);
      return mergeGeometries([dome.toNonIndexed(), peak.toNonIndexed(), band.toNonIndexed()])!;
    }
    case 'hijab': {
      // covers the head and neck, open at the face (+Z)
      const open = 1.15;
      const hood = new THREE.SphereGeometry(0.124, 18, 12, Math.PI / 2 + open, Math.PI * 2 - open * 2, 0, Math.PI * 0.84).scale(1, 1.12, 1.08).translate(0, 0.12, -0.004);
      const drape = new THREE.CylinderGeometry(0.1, 0.19, 0.16, 16, 1, true).translate(0, -0.02, -0.01);
      return mergeGeometries([hood.toNonIndexed(), drape.toNonIndexed()])!;
    }
    case 'skullcap':
      return new THREE.SphereGeometry(0.108, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.28).scale(1, 1.12, 1.06).translate(0, 0.123, -0.004);
    case 'beard':
      return new THREE.SphereGeometry(0.084, 14, 8, 0, Math.PI, Math.PI * 0.42, Math.PI * 0.5).scale(1.08, 1.05, 1.12).translate(0, 0.075, 0.018);
    case 'moustache':
      return new THREE.BoxGeometry(0.052, 0.012, 0.016).translate(0, 0.088, 0.104);
    case 'bun':
      return new THREE.SphereGeometry(0.05, 10, 8).scale(1, 0.85, 0.9).translate(0, 0.16, -0.118);
    case 'braid':
      return new THREE.CapsuleGeometry(0.024, 0.34, 3, 8).translate(0, -0.08, -0.115).rotateX(0.08);
    case 'bindi':
      return new THREE.SphereGeometry(0.0075, 6, 4).scale(1, 1, 0.4).translate(0, 0.152, 0.103);
    case 'tilak':
      return new THREE.BoxGeometry(0.009, 0.032, 0.004).translate(0, 0.164, 0.1);
    case 'sunglasses':
      return mergeGeometries([
        new THREE.BoxGeometry(0.046, 0.026, 0.01).translate(0.036, 0.135, 0.108).toNonIndexed(),
        new THREE.BoxGeometry(0.046, 0.026, 0.01).translate(-0.036, 0.135, 0.108).toNonIndexed(),
        new THREE.BoxGeometry(0.03, 0.006, 0.008).translate(0, 0.142, 0.11).toNonIndexed(),
        new THREE.BoxGeometry(0.006, 0.006, 0.1).translate(0.075, 0.14, 0.06).toNonIndexed(),
        new THREE.BoxGeometry(0.006, 0.006, 0.1).translate(-0.075, 0.14, 0.06).toNonIndexed(),
      ])!;
    case 'skirtShort':
      return skirt([[0.15, 0.08], [0.178, 0.0], [0.198, -0.12], [0.215, -0.25]], 0.9);
    case 'jacket': {
      // an open jacket: a shell round the torso with the front left open, plus lapels
      const open = 0.75;
      const shell = new THREE.CylinderGeometry(0.185, 0.17, 0.52, 18, 1, true, open / 2 + Math.PI / 2 - Math.PI, Math.PI * 2 - open).scale(1, 1, 0.78).translate(0, 0.25, -0.005);
      return mergeGeometries([
        shell.toNonIndexed(),
        strip([0.1, 0.48, 0.1], [0.06, 0.2, 0.15], 0.05),
        strip([-0.1, 0.48, 0.1], [-0.06, 0.2, 0.15], 0.05),
      ])!;
    }
    case 'quiff':
      return new THREE.SphereGeometry(0.105, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1.02, 0.75, 1.12).translate(0, 0.19, 0.012);
    case 'balaclava': {
      // two shells that leave a slit at the eyes
      const top = new THREE.SphereGeometry(0.121, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.4).scale(1, 1.12, 1.08).translate(0, 0.12, 0);
      const low = new THREE.SphereGeometry(0.121, 16, 6, 0, Math.PI * 2, Math.PI * 0.54, Math.PI * 0.4).scale(1, 1.12, 1.08).translate(0, 0.12, 0);
      const back = new THREE.SphereGeometry(0.12, 10, 4, Math.PI * 0.75, Math.PI * 1.5, Math.PI * 0.38, Math.PI * 0.18).scale(1, 1.12, 1.08).translate(0, 0.12, 0);
      return mergeGeometries([top.toNonIndexed(), low.toNonIndexed(), back.toNonIndexed()])!;
    }
    case 'bandana':
      return mergeGeometries([
        new THREE.SphereGeometry(0.121, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1, 1.02, 1.08).translate(0, 0.14, -0.004).toNonIndexed(),
        new THREE.BoxGeometry(0.05, 0.05, 0.04).translate(0, 0.14, -0.14).toNonIndexed(),
      ])!;
    case 'chain':
      return mergeGeometries([
        strip([0.06, 0.48, 0.07], [0.0, 0.4, 0.125], 0.012, 0.006),
        strip([-0.06, 0.48, 0.07], [0.0, 0.4, 0.125], 0.012, 0.006),
      ])!;
    case 'sindoor':
      return new THREE.BoxGeometry(0.008, 0.006, 0.07).rotateX(-0.45).translate(0, 0.252, 0.03);
  }
}

const cache = new Map<ExtraKind, THREE.BufferGeometry>();
export function extraGeometry(kind: ExtraKind): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (!g) {
    g = geometryFor(kind);
    g.computeVertexNormals();
    cache.set(kind, g);
  }
  return g;
}
