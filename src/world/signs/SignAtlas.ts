import * as THREE from 'three';
import type { SignLanguage } from '../theme';
import { ENGLISH_SIGNS, FONT_FOR, SIGN_STRINGS } from './strings';

/**
 * Painted shop boards for the Indian cities: one canvas atlas (4×4 cells) per city with
 * script text on top and English below. Text is shaped by the browser (Canvas fillText with a
 * loaded webfont), never glyph by glyph, so conjuncts come out right. The boards are drawn at
 * once with a fallback font and redrawn when the Noto fonts (public/fonts, SIL OFL) finish
 * loading. One geometry per cell (UVs into the atlas) shares the material.
 */
const COLS = 4, ROWS = 4;
const CW = 512, CH = 170;
const BOARD_BG = [0xf2c200, 0xd2232a, 0x1e7b3a, 0x2a6fb0, 0xffffff, 0xf59e0b, 0x7a2430, 0x111111, 0x00838f, 0xede3c8];

/** road notices and public signs in the string lists: not names for a shop */
const NOT_A_SHOP = new Set(['CAUTION', 'ENTRY', 'DRIVE SLOWLY', 'GO SLOW', 'WELCOME', 'BUS STOP', 'SCHOOL', 'HOSPITAL', 'RUGNALAYA', 'PETROL PUMP']);

let fontsPromise: Promise<void> | null = null;
/** Loads the Devanagari / Kannada faces once (FontFace API). Resolves even if loading fails. */
export function loadSignFonts(): Promise<void> {
  if (fontsPromise) return fontsPromise;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return (fontsPromise = Promise.resolve());
  const base = import.meta.env.BASE_URL ?? '/';
  const faces = [
    new FontFace('SastaDeva', `url(${base}fonts/NotoSansDevanagari-Bold.woff2)`, { weight: '700' }),
    new FontFace('SastaKannada', `url(${base}fonts/NotoSansKannada-Bold.woff2)`, { weight: '700' }),
  ];
  fontsPromise = Promise.all(faces.map((f) => f.load().then((ff) => { document.fonts.add(ff); }).catch(() => undefined))).then(() => undefined);
  return fontsPromise;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const dark = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11 < 128;

export class SignAtlas {
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshStandardMaterial;
  readonly geometries: THREE.BufferGeometry[] = [];
  private canvas: HTMLCanvasElement;
  private boards: { lang: SignLanguage; text: string; en: string; bg: number }[] = [];

  constructor(langs: SignLanguage[], seed = 1) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CW * COLS;
    this.canvas.height = CH * ROWS;
    // pick boards: languages weighted toward the first (most common) one
    let s = seed >>> 0 || 1;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const script = langs.filter((l) => l !== 'en') as Exclude<SignLanguage, 'en'>[];
    for (let i = 0; i < COLS * ROWS; i++) {
      const bg = BOARD_BG[Math.floor(rnd() * BOARD_BG.length)];
      if (!script.length || (langs.includes('en') && rnd() < 0.15)) {
        this.boards.push({ lang: 'en', text: ENGLISH_SIGNS[Math.floor(rnd() * ENGLISH_SIGNS.length)], en: '', bg });
        continue;
      }
      const lang = rnd() < 0.6 ? script[0] : script[Math.floor(rnd() * script.length)];
      const list = SIGN_STRINGS[lang].filter((x) => !NOT_A_SHOP.has(x.en));
      const str = list[Math.floor(rnd() * list.length)];
      this.boards.push({ lang, text: str.text, en: str.en, bg });
    }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.draw();
    this.material = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.75, emissive: 0xffffff, emissiveMap: this.texture, emissiveIntensity: 0.08, side: THREE.DoubleSide });
    for (let i = 0; i < COLS * ROWS; i++) {
      const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const cx = i % COLS, cy = Math.floor(i / COLS);
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, (cx + uv.getX(k)) / COLS, 1 - (cy + 1 - uv.getY(k)) / ROWS);
      }
      this.geometries.push(g);
    }
    void loadSignFonts().then(() => {
      this.draw();
      this.texture.needsUpdate = true;
    });
  }

  /** Night: backlit boards glow a little. */
  setNight(night: number): void {
    this.material.emissiveIntensity = 0.08 + night * 0.5;
  }

  private draw(): void {
    const g = this.canvas.getContext('2d');
    if (!g) return;
    this.boards.forEach((b, i) => {
      const x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH;
      g.fillStyle = hex(b.bg);
      g.fillRect(x, y, CW, CH);
      // painted border + a little grime at the bottom
      const ink = dark(b.bg) ? '#f6f1e4' : '#1a1410';
      g.strokeStyle = ink;
      g.lineWidth = 6;
      g.strokeRect(x + 8, y + 8, CW - 16, CH - 16);
      const grime = g.createLinearGradient(0, y + CH * 0.5, 0, y + CH);
      grime.addColorStop(0, 'rgba(40,30,20,0)');
      grime.addColorStop(1, 'rgba(40,30,20,0.35)');
      g.fillStyle = grime;
      g.fillRect(x, y, CW, CH);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (b.lang === 'en') {
        this.fit(g, b.text, x + CW / 2, y + CH / 2, CW - 40, 70, '"Arial Black", Arial, sans-serif');
      } else {
        const fam = `${FONT_FOR[b.lang]}, sans-serif`;
        this.fit(g, b.text, x + CW / 2, y + CH * 0.4, CW - 40, 78, fam);
        this.fit(g, b.en, x + CW / 2, y + CH * 0.8, CW - 60, 30, 'Arial, sans-serif');
      }
    });
  }

  private fit(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, family: string): void {
    let px = size;
    g.font = `700 ${px}px ${family}`;
    const w = g.measureText(text).width;
    if (w > maxW) {
      px = Math.max(12, Math.floor(px * (maxW / w)));
      g.font = `700 ${px}px ${family}`;
    }
    g.fillText(text, x, y);
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    for (const geo of this.geometries) geo.dispose();
  }
}
