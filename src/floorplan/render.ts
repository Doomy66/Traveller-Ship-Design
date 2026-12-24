/**
 * Drawing a deck as SVG. FloorPlanSpec section 8.
 *
 * Everything is built as markup in square units, one unit to the square, so
 * the editor and the export draw exactly the same thing. The editor puts the
 * markup into its own SVG and moves the view box; the export wraps it in a
 * standalone document.
 */

import type { Bounds, Region } from "./geometry";
import { labelPoint, regions, storedEdge, walls } from "./geometry";
import type { Component, ComponentGroup } from "./manifest";
import type { Cell, Deck, EdgeFixture, FloorPlan, Half, Owner, PlacedTile, SquareFixture, Stretch } from "./plan";
import { baseKey, CELL, cornersOf, CORRIDOR, edgeEnds, edgesOf, instanceOf, isSlanted, openings, parseCell, slantEnds, squaresIn, tileFootprint } from "./plan";
import { accessCells, joinsDecks } from "./check";
import { ACCESS_SYMBOLS, PIXELS_PER_SQUARE, footprint, symbolById } from "./symbols";

export type Floor = ComponentGroup | "corridor" | "orphan";

export interface Palette {
  readonly background: string;
  readonly grid: string;
  readonly floor: Readonly<Record<Floor, string>>;
  readonly wall: string;
  readonly label: string;
  readonly fixture: string;
  readonly overlay: string;
  readonly warn: string;
  /** Applied to the symbol images, which are black line art. */
  readonly symbolFilter: string;
  /** Whether to draw faint marks for things that are invisible in use, such as an opening in a wall. */
  readonly hints: boolean;
}

/** On screen, over the dark theme. The floors stay muted so walls and labels read over them. */
export const SCREEN: Palette = {
  background: "#14161a",
  grid: "#262a31",
  floor: {
    engineering: "#5c3f2c",
    fuel: "#26465c",
    command: "#47386b",
    weapons: "#6b2f33",
    craft: "#2f5240",
    accommodation: "#5e5530",
    systems: "#2f4f59",
    cargo: "#4d4438",
    corridor: "#2a2e36",
    orphan: "#3a2a2a",
  },
  wall: "#dfe3ea",
  label: "#f1f3f6",
  fixture: "#e0b341",
  overlay: "#6f8cc0",
  warn: "#ff6b63",
  // Inverting turns green trees pink and a blue fountain orange; turning the
  // hue half way round puts them back, and does nothing to grey.
  symbolFilter: "invert(0.92) hue-rotate(180deg)",
  hints: true,
};

/** On paper and in exports: pale floors, black walls, the symbols as drawn. */
export const PAPER: Palette = {
  background: "#ffffff",
  grid: "#e3e6ea",
  floor: {
    engineering: "#f3dccb",
    fuel: "#d4e4f0",
    command: "#e2dbf2",
    weapons: "#f2d3d4",
    craft: "#d5eadc",
    accommodation: "#efe8c8",
    systems: "#d3e7ec",
    cargo: "#e6e0d6",
    corridor: "#f5f5f5",
    orphan: "#f0d8d8",
  },
  wall: "#111111",
  label: "#111111",
  fixture: "#8a6a10",
  overlay: "#3a5a9a",
  warn: "#c0302a",
  symbolFilter: "none",
  hints: false,
};

/** What the drawing needs to know about each owner, which the caller works out from the manifest. */
export interface OwnerLook {
  readonly floor: Floor;
  readonly label: string;
}

/**
 * Rooms are labelled by name while a plan is designed and by number when it
 * is used, with a key beside the plan saying which number is what. FP 8.4.
 */
/** Rooms labelled by name, by number with a key, or not at all. FP 8.4. */
export type LabelMode = "names" | "numbers" | "off";

/** A short name for a room, since a sheet line's label is usually too long to fit inside one. */
export function shortLabel(component: Pick<Component, "key" | "label">): string {
  const fixed: Record<string, string> = {
    manoeuvre: "M-Drive",
    jump: "J-Drive",
    reaction: "R-Drive",
    highBurn: "High-Burn",
    powerPlant: "Power Plant",
    fuel: "Fuel",
    sensors: "Sensors",
    staterooms: "Stateroom",
    lowBerths: "Low Berths",
    emergencyLowBerths: "Emergency Low",
    commonAreas: "Common Area",
    cargo: "Cargo",
    capacitors: "Capacitors",
  };
  const known = fixed[component.key];
  if (known !== undefined) return known;
  // A ship's fixed mounts differ only in what they carry, so that is their name.
  const mount = /^Fixed Mount \((.*)\)$/.exec(component.label);
  if (mount !== null) return `Fixed ${mount[1]}`;
  return component.label.replace(/\s*\(.*?\)/g, "").replace(/\s+x\d+$/, "").trim();
}

/** The order components are grouped in, down the panel and through the key. */
export const GROUP_ORDER: readonly ComponentGroup[] = [
  "engineering",
  "fuel",
  "command",
  "weapons",
  "craft",
  "accommodation",
  "systems",
  "cargo",
];

/**
 * The components numbered as a plan's key numbers them: by group, then in the
 * sheet's order within the group, counting from 1. The panel lists them the
 * same way, so its numbers read straight down. FP 8.4.
 */
export function numbered(components: readonly Component[]): { readonly component: Component; readonly number: number }[] {
  const out: { component: Component; number: number }[] = [];
  for (const group of GROUP_ORDER) {
    for (const component of components) if (component.group === group) out.push({ component, number: out.length + 1 });
  }
  return out;
}

/** How each owner on a plan looks, from the manifest and what the plan remembers. FP 8.1, 8.4, 9.2. */
export function looksFor(
  components: readonly Component[],
  plan: FloorPlan,
  mode: LabelMode = "names",
): (owner: Owner) => OwnerLook {
  const numbers = new Map(numbered(components).map((n) => [n.component.key, n]));
  return (owner) => {
    if (owner === CORRIDOR) return { floor: "corridor", label: "" };
    const key = baseKey(owner);
    const known = numbers.get(key);
    if (mode === "off") return { floor: known?.component.group ?? "orphan", label: "" };
    if (known === undefined) {
      return { floor: "orphan", label: mode === "numbers" ? "?" : (plan.remembered[key]?.label ?? key) };
    }
    if (mode === "numbers") return { floor: known.component.group, label: String(known.number) };
    const n = instanceOf(owner);
    const name = shortLabel(known.component);
    return { floor: known.component.group, label: n === undefined ? name : `${name} ${n}` };
  };
}

const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const n = (v: number) => Number(v.toFixed(3)).toString();

/** The grid of whole squares over an area, as one path of lines. */
export function gridMarkup(area: Bounds, palette: Palette): string {
  const parts: string[] = [];
  const x0 = Math.floor(area.minX);
  const y0 = Math.floor(area.minY);
  const x1 = Math.ceil(area.maxX) + 1;
  const y1 = Math.ceil(area.maxY) + 1;
  for (let x = x0; x <= x1; x++) parts.push(`M${x} ${y0}V${y1}`);
  for (let y = y0; y <= y1; y++) parts.push(`M${x0} ${y}H${x1}`);
  return `<path d="${parts.join("")}" stroke="${palette.grid}" stroke-width="0.03" fill="none"/>`;
}

/** The floor of every square, coloured by what it is. */
/**
 * Cells as one path: each row's touching cells as one strip. Drawn as a
 * single shape, the cells fill without the faint seams a browser leaves
 * between separate rectangles that only touch.
 */
export function cellsPath(cells: readonly Cell[]): string {
  const rows = new Map<number, number[]>();
  const parts: string[] = [];
  for (const [x, y, half] of cells) {
    if (half !== undefined) {
      parts.push(partPath([x, y, half]));
      continue;
    }
    const row = rows.get(y) ?? [];
    row.push(x);
    rows.set(y, row);
  }
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    let start = xs[0]!;
    let end = start + CELL;
    for (const x of xs.slice(1)) {
      if (Math.abs(x - end) < 1e-9) {
        end = x + CELL;
        continue;
      }
      parts.push(`M${n(start)} ${n(y)}h${n(end - start)}v${CELL}h${n(start - end)}Z`);
      start = x;
      end = x + CELL;
    }
    parts.push(`M${n(start)} ${n(y)}h${n(end - start)}v${CELL}h${n(start - end)}Z`);
  }
  return parts.join("");
}

/** Part of a cell, clockwise as whole ones are, so a room is one shape without seams. */
const partPath = (cell: readonly [number, number, Half]): string => `M${cornersOf(cell).map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;

let clipCount = 0;

/**
 * The whole-square grid carried across the rooms, in the background colour,
 * so the squares can be counted inside a room as well as outside it. Only
 * whole squares: the half-square cells a room is made of are not ruled.
 */
export function roomGridMarkup(deck: Deck, palette: Palette): string {
  const cells = Object.keys(deck.cells).map(parseCell);
  if (cells.length === 0) return "";
  const x0 = Math.floor(Math.min(...cells.map((c) => c[0])));
  const y0 = Math.floor(Math.min(...cells.map((c) => c[1])));
  const x1 = Math.ceil(Math.max(...cells.map((c) => c[0])) + CELL);
  const y1 = Math.ceil(Math.max(...cells.map((c) => c[1])) + CELL);
  const lines: string[] = [];
  for (let x = x0; x <= x1; x++) lines.push(`M${x} ${y0}V${y1}`);
  for (let y = y0; y <= y1; y++) lines.push(`M${x0} ${y}H${x1}`);
  // Unique within the page, since several decks' drawings can share one when printed.
  const id = `fp-rooms-${(clipCount += 1)}`;
  return (
    `<clipPath id="${id}"><path d="${cellsPath(cells)}"/></clipPath>` +
    `<path d="${lines.join("")}" clip-path="url(#${id})" stroke="${palette.background}" stroke-opacity="0.55" stroke-width="0.04" fill="none"/>`
  );
}

/** The floor of every cell, coloured by what it is, one shape to a colour. */
export function floorsMarkup(deck: Deck, look: (owner: Owner) => OwnerLook, palette: Palette): string {
  const byFloor = new Map<Floor, Cell[]>();
  for (const [key, owner] of Object.entries(deck.cells)) {
    const floor = look(owner).floor;
    const cells = byFloor.get(floor) ?? [];
    cells.push(parseCell(key));
    byFloor.set(floor, cells);
  }
  return [...byFloor]
    .map(([floor, cells]) => `<path d="${cellsPath(cells)}" fill="${palette.floor[floor]}"${floor === "orphan" ? ` class="fp-orphan"` : ""}/>`)
    .join("");
}

/**
 * Walls wherever a square meets another owner or empty space, as one path.
 * Squares under a geomorph tile get none, since the tile draws its own. FP 8.2, 12.3.
 */
export function wallsMarkup(
  deck: Deck,
  palette: Palette,
  width = 0.1,
  extra = "",
  tiled: ReadonlySet<string> = new Set(),
  open: ReadonlySet<string> = new Set(),
): string {
  const sides = walls(deck)
    .filter(({ x, y }) => !tiled.has(`${x},${y}`))
    // An opening leaves its stretch of wall out altogether. FP 7.1.4.
    .filter((side) => {
      const e = storedEdge(side);
      return !open.has(`${e.x},${e.y},${e.edge}`);
    })
    .map(storedEdge);
  return linesMarkup(sides, `stroke="${palette.wall}" stroke-width="${width}" fill="none"${extra}`);
}

/** A half-square stretch of wall, or half of one where a slope meets it in the middle. */
interface Line {
  readonly x: number;
  readonly y: number;
  readonly edge: Stretch;
  readonly part?: 0 | 1;
}

/** Stretches of wall, slanted ones with round ends, so they meet the others without a point standing out. */
export function linesMarkup(edges: readonly Line[], look: string, name = ""): string {
  const path = (list: readonly Line[], cap: string) => (list.length === 0 ? "" : `<path${name === "" ? "" : ` class="${name}"`} d="${list.map(edgePath).join("")}" stroke-linecap="${cap}" ${look}/>`);
  const level = (e: Line) => e.edge === "n" || e.edge === "w";
  return path(edges.filter(level), "square") + path(edges.filter((e) => !level(e)), "round");
}

/** One half-square stretch of wall. */
export function edgePath({ x, y, edge, part }: Line): string {
  if (edge !== "n" && edge !== "w") {
    const [a, b] = slantEnds(x, y, edge);
    return `M${n(a[0])} ${n(a[1])}l${n(b[0] - a[0])} ${n(b[1] - a[1])}`;
  }
  const [on, long] = part === undefined ? [0, CELL] : [(part * CELL) / 2, CELL / 2];
  return edge === "n" ? `M${n(x + on)} ${n(y)}h${long}` : `M${n(x)} ${n(y + on)}v${long}`;
}

/** How wide a letter is and how far apart two lines are, for the size of the type. */
const LETTER = 1 / 1.7;
const LINE = 1.05;

/** A label in two lines, broken at the space that leaves them most nearly even. */
function twoLines(label: string): [string, string] | undefined {
  let best: [string, string] | undefined;
  for (let at = label.indexOf(" "); at !== -1; at = label.indexOf(" ", at + 1)) {
    const lines: [string, string] = [label.slice(0, at), label.slice(at + 1)];
    if (best === undefined || Math.max(lines[0].length, lines[1].length) < Math.max(best[0].length, best[1].length)) best = lines;
  }
  return best;
}

/** How far a room runs each way through its label, so an L is measured along the arm the label is in. */
function spanAt(region: Region, x: number, y: number): { readonly wide: number; readonly high: number } {
  // Half a cell has no room for a letter.
  const inside = new Set(region.squares.filter((c) => c[2] === undefined).map(([cx, cy]) => `${cx},${cy}`));
  // The label may sit on a corner between cells; the best of the rows and columns that meet there.
  const run = (across: boolean): number => {
    let best = 0;
    for (const nudge of [-CELL / 2, CELL / 2]) {
      const line = Math.floor(((across ? y : x) + nudge) / CELL) * CELL;
      const start = Math.floor((across ? x : y) / CELL) * CELL;
      const has = (v: number) => inside.has(across ? `${v},${line}` : `${line},${v}`);
      let [low, high] = [start, start];
      while (has(low - CELL)) low -= CELL;
      while (has(high)) high += CELL;
      best = Math.max(best, high - low);
    }
    return best;
  };
  return { wide: run(true), high: run(false) };
}

/**
 * A label in each room, drawn over everything in it, geomorph pieces
 * included, with a halo of the background colour so it reads over their
 * lines. A long name in a small room goes on two lines, or up the page, where
 * that lets it be larger. FP 8.3. `biggest` is the tallest a name can be,
 * in squares: larger for the model, which is read from further off (FP 13.2),
 * and whatever suits the zoom on screen.
 */
export function labelsMarkup(
  deck: Deck,
  look: (owner: Owner) => OwnerLook,
  palette: Palette,
  biggest = 0.42,
): string {
  const out: string[] = [];
  for (const region of regions(deck)) {
    const label = look(region.owner).label;
    // A number fits in a single square; a name needs two. A cell is a quarter of a square.
    const squares = squaresIn(region.squares);
    if (label === "" || squares < 0.75 || (squares < 2 && label.length > 2)) continue;
    const [x, y] = labelPoint(region);
    const { wide, high } = spanAt(region, x, y);
    const number = /^\d+$/.test(label);
    // The largest it can be along a run, on one line or two, within limits that stay legible.
    const most = (lines: readonly string[], along: number, over: number) =>
      Math.min(biggest, (over * 0.8) / (lines.length * LINE), (along * 0.94) / (Math.max(...lines.map((l) => l.length)) * LETTER));
    let best = { lines: [label] as readonly string[], up: false, size: number ? Math.min(biggest * 1.2, wide * 0.7, high * 0.7) : most([label], wide, high) };
    if (!number) {
      const two = twoLines(label);
      const others = [...(two === undefined ? [] : [{ lines: two, up: false }]), { lines: [label], up: true }, ...(two === undefined ? [] : [{ lines: two, up: true }])];
      for (const { lines, up } of others) {
        const size = up ? most(lines, high, wide) : most(lines, wide, high);
        // Turned or broken only when it is plainly easier to read for it.
        if (size > best.size * 1.2) best = { lines, up, size };
      }
    }
    const size = Math.max(Math.min(0.2, biggest), best.size);
    const turn = best.up ? ` transform="rotate(-90 ${n(x)} ${n(y)})"` : "";
    const text =
      best.lines.length === 1
        ? esc(label)
        : best.lines.map((l, i) => `<tspan x="${n(x)}" y="${n(y + (i - 0.5) * size * LINE)}">${esc(l)}</tspan>`).join(" ");
    out.push(
      `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}"${turn} fill="${palette.label}" stroke="${palette.background}" stroke-width="${n(Math.min(0.09, size * 0.22))}" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" dominant-baseline="central" class="fp-label">${text}</text>`,
    );
  }
  return out.join("");
}

/**
 * A door or an iris valve in a wall. Both open a gap the width of the
 * fixture; a door lays its leaf across the gap, or two meeting in the middle
 * when it is wider than a square, and an iris valve is the bowtie the
 * geomorph tiles draw for one. FP 7.6.
 */
function edgeMarkup(fixture: EdgeFixture, palette: Palette, single = (fixture.length ?? 1) === 1): string {
  const length = fixture.length ?? 1;
  if (isSlanted(fixture.edge)) {
    // Drawn level, as long as it really is, and turned to lie along its wall.
    const [a, b] = edgeEnds(fixture);
    const [w, h] = [b[0] - a[0], b[1] - a[1]];
    const level = edgeMarkup({ ...fixture, x: 0, y: 0, edge: "n", length: Math.hypot(w, h) }, palette, length <= 1);
    return level === "" ? "" : `<g transform="translate(${n(a[0])} ${n(a[1])}) rotate(${n((Math.atan2(h, w) * 180) / Math.PI)})">${level}</g>`;
  }
  // An opening is the wall left out, which wallsMarkup does. On screen a
  // faint dotted line shows where it is, so it can be found and moved.
  // A wall put in is drawn by fixturesMarkup, before everything else. FP 7.1.5.
  if (fixture.kind === "wall") return "";
  if (fixture.kind === "open") {
    if (!palette.hints) return "";
    const d = fixture.edge === "n" ? `M${n(fixture.x)} ${n(fixture.y)}h${n(length)}` : `M${n(fixture.x)} ${n(fixture.y)}v${n(length)}`;
    return `<path class="fp-open" d="${d}" stroke="${palette.wall}" stroke-opacity="0.35" stroke-width="0.04" stroke-dasharray="0.08 0.12" fill="none"/>`;
  }
  const horizontal = fixture.edge === "n";
  // Work along the wall in "a" and across it in "b", then turn into x and y.
  const a0 = (horizontal ? fixture.x : fixture.y) + 0.12;
  const a1 = (horizontal ? fixture.x : fixture.y) + length - 0.12;
  const b = horizontal ? fixture.y : fixture.x;
  const at = (a: number, across: number) => (horizontal ? `${n(a)} ${n(b + across)}` : `${n(b + across)} ${n(a)}`);
  const gap = horizontal
    ? `<rect x="${n(a0)}" y="${n(b - 0.09)}" width="${n(a1 - a0)}" height="0.18" fill="${palette.background}"/>`
    : `<rect x="${n(b - 0.09)}" y="${n(a0)}" width="0.18" height="${n(a1 - a0)}" fill="${palette.background}"/>`;
  const jambs = `<path d="M${at(a0, -0.12)}L${at(a0, 0.12)}M${at(a1, -0.12)}L${at(a1, 0.12)}" stroke="${palette.wall}" stroke-width="0.08"/>`;
  if (fixture.kind === "door") {
    const mid = (a0 + a1) / 2;
    const leaves =
      single
        ? `M${at(a0, 0)}L${at(a1, 0)}`
        : `M${at(a0, 0)}L${at(mid - 0.04, 0)}M${at(mid + 0.04, 0)}L${at(a1, 0)}`;
    return `<g class="fp-door">${gap}${jambs}<path d="${leaves}" stroke="${palette.fixture}" stroke-width="0.07"/></g>`;
  }
  // The bowtie: two triangles pointing at the middle of the gap.
  const mid = (a0 + a1) / 2;
  const tie =
    `M${at(a0, -0.12)}L${at(mid, 0)}L${at(a0, 0.12)}Z` +
    `M${at(a1, -0.12)}L${at(mid, 0)}L${at(a1, 0.12)}Z`;
  return `<g class="fp-iris">${gap}${jambs}<path d="${tie}" fill="${palette.fixture}"/></g>`;
}

/** A symbol from the library, centred on its footprint and turned with it. FP 7.4. */
/**
 * The transform that turns an image about its centre, mirroring it first if
 * it is flipped, so a flipped piece keeps its footprint. FP 7.1.2.
 */
function placement(rotation: number, flip: boolean | undefined, cx: number, cy: number): string {
  const turn = `rotate(${rotation} ${n(cx)} ${n(cy)})`;
  return flip === true ? `${turn} translate(${n(cx)} ${n(cy)}) scale(-1 1) translate(${n(-cx)} ${n(-cy)})` : turn;
}

/** How far inside its footprint a piece drawn "inside" keeps: half a wall's width, and a little. */
const WALL_CLEARANCE = 0.07;

export function symbolMarkup(
  fixture: Pick<SquareFixture, "x" | "y" | "rotation" | "symbol" | "flip">,
  palette: Palette,
  href: (file: string) => string,
  opacity = 1,
): string {
  const symbol = symbolById(fixture.symbol);
  if (symbol === undefined) {
    return `<rect x="${fixture.x + 0.1}" y="${fixture.y + 0.1}" width="0.8" height="0.8" fill="none" stroke="${palette.fixture}" stroke-width="0.05" stroke-dasharray="0.1 0.1"/>`;
  }
  const [fw, fh] = footprint(symbol, fixture.rotation);
  const cx = fixture.x + fw / 2;
  const cy = fixture.y + fh / 2;
  // Sizes and the top edge are as drawn before turning; the turn is about the middle.
  const [sw, sh] = symbol.squares;
  let w = symbol.pixels[0] / PIXELS_PER_SQUARE;
  let h = symbol.pixels[1] / PIXELS_PER_SQUARE;
  if (symbol.fit === true) {
    const k = Math.min(sw / w, sh / h);
    w *= k;
    h *= k;
  } else if (symbol.fit === "inside") {
    // Clear of a wall's half width all round, and never made larger.
    const k = Math.min(1, (sw - 2 * WALL_CLEARANCE) / w, (sh - 2 * WALL_CLEARANCE) / h);
    w *= k;
    h *= k;
  }
  // Against an edge it stands flush, or just clear of the wall if it is drawn inside.
  const clear = symbol.fit === "inside" ? WALL_CLEARANCE : 0;
  const top =
    symbol.align === "top" || symbol.align === "top-left"
      ? cy - sh / 2 + clear
      : symbol.align === "bottom"
        ? cy + sh / 2 - h - clear
        : cy - h / 2;
  const left =
    symbol.align === "left" || symbol.align === "top-left"
      ? cx - sw / 2 + clear
      : symbol.align === "right"
        ? cx + sw / 2 - w - clear
        : cx - w / 2;
  const filter = palette.symbolFilter === "none" ? "" : ` style="filter:${palette.symbolFilter}"`;
  return (
    `<image href="${esc(href(symbol.file))}" x="${n(left)}" y="${n(top)}" width="${n(w)}" height="${n(h)}"` +
    ` transform="${placement(fixture.rotation, fixture.flip, cx, cy)}" opacity="${opacity}" preserveAspectRatio="none"${filter}/>`
  );
}

/** Every fixture on a deck. */
export function fixturesMarkup(plan: FloorPlan, deck: number, palette: Palette, href: (file: string) => string): string {
  // Walls put in come first, so a door or iris valve in one cuts its gap
  // through it whichever was placed first, and an opening takes it out. FP 7.1.5.
  const open = openings(plan, deck);
  const out: string[] = [];
  for (const fixture of plan.fixtures) {
    if (fixture.deck !== deck || !("edge" in fixture) || fixture.kind !== "wall") continue;
    const left = edgesOf(fixture)
      .filter((key) => !open.has(key))
      .map((key) => {
        const [x, y, edge] = key.split(",");
        return { x: Number(x), y: Number(y), edge: edge as Stretch };
      });
    out.push(linesMarkup(left, `stroke="${palette.wall}" stroke-width="0.1" fill="none"`, "fp-wall"));
  }
  for (const fixture of plan.fixtures) {
    if (fixture.deck !== deck) continue;
    if ("edge" in fixture) {
      if (fixture.kind !== "wall") out.push(edgeMarkup(fixture, palette));
    } else {
      const symbol = fixture.symbol ?? (fixture.kind === "symbol" ? undefined : ACCESS_SYMBOLS[fixture.kind]);
      out.push(symbolMarkup({ ...fixture, symbol }, palette, href));
    }
  }
  return out.join("");
}

/**
 * A deck's geomorph tiles, each centred on its footprint and turned with it.
 * The tile images are 60 pixels to the square with two squares of margin all
 * round, so centring the whole image puts the drawing on the footprint. A
 * tile whose image is not to hand is its outline and its code. FP 12.
 */
export function tilesMarkup(
  plan: FloorPlan,
  deck: number,
  palette: Palette,
  href: (id: string) => string | undefined,
  only?: (tile: PlacedTile, at: number) => boolean,
): string {
  const out: string[] = [];
  for (const [at, tile] of plan.tiles.entries()) {
    if (tile.deck !== deck || (only !== undefined && !only(tile, at))) continue;
    out.push(tileMarkup(tile, palette, href(tile.tile)));
  }
  return out.join("");
}

export function tileMarkup(tile: Pick<PlacedTile, "x" | "y" | "rotation" | "flip" | "squares" | "pixels" | "code">, palette: Palette, href: string | undefined, opacity = 1): string {
  const [fw, fh] = tileFootprint(tile);
  const cx = tile.x + fw / 2;
  const cy = tile.y + fh / 2;
  if (href === undefined) {
    return (
      `<g opacity="${opacity}"><rect x="${tile.x}" y="${tile.y}" width="${fw}" height="${fh}" fill="none" stroke="${palette.fixture}" stroke-width="0.06" stroke-dasharray="0.3 0.2"/>` +
      `<text x="${n(cx)}" y="${n(cy)}" font-size="0.6" fill="${palette.fixture}" text-anchor="middle" dominant-baseline="central">${esc(tile.code)}</text></g>`
    );
  }
  const w = tile.pixels[0] / PIXELS_PER_SQUARE;
  const h = tile.pixels[1] / PIXELS_PER_SQUARE;
  const filter = palette.symbolFilter === "none" ? "" : ` style="filter:${palette.symbolFilter}"`;
  return (
    `<image href="${esc(href)}" x="${n(cx - w / 2)}" y="${n(cy - h / 2)}" width="${n(w)}" height="${n(h)}"` +
    ` transform="${placement(tile.rotation, tile.flip, cx, cy)}" opacity="${opacity}" preserveAspectRatio="none"${filter}/>`
  );
}

/** The key to a numbered plan: each component placed on any deck, by number. FP 8.4. */
export function legendMarkup(components: readonly Component[], plan: FloorPlan, x: number, y: number, palette: Palette): string {
  const placed = new Set<string>();
  for (const d of plan.decks) for (const owner of Object.values(d.cells)) placed.add(baseKey(owner));
  const rows = numbered(components)
    .map(({ component, number }) => ({ c: component, number }))
    .filter(({ c }) => placed.has(c.key))
    .map(({ c, number }, row) =>
      `<text x="${x}" y="${n(y + 1.2 + row * 0.7)}" font-size="0.45" fill="${palette.label}"><tspan font-weight="600">${number}</tspan>  ${esc(shortLabel(c))}</text>`,
    );
  if (rows.length === 0) return "";
  return `<text x="${x}" y="${n(y + 0.4)}" font-size="0.5" font-weight="600" fill="${palette.label}">Key</text>${rows.join("")}`;
}

/** Another deck, faint, to line this one up against. FP 10.7. */
export function overlayMarkup(deck: Deck, palette: Palette): string {
  const floors = `<path d="${cellsPath(Object.keys(deck.cells).map(parseCell))}"/>`;
  const outline = wallsMarkup(deck, { ...palette, wall: palette.overlay }, 0.06, ` stroke-dasharray="0.2 0.12"`);
  return `<g fill="${palette.overlay}" fill-opacity="0.12">${floors}</g><g opacity="0.85">${outline}</g>`;
}

/**
 * Access on the overlay deck with nothing on the current deck's same square:
 * a shaft that stops short. FP 10.8.
 */
export function unmatchedAccessMarkup(plan: FloorPlan, current: number, overlay: number, palette: Palette): string {
  const here = new Set(plan.fixtures.filter((f) => f.deck === current).filter(joinsDecks).flatMap(accessCells));
  return plan.fixtures
    .filter((f): f is SquareFixture => f.deck === overlay && joinsDecks(f))
    .map((f) => {
      const matched = accessCells(f).some((c) => here.has(c));
      const colour = matched ? palette.overlay : palette.warn;
      const symbol = symbolById(f.symbol ?? (f.kind === "symbol" ? undefined : ACCESS_SYMBOLS[f.kind]));
      const [w, h] = symbol === undefined ? [1, 1] : footprint(symbol, f.rotation);
      return `<rect x="${f.x + 0.06}" y="${f.y + 0.06}" width="${w - 0.12}" height="${h - 0.12}" fill="none" stroke="${colour}" stroke-width="0.07" stroke-dasharray="0.16 0.1"${matched ? "" : ` class="fp-unmatched"`}/>`;
    })
    .join("");
}
