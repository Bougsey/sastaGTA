import { describe, expect, it } from 'vitest';
import { at, cellVisible, ChunkedInstances, partitionByCell } from '../src/world/chunks';
import * as THREE from 'three';

describe('chunked instances', () => {
  it('partitions points into cells with stable local indices', () => {
    const pts = [{ x: 1, z: 1 }, { x: 150, z: 1 }, { x: 5, z: 9 }, { x: -3, z: 2 }];
    const { cells, cellOf, local } = partitionByCell(pts, 100);
    expect(cells.length).toBe(3); // (0,0), (1,0), (-1,0)
    expect(cellOf[0]).toBe(cellOf[2]);
    expect(local[0]).toBe(0);
    expect(local[2]).toBe(1);
    expect(cells[cellOf[3]].cx).toBe(-1);
    // every point appears exactly once
    expect(cells.flatMap((c) => c.items).sort()).toEqual([0, 1, 2, 3]);
  });

  it('measures draw distance to the cell edge', () => {
    expect(cellVisible(300, 0, 50, 0, 0, 260)).toBe(true); // edge at 250
    expect(cellVisible(400, 0, 50, 0, 0, 260)).toBe(false);
  });

  it('splits into meshes, routes matrix updates and culls far cells', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial();
    const list = [at(0, 0, 0), at(10, 0, 0), at(500, 0, 0)];
    const ch = new ChunkedInstances(geo, mat, list, { cell: 100, maxDist: 200, colors: [0xff0000, 0x00ff00, 0x0000ff] });
    expect(ch.count).toBe(2);
    const far = ch.meshes.find((m) => m.count === 1)!;
    const m = new THREE.Matrix4();
    ch.setMatrixAt(2, at(505, 1, 0));
    far.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBe(505);
    const c = new THREE.Color();
    far.getColorAt(0, c);
    expect(c.getHex()).toBe(0x0000ff);
    ch.cull(0, 0);
    expect(far.visible).toBe(false);
    expect(ch.meshes.find((x) => x !== far)!.visible).toBe(true);
    ch.dispose();
  });
  it('shadow-only batches draw nothing on screen and every instance in the shadow pass', () => {
    const geo = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
    const ch = new ChunkedInstances(geo, mat, [at(0, 0, 0), at(5, 0, 5), at(300, 0, 0)], { cell: 60, maxDist: 240, shadowOnly: true });
    expect(ch.meshes.length).toBe(2);
    let drawn = 0;
    for (const m of ch.meshes) {
      expect([m.count, m.castShadow, m.receiveShadow]).toEqual([0, true, false]);
      expect(m.boundingSphere!.radius).toBeGreaterThan(0.5); // still culled by where the instances are
      (m.onBeforeShadow as () => void)();
      drawn += m.count;
      (m.onAfterShadow as () => void)();
      expect(m.count).toBe(0);
    }
    expect(drawn).toBe(3);
    ch.dispose();
  });
});
