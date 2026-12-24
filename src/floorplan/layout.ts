/**
 * A first layout suggested from the manifest. FloorPlanSpec 7.9.
 *
 * The ship is laid out as ships are. The crew's part has the bridge across the
 * bow and small rooms three squares deep either side of a passage; the main
 * part has the big rooms: bays and berths, a hold the full width of the ship,
 * and the drives across the stern. A ship of one deck has the one ahead of the
 * other; a bigger one has the crew's decks on top of the main ones, with a
 * lift amidships through them all.
 *
 * Several ways of laying the ship are tried, wider and narrower, and the one
 * whose rooms and hull have the best shapes is kept.
 *
 * It lays floors and the lifts between decks: no doors, which are the
 * designer's to place, and no library pieces. Where a component is plainly one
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
import type { Deck, Fixture, FloorPlan, Owner } from "./plan";
import { CORRIDOR, PLAN_VERSION, cellKey, instanceOwner } from "./plan";
import { symbolById } from "./symbols";

/** How deep the crew's rooms are, back from the passage: a stateroom's three squares. */
const CABIN = 6;
/** A passage with a row of rooms either side, across the ship. */
const LANE = CABIN * 2 + 2;
/** Squares over which a room is one of the big ones, on the main deck. */
const BIG = 36;
/** Squares over which a lounge or a freezer of low berths is made into two. */
const LOUNGE = 24;
/** Length for beam the hull is drawn towards. */
const SLENDER = 2.6;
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

/** One deck as it is laid. */
class Floor {
  readonly cells = new Map<number, Owner>();
  /** Where the lift stands, once it does. */
  lift: number | undefined;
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
        if (left === 0) return i;
        this.cells.set(Floor.at(i, y), owner);
        left -= 1;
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

/** The bridge across the bow, then rooms either side of a passage, or of several. Gives where it ends. */
function layCrew(floor: Floor, bridge: Piece | undefined, rooms: readonly Piece[], mounts: readonly Piece[], choice: Choice, lift: boolean): number {
  const { lanes, tight } = choice;
  const top = (-LANE / 2) * lanes;
  if (bridge !== undefined) {
    const half = acrossMiddle(bridge.cells, (LANE / 2) * lanes, 1.2);
    const long = Math.ceil(bridge.cells / (half * 2));
    // What does not make a whole column is ahead, in the middle of the bow.
    let left = bridge.cells;
    for (let x = -1; x >= -long; x--) for (let i = 0; i < half * 2 && left > 0; i++, left--) floor.box(bridge.owner, x, i % 2 === 0 ? i / 2 : -(i + 1) / 2, 1, 1);
  }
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
  const middle = start + groups.flat().reduce((sum, p) => sum + widthOf(p), 0) / rows.length / 2;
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
    const back = tight && !inner ? 0 : CABIN - deep >= 2 ? CABIN - deep : 0;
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
  if (!tight) for (const r of rows) if (!outer.includes(r)) floor.box(CORRIDOR, r.x, r.way < 0 ? r.y - CABIN : r.y + 2, end - r.x, CABIN);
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

/**
 * The big rooms, aft from `from`: bays either side of the passage, the hold
 * right across the ship, then the engines and the drive. `lift` is where a
 * lift should be, near enough, and `bows` where the crew's part ahead ends.
 */
function layMain(floor: Floor, load: Load, from: number, half: number, lift: number | undefined, bows = from): void {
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
    const ends = sides.map((pieces, i) => pieces.reduce((at, p) => floor.run(p.owner, p.cells, at, floor.side(i === 0 ? -1 : 1, mid)), x));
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
  for (const piece of open) {
    const long = piece.cells / (half * 2);
    if (lift !== undefined && floor.lift === undefined && lift < x + long) {
      const before = Math.round(lift - x);
      if (piece === load.hold && before >= 6 && long - before >= 6) {
        // A long hold is two, with a passage and the lift between them.
        const first = floor.run(piece.owner, before * half * 2, x, floor.across());
        cross(first);
        const laid = [...floor.cells.values()].reduce((sum, o) => sum + (o === piece.owner ? 1 : 0), 0);
        x = floor.run(piece.owner, piece.cells - laid, x, floor.across());
        continue;
      }
      // Ahead of the room or aft of it, whichever is nearer the middle.
      if (before < long / 2) cross(x);
    }
    x = floor.run(piece.owner, piece.cells, x, floor.across());
  }

  // Aft: the engines either side of a passage, and the drive across the stern.
  const engines = [...small, ...load.engines];
  const needsLift = lift !== undefined && floor.lift === undefined;
  if (needsLift) cross(x);
  if (load.fuel !== undefined) {
    // Tanks either side, longer on the side with the smaller engines, so both sides end level.
    const [port, star] = sidesFor(engines);
    const by = Math.max(-load.fuel.cells, Math.min(load.fuel.cells, cellsIn(star) - cellsIn(port)));
    const first = Math.round((load.fuel.cells + by) / 2);
    const tank = (cells: number): Piece[] => (cells > 0 ? [{ owner: load.fuel!.owner, cells }] : []);
    x = flank([[...tank(first), ...port], [...tank(load.fuel.cells - first), ...star]]);
  } else if (engines.length === 1 && load.drive !== undefined) {
    const own = acrossMiddle(engines[0]!.cells, half, 1.6);
    const ahead = floor.edge;
    const at = x;
    floor.edge = (i) => (i < at ? ahead(i) : Math.max(own, half - 0));
    if (open.length > 0 || needsLift) {
      floor.edge = () => own;
      x = floor.run(engines[0]!.owner, engines[0]!.cells, x, floor.across());
    } else x = flank([engines, []]);
  } else if (engines.length > 0) {
    const [port, star] = sidesFor(engines);
    const [a, b] = [cellsIn(port), cellsIn(star)];
    let best = { half, mid: 0, off: Infinity };
    const drive = load.drive?.cells ?? 0;
    for (let h = half; h >= Math.max(4, Math.round(half * 0.5)); h--) {
      for (let mid = -h + 4; mid <= h - 4; mid++) {
        const [deepA, deepB] = [h + mid - 1, h - mid - 1];
        const shape = (cells: number, deep: number) => Math.abs(Math.log(cells / deep / deep));
        const gap = Math.abs(a / deepA - b / deepB);
        const off = [...port.map((p) => shape(p.cells, deepA)), ...star.map((p) => shape(p.cells, deepB))].reduce((m, v) => m + v, 0) / engines.length + gap * 0.35 + (1 - h / half) * 0.9 + (Math.abs(mid) / h) * 0.3 + (drive > 0 && drive / (h * 2) < 2 ? 0.4 : 0);
        if (off < best.off) best = { half: h, mid, off };
      }
    }
    if (Number.isFinite(best.off)) {
      const [ahead, at] = [floor.edge, x];
      const clear = bows;
      floor.edge = (i) => (i < clear && i >= at ? Math.min(ahead(i), best.half) : best.half);
      // The passage steps across to where the engines leave it.
      if (best.mid !== 0) floor.box(CORRIDOR, x, Math.min(-1, best.mid - 1), 2, Math.abs(best.mid) + 2);
      const end = x;
      x = flank([port, star], best.mid);
      if (Math.abs(a / (best.half + best.mid - 1) - b / (best.half - best.mid - 1)) < 1.5) x = Math.max(x, end);
    } else x = flank([port, star]);
  }
  if (load.drive !== undefined) {
    const edge = floor.edge(x);
    const own = Math.max(2, load.drive.cells / (edge * 2) >= 2 ? edge : acrossMiddle(load.drive.cells, edge, 3));
    if (own < edge) {
      while (Array.from({ length: own * 2 }, (_, i) => i - own).some((y) => floor.has(x, y))) x += 1;
      floor.edge = () => own;
    }
    floor.run(load.drive.owner, load.drive.cells, x, floor.across());
  }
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

/** How far out the main deck reaches at each x: the bow narrows, more on a hull meant for air. */
function bowOf(half: number, from: number, start: number, streamlined: boolean): (x: number) => number {
  const slope = streamlined ? 0.5 : 1;
  return (x) => Math.max(2, Math.min(half, Math.floor(start + Math.max(0, x - from) * slope)));
}

interface Try {
  readonly floors: readonly Floor[];
  readonly off: number;
}

/** The ship laid one way. */
function lay(manifest: Manifest, parts: Parts, crewDecks: number, mainDecks: number, choice: Choice): Floor[] {
  const { half, lanes } = choice;
  const streamlined = manifest.configuration === "streamlined";
  const lifted = crewDecks + mainDecks > 1;
  if (crewDecks === 0) {
    // One deck: the crew's part ahead, then the big rooms.
    const floor = new Floor();
    let x = layCrew(floor, parts.bridge, parts.crew, parts.mounts, choice, false);
    const neck = (LANE / 2) * lanes;
    if (lanes > 1) {
      floor.box(CORRIDOR, x, -neck + CABIN, 2, neck * 2 - CABIN * 2);
      x += 2;
    }
    floor.edge = bowOf(half, x, neck, streamlined);
    // The shorter side is made up by the first of the big rooms.
    let short = x;
    while (short > 0 && lanes === 1 && (!floor.has(short - 1, 1) || !floor.has(short - 1, -2))) short -= 1;
    layMain(floor, parts, short, half, undefined, x);
    return [floor];
  }
  const floors: Floor[] = [];
  const wide = parts.crew.reduce((sum, p) => sum + widthOf(p), 0);
  let next = 0;
  let laid = 0;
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
    const floor = new Floor();
    layCrew(floor, deck === 0 ? parts.bridge : undefined, rooms, guns, choice, lifted);
    floors.push(floor);
  }
  for (const load of loadsFor(parts, mainDecks)) {
    const floor = new Floor();
    const start = Math.max(5, Math.round(half * (streamlined ? 0.4 : 0.6)));
    floor.edge = bowOf(half, 0, start, streamlined);
    const cells = cellsIn([...load.bays, load.hold, load.fuel, ...load.engines, load.drive]);
    if (cells > 0) layMain(floor, load, 0, half, cells / (half * 2) / 2);
    floors.push(floor);
  }
  // The lifts are one shaft.
  return floors;
}

/** How far a layout is from a good one: long thin rooms, ragged ones, and a hull too long or too broad. */
function faults(floors: readonly Floor[], most: number): number {
  let [bad, all] = [0, 0];
  let [low, high, side] = [Infinity, -Infinity, 0];
  let passage = 0;
  const reach: (readonly [number, number])[] = [];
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
    for (const [x0, x1, y0, y1, n] of boxes.values()) {
      const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
      const thin = Math.max(0, Math.log(Math.max(w / h, h / w) / 2));
      bad += n * (thin + (1 - n / (w * h)));
    }
  }
  const shape = Math.abs(Math.log((high - low + 1) / (side * 2 + 1) / SLENDER));
  // Crew's decks that stand out past the main deck, ahead or astern.
  const [fore, aft] = reach.at(-1)!;
  const over = reach.reduce((most, r) => Math.max(most, fore - r[0] + Math.max(0, r[1] - aft), r[1] - aft), 0) / (high - low + 1);
  return bad / all + Math.max(0, over - 0.12) * 1.5 + shape * 0.5 + (passage / all) * 0.5 + (all / 4 > most ? 0.4 + ((all / 4 - most) / most) * 20 : 0);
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
export function suggestedDecks(manifest: Manifest): number {
  const squares = squaresIn(partsOf(manifest, false));
  return Math.max(1, Math.min(20, Math.round(Math.sqrt(squares / 350))));
}

/** A suggested plan for the manifest, keeping what the old plan remembered. */
export function suggestLayout(manifest: Manifest, remembered: FloorPlan["remembered"] = {}, deckCount?: number, withFuel = false): FloorPlan {
  const parts = partsOf(manifest, withFuel);
  const squares = squaresIn(parts);
  const wanted = Math.max(1, deckCount ?? suggestedDecks(manifest));
  const crewArea = cellsIn([parts.bridge, ...parts.crew, ...parts.mounts]) / 4;
  const mainArea = squares - crewArea;
  // No more decks than there is anything to put on.
  const used = Math.max(1, Math.min(wanted, Math.floor(squares / LEAST_DECK)));
  const most = mostSquares(manifest, withFuel);

  let best: Try | undefined;
  const consider = (crewDecks: number, mainDecks: number, choice: Choice) => {
    const floors = lay(manifest, parts, crewDecks, mainDecks, choice);
    if (floors.some((f) => f.cells.size === 0)) return;
    const off = faults(floors, most);
    if (best === undefined || off < best.off) best = { floors, off };
  };
  const long = parts.crew.reduce((sum, p) => sum + widthOf(p), 0) / 2 + parts.mounts.length;
  const few = squares > 6000;
  if (used > 1) {
    for (let crewDecks = 1; crewDecks < used; crewDecks++) {
      const mainDecks = used - crewDecks;
      const beam = Math.sqrt((mainArea / mainDecks) / SLENDER);
      for (const lanes of [1, 2, 3, 4]) {
        // Only where the crew's decks come out about as long as the main ones, or somewhat shorter.
        const ratio = long / 2 / lanes / crewDecks / (beam * SLENDER);
        if (few && (ratio > 1.4 || ratio < 0.3)) continue;
        if (lanes > 1 && ratio < 0.3) continue;
        for (const by of few ? [1] : [0.8, 0.9, 1, 1.12, 1.25]) {
          const half = Math.max(7, Math.round(beam * by));
          for (const tight of few ? [false] : [false, true]) consider(crewDecks, mainDecks, { lanes, half, tight });
        }
      }
    }
  }
  if (best === undefined) {
    const beam = Math.sqrt(squares / SLENDER);
    for (const lanes of used > 1 ? [1] : [1, 2, 3, 4]) {
      for (const by of [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5]) {
        for (const tight of [false, true]) consider(used > 1 ? 1 : 0, used > 1 ? used - 1 : 1, { lanes, half: Math.max((LANE / 2) * lanes, Math.round(beam * by)), tight });
      }
    }
  }
  const { floors } = best ?? { floors: lay(manifest, parts, 0, 1, { lanes: 1, half: 7, tight: true }) };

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
        cells[cellKey((x + offset(f) - left) / 2, (y - top) / 2)] = owner;
      }
      if (f.lift !== undefined) fixtures.push({ kind: "lift", deck: i, x: -left / 2, y: (-3 - top) / 2, rotation: 0 });
    }
    return { name: `Deck ${i + 1}`, cells };
  });
  return { version: PLAN_VERSION, decks, fixtures, tiles: [], remembered };
}
