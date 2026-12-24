/**
 * Working on several things at once: a room with what is in it, copies,
 * turning and mirroring, and painting both sides of a ship together.
 * FloorPlanSpec section 10. Pure functions of a plan, as `plan.ts` is.
 */

import type { Region } from "./geometry";
import { regions } from "./geometry";
import type { Cell, Corner, Edge, EdgeFixture, Fixture, FloorPlan, Group, Half, Owner, PlacedTile, Rotation, SquareFixture } from "./plan";
import {
  baseKey,
  CELL,
  cellKey,
  CORRIDOR,
  edgeSize,
  edgesOf,
  sidesOfCell,
  SLANTS,
  slantOf,
  instanceOf,
  instanceOwner,
  isClear,
  isOverlayTile,
  keyOf,
  lay,
  lift,
  paint,
  parseCell,
  pieceAt,
  placeFixture,
  shifted,
  squaresUnder,
  tileFootprint,
  toHalf,
} from "./plan";
import { ACCESS_SYMBOLS, footprint, symbolById } from "./symbols";

/** Squares a lift, stairs or library piece covers as it is turned, wide and high. */
export function pieceSize(f: Pick<SquareFixture, "kind" | "symbol" | "rotation">): readonly [number, number] {
  const symbol = symbolById(f.symbol ?? (f.kind === "symbol" ? undefined : ACCESS_SYMBOLS[f.kind]));
  return symbol === undefined ? [1, 1] : footprint(symbol, f.rotation);
}

/** The room a point is in, if anything is painted there. */
export function regionAt(plan: FloorPlan, deck: number, x: number, y: number): Region | undefined {
  const d = plan.decks[deck];
  const piece = d === undefined ? undefined : pieceAt(d.cells, x, y);
  if (d === undefined || piece === undefined) return undefined;
  const key = keyOf(piece);
  return regions(d).find((r) => r.squares.some((c) => keyOf(c) === key));
}

/** Every stretch of wall there could be round cells or between them, in the form `edgesOf` gives. */
export function edgesRound(cells: readonly Cell[]): Set<string> {
  const out = new Set<string>();
  for (const [x, y, half] of cells) {
    for (const [side] of sidesOfCell(half)) {
      out.add(side === "n" ? `${x},${y},n` : side === "s" ? `${x},${toHalf(y + CELL)},n` : side === "w" ? `${x},${y},w` : `${toHalf(x + CELL)},${y},w`);
    }
    for (const slant of half === undefined ? SLANTS : [slantOf(half)]) out.add(`${x},${y},${slant}`);
  }
  return out;
}

/**
 * A room and what goes with it when it is picked up: the pieces standing in
 * it, the doors, valves, openings and walls on its edges or inside it, and
 * any geomorph tile that lies wholly within it. A corridor goes by itself,
 * since the doors along it belong to the rooms. FP 10.9.
 */
export function roomGroup(plan: FloorPlan, deck: number, region: Region): Group {
  if (region.owner === CORRIDOR) return { squares: region.squares, fixtures: [], tiles: [] };
  const inside = Object.fromEntries(region.squares.map((c) => [keyOf(c), region.owner]));
  const has = (x: number, y: number) => pieceAt(inside, x, y) !== undefined;
  const edges = edgesRound(region.squares);
  const fixtures: number[] = [];
  for (const [i, f] of plan.fixtures.entries()) {
    if (f.deck !== deck) continue;
    if ("edge" in f) {
      if (edgesOf(f).every((e) => edges.has(e))) fixtures.push(i);
      continue;
    }
    const [w, h] = pieceSize(f);
    if (has(f.x + w / 2, f.y + h / 2)) fixtures.push(i);
  }
  const tiles: number[] = [];
  for (const [i, t] of plan.tiles.entries()) {
    if (t.deck !== deck) continue;
    const [w, h] = tileFootprint(t);
    if (squaresUnder(t.x, t.y, w, h).every(([x, y]) => inside[cellKey(x, y)] !== undefined)) tiles.push(i);
  }
  return { squares: region.squares, fixtures, tiles };
}

/** The box round a group, in squares, or undefined if there is nothing in it. */
export function groupBox(plan: FloorPlan, group: Group): { x: number; y: number; w: number; h: number } | undefined {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x: number, y: number, w: number, h: number) => {
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + w), Math.max(y1, y + h)];
  };
  for (const [x, y] of group.squares) take(x, y, CELL, CELL);
  // Rooms set the box where there are any, so a turret's barrels do not push it off centre.
  if (group.squares.length === 0) {
    for (const i of group.fixtures) {
      const f = plan.fixtures[i];
      if (f === undefined) continue;
      if ("edge" in f) take(f.x, f.y, ...edgeSize(f));
      else take(f.x, f.y, ...pieceSize(f));
    }
    for (const i of group.tiles) {
      const t = plan.tiles[i];
      if (t !== undefined) take(t.x, t.y, ...tileFootprint(t));
    }
  }
  return x0 === Infinity ? undefined : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Where a rectangle of a size goes, given its top left corner. */
type Placer = (x: number, y: number, w: number, h: number) => [number, number];

/** What a quarter turn or a mirror does to positions, to rotations, and to which way an edge runs. */
interface Change {
  readonly at: Placer;
  readonly rotation: (r: Rotation) => Rotation;
  readonly mirrors: boolean;
  readonly turnsEdges: boolean;
  /** Where each corner of a cell goes, which says which part a part is afterwards. */
  readonly corner: Readonly<Record<Corner, Corner>>;
}

const TURNED: Change["corner"] = { nw: "ne", ne: "se", se: "sw", sw: "nw" };
const LEFT_RIGHT: Change["corner"] = { nw: "ne", ne: "nw", sw: "se", se: "sw" };
const TOP_BOTTOM: Change["corner"] = { nw: "sw", sw: "nw", ne: "se", se: "ne" };

/** A cell or half of one after a change. */
function changedCell([x, y, half]: Cell, how: Change): Cell {
  const at = shifted(how.at(x, y, CELL, CELL), 0, 0);
  return half === undefined ? at : [at[0], at[1], changedHalf(half, how.corner, how.turnsEdges)];
}

/** What lay flat stands tall after a quarter turn, and the other way about. */
const ONTO_END: Readonly<Record<string, string>> = { f: "t", t: "f", F: "T", T: "F" };
function changedHalf(half: Half, corners: Change["corner"], turns: boolean): Half {
  const lie = half.slice(2);
  return `${corners[half.slice(0, 2) as Corner]}${turns ? (ONTO_END[lie] ?? "") : lie}` as Half;
}

/** The line an edge fixture is on after a change: a slant leans the other way after a quarter turn and after a mirror alike. */
function changedEdge(edge: Edge, turns: boolean): Edge {
  if (edge === "n" || edge === "w") return turns ? (edge === "n" ? "w" : "n") : edge;
  const lie = edge.slice(1);
  return `${edge[0] === "d" ? "u" : "d"}${turns ? (ONTO_END[lie] ?? "") : lie}` as Edge;
}

const wrap = (r: number) => ((((r % 360) + 360) % 360) as Rotation);

function changed(f: Fixture, how: Change): Fixture {
  if ("edge" in f) {
    const [x, y] = how.at(f.x, f.y, ...edgeSize(f));
    const edge = changedEdge(f.edge, how.turnsEdges);
    return { ...f, x: toHalf(x), y: toHalf(y), edge } satisfies EdgeFixture;
  }
  const [w, h] = pieceSize(f);
  const [x, y] = how.at(f.x, f.y, w, h);
  return { ...f, x: toHalf(x), y: toHalf(y), rotation: how.rotation(f.rotation), ...mirrored(f.flip, how) };
}

function changedTile(t: PlacedTile, how: Change): PlacedTile {
  const [w, h] = tileFootprint(t);
  const [x, y] = how.at(t.x, t.y, w, h);
  return { ...t, x: toHalf(x), y: toHalf(y), rotation: how.rotation(t.rotation), ...mirrored(t.flip, how) };
}

const mirrored = (flip: boolean | undefined, how: Change) => (how.mirrors ? { flip: flip !== true } : {});

/**
 * Turn a group a quarter clockwise, or mirror it left to right, about the
 * middle of the box round it: its rooms, what stands in them, its doors and
 * its tiles together. The middle stays put to the half square, rounded so
 * that four turns or two flips put it all back. FP 7.1.2.
 */
export function turnGroup(plan: FloorPlan, deck: number, group: Group, how: "turn" | "flip"): { plan: FloorPlan; group: Group } {
  const box = groupBox(plan, group);
  const target = plan.decks[deck];
  if (box === undefined || target === undefined) return { plan, group };
  const { x: bx, y: by, w, h } = box;
  const towardsZero = (v: number) => Math.trunc(v / CELL) * CELL;
  const [sx, sy] = [towardsZero((w - h) / 2), towardsZero((h - w) / 2)];
  const change: Change =
    how === "turn"
      ? { at: (x, y, _, ph) => [bx + sx + h - (y - by) - ph, by + sy + (x - bx)], rotation: (r) => wrap(r + 90), mirrors: false, turnsEdges: true, corner: TURNED }
      : { at: (x, y, pw) => [bx + w - (x - bx) - pw, y], rotation: (r) => wrap(-r), mirrors: true, turnsEdges: false, corner: LEFT_RIGHT };
  const cells: Record<string, Owner> = { ...target.cells };
  const moving: [Cell, Owner][] = [];
  const squares: Cell[] = [];
  for (const cell of group.squares) {
    const to = changedCell(cell, change);
    squares.push(to);
    const owner = lift(cells, cell);
    if (owner !== undefined) moving.push([to, owner]);
  }
  for (const [cell, owner] of moving) lay(cells, cell, owner);
  const fixtures = new Set(group.fixtures);
  const tiles = new Set(group.tiles);
  return {
    plan: {
      ...plan,
      decks: plan.decks.map((d, i) => (i === deck ? { ...d, cells } : d)),
      fixtures: plan.fixtures.map((f, i) => (fixtures.has(i) ? changed(f, change) : f)),
      tiles: plan.tiles.map((t, i) => (tiles.has(i) ? changedTile(t, change) : t)),
    },
    group: { ...group, squares },
  };
}

// ---------------------------------------------------------------------- copies

/** Things copied from a deck, with their places from the corner of the box round them. */
export interface Clip {
  readonly w: number;
  readonly h: number;
  readonly cells: readonly { readonly cell: Cell; readonly owner: Owner }[];
  readonly fixtures: readonly Fixture[];
  readonly tiles: readonly PlacedTile[];
}

export function copyGroup(plan: FloorPlan, deck: number, group: Group): Clip | undefined {
  const box = groupBox(plan, group);
  if (box === undefined) return undefined;
  const cells = plan.decks[deck]?.cells ?? {};
  const off = <T extends { readonly x: number; readonly y: number }>(it: T): T => ({ ...it, x: toHalf(it.x - box.x), y: toHalf(it.y - box.y) });
  return {
    w: box.w,
    h: box.h,
    cells: group.squares.flatMap((cell) => {
      const owner = cells[keyOf(cell)];
      return owner === undefined ? [] : [{ cell: shifted(cell, -box.x, -box.y), owner }];
    }),
    fixtures: group.fixtures.flatMap((i) => (plan.fixtures[i] === undefined ? [] : [off(plan.fixtures[i])])),
    tiles: group.tiles.flatMap((i) => (plan.tiles[i] === undefined ? [] : [off(plan.tiles[i])])),
  };
}

/**
 * The owner a copy of a room gets. A stateroom copied is the next one not
 * yet drawn, so ten can be laid from one; anything else, or a stateroom when
 * all are drawn, is more of the same. `rooms` says how many a component has.
 */
export function ownersForCopy(plan: FloorPlan, rooms: (key: string) => number): (owner: Owner) => Owner {
  const drawn = new Set<Owner>();
  for (const d of plan.decks) for (const owner of Object.values(d.cells)) drawn.add(owner);
  const given = new Map<Owner, Owner>();
  return (owner) => {
    if (instanceOf(owner) === undefined) return owner;
    const already = given.get(owner);
    if (already !== undefined) return already;
    const key = baseKey(owner);
    // One that was cut, or never drawn here, keeps its own number.
    if (!drawn.has(owner) && instanceOf(owner)! <= rooms(key)) {
      drawn.add(owner);
      return owner;
    }
    let to = owner;
    for (let i = 1; i <= rooms(key); i++) {
      if (drawn.has(instanceOwner(key, i))) continue;
      to = instanceOwner(key, i);
      break;
    }
    drawn.add(to);
    given.set(owner, to);
    return to;
  };
}

/** Lay a copy down with its corner at a place. Its rooms replace what is under them. */
export function pasteClip(plan: FloorPlan, deck: number, clip: Clip, x: number, y: number, ownerFor: (owner: Owner) => Owner = (o) => o): { plan: FloorPlan; group: Group } {
  const target = plan.decks[deck];
  if (target === undefined) return { plan, group: { squares: [], fixtures: [], tiles: [] } };
  const cells: Record<string, Owner> = { ...target.cells };
  const squares: Cell[] = [];
  for (const { cell, owner } of clip.cells) {
    const at = shifted(cell, x, y);
    lay(cells, at, ownerFor(owner));
    squares.push(at);
  }
  let next: FloorPlan = { ...plan, decks: plan.decks.map((d, i) => (i === deck ? { ...d, cells } : d)) };
  const laid: Fixture[] = clip.fixtures.map((f) => ({ ...f, deck, x: toHalf(f.x + x), y: toHalf(f.y + y) }));
  for (const f of laid) next = placeFixture(next, f);
  const tiles = clip.tiles.map((t) => ({ ...t, deck, x: toHalf(t.x + x), y: toHalf(t.y + y) }));
  next = { ...next, tiles: [...next.tiles, ...tiles] };
  return {
    plan: next,
    group: {
      squares,
      fixtures: laid.map((f) => next.fixtures.indexOf(f)).filter((i) => i !== -1),
      tiles: tiles.map((t) => next.tiles.indexOf(t)),
    },
  };
}

/** Where a copy goes: where it came from if that is empty, or the nearest empty place right, down, left or up from it. */
export function besides(plan: FloorPlan, deck: number, clip: Clip, x: number, y: number): [number, number] {
  const taken = new Set(Object.keys(plan.decks[deck]?.cells ?? {}));
  for (const t of plan.tiles) if (t.deck === deck && !isOverlayTile(t)) for (const [a, b] of squaresUnder(t.x, t.y, ...tileFootprint(t))) taken.add(cellKey(a, b));
  if (clip.cells.length === 0) return [x + 1, y + 1];
  const fits = (dx: number, dy: number) => clip.cells.every(({ cell }) => isClear(taken, shifted(cell, x + dx, y + dy)));
  const [w, h] = [Math.max(1, Math.ceil(clip.w)), Math.max(1, Math.ceil(clip.h))];
  for (let k = 0; k <= 40; k++) for (const [dx, dy] of [[k * w, 0], [0, k * h], [-k * w, 0], [0, -k * h]] as const) if (fits(dx, dy)) return [x + dx, y + dy];
  return [x + 1, y + 1];
}

// ------------------------------------------------------------------- both sides

/** The ship's middle line: which way across it things are mirrored, and where it is, on a half square. FP 10.10. */
export interface MiddleLine {
  /** "x" mirrors left to right about an upright line, "y" top to bottom about a level one. */
  readonly across: "x" | "y";
  readonly at: number;
}

/** The line a plan is most nearly the same either side of, or undefined when nothing is drawn. */
export function middleLine(plan: FloorPlan, across: "x" | "y"): MiddleLine | undefined {
  const at = across === "x" ? 0 : 1;
  const cells: { key: string; deck: number; c: Cell }[] = plan.decks.flatMap((d, deck) => Object.keys(d.cells).map((key) => ({ key, deck, c: parseCell(key) })));
  if (cells.length === 0) return undefined;
  const low = Math.min(...cells.map(({ c }) => c[at]));
  const high = Math.max(...cells.map(({ c }) => c[at])) + CELL;
  const middle = toHalf((low + high) / 2);
  let best = { at: middle, alike: -1 };
  const reach = Math.min(12, (high - low) / 2);
  // Nearest the middle first, so an even match stays there.
  for (let k = 0; k <= reach / CELL; k++) {
    for (const line of k === 0 ? [middle] : [middle - k * CELL, middle + k * CELL]) {
      let alike = 0;
      for (const { deck, c } of cells) {
        if (plan.decks[deck]!.cells[keyOf(mirrorCell(c, { across, at: line }))] !== undefined) alike++;
      }
      if (alike > best.alike) best = { at: line, alike };
    }
  }
  return { across, at: best.at };
}

/** A cell on the other side of the line. */
export function mirrorCell([x, y, half]: Cell, line: MiddleLine): Cell {
  const [nx, ny] = line.across === "x" ? [toHalf(2 * line.at - x - CELL), y] : [x, toHalf(2 * line.at - y - CELL)];
  return half === undefined ? [nx, ny] : [nx, ny, changedHalf(half, line.across === "x" ? LEFT_RIGHT : TOP_BOTTOM, false)];
}

const acrossLine = (line: MiddleLine): Change => ({
  at: (x, y, w, h) => (line.across === "x" ? [2 * line.at - x - w, y] : [x, 2 * line.at - y - h]),
  rotation: (r) => wrap(line.across === "x" ? -r : 180 - r),
  mirrors: true,
  turnsEdges: false,
  corner: line.across === "x" ? LEFT_RIGHT : TOP_BOTTOM,
});

/** A door, a lift or a piece on the other side of the line, facing the other way. */
export const mirrorFixture = (f: Fixture, line: MiddleLine): Fixture => changed(f, acrossLine(line));
export const mirrorTile = (t: PlacedTile, line: MiddleLine): PlacedTile => changedTile(t, acrossLine(line));

/**
 * Paint cells and the same cells across the middle line. A stateroom's
 * other half is another stateroom, not more of this one: the one already
 * across from it, or the next not yet drawn. One that reaches the line is a
 * single room. FP 10.10.
 */
export function paintBoth(plan: FloorPlan, deck: number, cells: readonly Cell[], owner: Owner | undefined, line: MiddleLine, rooms: (key: string) => number): FloorPlan {
  const across = cells.map((c) => mirrorCell(c, line));
  const here = plan.decks[deck]?.cells ?? {};
  const own = new Set(cells.map(keyOf));
  for (const [key, o] of Object.entries(here)) if (o === owner) own.add(key);
  const span = [...own].map((key) => parseCell(key)[line.across === "x" ? 0 : 1]);
  const oneSide = span.every((v) => v + CELL <= line.at) || span.every((v) => v >= line.at);
  let other = owner;
  if (owner !== undefined && instanceOf(owner) !== undefined && oneSide) {
    const base = baseKey(owner);
    const there = [...own].map((key) => here[keyOf(mirrorCell(parseCell(key), line))]).find((o) => o !== undefined && o !== owner && instanceOf(o) !== undefined && baseKey(o) === base);
    if (there !== undefined) other = there;
    else {
      const drawn = new Set<Owner>(plan.decks.flatMap((d) => Object.values(d.cells)));
      const count = rooms(base);
      for (let i = 0; i < count; i++) {
        const next = instanceOwner(base, ((instanceOf(owner)! + i) % count) + 1);
        if (next === owner || drawn.has(next)) continue;
        other = next;
        break;
      }
    }
  }
  // This side last, so where the two meet it is what was drawn.
  return paint(paint(plan, deck, across, other), deck, cells, owner);
}
