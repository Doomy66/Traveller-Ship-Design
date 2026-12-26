/**
 * A suggested layout for a space station. FloorPlanSpec 7.9.7.
 *
 * A station has no bow to point and no stern to push, so it is not laid out as
 * a ship is. It is decks one over another about a lift, each a square, an
 * octagon, or a ring round one, and what goes on them is poured in from the
 * top: command, the crew's rooms, those who live and trade there, the docks,
 * and the plant at the bottom.
 *
 * A deck is made of rows, each with a passage along one side, and a row of
 * strips from the passage back. A room is so many strips together, which is
 * what makes it come out at its size however the row bends.
 *
 * Everything here is in half squares, from the middle of the station. An area
 * is in cells, four to the square.
 */

import type { Deck, Fixture, Half, Owner } from "./plan";
import { CORRIDOR, baseKey, cellKey, otherHalf } from "./plan";

/** The shapes only a station can be laid out to. FP 7.9.7. */
export const STATION_SHAPES = ["cube", "mushroom", "wheel"] as const;
export type StationShape = (typeof STATION_SHAPES)[number];

/** Something to be laid. */
export interface Item {
  readonly owner: Owner;
  readonly cells: number;
  /** Along the passage and back from it, for a small room with a shape of its own. */
  readonly shape?: readonly [number, number];
  /** Goes in the rows of small rooms. */
  readonly small: boolean;
  /** May be laid in more than one place. */
  readonly splits: boolean;
}

/** How deep a row of small rooms is: a stateroom's three squares. */
const CABIN = 6;
/** Such a row either side of a passage. */
const LANE = CABIN * 2 + 2;
/** Cells a deck is high, at three metres. */
const HIGH = 4;
/** An octagon of radius 1, all but exactly. */
const OCTAGON = 8 * (Math.SQRT2 - 1);
/** How far along its side an octagon's corner is, for its radius. */
const CORNER = Math.SQRT2 - 1;
/** What passages and odd corners add to what is laid. */
const SPARE = 1.06;

// ------------------------------------------------------------ the ground

type At = number;
const SPAN = 8192;
const at = (x: number, y: number): At => (x + SPAN / 2) * SPAN + y + SPAN / 2;
const xOf = (key: At): number => Math.floor(key / SPAN) - SPAN / 2;
const yOf = (key: At): number => (key % SPAN) - SPAN / 2;

/** A cell, or the half of one that a slanted wall leaves. */
interface Atom {
  readonly at: At;
  readonly half?: Half;
  readonly size: number;
  /** For a whole cell on a slant, the half of it nearer the passage. */
  readonly near?: Half;
}
const sizeOf = (half: Half | undefined): number => (half === undefined ? 1 : 0.5);

/** Cells from the passage back. */
interface Strip {
  readonly size: number;
  readonly atoms: readonly Atom[];
}

interface Row {
  readonly deep: number;
  readonly strips: readonly Strip[];
}

/** Part of a deck, as rows of strips and the passages between them. */
interface Ground {
  readonly rows: readonly Row[];
  readonly passages: readonly Atom[];
}

/** A row or a passage across a depth, from one side of it to the other. */
interface Band {
  readonly from: number;
  readonly to: number;
  /** For a row, which side its passage is on. */
  readonly side: "passage" | "before" | "after";
}

/** A depth divided into lanes, so many of them for small rooms and the rest for rooms about `target` deep. */
function bandsFor(deep: number, fine: number, target: number, single: boolean): Band[] {
  const bands: Band[] = [];
  let y = 0;
  const lane = (first: number, second: number) => {
    bands.push({ from: y, to: y + first, side: "after" }, { from: y + first, to: y + first + 2, side: "passage" }, { from: y + first + 2, to: y + first + 2 + second, side: "before" });
    y += first + 2 + second;
  };
  const rest = deep - fine * LANE;
  const lanes = rest < LANE && fine > 0 ? 0 : Math.max(1, Math.min(Math.floor(rest / LANE), Math.round(rest / (target * 2 + 2))));
  for (let i = 0; i < fine; i++) lane(CABIN, CABIN + (lanes === 0 && i === fine - 1 ? rest : 0));
  for (let i = 0; i < lanes; i++) {
    const own = Math.floor(rest / lanes) + (i < rest % lanes ? 1 : 0);
    // One deep row does better than two shallow ones for rooms of any size.
    if (single && own < LANE * 2 && target > own / 2) {
      bands.push({ from: y, to: y + 2, side: "passage" }, { from: y + 2, to: y + own, side: "before" });
      y += own;
      continue;
    }
    lane(Math.ceil((own - 2) / 2), Math.floor((own - 2) / 2));
  }
  return bands;
}

/** Strips in order, sorted from the passage back, and cut wherever a passage crosses the row. */
function rowsFrom(deep: number, found: ReadonlyMap<number, { atom: Atom; back: number }[]>, cuts: (order: number) => number): Row[] {
  const out: { deep: number; strips: Strip[] }[] = [];
  let part: number | undefined;
  for (const order of [...found.keys()].sort((a, b) => a - b)) {
    if (part !== cuts(order)) out.push({ deep, strips: [] });
    part = cuts(order);
    const atoms = found.get(order)!.sort((a, b) => a.back - b.back).map((f) => f.atom);
    out.at(-1)!.strips.push({ atoms, size: atoms.reduce((sum, a) => sum + a.size, 0) });
  }
  return out;
}

/** What is at the middle of every deck: the lift, and room to walk round it. */
const lobby = (x: number, y: number): boolean => x >= -2 && x < 2 && y >= -2 && y < 2;

/**
 * A square or an octagon `wide` by `high`, its corners cut where across and
 * down come to more than `limit`. Its lanes run across it, and a passage down
 * the middle joins them to the lift.
 */
function block(wide: number, high: number, limit: number, bands: readonly Band[], ways4: 0 | 2 | 4): Ground {
  const [x0, y0] = [-Math.floor(wide / 2), -Math.floor(high / 2)];
  const passages: Atom[] = [];
  const rows: Row[] = [];
  const ways = bands.filter((b) => b.side === "passage");
  // The passage down the middle goes only as far as there are others to join.
  const top = Math.min(-2, ...ways.map((b) => y0 + b.from));
  const foot = Math.max(2, ...ways.map((b) => y0 + b.to));
  for (const band of bands) {
    const found = new Map<number, { atom: Atom; back: number }[]>();
    let crossed = false;
    for (let y = y0 + band.from; y < y0 + band.to; y++) {
      for (let x = x0; x < x0 + wide; x++) {
        const out = (x < 0 ? -x - 1 : x) + (y < 0 ? -y - 1 : y) + 1;
        if (out > limit) continue;
        const half: Half | undefined = out === limit ? (x < 0 ? (y < 0 ? "se" : "ne") : y < 0 ? "sw" : "nw") : undefined;
        const atom: Atom = { at: at(x, y), ...(half === undefined ? {} : { half }), size: sizeOf(half) };
        const spine = (x === -1 || x === 0) && (ways4 === 4 || (y >= top && y < foot));
        if (spine && !lobby(x, y)) crossed = true;
        if (band.side === "passage" || spine || lobby(x, y)) passages.push(atom);
        else {
          const strip = found.get(x) ?? [];
          strip.push({ atom, back: band.side === "after" ? -y : y });
          found.set(x, strip);
        }
      }
    }
    if (band.side !== "passage") rows.push(...rowsFrom(band.to - band.from, found, (x) => (crossed && x >= 0 ? 1 : 0)));
  }
  return { rows, passages };
}

/** An eight-sided wall: how far out it is, and how far along its side the corner is. */
interface Wall {
  readonly out: number;
  readonly corner: number;
}

/**
 * The walls of a ring's rows. Slanted walls and the slanted ends of rooms meet
 * at the corners of cells only if out and corner are odd or even together in
 * every wall.
 */
function wallsFor(outs: readonly number[], passage: (i: number) => boolean): Wall[] {
  const walls: Wall[] = [];
  outs.forEach((out, i) => {
    let corner = Math.round(out * CORNER);
    if ((out + corner) % 2 !== 0) corner += out * CORNER > corner ? 1 : -1;
    // A passage is as wide on the slant as it is on the straight.
    const last = walls.at(-1);
    if (last !== undefined) {
      if (passage(i - 1)) corner = last.corner + 2;
      while (corner < last.corner) corner += 2;
    }
    walls.push({ out, corner });
  });
  return walls;
}

const QUARTERS: readonly (readonly [number, number])[] = [[0.5, 1 / 6], [5 / 6, 0.5], [0.5, 5 / 6], [1 / 6, 0.5]];
const CORNERS: readonly Half[] = ["ne", "se", "sw", "nw"];

/**
 * An eight-sided ring from `inner` out, its lanes running round it. `spokes`
 * are the ways in to the middle, and `lifts` says how far out its lifts are.
 */
function ring(inner: number, bands: readonly Band[], spokes: 0 | 2 | 4, lifts: number | undefined): Ground {
  const walls = wallsFor([inner, ...bands.map((b) => inner + b.to)], (i) => bands[i]?.side === "passage");
  const outer = walls.at(-1)!;
  const ways = bands.map((b, i) => ({ b, i })).filter(({ b }) => b.side === "passage");
  const far = Math.max(...ways.map(({ b }) => inner + b.to), lifts === undefined ? 0 : lifts + 2);
  const near = Math.min(...ways.map(({ b }) => inner + b.from), lifts ?? Infinity);
  const inside = (w: Wall, x: number, up: number): boolean => up <= w.out && x <= w.out && x + up <= w.out + w.corner;
  const count = outer.out + 2;
  const round = count * 4;
  /** Which row and strip of it a point is in: a number, or a passage, or nowhere. */
  const place = (px: number, py: number): number => {
    let [x, up] = [px, -py];
    let quarter = 0;
    // Turned until it is between the top and the right.
    while (x < 0 || up < 0) [x, up, quarter] = [-up, x, quarter + 1];
    if (!inside(outer, x, up) || inside(walls[0]!, x, up)) return -1;
    const i = walls.findIndex((w) => inside(w, x, up)) - 1;
    const band = bands[i]!;
    if (band.side === "passage") return -2;
    // The ways across: at the top and bottom only if there are four of them.
    for (const [across, along, to] of [[x, up, quarter], [up, x, (quarter + 1) % 4]] as const) {
      if (across >= 1) continue;
      const open = spokes === 4 || (spokes === 2 && to % 2 === 1);
      if (along < far && (open || (along >= near && (lifts !== undefined || ways.length > 1)))) return -2;
    }
    const wall = walls[i]!;
    const edge = wall.out - wall.corner;
    const turn = x - up;
    const strip = turn < -edge ? Math.floor(x) : turn <= edge ? count + Math.floor((turn + edge) / 2) : round - 1 - Math.floor(up);
    return (i * 4 + quarter) * round + strip;
  };
  const passages: Atom[] = [];
  const found = bands.map(() => new Map<number, { atom: Atom; back: number }[]>());
  const put = (where: number, cell: Atom, away: number) => {
    if (where === -1) return;
    if (where === -2) {
      passages.push(cell);
      return;
    }
    const band = Math.floor(where / (round * 4));
    const [east, south] = [xOf(cell.at) >= 0, yOf(cell.at) >= 0];
    const out: Half = south ? (east ? "se" : "sw") : east ? "ne" : "nw";
    const atom: Atom = cell.half !== undefined ? cell : { ...cell, near: bands[band]!.side === "after" ? out : otherHalf(out) };
    const order = where % (round * 4);
    const strip = found[band]!.get(order) ?? [];
    strip.push({ atom, back: bands[band]!.side === "after" ? -away : away });
    found[band]!.set(order, strip);
  };
  for (let x = -outer.out; x < outer.out; x++) {
    for (let y = -outer.out; y < outer.out; y++) {
      const [mx, my] = [Math.abs(x + 0.5), Math.abs(y + 0.5)];
      const away = Math.max(mx, my, (mx + my) / Math.SQRT2);
      if (away < walls[0]!.out - 2 || away > outer.out + 2) continue;
      const parts = QUARTERS.map(([dx, dy]) => place(x + dx, y + dy));
      const key = at(x, y);
      if (parts.every((p) => p === parts[0])) put(parts[0]!, { at: key, size: 1 }, away);
      else {
        const cut = CORNERS.findIndex((_, i) => parts[i] === parts[(i + 1) % 4] && parts[(i + 2) % 4] === parts[(i + 3) % 4]);
        if (cut >= 0) {
          put(parts[cut]!, { at: key, half: CORNERS[cut]!, size: 0.5 }, away);
          put(parts[(cut + 2) % 4]!, { at: key, half: CORNERS[(cut + 2) % 4]!, size: 0.5 }, away);
        } else {
          // Where a slant meets a straight wall the cell goes to whichever has most of it.
          const most = [...parts].sort((a, b) => parts.filter((p) => p === b).length - parts.filter((p) => p === a).length)[0]!;
          put(most, { at: key, size: 1 }, away);
        }
      }
    }
  }
  const rows = bands.flatMap((band, i) => {
    if (band.side === "passage") return [];
    // A way across cuts the row it goes through.
    const [low, high] = [inner + band.from, inner + band.to];
    const cut = spokes > 0 ? low < far : lifts !== undefined || ways.length > 1 ? low < far && high > near : false;
    const sides = cut && (spokes !== 2 || (low < far && high > near && ways.length > 1)) ? 4 : cut ? 2 : 1;
    return rowsFrom(band.to - band.from, found[i]!, (order) => {
      const quarter = Math.floor(order / round);
      return sides === 4 ? quarter : sides === 2 ? (quarter === 0 || quarter === 3 ? 0 : 1) : 0;
    });
  });
  return { rows, passages };
}

// ------------------------------------------------------------ a station's shape

/** One part of a deck: a block about the lift, or a ring. */
type Zone =
  | { readonly deck: number; readonly kind: "block"; readonly wide: number; readonly high: number; readonly limit: number; readonly spokes: 0 | 2 | 4 }
  | { readonly deck: number; readonly kind: "ring"; readonly inner: number; readonly outer: number; readonly spokes: 0 | 2 | 4; readonly lifts?: number; readonly hub?: number };

const areaOf = (zone: Zone): number => {
  if (zone.kind === "ring") return OCTAGON * (zone.outer ** 2 - zone.inner ** 2);
  const cut = Math.max(0, (zone.wide + zone.high) / 2 - zone.limit);
  return zone.wide * zone.high - 2 * cut * cut;
};

/** An octagon's block, so far from the middle to its sides. */
const disc = (deck: number, out: number, spokes: 0 | 2 | 4 = 0): Zone => ({ deck, kind: "block", wide: out * 2, high: out * 2, limit: out + wallsFor([out], () => false)[0]!.corner, spokes });

/** An octagon's deck: a ring of rooms round a middle, where there is the room for one. */
function round(deck: number, out: number): Zone[] {
  if (out < 34) return [disc(deck, out)];
  const inner = Math.round(out * 0.45);
  return [{ deck, kind: "ring", inner, outer: out, spokes: 2 }, disc(deck, inner, 2)];
}

/** Every deck of a mushroom, as a share of the cap's radius: a dome, a stalk, and a bulb at its foot. */
function mushroom(decks: number): number[] {
  const cap = Math.max(1, Math.round(decks * 0.3));
  const bulb = decks >= 9 ? Math.round(decks * 0.2) : 0;
  return Array.from({ length: decks }, (_, i) => {
    if (i < cap) return cap < 3 ? 1 : 0.5 + 0.5 * Math.sin((Math.PI / 2) * Math.min(1, (i + 0.6) / (cap - 1)));
    return i < decks - bulb || i === decks - 1 ? 0 : 1;
  });
}

interface Size {
  readonly zones: readonly Zone[];
  readonly area: number;
}

/** Decks of a wheel's ring, given all there are down its spindle. */
const spindleDecks = (rings: number): number => rings + 2 * Math.max(1, Math.round(rings / 4));
const ringDecks = (decks: number): number => {
  let n = 1;
  while (spindleDecks(n + 1) <= decks) n += 1;
  return n;
};

/** How big a station could be, in the smallest steps there are, for so many decks. */
function* sizes(shape: StationShape, decks: number, cells: number): Generator<Size> {
  const sized = (zones: readonly Zone[]): Size => ({ zones, area: zones.reduce((sum, z) => sum + areaOf(z), 0) });
  const levels = Array.from({ length: decks }, (_, i) => i);
  if (shape === "cube") {
    const side = Math.sqrt(cells / decks);
    for (let wide = Math.max(12, Math.floor(side)); wide < side * 1.6 + 12; wide++) {
      for (const high of [wide, wide + 1]) yield sized(levels.map((deck) => ({ deck, kind: "block", wide: high, high: wide, limit: Infinity, spokes: 0 })));
    }
  } else if (shape === "mushroom") {
    const share = mushroom(decks);
    const all: Size[] = [];
    const about = Math.sqrt(cells / decks);
    for (let out = Math.max(12, Math.floor(about * 0.5)); out < about * 2 + 16; out++) {
      const least = Math.max(9, Math.round(out * 0.3));
      for (let stalk = least; stalk <= least + 2; stalk++) {
        for (const bulb of [1.3, 1.4, 1.5]) {
          const zones = levels.flatMap((deck) => {
            if (share[deck] === 0) return round(deck, stalk);
            return round(deck, deck > decks / 2 ? Math.round(stalk * bulb) : Math.max(stalk, Math.round(out * share[deck]!)));
          });
          all.push(sized(zones));
        }
      }
    }
    yield* all.sort((a, b) => a.area - b.area);
  } else {
    const rings = ringDecks(decks);
    const top = Math.floor((decks - rings) / 2);
    // As broad as it is high, or somewhat more, but never so broad that there is no hole in the middle.
    const band = 2 * Math.max(9, Math.round(Math.min(rings * HIGH * 0.7, Math.sqrt(cells / rings / OCTAGON) * 0.28)));
    const all: Size[] = [];
    const about = Math.sqrt(cells / rings);
    for (let out = Math.round(band * 1.7); out < about * 2 + band * 2; out++) {
      const least = Math.max(10, Math.round(band * 0.55), Math.round(out * 0.2));
      for (let hub = least; hub <= least + 3; hub++) {
        const inner = out - band;
        if (inner < hub + 6) continue;
        const middle = top + Math.floor(rings / 2);
        const zones: Zone[] = levels.map((deck) => disc(deck, hub, deck === middle ? 4 : 0));
        for (let i = 0; i < rings; i++) zones.push({ deck: top + i, kind: "ring", inner, outer: out, hub, spokes: top + i === middle ? 4 : 0, lifts: inner + 8 + ((inner + 1) % 2) });
        all.push(sized(zones));
      }
    }
    yield* all.sort((a, b) => a.area - b.area);
  }
}

/** The number of decks that gives a station of that shape its proportions. */
export function stationDecks(shape: StationShape, squares: number): number {
  const cells = squares * 4 * SPARE;
  const decks = shape === "cube" ? Math.cbrt(cells / HIGH ** 2) : shape === "mushroom" ? 0.42 * Math.cbrt(cells / 0.5) : Math.cbrt(cells * 0.0027);
  const rings = Math.max(2, Math.round(decks));
  return Math.max(2, Math.min(40, shape === "wheel" ? spindleDecks(rings) : Math.round(decks)));
}

// ------------------------------------------------------------ laying it

/** What a deck's cells belong to, halves by themselves. */
type Floor = Map<At, [Half | undefined, Owner][]>;

/** Takes things in order from what is left, giving back what does not fit. */
class Pile {
  private readonly left: { item: Item; cells: number }[];
  constructor(items: readonly Item[]) {
    this.left = items.map((item) => ({ item, cells: item.cells }));
  }
  get cells(): number {
    return this.left.reduce((sum, l) => sum + l.cells, 0);
  }
  get first(): { item: Item; cells: number } | undefined {
    return this.left[0];
  }
  /** The first of at least so many cells that will go in so much room. */
  atLeast(cells: number, room: number): { item: Item; cells: number } | undefined {
    return this.left.find((l) => l.cells >= cells && l.cells <= room);
  }
  /** The first that will go in so much room. */
  fitting(room: number, deep: number): { item: Item; cells: number } | undefined {
    const fits = (l: { item: Item; cells: number }) => l.item.splits || l.cells <= room;
    // Not a room far longer than it is deep, if there is anything else.
    return this.left.find((l) => fits(l) && (l.item.small || l.item.splits || l.cells <= deep * deep * 4)) ?? this.left.find(fits);
  }
  get rest(): Item[] {
    return this.left.map((l) => ({ ...l.item, cells: l.cells }));
  }
  take(entry: { item: Item; cells: number }, cells: number): void {
    entry.cells -= cells;
    if (entry.cells <= 0) this.left.splice(this.left.indexOf(entry), 1);
  }
  /** How deep the rows should be for the next so many cells of it. */
  depth(room: number): number {
    let [seen, sum] = [0, 0];
    for (const l of this.left) {
      if (seen >= room) break;
      const cells = Math.min(l.cells, room - seen);
      sum += cells * Math.sqrt(cells);
      seen += cells;
    }
    // Deep enough for the first of it, if that is one room.
    const head = this.first;
    const least = head !== undefined && !head.item.splits ? Math.sqrt(head.cells) * 0.85 : 0;
    return seen === 0 ? CABIN : Math.max(CABIN, least, (sum / seen) * 0.85);
  }
}

function lay(floor: Floor, atom: Atom, owner: Owner): void {
  const there = floor.get(atom.at);
  if (there === undefined) floor.set(atom.at, [[atom.half, owner]]);
  else there.push([atom.half, owner]);
}

/** A strip that is part of a straight wall, or of a slanted one, rather than of a corner. */
const straight = (s: Strip): boolean => s.atoms.every((a) => a.half === undefined);
const slanted = (s: Strip): boolean => s.size % 2 === 0 && s.atoms.filter((a) => a.half !== undefined).length === s.size + 2;

/** Whether every part of a room can be got to from every other. */
function inOnePiece(atoms: readonly Atom[]): boolean {
  const sides = new Map<string, Atom>();
  const of = (a: Atom): string => a.half ?? "nesw";
  for (const a of atoms) for (const side of of(a)) sides.set(`${a.at}${side}`, a);
  const seen = new Set<Atom>(atoms.slice(0, 1));
  for (const a of seen) {
    for (const [side, step, other] of [["n", -1, "s"], ["s", 1, "n"], ["w", -SPAN, "e"], ["e", SPAN, "w"]] as const) {
      if (!of(a).includes(side)) continue;
      const next = sides.get(`${a.at + step}${other}`);
      if (next !== undefined) seen.add(next);
    }
    // Two halves of a cell are one.
    if (a.half !== undefined) for (const side of otherHalf(a.half)) {
      const next = sides.get(`${a.at}${side}`);
      if (next !== undefined) seen.add(next);
    }
  }
  return seen.size === atoms.length;
}

/**
 * What a room has over goes back to the passage as an alcove at the end of the
 * room, taking up to two strips more if that makes one of a fair shape. Gives
 * the strips the room takes, and the cells of them, or halves, that are passage.
 */
function squareOff(rest: readonly Strip[], count: number, over: number, tight: boolean): { taken: readonly Strip[]; back: ReadonlyMap<Atom, Half | undefined>; ragged?: boolean; broken?: boolean } {
  const back = new Map<Atom, Half | undefined>();
  // What would be left at the end of the row and is no use to anyone goes in with this.
  const spare = rest.length - count;
  const least = spare > 0 && spare <= Math.max(1, Math.floor(rest[0]!.atoms.length / 10)) ? spare : 0;
  if (over <= 0 && least === 0) return { taken: rest.slice(0, count), back };
  let best: { more: number; deep: number; long: number; notch: number; off: number } | undefined;
  for (let [more, cells] = [0, over]; more <= Math.max(least, tight ? 0 : 2) && count + more <= rest.length; more++) {
    if (more > 0) cells += rest[count + more - 1]!.size;
    if (more < least) continue;
    const taken = rest.slice(0, count + more);
    for (let long = 2; long < taken.length; long++) {
      const end = taken.slice(-long);
      const size = end[0]!.size;
      const slant = end.every(slanted);
      // On a slant only an even number of cells comes to a clean line, and an odd one is a notch beside it.
      const notch = slant ? cells % 2 : 0;
      const deep = (cells - notch) / long;
      if (deep < 2 || deep > size - 2 || end.some((s) => s.size !== size)) continue;
      if (!(slant && deep % 2 === 0) && !(end.every(straight) && Number.isInteger(deep))) continue;
      const off = Math.abs(Math.log(deep / long)) + more * 1.3 + (notch > 0 ? 0.2 : 0);
      if (best === undefined || off < best.off) best = { more, deep, long, notch, off };
    }
  }
  const taken = rest.slice(0, count + (best?.more ?? 0));
  /** So many cells off a strip, beside the passage first. Gives what it could not take. */
  const cut = (strip: Strip, cells: number): number => {
    let left = cells;
    for (const atom of strip.atoms) {
      if (left <= 0) break;
      if (atom.size <= left) back.set(atom, atom.half);
      else if (atom.near !== undefined) back.set(atom, atom.near);
      else continue;
      left -= atom.size <= left ? atom.size : left;
    }
    return left;
  };
  /** What of a strip is still the room's. */
  const kept = (s: Strip): Atom[] =>
    s.atoms.flatMap((a) => {
      if (!back.has(a)) return [a];
      const half = back.get(a);
      return half === a.half ? [] : [{ at: a.at, half: otherHalf(half!), size: 0.5 }];
    });
  if (best !== undefined && best.off < 2.6) {
    for (const strip of taken.slice(-best.long)) cut(strip, best.deep);
    if (best.notch > 0) cut(taken.at(-best.long - 1)!, best.notch);
    if (count > 40 || inOnePiece(taken.flatMap(kept))) return { taken, back };
  }
  // Otherwise off one end or the other, or with a strip more, whichever leaves the room in one piece.
  for (let [more, cells] = [0, over]; count + more <= rest.length && more <= 4; more++) {
    if (more > 0) cells += rest[count + more - 1]!.size;
    const own = rest.slice(0, count + more);
    for (const order of [[...own].reverse(), own]) {
      back.clear();
      let left = cells;
      for (const strip of order) left = left > 0 ? cut(strip, left) : 0;
      if (left <= 0 && (count > 40 || inOnePiece(own.flatMap(kept)))) return { taken: own, back, ragged: true };
    }
  }
  back.clear();
  let left = Math.max(0, over);
  for (const strip of rest.slice(0, count).reverse()) left = left > 0 ? cut(strip, left) : 0;
  return { taken: rest.slice(0, count), back, ragged: true, broken: true };
}

/** Fills a row from the piles. What nothing will go in is passage. */
function fill(floor: Floor, row: Row, small: Pile, big: Pile, odd: Set<string>, tight: boolean): void {
  const strips = [...row.strips];
  let i = 0;
  while (i < strips.length) {
    const rest = strips.slice(i);
    const room = rest.reduce((sum, s) => sum + s.size, 0);
    const fine = row.deep <= CABIN + 1;
    const from = fine && small.first !== undefined && small.first.cells <= room ? small : big;
    // A corner is no shape for a turret or a locker: a bigger room goes round it, or none.
    const corner = from === small && rest.slice(0, 2).some((s) => !straight(s) && !slanted(s));
    const entry = corner ? small.atLeast(20, room) : from.fitting(room, row.deep);
    if (corner && entry === undefined) {
      for (const atom of rest[0]!.atoms) lay(floor, atom, CORRIDOR);
      i += 1;
      continue;
    }
    if (entry === undefined || room < 1 || (fine && rest.length < 2 && from === big)) {
      for (const strip of rest) for (const atom of strip.atoms) lay(floor, atom, CORRIDOR);
      return;
    }
    const { item } = entry;
    const wanted = Math.min(entry.cells, Math.floor(room));
    let [count, size] = [0, 0];
    // A room shallower than its row stands at the back of it, with the passage widened to meet it.
    const [wide, deep] = item.shape ?? [0, 0];
    const own = rest.slice(0, wide);
    if (from === small && deep > 0 && deep < row.deep && own.length === wide && own.every((s) => s.size === row.deep && s.atoms.length === row.deep)) {
      for (const strip of own) strip.atoms.forEach((atom, k) => lay(floor, atom, k < row.deep - deep ? CORRIDOR : item.owner));
      from.take(entry, wide * deep);
      i += wide;
      continue;
    }
    while (size < wanted) size += rest[count++]!.size;
    // Half a cell over is neither here nor there, once. FP 4.2.4.
    const name = baseKey(item.owner);
    let over = size - wanted;
    if (over % 1 !== 0 && !odd.has(name)) {
      odd.add(name);
      over -= 0.5;
    }
    const { taken, back, ragged, broken } = squareOff(rest, count, over, tight);
    // A room that would be in pieces here, or a small one cut about by a corner, starts a strip further on.
    const awkward = broken === true || (ragged === true && item.small && taken.some((s) => !straight(s) && !slanted(s)));
    if (awkward && !item.splits && rest.length > 1) {
      for (const atom of rest[0]!.atoms) lay(floor, atom, CORRIDOR);
      i += 1;
      continue;
    }
    const last = rest[count - 1]!;
    if (ragged === true && item.splits && over > 2 && over < last.size && (from.cells > wanted || big.cells > 0)) {
      // Rather than a slot down the end of the room, the next one has it, and the wall between them has a step in it.
      let left = over;
      const spare: Atom[] = [];
      for (const atom of last.atoms) {
        if (atom.size > left) continue;
        spare.push(atom);
        left -= atom.size;
      }
      for (const strip of rest.slice(0, count)) for (const atom of strip.atoms) if (!spare.includes(atom)) lay(floor, atom, item.owner);
      strips[i + count - 1] = { atoms: spare, size: over - left };
      from.take(entry, wanted);
      i += count - 1;
      continue;
    }
    for (const strip of taken) {
      for (const atom of strip.atoms) {
        if (!back.has(atom)) lay(floor, atom, item.owner);
        else {
          const half = back.get(atom);
          if (half === atom.half) lay(floor, atom, CORRIDOR);
          else {
            lay(floor, { at: atom.at, half: half!, size: 0.5 }, CORRIDOR);
            lay(floor, { at: atom.at, half: otherHalf(half!), size: 0.5 }, item.owner);
          }
        }
      }
    }
    from.take(entry, wanted);
    i += taken.length;
  }
}

const grounds = new Map<string, Ground>();

function groundFor(zone: Zone, fine: number, target: number): Ground {
  // A block with ways out to a ring has its passage down the middle.
  const bands = bandsFor(zone.kind === "ring" ? zone.outer - zone.inner : zone.high, fine, zone.kind === "block" && zone.spokes > 0 ? zone.high : target, zone.kind === "ring");
  // Decks of a size are divided alike, so there are few to work out.
  const key = JSON.stringify([{ ...zone, deck: 0 }, bands]);
  let ground = grounds.get(key);
  if (ground === undefined) {
    ground = zone.kind === "ring" ? ring(zone.inner, bands, zone.spokes, zone.lifts) : block(zone.wide, zone.high, zone.limit, bands, zone.spokes);
    grounds.set(key, ground);
  }
  return ground;
}

/** Everything laid in a station of that size, and how much would not go in. Tight, it has no more passage than it must. */
function pour(shape: StationShape, items: readonly Item[], zones: readonly Zone[], decks: number, tight: boolean): { floors: Floor[]; left: number } {
  const floors: Floor[] = Array.from({ length: decks }, () => new Map());
  const small = new Pile(items.filter((i) => i.small));
  /** What has had its half a cell over. */
  const odd = new Set<string>();
  const into = (zone: Zone, big: Pile, takesSmall: boolean) => {
    const deep = zone.kind === "ring" ? zone.outer - zone.inner : zone.high;
    const area = areaOf(zone);
    // Rows for small rooms only as long as there are any.
    const lane = (area / deep) * CABIN * 2 * 0.9;
    const fine = takesSmall && small.cells > 0 && !(zone.kind === "block" && zone.spokes > 0) ? Math.min(Math.floor(deep / LANE), Math.ceil(small.cells / lane)) : 0;
    const ground = groundFor(zone, fine, big.depth(area));
    const floor = floors[zone.deck]!;
    for (const atom of ground.passages) lay(floor, atom, CORRIDOR);
    // The spokes, across from the spindle.
    if (zone.kind === "ring" && zone.hub !== undefined && zone.spokes > 0) {
      for (let out = zone.hub; out < zone.inner; out++) {
        for (const side of [-1, 0]) for (const [x, y] of [[side, out], [side, -out - 1], [out, side], [-out - 1, side]] as const) lay(floor, { at: at(x, y), size: 1 }, CORRIDOR);
      }
    }
    for (const row of ground.rows) fill(floor, row, small, big, odd, tight);
  };
  if (shape !== "wheel") {
    const big = new Pile(items.filter((i) => !i.small));
    for (const zone of zones) into(zone, big, true);
    return { floors, left: small.cells + big.cells };
  }
  // The spindle has command at its head and the plant below it; the ring has the rest.
  const spindle = zones.filter((z) => z.kind === "block");
  const wheel = zones.filter((z) => z.kind === "ring");
  const bulk = items.filter((i) => !i.small);
  const [head, ...others] = bulk;
  const holds = spindle.reduce((sum, z) => sum + areaOf(z), 0) * 0.92;
  const inside: Item[] = head === undefined ? [] : [head];
  const outside: Item[] = [];
  let full = head?.cells ?? 0;
  for (const item of [...others].reverse()) {
    const cells = Math.min(item.cells, Math.floor((holds - full) / 4) * 4);
    if (cells >= item.cells) inside.splice(1, 0, item);
    else if (item.splits && cells >= 160) {
      inside.splice(1, 0, { ...item, cells });
      outside.unshift({ ...item, cells: item.cells - cells });
    } else {
      outside.unshift(item);
      continue;
    }
    full += Math.min(cells, item.cells);
  }
  const core = new Pile(inside);
  for (const zone of spindle) into(zone, core, false);
  const rim = new Pile([...core.rest, ...outside]);
  for (const zone of wheel) into(zone, rim, true);
  return { floors, left: small.cells + rim.cells };
}

/** Takes off what halves along the slants have added up to, a cell from a corner beside a passage. */
function trueUp(floors: readonly Floor[], items: readonly Item[]): void {
  const over = new Map<string, number>();
  const add = (owner: Owner, cells: number) => over.set(baseKey(owner), (over.get(baseKey(owner)) ?? 0) + cells);
  for (const floor of floors) for (const parts of floor.values()) for (const [half, owner] of parts) if (owner !== CORRIDOR) add(owner, sizeOf(half));
  for (const item of items) add(item.owner, -item.cells);
  for (const [name, cells] of over) {
    let left = Math.floor(cells + 1e-6);
    // A corner of it first, and a notch in its side if it has none.
    for (const [floor, pass] of left > 0 ? [0, 1, 2].flatMap((c) => floors.map((f) => [f, c] as const)) : []) {
      for (const [key, parts] of floor) {
        if (left <= 0) break;
        const [half, owner] = parts[0]!;
        if (half !== undefined || baseKey(owner) !== name) continue;
        const beside = [key - 1, key + SPAN, key + 1, key - SPAN].map((k) => {
          const next = floor.get(k);
          return next?.length === 1 && next[0]![0] === undefined ? next[0]![1] : undefined;
        });
        const corner = (beside[0] === owner) !== (beside[2] === owner) && (beside[1] === owner) !== (beside[3] === owner);
        if (!beside.some((o, i) => o === CORRIDOR && (pass === 2 || (beside[(i + 2) % 4] === owner && corner === (pass === 0))))) continue;
        floor.set(key, [[undefined, CORRIDOR]]);
        left -= 1;
      }
    }
  }
}

/** The smallest station of that shape that everything goes into. */
function smallest(shape: StationShape, items: readonly Item[], decks: number, tight: boolean): { floors: Floor[]; zones: readonly Zone[]; cells: number } | undefined {
  const cells = items.reduce((sum, i) => sum + i.cells, 0);
  let [least, tries] = [cells * 1.03, 0];
  for (const { zones, area } of sizes(shape, decks, cells)) {
    if (area < least) continue;
    const { floors, left } = pour(shape, items, zones, decks, tight);
    if (left <= 0) return { floors, zones, cells: floors.reduce((sum, f) => sum + [...f.values()].reduce((n, parts) => n + parts.reduce((m, [half]) => m + sizeOf(half), 0), 0), 0) };
    // No use trying one that is not bigger by most of what was left out.
    tries += 1;
    least = area * (1 + 0.001 * tries) + left * 0.6;
  }
  return undefined;
}

/**
 * The station's decks and the lifts through them, or nothing if it will not go
 * into that shape. `most` is as many cells as its plan should have. FP 5.3.
 */
export function layStation(shape: StationShape, items: readonly Item[], decks: number, most: number): { decks: Deck[]; fixtures: Fixture[] } | undefined {
  let laid: ReturnType<typeof smallest>;
  // More decks than there is anything to put on would be mostly passage, so then it has fewer.
  for (let n = decks; n >= 2; n = Math.floor(n * 0.8)) {
    grounds.clear();
    let next = smallest(shape, items, n, false);
    if (next !== undefined && next.cells > most) {
      const tight = smallest(shape, items, n, true);
      if (tight !== undefined && tight.cells < next.cells) next = tight;
    }
    if (next !== undefined && (laid === undefined || next.cells < laid.cells)) laid = next;
    if (laid !== undefined && laid.cells <= most * 1.15) break;
  }
  grounds.clear();
  if (laid === undefined) return undefined;
  trueUp(laid.floors, items);

  let [left, top] = [0, 0];
  for (const floor of laid.floors) {
    for (const key of floor.keys()) {
      left = Math.min(left, xOf(key));
      top = Math.min(top, yOf(key));
    }
  }
  // The lifts stand on whole squares: the middle one is a cell each side of the middle.
  if (Math.abs(left % 2) !== 1) left -= 1;
  if (Math.abs(top % 2) !== 1) top -= 1;
  const fixtures: Fixture[] = [];
  const lift = (deck: number, x: number, y: number) => fixtures.push({ kind: "lift", deck, x: (x - left) / 2, y: (y - top) / 2, rotation: 0 });
  for (const zone of laid.zones) {
    if (zone.kind === "block") lift(zone.deck, -1, -1);
    else if (zone.lifts !== undefined) {
      const out = zone.lifts;
      lift(zone.deck, -1, -out - 2);
      lift(zone.deck, out, -1);
      lift(zone.deck, -1, out);
      lift(zone.deck, -out - 2, -1);
    }
  }
  return {
    fixtures,
    decks: laid.floors.map((floor, i) => {
      const cells: Record<string, Owner> = {};
      for (const [key, parts] of floor) {
        const [x, y] = [(xOf(key) - left) / 2, (yOf(key) - top) / 2];
        if (parts.length === 2 && parts[0]![1] === parts[1]![1]) cells[cellKey(x, y)] = parts[0]![1];
        else for (const [half, owner] of parts) cells[cellKey(x, y, half)] = owner;
      }
      return { name: `Deck ${i + 1}`, cells };
    }),
  };
}
