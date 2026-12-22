/**
 * What a floor plan is in the round: the walls as runs, the floors as slabs,
 * the shafts between decks, and which way the ship points. FloorPlanSpec
 * section 13. Pure functions of the plan; `model.ts` turns them into shapes.
 */

import { accessCells, joinsDecks } from "./check";
import type { Region } from "./geometry";
import { labelPoint, regions, storedEdge, walls } from "./geometry";
import type { Component } from "./manifest";
import type { AccessKind, Deck, Edge, FloorPlan } from "./plan";
import { baseKey, CELL, cellKey, edgesOf, openings, parseCell, toHalf } from "./plan";

/** A straight stretch of wall, from (x, y) east for a north edge or south for a west one. */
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
    const { x, y, edge } = storedEdge(side);
    const before = edge === "n" ? cellKey(x, toHalf(y - CELL)) : cellKey(toHalf(x - CELL), y);
    edges.set(`${x},${y},${edge}`, d.cells[before] === undefined || d.cells[cellKey(x, y)] === undefined);
  }
  const cut = openings(plan, deck);
  for (const f of plan.fixtures) {
    if (f.deck !== deck || !("edge" in f) || f.kind === "open") continue;
    for (const key of edgesOf(f)) {
      if (f.kind !== "wall") cut.add(key);
      else if (!edges.has(key)) edges.set(key, false);
    }
  }
  const lines = new Map<string, { edge: Edge; outer: boolean; across: number; along: number[] }>();
  for (const [key, outer] of edges) {
    if (cut.has(key)) continue;
    const [a, b, edge] = key.split(",") as [string, string, Edge];
    const across = Number(edge === "n" ? b : a);
    const id = `${edge},${across},${outer}`;
    const line = lines.get(id) ?? { edge, outer, across, along: [] };
    line.along.push(Number(edge === "n" ? a : b));
    lines.set(id, line);
  }
  const out: WallRun[] = [];
  for (const { edge, outer, across, along } of lines.values()) {
    along.sort((a, b) => a - b);
    let start = along[0]!;
    let end = start;
    const close = () => out.push({ x: edge === "n" ? start : across, y: edge === "n" ? across : start, edge, outer, length: end - start });
    for (const at of along) {
      if (at !== end) {
        close();
        start = at;
      }
      end = at + CELL;
    }
    close();
  }
  return out;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Cells as few rectangles as a simple sweep finds: strips along each row, joined down where they match. */
export function rectangles(cells: Iterable<readonly [number, number]>): Rect[] {
  const rows = new Map<number, number[]>();
  for (const [x, y] of cells) {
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

export const deckCells = (deck: Deck): [number, number][] => Object.keys(deck.cells).map(parseCell);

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
    for (const [key, owner] of Object.entries(deck.cells)) {
      if (!keys.has(baseKey(owner))) continue;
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
  const fits = (r: Region) => weapons.has(baseKey(r.owner)) && r.squares.length * CELL * CELL <= MOUNT_SQUARES;
  return plan.decks.flatMap((d, deck) =>
    regions(d)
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
    const steps = Array.from({ length: Math.round(length / CELL) }, (_, i) => i * CELL);
    // A wall runs down the page from a west edge and across it from a north one.
    const at = (along: number, off: number) => cells[f.edge === "w" ? cellKey(f.x + off, f.y + along) : cellKey(f.x + along, f.y + off)];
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
