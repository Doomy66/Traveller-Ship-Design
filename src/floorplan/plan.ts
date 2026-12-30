/**
 * A floor plan: decks of squares, who owns each part of them, and the
 * fixtures drawn on top. FloorPlanSpec section 4.
 *
 * Everything is measured in squares, and everything sits on a grid of half
 * squares (FP 4.2.1). A room is made of cells half a square on a side, four
 * to the square, each keyed by its top left corner: "2.5,3".
 *
 * Every function here is pure. A change makes a new plan rather than altering
 * the old one, which is what lets the editor keep an undo history by holding
 * on to old plans.
 */

import { unpacked } from "./packed";

/** The owner of a corridor square, which belongs to no component. FP 2.5. */
export const CORRIDOR = "~corridor";

/**
 * Who owns a square: a component's key, a component's key and which of its
 * several things this is (`staterooms#3`), or the corridor.
 */
export type Owner = string;

export type Rotation = 0 | 90 | 180 | 270;

/** The grid everything sits on: half a square. FP 4.2.1. */
export const CELL = 0.5;

/** A position put on the nearest half square. */
export const toHalf = (v: number): number => Math.round(v / CELL) * CELL;

/** A position put on the half square at or before it, which is the cell it falls in. */
export const cellOf = (v: number): number => Math.floor(v / CELL) * CELL;

/** A corner of a cell. */
export type Corner = "nw" | "ne" | "sw" | "se";

/**
 * A part of a cell that a slanted wall cuts in two, by the corner it fills.
 * Cut corner to corner it is a half, "nw". Cut from a corner to the middle of
 * a side, two along to one across, it is the small part, "nwf" when it lies
 * flat, longer along the page than down it, and "nwt" when it stands tall, or
 * the large part left by the small one in the opposite corner, "nwF" or "nwT".
 * FP 4.2.3.
 */
export type Half = Corner | `${Corner}${"f" | "t" | "F" | "T"}`;

/** A cell by its top left corner, or part of one. */
export type Cell = readonly [number, number, Half?];

/** The side of a cell. */
export type SideName = "n" | "s" | "e" | "w";

/**
 * The line a door or iris valve sits on: the north or west edge of a square
 * (only those two are stored, FP 7.1), or a slanted wall. "d" runs down to the
 * right and "u" up to the right, at 45 degrees by themselves, and two to one
 * with "f", flat, two along for one down, or "t", tall, two down for one along.
 */
export type Slope = "d" | "u" | "df" | "uf" | "dt" | "ut";
export type Edge = "n" | "w" | Slope;
export const SLOPES: readonly Slope[] = ["d", "u", "df", "uf", "dt", "ut"];
export const isSlanted = (edge: Edge): edge is Slope => edge !== "n" && edge !== "w";

/** One cell's worth of a slanted wall. Two to one, it takes two cells to come back to a corner: the first, from the left or the top, and the second. */
export type Slant = "d" | "u" | `${"d" | "u"}${"f" | "t"}${1 | 2}`;
/** One cell's worth of any wall. */
export type Stretch = "n" | "w" | Slant;

type Spot = readonly [number, number];
/** Where a slant crosses its cell, left to right, and the part above it and the part below. */
const CUTS: Readonly<Record<Slant, { readonly from: Spot; readonly to: Spot; readonly above: Half; readonly below: Half }>> = {
  d: { from: [0, 0], to: [1, 1], above: "ne", below: "sw" },
  u: { from: [0, 1], to: [1, 0], above: "nw", below: "se" },
  df1: { from: [0, 0], to: [1, 0.5], above: "nef", below: "swF" },
  df2: { from: [0, 0.5], to: [1, 1], above: "neF", below: "swf" },
  uf1: { from: [0, 1], to: [1, 0.5], above: "nwF", below: "sef" },
  uf2: { from: [0, 0.5], to: [1, 0], above: "nwf", below: "seF" },
  dt1: { from: [0, 0], to: [0.5, 1], above: "neT", below: "swt" },
  dt2: { from: [0.5, 0], to: [1, 1], above: "net", below: "swT" },
  ut1: { from: [0.5, 1], to: [1, 0], above: "nwT", below: "set" },
  ut2: { from: [0, 1], to: [0.5, 0], above: "nwt", below: "seT" },
};
export const SLANTS = Object.keys(CUTS) as Slant[];
export const slopeOf = (slant: Slant): Slope => (slant.length === 3 ? slant.slice(0, 2) : slant) as Slope;

/** Where a slant crosses a cell, on the page, left end first. */
export function slantEnds(x: number, y: number, slant: Slant): readonly [Spot, Spot] {
  const { from, to } = CUTS[slant];
  return [[x + from[0] * CELL, y + from[1] * CELL], [x + to[0] * CELL, y + to[1] * CELL]];
}
/** The parts above and below a slant. */
export const partsOf = (slant: Slant): readonly [Half, Half] => [CUTS[slant].above, CUTS[slant].below];

interface PartShape {
  /** Its corners in its cell, clockwise on the page. */
  readonly corners: readonly Spot[];
  readonly other: Half;
  readonly slant: Slant;
  /** How much of the cell it is. */
  readonly share: number;
  readonly middle: Spot;
  /** Which half of which sides it has: the first is the left or the upper. */
  readonly sides: readonly (readonly [SideName, 0 | 1])[];
}

/** Every part there is, worked out from the cuts. */
const PARTS: Readonly<Record<Half, PartShape>> = (() => {
  const square: readonly Spot[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const out: Partial<Record<Half, PartShape>> = {};
  for (const slant of SLANTS) {
    const { from, to, above, below } = CUTS[slant];
    /** Over nothing above the line, and under it below. */
    const under = ([x, y]: Spot) => (to[0] - from[0]) * (y - from[1]) - (to[1] - from[1]) * (x - from[0]);
    for (const [half, sign, other] of [[above, -1, below], [below, 1, above]] as const) {
      const on = (p: Spot) => under(p) * sign > 1e-9;
      // The cut's ends come in the round of the cell's own corners.
      const round = [...square, ...[from, to].filter((p) => !square.some((c) => c[0] === p[0] && c[1] === p[1]))]
        .filter((p) => on(p) || Math.abs(under(p)) < 1e-9);
      const centre = [0, 1].map((k) => round.reduce((sum, p) => sum + p[k]!, 0) / round.length) as [number, number];
      const corners = round.sort((a, b) => Math.atan2(a[1] - centre[1], a[0] - centre[0]) - Math.atan2(b[1] - centre[1], b[0] - centre[0]));
      let [twice, mx, my] = [0, 0, 0];
      corners.forEach(([ax, ay], i) => {
        const [bx, by] = corners[(i + 1) % corners.length]!;
        const cross = ax * by - bx * ay;
        twice += cross;
        mx += (ax + bx) * cross;
        my += (ay + by) * cross;
      });
      const sides = (["n", "s", "e", "w"] as const).flatMap((side) =>
        ([0, 1] as const).filter((part) => {
          const along = part / 2 + 0.25;
          return on(side === "n" ? [along, 0] : side === "s" ? [along, 1] : side === "w" ? [0, along] : [1, along]);
        }).map((part) => [side, part] as const),
      );
      out[half] = { corners, other, slant, share: twice / 2, middle: [mx / (3 * twice), my / (3 * twice)], sides };
    }
  }
  return out as Record<Half, PartShape>;
})();
export const HALVES = Object.keys(PARTS) as Half[];

/** The other part of the same cell. */
export const otherHalf = (half: Half): Half => PARTS[half].other;
/** The slant that cuts a cell into this part and another. */
export const slantOf = (half: Half): Slant => PARTS[half].slant;
/** The corners of part of a cell on the page, clockwise. */
export const cornersOf = ([x, y, half]: readonly [number, number, Half]): Spot[] => PARTS[half].corners.map(([a, b]) => [x + a * CELL, y + b * CELL]);

const WHOLE_SIDES = (["n", "w", "s", "e"] as const).flatMap((side) => [[side, 0], [side, 1]] as const);
/** The half-sides a cell or part of one has. */
export const sidesOfCell = (half: Half | undefined): readonly (readonly [SideName, 0 | 1])[] => (half === undefined ? WHOLE_SIDES : PARTS[half].sides);

/** The parts that can have each half of a side of a cell. */
const HALVES_ON = Object.fromEntries(
  (["n", "s", "e", "w"] as const).map((side) => [side, ([0, 1] as const).map((part) => HALVES.filter((h) => PARTS[h].sides.some(([s, p]) => s === side && p === part)))]),
) as unknown as Readonly<Record<SideName, readonly [readonly Half[], readonly Half[]]>>;

/**
 * A door, an iris valve, an opening (a stretch of wall left out, so two rooms
 * run into one another, FP 7.1.4), or a wall drawn where there is none, to
 * split a room up (FP 7.1.5).
 */
export type EdgeKind = "door" | "iris" | "open" | "wall";

/** Fixtures that join decks. FP 6.1. */
export const ACCESS_KINDS = ["lift", "hatch", "stairs"] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];

export interface EdgeFixture {
  readonly kind: EdgeKind;
  readonly deck: number;
  /** Where it starts along the wall, in whole or half squares; for a slanted one, the top left corner of the box round it. */
  readonly x: number;
  readonly y: number;
  readonly edge: Edge;
  /**
   * Squares of wall it spans, along the wall: east from (x, y) for a north
   * edge, south for a west one, in whole or half squares. Absent means one.
   * A slanted one's length is the squares it crosses, across the page or down
   * it, whichever is more, so it is really somewhat longer than it says.
   * A wide door is one fixture; two doors side by side are two. FP 7.1.1.
   */
  readonly length?: number;
}

export interface SquareFixture {
  /** An access kind, or `symbol` for furniture drawn from the symbol library. */
  readonly kind: AccessKind | "symbol";
  readonly deck: number;
  /** The top left corner of its footprint, in whole or half squares. FP 7.1.3. */
  readonly x: number;
  readonly y: number;
  readonly rotation: Rotation;
  /** Mirrored left to right before it is turned. FP 7.1.2. */
  readonly flip?: boolean;
  /** The symbol's id in the library, for kind `symbol`, or an alternative drawing for the others. */
  readonly symbol?: string;
}

export type Fixture = EdgeFixture | SquareFixture;

/**
 * A geomorph tile laid on a deck. It carries its own size, so a plan draws
 * its outline correctly even where the image is not to hand. FP 12.
 */
export interface PlacedTile {
  readonly deck: number;
  /** The top left corner of its footprint, in whole or half squares. FP 7.1.3. */
  readonly x: number;
  readonly y: number;
  readonly rotation: Rotation;
  /** Mirrored left to right before it is turned. FP 7.1.2. */
  readonly flip?: boolean;
  /** The tile's id: its filename made into an id (FP 12.2). */
  readonly tile: string;
  /** Squares at rotation 0, wide and high. */
  readonly squares: readonly [number, number];
  /** The image's size in pixels, margin and all. */
  readonly pixels: readonly [number, number];
  /** The tile's code, shown on its outline when the image is missing. */
  readonly code: string;
}

export interface Deck {
  readonly name: string;
  /**
   * Half-square cells by their top left corner, "x,y". An absent cell is
   * empty. A cell a slanted wall cuts is one or both of its parts instead,
   * "x,y,nw" and "x,y,se" say, never of one owner. FP 4.2.3.
   */
  readonly cells: Readonly<Record<string, Owner>>;
}

/** What each component was when the plan was last saved. FP 4.1 and section 9. */
export interface Remembered {
  readonly label: string;
  readonly tons: number;
}

/** The hulls that can be put round a plan. FP 14.3. */
export const HULL_STYLES = ["boxy", "industrial", "angular", "dart", "smooth", "organic", "sphere", "rock"] as const;
export type HullStyle = (typeof HULL_STYLES)[number];

/** What the owner has chosen for the ship's outside. Whatever is absent is worked out. FP 14. */
export interface Exterior {
  readonly style?: HullStyle;
  /** Degrees the fuel-only wings bend up, or down if less than nothing. */
  readonly wings?: number;
  /** Each deck's wings bend by themselves, even where the plan has decks one over the other. */
  readonly split?: boolean;
  /** How far the nose stands out ahead, as a percentage of the ship's length without it. */
  readonly nose?: number;
  /** Drawn as the plan has it, rather than made the same on both sides. */
  readonly lopsided?: boolean;
  /** Colours, as "#rrggbb". */
  readonly hull?: string;
  readonly stripe?: string;
}

/** The steepest a wing bends, in degrees. FP 14.4. */
export const STEEPEST_WING = 60;
/** The longest a nose is, as a percentage of the ship's length. FP 14.5. */
export const LONGEST_NOSE = 60;

export interface FloorPlan {
  readonly version: 2;
  readonly decks: readonly Deck[];
  readonly fixtures: readonly Fixture[];
  /** Geomorph tiles, in the order they were laid, so later ones draw over earlier ones. */
  readonly tiles: readonly PlacedTile[];
  readonly remembered: Readonly<Record<string, Remembered>>;
  /** Where the first deck is in the ship. Absent means the top, with each later deck below it. FP 13.3. */
  readonly firstDeck?: "bottom";
  readonly exterior?: Exterior;
}

/**
 * 1 kept whole squares as its cells. 2 keeps half-square cells, four to the
 * square, and reads a 1 by splitting each square in four.
 */
export const PLAN_VERSION = 2;

/** Whether there is nothing painted on a deck. */
export function isBare(deck: Pick<Deck, "cells">): boolean {
  for (const _ in deck.cells) return false;
  return true;
}

export function emptyPlan(): FloorPlan {
  return { version: PLAN_VERSION, decks: [{ name: "Deck 1", cells: {} }], fixtures: [], tiles: [], remembered: {} };
}

export const cellKey = (x: number, y: number, half?: Half): string => (half === undefined ? `${x},${y}` : `${x},${y},${half}`);
export const keyOf = ([x, y, half]: Cell): string => cellKey(x, y, half);

export function parseCell(key: string): [number, number, Half?] {
  // Not split: this is asked for every cell there is, and a big ship has millions.
  const comma = key.indexOf(",");
  if (comma < 0) return [Number(key), 0];
  const next = key.indexOf(",", comma + 1);
  return next < 0 ? [+key.slice(0, comma), +key.slice(comma + 1)] : [+key.slice(0, comma), +key.slice(comma + 1, next), key.slice(next + 1) as Half];
}

/** The same cell, or half cell, somewhere else. */
export const shifted = ([x, y, half]: Cell, dx: number, dy: number): Cell => {
  const [nx, ny] = [toHalf(x + dx), toHalf(y + dy)];
  return half === undefined ? [nx, ny] : [nx, ny, half];
};

/** How much floor cells come to, in squares: a quarter for a cell, and for part of one as much of that as it is. */
export const squaresIn = (cells: readonly Cell[]): number => cells.reduce((sum, c) => sum + (c[2] === undefined ? 1 : PARTS[c[2]].share), 0) * CELL * CELL;

/**
 * What an area counts as: the whole quarters in it. The slivers along a
 * slanted wall are added up with the rest of a room first, so it counts the
 * same wherever it is and however it is turned, and only what is then left
 * over, too small to be used, is not counted. FP 4.2.4.
 */
export const usable = (squares: number): number => Math.floor(squares * 4 + 1e-6) / 4;

/** The middle of a cell, or of part of one. */
export function middleOfCell([x, y, half]: Cell): [number, number] {
  const [mx, my] = half === undefined ? [0.5, 0.5] : PARTS[half].middle;
  return [x + mx * CELL, y + my * CELL];
}

type Cells = Readonly<Record<string, Owner>>;

/** What is painted along one side of a cell, or along one half of that side: the cell itself, or the part of it that has it. */
export function pieceOn(cells: Cells, x: number, y: number, side: SideName, part: 0 | 1 = 0): Cell | undefined {
  if (cells[cellKey(x, y)] !== undefined) return [x, y];
  for (const half of HALVES_ON[side][part]) if (cells[cellKey(x, y, half)] !== undefined) return [x, y, half];
  return undefined;
}

/** Whether a point is in part of a cell. One on the line itself is in the part above. */
function isIn(half: Half, fx: number, fy: number): boolean {
  const { from, to, above } = CUTS[PARTS[half].slant];
  const under = (to[0] - from[0]) * (fy - from[1]) - (to[1] - from[1]) * (fx - from[0]) > 1e-9;
  return under === (half !== above);
}

/** Whether one part of a cell lies wholly in another, however each is cut. */
export function isPartOf(half: Half, other: Half): boolean {
  const { from, to, above } = CUTS[PARTS[other].slant];
  const sign = other === above ? -1 : 1;
  return PARTS[half].corners.every(([fx, fy]) => ((to[0] - from[0]) * (fy - from[1]) - (to[1] - from[1]) * (fx - from[0])) * sign > -1e-9);
}

/** What is painted at a point: a cell, or the part of one the point is in. */
export function pieceAt(cells: Cells, px: number, py: number): Cell | undefined {
  const [x, y] = [cellOf(px), cellOf(py)];
  if (cells[cellKey(x, y)] !== undefined) return [x, y];
  const [fx, fy] = [(px - x) / CELL, (py - y) / CELL];
  for (const half of HALVES) if (cells[cellKey(x, y, half)] !== undefined && isIn(half, fx, fy)) return [x, y, half];
  return undefined;
}

/** What is painted each side of a stretch of wall: before it, which is above or to the left, and after. */
export function besideStretch(cells: Cells, x: number, y: number, edge: Stretch, part: 0 | 1 = 0): readonly [Cell | undefined, Cell | undefined] {
  if (edge === "n") return [pieceOn(cells, x, toHalf(y - CELL), "s", part), pieceOn(cells, x, y, "n", part)];
  if (edge === "w") return [pieceOn(cells, toHalf(x - CELL), y, "e", part), pieceOn(cells, x, y, "w", part)];
  if (cells[cellKey(x, y)] !== undefined) return [[x, y], [x, y]];
  return partsOf(edge).map((half): Cell | undefined => (cells[cellKey(x, y, half)] === undefined ? undefined : [x, y, half])) as [Cell | undefined, Cell | undefined];
}

/**
 * Give a cell or half of one to an owner, or empty it with `undefined`, in a
 * record being made. Half of a whole cell cuts it, and what was there keeps
 * the rest; two halves of one owner are a whole cell again. A cell is only
 * ever cut one way, so a half laid across a cut the other way takes it all.
 * FP 4.2.3.
 */
export function lay(cells: Record<string, Owner>, [x, y, half]: Cell, owner: Owner | undefined): void {
  const whole = cellKey(x, y);
  const was = cells[whole];
  const clear = () => {
    for (const h of HALVES) delete cells[cellKey(x, y, h)];
  };
  if (half === undefined) {
    if (was === undefined) clear();
    if (owner === undefined) delete cells[whole];
    else cells[whole] = owner;
    return;
  }
  const other = otherHalf(half);
  const crossed = HALVES.some((h) => h !== half && h !== other && cells[cellKey(x, y, h)] !== undefined);
  const beside = crossed ? owner : (was ?? cells[cellKey(x, y, other)]);
  delete cells[whole];
  clear();
  if (owner === beside) {
    if (owner !== undefined) cells[whole] = owner;
    return;
  }
  if (owner !== undefined) cells[cellKey(x, y, half)] = owner;
  if (beside !== undefined) cells[cellKey(x, y, other)] = beside;
}

/** Pick a cell or half of one up out of a record being made, and say whose it was. */
export function lift(cells: Record<string, Owner>, cell: Cell): Owner | undefined {
  const owner = cells[keyOf(cell)] ?? (cell[2] === undefined ? undefined : cells[cellKey(cell[0], cell[1])]);
  if (owner !== undefined) lay(cells, cell, undefined);
  return owner;
}

/** Whether a cell or half of one has nothing painted under it, of the cells named. */
export function isClear(taken: ReadonlySet<string>, [x, y, half]: Cell): boolean {
  if (taken.has(cellKey(x, y))) return false;
  return HALVES.every((h) => (half !== undefined && h === otherHalf(half)) || !taken.has(cellKey(x, y, h)));
}

/** The component key an owner belongs to, with any instance number taken off. */
export function baseKey(owner: Owner): string {
  const hash = owner.indexOf("#");
  return hash === -1 ? owner : owner.slice(0, hash);
}

/** Which of a component's several things an owner is, counting from 1, or undefined for the whole. */
export function instanceOf(owner: Owner): number | undefined {
  const hash = owner.indexOf("#");
  return hash === -1 ? undefined : Number(owner.slice(hash + 1));
}

export const instanceOwner = (key: string, instance: number): Owner => `${key}#${instance}`;

export function replaceDeck(plan: FloorPlan, at: number, deck: Deck): FloorPlan {
  return { ...plan, decks: plan.decks.map((d, i) => (i === at ? deck : d)) };
}

/** Give cells to an owner, or empty them with `undefined`. Each is named by its top left corner. */
export function paint(plan: FloorPlan, deck: number, squares: readonly Cell[], owner: Owner | undefined): FloorPlan {
  const target = plan.decks[deck];
  if (target === undefined || squares.length === 0) return plan;
  const cells: Record<string, Owner> = { ...target.cells };
  for (const cell of squares) lay(cells, cell, owner);
  return replaceDeck(plan, deck, { ...target, cells });
}

/** Every cell in the rectangle between two cells, both included. */
export function rectangle(a: readonly [number, number], b: readonly [number, number]): [number, number][] {
  const out: [number, number][] = [];
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  for (let y = y0; y <= y1 + 1e-9; y += CELL) for (let x = x0; x <= x1 + 1e-9; x += CELL) out.push([toHalf(x), toHalf(y)]);
  return out;
}

/**
 * Every cell of an area of whole or half squares: x and y its top left
 * corner, w and h its size. Painting a square at a time is this with w and h
 * of one.
 */
export function area(x: number, y: number, w: number, h: number): [number, number][] {
  return rectangle([x, y], [x + w - CELL, y + h - CELL]);
}

export function addDeck(plan: FloorPlan, name = `Deck ${plan.decks.length + 1}`): FloorPlan {
  return { ...plan, decks: [...plan.decks, { name, cells: {} }] };
}

export function renameDeck(plan: FloorPlan, at: number, name: string): FloorPlan {
  const deck = plan.decks[at];
  return deck === undefined ? plan : replaceDeck(plan, at, { ...deck, name });
}

/** Take a deck away, with its fixtures. The last deck cannot go. */
export function removeDeck(plan: FloorPlan, at: number): FloorPlan {
  if (plan.decks.length <= 1 || plan.decks[at] === undefined) return plan;
  return {
    ...plan,
    decks: plan.decks.filter((_, i) => i !== at),
    fixtures: plan.fixtures
      .filter((f) => f.deck !== at)
      .map((f) => (f.deck > at ? { ...f, deck: f.deck - 1 } : f)),
    tiles: plan.tiles.filter((t) => t.deck !== at).map((t) => (t.deck > at ? { ...t, deck: t.deck - 1 } : t)),
  };
}

/** Swap a deck with its neighbour above (-1) or below (+1). */
export function moveDeck(plan: FloorPlan, at: number, by: -1 | 1): FloorPlan {
  const to = at + by;
  const a = plan.decks[at];
  const b = plan.decks[to];
  if (a === undefined || b === undefined) return plan;
  const decks = [...plan.decks];
  decks[at] = b;
  decks[to] = a;
  const swap = (d: number) => (d === at ? to : d === to ? at : d);
  return {
    ...plan,
    decks,
    fixtures: plan.fixtures.map((f) => ({ ...f, deck: swap(f.deck) })),
    tiles: plan.tiles.map((t) => ({ ...t, deck: swap(t.deck) })),
  };
}

/** Move a whole deck by whole or half squares, fixtures and all. FP 4.3.2. */
export function shiftDeck(plan: FloorPlan, at: number, dx: number, dy: number): FloorPlan {
  const deck = plan.decks[at];
  if (deck === undefined) return plan;
  const cells: Record<string, Owner> = {};
  for (const [key, owner] of Object.entries(deck.cells)) {
    cells[keyOf(shifted(parseCell(key), dx, dy))] = owner;
  }
  return {
    ...replaceDeck(plan, at, { ...deck, cells }),
    fixtures: plan.fixtures.map((f) => (f.deck === at ? { ...f, x: f.x + dx, y: f.y + dy } : f)),
    tiles: plan.tiles.map((t) => (t.deck === at ? { ...t, x: t.x + dx, y: t.y + dy } : t)),
  };
}

/** Every half-square stretch of wall an edge fixture covers, as "x,y,n" or "x,y,w", or by the cells a slanted one crosses and how, "x,y,df1". */
export function edgesOf(f: Pick<EdgeFixture, "x" | "y" | "edge" | "length">): string[] {
  const out: string[] = [];
  const many = Math.round((f.length ?? 1) / CELL);
  const [wide, high] = edgeSize(f);
  const up = f.edge[0] === "u";
  for (let i = 0; i < many; i++) {
    const along = i * CELL;
    // Two to one, it goes one cell over for every two along.
    const over = Math.floor(i / 2) * CELL;
    const second = `${(i % 2) + 1}`;
    const [x, y, how] =
      f.edge === "n" ? [f.x + along, f.y, "n"]
      : f.edge === "w" ? [f.x, f.y + along, "w"]
      : f.edge.endsWith("f") ? [f.x + along, up ? f.y + high - CELL - over : f.y + over, f.edge + second]
      : f.edge.endsWith("t") ? [up ? f.x + wide - CELL - over : f.x + over, f.y + along, f.edge + second]
      : [f.x + along, up ? f.y + high - CELL - along : f.y + along, f.edge];
    out.push(`${toHalf(x as number)},${toHalf(y as number)},${how}`);
  }
  return out;
}

/** The box round an edge fixture, wide and high. One along a wall has no thickness. */
export function edgeSize(f: Pick<EdgeFixture, "edge" | "length">): readonly [number, number] {
  const length = f.length ?? 1;
  return [f.edge === "w" ? 0 : f.edge.endsWith("t") ? length / 2 : length, f.edge === "n" ? 0 : f.edge.endsWith("f") ? length / 2 : length];
}

/** The two ends of an edge fixture or a run of wall, left end first, or the top one of one straight down. */
export function edgeEnds(f: Pick<EdgeFixture, "x" | "y" | "edge" | "length">): readonly [Spot, Spot] {
  const [w, h] = edgeSize(f);
  return f.edge[0] === "u" ? [[f.x, f.y + h], [f.x + w, f.y]] : [[f.x, f.y], [f.x + w, f.y + h]];
}

/** Every stretch of wall on a deck that an opening leaves out. FP 7.1.4. */
export function openings(plan: FloorPlan, deck: number): Set<string> {
  const out = new Set<string>();
  for (const f of plan.fixtures) if (f.deck === deck && "edge" in f && f.kind === "open") for (const e of edgesOf(f)) out.add(e);
  return out;
}

/**
 * Two edge fixtures sharing any edge, or two lifts, hatches or stairs on the
 * same square, on the same deck. A new fixture replaces any it clashes with.
 * Furniture never clashes: a chair can stand on a fitted room's floor.
 */
function clashes(a: Fixture, b: Fixture): boolean {
  if (a.deck !== b.deck) return false;
  if ("edge" in a) {
    if (!("edge" in b)) return false;
    // A wall put in shares its edge with a door, valve or opening, which cuts through it. FP 7.1.5.
    if ((a.kind === "wall") !== (b.kind === "wall")) return false;
    const taken = new Set(edgesOf(a));
    return edgesOf(b).some((e) => taken.has(e));
  }
  if ("edge" in b || a.kind === "symbol" || b.kind === "symbol") return false;
  return a.x === b.x && a.y === b.y;
}

/** Add a fixture, replacing whatever it clashes with. */
export function placeFixture(plan: FloorPlan, fixture: Fixture): FloorPlan {
  return { ...plan, fixtures: [...plan.fixtures.filter((f) => !clashes(f, fixture)), fixture] };
}

export function removeFixture(plan: FloorPlan, fixture: Fixture): FloorPlan {
  return { ...plan, fixtures: plan.fixtures.filter((f) => f !== fixture) };
}

/**
 * Several things on one deck taken together, as a box drawn round them picks
 * them up: room cells, and fixtures and tiles by their place in the plan's
 * lists. FP 10.9.1.
 */
export interface Group {
  readonly squares: readonly Cell[];
  readonly fixtures: readonly number[];
  readonly tiles: readonly number[];
}

/** Move everything in a group by whole or half squares. Fixtures and tiles keep their places in the lists. */
export function moveGroup(plan: FloorPlan, deck: number, group: Group, dx: number, dy: number): FloorPlan {
  if (dx === 0 && dy === 0) return plan;
  const fixtures = new Set(group.fixtures);
  const tiles = new Set(group.tiles);
  const moved = moveSquares(plan, deck, group.squares, dx, dy);
  return {
    ...moved,
    fixtures: moved.fixtures.map((f, i) => (fixtures.has(i) ? { ...f, x: toHalf(f.x + dx), y: toHalf(f.y + dy) } : f)),
    tiles: moved.tiles.map((t, i) => (tiles.has(i) ? { ...t, x: toHalf(t.x + dx), y: toHalf(t.y + dy) } : t)),
  };
}

/** Take away everything in a group: its cells emptied, its fixtures and tiles removed. */
export function removeGroup(plan: FloorPlan, deck: number, group: Group): FloorPlan {
  const fixtures = new Set(group.fixtures);
  const tiles = new Set(group.tiles);
  const cleared = paint(plan, deck, group.squares, undefined);
  return {
    ...cleared,
    fixtures: cleared.fixtures.filter((_, i) => !fixtures.has(i)),
    tiles: cleared.tiles.filter((_, i) => !tiles.has(i)),
  };
}

/**
 * The plan without its pieces, as drawn when they are hidden: no library
 * pieces and no geomorph tiles, while doors, walls, openings and the lifts,
 * hatches and stairs between decks stay. FP 10.4.1.
 */
export function withoutPieces(plan: FloorPlan): FloorPlan {
  return { ...plan, fixtures: plan.fixtures.filter((f) => "edge" in f || f.kind !== "symbol"), tiles: [] };
}

/** Replace the fixture at an index, as moving or turning it does. */
export function replaceFixture(plan: FloorPlan, at: number, fixture: Fixture): FloorPlan {
  return { ...plan, fixtures: plan.fixtures.map((f, i) => (i === at ? fixture : f)) };
}

export function placeTile(plan: FloorPlan, tile: PlacedTile): FloorPlan {
  return { ...plan, tiles: [...plan.tiles, tile] };
}

export function replaceTile(plan: FloorPlan, at: number, tile: PlacedTile): FloorPlan {
  return { ...plan, tiles: plan.tiles.map((t, i) => (i === at ? tile : t)) };
}

export function removeTile(plan: FloorPlan, at: number): FloorPlan {
  return { ...plan, tiles: plan.tiles.filter((_, i) => i !== at) };
}

/** Squares a tile covers at its rotation, wide and high. */
export function tileFootprint(tile: Pick<PlacedTile, "squares" | "rotation">): readonly [number, number] {
  const [w, h] = tile.squares;
  return tile.rotation === 90 || tile.rotation === 270 ? [h, w] : [w, h];
}

/** The cells a footprint covers: those whose middle lies inside it. */
export function squaresUnder(x: number, y: number, w: number, h: number): [number, number][] {
  const out: [number, number][] = [];
  const half = CELL / 2;
  for (let cy = Math.ceil((y - half) / CELL) * CELL; cy + half < y + h; cy += CELL) {
    for (let cx = Math.ceil((x - half) / CELL) * CELL; cx + half < x + w; cx += CELL) out.push([toHalf(cx), toHalf(cy)]);
  }
  return out;
}

/** Every cell a deck's tiles cover. FP 12.3. */
export function tiledSquares(plan: FloorPlan, deck: number): Set<string> {
  const covered = new Set<string>();
  for (const t of plan.tiles) {
    if (t.deck !== deck || isOverlayTile(t)) continue;
    const [w, h] = tileFootprint(t);
    for (const [sx, sy] of squaresUnder(t.x, t.y, w, h)) covered.add(cellKey(sx, sy));
  }
  return covered;
}

/** Overlay tiles are transparent layers over another tile, and take no squares of their own. */
export function isOverlayTile(tile: Pick<PlacedTile, "tile">): boolean {
  return tile.tile.includes("-overlay-");
}

/** Move a set of cells on a deck by whole or half squares, keeping their owner. Whatever was under them is replaced. */
export function moveSquares(plan: FloorPlan, deck: number, squares: readonly Cell[], dx: number, dy: number): FloorPlan {
  const target = plan.decks[deck];
  if (target === undefined || squares.length === 0 || (dx === 0 && dy === 0)) return plan;
  const cells: Record<string, Owner> = { ...target.cells };
  const moving: [Cell, Owner][] = [];
  for (const cell of squares) {
    const owner = lift(cells, cell);
    if (owner !== undefined) moving.push([shifted(cell, dx, dy), owner]);
  }
  for (const [cell, owner] of moving) lay(cells, cell, owner);
  return replaceDeck(plan, deck, { ...target, cells });
}

/** How far, in whole squares each way, a room sent to another deck looks for space before going past the deck's edge. */
const SEARCH_SQUARES = 60;

/**
 * Move a group to another deck, rooms, fittings, doors and tiles together,
 * keeping their places to one another, into empty space there: where they
 * are, if nothing is there, or else the nearest place, by whole squares,
 * where no room lands on a painted cell or a tile. Returns the plan and the group as it now is, or
 * undefined if there is nothing to move. FP 4.3.3.
 */
export function moveGroupToDeck(plan: FloorPlan, from: number, group: Group, to: number): { plan: FloorPlan; group: Group } | undefined {
  const source = plan.decks[from];
  const target = plan.decks[to];
  if (source === undefined || target === undefined || from === to) return undefined;
  const left: Record<string, Owner> = { ...source.cells };
  const lifted = group.squares.map((cell) => [cell, lift(left, cell)] as const);
  const moving = lifted.filter(([, owner]) => owner !== undefined).map(([cell]) => cell);
  if (moving.length === 0 && group.fixtures.length === 0 && group.tiles.length === 0) return undefined;
  // Pieces without a room under them find their space by where they stand.
  const anchors = moving.length > 0 ? moving : [...group.fixtures.map((i) => plan.fixtures[i]!), ...group.tiles.map((i) => plan.tiles[i]!)].map((f) => [f.x, f.y] as const);
  const [dx, dy] = clearOffset(plan, to, anchors);
  const arrived: Record<string, Owner> = { ...target.cells };
  for (const [cell, owner] of lifted) if (owner !== undefined) lay(arrived, shifted(cell, dx, dy), owner);
  const fixtures = new Set(group.fixtures);
  const tiles = new Set(group.tiles);
  return {
    plan: {
      ...plan,
      decks: plan.decks.map((d, i) => (i === from ? { ...d, cells: left } : i === to ? { ...d, cells: arrived } : d)),
      fixtures: plan.fixtures.map((f, i) => (fixtures.has(i) ? { ...f, deck: to, x: toHalf(f.x + dx), y: toHalf(f.y + dy) } : f)),
      tiles: plan.tiles.map((t, i) => (tiles.has(i) ? { ...t, deck: to, x: toHalf(t.x + dx), y: toHalf(t.y + dy) } : t)),
    },
    group: { ...group, squares: moving.map((cell) => shifted(cell, dx, dy)) },
  };
}

/**
 * Where cells can go on a deck without landing on a painted cell or a tile:
 * where they are, or the nearest offset by whole squares, in rings outward as
 * far as a deck of an ordinary ship runs, and failing that just past the
 * deck's right-hand edge, where there is always room.
 */
function clearOffset(plan: FloorPlan, to: number, moving: readonly Cell[]): [number, number] {
  const target = plan.decks[to]!;
  const taken = tiledSquares(plan, to);
  for (const key of Object.keys(target.cells)) taken.add(key);
  const fits = (dx: number, dy: number) => moving.every((cell) => isClear(taken, shifted(cell, dx, dy)));

  // Rings of whole squares outward, nearest first in each, as far as a deck
  // of an ordinary ship runs. Failing that, just past the deck's right-hand
  // edge, where there is always room.
  let offset: [number, number] | undefined;
  for (let r = 0; r <= SEARCH_SQUARES && offset === undefined; r++) {
    const ring: [number, number][] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) ring.push([dx, dy]);
    }
    ring.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
    offset = ring.find(([dx, dy]) => fits(dx, dy));
  }
  if (offset === undefined) {
    let deckRight = -Infinity;
    for (const key of taken) deckRight = Math.max(deckRight, parseCell(key)[0]);
    let roomLeft = Infinity;
    for (const [x] of moving) roomLeft = Math.min(roomLeft, x);
    offset = [Number.isFinite(deckRight) ? Math.ceil(deckRight + CELL - roomLeft) : 0, 0];
  }
  return offset;
}

/** Note what each component is now, so a later change to the design shows up. FP 9.1. */
export function remember(plan: FloorPlan, components: readonly { key: string; label: string; tons: number }[]): FloorPlan {
  const remembered: Record<string, Remembered> = {};
  for (const c of components) remembered[c.key] = { label: c.label, tons: c.tons };
  return { ...plan, remembered };
}

/** Every cell and part of a cell of the plan, with its deck, its corner, its owner and how much of a square it is. */
export function* allSquares(plan: FloorPlan): Generator<{ deck: number; x: number; y: number; owner: Owner; area: number }> {
  for (const [deck, d] of plan.decks.entries()) {
    for (const [key, owner] of Object.entries(d.cells)) {
      const cell = parseCell(key);
      yield { deck, x: cell[0], y: cell[1], owner, area: squaresIn([cell]) };
    }
  }
}

const ROTATIONS: readonly number[] = [0, 90, 180, 270];

/** What was chosen for the outside, less anything that makes no sense. */
function readExterior(raw: unknown): { exterior?: Exterior } {
  if (typeof raw !== "object" || raw === null) return {};
  const it = raw as Record<string, unknown>;
  const colour = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  const { wings, nose } = it;
  const exterior: Exterior = {
    ...((HULL_STYLES as readonly unknown[]).includes(it["style"]) ? { style: it["style"] as HullStyle } : {}),
    ...(typeof wings === "number" && Number.isFinite(wings) ? { wings: Math.max(-STEEPEST_WING, Math.min(STEEPEST_WING, wings)) } : {}),
    ...(typeof nose === "number" && Number.isFinite(nose) ? { nose: Math.max(0, Math.min(LONGEST_NOSE, nose)) } : {}),
    ...(it["split"] === true ? { split: true } : {}),
    ...(it["lopsided"] === true ? { lopsided: true } : {}),
    ...(colour(it["hull"]) ? { hull: it["hull"] } : {}),
    ...(colour(it["stripe"]) ? { stripe: it["stripe"] } : {}),
  };
  return Object.keys(exterior).length === 0 ? {} : { exterior };
}

/**
 * Read a plan back from a saved ship. Whatever cannot be read is dropped
 * rather than refused, so a damaged plan loses its damaged part and keeps the
 * rest. Nothing that is not a plan at all comes back as one.
 */
export function readPlan(raw: unknown): FloorPlan | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const value = unpacked(raw as Record<string, unknown>) as Partial<Record<keyof FloorPlan, unknown>>;
  if (!Array.isArray(value.decks)) return undefined;
  // A version 1 plan's cells were whole squares; each becomes four.
  const whole = value.version !== PLAN_VERSION;
  const decks: Deck[] = [];
  for (const d of value.decks as unknown[]) {
    if (typeof d !== "object" || d === null) continue;
    const deck = d as { name?: unknown; cells?: unknown; whole?: unknown };
    let cells: Record<string, Owner> = {};
    // One that was packed was checked as it was unpacked.
    if (deck.whole === true) cells = deck.cells as Record<string, Owner>;
    else if (typeof deck.cells === "object" && deck.cells !== null) {
      for (const [key, owner] of Object.entries(deck.cells as Record<string, unknown>)) {
        if (!/^-?\d+(\.5)?,-?\d+(\.5)?(,(nw|ne|sw|se)[ftFT]?)?$/.test(key) || typeof owner !== "string" || owner === "") continue;
        const cell = parseCell(key);
        if (whole) for (const [cx, cy] of area(cell[0], cell[1], 1, 1)) cells[cellKey(cx, cy)] = owner;
        else if (cell[2] === undefined) cells[key] = owner;
        // Laid, so a cell never comes back as more than two halves, or as both halves and a whole.
        else lay(cells, cell, owner);
      }
    }
    decks.push({ name: typeof deck.name === "string" ? deck.name : `Deck ${decks.length + 1}`, cells });
  }
  if (decks.length === 0) return undefined;
  const fixtures: Fixture[] = [];
  for (const f of Array.isArray(value.fixtures) ? (value.fixtures as unknown[]) : []) {
    if (typeof f !== "object" || f === null) continue;
    const it = f as Record<string, unknown>;
    if (typeof it["deck"] !== "number" || typeof it["x"] !== "number" || typeof it["y"] !== "number") continue;
    if (it["deck"] < 0 || it["deck"] >= decks.length) continue;
    const half = { deck: it["deck"], x: toHalf(it["x"]), y: toHalf(it["y"]) };
    if ((it["kind"] === "door" || it["kind"] === "iris" || it["kind"] === "open" || it["kind"] === "wall") && (it["edge"] === "n" || it["edge"] === "w" || SLOPES.includes(it["edge"] as Slope))) {
      const edge = it["edge"] as Edge;
      // Two to one, a slant only comes back to a corner every whole square.
      const long = typeof it["length"] !== "number" ? 1 : edge.length === 2 ? Math.max(1, Math.round(it["length"])) : Math.max(CELL, toHalf(it["length"]));
      const length = long === 1 ? undefined : long;
      fixtures.push({ kind: it["kind"], edge, ...half, ...(length === undefined ? {} : { length }) });
      continue;
    }
    const kind = it["kind"];
    if (kind !== "symbol" && !(ACCESS_KINDS as readonly unknown[]).includes(kind)) continue;
    const rotation = ROTATIONS.includes(it["rotation"] as number) ? (it["rotation"] as Rotation) : 0;
    const symbol = typeof it["symbol"] === "string" ? it["symbol"] : undefined;
    if (kind === "symbol" && symbol === undefined) continue;
    fixtures.push({
      kind: kind as SquareFixture["kind"],
      rotation,
      ...half,
      ...(it["flip"] === true ? { flip: true } : {}),
      ...(symbol === undefined ? {} : { symbol }),
    });
  }
  const tiles: PlacedTile[] = [];
  for (const t of Array.isArray(value.tiles) ? (value.tiles as unknown[]) : []) {
    if (typeof t !== "object" || t === null) continue;
    const it = t as Record<string, unknown>;
    const pair = (v: unknown) =>
      Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n > 0) ? (v as [number, number]) : undefined;
    const squares = pair(it["squares"]);
    const pixels = pair(it["pixels"]);
    if (typeof it["tile"] !== "string" || squares === undefined || pixels === undefined) continue;
    if (typeof it["deck"] !== "number" || it["deck"] < 0 || it["deck"] >= decks.length) continue;
    if (typeof it["x"] !== "number" || typeof it["y"] !== "number") continue;
    tiles.push({
      deck: it["deck"],
      x: toHalf(it["x"]),
      y: toHalf(it["y"]),
      rotation: ROTATIONS.includes(it["rotation"] as number) ? (it["rotation"] as Rotation) : 0,
      ...(it["flip"] === true ? { flip: true } : {}),
      tile: it["tile"],
      squares,
      pixels,
      code: typeof it["code"] === "string" ? it["code"] : it["tile"],
    });
  }
  const remembered: Record<string, Remembered> = {};
  if (typeof value.remembered === "object" && value.remembered !== null) {
    for (const [key, r] of Object.entries(value.remembered as Record<string, unknown>)) {
      if (typeof r !== "object" || r === null) continue;
      const it = r as { label?: unknown; tons?: unknown };
      if (typeof it.label === "string" && typeof it.tons === "number") remembered[key] = { label: it.label, tons: it.tons };
    }
  }
  return { version: PLAN_VERSION, decks, fixtures, tiles, remembered, ...(value.firstDeck === "bottom" ? { firstDeck: "bottom" as const } : {}), ...readExterior(value.exterior) };
}
