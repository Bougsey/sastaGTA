import { describe, expect, it } from 'vitest';
import { generateCity, insideBuilding } from '../src/world/CityGen';
import { CITIES } from '../src/world/theme';
import { layoutParams } from '../src/world/themeHelpers';
import { ALLEY_MAX, edgeFootpath, facingGap, junctionControl, KERB_ONLY, packIndianLots, PACKED_STYLES, rectsOverlap, roadMarked, splitFrontage } from '../src/world/india/density';
import { AWNING_Y, buildIndianLot, buildWorshipEmbedded, footprintsOverlap, GROUND_SHOP, insideLot, mulberry } from '../src/world/india/buildingGen';
import { GARBAGE_STYLE, streetLife } from '../src/world/india/streetLife';

const packed = (id: 'mumbai' | 'bengaluru') => {
  const th = CITIES[id];
  const L = generateCity(layoutParams(th));
  packIndianLots(L, th);
  return { L, th };
};

describe('India realism: dense layout', () => {
  it('packs lots edge to edge: alleys of 0.5-2 m, nothing overlapping, inside the footpath', () => {
    for (const id of ['mumbai', 'bengaluru'] as const) {
      const { L, th } = packed(id);
      for (const b of L.blocks) {
        if (!PACKED_STYLES.includes(th.districts[b.district].style) || b.lots.some((l) => l.kind === 'park')) continue;
        for (const a of b.lots) {
          // stays behind the footpath (or the kerb stone where the street has none)
          const fp = (nx: number, nz: number) => (edgeFootpath(th, b, nx, nz) ? L.sidewalk : KERB_ONLY) - 1e-6;
          expect(a.x - a.w / 2).toBeGreaterThanOrEqual(b.minX + fp(-1, 0));
          expect(a.x + a.w / 2).toBeLessThanOrEqual(b.maxX - fp(1, 0));
          expect(a.z - a.d / 2).toBeGreaterThanOrEqual(b.minZ + fp(0, -1));
          expect(a.z + a.d / 2).toBeLessThanOrEqual(b.maxZ - fp(0, 1));
          const nearest: Record<string, number> = {};
          for (const o of b.lots) {
            if (o === a) continue;
            expect(rectsOverlap(a, o)).toBe(false);
            const g = facingGap(a, o);
            if (g === Infinity) continue;
            const side = Math.abs(o.x - a.x) > Math.abs(o.z - a.z) ? (o.x > a.x ? 'e' : 'w') : o.z > a.z ? 's' : 'n';
            nearest[side] = Math.min(nearest[side] ?? Infinity, g);
          }
          // the nearest neighbour on each side is only an alley away
          for (const g of Object.values(nearest)) expect(g).toBeLessThanOrEqual(ALLEY_MAX + 1e-6);
          if (a.door) {
            // the door is on the (moved) face
            if (a.door.nz !== 0) expect(Math.abs(a.door.z - (a.z + a.door.nz * a.d / 2))).toBeLessThan(1e-6);
            else expect(Math.abs(a.door.x - (a.x + a.door.nx * a.w / 2))).toBeLessThan(1e-6);
          }
        }
      }
    }
  });

  it('some streets have no footpath, many have no streetlights; the US city keeps all', () => {
    const { L, th } = packed('mumbai');
    let none = 0, edges = 0;
    for (const b of L.blocks) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      edges++;
      if (!edgeFootpath(th, b, nx, nz)) none++;
    }
    expect(none).toBeGreaterThan(edges * 0.05);
    const fresh = generateCity(layoutParams(th));
    expect(L.streetlights.length).toBeLessThan(fresh.streetlights.length * 0.85);
    // no streetlight is left inside a building
    for (const s of L.streetlights) expect(insideBuilding(L, s.x, s.z, 0)).toBe(null);
    const us = generateCity(layoutParams(CITIES.sasta));
    const n = us.streetlights.length;
    packIndianLots(us, CITIES.sasta);
    expect(us.streetlights.length).toBe(n);
  });

  it('most Indian junctions have no signals; a few big ones keep them or get a traffic cop', () => {
    for (const id of ['mumbai', 'bengaluru'] as const) {
      const th = CITIES[id];
      const c = { signal: 0, cop: 0, none: 0 };
      for (let i = 0; i <= th.n; i++) for (let j = 0; j <= th.n; j++) c[junctionControl(th, i, j)]++;
      expect(c.none).toBeGreaterThan((c.signal + c.cop) * 2);
      expect(c.signal).toBeGreaterThanOrEqual(4);
      expect(c.cop).toBeGreaterThan(0);
    }
    expect(junctionControl(CITIES.sasta, 3, 4)).toBe('signal');
    expect(CITIES.mumbai.roadWidth).toBeLessThan(CITIES.sasta.roadWidth);
    expect(CITIES.bengaluru.roadWidth).toBeLessThan(CITIES.sasta.roadWidth);
  });

  it('leaves the US city alone', () => {
    const th = CITIES.sasta;
    const L = generateCity(layoutParams(th));
    const before = JSON.stringify(L.lots);
    expect(packIndianLots(L, th)).toBe(0);
    expect(JSON.stringify(L.lots)).toBe(before);
    for (let r = 0; r < 12; r++) for (let s = 0; s < 11; s++) expect(roadMarked(th, r, s)).toBe(true);
  });

  it('splits frontages into narrow non-overlapping plots inside the lot', () => {
    const r = mulberry(0.31);
    for (let t = 0; t < 200; t++) {
      const lot = { x: r() * 100, z: r() * 100, w: 6 + r() * 30, d: 6 + r() * 30 };
      const f = [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }][t % 4];
      const plots = splitFrontage(lot, f, r);
      expect(plots.length).toBeGreaterThan(0);
      for (const p of plots) {
        expect(insideLot({ shape: 'box', mat: 'shop', x: p.x, y: 0, z: p.z, sx: p.w, sy: 1, sz: p.d, yaw: 0, color: 0 }, { ...lot, h: 0, seed: 0, door: null }, 1e-6)).toBe(true);
        for (const q of plots) if (q !== p) expect(rectsOverlap(p, q)).toBe(false);
      }
    }
  });

  it('every packed style still yields non-overlapping footprints inside packed lots, worship included', () => {
    const { L } = packed('mumbai');
    const lots = L.lots.filter((l) => l.kind !== 'park').slice(0, 80);
    for (const style of ['in-chawl', 'in-slum', 'in-highrise', 'in-seaface', 'in-market', 'in-oldcity', 'in-bungalow', 'in-techpark'] as const) {
      for (const lot of lots) {
        const feet = buildIndianLot(style, lot, 0.18).filter((p) => p.foot);
        for (const p of feet) expect(insideLot(p, lot, 1e-6)).toBe(true);
        for (let i = 0; i < feet.length; i++) for (let j = i + 1; j < feet.length; j++) expect(footprintsOverlap(feet[i], feet[j])).toBe(false);
      }
    }
    for (const kind of ['temple', 'mosque', 'church', 'gurdwara'] as const) {
      for (const lot of lots.slice(0, 20)) {
        const ps = buildWorshipEmbedded(kind, lot, 0.18);
        expect(ps.length).toBeGreaterThan(4);
        for (const p of ps.filter((q) => q.foot)) expect(insideLot(p, lot, 1e-6)).toBe(true);
      }
    }
  });

  it('dresses town buildings: tanks, signs on shopfronts, AC boxes, cables on the street', () => {
    const { L, th } = packed('mumbai');
    const all = L.lots.filter((l) => l.district === 'downtown').flatMap((l) => buildIndianLot('in-market', l, 0.18));
    expect(all.some((p) => p.shape === 'sign')).toBe(true);
    expect(all.filter((p) => p.shape === 'cyl' && p.color === 0x1b1b1b).length).toBeGreaterThan(20); // black tanks
    const life = streetLife(L, th);
    const kinds = new Set(life.spots.map((s) => s.kind));
    for (const k of ['stall', 'shrine', 'garbage', 'bikes'] as const) expect(kinds.has(k)).toBe(true);
    expect(life.pieces.some((p) => p.mat === 'wire')).toBe(true);
    expect(life.wirePoints.length).toBeGreaterThan(100);
    // deterministic
    expect(streetLife(L, th).pieces.length).toBe(life.pieces.length);
    // nothing for the US city
    expect(streetLife(generateCity(layoutParams(CITIES.sasta)), CITIES.sasta).pieces.length).toBe(0);
  });

  it('some Indian side streets have no lane paint, the main avenues keep theirs', () => {
    const th = CITIES.mumbai;
    let off = 0;
    for (let r = 0; r <= th.n; r++) for (let s = 0; s < th.n; s++) if (!roadMarked(th, r, s)) off++;
    expect(off).toBeGreaterThan(10);
    const mid = Math.floor(th.n / 2);
    for (let s = 0; s < th.n; s++) expect(roadMarked(th, mid, s)).toBe(true);
  });
});

describe('India realism: vendors, garbage, shopfronts', () => {
  it('Mayanagri is much dirtier than Udyana Nagara; rich districts stay clean', () => {
    const litter = (id: 'mumbai' | 'bengaluru') => {
      const { L, th } = packed(id);
      return streetLife(L, th).pieces.filter((p) => p.mat === 'cloth' && p.sy < 0.08).length;
    };
    expect(litter('mumbai')).toBeGreaterThan(litter('bengaluru') * 2);
    expect(GARBAGE_STYLE['in-slum']!).toBeGreaterThan(GARBAGE_STYLE['in-highrise']! * 3);
  });

  it('some edges are bazaars packed with stalls', () => {
    const { L, th } = packed('mumbai');
    const stalls = streetLife(L, th).spots.filter((s) => s.kind === 'stall');
    let close = 0;
    for (const s of stalls) if (stalls.some((o) => o !== s && Math.hypot(o.x - s.x, o.z - s.z) < 4)) close++;
    expect(close).toBeGreaterThan(stalls.length * 0.3);
  });

  it('shop boards sit below the first floor (no balconies cutting across them)', () => {
    const { L } = packed('bengaluru');
    for (const lot of L.lots.filter((l) => l.kind !== 'park').slice(0, 120)) {
      const ps = buildIndianLot('in-market', lot, 0.18).concat(buildIndianLot('in-oldcity', lot, 0.18));
      const boards = ps.filter((p) => p.shape === 'sign' && p.y < 0.18 + GROUND_SHOP);
      for (const b of boards) {
        expect(b.y + b.sy).toBeLessThanOrEqual(0.18 + GROUND_SHOP - 0.2);
        for (const q of ps) {
          if (q.shape === 'sign' || q.foot || q.solid || q.lod !== 'mid') continue;
          const near = Math.hypot(q.x - b.x, q.z - b.z) < b.sx / 2 + 1.2;
          if (near && q.y < b.y + b.sy && q.y + q.sy > b.y && q.y > 0.18 + AWNING_Y + 0.05) throw new Error(`piece at ${q.y.toFixed(2)} cuts a board at ${b.y.toFixed(2)}`);
        }
      }
    }
  });
});
