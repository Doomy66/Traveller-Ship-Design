/**
 * Shapes on a deck: rooms, the walls round them, where a label goes. Pure
 * functions of a deck's squares, shared by `check` and the drawing.
 */

import type { Cell, Deck, Owner, SideName, Slant, Stretch } from "./plan";
import { CELL, cellKey, keyOf, middleOfCell, otherHalf, parseCell, pieceOn, sidesOfCell, slantOf, squaresIn, toHalf } from "./plan";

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

function findRegions(deck: Deck): Region[] {
  const seen = new Set<string>();
  const out: Region[] = [];
  for (const [start, owner] of Object.entries(deck.cells)) {
    if (seen.has(start)) continue;
    seen.add(start);
    const squares: Cell[] = [];
    const queue: Cell[] = [parseCell(start)];
    while (queue.length > 0) {
      const square = queue.pop()!;
      squares.push(square);
      const [x, y, half] = square;
      for (const [side, part] of sidesOfCell(half)) {
        const next = across(deck, x, y, side, part);
        if (next === undefined) continue;
        const key = keyOf(next);
        if (seen.has(key) || deck.cells[key] !== owner) continue;
        seen.add(key);
        queue.push(next);
      }
    }
    out.push({ owner, squares });
  }
  return out;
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
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const deck of decks) {
    for (const key of Object.keys(deck.cells)) {
      const [x, y] = parseCell(key);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return minX === Infinity ? undefined : { minX, minY, maxX, maxY };
}
