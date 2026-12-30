/**
 * A hull made up for any floor plan. FloorPlanSpec section 14.
 *
 * Each deck's rooms become an outline, straightened and set out a little from
 * the walls. A field says how far inside the ship any point is, from the
 * outlines of the decks above and below it, and the skin is where the field is
 * nothing. A style is a handful of numbers that change how the field falls
 * away at the edges. Pure functions of the plan; `exterior.ts` draws them.
 *
 * Everything here is in the ship's own directions: u ahead, v to starboard and
 * w up, in squares, with w = 0 at the lowest deck's floor.
 */

import { allSquares, baseKey, CELL, cellKey, CORRIDOR, LONGEST_NOSE, otherHalf, parseCell, squaresIn } from "./plan";
import type { Manifest } from "./manifest";
import type { Exterior, FloorPlan, HullStyle } from "./plan";
import { heading, levelOf } from "./solid";

export type Vec3 = readonly [number, number, number];
type Point = readonly [number, number];
type Polygon = readonly Point[];

/** From one deck's floor to the next, in squares. FP 13.3. */
export const PITCH = 2;

/** What sets one style of hull apart from another. FP 14.3. */
interface Style {
  /** 1 bevels the edges flat, 2 rounds them. */
  readonly round: number;
  /** Squares the skin stands off from the rooms. */
  readonly margin: number;
  /** Squares over which a deck's edge falls from the roof to the side. */
  readonly bevel: number;
  /** How much of the side is upright, from 0 (a sharp edge) to 1 (a wall). */
  readonly wall: number;
  /** The same bevel for a wing, which falls away far more gently. */
  readonly wingBevel: number;
  /** Squares an outline may be off by when its steps are straightened. */
  readonly straighten: number;
  /** Times the outline's corners are cut to make a curve. */
  readonly curve: number;
  /** Gaps this many squares wide between rooms are skinned over. */
  readonly close: number;
  /** The nose's length, for its width, when the owner has not set it. */
  readonly nose: number;
  /** The nose's width at its tip, as a share of its base. */
  readonly tip: number;
  /** Squares over which one part runs into the next. */
  readonly blend: number;
  /** Squares an upper deck's sides lean out on their way down. */
  readonly lean: number;
  /** One straight-sided outline round the whole ship. */
  readonly dart?: boolean;
  /** Squares of lumps. */
  readonly rough?: number;
  /** A raised spine along the top deck. */
  readonly spine?: boolean;
  /** Squares the roof goes on rising towards the middle of the ship; the belly drops half as far. */
  readonly crown: number;
  /** Faces meeting at less than this many degrees are shaded as one curve. */
  readonly crease: number;
}

const STYLES: Readonly<Record<HullStyle, Style>> = {
  boxy: { round: 1, margin: 0.3, bevel: 0.35, wall: 0.72, wingBevel: 0.6, straighten: 0.8, curve: 0, close: 1.5, nose: 0, tip: 0.6, blend: 0, lean: 0, crown: 0, crease: 20 },
  industrial: { round: 1, margin: 0.25, bevel: 0.25, wall: 0.8, wingBevel: 0.4, straighten: 0.6, curve: 0, close: 0.5, nose: 0, tip: 0.75, blend: 0, lean: 0, crown: 0, crease: 20 },
  angular: { round: 1, margin: 0.7, bevel: 1.5, wall: 0.2, wingBevel: 3.2, straighten: 1.15, curve: 0, close: 2, nose: 0.6, tip: 0.45, blend: 0, lean: 0.8, spine: true, crown: 0.9, crease: 16 },
  dart: { round: 1, margin: 1.1, bevel: 5, wall: 0.12, wingBevel: 5, straighten: 1.2, curve: 0, close: 2, nose: 1, tip: 0.12, blend: 0, lean: 1.2, dart: true, crown: 1.6, crease: 12 },
  smooth: { round: 2, margin: 0.8, bevel: 2, wall: 0.12, wingBevel: 4, straighten: 1.05, curve: 3, close: 2.5, nose: 0.75, tip: 0, blend: 0.35, lean: 0, crown: 0.9, crease: 45 },
  organic: { round: 2, margin: 1.5, bevel: 3.6, wall: 0.12, wingBevel: 5, straighten: 1.6, curve: 4, close: 5, nose: 0.9, tip: 0, blend: 1.1, lean: 0, crown: 1.8, crease: 60 },
  // `sphere.ts` has a shape of its own. These are for whoever asks for a hull and not a ship.
  sphere: { round: 2, margin: 1.5, bevel: 3.6, wall: 0.12, wingBevel: 5, straighten: 1.6, curve: 4, close: 5, nose: 0, tip: 0, blend: 1.1, lean: 0, crown: 1.8, crease: 60 },
  rock: { round: 2, margin: 2.6, bevel: 4, wall: 0.12, wingBevel: 4, straighten: 2.2, curve: 2, close: 7, nose: 0.3, tip: 0, blend: 1.2, lean: 0, rough: 0.3, crown: 3, crease: 22 },
};

/** Weapons that make a ship a warship: anything bigger than a turret. */
export const heavilyArmed = (manifest: Pick<Manifest, "components">): boolean => manifest.components.some((c) => c.group === "weapons" && /barbette|bay|spinal|cannon/i.test(c.label));

/** The style a ship wears until its owner picks one, from its hull and what it is for. FP 14.3. */
export function styleFor(manifest: Pick<Manifest, "configuration" | "components">): HullStyle {
  const mines = manifest.components.some((c) => /mining|laser drill/i.test(c.label));
  switch (manifest.configuration) {
    case "sphere":
      return "organic";
    case "planetoid":
    case "bufferedPlanetoid":
      return "rock";
    case "dispersedStructure":
      return "industrial";
    case "closeStructure":
      return "angular";
    case "streamlined":
      return mines ? "industrial" : heavilyArmed(manifest) ? "angular" : "smooth";
    default:
      return mines ? "industrial" : "boxy";
  }
}

// ------------------------------------------------------------------ outlines

/** Half-square cells of one deck, as a picture with a border of nothing round it. */
class Raster {
  readonly on: Uint8Array;
  constructor(
    readonly wide: number,
    readonly high: number,
    on?: Uint8Array,
  ) {
    this.on = on ?? new Uint8Array(wide * high);
  }
  has(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.wide && j < this.high && this.on[j * this.wide + i] === 1;
  }
  set(i: number, j: number): void {
    if (i >= 0 && j >= 0 && i < this.wide && j < this.high) this.on[j * this.wide + i] = 1;
  }
  count(): number {
    return this.on.reduce((sum, v) => sum + v, 0);
  }
  each(visit: (i: number, j: number) => void): void {
    for (let j = 0; j < this.high; j++) for (let i = 0; i < this.wide; i++) if (this.on[j * this.wide + i] === 1) visit(i, j);
  }
  where(keep: (i: number, j: number) => boolean): Raster {
    const out = new Raster(this.wide, this.high);
    this.each((i, j) => keep(i, j) && out.set(i, j));
    return out;
  }
  and(other: Raster): Raster {
    const out = new Raster(this.wide, this.high, this.on.slice());
    other.each((i, j) => out.set(i, j));
    return out;
  }
  /** Joined-up areas, each its own picture. */
  pieces(): Raster[] {
    const seen = new Uint8Array(this.on.length);
    const out: Raster[] = [];
    this.each((i, j) => {
      if (seen[j * this.wide + i] === 1) return;
      const piece = new Raster(this.wide, this.high);
      const queue: Point[] = [[i, j]];
      seen[j * this.wide + i] = 1;
      while (queue.length > 0) {
        const [a, b] = queue.pop()!;
        piece.set(a, b);
        for (const [x, y] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]] as const) {
          if (!this.has(x, y) || seen[y * this.wide + x] === 1) continue;
          seen[y * this.wide + x] = 1;
          queue.push([x, y]);
        }
      }
      out.push(piece);
    });
    return out;
  }
  /** Skin over gaps up to `gap` cells wide, and any hole of up to `hole` cells with ship all round it. */
  closed(gap: number, hole = Infinity): Raster {
    const reach = gap / 2;
    const disc: Point[] = [];
    for (let j = -Math.ceil(reach); j <= reach; j++) for (let i = -Math.ceil(reach); i <= reach; i++) if (i * i + j * j <= reach * reach) disc.push([i, j]);
    const grown = new Raster(this.wide, this.high);
    this.each((i, j) => disc.forEach(([a, b]) => grown.set(i + a, j + b)));
    const out = this.and(grown.where((i, j) => disc.every(([a, b]) => grown.has(i + a, j + b))));
    // Whatever the outside cannot reach is a hole.
    const outside = new Uint8Array(out.on.length);
    const queue: Point[] = [[0, 0]];
    outside[0] = 1;
    while (queue.length > 0) {
      const [a, b] = queue.pop()!;
      for (const [x, y] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]] as const) {
        if (x < 0 || y < 0 || x >= this.wide || y >= this.high || outside[y * this.wide + x] === 1 || out.has(x, y)) continue;
        outside[y * this.wide + x] = 1;
        queue.push([x, y]);
      }
    }
    const holes = new Raster(this.wide, this.high);
    outside.forEach((v, at) => v === 0 && out.on[at] === 0 && (holes.on[at] = 1));
    return holes.pieces().reduce((all, piece) => (piece.count() <= hole ? all.and(piece) : all), out);
  }
}

/** The edges of a picture, round the outside and round any hole, as loops of corners. */
function trace(r: Raster): Polygon[] {
  const from = new Map<string, Point[]>();
  const edge = (a: Point, b: Point) => from.set(a.join(), [...(from.get(a.join()) ?? []), b]);
  r.each((i, j) => {
    if (!r.has(i, j - 1)) edge([i, j], [i + 1, j]);
    if (!r.has(i + 1, j)) edge([i + 1, j], [i + 1, j + 1]);
    if (!r.has(i, j + 1)) edge([i + 1, j + 1], [i, j + 1]);
    if (!r.has(i - 1, j)) edge([i, j + 1], [i, j]);
  });
  const out: Polygon[] = [];
  for (const [key, ends] of from) {
    while (ends.length > 0) {
      const start = key.split(",").map(Number) as unknown as Point;
      const loop: Point[] = [start];
      let at = ends.pop()!;
      let way: Point = [at[0] - start[0], at[1] - start[1]];
      while (at[0] !== start[0] || at[1] !== start[1]) {
        const next = from.get(at.join())!;
        // Where two areas touch at a corner, keep to the one being followed.
        const pick = next.length === 1 ? 0 : next.findIndex((n) => (n[0] - at[0]) * -way[1] + (n[1] - at[1]) * way[0] > 0);
        const [to] = next.splice(Math.max(0, pick), 1);
        const turn: Point = [to![0] - at[0], to![1] - at[1]];
        if (turn[0] !== way[0] || turn[1] !== way[1]) loop.push(at);
        way = turn;
        at = to!;
      }
      out.push(loop);
    }
  }
  return out;
}

/** The corners that matter: every one dropped was within `off` of the line that replaces it. */
export function straightened(loop: Polygon, off: number): Polygon {
  if (loop.length <= 4) return loop;
  const run = (points: Polygon): Point[] => {
    const [a, b] = [points[0]!, points.at(-1)!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let far = 0;
    let at = -1;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i]!;
      const away = long === 0 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / long;
      if (away > far) [far, at] = [away, i];
    }
    return far <= off ? [a, b] : [...run(points.slice(0, at + 1)).slice(0, -1), ...run(points.slice(at))];
  };
  // Start from two corners sure to be kept: the furthest from the middle, and the furthest from that.
  const furthest = (from: Point) => loop.reduce((best, p, i) => (Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(loop[best]![0] - from[0], loop[best]![1] - from[1]) + 1e-9 ? i : best), 0);
  const middle: Point = [loop.reduce((s, p) => s + p[0], 0) / loop.length, loop.reduce((s, p) => s + p[1], 0) / loop.length];
  const first = furthest(middle);
  const turned = [...loop.slice(first), ...loop.slice(0, first)];
  const second = turned.reduce((best, p, i) => (Math.hypot(p[0] - turned[0]![0], p[1] - turned[0]![1]) > Math.hypot(turned[best]![0] - turned[0]![0], turned[best]![1] - turned[0]![1]) ? i : best), 0);
  const out = [...run(turned.slice(0, second + 1)).slice(0, -1), ...run([...turned.slice(second), turned[0]!]).slice(0, -1)];
  return out.length < 3 ? loop : out;
}

/** Corners cut again and again, which is a curve. */
function curved(loop: Polygon, times: number): Polygon {
  let out = loop;
  for (let n = 0; n < times; n++) {
    out = out.flatMap((p, i): Point[] => {
      const q = out[(i + 1) % out.length]!;
      return [
        [p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25],
        [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75],
      ];
    });
  }
  return out;
}

/** The tightest straight-sided outline round some points. */
function wrapped(points: readonly Point[]): Polygon {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** One outline, or several apart, ready to be asked how far off a point is. */
class Outline {
  private readonly segments: Float64Array;
  readonly box: readonly [number, number, number, number];
  constructor(loops: readonly Polygon[]) {
    const all = loops.flat();
    this.box = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
    this.segments = new Float64Array(loops.flatMap((loop) => loop.flatMap((p, i) => [...p, ...loop[(i + 1) % loop.length]!])));
  }
  /** Squares outside it, or less than nothing inside, and which way is straight out. */
  away(u: number, v: number, out: Float64Array): void {
    const s = this.segments;
    // Well outside, how far off the box round it is does as well.
    const bu = Math.max(this.box[0] - u, 0, u - this.box[2]);
    const bv = Math.max(this.box[1] - v, 0, v - this.box[3]);
    if (bu > 9 || bv > 9) {
      const d = Math.hypot(bu, bv);
      out[0] = d;
      out[1] = (u < this.box[0] ? -bu : bu) / d;
      out[2] = (v < this.box[1] ? -bv : bv) / d;
      return;
    }
    let best = Infinity;
    let inside = false;
    let du = 0;
    let dv = 0;
    for (let i = 0; i < s.length; i += 4) {
      const au = s[i]!;
      const av = s[i + 1]!;
      const eu = s[i + 2]! - au;
      const ev = s[i + 3]! - av;
      const pu = u - au;
      const pv = v - av;
      const along = Math.max(0, Math.min(1, (pu * eu + pv * ev) / (eu * eu + ev * ev || 1)));
      const qu = pu - eu * along;
      const qv = pv - ev * along;
      const d = qu * qu + qv * qv;
      if (d < best) {
        best = d;
        du = qu;
        dv = qv;
      }
      if (av > v !== av + ev > v && u < (eu * (v - av)) / ev + au) inside = !inside;
    }
    const d = Math.sqrt(best) || 1e-9;
    const sign = inside ? -1 : 1;
    out[0] = d * sign;
    out[1] = (du / d) * sign;
    out[2] = (dv / d) * sign;
  }
}

// ------------------------------------------------------------------ the ship

/** One solid part of the ship: an outline standing at a height, falling away at its edges. */
interface Part {
  readonly outline: Outline;
  readonly level: number;
  /** The height of its middle, and half its thickness. */
  readonly middle: number;
  readonly half: number;
  readonly margin: number;
  readonly bevel: number;
  readonly wall: number;
  /** Body parts on neighbouring decks run into one another. */
  readonly body: boolean;
  /** Noses on neighbouring decks do too, into the one nose. */
  readonly nose?: { readonly front: number; readonly tip: number };
  /** How high its middle is lifted at a distance across the ship, and how much thinner it is there. */
  readonly lift?: (v: number) => number;
  readonly thin?: (v: number) => number;
}

/** A part, and its place in the list of them all. */
interface Placed {
  readonly p: Part;
  readonly at: number;
}

/** A deck's rooms, as they lie in the ship's directions. */
export interface ShipCell {
  readonly level: number;
  readonly deck: number;
  readonly u: number;
  readonly v: number;
  readonly key: string;
}

export interface Hull {
  readonly style: HullStyle;
  /** The skin: corners, and which way each faces, in the ship's directions. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Each corner's height above the line painted round the ship. */
  readonly heights: Float32Array;
  readonly cells: readonly ShipCell[];
  /** The ship's middle line, across. */
  readonly keel: number;
  readonly levels: number;
  /** It stands on its drives, with its nose straight up. */
  readonly upright: boolean;
  /** The least and most the skin reaches along u, v and w. */
  readonly min: Vec3;
  readonly max: Vec3;
  /** Whether any deck has a wing that bends. */
  readonly winged: boolean;
  /** Whether splitting the wings (`Exterior.split`) makes any odds to her. */
  readonly splits: boolean;
  /** How long her nose is, as `Exterior.nose` has it, or absent when her bow has no room for one. */
  readonly nose?: number;
  /** Weapons out on a wing, which go up and down with it: how far, by level and where. */
  liftAt(level: number, u: number, v: number): number;
  /** Where a straight line first meets the skin, and which way the skin faces there. */
  meet(from: Vec3, way: Vec3, reach?: number): { readonly at: Vec3; readonly facing: Vec3 } | undefined;
  /** From the ship's directions to the plan's: x, height, y. */
  toPlan(p: Vec3): Vec3;
}

/** How many points the space round the ship is measured at: more is finer, and slower. */
const GRID = 450_000;

const FUEL = "fuel";
/** A wing wants at least this many squares of fuel standing at least this far out. */
const WING_SQUARES = 5;
const WING_REACH = 2;

/** Lumps: a sum of waves that never quite repeat. */
const lumps = (u: number, v: number, w: number) =>
  (Math.sin(u * 0.33 + v * 0.21 + 1.7) * Math.cos(v * 0.37 - w * 0.3) + Math.sin(w * 0.7 + u * 0.27) * Math.cos(u * 0.51 - v * 0.63 + 0.6) * 0.7 + Math.sin(u * 1.1 + w * 0.9) * Math.sin(v * 1.2 - w * 0.6) * 0.3) / 1.6;

/**
 * A hull for the plan, or nothing when there is nothing laid out. `detail`
 * scales how finely it is measured: less than 1 is quicker and has fewer faces.
 */
export function hullFor(plan: FloorPlan, manifest: Pick<Manifest, "usableTons" | "configuration" | "components" | "station">, exterior: Exterior = plan.exterior ?? {}, detail = 1): Hull | undefined {
  const points = GRID * detail;
  const [hx, hy] = heading(plan);
  const cells: ShipCell[] = [];
  for (const [deck, d] of plan.decks.entries()) {
    const level = levelOf(plan, deck);
    for (const [at, owner] of Object.entries(d.cells)) {
      const [x, y, half] = parseCell(at);
      // A cell a slanted wall cuts is in the ship when at least half of it is.
      if (half !== undefined && squaresIn([[x, y, half]]) + (d.cells[cellKey(x, y, otherHalf(half))] === undefined ? 0 : 1) < (CELL * CELL) / 2) continue;
      const [cx, cy] = [x + CELL / 2, y + CELL / 2];
      cells.push({ level, deck, u: hx * cx + hy * cy, v: -hy * cx + hx * cy, key: baseKey(owner) });
    }
  }
  if (cells.length === 0) return undefined;
  const levels = plan.decks.length;
  const name = exterior.style ?? styleFor(manifest);
  const style = STYLES[name];

  const least = (of: (c: ShipCell) => number, over = cells) => over.reduce((m, c) => Math.min(m, of(c)), Infinity) - CELL / 2;
  const most = (of: (c: ShipCell) => number, over = cells) => over.reduce((m, c) => Math.max(m, of(c)), -Infinity) + CELL / 2;
  const [u0, u1, v0, v1] = [least((c) => c.u), most((c) => c.u), least((c) => c.v), most((c) => c.v)];

  // The middle line is wherever the ship is most nearly the same on both sides.
  const taken = new Set(cells.map((c) => `${c.level},${c.u},${c.v}`));
  let keel = (v0 + v1) / 2;
  let alike = 0;
  for (let twice = Math.round((v0 + v1) * 2) - 16; twice <= (v0 + v1) * 2 + 16; twice++) {
    const share = cells.reduce((n, c) => n + (taken.has(`${c.level},${c.u},${twice / 2 - c.v}`) ? 1 : 0), 0) / cells.length;
    if (share > alike + 1e-9) [alike, keel] = [share, twice / 4];
  }
  const even = exterior.lopsided !== true;

  // A tall narrow ship with its drives at the bottom of the stack stands on them.
  const drives = cells.filter((c) => c.key === "manoeuvre" || c.key === "reaction" || (c.key === "jump" && !cells.some((d) => d.key === "manoeuvre")));
  const upright = levels >= 4 && drives.length > 0 && levels * PITCH >= Math.min(u1 - u0, v1 - v0) && drives.reduce((s, c) => s + c.level, 0) / drives.length < levels * 0.25;

  // Pictures of the decks, with room round the outside.
  const border = 12;
  // And ahead of it, for the longest nose there could be.
  const wide = Math.round((u1 - u0) / CELL + Math.max(9, (u1 - u0) * (LONGEST_NOSE / 100)) / CELL) + border * 2;
  // The middle line goes on a line of the picture or through the middle of a cell, so one half is the other turned over.
  const halfHigh = Math.ceil(Math.max(keel - v0, v1 - keel) / CELL) + border;
  const odd = Math.abs((keel - v0) / CELL - Math.round((keel - v0) / CELL)) > 0.25;
  const high = halfHigh * 2 + (odd ? 1 : 0);
  const originU = u0 - border * CELL;
  const originV = keel - (high * CELL) / 2;
  const column = (u: number) => Math.round((u - originU) / CELL - 0.5);
  const row = (v: number) => Math.round((v - originV) / CELL - 0.5);
  const across = (j: number) => originV + (j + 0.5) * CELL - keel;
  const picture = (keep: (c: ShipCell) => boolean) => {
    const r = new Raster(wide, high);
    for (const c of cells) {
      if (!keep(c)) continue;
      r.set(column(c.u), row(c.v));
      if (even) r.set(column(c.u), high - 1 - row(c.v));
    }
    return r;
  };

  // A plan with much of the ship left off it, fuel most of all, gets a fuller hull.
  const missing = (manifest.usableTons * 2) / [...allSquares(plan)].reduce((sum, c) => sum + c.area, 0) - 1;
  const fuller = Math.max(0, Math.min(1, missing)) * (style.round > 1 ? 1 : 0.4);
  const margin = style.margin + fuller;

  // A ship built as a ring or a lattice is open in the middle; in any other, a gap in the plan is something left off it.
  const hole = manifest.configuration === "dispersedStructure" || manifest.station === true ? 24 : Infinity;
  const outlined = (r: Raster, close: number): Outline | undefined => {
    const loops = trace(r.closed(close / CELL, hole))
      .map((loop) => curved(straightened(loop, style.straighten / CELL), style.curve))
      // A curve needs no more corners than its bends.
      .map((loop) => (style.curve === 0 ? loop : straightened(loop, 0.04)))
      .map((loop) => loop.map(([i, j]): Point => [originU + i * CELL, originV + j * CELL]));
    return loops.length === 0 ? undefined : new Outline(loops);
  };

  // An edge thinner than the grid the skin is found on would come out ragged.
  const grain = Math.max(0.22, Math.cbrt(((u1 - u0 + 8) * (halfHigh * 2 * CELL - 4) * (levels * PITCH + 6)) / points));
  const parts: Part[] = [];
  const spot = new Float64Array(3);
  const widest = { level: 0, squares: 0 };
  const isFuel = Array.from({ length: levels }, (_, level) => picture((c) => c.level === level && c.key === FUEL));
  // A corridor out to a gun is as much a part of the wing as the fuel round it.
  const isCorridor = Array.from({ length: levels }, (_, level) => picture((c) => c.level === level && c.key === CORRIDOR));
  const rooms = Array.from({ length: levels }, (_, level) => picture((c) => c.level === level && c.key !== FUEL && c.key !== CORRIDOR));
  // Rooms on their own out in the fuel, a gun at a wing's tip, belong to the wing. FP 14.4.
  const riders = rooms.map((r, level) => {
    const pieces = r.pieces().sort((a, b) => b.count() - a.count());
    const total = r.count();
    return pieces.slice(1).filter((p) => {
      let near = Infinity;
      let touches = false;
      p.each((i, j) => {
        near = Math.min(near, Math.abs(across(j)));
        touches ||= ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([a, b]) => isFuel[level]!.has(i + a, j + b) || isCorridor[level]!.has(i + a, j + b));
      });
      return touches && p.count() < total * 0.12 && near > 3;
    });
  });
  const halfOf = (r: Raster) => {
    let far = 0;
    r.each((_, j) => (far = Math.max(far, Math.abs(across(j)) + CELL / 2)));
    return far;
  };
  const inner = rooms.map((r, level) => r.where((i, j) => !riders[level]!.some((p) => p.has(i, j))));
  const whole = isFuel.map((r, level) => r.and(rooms[level]!).and(isCorridor[level]!));
  const flies = !upright && style.rough === undefined;
  /** Which way a deck's wings go, left to themselves: away from the middle of the ship. FP 14.4. */
  const leaning = (low: number, high: number) => (levels === 1 ? 6 : high === levels - 1 ? (low === 0 ? 8 : 22) : low === 0 ? -14 : 8);

  /**
   * Where each deck's wings leave the ship, for the decks that have them, and
   * whether they are joined to the wings of the deck above. Decks that are over
   * one another on the plan stay joined: a wing leaves the ship past whatever
   * is over or under it, and wings one over the other bend as one. Split, each
   * deck's wings go by themselves. FP 14.4.
   */
  const spread = (slope: (level: number) => number, split: boolean) => {
    const root = inner.map((_, level) => {
      // It has to clear every room beyond its root on the decks it bends towards.
      const way = slope(level);
      return Math.max(1, ...inner.map((r, other) => (other === level || (way > 0 && other > level) || (way < 0 && other < level) ? halfOf(r) : 0)));
    });
    const flying = isFuel.map((r) => flies && r.count() > 0);
    const tied = isFuel.map(() => false);
    for (let settled = false; !settled; ) {
      settled = true;
      for (let level = 0; level < levels; level++) {
        if (!flying[level]) continue;
        const outboard = isFuel[level]!.where((_, j) => Math.abs(across(j)) > root[level]!);
        if (outboard.count() * CELL * CELL >= WING_SQUARES * 2 && halfOf(outboard) - root[level]! >= WING_REACH) continue;
        flying[level] = false;
        settled = false;
      }
      for (let level = 0; !split && level + 1 < levels; level++) {
        const both = whole[level]!.where((i, j) => whole[level + 1]!.has(i, j));
        for (const [a, b] of [[level, level + 1], [level + 1, level]] as const) {
          if (!flying[a]) continue;
          const held = halfOf(both.where((_, j) => !flying[b] || Math.abs(across(j)) <= root[b]!));
          if (held <= root[a]!) continue;
          root[a] = held;
          settled = false;
        }
        const out = Math.max(root[level]!, root[level + 1]!);
        tied[level] = flying[level]! && flying[level + 1]! && halfOf(both) > out;
        if (tied[level] && root[level] !== root[level + 1]) {
          root[level] = root[level + 1] = out;
          settled = false;
        }
      }
    }
    return { root, flying, tied };
  };
  const chosen = exterior.wings;
  const split = exterior.split === true;
  const asked = (level: number) => chosen ?? leaning(level, level);
  const { root: roots, flying, tied } = spread(asked, split);
  const bendable = flying.some(Boolean) || [1, -1].some((way) => spread(() => way, split).flying.some(Boolean));
  const splits = split || [asked, () => 1, () => -1].some((slope) => JSON.stringify(spread(slope, false)) !== JSON.stringify(spread(slope, true)));
  /** The lowest and highest of the decks whose wings are joined to this one's. */
  const stackOf = (level: number): readonly [number, number] => {
    let [low, high] = [level, level];
    while (low > 0 && tied[low - 1]) low -= 1;
    while (tied[high]) high += 1;
    return [low, high];
  };
  const wings: ({ readonly root: number; readonly span: number; readonly rise: number } | undefined)[] = [];

  /** A nose ahead of a deck that reaches as far forward as any, where it ends square. FP 14.5. */
  let nose: number | undefined;
  const noseOf = (level: number, root: number): { readonly shape: Point[]; readonly bevel: number; readonly front: number; readonly tip: number } | undefined => {
    if (upright) return undefined;
    const front = most((c) => c.u, cells.filter((c) => c.level === level && Math.abs(c.v - keel) <= root));
    if (front < u1 - 2.5) return undefined;
    const edge = cells.filter((c) => c.level === level && c.u > front - 1.5);
    const [a, b] = [least((c) => c.v, edge), most((c) => c.v, edge)];
    const [left, right] = even ? [keel - Math.max(keel - a, b - keel), keel + Math.max(keel - a, b - keel)] : [a, b];
    const base = right - left;
    if (base < 1.5) return undefined;
    // A ship wider than she is long gets a blunt front, not a beak.
    const long = exterior.nose === undefined ? Math.min(base, 9, (u1 - u0) / 4) * style.nose : ((u1 - u0) * exterior.nose) / 100;
    nose = Math.max(nose ?? 0, (long / (u1 - u0)) * 100);
    if (long < 0.2) return undefined;
    const mid = (left + right) / 2;
    const shape: Point[] = [[front - 2, left], [front, left]];
    if (style.tip === 0) for (let k = 1; k < 12; k++) shape.push([front + long * Math.sin((Math.PI * k) / 12), mid - (base / 2) * Math.cos((Math.PI * k) / 12)]);
    else shape.push([front + long, mid - (base / 2) * style.tip], [front + long, mid + (base / 2) * style.tip]);
    shape.push([front, right], [front - 2, right]);
    return { shape, bevel: Math.max(style.bevel, Math.min(base / 2, long) * 0.8), front, tip: front + long };
  };

  for (let level = 0; level < levels; level++) {
    const all = whole[level]!;
    if (all.count() === 0) {
      wings.push(undefined);
      continue;
    }
    const winged = flying[level]!;
    const root = roots[level]!;
    const [low, high] = stackOf(level);
    const slope = chosen ?? leaning(low, high);
    // Joined wings bend alike, out to the tip of the longest.
    const span = Math.max(...whole.slice(low, high + 1).map(halfOf));
    wings.push(winged ? { root, span, rise: slope } : undefined);
    const body = all.where((_, j) => !winged || Math.abs(across(j)) <= root);
    if (body.count() > widest.squares) Object.assign(widest, { level, squares: body.count() });

    const middle = level * PITCH + PITCH / 2;
    if (body.count() > 0) {
      const ahead = noseOf(level, winged ? root : Infinity);
      if (ahead !== undefined && style.round > 1) {
        // On a rounded hull it is all one shape with the deck behind it.
        const within = new Outline([ahead.shape]);
        for (let j = 0; j < body.high; j++) for (let i = 0; i < body.wide; i++) {
          within.away(originU + (i + 0.5) * CELL, originV + (j + 0.5) * CELL, spot);
          if (spot[0]! <= 0) body.set(i, j);
        }
      }
      let outline: Outline | undefined;
      if (style.dart === true) {
        const corners: Point[] = [];
        for (const r of rooms.concat(isFuel, isCorridor)) r.where((_, j) => !winged || Math.abs(across(j)) <= root).each((i, j) => corners.push([i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]));
        outline = new Outline([wrapped(corners).map(([i, j]): Point => [originU + i * CELL, originV + j * CELL])]);
      } else outline = outlined(body, style.close);
      if (outline !== undefined) parts.push({ outline, level, middle, half: PITCH / 2, margin, bevel: style.bevel, wall: style.wall, body: true });
      if (outline !== undefined && ahead !== undefined && style.round === 1) parts.push({ outline: new Outline([ahead.shape]), level, middle, half: PITCH / 2, margin, bevel: ahead.bevel, wall: style.wall * 0.6, body: false, nose: ahead });
    }
    if (winged) {
      const wing = all.where((_, j) => Math.abs(across(j)) > root - 3);
      const out = (v: number) => Math.max(0, Math.abs(v - keel) - root);
      const tan = Math.tan((slope * Math.PI) / 180);
      const long = Math.max(1, span - root);
      // Bevelled wings bend at the root; rounded ones curve up all the way out to the same tip.
      const lift = style.round > 1 ? (v: number) => (tan * out(v) ** 2) / long : (v: number) => tan * out(v);
      const stand = Math.min(1.5, Math.hypot(1, tan));
      const thin = (v: number) => (1 - 0.4 * Math.min(1, out(v) / long)) * stand;
      const outline = outlined(wing, Math.min(style.close, 2));
      if (outline !== undefined) parts.push({ outline, level, middle, half: style.wall > 0.5 ? 0.85 : 0.8, margin: Math.min(margin, 0.9), bevel: style.wingBevel, wall: Math.max(style.wall, 0.4, Math.min(0.75, grain * 1.9)), body: false, lift, thin });
      if (low !== high) Object.assign(parts.at(-1)!, { half: PITCH / 2, wall: style.wall });
      for (const rider of riders[level]!) {
        const pod = outlined(rider, 0.5);
        if (pod === undefined) continue;
        parts.push({ outline: pod, level, middle, half: 0.72, margin: Math.min(0.45, margin), bevel: Math.min(style.bevel, 1), wall: Math.max(style.wall, 0.25), body: false, lift });
      }
    }
  }

  // A spine down the top of the body.
  if (style.spine === true && !upright) {
    const top = parts.filter((p) => p.body).at(-1)!;
    const [bu0, bv0, bu1, bv1] = top.outline.box;
    const [long, half] = [bu1 - bu0, Math.min(3, (bv1 - bv0) * 0.13)];
    if (long > 8 && half >= 0.8) {
      const shape: Point[] = [[bu0 + 0.5, keel - half], [bu0 + long * 0.62, keel - half], [bu0 + long * 0.78, keel - half * 0.4], [bu0 + long * 0.78, keel + half * 0.4], [bu0 + long * 0.62, keel + half], [bu0 + 0.5, keel + half]];
      parts.push({ outline: new Outline([shape]), level: top.level, middle: top.middle + PITCH / 2, half: 0.9 + style.crown * 0.8, margin: 0.3, bevel: 1.2, wall: 0, body: false });
    }
  }

  // ---------------------------------------------------------------- the field

  const bodies = parts.map((p, at) => ({ p, at })).filter(({ p }) => p.body).sort((a, b) => a.p.level - b.p.level);
  const others = parts.map((p, at) => ({ p, at })).filter(({ p }) => !p.body && p.nose === undefined);
  // Decks one over the other share one nose, brought down to the height of a single deck at its tip. FP 14.5.
  const noses: { readonly decks: Placed[]; middle: number; front: number; tip: number }[] = [];
  for (const [at, p] of parts.entries()) {
    if (p.nose === undefined) continue;
    const under = noses.at(-1);
    if (under === undefined || under.decks.at(-1)!.p.level !== p.level - 1) noses.push({ decks: [{ p, at }], middle: p.middle, ...p.nose });
    else {
      under.decks.push({ p, at });
      Object.assign(under, { middle: (under.decks[0]!.p.middle + p.middle) / 2, front: Math.max(under.front, p.nose.front), tip: Math.max(under.tip, p.nose.tip) });
    }
  }
  const { round, blend, lean, crown } = style;
  /** Squares in from the edge at which the roof is at its highest. */
  const crownSpan = (() => {
    const top = bodies.at(-1);
    if (top === undefined || crown === 0) return 1;
    const [bu0, bv0, bu1, bv1] = top.p.outline.box;
    let deepest = 0;
    const found = new Float64Array(3);
    for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
      top.p.outline.away(bu0 + ((bu1 - bu0) * i) / 24, bv0 + ((bv1 - bv0) * j) / 24, found);
      deepest = Math.max(deepest, -found[0]!);
    }
    return Math.max(1, Math.min(8, deepest * 0.8));
  })();
  /** Two parts as one, run together over a short distance when the style blends. */
  const join = (a: number, b: number) => {
    if (blend === 0) return Math.min(a, b);
    const near = Math.max(0, blend - Math.abs(a - b)) / blend;
    return Math.min(a, b) - near * near * blend * 0.25;
  };
  /** From how far inside an outline a point is, and how far it is from the middle of the part's height, both out of 1. */
  const cap = (inside: number, off: number, wall: number) => {
    const rise = Math.max(0, off - wall) / (1 - wall);
    const side = Math.max(0, 1 + inside);
    if (off > 1) return Math.max(rise, 0) + side - 1;
    return round === 1 ? rise + side - 1 : Math.sqrt(rise * rise + side * side) - 1;
  };
  // A tall round ship is one shape from top to bottom, not a stack of plates.
  const stacked = round > 1 && bodies.length >= 5;
  const level = new Float64Array(levels);
  /** Less than nothing inside the ship. `away` holds each part's distance from its outline. */
  const field = (away: ArrayLike<number>, u: number, v: number, w: number, bodies: readonly Placed[], others: readonly Placed[]): number => {
    let out = 9;
    for (let k = 0; k < bodies.length; k++) level[k] = away[bodies[k]!.at]!;
    if (stacked) for (let k = 0; k < bodies.length; k++) {
      let sum = 0;
      let share = 0;
      for (let d = -2; d <= 2; d++) {
        const other = bodies[k + d];
        if (other === undefined) continue;
        sum += away[other.at]! * (3 - Math.abs(d));
        share += 3 - Math.abs(d);
      }
      level[k] = sum / share;
    }
    for (let k = 0; k < bodies.length; k++) {
      const { p } = bodies[k]!;
      const inside = (level[k]! - p.margin) / p.bevel;
      const above = bodies[k + 1];
      // The top deck's roof and the bottom one's belly swell towards the middle.
      const swell = crown === 0 || p.nose !== undefined ? 0 : w > p.middle ? (above === undefined ? crown : 0) : k === 0 ? crown / 2 : 0;
      // A rounded hull swells all the way in from its edge, so there is no shoulder where the roof begins.
      const deep = swell === 0 ? 0 : Math.max(0, Math.min(1, (p.margin - level[k]! - (round === 1 ? p.bevel * 0.5 : 0)) / (round === 1 ? crownSpan : crownSpan + p.bevel * 0.5)));
      const half = p.half + swell * (round === 1 ? deep : deep * (2 - deep));
      if (!stacked || (w > p.middle ? above === undefined : k === 0)) out = Math.min(out, cap(inside, Math.abs(w - p.middle) / half, p.wall));
      if (above === undefined || above.p.level !== p.level + 1 || w < p.middle || w > above.p.middle) continue;
      const over = (level[k + 1]! - above.p.margin) / above.p.bevel;
      const t = (w - p.middle) / (above.p.middle - p.middle);
      if (stacked) {
        out = Math.min(out, inside + (over - inside) * t);
        continue;
      }
      out = Math.min(out, Math.max(inside, over));
      if (round > 1) {
        // Each deck's outline becomes the next one's on the way up.
        const [a, b] = [Math.max(-1, Math.min(1, inside)), Math.max(-1, Math.min(1, over))];
        out = Math.min(out, a + (b - a) * t);
      } else if (lean > 0) {
        out = Math.min(out, Math.max(inside, over - (lean / above.p.bevel) * (1 - t)), Math.max(over, inside - (lean / p.bevel) * t));
      }
    }
    for (const { p, at } of others) {
      const inside = (away[at]! - p.margin) / p.bevel;
      const half = p.half * (p.thin?.(v) ?? 1);
      out = join(out, cap(inside, Math.abs(w - p.middle) / half, p.wall));
    }
    return style.rough === undefined ? out : out + lumps(u, v, w) * style.rough;
  };

  const bows = noses.flatMap((n) => n.decks);
  const every = [...bodies, ...bows, ...others];
  type Field = (away: ArrayLike<number>, u: number, v: number, w: number) => number;
  const fixed = others.filter(({ p }) => p.lift === undefined);
  // Bent wings are found flat, each by itself, and bent afterwards: a thin
  // edge lies true to the grid when it is level and comes out ragged when not.
  // Wings that are joined are found as the decks of a hull are, in one piece.
  const bent = flying.flatMap((flown, low) => {
    if (!flown || tied[low - 1]) return [];
    const high = stackOf(low)[1];
    const own = others.filter(({ p }) => p.lift !== undefined && p.level >= low && p.level <= high);
    const plates = own.filter(({ p }) => p.thin !== undefined);
    if (plates.length === 0) return [];
    const [decks, rest] = low === high ? [[], own] : [plates, own.filter((o) => !plates.includes(o))];
    const shape: Field = (away, u, v, w) => field(away, u, v, w, decks, rest);
    return [{ shape, own, low, high, lift: plates[0]!.p.lift! }];
  });
  /** Where a height on a nose was before it was brought down towards its tip. */
  const untapered = ({ decks, middle, front, tip }: (typeof noses)[number], u: number, w: number) => {
    const along = Math.max(0, Math.min(1, (u - front) / (tip - front)));
    return middle + (w - middle) / (1 - (1 - 1 / decks.length) * along);
  };
  const middle: Field = (away, u, v, w) => {
    let out = field(away, u, v, w, bodies, fixed);
    for (const nose of noses) out = Math.min(out, field(away, u, v, untapered(nose, u, w), nose.decks, []));
    return out;
  };
  const solid: Field = (away, u, v, w) => bent.reduce((out, wing) => Math.min(out, wing.shape(away, u, v, w - wing.lift(v))), middle(away, u, v, w));
  const here = new Float64Array(parts.length);
  const slopeU = new Float64Array(parts.length);
  const slopeV = new Float64Array(parts.length);
  const probe = new Float64Array(parts.length);
  const survey = (u: number, v: number, over: readonly Placed[]) => {
    for (const { p, at: k } of over) {
      p.outline.away(u, v, spot);
      here[k] = spot[0]!;
      slopeU[k] = spot[1]!;
      slopeV[k] = spot[2]!;
    }
  };
  /** Which way the skin faces at a point, straight out of the ship. */
  const facing = (u: number, v: number, w: number, within: Field, over: readonly Placed[]): [number, number, number] => {
    survey(u, v, over);
    const e = 1e-3;
    const at = (du: number, dv: number, dw: number) => {
      for (let k = 0; k < probe.length; k++) probe[k] = here[k]! + slopeU[k]! * du + slopeV[k]! * dv;
      return within(probe, u + du, v + dv, w + dw);
    };
    const n: [number, number, number] = [at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e)];
    const long = Math.hypot(...n) || 1;
    return [n[0] / long, n[1] / long, n[2] / long];
  };

  // ----------------------------------------------------------------- the skin

  const line = widest.level * PITCH + PITCH / 2;
  const pieces = [
    contour(middle, [...bodies, ...bows, ...fixed], -1.2 - style.crown / 2 - (style.rough ?? 0) * 3, levels * PITCH + 1.4 + style.crown + (style.rough ?? 0) * 3, points, line),
    ...bent.map(({ shape, own, low, high, lift }) => {
      const [bottom, roof] = [low * PITCH + PITCH / 2, high * PITCH + PITCH / 2];
      const spare = low === high ? 0 : style.crown;
      return contour(shape, own, bottom - 1.6 - spare / 2, roof + 1.6 + spare, points / 3, line >= bottom && line <= roof ? line : (bottom + roof) / 2, lift);
    }),
  ];

  /** The skin of some of the parts, between two heights. */
  function contour(inside: Field, over: readonly Placed[], bottom: number, roof: number, grid: number, line: number, lift?: (v: number) => number, spare = 0): { positions: Float32Array; normals: Float32Array; heights: Float32Array } {
    const reach = margin + 1 + (style.rough ?? 0) * 6 + spare;
    const boxes = over.map(({ p }) => p.outline.box);
    const low: [number, number, number] = [Math.min(...boxes.map((b) => b[0])) - reach, Math.min(...boxes.map((b) => b[1])) - reach, bottom - spare];
    const lofty: [number, number, number] = [Math.max(...boxes.map((b) => b[2])) + reach, Math.max(...boxes.map((b) => b[3])) + reach, roof + spare];
    if (even) {
      const half = Math.max(keel - low[1], lofty[1] - keel);
      [low[1], lofty[1]] = [keel - half, keel + half];
    }
    const volume = (lofty[0] - low[0]) * (lofty[1] - low[1]) * (lofty[2] - low[2]);
    const step = Math.max(0.2, Math.cbrt(volume / grid));
    const count = [0, 1, 2].map((k) => Math.ceil((lofty[k]! - low[k]!) / step) + 1) as [number, number, number];
    // One row of points runs along the middle line, so the two sides come out the same.
    if (even && count[1] % 2 === 0) count[1] += 1;
    if (even) low[1] = keel - ((count[1] - 1) / 2) * step;
    const [nu, nv, nw] = count;
    const values = new Float32Array(nu * nv * nw);
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const [u, v] = [low[0] + i * step, low[1] + j * step];
        for (const { p, at } of over) {
          p.outline.away(u, v, spot);
          here[at] = spot[0]!;
        }
        for (let k = 0; k < nw; k++) values[(k * nv + j) * nu + i] = inside(here, u, v, low[2] + k * step);
      }
    }

    // Parts that run together swell where they meet. A skin that reaches the edge
    // of what was measured would be cut open there, so then more is measured.
    const open = values.some((x, at) => {
      if (x >= 0) return false;
      const [i, j, k] = [at % nu, Math.floor(at / nu) % nv, Math.floor(at / (nu * nv))];
      return i < 2 || j < 2 || k < 2 || i === nu - 1 || j === nv - 1 || k === nw - 1;
    });
    if (open && spare < 8) return contour(inside, over, bottom, roof, grid, line, lift, spare + 1);

    // Dual contouring: a corner in each little cube the skin passes through, put
    // where the faces round it meet, so a sharp edge comes out sharp.
    const strides = [1, nu, nu * nv] as const;
    const corner = new Map<number, { p: number[]; n: number[] }>();
    const quads: { cubes: [number, number, number, number]; flip: boolean }[] = [];
    for (let axis = 0; axis < 3; axis++) {
      const [a, b] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
      for (let k = 1; k < nw - 1; k++) {
        for (let j = 1; j < nv - 1; j++) {
          for (let i = 1; i < nu - 1; i++) {
            const at = (k * nv + j) * nu + i;
            const [f0, f1] = [values[at]!, values[at + strides[axis]!]!];
            if (f0 < 0 === f1 < 0) continue;
            const p = [low[0] + i * step, low[1] + j * step, low[2] + k * step] as [number, number, number];
            p[axis]! += (f0 / (f0 - f1)) * step;
            const n = facing(...p, inside, over);
            const cubes: [number, number, number, number] = [at, at - strides[a]!, at - strides[a]! - strides[b]!, at - strides[b]!];
            for (const cube of cubes) {
              const c = corner.get(cube) ?? { p: [], n: [] };
              c.p.push(...p);
              c.n.push(...n);
              corner.set(cube, c);
            }
            quads.push({ cubes, flip: f0 >= 0 });
          }
        }
      }
    }
    const index = new Map<number, number>();
    const points: number[] = [];
    const hold = round === 1 && style.rough === undefined ? 0.02 : 0.25;
    for (const [cube, { p, n }] of corner) {
      const many = p.length / 3;
      const mean = [0, 1, 2].map((d) => p.reduce((s, x, i) => (i % 3 === d ? s + x : s), 0) / many);
      // Least squares for the point on every face at once, held near their middle where they do not settle it.
      const m = [hold, 0, 0, hold, 0, hold];
      const r = [0, 0, 0];
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = [n[i]!, n[i + 1]!, n[i + 2]!];
        const d = x * (p[i]! - mean[0]!) + y * (p[i + 1]! - mean[1]!) + z * (p[i + 2]! - mean[2]!);
        m[0]! += x * x;
        m[1]! += x * y;
        m[2]! += x * z;
        m[3]! += y * y;
        m[4]! += y * z;
        m[5]! += z * z;
        r[0]! += x * d;
        r[1]! += y * d;
        r[2]! += z * d;
      }
      const [xx, xy, xz, yy, yz, zz] = m as [number, number, number, number, number, number];
      const [c0, c1, c2] = [yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy];
      const det = xx * c0 + xy * c1 + xz * c2;
      const [r0, r1, r2] = r as [number, number, number];
      const move = [
        (c0 * r0 + c1 * r1 + c2 * r2) / det,
        (c1 * r0 + (xx * zz - xz * xz) * r1 + (xy * xz - xx * yz) * r2) / det,
        (c2 * r0 + (xy * xz - xx * yz) * r1 + (xx * yy - xy * xy) * r2) / det,
      ];
      const base = [cube % nu, Math.floor(cube / nu) % nv, Math.floor(cube / (nu * nv))];
      index.set(cube, points.length / 3);
      for (let d = 0; d < 3; d++) {
        const from = low[d]! + base[d]! * step;
        points.push(Math.max(from, Math.min(from + step, mean[d]! + move[d]!)));
      }
    }

    // Painted by where it was, then bent.
    const heightOf = Float32Array.from({ length: points.length / 3 }, (_, i) => {
      const [u, w] = [points[i * 3]!, points[i * 3 + 2]!];
      // The painted line follows a nose down to its tip.
      const nose = lift === undefined ? noses.find(({ decks }) => line > decks[0]!.p.middle - PITCH && line < decks.at(-1)!.p.middle + PITCH) : undefined;
      return (nose === undefined ? w : untapered(nose, u, w)) - line;
    });
    if (lift !== undefined) for (let i = 0; i < points.length; i += 3) points[i + 2]! += lift(points[i + 1]!);

    const triangles: number[] = [];
    const at = (i: number): Vec3 => [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
    for (const { cubes, flip } of quads) {
      const q = cubes.map((c) => index.get(c)!) as [number, number, number, number];
      if (flip) q.reverse();
      const [a, b, c, d] = q.map(at) as [Vec3, Vec3, Vec3, Vec3];
      const far = (p: Vec3, r: Vec3) => (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2;
      if (far(a, c) <= far(b, d)) triangles.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      else triangles.push(q[1], q[2], q[3], q[1], q[3], q[0]);
    }

    // Each triangle's corners face the way of the faces round them, but only those near enough its own.
    const faces = new Float32Array(triangles.length);
    const around: number[][] = Array.from({ length: points.length / 3 }, () => []);
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [at(triangles[t]!), at(triangles[t + 1]!), at(triangles[t + 2]!)];
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      faces.set([e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], t);
      for (let k = 0; k < 3; k++) around[triangles[t + k]!]!.push(t);
    }
    const positions = new Float32Array(triangles.length * 3);
    const normals = new Float32Array(triangles.length * 3);
    const heights = new Float32Array(triangles.length);
    const near = Math.cos((style.crease * Math.PI) / 180);
    const size = (t: number) => Math.hypot(faces[t]!, faces[t + 1]!, faces[t + 2]!) || 1e-12;
    for (let t = 0; t < triangles.length; t += 3) {
      const own = size(t);
      for (let k = 0; k < 3; k++) {
        const i = triangles[t + k]!;
        const n = [0, 0, 0] as [number, number, number];
        for (const f of around[i]!) {
          const dot = (faces[f]! * faces[t]! + faces[f + 1]! * faces[t + 1]! + faces[f + 2]! * faces[t + 2]!) / (own * size(f));
          if (dot < near) continue;
          for (let d = 0; d < 3; d++) n[d]! += faces[f + d]!;
        }
        const long = Math.hypot(...n) || 1;
        for (let d = 0; d < 3; d++) {
          positions[(t + k) * 3 + d] = points[i * 3 + d]!;
          normals[(t + k) * 3 + d] = n[d]! / long;
        }
        heights[t + k] = heightOf[i]!;
      }
    }
    return { positions, normals, heights };
  }

  const joined = (part: "positions" | "normals" | "heights") => {
    const out = new Float32Array(pieces.reduce((n, piece) => n + piece[part].length, 0));
    pieces.reduce((from, piece) => (out.set(piece[part], from), from + piece[part].length), 0);
    return out;
  };
  const positions = joined("positions");
  const normals = joined("normals");
  const heights = joined("heights");

  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, positions[i]!);
    max[i % 3] = Math.max(max[i % 3]!, positions[i]!);
  }
  const value = (u: number, v: number, w: number) => {
    for (let k = 0; k < parts.length; k++) {
      parts[k]!.outline.away(u, v, spot);
      here[k] = spot[0]!;
    }
    return solid(here, u, v, w);
  };

  return {
    style: name,
    positions,
    normals,
    heights,
    cells,
    keel,
    levels,
    upright,
    min,
    max,
    winged: bendable,
    splits,
    ...(nose === undefined ? {} : { nose }),
    liftAt(level, u, v) {
      for (const { p } of others) {
        const [bu0, bv0, bu1, bv1] = p.outline.box;
        if (p.level === level && p.lift !== undefined && p.thin === undefined && u > bu0 && u < bu1 && v > bv0 && v < bv1) return p.lift(v);
      }
      const wing = others.find(({ p }) => p.level === level && p.thin !== undefined);
      return wing?.p.lift?.(v) ?? 0;
    },
    meet(from, way, long = 200) {
      let before = value(...from);
      if (before < 0) return undefined;
      for (let t = 0.2; t <= long; t += 0.2) {
        const p = [0, 1, 2].map((d) => from[d]! + way[d]! * t) as unknown as Vec3;
        if (p.some((x, d) => (way[d]! > 0 && x > max[d]! + 1) || (way[d]! < 0 && x < min[d]! - 1))) return undefined;
        const now = value(...p);
        if (now < 0) {
          let [a, b] = [t - 0.2, t];
          for (let n = 0; n < 12; n++) {
            const mid = (a + b) / 2;
            if (value(from[0] + way[0] * mid, from[1] + way[1] * mid, from[2] + way[2] * mid) < 0) b = mid;
            else a = mid;
          }
          const hit: Vec3 = [from[0] + way[0] * b, from[1] + way[1] * b, from[2] + way[2] * b];
          return { at: hit, facing: facing(...hit, solid, every) };
        }
        before = now;
      }
      return undefined;
    },
    toPlan: ([u, v, w]) => [hx * u - hy * v, w, hy * u + hx * v],
  };
}
