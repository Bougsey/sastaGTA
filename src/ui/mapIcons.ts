/** Small canvas icons shared by the minimap, the city map and the world map. */

/** An airliner seen from above, nose up (rotate with `rot`), on a dark disc when `disc` is set. */
export function drawPlaneIcon(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, rot = 0, disc = ''): void {
  g.save();
  g.translate(x, y);
  if (disc) {
    g.beginPath();
    g.arc(0, 0, r * 1.45, 0, Math.PI * 2);
    g.fillStyle = disc;
    g.fill();
    g.lineWidth = r * 0.18;
    g.strokeStyle = color;
    g.stroke();
  }
  g.rotate(rot);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -r);
  g.lineTo(r * 0.16, -r * 0.3);
  g.lineTo(r, r * 0.25);
  g.lineTo(r, r * 0.45);
  g.lineTo(r * 0.16, r * 0.2);
  g.lineTo(r * 0.12, r * 0.7);
  g.lineTo(r * 0.4, r * 0.92);
  g.lineTo(r * 0.4, r);
  g.lineTo(0, r * 0.88);
  g.lineTo(-r * 0.4, r);
  g.lineTo(-r * 0.4, r * 0.92);
  g.lineTo(-r * 0.12, r * 0.7);
  g.lineTo(-r * 0.16, r * 0.2);
  g.lineTo(-r, r * 0.45);
  g.lineTo(-r, r * 0.25);
  g.lineTo(-r * 0.16, -r * 0.3);
  g.closePath();
  g.fill();
  g.restore();
}
