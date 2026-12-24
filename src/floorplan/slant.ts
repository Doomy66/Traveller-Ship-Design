/**
 * Slanted walls and rooms: cutting along a line, drawing on the slant,
 * and turning a stepped edge into a straight one. FloorPlanSpec 10.12.
 *
 * Every slanted line goes one across for one down, two for one or one for two,
 * from corner to corner of half-square cells, so what is on each side of it is
 * still measured exactly. FP 4.2.3.
 */

import type { Region } from "./geometry";
import { regions } from "./geometry";
import type { Cell, Corner, Deck, EdgeFixture, FloorPlan, Half, Owner, SideName, Slant, Slope, Stretch } from "./plan";
import { besideStretch, CELL, cellKey, cellOf, edgesOf, HALVES, isPartOf, keyOf, lay, middleOfCell, otherHalf, parseCell, partsOf, pieceAt, pieceOn, removeGroup, replaceDeck, slantEnds, slantOf, slopeOf, squaresIn, toHalf } from "./plan";
import { pieceSize } from "./edit";

type Point = readonly [number, number];

/** A slanted line, as the box it runs corner to corner of. */
export interface SlantLine {
  readonly x: number;
  readonly y: number;
  readonly wide: number;
  readonly high: number;
  readonly edge: Slope;
}

/** The way each slope goes for each step of it, from its left end, and how long that is along the page or down it. */
const WAYS: Readonly<Record<Slope, Point>> = { d: [0.5, 0.5], u: [0.5, -0.5], df: [1, 0.5], uf: [1, -0.5], dt: [0.5, 1], ut: [0.5, -1] };

/** How far a point is below a slope through the page's corner, or to the right of one that is steeper than 45 degrees. The same all along the slope. */
function offset(edge: Slope, x: number, y: number): number {
  const [wx, wy] = WAYS[edge];
  return edge.endsWith("t") ? x - (y * wx) / wy : y - (x * wy) / wx;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** How a slope a given way off crosses a cell, if it does. */
function crossing(edge: Slope, off: number, x: number, y: number): Slant | undefined {
  for (const slant of edge.length === 1 ? [edge as Slant] : ([`${edge}1`, `${edge}2`] as Slant[])) {
    const [[ax, ay]] = slantEnds(x, y, slant);
    if (near(offset(edge, ax, ay), off)) return slant;
  }
  return undefined;
}

/** One side of a line: the side below it, or to its right for a steep one, or the other. */
interface Bound {
  readonly edge: Slope;
  readonly off: number;
  readonly beyond: boolean;
}

/** The cells of a box, and the parts of them, that are on the right side of every line. */
function within(bounds: readonly Bound[], [x0, y0, x1, y1]: readonly [number, number, number, number]): Cell[] {
  const out: Cell[] = [];
  for (let y = toHalf(y0); y < y1 - 1e-9; y += CELL) {
    next: for (let x = toHalf(x0); x < x1 - 1e-9; x += CELL) {
      let half: Half | undefined;
      for (const { edge, off, beyond } of bounds) {
        const slant = crossing(edge, off, x, y);
        if (slant !== undefined) {
          const [above, below] = partsOf(slant);
          // Below, or to the right: which part that is depends on how a steep one leans.
          const right = edge.endsWith("t") && edge[0] === "d" ? above : below;
          half = beyond ? right : right === above ? below : above;
        } else if (offset(edge, x + CELL / 2, y + CELL / 2) > off !== beyond) continue next;
      }
      out.push(half === undefined ? [toHalf(x), toHalf(y)] : [toHalf(x), toHalf(y), half]);
    }
  }
  return out;
}

/** The slope nearest the way a drag goes: at 45 degrees, or two to one, flat or steep. */
function slopeNear(dx: number, dy: number): Slope {
  const angle = Math.atan2(Math.abs(dy), Math.abs(dx));
  const lie = angle < (Math.atan(0.5) + Math.PI / 4) / 2 ? "f" : angle > (Math.atan(2) + Math.PI / 4) / 2 ? "t" : "";
  return `${dx >= 0 === dy >= 0 ? "d" : "u"}${lie}`;
}

/** The line a drag draws: from the half square nearest where it began, along whichever slope is nearest the way it went. */
export function lineOf(from: Point, to: Point): SlantLine | undefined {
  const [x, y] = [toHalf(from[0]), toHalf(from[1])];
  const [dx, dy] = [to[0] - x, to[1] - y];
  const edge = slopeNear(dx, dy);
  const [wx, wy] = WAYS[edge].map(Math.abs) as [number, number];
  const steps = Math.round((Math.abs(dx) * wx + Math.abs(dy) * wy) / (wx * wx + wy * wy));
  if (steps < 1) return undefined;
  const [wide, high] = [steps * wx, steps * wy];
  return { x: toHalf(dx >= 0 ? x : x - wide), y: toHalf(dy >= 0 ? y : y - high), wide, high, edge };
}

/** A line as a stretch of wall. */
const asWall = ({ x, y, wide, high, edge }: SlantLine) => ({ x, y, edge, length: Math.max(wide, high) });

/** The two sides of a line, by the corners of its box: the upper first. */
export const sidesOf = (line: SlantLine): readonly [Corner, Corner] => (line.edge[0] === "d" ? ["ne", "sw"] : ["nw", "se"]);

/** The triangle between a line and the corner of its box on one side. */
export function triangleOn(line: SlantLine, corner: Corner): Cell[] {
  const [x, y] = [line.x, line.edge[0] === "u" ? line.y + line.high : line.y];
  const beyond = line.edge.endsWith("t") ? corner[1] === "e" : corner[0] === "s";
  return within([{ edge: line.edge, off: offset(line.edge, x, y), beyond }], [line.x, line.y, line.x + line.wide, line.y + line.high]);
}

/**
 * The side of a line that comes off: of the rooms it goes through, the side
 * with less of them, which for a room's corner is the corner and along the
 * hull is the outside. FP 10.12.1.
 */
export function sideToCut(deck: Deck, line: SlantLine): Corner {
  const [upper, lower] = sidesOf(line);
  const on = new Set<string>();
  for (const key of edgesOf(asWall(line))) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    for (const piece of piecesUnder(deck, [[x, y]])) on.add(keyOf(piece));
  }
  const off = offset(line.edge, line.x, line.edge[0] === "u" ? line.y + line.high : line.y);
  let [beyond, short] = [0, 0];
  for (const region of regions(deck)) {
    // A line that goes through nothing at all has the whole deck to one side of it.
    if (on.size > 0 && !region.squares.some((c) => on.has(keyOf(c)))) continue;
    for (const cell of region.squares) {
      const by = offset(line.edge, ...middleOfCell(cell)) - off;
      if (by > 1e-9) beyond += squaresIn([cell]);
      else if (by < -1e-9) short += squaresIn([cell]);
    }
  }
  // Beyond is below, but of a steep line running down to the right it is the upper side.
  const [above, below] = line.edge === "dt" ? [beyond, short] : [short, beyond];
  return above <= below ? upper : lower;
}

/** Whose the piece cut off becomes, left to itself: the room next to it, or nobody's where there is only space. */
export function besideCut(deck: Deck, line: SlantLine, corner: Corner): Owner | undefined {
  const own = new Set(piecesUnder(deck, triangleOn(line, corner)).map((c) => deck.cells[keyOf(c)]));
  const count = new Map<Owner | undefined, number>();
  const look = (x: number, y: number, side: SideName) => {
    const piece = pieceOn(deck.cells, toHalf(x), toHalf(y), side);
    const owner = piece === undefined ? undefined : deck.cells[keyOf(piece)];
    if (owner === undefined || !own.has(owner)) count.set(owner, (count.get(owner) ?? 0) + 1);
  };
  for (let s = 0; s < line.wide - 1e-9; s += CELL) look(line.x + s, corner[0] === "n" ? line.y - CELL : line.y + line.high, corner[0] === "n" ? "s" : "n");
  for (let s = 0; s < line.high - 1e-9; s += CELL) look(corner[1] === "w" ? line.x - CELL : line.x + line.wide, line.y + s, corner[1] === "w" ? "e" : "w");
  const space = count.get(undefined) ?? 0;
  const [most] = [...count].filter(([owner]) => owner !== undefined).sort((a, b) => b[1] - a[1]);
  return most !== undefined && most[1] > space ? most[0] : undefined;
}

/** What stays of cells already cut on another slope, where the new line cuts them deeper: the new line has the cell then. */
function leftOver(deck: Deck, cells: readonly Cell[]): [Cell, Owner][] {
  return cells.flatMap(([x, y, half]): [Cell, Owner][] => {
    if (half === undefined) return [];
    const stays = otherHalf(half);
    const had = HALVES.find((h) => h !== stays && h !== half && deck.cells[cellKey(x, y, h)] !== undefined && isPartOf(stays, h));
    return had === undefined ? [] : [[[x, y, stays], deck.cells[cellKey(x, y, had)]!]];
  });
}

/** How much floor cutting some cells away takes, in squares. */
export const takenOff = (deck: Deck, cells: readonly Cell[]): number => squaresIn(piecesUnder(deck, cells)) - squaresIn(leftOver(deck, cells).map(([cell]) => cell));

/** What is painted of some cells: a cell, a part of it, or its two parts. */
export function piecesUnder(deck: Deck, cells: readonly Cell[]): Cell[] {
  return cells.flatMap(([x, y, half]): Cell[] => {
    if (deck.cells[cellKey(x, y)] !== undefined) return [half === undefined ? [x, y] : [x, y, half]];
    // A cell cut another way cannot be cut this way too, so what is in it goes whole, unless it is all on the side that stays. FP 4.2.3.
    return HALVES.filter((h) => deck.cells[cellKey(x, y, h)] !== undefined && (half === undefined || !isPartOf(h, otherHalf(half)))).map((h): Cell => [x, y, h]);
  });
}

/** Take a piece off whatever is painted there, or give it to someone, and with it any door or fitting left standing on nothing. */
export function cutOff(plan: FloorPlan, deck: number, cells: readonly Cell[], owner: Owner | undefined): FloorPlan {
  const target = plan.decks[deck];
  if (target === undefined) return plan;
  const under = piecesUnder(target, cells);
  if (under.length === 0) return plan;
  const next = { ...target.cells };
  for (const cell of under) lay(next, cell, owner);
  if (owner === undefined) for (const [cell, was] of leftOver(target, cells)) lay(next, cell, was);
  return withoutStranded(plan, replaceDeck(plan, deck, { ...target, cells: next }), deck);
}

/** Without the doors and fittings that had floor before a change and have none after it. */
function withoutStranded(before: FloorPlan, after: FloorPlan, deck: number): FloorPlan {
  const [was, now] = [before.decks[deck]!, after.decks[deck]!];
  const floored = (d: Deck, i: number): boolean => {
    const f = after.fixtures[i]!;
    if (!("edge" in f)) {
      const [w, h] = pieceSize(f);
      return pieceAt(d.cells, f.x + w / 2, f.y + h / 2) !== undefined;
    }
    return edgesOf(f).some((key) => {
      const [x, y, how] = key.split(",") as [string, string, Stretch];
      return besideStretch(d.cells, Number(x), Number(y), how).some((piece) => piece !== undefined);
    });
  };
  const gone = after.fixtures.flatMap((f, i) => (f.deck === deck && floored(was, i) && !floored(now, i) ? [i] : []));
  return gone.length === 0 ? after : removeGroup(after, deck, { squares: [], fixtures: gone, tiles: [] });
}

// ---------------------------------------------------------- drawing on the slant

/** What a drag draws on the slant: its cells, and how long and wide it is. */
export interface Slanted {
  readonly cells: readonly Cell[];
  readonly wide: number;
  readonly long: number;
  /** A corridor's width, with its ends cut to the page rather than square to it. */
  readonly band: boolean;
}

/** The ways Slant can draw: at 45 degrees, or a slope of two to one, flat or steep. */
export type Tilt = "45" | "27" | "63";
export const TILTS: readonly Tilt[] = ["45", "27", "63"];
/** The slopes of a room's two pairs of sides at each, square to one another. */
const PAIRS: Readonly<Record<Tilt, readonly [Slope, Slope]>> = { 45: ["d", "u"], 27: ["df", "ut"], 63: ["dt", "uf"] };

/** How far apart a corridor's two sides are along the page or down it, which makes it 1.06 squares wide at 45 degrees and 1.12 otherwise. */
const bandOf = (edge: Slope) => (edge.length === 1 ? 1.5 : 1.25);

/**
 * A room or a corridor on the slant, from where a drag began to where it is.
 * Dragged corner to corner it is a box turned to the slope. Dragged along
 * either slope it is a corridor about a square wide, whose two ends lie along
 * the page's grid, each whichever way it meets more of what is there. FP 10.12.2.
 */
export function slanted(deck: Deck, from: Point, to: Point, tilt: Tilt = "45"): Slanted {
  const [a, b] = [from, to].map(([x, y]): Point => [toHalf(x), toHalf(y)]) as [Point, Point];
  const pair = PAIRS[tilt];
  /** How many steps along each slope the drag goes. */
  const [k, m] = pair.map((edge) => {
    const [wx, wy] = WAYS[edge];
    return ((b[0] - a[0]) * wx + (b[1] - a[1]) * wy) / (wx * wx + wy * wy);
  }) as [number, number];
  const step = Math.hypot(...WAYS[pair[0]]);
  if (Math.min(Math.abs(k), Math.abs(m)) * step >= 1.4) {
    const [across, down] = [Math.round(k), Math.round(m)];
    const [p, q] = [WAYS[pair[0]], WAYS[pair[1]]];
    const far = [a[0] + p[0] * across + q[0] * down, a[1] + p[1] * across + q[1] * down] as const;
    const corners = [a, far, [a[0] + p[0] * across, a[1] + p[1] * across], [a[0] + q[0] * down, a[1] + q[1] * down]] as const;
    const between = (edge: Slope): Bound[] => {
      const [low, high] = [offset(edge, ...a), offset(edge, ...far)].sort((s, t) => s - t) as [number, number];
      return [{ edge, off: low, beyond: true }, { edge, off: high, beyond: false }];
    };
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    const cells = within([...between(pair[0]), ...between(pair[1])], [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    const sides = [Math.abs(across) * step, Math.abs(down) * step];
    return { cells, wide: Math.min(...sides), long: Math.max(...sides), band: false };
  }
  const edge = Math.abs(k) >= Math.abs(m) ? pair[0] : pair[1];
  const steep = edge.endsWith("t");
  const [wx, wy] = WAYS[edge];
  const grain = edge.length === 1 ? CELL : CELL / 2;
  const band = bandOf(edge);
  const low = Math.round((offset(edge, ...from) - band / 2) / grain) * grain;
  const strip: Bound[] = [{ edge, off: low, beyond: true }, { edge, off: low + band, beyond: false }];
  const steps = Math.max(1, Math.abs(k), Math.abs(m)) * Math.sign((edge === pair[0] ? k : m) || 1);
  // The middle of the band at its two ends, the left one first.
  const middle = low + band / 2;
  const onto = (x: number, y: number): Point => (steep ? [middle + (y * wx) / wy, y] : [x, middle + (x * wy) / wx]);
  const ends = [onto(...a), onto(a[0] + wx * steps, a[1] + wy * steps)].sort((s, t) => s[0] - t[0]).map(([x, y]): Point => [toHalf(x), toHalf(y)]) as [Point, Point];
  const down = wy > 0 ? 1 : -1;
  const box = [ends[0][0] - 3, Math.min(ends[0][1], ends[1][1]) - 3, ends[1][0] + 3, Math.max(ends[0][1], ends[1][1]) + 3] as const;
  const strips = within(strip, box);
  /** Whether a cell is past one end, by the line down the page through it or the line across. */
  const past = ([ex, ey]: Point, sign: 1 | -1) => ({
    x: ([x]: Cell) => (sign < 0 ? x < ex : x >= ex),
    y: ([, y]: Cell) => (sign * down < 0 ? y < ey : y >= ey),
  });
  const chosen = ([ex, ey]: Point, sign: 1 | -1) => {
    const over = past([ex, ey], sign);
    const touching = (beyond: (c: Cell) => boolean, axis: 0 | 1, at: number, way: number) =>
      piecesUnder(deck, strips.filter((c) => beyond(c) && near(c[axis], way > 0 ? at : at - CELL))).length;
    const [byX, byY] = [touching(over.x, 0, ex, sign), touching(over.y, 1, ey, sign * down)];
    // With nothing to meet, whichever is more nearly square to it.
    return byX > byY || (byX === byY && edge.endsWith("f")) ? over.x : over.y;
  };
  const [left, right] = [chosen(ends[0], -1), chosen(ends[1], 1)];
  const cells = strips.filter((c) => !left(c) && !right(c));
  return { cells, wide: (band * Math.max(Math.abs(wx), Math.abs(wy))) / Math.hypot(wx, wy), long: Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]), band: true };
}

// ------------------------------------------------------------- doors in slants

/** One cell of a slanted wall, and how far something is from it. */
export interface NearSlant {
  readonly x: number;
  readonly y: number;
  readonly slant: Slant;
  readonly distance: number;
}

/** How far a point is from where a slant crosses a cell. */
export function distanceTo(x: number, y: number, slant: Slant, px: number, py: number): number {
  const [[ax, ay], [bx, by]] = slantEnds(x, y, slant);
  const [wx, wy] = [bx - ax, by - ay];
  const s = Math.max(0, Math.min(1, ((px - ax) * wx + (py - ay) * wy) / (wx * wx + wy * wy)));
  return Math.hypot(px - ax - s * wx, py - ay - s * wy);
}

/** The slanted wall nearest a point, if there is one within reach of it. */
export function slantNear(deck: Deck, px: number, py: number, reach: number): NearSlant | undefined {
  let best: NearSlant | undefined;
  for (let y = cellOf(py - reach); y <= py + reach; y += CELL) {
    for (let x = cellOf(px - reach); x <= px + reach; x += CELL) {
      const slant = slantIn(deck, x, y);
      if (slant === undefined) continue;
      const distance = distanceTo(x, y, slant, px, py);
      if (distance <= reach && (best === undefined || distance < best.distance)) best = { x: toHalf(x), y: toHalf(y), slant, distance };
    }
  }
  return best;
}

/** How a cell is cut, if it is. */
export function slantIn(deck: Deck, x: number, y: number): Slant | undefined {
  const half = HALVES.find((h) => deck.cells[cellKey(toHalf(x), toHalf(y), h)] !== undefined);
  return half === undefined ? undefined : slantOf(half);
}

/**
 * The stretch of a slanted wall a door takes, from where a drag along it
 * began to where it is: a square of it for a click, or as much of one as the
 * wall has. Both are measured across the page, or down it for a steep wall.
 * FP 7.1.6.
 */
export function slantSpan(deck: Deck, at: Pick<NearSlant, "x" | "y" | "slant">, start: number, end: number, square: boolean): Pick<EdgeFixture, "x" | "y" | "edge" | "length"> {
  const edge = slopeOf(at.slant);
  const steep = edge.endsWith("t");
  // It is taken in whole steps: a cell at 45 degrees, and otherwise the two cells it takes to come back to a corner.
  const step = edge.length === 1 ? CELL : 1;
  const [[ax, ay]] = slantEnds(at.x, at.y, at.slant);
  const off = offset(edge, ax, ay);
  const origin = (steep ? at.y : at.x) - (at.slant.endsWith("2") ? CELL : 0);
  const wall = (from: number): Pick<EdgeFixture, "x" | "y" | "edge" | "length"> => spanFrom(edge, off, from, step);
  const stands = (from: number) => edgesOf(wall(from)).every((key) => {
    const [x, y, how] = key.split(",");
    return slantIn(deck, Number(x), Number(y)) === how;
  });
  let [low, high] = [origin, origin + step];
  while (stands(low - step)) low -= step;
  while (stands(high)) high += step;
  const stepOf = (v: number) => origin + Math.floor((v - origin) / step) * step;
  let [from, to] = [stepOf(Math.min(start, end)), stepOf(Math.max(start, end)) + step];
  if (square || stepOf(start) === stepOf(end)) {
    from = Math.max(low, Math.min(origin + Math.round((start - 0.5 - origin) / step) * step, high - 1));
    to = from + 1;
  }
  from = Math.min(high - step, Math.max(low, from));
  to = Math.max(from + step, Math.min(high, to));
  return spanFrom(edge, off, from, toHalf(to - from));
}

/** So much of a slope, from a place across the page, or down it for a steep one. */
function spanFrom(edge: Slope, off: number, from: number, length: number): Pick<EdgeFixture, "x" | "y" | "edge" | "length"> {
  const [wx, wy] = WAYS[edge];
  const lean = edge.endsWith("t") ? wx / wy : wy / wx;
  const over = toHalf(off + Math.min(from * lean, (from + length) * lean));
  return { ...(edge.endsWith("t") ? { x: over, y: toHalf(from) } : { x: toHalf(from), y: over }), edge, length };
}

// ---------------------------------------------------------------- straightening

interface Turn {
  readonly x: number;
  readonly y: number;
  /** The way from the corner to the one cell of the four round it that differs from the others. */
  readonly sx: number;
  readonly sy: number;
  /** Whether that cell is the only one in the shape, so the corner stands out, or the only one out of it. */
  readonly out: boolean;
}

interface Step extends Turn {
  /** How far along the page its steps go, and how far down it. */
  readonly wide: number;
  readonly high: number;
}

/** The steps taken for a slope's rather than a part of the ship's shape, wide and high: at 45 degrees first, then two to one. */
const STEPS: readonly (readonly [number, number])[] = [[3, 3], [2, 2], [1, 1], [4, 2], [2, 4], [2, 1], [1, 2]];

/**
 * The corners of a shape that are steps of a slope, and how big the steps
 * are: in and out by turns, all as far apart, three of them or more at 45
 * degrees and four or more two to one.
 */
function steps(inside: (x: number, y: number) => boolean, cells: readonly Cell[]): Map<string, Step> {
  const corners = new Map<string, Turn>();
  /** Where two parts of the shape only touch corner to corner, which is nobody's slope. */
  const pinches = new Set<string>();
  for (const [cx, cy] of cells) {
    for (const [x, y] of [[cx, cy], [cx + CELL, cy], [cx, cy + CELL], [cx + CELL, cy + CELL]].map(([a, b]) => [toHalf(a!), toHalf(b!)] as const)) {
      if (corners.has(cellKey(x, y))) continue;
      const round = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
      const has = round.map(([sx, sy]) => inside(toHalf(x + Math.min(sx, 0) * CELL), toHalf(y + Math.min(sy, 0) * CELL)));
      const many = has.filter(Boolean).length;
      if (many === 2 && has[0] === has[3]) pinches.add(cellKey(x, y));
      if (many !== 1 && many !== 3) continue;
      const [sx, sy] = round[has.indexOf(many === 1)]!;
      corners.set(cellKey(x, y), { x, y, sx, sy, out: many === 1 });
    }
  }
  /** The next corner along a side of the shape, one way or the other. */
  const next = (c: Turn, dx: number, dy: number): { to: Turn; long: number } | undefined => {
    for (let long = CELL; ; long += CELL) {
      const at = cellKey(toHalf(c.x + dx * long), toHalf(c.y + dy * long));
      const to = corners.get(at);
      if (to !== undefined) return { to, long };
      if (pinches.has(at) || long > cells.length) return undefined;
    }
  };
  // The sides of the shape from a corner run along the two edges of its odd cell.
  const ways = new Map([...corners].map(([key, c]) => [key, [next(c, c.sx, 0), next(c, 0, c.sy)] as const]));
  const found = new Map<string, Step>();
  for (const [wide, high] of STEPS) {
    const size = [wide, high] as const;
    const seen = new Set<string>();
    for (const key of corners.keys()) {
      if (seen.has(key) || found.has(key)) continue;
      const chain: string[] = [];
      const queue = [key];
      seen.add(key);
      while (queue.length > 0) {
        const here = queue.pop()!;
        chain.push(here);
        for (const [i, way] of ways.get(here)!.entries()) {
          const to = way === undefined ? "" : cellKey(way.to.x, way.to.y);
          if (way === undefined || way.long !== size[i] || way.to.out === corners.get(here)!.out || seen.has(to) || found.has(to)) continue;
          seen.add(to);
          queue.push(to);
        }
      }
      if (chain.length < (wide === high ? 3 : 4)) continue;
      // The slope has to end on straight sides long enough to take half a step from it.
      const fits = chain.every((k) => ways.get(k)!.every((way, i) => {
        if (way === undefined) return false;
        const other = found.get(cellKey(way.to.x, way.to.y));
        return way.long >= size[i]! / 2 + (other === undefined ? 0 : (i === 0 ? other.wide : other.high) / 2);
      }));
      if (fits) for (const k of chain) found.set(k, { ...corners.get(k)!, wide, high });
    }
  }
  return found;
}

/**
 * Turn the steps up a slope into one straight line, at 45 degrees or two to one: half of each step that
 * stands out comes off, and half of each that goes in is filled, so the floor
 * comes to the same. The steps are the ship's own edge, or with a room, that
 * room's, whose neighbours then give and take. One with a door in it is left
 * alone. FP 10.12.3.
 */
export function straighten(plan: FloorPlan, deck: number, room?: Region): FloorPlan {
  const target = plan.decks[deck];
  if (target === undefined) return plan;
  const cells = room?.squares ?? Object.keys(target.cells).map(parseCell);
  const shape = new Set(cells.map(([x, y]) => cellKey(x, y)));
  const doors = new Set(plan.fixtures.flatMap((f) => (f.deck === deck && "edge" in f ? edgesOf(f) : [])));
  const found = [...steps((x, y) => shape.has(cellKey(x, y)), cells).values()];
  /** The stretches of wall either side of a corner that its step is made of. */
  const legs = (c: Step) => [
    ...Array.from({ length: Math.round(c.wide / CELL) }, (_, i) => `${toHalf(c.sx > 0 ? c.x + i * CELL : c.x - (i + 1) * CELL)},${c.y},n`),
    ...Array.from({ length: Math.round(c.high / CELL) }, (_, i) => `${c.x},${toHalf(c.sy > 0 ? c.y + i * CELL : c.y - (i + 1) * CELL)},w`),
  ];
  const next = { ...target.cells };
  const gained = new Map<Owner, number>();
  const count = (owner: Owner | undefined, by: number) => owner !== undefined && gained.set(owner, (gained.get(owner) ?? 0) + by);
  const ownerAt = (x: number, y: number) => {
    const piece = pieceAt(target.cells, x, y);
    return piece === undefined ? undefined : target.cells[keyOf(piece)];
  };
  // What comes off goes first, so what is filled can go to whoever lost most.
  for (const c of found.sort((a, b) => Number(b.out) - Number(a.out))) {
    if (legs(c).some((key) => doors.has(key))) continue;
    const [wide, high] = [c.wide / 2, c.high / 2];
    const corner = `${c.sy > 0 ? "n" : "s"}${c.sx > 0 ? "w" : "e"}` as Corner;
    const line: SlantLine = {
      x: toHalf(c.sx > 0 ? c.x : c.x - wide),
      y: toHalf(c.sy > 0 ? c.y : c.y - high),
      wide,
      high,
      edge: `${corner === "nw" || corner === "se" ? "u" : "d"}${wide > high ? "f" : wide < high ? "t" : ""}`,
    };
    const q = CELL / 2;
    // The rooms over the two sides of the corner from its odd cell.
    const beside = [ownerAt(c.x + c.sx * q, c.y - c.sy * q), ownerAt(c.x - c.sx * q, c.y + c.sy * q)];
    const triangle = triangleOn(line, corner);
    // Of the rooms beside it, whichever has come off worse so far.
    const [least] = beside.filter((o) => o !== undefined).sort((a, b) => (gained.get(a) ?? 0) - (gained.get(b) ?? 0));
    const to = room === undefined ? (c.out ? undefined : least) : c.out ? least : room.owner;
    for (const cell of triangle) {
      const piece = pieceAt(target.cells, ...middleOfCell(cell));
      if (piece?.[2] !== undefined) continue;
      count(piece === undefined ? undefined : target.cells[keyOf(piece)], -squaresIn([cell]));
      count(to, squaresIn([cell]));
      lay(next, cell, to);
    }
  }
  const same = Object.keys(next).length === Object.keys(target.cells).length && Object.entries(next).every(([key, owner]) => target.cells[key] === owner);
  return same ? plan : withoutStranded(plan, replaceDeck(plan, deck, { ...target, cells: next }), deck);
}
