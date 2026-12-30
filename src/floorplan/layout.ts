/**
 * A first layout suggested from the manifest. FloorPlanSpec 7.9.
 *
 * The ship is laid out as ships are. The crew's part has the bridge across the
 * bow and small rooms three squares deep either side of a passage; the main
 * part has the big rooms: bays and berths, a hold the full width of the ship,
 * and the drives across the stern. A ship of one deck has the one ahead of the
 * other; a bigger one has the crew's decks on top of the main ones, with some
 * of the engines and tanks aft of the crew so the decks are much of a size, and
 * a lift amidships through them all.
 *
 * Several ways of laying the ship are tried, wider and narrower, and the one
 * whose rooms and hull have the best shapes is kept.
 *
 * It lays floors and the lifts between decks: doors and library pieces are
 * added by fittings.ts, if they are asked for. Where a component is plainly one
 * of the library's fitted rooms at its size, the room takes that room's shape,
 * so the piece can be laid on it after. Fuel is left for the designer, since a
 * plan need not show it (FP 3.5), unless it is asked for.
 *
 * It is a starting point to move about, not a design.
 *
 * Everything here is in half squares: x aft from the bow, y across the ship
 * with the middle passage on rows -1 and 0. An area is in cells, four to the
 * square.
 */

import type { Component, Manifest } from "./manifest";
import { SQUARES_PER_TON } from "./manifest";
import type { Deck, Fixture, FloorPlan, Half, Owner } from "./plan";
import { CORRIDOR, PLAN_VERSION, baseKey, cellKey, instanceOwner } from "./plan";
import { symbolById } from "./symbols";
import { LEAST_BALL, ballDecks, layBallShip } from "./spherelayout";
import { STATION_SHAPES, layStation, stationDecks, type Item, type StationShape } from "./stationlayout";

/** How deep the crew's rooms are, back from the passage: a stateroom's three squares. */
const CABIN = 6;
/** A passage with a row of rooms either side, across the ship. */
const LANE = CABIN * 2 + 2;
/** Squares over which a room is one of the big ones, on the main deck. */
const BIG = 36;
/** Squares over which a lounge or a freezer of low berths is made into two. */
const LOUNGE = 24;
/** Squares in one of a station's concourses, which is what common areas on that scale are. FP 7.9.6. */
const CONCOURSE = 240;
/** The most squares worth laying out: past this it takes too long to try the ways there are. FP 7.9.6. */
const LARGEST = 250_000;
/** And in a ball, which is laid the one way. FP 7.9.8. */
const LARGEST_BALL = 2_000_000;
/** The shapes the ship can be laid out to. FP 7.9.3. */
export const LAYOUT_SHAPES = ["box", "taper", "wedge", "wings", "tube"] as const;
type ShipShape = (typeof LAYOUT_SHAPES)[number];
export type LayoutShape = ShipShape | StationShape | "sphere";

const isStationShape = (shape: LayoutShape | undefined): shape is StationShape => STATION_SHAPES.some((s) => s === shape);

/** Whether it is a ship big enough to be laid out as a ball. FP 7.9.8. */
const canBeBall = (manifest: Manifest): boolean => manifest.station !== true && squaresIn(partsOf(manifest, true)) >= LEAST_BALL;

/** Every shape there is for it: a station can have the shapes of ships as well, and only a big ship can be a ball. FP 7.9.3, 7.9.7, 7.9.8. */
export const shapesFor = (manifest: Manifest): readonly LayoutShape[] => (manifest.station === true ? [...STATION_SHAPES, ...LAYOUT_SHAPES] : canBeBall(manifest) ? [...LAYOUT_SHAPES, "sphere"] : LAYOUT_SHAPES);

interface Outline {
  /** Length for beam the hull is drawn towards. */
  readonly slender: number;
  /** How much of the beam the bow starts with. */
  readonly bow: number;
  /** Rows the bow widens by for each column aft: 1 is 45 degrees, a half is two along for one across. */
  readonly slope: 1 | 0.5;
  /** The most passages side by side on the crew's decks. */
  readonly lanes: number;
}
const OUTLINES: Readonly<Record<ShipShape, Outline>> = {
  box: { slender: 2.6, bow: 0.6, slope: 1, lanes: 4 },
  taper: { slender: 2.6, bow: 0.4, slope: 0.5, lanes: 4 },
  wedge: { slender: 1.5, bow: 0.22, slope: 0.5, lanes: 4 },
  wings: { slender: 3.4, bow: 0.4, slope: 0.5, lanes: 2 },
  tube: { slender: 5.5, bow: 0.5, slope: 1, lanes: 1 },
};
/** Squares there should be to a deck before another is worth having. */
const LEAST_DECK = 50;

/** Fitted rooms for the systems the sheet names, by the start of its label. */
const FITTED: readonly (readonly [RegExp, string])[] = [
  [/^Workshop\b/, "workshop"],
  [/^Medical Bay\b/, "medical-bay"],
  [/^Laborator/, "laboratory"],
  [/^Briefing Room\b/, "briefing-room"],
  [/^Brig\b/, "brig"],
];

/** A room to be laid. */
interface Piece {
  readonly owner: Owner;
  readonly cells: number;
  /** Along the passage and back from it, for a room that has to be one shape. */
  readonly shape?: readonly [number, number];
  /** The shape is one of the library's rooms. */
  readonly fitted?: boolean;
  /** A turret or the like, which stands against the hull, one each side where there are two. */
  readonly mount?: boolean;
}

/** What there is to lay, sorted into the parts of the ship. */
interface Parts {
  readonly bridge: Piece | undefined;
  /** The crew's rooms, in order from the bow. */
  readonly crew: readonly Piece[];
  readonly mounts: readonly Piece[];
  /** Big rooms: bays, berths and the larger systems. */
  readonly bays: readonly Piece[];
  readonly hold: Piece | undefined;
  readonly fuel: Piece | undefined;
  readonly engines: readonly Piece[];
  /** The drive that goes across the stern. */
  readonly drive: Piece | undefined;
}

// ------------------------------------------------------------ what to lay

/** The shape a small room takes: an exact rectangle where there is one, as deep as a cabin if it can be. */
function smallShape(cells: number): readonly [number, number] | undefined {
  for (const depth of [6, 5, 4, 3, 2]) {
    if (cells % depth !== 0) continue;
    const width = cells / depth;
    if (width >= 2 && Math.max(width / depth, depth / width) <= 6) return [width, depth];
  }
  return undefined;
}

/** A crew room of its own, the shape of the library's where it has one that size. */
function smallRoom(owner: Owner, component: Component, squares: number): Piece {
  const cells = squares * 4;
  const id = component.key === "staterooms" ? "stateroom-1" : /^Docking Space/.test(component.label) && /^Air\/Raft\b/i.test(component.carries ?? "") ? "air-raft" : FITTED.find(([name]) => name.test(component.label))?.[1];
  const size = symbolById(id)?.squares;
  // A docked air/raft has a row to itself for the door.
  const [w, h] = size === undefined ? [0, 0] : id === "air-raft" ? [size[1] + 1, size[0]] : [Math.max(...size), Math.min(...size)];
  if (w * h === squares) return { owner, cells, fitted: true, shape: component.key === "staterooms" ? [4, 6] : [w * 2, h * 2] };
  const shape = smallShape(cells);
  return shape === undefined ? { owner, cells } : { owner, cells, shape };
}

function partsOf(manifest: Manifest, withFuel: boolean): Parts {
  const crew: { piece: Piece; order: number }[] = [];
  const mounts: Piece[] = [];
  const bays: Piece[] = [];
  const engines: Piece[] = [];
  let bridge: Piece | undefined;
  let hold: Piece | undefined;
  let fuel: Piece | undefined;
  let drive: Piece | undefined;
  for (const c of manifest.components) {
    if (c.target <= 0) continue;
    const whole: Piece = { owner: c.key, cells: c.target * 4 };
    if (c.key === "bridge") bridge = whole;
    else if (c.group === "cargo") hold = hold === undefined ? whole : { ...hold, cells: hold.cells + whole.cells };
    else if (c.group === "fuel") {
      if (withFuel) fuel = whole;
    } else if (c.key === "manoeuvre") drive = whole;
    else if (c.group === "engineering") engines.push(whole);
    else {
      const count = c.key === "staterooms" ? c.count : c.rooms;
      const each = c.target / count;
      const own = (i: number) => (count > 1 || c.key === "staterooms" ? instanceOwner(c.key, i + 1) : c.key);
      // Lounges and freezers of low berths go in pairs, either side of the passage, rather than as one long strip.
      if (manifest.station === true && c.key === "commonAreas" && c.target >= CONCOURSE) {
        shares(c.target, Math.round(c.target / CONCOURSE)).forEach((squares, i) => bays.push({ owner: instanceOwner(c.key, i + 1), cells: squares * 4 }));
        continue;
      }
      const inPairs = c.key === "commonAreas" || (count === 1 && /^Low Berth/i.test(c.label));
      if (inPairs && each > LOUNGE) {
        const some = 2 * Math.ceil(each / (LOUNGE * 2));
        const share = shares(c.target, some);
        share.forEach((squares, i) => crew.push({ piece: smallRoom(instanceOwner(c.key, i + 1), c, squares), order: c.key === "commonAreas" ? 1 : 3 }));
        continue;
      }
      for (let i = 0; i < count; i++) {
        if (each > BIG && c.key !== "staterooms") bays.push({ owner: own(i), cells: each * 4 });
        else if (c.group === "weapons" && each <= 3) mounts.push({ owner: own(i), cells: each * 4, shape: [2, each * 2], mount: true });
        else {
          const order = c.group === "command" ? 0 : c.key === "commonAreas" ? 1 : c.group === "weapons" ? 2 : c.key === "staterooms" ? 4 : 3;
          crew.push({ piece: smallRoom(own(i), c, each), order });
        }
      }
    }
  }
  // Staterooms last: they are small, so the two sides end level.
  return { bridge, crew: crew.sort((a, b) => a.order - b.order).map((c) => c.piece), mounts, bays, hold, fuel, engines, drive };
}

/** A whole number shared out as evenly as whole numbers go, the larger first. */
const shares = (whole: number, among: number): number[] => Array.from({ length: among }, (_, i) => Math.floor(whole / among) + (i < whole % among ? 1 : 0));

const cellsIn = (pieces: readonly (Piece | undefined)[]): number => pieces.reduce((sum, p) => sum + (p?.cells ?? 0), 0);

// ------------------------------------------------------------ a deck

type SideOf = -1 | 1;

/** How much of a cell is there: all of it, or the part a slanted wall leaves. */
const shareOf = (half: Half | undefined): number => (half === undefined ? 1 : half.length === 2 ? 0.5 : half.endsWith("f") || half.endsWith("t") ? 0.25 : 0.75);

/** Rows by columns that so many cells make, set into the side of a room by a passage, neither less than a square. */
function alcove(cells: number, rows: number, columns: number, even = false): readonly [number, number] | undefined {
  let best: readonly [number, number] | undefined;
  for (let p = 2; p <= Math.min(rows, cells / 2); p += even ? 2 : 1) {
    const q = cells / p;
    if (Number.isInteger(q) && q <= columns && (best === undefined || Math.abs(p - q) < Math.abs(best[0] - best[1]))) best = [p, q];
  }
  return best;
}

/** One deck as it is laid. */
class Floor {
  readonly cells = new Map<number, Owner>();
  /** The cells the ship's slanted sides cut, and the part of each that is inside. */
  readonly halves = new Map<number, Half>();
  weight(x: number, y: number): number {
    return shareOf(this.halves.get(Floor.at(x, y)));
  }
  /** What is free down one column of those rows. */
  free(x: number, rows: readonly number[]): number {
    return rows.reduce((sum, y) => sum + (this.has(x, y) ? 0 : this.weight(x, y)), 0);
  }
  /** The bow, from `start` rows either side of the middle at `from` out to `half`. */
  taper(half: number, from: number, start: number, slope: 1 | 0.5): void {
    const first = Math.max(2, Math.min(half, start));
    const steps = half - first;
    for (let k = 0; k < steps; k++) {
      const row = first + k;
      if (slope === 1) {
        this.halves.set(Floor.at(from + k, -1 - row), "se");
        this.halves.set(Floor.at(from + k, row), "ne");
      } else {
        for (const [i, port, star] of [[0, "sef", "nef"], [1, "seF", "neF"]] as const) {
          this.halves.set(Floor.at(from + k * 2 + i, -1 - row), port);
          this.halves.set(Floor.at(from + k * 2 + i, row), star);
        }
      }
    }
    this.edge = (x) => (x < from ? first : Math.min(half, first + Math.floor((x - from) * slope) + 1));
  }
  /** Where the lift stands, once it does. */
  lift: number | undefined;
  /** Where the engines end. */
  stern = 0;
  /** What is wrong with it that its shapes do not show. */
  flaw = 0;
  /** Rows out from the middle the ship reaches at each x: `edge` is the first row beyond it. */
  edge: (x: number) => number = () => 0;
  static at = (x: number, y: number): number => (x + 4096) * 8192 + y + 4096;
  static of = (key: number): readonly [number, number] => [Math.floor(key / 8192) - 4096, (key % 8192) - 4096];
  has(x: number, y: number): boolean {
    return this.cells.has(Floor.at(x, y));
  }
  /** Lay a rectangle, leaving whatever is there already. */
  box(owner: Owner, x: number, y: number, wide: number, high: number): void {
    for (let i = x; i < x + wide; i++) for (let j = y; j < y + high; j++) if (!this.has(i, j)) this.cells.set(Floor.at(i, j), owner);
  }
  /** Fill columns aft from `x` until `cells` are laid, each along `rows`; what does not make a whole column goes first on it. Gives where it left off. */
  run(owner: Owner, cells: number, x: number, rows: (x: number) => readonly number[]): number {
    let left = cells;
    for (let i = x; ; i++) {
      for (const y of rows(i)) {
        if (this.has(i, y)) continue;
        if (left <= 0) return i;
        this.cells.set(Floor.at(i, y), owner);
        left -= this.weight(i, y);
      }
      if (i - x > 6000) return i;
    }
  }
  /** The rows of one side of a passage on rows `mid - 1` and `mid`, from the passage out. */
  side(side: SideOf, mid = 0): (x: number) => readonly number[] {
    return (x) => {
      const edge = this.edge(x);
      return side < 0 ? Array.from({ length: Math.max(0, edge + mid - 1) }, (_, i) => mid - 2 - i) : Array.from({ length: Math.max(0, edge - mid - 1) }, (_, i) => mid + 1 + i);
    };
  }
  /** Every row, from the middle out. */
  across(): (x: number) => readonly number[] {
    return (x) => Array.from({ length: this.edge(x) * 2 }, (_, i) => (i % 2 === 0 ? i / 2 : -(i + 1) / 2));
  }
  /**
   * As `run`, squared off at its aft end: what the last column has over is let
   * into the passage it is beside, as a corner of the room next to it. `rows`
   * run from the passage out.
   */
  square(owner: Owner, cells: number, x: number, rows: (x: number) => readonly number[]): number {
    let [area, end] = [0, x];
    while (area < cells && end - x < 6000) area += this.free(end, rows(end++));
    const over = Math.floor(area - cells + 1e-9);
    const corner = over > 0 ? alcove(over, rows(end - 1).length - 2, end - x - 2) : undefined;
    if (corner !== undefined) {
      const [p, q] = corner;
      const spots = Array.from({ length: q }, (_, i) => end - 1 - i).flatMap((i) => rows(i).slice(0, p).map((y) => [i, y] as const));
      if (spots.length === over && spots.every(([i, y]) => !this.has(i, y) && this.weight(i, y) === 1)) for (const [i, y] of spots) this.cells.set(Floor.at(i, y), CORRIDOR);
    }
    return this.run(owner, cells, x, rows);
  }
  /** The lift's square, just to port of the middle passage. */
  putLift(x: number): void {
    this.lift = x;
    this.box(CORRIDOR, x, -3, 2, 2);
  }
}

/** The rectangle nearest a shape for a room across the middle of the ship: half its beam, no more than `most`. */
function acrossMiddle(cells: number, most: number, flat: number): number {
  let best = { half: Math.max(1, most), off: Infinity };
  for (let half = 2; half <= most; half++) {
    const long = cells / (half * 2);
    if (long < 1) break;
    const off = Math.abs(Math.log((half * 2) / long / flat)) + (Number.isInteger(long) ? 0 : 0.35) + (long < 2 ? 1 : 0);
    if (off < best.off) best = { half, off };
  }
  return best.half;
}

interface Choice {
  /** Passages side by side on the crew's decks. */
  readonly lanes: number;
  /** Half the main deck's beam. */
  readonly half: number;
  /** Fill in no odd corners with passage, for a ship with little room to spare. */
  readonly tight: boolean;
  readonly shape: ShipShape;
  /** Rows more, or fewer, that the bow is cut back by than its shape has. */
  readonly cut: number;
  /** Engines that go aft of the crew's rooms, with tanks round them, rather than on the main decks. None leaves the crew's decks to the crew. */
  readonly up?: readonly Owner[];
}

/** The turrets put in among the rooms in pairs, evenly from bow to stern. */
function withMounts(rooms: readonly Piece[], mounts: readonly Piece[]): (readonly Piece[])[] {
  const out: (readonly Piece[])[] = rooms.map((r) => [r]);
  const pairs: Piece[][] = [];
  for (const m of mounts) {
    const last = pairs.at(-1);
    if (last !== undefined && last.length < 2) last.push(m);
    else pairs.push([m]);
  }
  pairs.map((pair, i) => ({ pair, at: Math.round(((i + 0.5) / pairs.length) * rooms.length) })).reverse().forEach(({ pair, at }) => out.splice(at, 0, pair));
  return out;
}

/** The width along the passage a piece takes. */
const widthOf = (p: Piece): number => p.shape?.[0] ?? Math.ceil(p.cells / CABIN);

/** The bridge across the bow, its corners cut on a slant where that comes out exact. */
function layBridge(floor: Floor, bridge: Piece, most: number): void {
  let best: { half: number; long: number; cut: number; tall: boolean; off: number } | undefined;
  for (let half = 4; half <= most; half++) {
    for (const tall of [false, true]) {
      for (let cut = 1; cut * (tall ? 2 : 1) <= half - 2; cut++) {
        const long = (bridge.cells + cut * cut * (tall ? 2 : 1)) / (half * 2);
        if (!Number.isInteger(long) || long < cut + 2 || long < 5) continue;
        const depth = cut * (tall ? 2 : 1);
        const off = Math.abs(Math.log((half * 2) / long / 1.2)) + (half < most ? 0.25 : 0) + Math.abs(depth / half - 0.5) * 0.6;
        if (best === undefined || off < best.off) best = { half, long, cut, tall, off };
      }
    }
  }
  if (best !== undefined && best.off < 1.1) {
    const { half, long, cut, tall } = best;
    for (let i = 0; i < long; i++) {
      const x = i - long;
      const rise = tall ? 2 : 1;
      const edge = i < cut ? half - (cut - i) * rise : half;
      floor.box(bridge.owner, x, -edge, 1, edge * 2);
      if (i >= cut) continue;
      const parts: readonly (readonly [Half, Half])[] = tall ? [["seT", "neT"], ["set", "net"]] : [["se", "ne"]];
      parts.forEach(([port, star], k) => {
        floor.halves.set(Floor.at(x, -edge - 1 - k), port);
        floor.halves.set(Floor.at(x, edge + k), star);
      });
      floor.box(bridge.owner, x, -edge - rise, 1, rise);
      floor.box(bridge.owner, x, edge, 1, rise);
    }
    return;
  }
  const half = acrossMiddle(bridge.cells, most, 1.2);
  const long = Math.ceil(bridge.cells / (half * 2));
  // What does not make a whole column is ahead, in the middle of the bow.
  let left = bridge.cells;
  for (let x = -1; x >= -long; x--) for (let i = 0; i < half * 2 && left > 0; i++, left--) floor.box(bridge.owner, x, i % 2 === 0 ? i / 2 : -(i + 1) / 2, 1, 1);
}

/** The bridge across the bow, then rooms either side of a passage, or of several, with the lift in the middle of the deck when there is so much more of it aft of them. Gives where it ends. */
function layCrew(floor: Floor, bridge: Piece | undefined, rooms: readonly Piece[], mounts: readonly Piece[], choice: Choice, lift: boolean, aft = 0): number {
  const { lanes, tight } = choice;
  const top = (-LANE / 2) * lanes;
  if (bridge !== undefined) layBridge(floor, bridge, (LANE / 2) * lanes);
  const passages = Array.from({ length: lanes }, (_, i) => top + LANE * i + CABIN);
  const link = (x: number, wide: number) => floor.box(CORRIDOR, x, passages[0]!, wide, passages.at(-1)! + 2 - passages[0]!);
  let start = 0;
  if (lanes > 1) {
    link(0, 2);
    start = 2;
  }
  // Each row of rooms: which passage it is on, which way it goes from it, and how far aft it has got.
  const rows = passages.flatMap((y) => ([-1, 1] as const).map((way) => ({ y, way, x: start })));
  const outer = [rows[0]!, rows.at(-1)!];
  const groups = withMounts(rooms, mounts);
  const long = groups.flat().reduce((sum, p) => sum + widthOf(p), 0) / rows.length;
  const middle = start + Math.min(long, (long + aft) / 2);
  const port = rows.find((r) => r.y === -1 && r.way === -1);
  const shaft = () => {
    if (!lift || floor.lift !== undefined) return;
    if (lanes === 1) {
      const row = port!;
      floor.putLift(row.x);
      floor.box(CORRIDOR, row.x, top, 2, CABIN);
      row.x += 2;
      return;
    }
    // Several passages are joined here as well, so it is wide enough to go round the lift.
    const x = Math.max(...rows.map((r) => r.x));
    for (const r of rows) {
      // With no room to spare it goes only as far as the outermost passages.
      if (tight && outer.includes(r)) continue;
      const deep = outer.includes(r) ? 2 : CABIN;
      if (r.x < x) floor.box(CORRIDOR, r.x, r.way < 0 ? r.y - deep : r.y + 2, x - r.x, deep);
      r.x = x + 4;
    }
    floor.putLift(x);
    if (tight) link(x, 4);
    else floor.box(CORRIDOR, x, top, 4, LANE * lanes);
  };
  const lay = (piece: Piece, row: (typeof rows)[number]) => {
    const near = row.way < 0 ? row.y - 1 : row.y + 2;
    const inner = !outer.includes(row);
    // A room with no shape of its own is as deep as the rest, with a corner let into the passage if it has that much over.
    if (!tight && piece.fitted !== true && piece.mount !== true) {
      const wide = Math.ceil(piece.cells / CABIN);
      const over = wide * CABIN - piece.cells;
      const corner = over > 0 ? alcove(over, CABIN - 2, Math.max(2, wide - 2)) : undefined;
      if (over === 0 || corner !== undefined) {
        if (corner !== undefined) floor.box(CORRIDOR, row.x, row.way < 0 ? near - corner[0] + 1 : near, corner[1], corner[0]);
        floor.box(piece.owner, row.x, row.way < 0 ? near - CABIN + 1 : near, wide, CABIN);
        row.x += wide;
        return;
      }
    }
    // Between two passages a room goes right back to the one behind it, unless it is one of the library's.
    if (piece.shape === undefined || (inner && !piece.fitted && piece.shape[1] < CABIN && piece.cells >= CABIN * 4)) {
      const whole = Math.floor(piece.cells / CABIN);
      const odd = piece.cells - whole * CABIN;
      const strip = (owner: Owner, x: number, from: number, wide: number, high: number) => floor.box(owner, x, row.way < 0 ? near - from - high + 1 : near + from, wide, high);
      strip(piece.owner, row.x, 0, whole, CABIN);
      // What does not make a whole column is at the back, with the passage let in to meet it.
      if (odd > 0) {
        strip(piece.owner, row.x + whole, CABIN - odd, 1, odd);
        strip(CORRIDOR, row.x + whole, 0, 1, CABIN - odd);
      }
      row.x += whole + (odd > 0 ? 1 : 0);
      return;
    }
    const [wide, deep] = piece.shape;
    // A shallow room stands against the hull with the passage widened to meet it, so the ship's side stays straight.
    const back = tight && !inner ? 0 : CABIN - deep;
    const box = (owner: Owner, from: number, high: number) => high > 0 && floor.box(owner, row.x, row.way < 0 ? near - from - high + 1 : near + from, wide, high);
    box(CORRIDOR, 0, back);
    box(piece.owner, back, deep);
    row.x += wide;
  };
  for (const group of groups) {
    const first = rows.reduce((a, b) => (b.x < a.x ? b : a));
    if (lift && floor.lift === undefined && (lanes === 1 ? port!.x >= middle && (first === port || port!.x - first.x > 4) : first.x >= middle)) shaft();
    if (group[0]!.mount) {
      const by = [...outer].sort((a, b) => a.x - b.x);
      group.forEach((piece, i) => lay(piece, by[i]!));
    } else for (const piece of group) lay(piece, rows.reduce((a, b) => (b.x < a.x ? b : a)));
  }
  shaft();
  const end = Math.max(...rows.map((r) => r.x));
  // The passage ends in a lobby where one side is a little shorter than the other.
  // Between two passages it does so at any time if there is more aft, or there would be a hole in the deck.
  for (const r of rows) if (outer.includes(r) ? !tight && r.x < end && end - r.x <= 8 : !tight || aft > 0) floor.box(CORRIDOR, r.x, r.way < 0 ? r.y - CABIN : r.y + 2, end - r.x, CABIN);
  if (!tight) for (const r of rows) if (end - r.x <= 8) r.x = end;
  for (const y of passages) floor.box(CORRIDOR, 0, y, Math.max(...rows.filter((r) => r.y === y).map((r) => r.x)), 2);
  return end;
}

/** Which side each room goes on, so the two sides come out as near the same as they can. */
function sidesFor(pieces: readonly Piece[]): readonly [Piece[], Piece[]] {
  const total = cellsIn(pieces);
  if (pieces.length <= 12) {
    let best = { mask: 0, off: Infinity };
    for (let mask = 0; mask < 1 << Math.max(0, pieces.length - 1); mask++) {
      const port = pieces.reduce((sum, p, i) => sum + ((mask >> i) & 1 ? 0 : p.cells), 0);
      const off = Math.abs(total - 2 * port);
      if (off < best.off) best = { mask, off };
    }
    return [pieces.filter((_, i) => !((best.mask >> i) & 1)), pieces.filter((_, i) => (best.mask >> i) & 1)];
  }
  const out: [Piece[], Piece[]] = [[], []];
  for (const p of pieces) out[cellsIn(out[0]) <= cellsIn(out[1]) ? 0 : 1].push(p);
  return out;
}

interface Load {
  readonly bays: readonly Piece[];
  readonly hold: Piece | undefined;
  readonly fuel: Piece | undefined;
  readonly engines: readonly Piece[];
  readonly drive: Piece | undefined;
}

/** Rows deep and columns long for a room set beside the passage in a side `deep` rows deep: exact where it can be. */
function setIn(cells: number, deep: number): readonly [number, number] {
  let best: readonly [number, number] = [deep, Math.ceil(cells / deep)];
  let off = Infinity;
  for (let high = Math.min(4, deep); high <= deep; high++) {
    // A strip of tank half a square wide outside it is no use to anyone.
    if (high === deep - 1) continue;
    const long = Math.ceil(cells / high);
    const bad = Math.abs(Math.log(long / high / 1.1)) + (long * high === cells ? 0 : 1) + (long < 2 ? 2 : 0);
    if (bad < off) [best, off] = [[high, long], bad];
  }
  return best;
}

/**
 * The engines set into the tanks: beside the passage and against the stern,
 * with the fuel round them out to the hull and ahead. What the two sides have
 * over is a working space off the passage. Gives where it ends, or nothing if
 * there are not the tanks for it.
 */
function layTanks(floor: Floor, fuel: Piece, engines: readonly Piece[], x: number, half: number): number | undefined {
  const deep = half - 1;
  const sides = sidesFor(engines).map((pieces) => pieces.map((p) => ({ piece: p, size: setIn(p.cells, deep) })));
  const long = sides.map((side) => side.reduce((sum, e) => sum + e.size[1], 0));
  const wanted = fuel.cells + cellsIn(engines);
  const rows = ([-1, 1] as const).map((way) => floor.side(way));
  let [area, end] = [0, x];
  while (area < wanted || end - x < Math.max(...long)) {
    area += rows.reduce((sum, side) => sum + floor.free(end, side(end)), 0);
    end += 1;
    if (end - x > 6000) return undefined;
  }
  let over = Math.floor(area - wanted + 1e-9);
  // A column or two more, where what is over then makes a working space of a better shape.
  const fair = (cells: number, columns: number) => {
    const a = alcove(cells, deep - 2, columns);
    return a !== undefined && Math.max(a[0] / a[1], a[1] / a[0]) <= 3;
  };
  for (let more = 0; more < 4; more++) {
    const next = over + more * deep * 2;
    if (next === 0 || (next < Math.max(deep * 2, wanted * 0.05) && fair(next, end + more - x - Math.min(...long) - 1))) {
      over = next;
      end += more;
      break;
    }
  }
  if (over > Math.max(deep * 2, wanted * 0.05) || Math.max(...long) > (end - x) * 0.85) return undefined;
  // Engines only where the ship is its full breadth.
  if (floor.edge(end - Math.max(...long)) < half) return undefined;
  const room = long.map((l) => end - x - l);
  if (over > 0) {
    // The working space is ahead of the shorter engine.
    const side = room[0]! >= room[1]! ? 0 : 1;
    const space = alcove(over, deep - 2, room[side]! - 1) ?? undefined;
    if (space === undefined) return undefined;
    if (Math.max(space[0] / space[1], space[1] / space[0]) > 3) floor.flaw += 0.08;
    const at = end - long[side]! - space[1];
    if (floor.edge(at) < half) return undefined;
    floor.box(CORRIDOR, at, side === 0 ? -1 - space[0] : 1, space[1], space[0]);
  }
  sides.forEach((side, i) => {
    let at = end - long[i]!;
    for (const { piece, size: [high, wide] } of side) {
      let left = piece.cells;
      // Whole columns against the stern, and what is over ahead of them by the passage.
      for (let c = at + wide - 1; c >= at; c--) for (let k = 0; k < high && left > 0; k++, left--) floor.box(piece.owner, c, i === 0 ? -2 - k : 1 + k, 1, 1);
      at += wide;
    }
  });
  floor.box(CORRIDOR, x, -1, end - x, 2);
  for (let c = x; c < end; c++) for (const side of rows) for (const y of side(c)) floor.box(fuel.owner, c, y, 1, 1);
  return end;
}

interface Stern {
  /** Half the beam at the engines. */
  readonly half: number;
  /** The row the passage between them is on. */
  readonly mid: number;
  readonly off: number;
}

/** How broad the ship is at the engines, and where the passage between them goes, so both sides end level. */
function sternFor(engines: readonly Piece[], half: number, split: boolean): Stern | undefined {
  const [port, star] = sidesFor(engines);
  const all = cellsIn(engines);
  let best: Stern | undefined;
  const long = (pieces: readonly Piece[], deep: number) => pieces.reduce((sum, p) => sum + Math.ceil(p.cells / deep), 0);
  const bad = (p: Piece, deep: number) => {
    const columns = Math.ceil(p.cells / deep);
    const over = columns * deep - p.cells;
    return Math.abs(Math.log(p.cells / deep / deep)) + (over === 0 ? 0 : alcove(over, deep - 2, columns - 2) !== undefined ? 0.15 : 0.5);
  };
  for (let h = half; h >= Math.max(4, Math.round(half * 0.5)); h--) {
    for (let mid = -h + 4; mid <= h - 4; mid++) {
      // The lift stands just to port of the middle.
      if (split && mid < 0 && mid > -4) continue;
      const [a, b] = [h + mid - 1, h - mid - 1];
      const gap = long(port, a) - long(star, b);
      const off = [...port.map((p) => bad(p, a)), ...star.map((p) => bad(p, b))].reduce((m, v) => m + v, 0) / engines.length + (gap === 0 ? 0 : 0.1 + (Math.abs(gap) * (gap > 0 ? b : a)) / all) + (1 - h / half) * 0.9 + (h < half && h > half - 2 ? 0.15 : 0) + (Math.abs(mid) / h) * 0.3;
      if (best === undefined || off < best.off) best = { half: h, mid, off };
    }
  }
  return best;
}

/** The drive as two blocks of thrusters standing out from the stern, one each side. False if it makes no such pair. */
function layPods(floor: Floor, drive: Piece, x: number, half: number, tanks: Owner | undefined): boolean {
  const each = drive.cells / 2;
  let best: { high: number; long: number; off: number } | undefined;
  for (let high = 2; high <= half - 1; high++) {
    const long = each / high;
    if (!Number.isInteger(long) || long < 2) continue;
    const off = Math.abs(Math.log(long / high / 0.8)) + (high % 2 === 0 ? 0 : 0.1);
    if (best === undefined || off < best.off) best = { high, long, off };
  }
  if (best === undefined || best.off > 1.3) return false;
  const { high, long } = best;
  const wanted = Math.max(1, Math.min(half - high, Math.round((half + 1 - high) / 2)));
  // Against the stern all along, and somewhere against a room there is a way through from, rather than all on a tank.
  const fits = (y: number) => {
    let ways = 0;
    for (let j = y; j < y + high; j++) {
      const ahead = floor.cells.get(Floor.at(x - 1, j));
      if (ahead === undefined || floor.has(x, j)) return false;
      if (ahead !== tanks) ways += 1;
    }
    return ways >= 2;
  };
  const near = Array.from({ length: half - high }, (_, i) => i + 1)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))
    .find((y) => fits(y) && fits(-y - high));
  if (near === undefined) return false;
  floor.box(drive.owner, x, near, long, high);
  floor.box(drive.owner, x, -near - high, long, high);
  return true;
}

/**
 * The tanks as wings, swept back either side of the ship as far aft as `stern`. False if there is nowhere for them.
 * They stop short of the hold if they can, so it has a side of its own to load by.
 */
function layWings(floor: Floor, fuel: Piece, stern: number, half: number, hold: Owner | undefined): boolean {
  const each = fuel.cells / 2;
  const [bow, body] = [[...floor.cells.keys()].reduce((least, k) => Math.min(least, Floor.of(k)[0]), Infinity), half];
  const root = (x: number, way: SideOf): number => {
    for (let row = body; row > 0; row--) {
      const y = way < 0 ? -row : row - 1;
      // Not on the bow, where the ship's side slants.
      if (floor.has(x, y)) return floor.halves.has(Floor.at(x, y)) ? 0 : row;
    }
    return 0;
  };
  const roots = new Map<number, number>();
  for (let x = bow; x < stern; x++) roots.set(x, Math.min(root(x, -1), root(x, 1)));
  let ahead = Infinity;
  if (hold !== undefined) for (const [key, owner] of floor.cells) if (baseKey(owner) === hold && !floor.halves.has(key)) ahead = Math.min(ahead, Floor.of(key)[0]);
  let best: { span: number; chord: number; slope: 1 | 0.5; over: number; off: number } | undefined;
  for (const slope of [1, 0.5] as const) {
    for (let span = 4; span <= half * 4; span++) {
      const lead = span / slope;
      let area = -(slope === 1 ? (span * span) / 2 : span * span);
      for (let chord = 1; chord <= (stern - bow) * 0.85; chord++) {
        const at = roots.get(stern - chord)!;
        if (at === 0) break;
        area += span + body - at;
        if (chord < lead + 2) continue;
        if (area < each) continue;
        const over = Math.floor(area - each + 1e-9);
        // About as far out as half the ship's length, all told.
        const off = Math.abs(Math.log((span * 2 + body * 2) / (stern - bow) / 0.95)) + (over === 0 ? 0 : 0.1 + over / each) + Math.abs(Math.log(span / chord / 0.8)) * 0.3 + (ahead < Infinity && stern - chord < ahead + 6 ? 1 : 0);
        if (best === undefined || off < best.off) best = { span, chord, slope, over, off };
        break;
      }
    }
  }
  if (best === undefined) return false;
  const { span, chord, slope, over } = best;
  if (over > span / 2) floor.flaw += 0.05;
  const from = stern - chord;
  for (const way of [-1, 1] as const) {
    let left = over;
    for (let x = stern - 1; x >= from; x--) {
      const out = Math.min(span, Math.floor((x - from) * slope) + 1);
      const slanted = (x - from) * slope < span;
      for (let row = body + out - 1; row >= 0; row--) {
        const y = way < 0 ? -1 - row : row;
        if (floor.has(x, y)) break;
        const edge = slanted && row === body + out - 1;
        // What the wing has over comes off the back of its tip.
        if (left > 0 && !edge) {
          left -= 1;
          continue;
        }
        if (edge) {
          const second = slope === 0.5 && (x - from) % 2 === 1;
          floor.halves.set(Floor.at(x, y), slope === 1 ? (way < 0 ? "se" : "ne") : way < 0 ? (second ? "seF" : "sef") : second ? "neF" : "nef");
        }
        floor.cells.set(Floor.at(x, y), fuel.owner);
      }
    }
  }
  return true;
}

/**
 * The big rooms, aft from `from`: bays either side of the passage, the hold
 * right across the ship, then the engines and the drive. `lift` is where a
 * lift should be, near enough, and `bows` where the crew's part ahead ends.
 */
function layMain(floor: Floor, load: Load, from: number, half: number, lift: number | undefined, tight: boolean, shape: ShipShape): void {
  // Bays that would leave one side much longer than the other go right across instead, biggest first.
  let bays = [...load.bays];
  const open: Piece[] = [];
  for (;;) {
    const [port, star] = sidesFor(bays).map(cellsIn) as [number, number];
    if (bays.length === 0 || Math.abs(port - star) <= 0.3 * Math.max(port, star)) break;
    const most = bays.reduce((a, b) => (b.cells > a.cells ? b : a));
    // One too small to reach across is better on its own side.
    if (most.cells / (half * 2) < half * 0.45) break;
    open.push(most);
    bays = bays.filter((b) => b !== most);
  }
  const wide = load.hold !== undefined && load.hold.cells / (half * 2) >= half * 0.5;
  const uneven = (pieces: readonly Piece[]) => Math.abs(cellsIn(sidesFor(pieces)[0]) - cellsIn(sidesFor(pieces)[1]));
  // Rooms too few or too small for sides of their own go in with the engines, ahead of them.
  const small: Piece[] = [];
  if (load.hold !== undefined && !wide) {
    if (bays.length > 0 && uneven([...bays, load.hold]) < uneven(bays)) bays.push(load.hold);
    else small.push(load.hold);
  }
  if (bays.length > 0 && open.length === 0 && !wide && load.engines.length > 0 && uneven(bays) > 0.3 * cellsIn(bays)) {
    small.unshift(...bays);
    bays = [];
  }
  if (load.hold !== undefined && wide) open.push(load.hold);

  const aft = [...small, ...load.engines];
  const tanks = shape === "wings" ? undefined : load.fuel;
  const plan = tanks === undefined && aft.length > 1 ? sternFor(aft, half, lift !== undefined && open.includes(load.hold!)) : undefined;
  const across = floor.across();
  let x = from;
  /** A passage from side to side, for the airlocks, with the lift just off it. Gives where it is clear aft of `at`. */
  const cross = (at: number): number => {
    let clear = at;
    while (floor.has(clear, 0) || floor.has(clear, -1)) clear += 1;
    for (let i = at; i < clear + 2; i++) floor.box(CORRIDOR, i, -floor.edge(i), 1, floor.edge(i) * 2);
    floor.putLift(clear + 2);
    return clear;
  };
  /** Rooms either side of a passage on row `mid`; gives where the passage ends. */
  const flank = (sides: readonly [readonly Piece[], readonly Piece[]], mid = 0): number => {
    const ends = sides.map((pieces, i) => pieces.reduce((at, p) => (tight ? floor.run(p.owner, p.cells, at, floor.side(i === 0 ? -1 : 1, mid)) : floor.square(p.owner, p.cells, at, floor.side(i === 0 ? -1 : 1, mid))), x));
    const end = Math.max(...ends);
    floor.box(CORRIDOR, x, mid - 1, end - x, 2);
    return Math.min(...ends);
  };
  if (bays.length > 0) {
    const sides = sidesFor(bays);
    const long = Math.max(...sides.map(cellsIn)) / (half - 1);
    if (lift !== undefined && lift < x + long - 2) floor.putLift(Math.max(x + 2, Math.round(lift)));
    x = flank(sides);
  }
  /** A hold in two, with the lift and a passage from side to side between them, and one aft through the second to the engines. */
  const split = (piece: Piece, mid: number): number | undefined => {
    let best: { clear: number; nook: number; long: number; over: number; off: number } | undefined;
    let [area, clear] = [0, x];
    const net = half * 2 - 2;
    const reach = piece.cells / (half * 2);
    while (area < piece.cells) {
      const cap = floor.free(clear, across(clear));
      area += cap;
      clear += 1;
      const whole = floor.free(clear, across(clear)) === half * 2 && floor.edge(clear) === half;
      if (!whole || clear - x < 6) continue;
      for (const nook of [2, 4, 6, 8]) {
        const need = Math.ceil(piece.cells - area) + nook * 2;
        const long = Math.ceil(need / net);
        if (long < Math.max(6, nook + 2)) continue;
        const over = long * net - need;
        const off = (Math.abs(clear + 1 - lift!) / reach) * 2.5 + (over === 0 ? 0 : 0.5) + nook * 0.015;
        if (best === undefined || off < best.off) best = { clear, nook, long, over, off };
      }
    }
    if (best === undefined || best.off > 1.2) return undefined;
    for (let i = x; i < best.clear; i++) for (const y of across(i)) floor.box(piece.owner, i, y, 1, 1);
    floor.box(CORRIDOR, best.clear, -half, 2, half * 2);
    floor.putLift(best.clear + 2);
    floor.box(CORRIDOR, best.clear + 2, -3, best.nook, 2);
    const end = best.clear + 2 + best.long;
    floor.box(CORRIDOR, best.clear + 2, mid - 1, best.long, 2);
    for (let i = best.clear + 2, left = best.long * net - best.over - best.nook * 2; i < end; i++) {
      for (const y of across(i)) {
        if (floor.has(i, y) || left <= 0) continue;
        floor.box(piece.owner, i, y, 1, 1);
        left -= 1;
      }
    }
    return best.over === 0 ? end : end - 1;
  };
  /** A room right across the ship, with what is over let into it as a lobby where the passage meets it. */
  const whole = (piece: Piece): number => {
    let front = x;
    while (floor.has(front, 0) && front - x < 6000) front += 1;
    if (!tight && floor.cells.get(Floor.at(front - 1, 0)) === CORRIDOR && floor.cells.get(Floor.at(front - 1, -1)) === CORRIDOR) {
      let [area, end] = [0, x];
      while (area < piece.cells) area += floor.free(end, across(end++));
      const over = Math.floor(area - piece.cells + 1e-9);
      const lobby = over > 0 ? alcove(over, half * 2 - 8, end - front - 4, true) : undefined;
      if (lobby !== undefined) {
        const [p, q] = lobby;
        const spots = Array.from({ length: q }, (_, i) => front + i).flatMap((i) => Array.from({ length: p }, (_, k) => [i, k - p / 2] as const));
        if (spots.every(([i, y]) => !floor.has(i, y) && floor.weight(i, y) === 1)) for (const [i, y] of spots) floor.box(CORRIDOR, i, y, 1, 1);
      }
    }
    return floor.run(piece.owner, piece.cells, x, across);
  };
  let joined = false;
  for (const piece of open) {
    const long = piece.cells / (half * 2);
    if (lift !== undefined && floor.lift === undefined && lift < x + long) {
      const before = Math.round(lift - x);
      if (piece === load.hold && before >= 6 && long - before >= 6) {
        // A long hold is two, with a passage and the lift between them.
        const end = split(piece, plan?.mid ?? 0);
        if (end !== undefined) {
          x = end;
          joined = true;
          continue;
        }
        const first = floor.run(piece.owner, before * half * 2, x, across);
        cross(first);
        let laid = 0;
        for (const [key, owner] of floor.cells) if (owner === piece.owner) laid += floor.weight(...Floor.of(key));
        x = floor.run(piece.owner, piece.cells - Math.floor(laid), x, across);
        continue;
      }
      // Ahead of the room or aft of it, whichever is nearer the middle.
      if (before < long / 2) cross(x);
    }
    x = whole(piece);
  }

  // Aft: the engines either side of a passage, and the drive across the stern.
  const needsLift = lift !== undefined && floor.lift === undefined;
  if (needsLift) cross(x);
  let stern = half;
  const set = tanks === undefined ? undefined : layTanks(floor, tanks, aft, needsLift ? floor.lift! : x, half);
  if (set !== undefined) x = set;
  else if (tanks !== undefined) {
    // Tanks either side, longer on the side with the smaller engines, so both sides end level.
    const [port, star] = sidesFor(aft);
    const by = Math.max(-tanks.cells, Math.min(tanks.cells, cellsIn(star) - cellsIn(port)));
    const first = Math.round((tanks.cells + by) / 2);
    const tank = (cells: number): Piece[] => (cells > 0 ? [{ owner: tanks.owner, cells }] : []);
    x = flank([[...tank(first), ...port], [...tank(tanks.cells - first), ...star]]);
  } else if (aft.length === 1 && load.drive !== undefined) {
    const own = acrossMiddle(aft[0]!.cells, half, 1.6);
    const ahead = floor.edge;
    if (open.length > 0 || needsLift) {
      floor.edge = (i) => Math.min(ahead(i), own);
      x = floor.run(aft[0]!.owner, aft[0]!.cells, x, floor.across());
      stern = own;
    } else x = flank([aft, []]);
  } else if (aft.length > 0) {
    const [port, star] = sidesFor(aft);
    if (plan !== undefined) {
      const { half: beam, mid } = plan;
      const ahead = floor.edge;
      floor.edge = (i) => Math.min(ahead(i), beam);
      // The passage steps across to where the engines leave it.
      if (mid !== 0 && !joined) floor.box(CORRIDOR, x, Math.min(-1, mid - 1), 2, Math.abs(mid) + 2);
      const from = x;
      const end = flank([port, star], mid);
      let last = from;
      for (const key of floor.cells.keys()) last = Math.max(last, Floor.of(key)[0] + 1);
      if (!tight) {
        // Working space astern of the shorter side.
        for (const way of [-1, 1] as const) for (let i = end; i < last; i++) for (const y of floor.side(way, mid)(i)) floor.box(CORRIDOR, i, y, 1, 1);
        x = last;
      } else x = end;
      stern = beam;
    } else x = flank([port, star]);
  }
  floor.stern = x;
  if (load.drive !== undefined) {
    if (layPods(floor, load.drive, x, stern, load.fuel?.owner)) return;
    floor.flaw += 0.04;
    const edge = floor.edge(x);
    const own = Math.max(2, load.drive.cells / (edge * 2) >= 2 ? edge : acrossMiddle(load.drive.cells, edge, 3));
    if (own < edge) {
      while (Array.from({ length: own * 2 }, (_, i) => i - own).some((y) => floor.has(x, y))) x += 1;
      floor.edge = () => own;
    }
    floor.run(load.drive.owner, load.drive.cells, x, floor.across());
  }
}

/**
 * The big rooms shared out where some of the engines are on the crew's decks:
 * those, then the main decks. The hold and the bays stay on the main decks,
 * and the drive and the tanks go wherever they make the decks more even.
 */
function loadsWithCrew(parts: Parts, crew: readonly number[], mainDecks: number, up: readonly Owner[]): Load[] {
  const loads = [...crew, ...Array.from({ length: mainDecks }, () => 0)].map((full) => ({ bays: [] as Piece[], hold: undefined as Piece | undefined, fuel: undefined as Piece | undefined, engines: [] as Piece[], drive: undefined as Piece | undefined, full }));
  type Filling = (typeof loads)[number];
  const [upper, lower] = [loads.slice(0, crew.length), loads.slice(crew.length)];
  /** Poured in like water, to fill the emptiest first, in no part of less than so many cells. */
  const pour = (piece: Piece | undefined, into: readonly Filling[], least: number, put: (load: Filling, piece: Piece) => void) => {
    if (piece === undefined) return;
    const by = [...into].sort((a, b) => a.full - b.full);
    const most = Math.max(1, Math.min(by.length, Math.floor(piece.cells / least)));
    let over = 1;
    const level = (n: number) => (by.slice(0, n).reduce((sum, l) => sum + l.full, 0) + piece.cells) / n;
    while (over < most && level(over + 1) - by[over]!.full >= least) over += 1;
    let left = piece.cells / 4;
    const to = level(over);
    by.slice(0, over).forEach((l, i) => {
      const squares = i === over - 1 ? left : Math.max(0, Math.min(left, Math.round((to - l.full) / 4)));
      if (squares <= 0) return;
      put(l, { ...piece, cells: squares * 4 });
      l.full += squares * 4;
      left -= squares;
    });
  };
  // An engine too big for the crew's decks to take by themselves is on every deck.
  const even = (crew.reduce((sum, n) => sum + n, 0) + cellsIn([...parts.bays, parts.hold, parts.fuel, ...parts.engines, parts.drive])) / loads.length;
  for (const engine of parts.engines) {
    const room = upper.reduce((sum, l) => sum + Math.max(0, even * 1.25 - l.full), 0);
    pour(engine, !up.includes(engine.owner) ? lower : engine.cells <= room ? upper : loads, 160, (l, p) => l.engines.push(p));
  }
  for (const bay of [...parts.bays].sort((a, b) => b.cells - a.cells)) {
    // A berth is a room of its own, but one great store of drones may be on several decks.
    if (!bay.owner.includes("#") && bay.cells > even * 0.5) {
      pour(bay, lower, 240, (l, p) => l.bays.push(p));
      continue;
    }
    const load = lower.reduce((a, b) => (b.full < a.full ? b : a));
    load.bays.push(bay);
    load.full += bay.cells;
  }
  pour(parts.hold, lower, 160, (l, p) => (l.hold = p));
  pour(parts.drive, loads, 48, (l, p) => (l.drive = p));
  pour(parts.fuel, loads, 80, (l, p) => (l.fuel = p));
  return loads;
}

/** The main decks' share of the big rooms, each deck about as full as the next. */
function loadsFor(parts: Parts, decks: number): Load[] {
  if (decks === 1) return [parts];
  const loads = Array.from({ length: decks }, () => ({ bays: [] as Piece[], hold: undefined as Piece | undefined, fuel: undefined as Piece | undefined, engines: [] as Piece[], drive: undefined as Piece | undefined, full: 0 }));
  const emptiest = () => loads.reduce((a, b) => (b.full < a.full ? b : a));
  const everything = cellsIn([...parts.bays, parts.hold, parts.fuel, ...parts.engines, parts.drive]);
  /** One room over several decks, where there is enough of it to be worth having on each. */
  const spread = (piece: Piece, put: (load: (typeof loads)[number], piece: Piece) => void, least: number) => {
    const over = Math.max(1, Math.min(decks, Math.floor(piece.cells / 4 / least)));
    const by = [...loads].sort((a, b) => a.full - b.full).slice(0, over);
    shares(piece.cells / 4, over).forEach((squares, i) => {
      put(by[i]!, { ...piece, cells: squares * 4 });
      by[i]!.full += squares * 4;
    });
  };
  for (const engine of parts.engines) spread(engine, (l, p) => l.engines.push(p), 40);
  if (parts.drive !== undefined) spread(parts.drive, (l, p) => (l.drive = p), 30);
  for (const bay of [...parts.bays].sort((a, b) => b.cells - a.cells)) {
    // A berth is a room of its own, but one great store of drones may be on several decks.
    if (!bay.owner.includes("#") && bay.cells > everything / decks) spread(bay, (l, p) => l.bays.push(p), 60);
    else {
      const load = emptiest();
      load.bays.push(bay);
      load.full += bay.cells;
    }
  }
  /** Poured in like water, to fill the emptiest decks first. */
  const pour = (piece: Piece | undefined, put: (load: (typeof loads)[number], piece: Piece) => void) => {
    if (piece === undefined) return;
    const by = [...loads].sort((a, b) => a.full - b.full);
    let over = 1;
    const level = (n: number) => (by.slice(0, n).reduce((sum, l) => sum + l.full, 0) + piece.cells) / n;
    while (over < decks && level(over) > by[over]!.full) over += 1;
    let left = piece.cells / 4;
    by.slice(0, over).forEach((l, i) => {
      const squares = i === over - 1 ? left : Math.max(0, Math.min(left, Math.round((level(over) - l.full) / 4)));
      if (squares > 0) put(l, { ...piece, cells: squares * 4 });
      left -= squares;
    });
    for (const l of loads) l.full = cellsIn([...l.bays, l.hold, l.fuel, ...l.engines, l.drive]);
  };
  pour(parts.fuel, (l, p) => (l.fuel = p));
  pour(parts.hold, (l, p) => (l.hold = p));
  return loads;
}

interface Try {
  readonly floors: readonly Floor[];
  readonly off: number;
  readonly again?: (wider: number, cut: number, tight?: boolean) => void;
}

/** The big rooms aft of the crew's part of a deck, which ends at `x`. */
function layAft(floor: Floor, load: Load, x: number, { half, lanes, tight, shape }: Choice): void {
  const neck = (LANE / 2) * lanes;
  // The passages come out in the hold if that is next, and otherwise in one across the ship.
  if (lanes > 1 && (tight || load.bays.length > 0 || load.hold === undefined || load.hold.cells < half * half * 2)) {
    const reach = tight ? neck - CABIN : neck;
    floor.box(CORRIDOR, x, -reach, 2, reach * 2);
    x += 2;
  }
  floor.taper(half, x, neck, OUTLINES[shape].slope);
  // The shorter side is made up by the first of the big rooms.
  let short = x;
  while (short > 0 && lanes === 1 && (!floor.has(short - 1, 1) || !floor.has(short - 1, -2))) short -= 1;
  layMain(floor, load, short, half, undefined, tight, shape);
}

/** The ship laid one way. */
function lay(parts: Parts, crewDecks: number, mainDecks: number, choice: Choice): Floor[] {
  const { half, tight, shape } = choice;
  const outline = OUTLINES[shape];
  const lifted = crewDecks + mainDecks > 1;
  if (crewDecks === 0) {
    // One deck: the crew's part ahead, then the big rooms.
    const floor = new Floor();
    const x = layCrew(floor, parts.bridge, parts.crew, parts.mounts, choice, false);
    layAft(floor, parts, x, choice);
    if (shape === "wings" && parts.fuel !== undefined && !layWings(floor, parts.fuel, floor.stern, half, parts.hold?.owner)) return [];
    return [floor];
  }
  const floors: Floor[] = [];
  const wide = parts.crew.reduce((sum, p) => sum + widthOf(p), 0);
  let next = 0;
  let laid = 0;
  const up = choice.up ?? [];
  const crews: { rooms: Piece[]; guns: readonly Piece[] }[] = [];
  for (let deck = 0; deck < crewDecks; deck++) {
    const rooms: Piece[] = [];
    // The top deck has the bridge as well, so it takes fewer rooms.
    const own = (wide * (deck + 1)) / crewDecks;
    while (next < parts.crew.length && (deck === crewDecks - 1 || laid + widthOf(parts.crew[next]!) / 2 <= own)) {
      laid += widthOf(parts.crew[next]!);
      rooms.push(parts.crew[next++]!);
    }
    const pairs = Math.ceil(parts.mounts.length / 2);
    const guns = parts.mounts.slice(Math.ceil((pairs * deck) / crewDecks) * 2, Math.ceil((pairs * (deck + 1)) / crewDecks) * 2);
    crews.push({ rooms, guns });
  }
  // About a fifth again for the passages.
  const loads = up.length === 0 ? [] : loadsWithCrew(parts, crews.map(({ rooms, guns }, i) => cellsIn([...rooms, ...guns, i === 0 ? parts.bridge : undefined]) * 1.2), mainDecks, up);
  /** How far the lift is from the stern, on the crew's deck that reaches furthest aft. */
  let astern = 0;
  for (const [deck, { rooms, guns }] of crews.entries()) {
    const floor = new Floor();
    const load = loads[deck];
    const x = layCrew(floor, deck === 0 ? parts.bridge : undefined, rooms, guns, choice, lifted, load === undefined ? 0 : cellsIn([load.fuel, ...load.engines, load.drive]) / (half * 2));
    if (load !== undefined && cellsIn([load.fuel, ...load.engines, load.drive]) > 0) {
      layAft(floor, load, x, choice);
      astern = Math.max(astern, floor.stern - (floor.lift ?? 0));
    }
    floors.push(floor);
  }
  const winged = shape === "wings" ? parts.fuel : undefined;
  for (const [i, load] of (up.length > 0 ? loads.slice(crewDecks) : loadsFor(winged === undefined ? parts : { ...parts, fuel: undefined }, mainDecks)).entries()) {
    const floor = new Floor();
    // Cut back by whole squares at first, so that what is left over is too.
    floor.taper(half, 0, half - Math.max(0, Math.floor(Math.min(half - 4, half * (1 - outline.bow)) / 2) * 2 + choice.cut), outline.slope);
    const cells = cellsIn([...load.bays, load.hold, load.fuel, ...load.engines, load.drive]);
    const long = cells / (half * 2);
    // The lift is amidships, or where it brings this deck's stern under the one above.
    if (cells > 0) layMain(floor, load, 0, half, up.length === 0 ? long / 2 : Math.max(long * 0.35, Math.min(long * 0.65, long * 1.08 - astern)), tight, shape);
    // One pair of wings on the middle one of the main decks, or as many decks thick as it takes.
    if (winged !== undefined) {
      const body = cellsIn([...parts.bays, parts.hold, ...parts.engines, parts.drive]) / mainDecks;
      const thick = Math.min(mainDecks, Math.ceil(winged.cells / body / 0.9));
      const share = shares(winged.cells / 4, thick)[i - Math.floor((mainDecks - thick + 1) / 2)];
      if (share !== undefined && !layWings(floor, { ...winged, cells: share * 4 }, floor.stern, half, parts.hold?.owner)) return [];
    }
    floors.push(floor);
  }
  // The lifts are one shaft.
  return floors;
}

/**
 * Makes every component come out at its size. The parts of a component along
 * slanted walls are counted together, and can come to a cell or two over: those
 * go to a passage beside it, or off its outside. False if one is short.
 */
function trued(floors: readonly Floor[], wants: ReadonlyMap<string, number>): boolean {
  const laid = new Map<string, number>();
  for (const floor of floors) for (const [key, owner] of floor.cells) if (owner !== CORRIDOR) laid.set(baseKey(owner), (laid.get(baseKey(owner)) ?? 0) + (floor.halves.size === 0 ? 1 : shareOf(floor.halves.get(key))));
  for (const [name, cells] of wants) {
    let over = Math.floor((laid.get(name) ?? 0) + 1e-6) - cells;
    if (over < 0) return false;
    for (const floor of over > 0 ? floors : []) {
      for (const [key, owner] of floor.cells) {
        if (over === 0) break;
        if (owner === CORRIDOR || baseKey(owner) !== name || floor.halves.has(key)) continue;
        const next = [key - 1, key + 1, key - 8192, key + 8192].map((k) => floor.cells.get(k));
        // Out of a corner of it only, so that it stays in one piece.
        if (next.filter((o) => o === owner).length !== 2 || (next[0] === owner) === (next[1] === owner)) continue;
        if (next.includes(CORRIDOR)) floor.cells.set(key, CORRIDOR);
        else if (next.includes(undefined)) floor.cells.delete(key);
        else continue;
        over -= 1;
      }
    }
    if (over > 0) return false;
  }
  return true;
}

/** How far a layout is from a good one: long thin rooms, ragged ones, and a hull too long or too broad. */
function faults(floors: readonly Floor[], most: number, slender: number, tanks: Owner | undefined, balanced: boolean): number {
  let [bad, all] = [0, 0];
  let [corners, rooms, sides, flaws] = [0, 0, 0, 0];
  let [low, high, side] = [Infinity, -Infinity, 0];
  let passage = 0;
  const reach: (readonly [number, number])[] = [];
  const sizes = floors.map((f) => f.cells.size);
  const uneven = balanced ? (Math.max(...sizes) - Math.min(...sizes)) / Math.max(...sizes) : 0;
  for (const floor of floors) {
    let [fore, aft] = [Infinity, -Infinity];
    const boxes = new Map<Owner, [number, number, number, number, number]>();
    for (const [key, owner] of floor.cells) {
      const [x, y] = Floor.of(key);
      all += 1;
      const along = x - (floor.lift ?? 0);
      if (along < low) low = along;
      if (along > high) high = along;
      if (along < fore) fore = along;
      if (along > aft) aft = along;
      if (Math.abs(y + 0.5) > side) side = Math.abs(y + 0.5);
      const [n, s, w, e] = [floor.cells.get(key - 1), floor.cells.get(key + 1), floor.cells.get(key - 8192), floor.cells.get(key + 8192)];
      if ((n !== owner || s !== owner || w !== owner || e !== owner) && !floor.halves.has(key)) {
        // A corner of the room, in or out, at each corner of the cell, and a corner of the ship's side.
        for (const a of [n, s]) {
          for (const b of [w, e]) {
            if (owner !== CORRIDOR && a !== owner && b !== owner) corners += 1;
            if (a === undefined && b === undefined) sides += 1;
          }
        }
      }
      if (owner === CORRIDOR) {
        passage += 1;
        continue;
      }
      const b = boxes.get(owner);
      if (b === undefined) boxes.set(owner, [x, x, y, y, 1]);
      else {
        if (x < b[0]) b[0] = x;
        if (x > b[1]) b[1] = x;
        if (y < b[2]) b[2] = y;
        if (y > b[3]) b[3] = y;
        b[4] += 1;
      }
    }
    reach.push([fore, aft]);
    rooms += boxes.size;
    flaws += floor.flaw;
    for (const [owner, [x0, x1, y0, y1, n]] of boxes) {
      // Tanks go round what is in them.
      if (owner === tanks) continue;
      const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
      const thin = Math.max(0, Math.log(Math.max(w / h, h / w) / 2));
      bad += n * (thin + (1 - n / (w * h)));
    }
  }
  const shape = Math.abs(Math.log((high - low + 1) / (side * 2 + 1) / slender));
  // Crew's decks that stand out past the main deck, ahead or astern.
  const [fore, aft] = reach.at(-1)!;
  const over = reach.reduce((most, r) => Math.max(most, fore - r[0] + Math.max(0, r[1] - aft), r[1] - aft), 0) / (high - low + 1);
  // A lift a long way from amidships on any deck.
  const adrift = balanced ? reach.reduce((most, [a, b]) => Math.max(most, Math.abs(-a / (b - a) - 0.5) - 0.12), 0) : 0;
  // Four corners to a room, and every two more are a jog in a wall.
  return bad / all + (Math.max(0, corners - rooms * 4) / Math.max(4, rooms)) * 0.12 + (Math.max(0, sides / floors.length - 6) / 60) * 0.5 + flaws + adrift * 2 + Math.max(0, over - 0.12) * 1.5 + Math.max(0, uneven - 0.2) * 3 + shape * 0.5 + (passage / all) * 0.5 + (all / 4 > most ? (balanced ? 4 : 0.4) + ((all / 4 - most) / most) * 20 : 0);
}

/** Squares a ship's plan may have at most, with its fuel or without. FP 5.3. */
function mostSquares(manifest: Manifest, withFuel: boolean): number {
  const left = manifest.components.reduce((sum, c) => sum + (c.required || (withFuel && c.group === "fuel") ? 0 : c.target), 0);
  return Math.floor(((manifest.usableTons - manifest.offPlanTons) * SQUARES_PER_TON - left) * 1.1);
}

const squaresIn = (parts: Parts): number => cellsIn([parts.bridge, ...parts.crew, ...parts.mounts, ...parts.bays, parts.hold, parts.fuel, ...parts.engines, parts.drive]) / 4;

/**
 * The number of decks Suggest a layout offers for a ship: a small one is all on
 * one, and a bigger one grows taller as it grows longer and broader. FP 7.9.
 */
export function suggestedDecks(manifest: Manifest, wantedShape?: LayoutShape): number {
  const squares = squaresIn(partsOf(manifest, false));
  const shape = wantedShape ?? shapeOf(manifest);
  if (isStationShape(shape)) return stationDecks(shape, squares);
  if (shape === "sphere") return ballDecks(squaresIn(partsOf(manifest, true)));
  return Math.max(1, Math.min(20, Math.round(Math.sqrt(squares / 350))));
}

/** Whether there is too much of it to lay out, in that shape or the one that suits it. FP 7.9.6. */
export function tooBigToLay(manifest: Manifest, wantedShape?: LayoutShape): boolean {
  return squaresIn(partsOf(manifest, true)) > ((wantedShape ?? shapeOf(manifest)) === "sphere" ? LARGEST_BALL : LARGEST);
}

/** The shape that suits it: a ship's by its hull, and a station's by its hull and whether there is enough of it for a wheel. */
function shapeOf(manifest: Manifest): LayoutShape {
  if (manifest.station !== true) return manifest.configuration === "streamlined" ? "taper" : manifest.configuration === "sphere" && canBeBall(manifest) ? "sphere" : "box";
  if (manifest.configuration === "sphere") return "mushroom";
  return manifest.configuration === "dispersedStructure" && manifest.usableTons >= 5_000 ? "wheel" : "cube";
}

/** What a station has to lay, from command at the top to the plant at the bottom. FP 7.9.7. */
function itemsOf(manifest: Manifest, parts: Parts): Item[] {
  const labels = new Map(manifest.components.map((c) => [c.key, c]));
  const order = (owner: Owner): number => {
    const c = labels.get(baseKey(owner));
    const label = c?.label ?? "";
    if (c?.key === "commonAreas") return 1;
    if (/^Residential/.test(label)) return 2;
    if (/^Commercial/.test(label)) return 3;
    if (c?.group === "craft") return 5;
    if (/^(Docking Facility|Shipyard)/.test(label)) return 6;
    return /Refinery|Refined|Smelter|Manufacturing|Fuel/.test(label) ? 8 : 4;
  };
  // A concourse can be any part of the common areas, so they go in as one.
  const bays = new Map<Owner, Piece>();
  for (const bay of parts.bays) {
    const owner = baseKey(bay.owner) === "commonAreas" ? "commonAreas" : bay.owner;
    bays.set(owner, { owner, cells: (bays.get(owner)?.cells ?? 0) + bay.cells });
  }
  const big = (piece: Piece | undefined): Item[] => (piece === undefined ? [] : [{ owner: piece.owner, cells: piece.cells, small: false, splits: !piece.owner.includes("#") && piece !== parts.bridge && labels.get(piece.owner)?.group !== "craft" }]);
  const halls = [...bays.values()].sort((a, b) => order(a.owner) - order(b.owner));
  return [
    ...big(parts.bridge),
    ...[...parts.crew, ...parts.mounts].map((p): Item => ({ owner: p.owner, cells: p.cells, small: true, splits: false, ...(p.shape === undefined ? {} : { shape: p.shape }) })),
    ...halls.filter((b) => order(b.owner) < 7).flatMap(big),
    ...big(parts.hold),
    ...halls.filter((b) => order(b.owner) >= 7).flatMap(big),
    ...big(parts.fuel),
    ...parts.engines.flatMap(big),
    ...big(parts.drive),
  ];
}

/** A suggested plan for the manifest, keeping what the old plan remembered. */
export function suggestLayout(manifest: Manifest, remembered: FloorPlan["remembered"] = {}, deckCount?: number, withFuel = false, wantedShape?: LayoutShape): FloorPlan {
  const shape = wantedShape ?? shapeOf(manifest);
  if (isStationShape(shape)) {
    const laid = layStation(shape, itemsOf(manifest, partsOf(manifest, withFuel)), deckCount ?? suggestedDecks(manifest, shape), mostSquares(manifest, withFuel) * 4);
    // Too little of it, or too few decks, for a shape like that.
    if (laid === undefined) return suggestLayout(manifest, remembered, deckCount, withFuel, "box");
    return { version: PLAN_VERSION, ...laid, tiles: [], remembered };
  }
  if (shape === "sphere") {
    const laid = canBeBall(manifest) ? layBallShip(manifest.components, deckCount ?? suggestedDecks(manifest, shape)) : undefined;
    if (laid === undefined) return suggestLayout(manifest, remembered, undefined, withFuel, "box");
    return { version: PLAN_VERSION, ...laid, tiles: [], remembered, exterior: { style: "sphere" } };
  }
  const { slender, lanes: mostLanes } = OUTLINES[shape];
  // Wings are tanks, so a winged ship has its fuel drawn.
  const parts = partsOf(manifest, withFuel || shape === "wings");
  const squares = squaresIn(parts);
  const wanted = Math.max(1, deckCount ?? suggestedDecks(manifest, shape));
  const crewArea = cellsIn([parts.bridge, ...parts.crew, ...parts.mounts]) / 4;
  const wings = shape === "wings" ? (parts.fuel?.cells ?? 0) / 4 : 0;
  const mainArea = squares - crewArea - wings;
  // No more decks than there is anything to put on.
  const used = Math.max(1, Math.min(wanted, Math.floor(squares / LEAST_DECK)));
  const most = mostSquares(manifest, parts.fuel !== undefined);

  let best: Try | undefined;
  const consider = (crewDecks: number, mainDecks: number, choice: Choice) => {
    const floors = lay(parts, crewDecks, mainDecks, choice);
    if (floors.length === 0 || floors.some((f) => f.cells.size === 0)) return;
    if (!trued(floors, wants)) return;
    // A long thin neck ahead of the engines is for a tube.
    const neck = shape === "tube" || (choice.up ?? []).length === 0 ? 0 : Math.max(0, 1 - ((LANE / 2) * choice.lanes) / choice.half) * 0.2;
    const off = faults(floors, most, wings > 0 ? 1.05 : slender, parts.fuel?.owner, ups.length > 1) + neck;
    if (best === undefined || off < best.off) best = { floors, off, again: (wider, cut, tight = choice.tight) => consider(crewDecks, mainDecks, { ...choice, half: choice.half + wider, cut, tight }) };
  };
  const wants = new Map<string, number>();
  for (const p of [parts.bridge, ...parts.crew, ...parts.mounts, ...parts.bays, parts.hold, parts.fuel, ...parts.engines, parts.drive]) if (p !== undefined) wants.set(baseKey(p.owner), (wants.get(baseKey(p.owner)) ?? 0) + p.cells);
  const long = parts.crew.reduce((sum, p) => sum + widthOf(p), 0) / 2 + parts.mounts.length;
  const few = squares > 6000;
  // Some of the engines aft of the crew, which evens the decks up: any of them, or none.
  const engines = [...new Set(parts.engines.map((e) => e.owner))].slice(0, 3);
  const ups: (readonly Owner[])[] = manifest.station === true || shape === "wings" || engines.length === 0 ? [[]] : few ? [[], engines] : Array.from({ length: 2 ** engines.length }, (_, n) => engines.filter((_e, i) => (n >> i) % 2 === 1));
  // A station's decks are all about as full as one another, however little of it is its crew's.
  const even = manifest.station === true ? Math.max(1, Math.min(used - 1, Math.round((used * crewArea) / squares))) : undefined;
  if (used > 1) {
    for (let crewDecks = even ?? 1; crewDecks <= (even ?? used - 1); crewDecks++) {
      const mainDecks = used - crewDecks;
      for (const up of ups) {
        // The crew needs only so many decks if there is to be room aft of them, and a big ship is slow to try every way.
        if (up.length > 0 && crewDecks > Math.ceil((crewArea * 1.2 * used) / squares) + (few ? 1 : 0)) continue;
        // With engines up there the decks are all about as big as one another.
        const beam = Math.sqrt((up.length > 0 ? squares / used : mainArea / mainDecks) / slender);
        for (const lanes of [1, 2, 3, 4].slice(0, mostLanes)) {
          // Only where the crew's decks come out about as long as the main ones, or somewhat shorter.
          const ratio = long / 2 / lanes / crewDecks / (beam * slender);
          if (even === undefined && few && (ratio > 1.4 || (up.length === 0 && ratio < 0.3))) continue;
          if (even === undefined && lanes > 1 && ratio < (up.length > 0 ? 0.15 : 0.3)) continue;
          // Every breadth near the wanted one, since a square more or less is what makes the rooms come out exact.
          const [least, broad] = few ? [Math.round(beam), Math.round(beam)] : [Math.floor(beam * 0.8), Math.ceil(beam * 1.25)];
          for (let half = Math.max(7, least); half <= Math.max(7, broad); half += up.length > 0 && squares > 2000 ? 2 : 1) {
            for (const tight of few ? [false] : [false, true]) consider(crewDecks, mainDecks, { lanes, half, tight, shape, cut: 0, up });
          }
        }
      }
    }
  }
  if (best === undefined && few && shape !== "box") return suggestLayout(manifest, remembered, deckCount, withFuel, "box");
  if (best === undefined) {
    const beam = Math.sqrt((squares - wings) / slender);
    for (const lanes of used > 1 ? [1] : [1, 2, 3, 4].slice(0, mostLanes)) {
      const least = (LANE / 2) * lanes;
      for (let half = Math.max(least, Math.floor(beam * 0.6)); half <= Math.max(least, Math.ceil(beam * 1.5)); half++) {
        for (const tight of [false, true]) consider(used > 1 ? 1 : 0, used > 1 ? used - 1 : 1, { lanes, half, tight, shape, cut: 0 });
      }
    }
  }
  // The bow cut back a little more or less, where that makes the rooms in it come out exact.
  const again = (best as Try | undefined)?.again;
  if (again !== undefined) for (const [wider, cut] of few ? ([[0, 2], [1, 0], [-1, 0], [1, 2]] as const) : ([-4, -3, -2, -1, 1, 2, 3, 4] as const).map((c) => [0, c] as const)) again(wider, cut);
  if (few) again?.(0, 0, true);
  if (best === undefined && shape !== "box") return suggestLayout(manifest, remembered, deckCount, withFuel, "box");
  const { floors } = best ?? { floors: lay({ ...parts, fuel: withFuel ? parts.fuel : undefined }, 0, 1, { lanes: 1, half: 7, tight: true, shape: "box", cut: 0 }) };

  // Every deck's lift is over the next, and the whole ship starts from the page's top left corner.
  const offset = (f: Floor) => -(f.lift ?? 0);
  let [left, top] = [Infinity, Infinity];
  for (const f of floors) {
    for (const key of f.cells.keys()) {
      const [x, y] = Floor.of(key);
      left = Math.min(left, x + offset(f));
      top = Math.min(top, y);
    }
  }
  // The lift stands on whole squares.
  if (left % 2 !== 0) left -= 1;
  if (Math.abs(top % 2) !== 1) top -= 1;
  const fixtures: Fixture[] = [];
  const decks: Deck[] = Array.from({ length: wanted }, (_, i) => {
    const f = floors[i];
    const cells: Record<string, Owner> = {};
    if (f !== undefined) {
      for (const [key, owner] of f.cells) {
        const [x, y] = Floor.of(key);
        cells[cellKey((x + offset(f) - left) / 2, (y - top) / 2, f.halves.get(key))] = owner;
      }
      if (f.lift !== undefined) fixtures.push({ kind: "lift", deck: i, x: -left / 2, y: (-3 - top) / 2, rotation: 0 });
    }
    return { name: `Deck ${i + 1}`, cells };
  });
  return { version: PLAN_VERSION, decks, fixtures, tiles: [], remembered };
}
