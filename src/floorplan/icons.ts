/** The toolbar's pictures, drawn for this screen: twenty units square, in the text's own colour. */

const SHAPES = {
  move: '<path d="M5 3l10 6-4.4 1.2L8.4 15z"/>',
  room: '<path d="M3 4h14v12H3zM3 10h6V4M12 16v-4h5"/>',
  corridor: '<path d="M3 7h14M3 13h14"/><path d="M5 10h10" stroke-dasharray="2 2"/>',
  erase: '<path d="M8 15l-4-4 7-7 5 5-6 6zM8 15h8M7.5 7.5l5 5"/>',
  cut: '<path d="M9 16h7V4"/><path d="M2 14L14 2" stroke="var(--accent)" stroke-dasharray="3 1.8"/><path d="M4 9V4h5" stroke-dasharray="1 2"/>',
  door: '<path d="M2 10h3M15 10h3M5 7v6M15 7v6"/><path d="M6 10h8" stroke="var(--accent)"/>',
  iris: '<path d="M2 10h3M15 10h3M5 7v6M15 7v6"/><path d="M6 7.5l4 2.5-4 2.5zM14 7.5L10 10l4 2.5z" fill="var(--accent)" stroke="none"/>',
  open: '<path d="M2 10h4M14 10h4"/><path d="M7.5 10h5" stroke-dasharray="1 2"/>',
  wall: '<path d="M2 10h16" stroke-width="3"/>',
  lift: '<path d="M4 3h12v14H4zM7.5 8.5L10 6l2.5 2.5M7.5 11.5L10 14l2.5-2.5"/>',
  irisFloor: '<circle cx="10" cy="8" r="5"/><path d="M10 13v5M8 16l2 2 2-2M10 3l1.5 5L6 6.2M15 8l-5 1M7.5 12.3L10 9"/>',
  irisCeiling: '<circle cx="10" cy="12" r="5" stroke-dasharray="2.4 1.6"/><path d="M10 7V2M8 4l2-2 2 2"/>',
  hatch: '<path d="M4 4h12v12H4zM8 4v12M12 4v12M8 7h4M8 10h4M8 13h4"/>',
  stairs: '<path d="M3 16h4v-3h3v-3h3V7h4V4"/>',
  box: '<path d="M4 5h12v10H4z" stroke-dasharray="3 2"/>',
  brush: '<path d="M16 4l-6 7M10 11c-2.500-.5-4 1-4 2.500 0 1.500-1 2-2 2 3 1.200 7 .5 7-3z"/>',
  slant: '<path d="M7 2.500l10.500 10.500-4.500 4.500L2.500 7z"/>',
  mirror: '<path d="M10 2v16" stroke-dasharray="2 2"/><path d="M7.500 5v10H2zM12.500 5v10H18z"/>',
  undo: '<path d="M7 4L3 8l4 4M3 8h8a4.500 4.500 0 010 9H8"/>',
  redo: '<path d="M13 4l4 4-4 4M17 8H9a4.500 4.500 0 000 9h3"/>',
  find: '<circle cx="10" cy="10" r="4.500"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4"/>',
  help: '<path d="M7 7.500a3 3 0 115 2.200c-1.200.9-2 1.400-2 2.800M10 15.500v.2"/>',
} as const;

export type IconName = keyof typeof SHAPES;

const SVG_NS = "http://www.w3.org/2000/svg";

export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 20 20", width: String(size), height: String(size), fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  svg.innerHTML = SHAPES[name];
  return svg;
}
