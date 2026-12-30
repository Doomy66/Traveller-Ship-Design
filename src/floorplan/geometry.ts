/**
 * Shapes on a deck: rooms, the walls round them, where a label goes. Pure
 * functions of a deck's squares, shared by `check` and the drawing.
 */

import type { Cell, Deck, Owner, SideName, Slant, Stretch } from "./plan";
import { baseKey, CELL, cellKey, keyOf, middleOfCell, otherHalf, parseCell, pieceOn, sidesOfCell, slantOf, squaresIn, toHalf } from "./plan";

export interface Region {
  readonly owner: Owner;
  readonly squares: readonly Cell[];
}

/** The way out over each side of a cell, and the side of the next cell it comes in by. */
const OVER: Readonly<Record<SideName, readonly [number, number, SideName]>> = { n: [0, -CELL, "s"], s: [0, CELL, "n"], w: [-CELL, 0, "e"], e: [CELL, 0, "w"] };

/** What is painted over half of a side of a cell. */
export function across(deck: Deck, x: number, y: number, side: SideName, part: 0 | 1): Cell | undefined {
  const [dx, dy, into] = OVER[side];
  return pieceOn(deck.cells, toHalf(x + dx), toHalf(y + dy), into, part);
}

/** Rooms already worked out. A deck is never changed, only replaced, so the deck itself is the key. */
const found = new WeakMap<Deck, readonly Region[]>();

/**
 * The deck's rooms: squares of one owner that touch edge to edge. A corner
 * touching is not enough, since nobody walks through a corner. FP 2.4.
 */
export function regions(deck: Deck): readonly Region[] {
  let rooms = found.get(deck);
  if (rooms === undefined) found.set(deck, (rooms = findRegions(deck)));
  return rooms;
}

/** Only the rooms of some owners, which on a big ship is far quicker than finding them all. */
export function regionsOf(deck: Deck, wanted: (owner: Owner) => boolean): readonly Region[] {
  return found.get(deck)?.filter((r) => wanted(r.owner)) ?? findRegions(deck, wanted);
}

/** Every cell of a deck and part of one, numbered from one in the order they are kept, and which is where. */
class Pieces {
  readonly owners: Owner[] = [""];
  readonly cells: Cell[] = [[0, 0]];
  private readonly wide: number;
  /** The piece in each cell, and the other one where a wall cuts it in two. */
  private readonly first: Int32Array;
  private readonly second = new Map<number, number>();
  private readonly spots: number[] = [0];

  constructor(deck: Deck) {
    const b = bounds([deck]) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    // A border of nothing, so there is always a next cell.
    this.wide = Math.round((b.maxX - b.minX) / CELL) + 3;
    this.first = new Int32Array(this.wide * (Math.round((b.maxY - b.minY) / CELL) + 3));
    for (const key in deck.cells) {
      const cell = parseCell(key);
      const at = (Math.round((cell[1] - b.minY) / CELL) + 1) * this.wide + Math.round((cell[0] - b.minX) / CELL) + 1;
      const n = this.owners.push(deck.cells[key]!) - 1;
      this.cells.push(cell);
      this.spots.push(at);
      if (this.first[at] === 0) this.first[at] = n;
      else this.second.set(at, n);
    }
  }
  /** The piece over half of a side of another, or 0. */
  over(n: number, side: SideName, part: 0 | 1): number {
    const at = this.spots[n]! + (side === "n" ? -this.wide : side === "s" ? this.wide : side === "w" ? -1 : 1);
    const next = this.first[at]!;
    if (next === 0 || this.cells[next]![2] === undefined) return next;
    const into = OVER[side][2];
    for (const other of [next, this.second.get(at) ?? 0]) if (other !== 0 && sidesOfCell(this.cells[other]![2]).some(([s, p]) => s === into && p === part)) return other;
    return 0;
  }
}

function findRegions(deck: Deck, wanted?: (owner: Owner) => boolean): Region[] {
  const pieces = new Pieces(deck);
  const { owners, cells } = pieces;
  const seen = new Uint8Array(owners.length);
  const out: Region[] = [];
  for (let start = 1; start < owners.length; start++) {
    const owner = owners[start]!;
    if (seen[start] === 1 || (wanted !== undefined && !wanted(owner))) continue;
    seen[start] = 1;
    const squares: Cell[] = [];
    const queue = [start];
    while (queue.length > 0) {
      const n = queue.pop()!;
      squares.push(cells[n]!);
      for (const [side, part] of sidesOfCell(cells[n]![2])) {
        const next = pieces.over(n, side, part);
        if (next === 0 || seen[next] === 1 || owners[next] !== owner) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    out.push({ owner, squares });
  }
  return out;
}

/** What there is on a deck in all: how much of each owner's, in squares, and in how many rooms, by its component. */
export interface DeckTally {
  readonly areas: ReadonlyMap<Owner, number>;
  readonly rooms: ReadonlyMap<string, number>;
}
const tallied = new WeakMap<Deck, DeckTally>();

/** The rooms counted, and not drawn round, so that a dreadnought's seventy decks can be counted while someone waits. */
export function tallyOf(deck: Deck): DeckTally {
  const known = tallied.get(deck);
  if (known !== undefined) return known;
  const areas = new Map<Owner, number>();
  const rooms = new Map<string, number>();
  const pieces = new Pieces(deck);
  const { owners, cells } = pieces;
  const group = Int32Array.from(owners, (_, i) => i);
  const find = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!;
    return i;
  };
  for (let n = 1; n < owners.length; n++) {
    const owner = owners[n]!;
    areas.set(owner, (areas.get(owner) ?? 0) + (cells[n]![2] === undefined ? CELL * CELL : squaresIn([cells[n]!])));
    if (cells[n]![2] === undefined) {
      // Nearly always one whole cell beside another, which only needs asking once.
      const [below, beside] = [pieces.over(n, "s", 0), pieces.over(n, "e", 0)];
      if (below !== 0 && owners[below] === owner) group[find(n)] = find(below);
      if (beside !== 0 && owners[beside] === owner) group[find(n)] = find(beside);
      if ((below === 0 || cells[below]![2] === undefined) && (beside === 0 || cells[beside]![2] === undefined)) continue;
    }
    for (const [side, part] of sidesOfCell(cells[n]![2])) {
      if (side !== "s" && side !== "e") continue;
      const next = pieces.over(n, side, part);
      if (next !== 0 && owners[next] === owner) group[find(n)] = find(next);
    }
  }
  for (let n = 1; n < owners.length; n++) if (find(n) === n) rooms.set(baseKey(owners[n]!), (rooms.get(baseKey(owners[n]!)) ?? 0) + 1);
  const made = { areas, rooms };
  tallied.set(deck, made);
  return made;
}

/** One side of one square, as the square and which side, or the slant across it. */
export interface Side {
  readonly x: number;
  readonly y: number;
  readonly side: SideName | Slant;
  /** Only half of the side, the left or upper or the other, where a wall two to one meets it in the middle. */
  readonly part?: 0 | 1;
}

/**
 * Every side where a square meets a square of another owner, or nothing. Each
 * such boundary is listed once, from the occupied square's point of view, or
 * from the north or west square where both are occupied. FP 8.2.
 */
export function walls(deck: Deck): Side[] {
  const out: Side[] = [];
  for (const [key, owner] of Object.entries(deck.cells)) {
    const [x, y, half] = parseCell(key);
    const sides = sidesOfCell(half);
    for (let i = 0; i < sides.length; i++) {
      const [side, part] = sides[i]!;
      // A side shared with another occupied square is drawn once, by the square to the north or west of it.
      const stands = (p: 0 | 1) => {
        const next = across(deck, x, y, side, p);
        return next === undefined || ((side === "s" || side === "e") && deck.cells[keyOf(next)] !== owner);
      };
      // Its two halves come one after the other, and are nearly always one wall or none.
      const both = part === 0 && sides[i + 1]?.[0] === side;
      const [first, second] = [stands(part), both && stands(1)];
      if (both) i++;
      if (first && second) out.push({ x, y, side });
      else if (first) out.push({ x, y, side, part });
      else if (second) out.push({ x, y, side, part: 1 });
    }
    // The slant is drawn once too, by the upper half where there are both.
    if (half !== undefined && (half[0] === "n" || deck.cells[cellKey(x, y, otherHalf(half))] === undefined)) out.push({ x, y, side: slantOf(half) });
  }
  return out;
}

/** A side in the stored form edge fixtures use: the north or west side of some square, or the slant across it. FP 7.1. */
export function storedEdge(side: Side): { x: number; y: number; edge: Stretch; part?: 0 | 1 } {
  const part = side.part === undefined ? {} : { part: side.part };
  switch (side.side) {
    case "n":
      return { x: side.x, y: side.y, edge: "n", ...part };
    case "w":
      return { x: side.x, y: side.y, edge: "w", ...part };
    case "s":
      return { x: side.x, y: toHalf(side.y + CELL), edge: "n", ...part };
    case "e":
      return { x: toHalf(side.x + CELL), y: side.y, edge: "w", ...part };
    default:
      return { x: side.x, y: side.y, edge: side.side };
  }
}

/**
 * Where a region's label goes: the square of the region nearest its middle,
 * so an L-shaped room is not labelled in the gap between its arms.
 */
export function labelSquare(region: Region): readonly [number, number] {
  const [cx, cy] = middleOf(region);
  let best = region.squares[0]!;
  let bestDistance = Infinity;
  for (const square of region.squares) {
    const [x, y] = middleOfCell(square);
    // Half a cell has no room for a label, so it only goes there when there is nothing else.
    const d = (x - cx) ** 2 + (y - cy) ** 2 + (square[2] === undefined ? 0 : 1e6);
    if (d < bestDistance) {
      best = square;
      bestDistance = d;
    }
  }
  return [best[0], best[1]];
}

/** The middle of a room's floor. */
export function middleOf(region: Pick<Region, "squares">): readonly [number, number] {
  const total = squaresIn(region.squares);
  let [sx, sy] = [0, 0];
  for (const cell of region.squares) {
    const [x, y] = middleOfCell(cell);
    const share = squaresIn([cell]) / total;
    sx += x * share;
    sy += y * share;
  }
  return [sx, sy];
}

/**
 * Where a room's label is centred: the middle of the room, on the half
 * square, so a label sits squarely in its room rather than in one cell of
 * it. Where the middle falls outside the room, as in an L, the middle of the
 * cell nearest it instead. FP 8.3.
 */
export function labelPoint(region: Region): readonly [number, number] {
  // Rounded first, so a middle a hair off a half square goes the way it always did.
  const [px, py] = middleOf(region).map((v) => toHalf(Math.round(v * 1e6) / 1e6)) as [number, number];
  const inside = new Set(region.squares.map(keyOf));
  // The point is a corner of four cells; it is in the room if any of them is.
  const corners = [
    [px - CELL, py - CELL],
    [px, py - CELL],
    [px - CELL, py],
    [px, py],
  ];
  if (corners.some(([x, y]) => inside.has(cellKey(toHalf(x!), toHalf(y!))))) return [px, py];
  const [x, y] = labelSquare(region);
  return [x + CELL / 2, y + CELL / 2];
}

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** The corners of the cells any of these decks use, or undefined if they are all empty. The far edge is a cell further on. */
export function bounds(decks: readonly Deck[]): Bounds | undefined {
  const each = decks.map(boundsOf).filter((b) => b !== undefined);
  if (each.length === 0) return undefined;
  return { minX: Math.min(...each.map((b) => b.minX)), minY: Math.min(...each.map((b) => b.minY)), maxX: Math.max(...each.map((b) => b.maxX)), maxY: Math.max(...each.map((b) => b.maxY)) };
}

const bounded = new WeakMap<Deck, Bounds | "none">();
function boundsOf(deck: Deck): Bounds | undefined {
  let b = bounded.get(deck);
  if (b === undefined) {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const key in deck.cells) {
      const [x, y] = parseCell(key);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    b = minX === Infinity ? "none" : { minX, minY, maxX, maxY };
    bounded.set(deck, b);
  }
  return b === "none" ? undefined : b;
}
