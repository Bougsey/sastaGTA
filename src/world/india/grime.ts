import * as THREE from 'three';
import { mulberry } from './buildingGen';

/**
 * Procedural weathering for Indian walls (a canvas texture, no download): patchy plaster,
 * faded paint blotches, dark monsoon streaks running down from ledges, moss and damp near the
 * ground. Average brightness is ~0.53 so the building shader's `wall * 1.9` keeps the paint
 * colour on average. Sampled in world metres by makeBuildingMaterial (vertical = y).
 */
let cached: THREE.CanvasTexture | null = null;

export function grimeTexture(size = 256): THREE.CanvasTexture {
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = mulberry(0.4242);
  g.fillStyle = 'rgb(140,138,134)';
  g.fillRect(0, 0, size, size);
  // patchy plaster: soft light and dark blotches
  for (let i = 0; i < 70; i++) {
    const x = r() * size, y = r() * size, rad = 8 + r() * 40;
    const v = r() < 0.5 ? 165 + r() * 30 : 105 + r() * 20;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, `rgba(${v},${v - 2},${v - 6},0.35)`);
    grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = grad;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // monsoon streaks: dark vertical runs from the top (canvas y = 0 is the top of a tile)
  for (let i = 0; i < 46; i++) {
    const x = r() * size, w = 1 + r() * 5, len = size * (0.2 + r() * 0.7), y0 = r() * size * 0.3;
    const grad = g.createLinearGradient(0, y0, 0, y0 + len);
    const a = 0.12 + r() * 0.25;
    grad.addColorStop(0, `rgba(40,38,32,${a})`);
    grad.addColorStop(1, 'rgba(40,38,32,0)');
    g.fillStyle = grad;
    g.fillRect(x, y0, w, len);
  }
  // damp + moss band low on the tile (green-grey), cracks
  const damp = g.createLinearGradient(0, size * 0.75, 0, size);
  damp.addColorStop(0, 'rgba(70,80,50,0)');
  damp.addColorStop(1, 'rgba(70,80,50,0.35)');
  g.fillStyle = damp;
  g.fillRect(0, size * 0.75, size, size * 0.25);
  g.strokeStyle = 'rgba(50,46,40,0.45)';
  g.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    let x = r() * size, y = r() * size;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (r() - 0.5) * 18;
      y += r() * 14;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // a few posters / paint patches
  for (let i = 0; i < 6; i++) {
    const v = 150 + r() * 60;
    g.fillStyle = `rgba(${v},${v - 10 - r() * 30},${v - 30 - r() * 40},0.25)`;
    g.fillRect(r() * size, r() * size, 10 + r() * 30, 14 + r() * 24);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace; // values used as linear multipliers (~0.55 avg)
  // the shader samples vec2(horiz, y): flip so streaks run down from the top of each tile
  tex.flipY = true;
  tex.anisotropy = 4;
  cached = tex;
  return tex;
}

export function disposeGrime(): void {
  cached?.dispose();
  cached = null;
}
