import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { groups, G } from '../core/Physics';
import { assignBoards, BOARD_DESIGNS, boardDesigns, type BoardDesign, today } from '../ads/sponsors';
import { BOARD_H, BOARD_W, BOARD_Y, boardSpots, type BoardSpot } from './boardLogic';
import { railLine } from './india/railLogic';
import { PROP_RADIUS, streetPropLayout } from './propLayout';

const COLS = 2, ROWS = BOARD_DESIGNS / COLS, CW = 512, CH = 256;

function fit(g: CanvasRenderingContext2D, text: string, size: number, width: number, weight: number): number {
  for (; size > 14; size -= 2) {
    g.font = `${weight} ${size}px Rajdhani, "Arial Narrow", Arial, sans-serif`;
    if (g.measureText(text).width <= width) break;
  }
  return size;
}

function drawBoard(g: CanvasRenderingContext2D, d: BoardDesign, k: number): void {
  g.save();
  g.beginPath();
  g.rect(0, 0, CW, CH);
  g.clip();
  g.fillStyle = d.bg;
  g.fillRect(0, 0, CW, CH);
  // one bold shape per board, a different one each time
  g.fillStyle = d.accent;
  if (k % 4 === 0) g.fillRect(0, CH - 62, CW, 62);
  else if (k % 4 === 1) { g.beginPath(); g.arc(CW - 34, 30, 96, 0, 7); g.fill(); }
  else if (k % 4 === 2) { g.beginPath(); g.moveTo(0, CH); g.lineTo(0, CH - 84); g.lineTo(CW, CH - 40); g.lineTo(CW, CH); g.fill(); }
  else g.fillRect(24, 178, 120, 9);
  // name on one or two lines
  const words = d.name.split(' ');
  const cut = d.name.length > 13 && words.length > 1 ? Math.ceil(words.length / 2) : words.length;
  const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')].filter(Boolean);
  const size = Math.min(...lines.map((l) => fit(g, l, lines.length > 1 ? 78 : 104, CW - 56, 700)));
  g.fillStyle = d.fg;
  g.textBaseline = 'alphabetic';
  g.font = `700 ${size}px Rajdhani, "Arial Narrow", Arial, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, 26, (lines.length > 1 ? 84 : 128) + i * size * 0.92));
  // the line under it sits on the coloured band where there is one
  const onBand = k % 4 === 0 || k % 4 === 2;
  const dark = parseInt(d.accent.slice(1, 3), 16) * 0.3 + parseInt(d.accent.slice(3, 5), 16) * 0.59 + parseInt(d.accent.slice(5, 7), 16) * 0.11 < 130;
  g.fillStyle = onBand ? (dark ? '#ffffff' : '#141414') : d.fg;
  fit(g, d.line, 34, CW - 52, 600);
  g.fillText(d.line, 26, CH - 20);
  g.restore();
}

/** Roadside billboards: one texture atlas and one merged mesh for every panel, one for the steel. */
export class Billboards {
  readonly spots: BoardSpot[];
  private mats: THREE.MeshStandardMaterial[] = [];
  private meshes: THREE.Mesh[] = [];
  private tex: THREE.CanvasTexture;
  private lit = -1;

  constructor(private ctx: GameContext) {
    const { layout: L, theme } = ctx;
    const rail = railLine(L, theme);
    const clear = [
      ...streetPropLayout(L).map((p) => ({ x: p.x, z: p.z, r: PROP_RADIUS[p.kind] })),
      ...L.streetlights.map((s) => ({ x: s.x, z: s.z, r: 1 })),
      ...(rail?.piers ?? []).map((p) => ({ x: p.x, z: p.z, r: 1.4 })),
    ];
    this.spots = boardSpots(L, theme.seed, clear, rail ? rail.z : null, ctx.settings.quality === 'low' ? 18 : 26);
    const designs = boardDesigns(theme.country, today(), theme.id, undefined, !!import.meta.env.VITE_SUPPORT_EMAIL);
    const which = assignBoards(this.spots.length, designs);

    const canvas = document.createElement('canvas');
    canvas.width = CW * COLS;
    canvas.height = CH * ROWS;
    const g = canvas.getContext('2d')!;
    designs.forEach((d, k) => {
      g.setTransform(1, 0, 0, 1, (k % COLS) * CW, Math.floor(k / COLS) * CH);
      drawBoard(g, d, k);
    });
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    const panels: THREE.BufferGeometry[] = [], steel: THREE.BufferGeometry[] = [];
    const { R, world } = ctx.physics;
    this.spots.forEach((s, i) => {
      const k = which[i], u0 = (k % COLS) / COLS, v0 = 1 - (Math.floor(k / COLS) + 1) / ROWS;
      const cx = s.x + s.ox * (BOARD_W / 2 + 0.25), cz = s.z + s.oz * (BOARD_W / 2 + 0.25), cy = BOARD_Y + BOARD_H / 2;
      // the panel runs along (ox, oz); its faces look up and down the road
      const yaw = Math.atan2(-s.oz, s.ox);
      for (const back of [0, 1]) {
        const q = new THREE.PlaneGeometry(BOARD_W, BOARD_H);
        const uv = q.attributes.uv;
        for (let n = 0; n < uv.count; n++) uv.setXY(n, u0 + uv.getX(n) / COLS, v0 + uv.getY(n) / ROWS);
        q.translate(0, 0, 0.09).rotateY(yaw + back * Math.PI).translate(cx, cy, cz);
        panels.push(q);
      }
      steel.push(new THREE.BoxGeometry(BOARD_W + 0.24, BOARD_H + 0.24, 0.12).rotateY(yaw).translate(cx, cy, cz));
      steel.push(new THREE.CylinderGeometry(0.17, 0.22, BOARD_Y + BOARD_H, 8).translate(s.x, (BOARD_Y + BOARD_H) / 2, s.z));
      world.createCollider(R.ColliderDesc.cylinder(3, 0.2).setTranslation(s.x, 3, s.z).setCollisionGroups(groups(G.STATIC, G.ALL)));
    });
    if (!this.spots.length) return;
    this.add(panels, new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 }), false);
    this.add(steel, new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.7, metalness: 0.4 }), true);
  }

  private add(parts: THREE.BufferGeometry[], mat: THREE.MeshStandardMaterial, cast: boolean): void {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, mat);
    for (const p of parts) p.dispose();
    mesh.castShadow = cast;
    mesh.matrixAutoUpdate = false;
    this.mats.push(mat);
    this.meshes.push(mesh);
    this.ctx.scene.add(mesh);
  }

  /** floodlit after dark */
  update(): void {
    const n = this.ctx.env.night;
    if (!this.mats.length || Math.abs(n - this.lit) < 0.02) return;
    this.lit = n;
    this.mats[0].emissiveIntensity = n * 0.75;
  }

  dispose(): void {
    for (const m of this.meshes) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
    }
    for (const m of this.mats) m.dispose();
    this.tex.dispose();
  }
}
