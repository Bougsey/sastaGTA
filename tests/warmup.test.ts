import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { shaderSamples, whenReady } from '../src/core/warmup';

/** programs that finish after a set number of looks */
const after = (n: number) => ({ left: n, isReady() { return --this.left < 0; } });

describe('graphics warm-up', () => {
  it('waits for every program and the bar only moves forward', async () => {
    const seen: number[] = [], list = [after(0), after(3), after(1), after(6)];
    expect(await whenReady(() => list, (p) => seen.push(p), 1000, () => 0, async () => {})).toBe(true);
    expect(seen.at(-1)).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });
  it('gives up after the limit instead of hanging on a stuck driver', async () => {
    let t = 0;
    expect(await whenReady(() => [{ isReady: () => false }], () => {}, 500, () => t, async (ms) => { t += ms; })).toBe(false);
    expect(t).toBeLessThan(700);
  });
  it('nothing to compile is fine', async () => {
    expect(await whenReady(() => [], () => {}, 500, () => 0, async () => {})).toBe(true);
  });
});

describe('what to compile', () => {
  it('one of each: same material and kind of object only once, hidden ones included', () => {
    const scene = new THREE.Scene(), box = new THREE.BoxGeometry(), a = new THREE.MeshBasicMaterial(), b = new THREE.MeshBasicMaterial();
    for (let i = 0; i < 50; i++) scene.add(new THREE.Mesh(box, a));
    const hidden = new THREE.Mesh(box, b);
    hidden.visible = false;
    const plain = new THREE.InstancedMesh(box, a, 4), coloured = new THREE.InstancedMesh(box, a, 4);
    coloured.setColorAt(0, new THREE.Color());
    scene.add(hidden, plain, coloured, new THREE.InstancedMesh(box, a, 9), new THREE.Group());
    expect(shaderSamples(scene)).toHaveLength(4);
  });
});
