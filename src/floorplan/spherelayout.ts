/**
 * A suggested layout for a big ship that is a ball. FloorPlanSpec 7.9.8.
 *
 * Decks one over another, each an octagon as broad as the ball is there. A
 * spinal mount runs through the middle from the bow to the drives, in a casing
 * of its bulkheads. The drives and the plant are slabs across the stern, the
 * same on every deck. The crew is over the gun, the craft are under it with
 * their tubes out through the stern, the hold is under them, and everything
 * else is tanks, with the bays and turrets round the outside.
 *
 * Each half of a deck, ahead of the passage across the middle of it and aft of
 * it, is rows with a passage along one side of each. A room is so many columns
 * of its row, which is what makes it come out at its size.
 *
 * Everything here is in half squares, from the middle of the ship: x aft, y to
 * starboard, z down. An area is in cells, four to the square.
 */

import type { Component } from "./manifest";
import type { Deck, Fixture, Half, Owner } from "./plan";
import { CORRIDOR, cellKey, instanceOwner } from "./plan";

/** Cells a deck is high, at three metres. */
const HIGH = 4;
/** How deep a row of tanks, bays or drives is: a small bay is ten squares by ten. */
const DEEP = 20;
/** And of cabins. */
const CABIN = 6;
/** And of the berths of craft. */
const BERTH = 16;
/** And of the tubes and decks they come and go by. */
const TUBE = 32;
/** An octagon's sides are so far out, for a circle of its area. */
const APOTHEM = Math.sqrt(Math.PI / (8 * (Math.SQRT2 - 1)));
/** Cells of armoured bulkhead each side of a gun. */
const CASING = 4;
/** The least a ship laid out like this has to be, in squares: under it the rows are too deep for the decks. */
export const LEAST_BALL = 40_000;

const VOID = 0;
const FREE = 1;
const PASSAGE = 2;

interface Lot {
  readonly id: number;
  readonly cells: number;
  /** Along the passage and back from it, for a small room with a shape of its own. */
  readonly shape?: readonly [number, number];
}

/** A row of rooms: from `near` to `far` out from the middle, on one side of it. */
interface Row {
  readonly deck: Floor;
  readonly side: -1 | 1;
  readonly near: number;
  readonly far: number;
  /** Which edge of it the passage is on, or neither for a tank against the hull. */
  readonly passage: "near" | "far" | undefined;
  /** -1 ahead of the middle, 1 aft of it. */
  readonly end: -1 | 1;
}

/** One deck: whose every cell is. */
class Floor {
  readonly grid: Int16Array;
  readonly limit: number;
  /** Rows out to the furthest passage each side, ahead and aft. */
  readonly reach = { "-1": 0, "1": 0 };
  readonly rows: Row[] = [];
  constructor(
    readonly level: number,
    readonly out: number,
  ) {
    let corner = Math.round(out * (Math.SQRT2 - 1));
    if ((out + corner) % 2 !== 0) corner += 1;
    this.limit = out + corner;
    this.grid = new Int16Array(4 * out * out);
    for (let y = -out; y < out; y++) for (let x = -out; x < out; x++) if (this.share(x, y) > 0) this.set(x, y, FREE);
  }
  private index(x: number, y: number): number {
    return (y + this.out) * this.out * 2 + x + this.out;
  }
  /** How much of a cell is inside: the walls at the corners cut some in half. */
  share(x: number, y: number): number {
    if (x < -this.out || x >= this.out || y < -this.out || y >= this.out) return 0;
    const far = (x < 0 ? -x - 1 : x) + (y < 0 ? -y - 1 : y) + 1;
    return far < this.limit ? 1 : far === this.limit ? 0.5 : 0;
  }
  half(x: number, y: number): Half | undefined {
    return this.share(x, y) === 0.5 ? (x < 0 ? (y < 0 ? "se" : "ne") : y < 0 ? "sw" : "nw") : undefined;
  }
  get(x: number, y: number): number {
    return x < -this.out || x >= this.out || y < -this.out || y >= this.out ? VOID : this.grid[this.index(x, y)]!;
  }
  set(x: number, y: number, id: number): void {
    this.grid[this.index(x, y)] = id;
  }
  /** Passage over whatever of a box is free. */
  way(x0: number, x1: number, y0: number, y1: number): void {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (this.get(x, y) === FREE) this.set(x, y, PASSAGE);
  }
}

/** Which row of the page a row so far out is on. */
const rowOf = (side: -1 | 1, out: number): number => (side > 0 ? out : -out - 1);

/** What is free of one column of a row, from its passage back. */
function column(row: Row, x: number): number[] {
  const out: number[] = [];
  for (let i = row.near; i < row.far; i++) {
    const y = rowOf(row.side, row.passage === "far" ? row.near + row.far - 1 - i : i);
    if (row.deck.get(x, y) === FREE) out.push(y);
  }
  return out;
}
const sizeOf = (row: Row, x: number, ys: readonly number[]): number => ys.reduce((sum, y) => sum + row.deck.share(x, y), 0);

/** A row's columns, from the hull in, or from the middle out. */
function columnsOf(row: Row, from: "hull" | "middle"): number[] {
  const all = row.end < 0 ? Array.from({ length: row.deck.out }, (_, i) => -row.deck.out + i) : Array.from({ length: row.deck.out }, (_, i) => row.deck.out - 1 - i);
  return from === "hull" ? all : all.reverse();
}

/** One room of a row, if it comes out exact there in whole columns: how many of them, from the first with room in it. */
function fits(row: Row, xs: readonly number[], start: number, cells: number): number | undefined {
  let sum = 0;
  for (let i = start; i < xs.length; i++) {
    const size = sizeOf(row, xs[i]!, column(row, xs[i]!));
    if (size === 0) return undefined;
    sum += size;
    if (sum === cells) return i + 1 - start;
    if (sum > cells) return undefined;
  }
  return undefined;
}

/** Things to lay in rows one after another, each in the first there is room for it in. */
class Filler {
  private readonly rows: { readonly row: Row; readonly xs: readonly number[]; at: number }[];
  /** Sizes there was no room for, so that they are not looked for again. */
  private readonly full = new Set<number>();
  constructor(rows: readonly Row[], from: "hull" | "middle") {
    this.rows = rows.map((row) => ({ row, xs: columnsOf(row, from), at: 0 }));
  }
  /** A room of its own, whole. False when there is no room left for it in any row. */
  room(lot: Lot): boolean {
    if (this.full.has(lot.cells)) return false;
    const [wide, back] = lot.shape ?? [0, 0];
    for (const r of this.rows) {
      const { row, xs } = r;
      const deep = row.far - row.near;
      for (let i = r.at; i < xs.length; i++) {
        if (deep <= CABIN && back > 0 && back < deep) {
          // Shallower than its row, it stands at the back, with the passage widened to meet it.
          const own = xs.slice(i, i + wide).map((x) => [x, column(row, x)] as const);
          if (own.length < wide || own.some(([x, ys]) => sizeOf(row, x, ys) !== deep)) continue;
          for (const [x, ys] of own) ys.forEach((y, k) => row.deck.set(x, y, k < deep - back ? PASSAGE : lot.id));
          r.at = i + wide;
          return true;
        }
        const many = fits(row, xs, i, lot.cells);
        if (many === undefined) continue;
        for (const x of xs.slice(i, i + many)) for (const y of column(row, x)) row.deck.set(x, y, lot.id);
        r.at = i + many;
        return true;
      }
    }
    this.full.add(lot.cells);
    return false;
  }
  /** So much of something that can be in any shape, and what of it there was no room for. */
  spread(lot: Lot): number {
    let left = lot.cells;
    for (const { row, xs } of this.rows) {
      for (const x of xs) {
        for (const y of column(row, x)) {
          if (left <= 0) return 0;
          row.deck.set(x, y, lot.id);
          left -= row.deck.share(x, y);
        }
      }
    }
    return Math.max(0, left);
  }
}

/** Cuts half a deck into rows, the passages between them running fore and aft, from `start` out. */
function rowsOn(deck: Floor, end: -1 | 1, start: number, first: readonly number[], deep: number): Row[] {
  const rows: Row[] = [];
  const [x0, x1] = end < 0 ? [-deck.out, 0] : [0, deck.out];
  const add = (near: number, far: number, passage: Row["passage"]) => {
    if (far > near) for (const side of [-1, 1] as const) rows.push({ deck, side, near, far, passage, end });
  };
  const way = (near: number, far: number) => {
    deck.way(x0, x1, near, far);
    deck.way(x0, x1, -far, -near);
    deck.reach[end] = far;
  };
  // The passage in the middle is shared by the two sides.
  let at = start === 0 ? 1 : start + 2;
  way(start, at);
  for (let k = 0; ; k += 2) {
    const [a, b] = [first[k] ?? deep, first[k + 1] ?? deep];
    if (at + a + b + 2 > deck.out - 2) {
      const row = at + a <= deck.out ? a : 0;
      if (row > 0) add(at, at + row, "near");
      add(at + row, deck.out, row > 0 ? undefined : "near");
      break;
    }
    add(at, at + a, "near");
    add(at + a, at + a + b, "far");
    way(at + a + b, at + a + b + 2);
    at += a + b + 2;
  }
  deck.rows.push(...rows);
  return rows;
}

/** The first of a list every so often, so that what is chosen is spread through it. */
function spaced<T>(list: readonly T[], many: number): T[] {
  return many >= list.length ? [...list] : Array.from({ length: many }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / many)]!);
}

interface Stock {
  readonly gun: Lot | undefined;
  /** Armoured bulkheads, which case the gun and stand between the engines. */
  readonly plate: Lot | undefined;
  readonly bridge: Lot | undefined;
  readonly halls: readonly Lot[];
  readonly cabins: readonly Lot[];
  /** Weapons with a room each, biggest first. */
  readonly bays: readonly Lot[];
  readonly turrets: readonly Lot[];
  readonly tubes: readonly Lot[];
  readonly berths: readonly Lot[];
  readonly hold: Lot | undefined;
  readonly stores: readonly Lot[];
  readonly drive: Lot | undefined;
  /** The other engines, from the stern forward. */
  readonly engines: readonly Lot[];
  readonly fuel: Lot;
  readonly owners: readonly Owner[];
}

/** The shape a small room takes in a row of cabins: as deep as they are if it can be. */
function shapeOf(cells: number): readonly [number, number] | undefined {
  for (const deep of [6, 4, 5, 3, 2]) if (cells % deep === 0 && cells / deep >= 2) return [cells / deep, deep];
  return undefined;
}

function stockOf(components: readonly Component[]): Stock {
  const owners: Owner[] = ["", "", CORRIDOR];
  const lot = (owner: Owner, squares: number): Lot => {
    owners.push(owner);
    const shape = shapeOf(squares * 4);
    return { id: owners.length - 1, cells: squares * 4, ...(shape === undefined ? {} : { shape }) };
  };
  const each = (c: Component): Lot[] => {
    const many = c.key === "staterooms" ? c.count : c.rooms;
    return many === 1 ? [lot(c.key, c.target)] : Array.from({ length: many }, (_, i) => lot(instanceOwner(c.key, i + 1), c.target / many));
  };
  const out = { halls: [] as Lot[], cabins: [] as { lot: Lot; order: number }[], bays: [] as Lot[], turrets: [] as Lot[], tubes: [] as Lot[], berths: [] as Lot[], stores: [] as Lot[], engines: [] as { lot: Lot; order: number }[] };
  const one: { gun?: Lot; plate?: Lot; bridge?: Lot; hold?: Lot; drive?: Lot; fuel?: Lot } = {};
  /** Rooms of a size that goes evenly into a row, and what is left. */
  const halls = (c: Component, size: number) => {
    for (let [left, i] = [c.target, 1]; left > 0; i++) {
      const squares = Math.min(size, left);
      out.halls.push(lot(instanceOwner(c.key, i), squares));
      left -= squares;
    }
  };
  for (const c of components) {
    if (c.target <= 0) continue;
    const squares = c.target / (c.key === "staterooms" ? c.count : c.rooms);
    if (c.key === "bridge") one.bridge = lot(c.key, c.target);
    else if (c.group === "cargo") one.hold = lot(c.key, c.target);
    else if (c.group === "fuel") one.fuel = lot(c.key, c.target);
    else if (c.key === "manoeuvre") one.drive = lot(c.key, c.target);
    else if (c.group === "engineering") out.engines.push({ lot: lot(c.key, c.target), order: c.key === "powerPlant" ? 1 : 0 });
    else if (one.gun === undefined && /Spinal/.test(c.label)) one.gun = lot(c.key, c.target);
    else if (one.plate === undefined && /^Armoured Bulkhead/.test(c.label)) one.plate = lot(c.key, c.target);
    else if (c.key === "commonAreas" && c.target > 60) halls(c, 240);
    else if (/^(Launch Tube|Recovery Deck)/.test(c.label)) out.tubes.push(...each(c));
    else if (c.group === "craft") out.berths.push(...each(c));
    else if (c.group === "weapons" && c.key.startsWith("weapon:") && squares === 2) out.turrets.push(...each(c));
    else if (c.group === "weapons" && c.key.startsWith("weapon:") && squares >= 40) out.bays.push(...each(c));
    else if (squares > 60) out.stores.push(...each(c));
    else out.cabins.push(...each(c).map((l) => ({ lot: l, order: c.group === "command" || c.group === "weapons" ? 0 : c.key === "staterooms" ? 2 : 1 })));
  }
  return {
    gun: undefined, plate: undefined, bridge: undefined, hold: undefined, drive: undefined,
    ...one,
    halls: out.halls,
    tubes: out.tubes,
    turrets: out.turrets,
    berths: out.berths.sort((a, b) => b.cells - a.cells),
    bays: out.bays.sort((a, b) => b.cells - a.cells),
    stores: out.stores.sort((a, b) => b.cells - a.cells),
    cabins: out.cabins.sort((a, b) => a.order - b.order).map((c) => c.lot),
    engines: out.engines.sort((a, b) => a.order - b.order).map((e) => e.lot),
    fuel: one.fuel ?? { id: PASSAGE, cells: 0 },
    owners,
  };
}

interface Ball {
  readonly floors: readonly Floor[];
  /** Cells free once everything is laid but the fuel, less the fuel. */
  readonly spare: number;
  /** Cells of gun there was no room for, or if less than nothing how many more there could be. */
  readonly gunShort: number;
  /** Everything but the gun and the tanks that there was no room for. */
  readonly missing: number;
  /** How far out the lifts either side of the gun are. */
  readonly beside: number | undefined;
  /** What a deck is for, where that is anything but tanks. */
  readonly uses: ReadonlyMap<number, string>;
}

/**
 * Everything but the fuel laid in a ball so broad, with a gun so big through
 * it. The fuel is what is free after.
 */
function layBall(stock: Stock, decks: number, broad: number, bore: number): Ball {
  let missing = 0;
  const floors = Array.from({ length: decks }, (_, level) => {
    const t = (level - (decks - 1) / 2) / (decks / 2);
    return new Floor(level, Math.max(8, Math.round(broad * Math.sqrt(1 - t * t))));
  });
  const { gun, plate } = stock;
  const casing = plate === undefined ? 0 : CASING;
  const gunAt = floors.map(({ level }) => {
    const z = (level - (decks - 1) / 2) * HIGH;
    return gun === undefined || Math.abs(z) >= bore ? 0 : Math.max(2, Math.round(Math.sqrt(bore * bore - z * z)));
  });
  // An odd number, which is what puts the lifts there on whole squares.
  const beside = gun === undefined ? undefined : Math.floor((Math.max(...gunAt) + casing) / 2) * 2 + 1;
  const gunDecks = floors.filter((f) => gunAt[f.level]! > 0);
  const [above, below] = gunDecks.length > 0 ? [gunDecks[0]!.level - 1, gunDecks.at(-1)!.level + 1] : [Math.floor(decks / 2) - 1, Math.floor(decks / 2)];

  /** A deck's passage across the middle, and the lifts on it. */
  const cross = (f: Floor) => {
    const reach = Math.max(f.reach[-1], f.reach[1]);
    f.way(-1, 1, -reach, reach);
    for (const at of [gunAt[f.level]! > 0 ? undefined : -1, ...(beside === undefined || beside + 2 > reach ? [] : [beside, -beside - 2])]) if (at !== undefined) f.way(-2, 2, at - 1, at + 3);
  };

  // The crew ahead, over the gun, with the bridge at the bow; as many decks as it takes.
  const crew = new Set<number>();
  {
    let [halls, cabins] = [[...(stock.bridge === undefined ? [] : [stock.bridge]), ...stock.halls], [...stock.cabins]];
    for (let level = above; level > 0 && halls.length + cabins.length > 0; level--) {
      const f = floors[level]!;
      crew.add(level);
      const rows = rowsOn(f, -1, 0, [DEEP, CABIN], CABIN);
      rowsOn(f, 1, 0, [], DEEP);
      cross(f);
      const big = new Filler(rows.filter((r) => r.far - r.near === DEEP), "hull");
      halls = halls.filter((h) => !big.room(h));
      const small = new Filler(rows.filter((r) => r.far - r.near === CABIN && r.passage !== undefined), "middle");
      cabins = cabins.filter((c) => !small.room(c));
    }
    missing += [...halls, ...cabins].reduce((sum, l) => sum + l.cells, 0);
  }

  // The craft under it: the tubes out through the stern, and berths round them.
  const craft = new Set<number>();
  let level = below;
  {
    let [tubes, berths] = [[...stock.tubes], [...stock.berths]];
    for (; level < decks - 1 && tubes.length + berths.length > 0; level++) {
      const f = floors[level]!;
      craft.add(level);
      const [port, starboard] = [tubes.slice(Math.ceil(tubes.length / 2)), tubes.slice(0, Math.ceil(tubes.length / 2))];
      const tubed = tubes.length > 0;
      const rows = [...rowsOn(f, 1, 0, tubed ? [TUBE, TUBE] : [], BERTH), ...rowsOn(f, -1, 0, [], BERTH)];
      cross(f);
      const later: Lot[] = [];
      for (const [side, list] of [[1, starboard], [-1, port]] as const) {
        const own = rows.filter((r) => r.side === side && r.far - r.near === TUBE);
        list.forEach((tube, i) => {
          const row = own[i];
          if (row === undefined) later.push(tube);
          else missing += new Filler([row], "hull").spread(tube);
        });
      }
      tubes = [...later.filter((l) => starboard.includes(l)), ...later.filter((l) => port.includes(l))];
      const filler = new Filler(rows.filter((r) => r.far - r.near === BERTH && r.passage !== undefined), "hull");
      berths = berths.filter((b) => !filler.room(b));
    }
    missing += [...tubes, ...berths].reduce((sum, l) => sum + l.cells, 0);
  }

  // The hold ahead under that, out to the bow, and the stores with it.
  const stores = new Set<number>();
  {
    const lots = [...(stock.hold === undefined ? [] : [stock.hold]), ...stock.stores];
    let left = lots.map((l) => l.cells);
    for (; level < decks - 1 && left.some((n) => n > 0); level++) {
      const f = floors[level]!;
      stores.add(level);
      const rows = rowsOn(f, -1, 0, [], DEEP);
      rowsOn(f, 1, 0, [], DEEP);
      cross(f);
      const filler = new Filler(rows, "hull");
      left = left.map((cells, i) => (cells <= 0 ? 0 : filler.spread({ ...lots[i]!, cells })));
    }
    missing += left.reduce((sum, n) => sum + n, 0);
  }

  // Every other deck, and the gun's with it down the middle.
  for (const f of floors) {
    if (crew.has(f.level) || craft.has(f.level) || stores.has(f.level)) continue;
    const g = gunAt[f.level]!;
    for (const end of [-1, 1] as const) {
      rowsOn(f, end, g > 0 ? beside! : 0, [], DEEP);
      for (const side of g > 0 && beside! > g + casing ? ([-1, 1] as const) : []) f.rows.push({ deck: f, side, near: g + casing, far: beside!, passage: "far", end });
    }
    if (g === 0) cross(f);
    else {
      const reach = Math.max(f.reach[-1], f.reach[1]);
      for (const side of [-1, 1]) f.way(-1, 1, side > 0 ? g : -reach, side > 0 ? reach : -g);
      for (const at of [beside!, -beside! - 2]) f.way(-2, 2, at, at + 2);
    }
  }

  // Weapons at the ends of the rows, against the hull, spread over the ship.
  const armed = floors.filter((f) => !craft.has(f.level) && !stores.has(f.level)).flatMap((f) => f.rows.filter((r) => r.far - r.near === DEEP && r.passage !== undefined && !(crew.has(f.level) && r.end < 0)));
  const flat = (r: Row) => r.far <= r.deck.limit - r.deck.out;
  // The drive has the flat of the stern to itself, on the decks that reach as far aft as it is.
  let ends = armed.filter((r) => !flat(r) || r.end < 0 || r.deck.out < broad * 0.72);
  const arm = (lots: readonly Lot[], where: (r: Row) => boolean, put: (row: Row, lots: readonly Lot[]) => boolean, each = 1) => {
    const groups = Array.from({ length: Math.ceil(lots.length / each) }, (_, i) => lots.slice(i * each, (i + 1) * each));
    for (const wanted of [where, () => true]) {
      for (const row of spaced(ends.filter(wanted), groups.length)) {
        if (groups.length === 0) return;
        if (put(row, groups[0]!)) {
          groups.shift();
          ends = ends.filter((r) => r !== row);
        }
      }
      for (const row of ends.filter(wanted)) if (groups.length > 0 && put(row, groups[0]!)) {
        groups.shift();
        ends = ends.filter((r) => r !== row);
      }
    }
    missing += groups.flat().reduce((sum, l) => sum + l.cells, 0);
  };
  const whole = (row: Row, [lot]: readonly Lot[]): boolean => {
    const xs = columnsOf(row, "hull");
    // Against the hull, or as near it as it comes out exact.
    let start = xs.findIndex((x) => column(row, x).length > 0);
    if (start < 0) return false;
    let many = fits(row, xs, start, lot!.cells);
    for (const last = start + DEEP; many === undefined && start < last; ) many = fits(row, xs, ++start, lot!.cells);
    if (many === undefined) return false;
    for (const x of xs.slice(start, start + many)) for (const y of column(row, x)) row.deck.set(x, y, lot!.id);
    return true;
  };
  // Turrets five to a row's end, one beside another, with a way in along the back of them.
  const battery = (row: Row, lots: readonly Lot[]): boolean => {
    if (!flat(row)) return false;
    const xs = columnsOf(row, "hull").slice(0, 4);
    if (xs.some((x) => sizeOf(row, x, column(row, x)) !== DEEP)) return false;
    const rows = column(row, xs[0]!);
    lots.forEach((lot, i) => {
      for (const x of xs.slice(0, 2)) for (const y of rows.slice(i * 4, i * 4 + 4)) row.deck.set(x, y, lot.id);
    });
    for (const x of xs.slice(2)) for (const y of rows.slice(0, lots.length * 4)) row.deck.set(x, y, PASSAGE);
    return true;
  };
  // One of each kind after another, so no battery is all of a kind.
  const mixed = [...stock.turrets].sort((a, b) => (a.id * 7919) % 997 - (b.id * 7919) % 997);
  arm(mixed, flat, battery, DEEP / 4);
  arm(stock.bays.filter((b) => b.cells < 400), flat, whole);
  arm(stock.bays.filter((b) => b.cells >= 400), (r) => !flat(r), whole);

  // The engines, slabs across the stern of every deck without tubes on it.
  const slabbed = floors.filter((f) => !craft.has(f.level));
  /** So much of a thing from as far aft as there is anything free. Gives how much was laid, which a cut cell can make half a cell over. */
  const slab = (lot: Lot, cells = lot.cells): number => {
    let left = cells;
    for (let x = Math.max(...slabbed.map((f) => f.out)) - 1; x > 0 && left > 0; x--) {
      for (const f of slabbed) {
        for (let k = 0; k < f.out * 2 && left > 0; k++) {
          const y = k % 2 === 0 ? k / 2 : -(k + 1) / 2;
          if (f.get(x, y) !== FREE) continue;
          f.set(x, y, lot.id);
          left -= f.share(x, y);
        }
      }
    }
    missing += Math.max(0, left);
    return cells - left;
  };
  if (stock.drive !== undefined) slab(stock.drive);
  // The gun, from the bow aft, and its casing beside it.
  let gunShort = 0;
  let plates = plate?.cells ?? 0;
  if (gun !== undefined) {
    let left = gun.cells;
    let room = 0;
    for (const f of gunDecks) for (let x = -f.out; x < f.out; x++) for (let y = -gunAt[f.level]!; y < gunAt[f.level]!; y++) if (f.get(x, y) === FREE) room += f.share(x, y);
    gunShort = gun.cells - room;
    for (let x = -Math.max(...gunDecks.map((f) => f.out)); x < Math.max(...gunDecks.map((f) => f.out)); x++) {
      for (const f of gunDecks) {
        const g = gunAt[f.level]!;
        for (let k = 0; k < g * 2; k++) {
          const y = k % 2 === 0 ? k / 2 : -(k + 1) / 2;
          if (left <= 0 || f.get(x, y) !== FREE) continue;
          f.set(x, y, gun.id);
          left -= f.share(x, y);
        }
        for (const side of [-1, 1] as const) for (let i = g; i < g + casing; i++) {
          const y = rowOf(side, i);
          if (left <= 0 || plates <= 0 || f.get(x, y) !== FREE) continue;
          f.set(x, y, plate!.id);
          plates -= f.share(x, y);
        }
      }
    }
  }
  // A bulkhead ahead of each engine, sharing what is left of them.
  const walls = stock.engines.length + (stock.drive === undefined ? 0 : 1);
  let laid = 0;
  const wall = (n: number) => {
    if (plate === undefined || plates <= 0) return;
    laid += slab(plate, n === walls ? plates - laid : Math.round(plates / walls));
  };
  let n = 0;
  if (stock.drive !== undefined) wall(++n);
  for (const engine of stock.engines) {
    slab(engine);
    wall(++n);
  }

  let free = 0;
  for (const f of floors) for (let y = -f.out; y < f.out; y++) for (let x = -f.out; x < f.out; x++) if (f.get(x, y) === FREE) free += f.share(x, y);
  const uses = new Map([...gunDecks.map((f) => [f.level, "gun"] as const), ...[...crew].map((k) => [k, "crew"] as const), ...[...craft].map((k) => [k, "flight"] as const), ...[...stores].map((k) => [k, "stores"] as const)]);
  return { floors, spare: free - stock.fuel.cells, gunShort, missing, beside, uses };
}

/** The number of decks that makes it as high as it is broad. */
export function ballDecks(squares: number): number {
  return Math.max(5, Math.round((2 * Math.cbrt((squares * 4 * 1.07 * HIGH * 3) / (4 * Math.PI))) / HIGH));
}

/** The decks of a ball and the lifts through them, or nothing if it will not go into one. */
export function layBallShip(components: readonly Component[], decks: number): { decks: Deck[]; fixtures: Fixture[] } | undefined {
  const stock = stockOf(components);
  const cells = components.reduce((sum, c) => sum + c.target * 4, 0);
  // The decks' areas together, for a breadth of one.
  const shape = Array.from({ length: decks }, (_, i) => 1 - ((i - (decks - 1) / 2) / (decks / 2)) ** 2).reduce((sum, a) => sum + a, 0) * Math.PI;
  const area = (broad: number) => shape * (broad / APOTHEM) ** 2;
  let broad = Math.sqrt((cells * 1.07) / shape) * APOTHEM;
  let bore = stock.gun === undefined ? 0 : Math.sqrt((stock.gun.cells * HIGH) / (Math.PI * broad * 1.75));
  let best: Ball | undefined;
  for (let tries = 0; tries < 14; tries++) {
    const ball = layBall(stock, decks, broad, bore);
    if (ball.gunShort > 0 || (tries < 3 && stock.gun !== undefined && ball.gunShort < -stock.gun.cells * 0.02)) bore *= 1 + (ball.gunShort / stock.gun!.cells) * 0.5 + (ball.gunShort > 0 ? 0.002 : 0);
    if (ball.missing <= 0 && ball.gunShort <= 0 && ball.spare >= 0 && (best === undefined || ball.spare < best.spare)) best = ball;
    if (best !== undefined && best.spare < cells * 0.0015 && tries >= 3) break;
    // Broader or narrower by what there was too little or too much of.
    const over = ball.spare - ball.missing - cells * 0.0006;
    broad = Math.sqrt(Math.max(64, (area(broad) - over) / shape)) * APOTHEM;
    if (ball.missing > 0) broad += 0.3;
  }
  if (best === undefined) return undefined;
  const { floors, beside, uses } = best;

  // What is over goes to the passages across the middle, a column at a time.
  let spare = Math.floor(best.spare);
  for (let step = 1; spare > 0 && step < 40; step++) {
    for (const f of floors) {
      for (const x of [step, -step - 1]) {
        for (let y = -f.out; y < f.out && spare > 0; y++) {
          const by = x > 0 ? x - 1 : x + 1;
          if (f.get(x, y) !== FREE || f.share(x, y) < 1 || f.get(by, y) !== PASSAGE) continue;
          f.set(x, y, PASSAGE);
          spare -= 1;
        }
      }
    }
  }

  const span = Math.max(...floors.map((f) => f.out));
  // The lifts stand on whole squares, a cell each side of the middle.
  const from = span % 2 === 0 ? span + 1 : span;
  const fixtures: Fixture[] = [];
  const lift = (deck: number, y: number) => fixtures.push({ kind: "lift", deck, x: (from - 1) / 2, y: (from + y) / 2, rotation: 0 });
  for (const f of floors) {
    const open = (y: number) => [0, 1].every((d) => f.get(-1, y + d) === PASSAGE && f.get(0, y + d) === PASSAGE);
    for (const y of [-1, ...(beside === undefined ? [] : [beside, -beside - 2])]) if (open(y)) lift(f.level, y);
  }
  return {
    fixtures,
    decks: floors.map((f, i) => {
      const made: Record<string, Owner> = {};
      for (let y = -f.out; y < f.out; y++) {
        for (let x = -f.out; x < f.out; x++) {
          const id = f.get(x, y);
          if (id !== VOID) made[cellKey((x + from) / 2, (y + from) / 2, f.half(x, y))] = stock.owners[id === FREE ? stock.fuel.id : id]!;
        }
      }
      return { name: `Deck ${i + 1}${uses.has(i) ? `, ${uses.get(i)}` : ""}`, cells: made };
    }),
  };
}
