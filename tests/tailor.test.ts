import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { generateAppearance } from '../src/character/appearance';
import type { Appearance } from '../src/character/CharacterRig';
import { Tailor, tidyClothes, releaseOutfit } from '../src/character/tailor';
import { dressPlan, hullRadii, isWoman, PIECES, skirtWeights, type Piece } from '../src/character/tailorLogic';
import { mulberry32 } from '../src/world/CityGen';

const base: Appearance = { skin: 1, shirt: 2, sleeve: 1, pants: 3, shoes: 4, hair: 5, eyes: 6, height: 1, width: 1, hairStyle: 0 };

describe('what to wear on a 3D body', () => {
  it('a covered or short-haired woman still gets a woman\'s body', () => {
    expect(isWoman({ hairStyle: 2, female: true })).toBe(true);
    expect(isWoman({ hairStyle: 1 })).toBe(true);
    expect(isWoman({ hairStyle: 0 })).toBe(false);
  });
  it('long skirts hide the legs, head coverings the hair', () => {
    const saree = dressPlan({ ...base, hairStyle: 1, extras: [{ kind: 'skirtLong', color: 9 }, { kind: 'pallu', color: 9 }] });
    expect([saree.hideLegs, saree.hideHair]).toEqual([true, false]);
    const turban = dressPlan({ ...base, hairStyle: 2, extras: [{ kind: 'turban', color: 9 }] });
    expect([turban.hideLegs, turban.hideHair]).toEqual([false, true]);
    expect(dressPlan({ ...base, hairStyle: 2, extras: [{ kind: 'skullcap', color: 9 }] }).hideHair).toBe(false);
  });
  it('a jacket goes over the shirt, long sleeves are added only when they are not bare arms', () => {
    const p = dressPlan({ ...base, sleeve: 2, extras: [{ kind: 'jacket', color: 9 }] });
    expect(p.shirt).toBe(9);
    expect(p.parts).toEqual([{ piece: 'panel', color: 2 }, { piece: 'sleeves', color: 9 }]);
    expect(dressPlan(base).parts).toEqual([]);
  });
});

describe('cutting', () => {
  it('hull radius wraps a square', () => {
    const r = hullRadii([1, 1, -1, 1, -1, -1, 1, -1], 8);
    expect(r[0]).toBeCloseTo(1, 5);
    expect(r[1]).toBeCloseTo(Math.SQRT2, 5);
  });
  it('skirt weights add up and each side follows its own leg', () => {
    for (const x of [-0.3, -0.05, 0, 0.2]) for (const y of [0.1, 0.5, 0.9, 1.1]) expect(skirtWeights(x, y, 0.95, 0.54).reduce((a, b) => a + b)).toBeCloseTo(1, 6);
    const [, tl, , tr] = skirtWeights(0.15, 0.7, 0.95, 0.54);
    expect(tl).toBeGreaterThan(0.9);
    expect(tr).toBe(0);
  });
});

/** the real model files, without their pictures (there is no browser here to decode them) */
async function body(name: string): Promise<THREE.Object3D> {
  const f = readFileSync(`public/models/characters/${name}.glb`), n = f.readUInt32LE(12), j = JSON.parse(f.toString('utf8', 20, 20 + n));
  delete j.images; delete j.textures;
  for (const m of j.materials) { for (const k of Object.keys(m)) if (/Texture$/.test(k)) delete m[k]; for (const k of Object.keys(m.pbrMetallicRoughness ?? {})) if (/Texture$/.test(k)) delete m.pbrMetallicRoughness[k]; delete m.extensions; }
  let text = JSON.stringify(j);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.alloc(20), json = Buffer.from(text), rest = f.subarray(20 + n);
  f.copy(head, 0, 0, 20);
  head.writeUInt32LE(20 + json.length + rest.length, 8);
  head.writeUInt32LE(json.length, 12);
  const all = Buffer.concat([head, json, rest]);
  const g = await new GLTFLoader().parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer, '');
  g.scene.updateMatrixWorld(true);
  return g.scene;
}

/** how far down the woman's top runs before it is tidied */
const before0 = (s: THREE.Object3D): number => {
  let lo = 9;
  s.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && (m.material as THREE.Material).name === 'shirt') lo = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute).min.y; });
  return lo;
};

describe('on the game\'s own bodies', () => {
  const T: Record<string, Tailor> = {};
  beforeAll(async () => { for (const n of ['man', 'woman']) T[n] = Tailor.measure(await body(n))!; }, 30000);
  const one = (who: string, piece: Piece): THREE.BufferGeometry => T[who].dress({ parts: [{ piece, color: 0xff0000 }], shirt: 0, hideLegs: false, hideHair: false })!;
  const box = (g: THREE.BufferGeometry): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);

  it('every garment is a sane size and hangs on real bones', () => {
    for (const who of ['man', 'woman']) for (const piece of PIECES) {
      const g = one(who, piece), p = g.attributes.position, w = g.attributes.skinWeight, b = box(g), label = `${who} ${piece}`;
      for (let i = 0; i < p.count * 3; i++) expect(Number.isFinite(p.array[i]), label).toBe(true);
      for (let i = 0; i < p.count; i++) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i), label).toBeCloseTo(1, 2);
      expect(b.min.y, label).toBeGreaterThan(0.02);
      expect(b.max.y, label).toBeLessThan(2);
      expect(b.max.z - b.min.z, label).toBeLessThan(0.75);
      if (piece !== 'sleeves') expect(b.max.x - b.min.x, label).toBeLessThan(0.7);
      expect(p.count, label).toBeLessThan(1500);
    }
  });
  it('a saree reaches the ankles, a kurta the knees, the pallu goes over the left shoulder', () => {
    expect(box(one('woman', 'skirtLong')).min.y).toBeLessThan(0.12);
    const k = box(one('man', 'tunic'));
    expect(k.min.y).toBeGreaterThan(0.5);
    expect(k.min.y).toBeLessThan(0.7);
    const p = box(one('woman', 'pallu'));
    expect(p.max.y).toBeGreaterThan(1.42);
    expect(p.max.z - p.min.z).toBeGreaterThan(0.25); // in front and behind
  });
  it('dressing one person leaves another in the same outfit dressed', () => {
    const a = one('man', 'tunic'), b = one('man', 'tunic');
    expect(a.attributes.position).toBe(b.attributes.position);
    expect(a.attributes.color).not.toBe(b.attributes.color);
    let freed = 0;
    a.addEventListener('dispose', () => { freed = Object.keys(a.attributes).length; });
    releaseOutfit(a);
    expect(freed).toBe(1); // only its own colours
    expect(b.attributes.position.count).toBeGreaterThan(0);
  });
  it('hundreds of random Indians and Americans can all be dressed', () => {
    const r = mulberry32(5);
    for (const pool of ['india-west', 'india-south', 'us'] as const) for (let i = 0; i < 150; i++) {
      const a = generateAppearance(pool, r), w = isWoman(a), plan = dressPlan(a), g = T[w ? 'woman' : 'man'].dress(plan);
      expect(!!g).toBe(plan.parts.length > 0);
      if (g) releaseOutfit(g);
    }
  });
  it('sleeves, waist and hems are cut straight, and hardly any surface changes', async () => {
    type M = Record<string, { box: THREE.Box3; area: number }>;
    const measure = (o: THREE.Object3D): M => {
      const out: M = {}, t = new THREE.Triangle();
      o.traverse((q) => {
        const m = q as THREE.SkinnedMesh;
        if (!m.isSkinnedMesh) return;
        const i = m.geometry.index!, p = m.geometry.attributes.position as THREE.BufferAttribute;
        let area = 0;
        for (let k = 0; k < i.count; k += 3) area += t.setFromAttributeAndIndices(p, i.getX(k), i.getX(k + 1), i.getX(k + 2)).getArea();
        out[(m.material as THREE.Material).name.replace(/\.\d+$/, '')] = { box: box(m.geometry), area };
      });
      return out;
    };
    const total = (m: M): number => Object.values(m).reduce((a, b) => a + b.area, 0);
    for (const who of ['man', 'woman']) {
      const s = await body(who), before = measure(s);
      expect(tidyClothes(s)).toBe(true);
      const after = measure(s);
      expect(Math.abs(total(after) / total(before) - 1), who).toBeLessThan(0.02);
      expect(after.shirt.box.min.y, who).toBeGreaterThan(1);
      expect(after.pants.box.min.y, who).toBeCloseTo(after.shoes.box.max.y, 4);
      expect(after.shirt.box.max.x, who).toBeCloseTo(-after.shirt.box.min.x, 4);
      expect(Tailor.measure(s), who).not.toBeNull(); // clothes can still be cut for it
    }
    expect(before0(await body('woman'))).toBeLessThan(0.7);
  });
  it('a model it can\'t read is left as it is', () => {
    expect(Tailor.measure(new THREE.Group())).toBeNull();
  });
});
