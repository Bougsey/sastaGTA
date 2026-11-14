/**
 * "Share my stats" card (lazy, title + pause menu): draws the profile onto a canvas and hands
 * it to the phone's share sheet (Web Share with a file), or downloads it as a PNG on desktop.
 */
import type { ProgressState } from '../progress/progressLogic';
import { careerSections, playStyle, rankTitle } from '../progress/careerLogic';
import { initials } from '../online/cloudSaveLogic';

export interface CardData { name: string; color: string; progress: ProgressState; city: string; streak: number; achievements: string }

export function drawCard(d: CardData): HTMLCanvasElement {
  const W = 1080, H = 1080;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // background: night sky gradient with neon stripes
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0d1222'); bg.addColorStop(1, '#05070c');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.22;
  for (const [x, col] of [[700, '#ff3d8b'], [800, '#3ef0c8']] as const) {
    g.fillStyle = col;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 70, 0); g.lineTo(x - 430, H); g.lineTo(x - 500, H); g.fill();
  }
  g.globalAlpha = 1;
  // title
  g.font = '800 64px system-ui, sans-serif';
  g.fillStyle = '#ff3d8b'; g.fillText('SASTA', 80, 130);
  g.fillStyle = '#ffffff'; g.fillText(' CITY', 80 + g.measureText('SASTA').width, 130);
  // avatar + name
  g.fillStyle = d.color;
  g.beginPath(); g.roundRect(80, 200, 180, 180, 36); g.fill();
  g.fillStyle = '#fff'; g.font = '800 84px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(initials(d.name), 170, 322);
  g.textAlign = 'left';
  g.font = '800 64px system-ui, sans-serif'; g.fillText(d.name, 300, 270);
  g.font = '700 32px system-ui, sans-serif'; g.fillStyle = '#3ef0c8';
  g.fillText(`${rankTitle(d.progress.level).toUpperCase()} · LEVEL ${d.progress.level}`, 300, 322);
  g.fillStyle = '#9aa4b5'; g.font = '500 30px system-ui, sans-serif';
  g.fillText(`${playStyle(d.progress.stats)} · now in ${d.city}`, 300, 368);
  // stat tiles: two from each career section
  const rows = careerSections(d.progress).slice(0, 4).flatMap((s) => s.rows.slice(0, 2));
  rows.push({ label: 'Achievements', value: d.achievements }, { label: 'Day streak', value: `🔥 ${d.streak}` });
  rows.slice(0, 10).forEach((r, i) => {
    const x = 80 + (i % 2) * 470, y = 440 + Math.floor(i / 2) * 112;
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.beginPath(); g.roundRect(x, y, 450, 96, 18); g.fill();
    g.fillStyle = '#9aa4b5'; g.font = '600 24px system-ui, sans-serif'; g.fillText(r.label.toUpperCase(), x + 24, y + 36);
    g.fillStyle = '#fff'; g.font = '800 38px system-ui, sans-serif'; g.fillText(r.value, x + 24, y + 80);
  });
  g.fillStyle = '#9aa4b5'; g.font = '500 26px system-ui, sans-serif';
  g.fillText('Play free in your browser · sasta-city.vercel.app', 80, H - 50);
  return c;
}

/** share sheet if the device supports sharing files, else a PNG download */
export async function shareCard(d: CardData): Promise<'shared' | 'downloaded' | 'failed'> {
  const canvas = drawCard(d);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], 'sasta-city-profile.png', { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    if (matchMedia('(pointer: coarse)').matches && nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'My Sasta City profile', text: `Level ${d.progress.level} ${rankTitle(d.progress.level)} in Sasta City` });
      return 'shared';
    }
  } catch {
    /* user closed the sheet: fall through to the download */
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sasta-city-profile.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  return 'downloaded';
}
