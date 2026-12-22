/**
 * Faint panel seams, laid over the hull and multiplied into its colour.
 * FloorPlanSpec 14.6. Apart from three.js, so another engine can paint them.
 */

/** Pixels across one repeat of the panels. */
export const PANEL_PIXELS = 512;

export function drawPanels(g: Pick<CanvasRenderingContext2D, "fillStyle" | "strokeStyle" | "lineWidth" | "fillRect" | "strokeRect">): void {
  const size = PANEL_PIXELS;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, size, size);
  // The same every time, so a ship looks the same each time it is opened.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    for (let at = r % 2 === 0 ? 0 : -48; at < size; ) {
      const long = 64 + Math.floor(next() * 3) * 32;
      const shade = next() < 0.09 ? 212 : 230 + Math.floor(next() * 26);
      g.fillStyle = `rgb(${shade},${shade},${shade})`;
      g.fillRect(at, (r * size) / rows, long, size / rows);
      g.strokeStyle = "rgba(60,66,78,0.5)";
      g.lineWidth = 1.5;
      g.strokeRect(at, (r * size) / rows, long, size / rows);
      at += long;
    }
  }
}
