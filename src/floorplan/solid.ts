/**
 * What a floor plan is in the round: the walls as runs, the floors as slabs,
 * the shafts between decks, and which way the ship points. FloorPlanSpec
 * section 13. Pure functions of the plan; `model.ts` turns them into shapes.
 */

import { accessCells, joinsDecks } from "./check";
import type { Region } from "./geometry";
import { labelPoint, regionsOf, storedEdge, walls } from "./geometry";
import type { Component } from "./manifest";
import type { AccessKind, Cell, Deck, Edge, FloorPlan, SideName, Stretch } from "./plan";
import { baseKey, besideStretch, CELL, edgeSize, edgesOf, isSlanted, keyOf, openings, parseCell, pieceOn, slantEnds, slopeOf, squaresIn } from "./plan";

/**
 * A straight stretch of wall, from (x, y) east for a north edge or south for a
 * west one. For a slanted one (x, y) is the top left corner of the box it runs
 * corner to corner of, and its length the longer side of that box.
 */
export interface WallRun {
  readonly x: number;
  readonly y: number;
  readonly edge: Edge;
  readonly length: number;
  /** Hull, with nothing on the other side, rather than a wall between rooms. */
  readonly outer: boolean;
}

/**
 * A deck's walls as the longest straight runs, less every opening, door and
 * iris valve, and with the walls put in to split a room. Unlike the drawing,
 * walls stand under a geomorph tile too, since a tile is only a picture. FP 13.2.
 */
export function wallRuns(plan: FloorPlan, deck: number): WallRun[] {
  const d = plan.decks[deck];
  if (d === undefined) return [];
  const edges = new Map<string, boolean>();
  for (const side of walls(d)) {
    const { x, y, edge, part } = storedEdge(side);
    edges.set(`${x},${y},${edge}${part === undefined ? "" : `,${part}`}`, besideStretch(d.cells, x, y, edge, part).some((piece) => piece === undefined));
  }
  const cut = openings(plan, deck);
  for (const f of plan.fixtures) {
    if (f.deck !== deck || !("edge" in f) || f.kind === "open") continue;
    for (const key of edgesOf(f)) {
      if (f.kind !== "wall") cut.add(key);
      else if (!edges.has(key)) edges.set(key, false);
    }
  }
  // Each line there is any wall on, with the stretches of it there are, along the page or, for one that is steeper, down it.
  const lines = new Map<string, { edge: Edge; outer: boolean; across: number; along: (readonly [number, number])[] }>();
  for (const [key, outer] of edges) {
    const [a, b, how, half] = key.split(",") as [string, string, Stretch, string | undefined];
    if (cut.has(`${a},${b},${how}`)) continue;
    const [x, y] = [Number(a), Number(b)];
    const edge = how === "n" || how === "w" ? how : slopeOf(how);
    const [from, to] = how === "n" ? [[x, y], [x + CELL, y]] : how === "w" ? [[x, y], [x, y + CELL]] : slantEnds(x, y, how);
    const down = runsDown(edge);
    // Where the line would meet the edge of the page, which is the same all along it.
    const across = down ? from![0]! - from![1]! * leanOf(edge) : from![1]! - from![0]! * leanOf(edge);
    let [low, high] = (down ? [from![1]!, to![1]!] : [from![0]!, to![0]!]).sort((p, q) => p - q) as [number, number];
    if (half === "0") high -= CELL / 2;
    if (half === "1") low += CELL / 2;
    const id = `${edge},${across},${outer}`;
    const line = lines.get(id) ?? { edge, outer, across, along: [] };
    line.along.push([low, high]);
    lines.set(id, line);
  }
  const out: WallRun[] = [];
  for (const { edge, outer, across, along } of lines.values()) {
    along.sort((a, b) => a[0] - b[0]);
    let [start, end] = along[0]!;
    const lean = leanOf(edge);
    const close = () => {
      const over = Math.min(across + start * lean, across + end * lean);
      out.push({ ...(runsDown(edge) ? { x: over, y: start } : { x: start, y: over }), edge, outer, length: end - start });
    };
    for (const [from, to] of along) {
      if (from > end) {
        close();
        start = from;
      }
      end = to;
    }
    close();
  }
  return out;
}

/** Whether a wall goes further down the page than across it, and so is measured down it. */
const runsDown = (edge: Edge): boolean => edge === "w" || edge.endsWith("t");
/** How far over a wall goes for each square along it. */
const leanOf = (edge: Edge): number => (isSlanted(edge) ? (edge[0] === "d" ? 1 : -1) * (edge.length === 2 ? 0.5 : 1) : 0);

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Whole cells as few rectangles as a simple sweep finds: strips along each row, joined down where they match. Halves are left out. */
export function rectangles(cells: Iterable<Cell>): Rect[] {
  const rows = new Map<number, number[]>();
  for (const [x, y, half] of cells) {
    if (half !== undefined) continue;
    const row = rows.get(y) ?? [];
    row.push(x);
    rows.set(y, row);
  }
  const out: Rect[] = [];
  let open = new Map<string, Rect>();
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(y)!.sort((a, b) => a - b);
    const next = new Map<string, Rect>();
    for (let i = 0; i < xs.length; ) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j]! + CELL) j += 1;
      const x = xs[i]!;
      const w = xs[j]! + CELL - x;
      const above = open.get(`${x},${w}`);
      next.set(`${x},${w}`, above !== undefined && above.y + above.h === y ? { ...above, h: above.h + CELL } : { x, y, w, h: CELL });
      i = j + 1;
    }
    for (const [key, r] of open) if (next.get(key)?.y !== r.y) out.push(r);
    open = next;
  }
  out.push(...open.values());
  return out;
}

export const deckCells = (deck: Deck): Cell[] => Object.keys(deck.cells).map(parseCell);

/** A lift, hatch or stairs that lines up with one on the next deck, by the middle of where they overlap. */
export interface Shaft {
  readonly kind: AccessKind;
  /** The deck it leaves; it goes to the one after. */
  readonly deck: number;
  readonly x: number;
  readonly y: number;
}

/** Every join between neighbouring decks, by the rule `check` uses. FP 6.1. */
export function shafts(plan: FloorPlan): Shaft[] {
  const access = plan.fixtures.filter(joinsDecks);
  const out: Shaft[] = [];
  for (const f of access) {
    const cells = accessCells(f);
    for (const g of access) {
      if (g.deck !== f.deck + 1) continue;
      const there = new Set(accessCells(g));
      const shared = cells.filter((c) => there.has(c)).map(parseCell);
      if (shared.length === 0) continue;
      const middle = (axis: 0 | 1) => shared.reduce((sum, c) => sum + c[axis], 0) / shared.length + CELL / 2;
      out.push({ kind: f.kind === "symbol" ? "lift" : f.kind, deck: f.deck, x: middle(0), y: middle(1) });
    }
  }
  return out;
}

/** The middle of every cell belonging to any of these components, over all decks. */
function middleOf(plan: FloorPlan, keys: ReadonlySet<string>): readonly [number, number] | undefined {
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const deck of plan.decks) {
    for (const key in deck.cells) {
      if (!keys.has(baseKey(deck.cells[key]!))) continue;
      const [x, y] = parseCell(key);
      sx += x;
      sy += y;
      count += 1;
    }
  }
  return count === 0 ? undefined : [sx / count, sy / count];
}

/**
 * Which way the ship points across the page. A plan does not say, so it is
 * from the drives towards the bridge, along whichever axis they are further
 * apart on, and up the page when either is missing. FP 13.4.
 */
export function heading(plan: FloorPlan): readonly [number, number] {
  let way = headings.get(plan);
  if (way === undefined) headings.set(plan, (way = findHeading(plan)));
  return way;
}
/** Asked for every time the ship is looked at, and the same for as long as the plan is. */
const headings = new WeakMap<FloorPlan, readonly [number, number]>();
function findHeading(plan: FloorPlan): readonly [number, number] {
  const fore = middleOf(plan, new Set(["bridge", "sensors"]));
  const aft = middleOf(plan, new Set(["manoeuvre", "reaction"]));
  if (fore === undefined || aft === undefined) return [0, -1];
  const dx = fore[0] - aft[0];
  const dy = fore[1] - aft[1];
  if (dx === 0 && dy === 0) return [0, -1];
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}

/** Where a turret or barbette stands, and how wide it can be. */
export interface Mount {
  readonly deck: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** The largest weapon room drawn as one mount: a barbette's ten squares. A bay is a room, not a turret. */
const MOUNT_SQUARES = 10;

/** A mount for each turret and barbette on the plan. FP 13.4. */
export function mounts(plan: FloorPlan, components: readonly Component[]): Mount[] {
  const weapons = new Set(components.filter((c) => c.group === "weapons" && c.key.startsWith("weapon:")).map((c) => c.key));
  const fits = (r: Region) => squaresIn(r.squares) <= MOUNT_SQUARES;
  return plan.decks.flatMap((d, deck) =>
    regionsOf(d, (owner) => weapons.has(baseKey(owner)))
      .filter(fits)
      .map((region) => {
        const [x, y] = labelPoint(region);
        const span = (axis: 0 | 1) => {
          const along = region.squares.map((s) => s[axis]);
          return Math.max(...along) - Math.min(...along) + CELL;
        };
        return { deck, x, y, radius: Math.min(0.85, Math.min(span(0), span(1)) * 0.42) };
      }),
  );
}

/** How many decks up from the lowest a deck sits. FP 13.3. */
export const levelOf = (plan: FloorPlan, deck: number): number => (plan.firstDeck === "bottom" ? deck : plan.decks.length - 1 - deck);

/** A door or iris valve in the ship's outside wall. */
export interface OuterDoor {
  readonly deck: number;
  /** The middle of it. */
  readonly x: number;
  readonly y: number;
  /** Out of the ship, along the plan's x or y. */
  readonly out: readonly [number, number];
  readonly length: number;
  readonly iris: boolean;
  /** What it opens into, by its key without any instance number. */
  readonly room: string;
}

/** Every door with a room on one side of it and nothing on the other, clear out to the edge of the deck. FP 14.5. */
export function outerDoors(plan: FloorPlan): OuterDoor[] {
  return plan.fixtures.flatMap((f) => {
    if (f.kind !== "door" && f.kind !== "iris") return [];
    const cells = plan.decks[f.deck]?.cells;
    if (cells === undefined) return [];
    const length = f.length ?? 1;
    if (isSlanted(f.edge)) return slantedDoor(plan, f);
    const steps = Array.from({ length: Math.round(length / CELL) }, (_, i) => i * CELL);
    // A wall runs down the page from a west edge and across it from a north one.
    const at = (along: number, off: number) => {
      const [x, y] = f.edge === "w" ? [f.x + off, f.y + along] : [f.x + along, f.y + off];
      const side: SideName = f.edge === "w" ? (off < 0 ? "e" : "w") : off < 0 ? "s" : "n";
      const piece = pieceOn(cells, x, y, side);
      return piece === undefined ? undefined : cells[keyOf(piece)];
    };
    const owners = (off: number) => steps.flatMap((s) => at(s, off) ?? []);
    const [before, after] = [owners(-CELL), owners(0)];
    if ((before.length === 0) === (after.length === 0)) return [];
    const sign = before.length === 0 ? -1 : 1;
    const way = f.edge === "w" ? 0 : 1;
    const last = Object.keys(cells).reduce((far, key) => Math.max(far, parseCell(key)[way] * sign), -Infinity);
    for (let off = sign > 0 ? 0 : -CELL; ((way === 0 ? f.x : f.y) + off) * sign <= last; off += CELL * sign) if (owners(off).length > 0) return [];
    const [x, y] = way === 0 ? [f.x, f.y + length / 2] : [f.x + length / 2, f.y];
    return [{ deck: f.deck, x, y, out: way === 0 ? ([sign, 0] as const) : ([0, sign] as const), length, iris: f.kind === "iris", room: baseKey((sign > 0 ? before : after)[0]!) }];
  });
}

/**
 * A door in a slanted outside wall. It faces two of the ship's ways at once;
 * it is given as facing whichever of them is clear out to the edge of the
 * deck, across the page first, and as wide as it looks from there, which is
 * how far it reaches along that side. FP 14.5.
 */
function slantedDoor(plan: FloorPlan, f: Extract<FloorPlan["fixtures"][number], { edge: Edge }>): OuterDoor[] {
  const cells = plan.decks[f.deck]!.cells;
  const stretches = edgesOf(f).map((key) => {
    const [x, y, how] = key.split(",") as [string, string, Stretch];
    return besideStretch(cells, Number(x), Number(y), how);
  });
  const crossed = edgesOf(f).map((key) => key.split(",").slice(0, 2).map(Number) as [number, number]);
  const sides = [0, 1].map((side) => stretches.map((pair) => pair[side]).filter((c) => c !== undefined));
  if ((sides[0]!.length === 0) === (sides[1]!.length === 0)) return [];
  const [inside] = sides.find((s) => s.length > 0)!;
  const up = sides[0]!.length === 0 ? -1 : 1;
  const painted = Object.keys(cells).map(parseCell);
  const rows = new Set(crossed.map(([, y]) => y));
  const columns = new Set(crossed.map(([x]) => x));
  // Out over the top half of a wall running down to the right is to the right, and of one running up, to the left.
  const across = f.edge[0] === "d" ? -up : up;
  const clear = (way: 0 | 1, sign: number) => {
    const [mine, over] = way === 0 ? [rows, crossed.map(([x]) => x)] : [columns, crossed.map(([, y]) => y)];
    const from = sign > 0 ? Math.max(...over) : Math.min(...over);
    return !painted.some((c) => mine.has(c[way === 0 ? 1 : 0]) && (c[way] - from) * sign > 0);
  };
  const ways = [[across, 0], [0, up]] as const;
  // One that lies flat faces up or down the page more than across it.
  const out = (f.edge.endsWith("f") ? [ways[1], ways[0]] : ways).find((way) => (way[0] === 0 ? clear(1, up) : clear(0, across)));
  if (out === undefined) return [];
  const [w, h] = edgeSize(f);
  return [{ deck: f.deck, x: f.x + w / 2, y: f.y + h / 2, out, length: out[0] === 0 ? w : h, iris: f.kind === "iris", room: baseKey(cells[keyOf(inside!)]!) }];
}
