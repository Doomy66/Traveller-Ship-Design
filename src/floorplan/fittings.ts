/**
 * Doors and furniture for a suggested layout. FloorPlanSpec 7.9.4.
 *
 * Works from the rooms as they are drawn: a way into each from the passage
 * beside it, and on until every room can be walked to; a big door from the hold
 * out through the hull; an airlock for the crew; and library pieces to say what
 * each room is. The pieces are a token few, clear of the doors, for the
 * designer to add to or clear away.
 *
 * Positions here are in half squares until a fixture is made.
 */

import { accessCells, joinsDecks } from "./check";
import { regions, type Region } from "./geometry";
import type { Component, Manifest } from "./manifest";
import type { Deck, EdgeKind, Fixture, FloorPlan, Rotation, Slope } from "./plan";
import { CORRIDOR, baseKey, cellKey, edgeSize, edgesOf, otherHalf, parseCell, partsOf, replaceDeck, slantOf, slopeOf, type Half, type Slant } from "./plan";
import { footprint, symbolById } from "./symbols";

type SideOf = "n" | "s" | "w" | "e";

/** A straight stretch of a room's edge, by the wall it is on. */
interface Run {
  readonly side: SideOf;
  /** Where it starts, on the north or west edge of a cell. */
  readonly x: number;
  readonly y: number;
  readonly long: number;
}

interface Room {
  readonly key: string;
  readonly component: Component | undefined;
  /** Its whole cells: a slanted wall is no place for a piece, and seldom one for a door. */
  readonly cells: ReadonlySet<number>;
  /** The box round it: first and last column and row, the last not included. */
  readonly box: readonly [number, number, number, number];
}

const at = (x: number, y: number): number => (x + 1) * 8192 + y + 1;
const spot = (key: number): readonly [number, number] => [Math.floor(key / 8192) - 1, (key % 8192) - 1];
const STEPS: Readonly<Record<SideOf, readonly [number, number]>> = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

/** The stretches of a room's edge with something in particular the other side, longest first. */
function runsOf(cells: ReadonlySet<number>, beyond: (key: number) => boolean): Run[] {
  const lines = new Map<string, number[]>();
  for (const key of cells) {
    const [x, y] = spot(key);
    for (const side of ["n", "s", "w", "e"] as const) {
      const [dx, dy] = STEPS[side];
      const next = at(x + dx, y + dy);
      if (cells.has(next) || !beyond(next)) continue;
      const flat = side === "n" || side === "s";
      const line = `${side}${flat ? y + (side === "s" ? 1 : 0) : x + (side === "e" ? 1 : 0)}`;
      const list = lines.get(line) ?? [];
      list.push(flat ? x : y);
      lines.set(line, list);
    }
  }
  const runs: Run[] = [];
  for (const [line, list] of lines) {
    const side = line[0] as SideOf;
    const across = Number(line.slice(1));
    list.sort((a, b) => a - b);
    let from = 0;
    for (let i = 1; i <= list.length; i++) {
      if (i < list.length && list[i] === list[i - 1]! + 1) continue;
      const start = list[from]!;
      runs.push({ side, ...(side === "n" || side === "s" ? { x: start, y: across } : { x: across, y: start }), long: i - from });
      from = i;
    }
  }
  return runs.sort((a, b) => b.long - a.long);
}

/** One deck being fitted out. */
class Fitter {
  readonly fixtures: Fixture[] = [];
  /** Cells to keep clear, by the doors, and those something stands on. */
  readonly taken = new Set<number>();

  constructor(private readonly deck: number) {}

  /** A door of some width in the middle of a stretch of wall, on whole squares where it can be. */
  door(kind: EdgeKind, run: Run, wide: number): void {
    const flat = run.side === "n" || run.side === "s";
    const start = flat ? run.x : run.y;
    const long = Math.min(run.long, wide);
    let from = start + Math.floor((run.long - long) / 2);
    if (from % 2 !== 0) from += from + 1 + long <= start + run.long ? 1 : from > start ? -1 : 0;
    const [x, y] = flat ? [from, run.y] : [run.x, from];
    this.fixtures.push({ kind, deck: this.deck, x: x / 2, y: y / 2, edge: flat ? "n" : "w", ...(long === 2 ? {} : { length: long / 2 }) });
    // A square clear either side of it.
    for (let i = 0; i < long; i++) for (let k = -2; k < 2; k++) this.taken.add(flat ? at(from + i, run.y + k) : at(run.x + k, from + i));
  }

  /** A door in a slanted wall. */
  slanted(kind: EdgeKind, door: Slanted): void {
    this.fixtures.push({ kind, deck: this.deck, ...door });
    for (const key of edgesOf(door)) {
      const [x, y] = key.split(",").map((v) => Number(v) * 2) as [number, number];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) this.taken.add(at(x + i, y + j));
    }
  }

  wall(run: Run): void {
    const flat = run.side === "n" || run.side === "s";
    this.fixtures.push({ kind: "wall", deck: this.deck, x: run.x / 2, y: run.y / 2, edge: flat ? "n" : "w", ...(run.long === 2 ? {} : { length: run.long / 2 }) });
  }

  /** A wall across a passage with a hatch in it. */
  bulkhead(run: Run): void {
    this.wall(run);
    this.door("iris", run, 2);
  }

  /** Stand a piece somewhere in a room, if there is room for it there. */
  put(room: Room, id: string, x: number, y: number, rotation: Rotation = 0, byDoor = false): boolean {
    const symbol = symbolById(id);
    if (symbol === undefined) return false;
    const [w, h] = footprint(symbol, rotation).map((n) => n * 2) as [number, number];
    const under: number[] = [];
    for (let i = x; i < x + w; i++) {
      for (let j = y; j < y + h; j++) {
        const key = at(i, j);
        if (!room.cells.has(key) || (!byDoor && this.taken.has(key))) return false;
        under.push(key);
      }
    }
    for (const key of under) this.taken.add(key);
    this.fixtures.push({ kind: "symbol", deck: this.deck, x: x / 2, y: y / 2, rotation, symbol: id });
    return true;
  }

  /** The same piece over and over, so far apart, up to so many. Gives how many there was room for. */
  rows(room: Room, id: string, step: readonly [number, number], most: number, rotation: Rotation = 0, inset = 1): number {
    const [x0, x1, y0, y1] = room.box;
    let count = 0;
    for (let x = x0 + inset; x < x1 && count < most; x += step[0]) for (let y = y0 + inset; y < y1 && count < most; y += step[1]) if (this.put(room, id, x, y, rotation)) count += 1;
    return count;
  }

  /** Each of some pieces wherever there is first room for it, from the side of the room away from the passage. */
  drop(room: Room, pieces: readonly (readonly [string, Rotation])[], fromBelow: boolean): void {
    const [x0, x1, y0, y1] = room.box;
    for (const [id, rotation] of pieces) {
      const high = footprint(symbolById(id)!, rotation)[1] * 2;
      done: for (let k = 0; k <= y1 - y0 - high; k++) {
        const y = fromBelow ? y1 - high - k : y0 + k;
        for (let x = x0; x < x1; x++) if (this.put(room, id, x, y, rotation)) break done;
      }
    }
  }
}

/** What stands in a room, by what it is. `outer` is the side of it away from the passage. */
function furnish(fit: Fitter, room: Room, outer: "n" | "s"): void {
  const { component, box: [x0, x1, y0, y1], cells } = room;
  if (component === undefined) return;
  const { key, label, group, carries = "" } = component;
  const below = outer === "s";
  const [wide, high] = [x1 - x0, y1 - y0];
  const middle = Math.floor((y0 + y1) / 2);
  const many = Math.max(1, Math.floor(cells.size / 24));
  /** Turned to face the hull. */
  const out: Rotation = below ? 180 : 0;
  const desk: Rotation = below ? 270 : 90;

  if (key === "bridge") {
    for (let x = x0; x < x1 && !fit.put(room, "console-wide", x, middle - 3); x++);
    for (let x = x0 + Math.floor(wide / 2); x < x1; x++) if (fit.put(room, "sheet-holo-table", x, middle - 2)) break;
    for (const [y, turn] of [[y0, 90], [y1 - 2, 270]] as const) for (let x = x0 + 2, n = 0; x < x1 && n < 3; x++) if (fit.put(room, "console", x, y, turn)) [x, n] = [x + 4, n + 1];
    fit.drop(room, [["sheet-computer", 0]], false);
  } else if (key === "commonAreas") {
    if (/#\d*[13579]$/.test(room.key) || !room.key.includes("#")) fit.drop(room, [["sheet-galley", 0], ["sheet-mess-table", 0], ["sheet-mess-table", 0], ["sheet-table-round", 0]], below);
    if (!/#\d*[13579]$/.test(room.key)) fit.drop(room, [["sheet-couch", 0], ["sheet-booth", 0], ["sheet-gaming-round", 0], ["sheet-couch", 0]], below);
  } else if (group === "weapons") {
    const drill = /^\w+ Turret.*Laser Drill/.test(label);
    if (cells.size <= 12) {
      if (!fit.put(room, drill ? "mining-laser" : "fixed-gun", x0, below ? y1 - 4 : y0, drill ? (below ? 270 : 90) : out, true)) fit.drop(room, [["machinery-1", 0]], below);
    } else if (/Turret|Barbette|Bay|Cannon|Mount|Battery/.test(label)) {
      fit.drop(room, Array.from({ length: Math.min(3, Math.ceil(many / 4)) }, () => ["fixed-gun-heavy", out] as const), below);
      if (cells.size > 144) fit.rows(room, "machinery-5", [6, 6], 6);
      else fit.drop(room, [["sheet-panel-1", 0]], below);
    } else if (!/Missile|Sand/.test(label)) fit.rows(room, "machinery-5", [6, 6], 4);
    else fit.rows(room, "sheet-cargo-5x5", [2, 2], 8, 0, 0);
  } else if (key === "manoeuvre") {
    for (let y = y0 + (high % 4) / 2; y + 4 <= y1; y += 4) {
      if ((y - y0) / 4 > 12) break;
      fit.put(room, "nozzle-wide", x1 - 2, y, 270);
      if (wide >= 7) fit.put(room, "machinery-5", x1 - 6, y);
    }
  } else if (key === "jump") {
    fit.rows(room, "sheet-drive", [6, 6], 12, 0, 2);
    fit.drop(room, [["sheet-computer-panel", 0]], below);
  } else if (group === "engineering") {
    fit.rows(room, "machinery-7", [6, 6], 9, 0, 2);
    fit.drop(room, [["machinery-5", 0], ["sheet-batteries", 0], ["sheet-panel-1", 0]], below);
  } else if (group === "cargo") {
    let count = 0;
    const most = Math.min(24, Math.floor(cells.size / 80));
    // Three deep, with an aisle between, over about a third of the floor.
    for (let x = x0 + 2; x < x1 - 8 && count < most; x += 10) for (let y = y0 + 4, n = 0; y < y1 - 4 && count < most; y += n % 3 === 0 ? 8 : 4) if ((n += 1) && fit.put(room, "sheet-cargo-10x20", x, y)) count += 1;
    fit.drop(room, [["sheet-cargo-small", 0], ["sheet-cargo-10x10", 0], ["sheet-cargo-5x5", 0]], true);
  } else if (group === "craft") {
    if (/^Air\/Raft/i.test(carries)) {
      const some = Number(/x(\d+)$/.exec(carries)?.[1] ?? 1);
      for (let i = 0; i < Math.min(4, some); i++) {
        done: for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (fit.put(room, "air-raft", x, y, 90)) break done;
      }
    } else if (cells.size > 80) fit.drop(room, [["sheet-repair-bench", below ? 180 : 0], ["sheet-locker", 0], ["sheet-locker", 0]], below);
  } else if (/Drones/.test(label)) {
    fit.rows(room, "sheet-probe-tube", [6, 2], Math.min(24, Math.floor(cells.size / 16)), 270);
    if (cells.size > 120) fit.drop(room, [["sheet-repair-bench", 0], ["sheet-locker", 0]], below);
  } else if (/^Workshop/.test(label)) {
    if (wide === 8 && high === 6 && cells.size === 48) fit.put(room, "workshop", x0, y0, below ? 270 : 90, true);
    else fit.drop(room, [["sheet-repair-bench", below ? 180 : 0], ["machinery-3", 0], ["sheet-locker", 0]], below);
  } else if (/^Medical Bay/.test(label)) fit.drop(room, [["sheet-autodoc", 0], ["sheet-medical-bed", 0], ["sheet-desk-1", 0]], below);
  else if (/^Armoury/.test(label)) for (let i = 0; i < Math.min(6, many * 2); i++) fit.drop(room, [["sheet-weapons-locker", 0]], below);
  else if (/Low Berth/.test(label)) fit.rows(room, "sheet-low-berth", [2, 4], Math.min(40, component.count * 4), 0, 0);
  else if (/^(Barracks|Brig)/.test(label)) fit.rows(room, "sheet-bunks", [4, 6], Math.min(12, many), 0, 0);
  else if (/^Briefing Room/.test(label)) fit.drop(room, [["sheet-holo-table", 0]], below);
  else if (/^Laborator/.test(label)) for (let i = 0; i < Math.min(4, many); i++) fit.drop(room, [["console", desk], ["sheet-desk-1", 0]], below);
  else if (/^Luxury/.test(label)) fit.drop(room, [["bed", 0], ["sheet-couch", 0], ["sheet-fresher", 0]], below);
  else if (/^Fuel Processor/.test(label)) {
    fit.drop(room, [["machinery-7", 0], ["machinery-5", 0], ["machinery-16", 0], ["battery-tall", 0]], below);
    if (cells.size > 200) fit.rows(room, "machinery-7", [6, 6], 8);
  } else if (group !== "fuel") fit.drop(room, [["console", desk], ["sheet-computer", 0]], below);
}

/** What is to be added to a layout. */
export interface Fittings {
  readonly doors: boolean;
  readonly furniture: boolean;
}

/** Plate all through, with no inside to go into. */
const isSolid = (component: Component | undefined): boolean => /^Armoured Bulkhead/.test(component?.label ?? "");
/** What small craft fly out of, or in to. */
const isTube = (component: Component | undefined): boolean => /^(Launch Tube|Recovery Deck)/.test(component?.label ?? "");
const isHold = (component: Component | undefined): boolean => component?.group === "cargo";
/** How wide a door to put in a stretch of hull, in cells: up to six squares, with some wall either side if there is room. */
const hullDoor = (long: number): number => Math.min(12, Math.floor((long >= 8 ? long - 2 : long) / 2) * 2);
/** The least that will do for freight: two squares. */
const FREIGHT = 4;

/** A door in a slanted wall. */
interface Slanted {
  readonly x: number;
  readonly y: number;
  readonly edge: Slope;
  readonly length: number;
}

/** The slants with a room on one side of them and something in particular, or nothing, on the other. */
function slantsOf(squares: Region["squares"], beyond: (x: number, y: number, half: Half) => boolean): string[] {
  return squares.flatMap(([x, y, half]) => (half !== undefined && beyond(x, y, otherHalf(half)) ? [`${x},${y},${slantOf(half)}`] : []));
}

/** The widest door there is room for along some slants, of more than `least` cells and no more than `most`. */
function slantedDoor(slants: readonly string[], least: number, most: number): Slanted | undefined {
  const wall = new Set(slants);
  let best: Slanted | undefined;
  for (const key of slants) {
    const [x, y, slant] = key.split(",") as [string, string, Slant];
    // Two to one, a door starts where the wall crosses a corner.
    if (slant.endsWith("2")) continue;
    const edge = slopeOf(slant);
    const step = edge.length === 2 ? 2 : 1;
    for (let long = step; long <= most; long += step) {
      const length = long / 2;
      const [wide, high] = edgeSize({ edge, length });
      const door = { x: edge === "ut" ? Number(x) - wide + 0.5 : Number(x), y: edge === "u" || edge === "uf" ? Number(y) - high + 0.5 : Number(y), edge, length };
      if (!edgesOf(door).every((e) => wall.has(e))) break;
      if (long > least && length > (best?.length ?? 0)) best = door;
    }
  }
  return best;
}
const hullSlants = (deck: Deck, squares: Region["squares"]): string[] => slantsOf(squares, (x, y, half) => deck.cells[cellKey(x, y, half)] === undefined);

/**
 * The plan with its hold out to the hull. Tanks often lie between the two, so
 * the hold and the tanks change places, square for square: part of the hold
 * goes the whole way out, and what is over of the rest goes to the tanks.
 */
function holdToHull(components: ReadonlyMap<string, Component>, plan: FloorPlan): FloorPlan {
  interface Move {
    readonly deck: number;
    readonly score: number;
    readonly cells: readonly (readonly [string, string])[];
  }
  let best: Move | undefined;
  for (const [i, deck] of plan.decks.entries()) {
    const out = (x: number, y: number) => deck.cells[cellKey(x / 2, y / 2)];
    const cut = new Set(Object.keys(deck.cells).map(parseCell).filter((c) => c[2] !== undefined).map(([x, y]) => at(x * 2, y * 2)));
    for (const { owner, squares } of regions(deck)) {
      if (!isHold(components.get(baseKey(owner)))) continue;
      const cells = new Set(squares.filter((c) => c[2] === undefined).map(([x, y]) => at(x * 2, y * 2)));
      const open = runsOf(cells, (k) => out(...spot(k)) === undefined && !cut.has(k))[0]?.long ?? 0;
      if (open >= FREIGHT || slantedDoor(hullSlants(deck, squares), FREIGHT - 1, 12) !== undefined) return plan;
      for (const side of ["n", "s", "w", "e"] as const) {
        const [dx, dy] = STEPS[side];
        const flat = side === "n" || side === "s";
        const cell = (a: number, b: number): readonly [number, number] => (flat ? [a, b * dy] : [b * dx, a]);
        /** By how far along: where the hold starts, where it ends, and where the tank outside it meets the hull. */
        const columns = new Map<number, readonly [number, number, number]>();
        const spans = new Map<number, number[]>();
        for (const key of cells) {
          const [x, y] = spot(key);
          const [a, b] = flat ? [x, y * dy] : [y, x * dx];
          spans.set(a, [...(spans.get(a) ?? []), b]);
        }
        let tank = "";
        for (const [a, list] of spans) {
          const [from, to] = [Math.min(...list), Math.max(...list) + 1];
          if (to - from !== list.length) continue;
          let hull = to;
          for (let o = out(...cell(a, hull)); o !== undefined && components.get(baseKey(o))?.group === "fuel"; o = out(...cell(a, hull))) [tank, hull] = [o, hull + 1];
          if (hull > to && out(...cell(a, hull)) === undefined && !cut.has(at(...cell(a, hull)))) columns.set(a, [from, to, hull]);
        }
        for (const [start, [from, , hull]] of columns) {
          const same = (a: number) => columns.get(a)?.[0] === from && columns.get(a)?.[2] === hull;
          if (same(start - 1)) continue;
          let end = start;
          while (same(end)) end += 1;
          const [long, deep] = [end - start, hull - from];
          let area = 0;
          for (let a = start; a < end; a++) area += columns.get(a)![1] - from;
          // So many columns the whole way out, and the rest so deep, from one end or the other.
          for (let wide = FREIGHT; wide <= long && wide * deep <= area; wide++) {
            const rest = area - wide * deep;
            for (let beside = rest === 0 ? 0 : 1; beside <= (rest === 0 ? 0 : long - wide); beside++) {
              if (rest > 0 && (rest % beside !== 0 || rest / beside >= deep)) continue;
              const shallow = rest === 0 ? 0 : rest / beside;
              for (const last of [false, true]) {
                const past = out(...cell(last ? end : start - 1, hull - 1));
                const score =
                  (rest === 0 ? 0 : wide + beside === long ? 1 : 2) + (rest > 0 && (shallow < 6 || beside < 3) ? 3 : 0) + (wide < 6 ? 5 : wide < 8 ? 2 : 0) +
                  (past !== undefined && components.get(baseKey(past))?.group === "fuel" ? 0.5 : 0) + (wide % 2 === 0 ? 0 : 0.3) - squares.length / 1e6;
                if (best !== undefined && score >= best.score) continue;
                const moved: [string, string][] = [];
                for (let n = 0; n < long; n++) {
                  const a = last ? end - 1 - n : start + n;
                  const keep = n < wide ? deep : n < wide + beside ? shallow : 0;
                  for (let b = 0; b < deep; b++) {
                    const [x, y] = cell(a, from + b);
                    moved.push([cellKey(x / 2, y / 2), b < keep ? owner : tank]);
                  }
                }
                best = { deck: i, score, cells: moved };
              }
            }
          }
          // Too little of it for that: a narrow way out from the passage, and what is left of it along the hull.
          for (let neck = 2; best === undefined && neck <= long; neck++) {
            for (let shelf = 2; shelf < deep; shelf++) {
              const wide = (area - neck * (deep - shelf)) / shelf;
              if (!Number.isInteger(wide) || wide < FREIGHT || wide < neck || wide > long) continue;
              const moved: [string, string][] = [];
              for (let n = 0; n < long; n++) {
                for (let b = 0; b < deep; b++) {
                  const [x, y] = cell(start + n, from + b);
                  moved.push([cellKey(x / 2, y / 2), n < (b < deep - shelf ? neck : wide) ? owner : tank]);
                }
              }
              // The deeper the room by the hull, the better.
              best = { deck: i, score: 10 - shelf / deep, cells: moved };
              if (shelf >= 4) break;
            }
          }
        }
      }
    }
  }
  if (best === undefined) return plan;
  return replaceDeck(plan, best.deck, { ...plan.decks[best.deck]!, cells: { ...plan.decks[best.deck]!.cells, ...Object.fromEntries(best.cells) } });
}

/** How much a room minds being walked through on the way to another. */
function bother(component: Component | undefined, key: string): number {
  if (key === CORRIDOR) return 0;
  if (isSolid(component)) return 40;
  if (baseKey(key) === "staterooms") return 12;
  const group = component?.group;
  return group === "fuel" ? 20 : group === "weapons" ? 6 : key === "bridge" ? 5 : group === "cargo" || group === "craft" || baseKey(key) === "commonAreas" ? 2 : 3;
}

/** A deck being fitted out, and what is where on it. */
class Floor {
  readonly fit: Fitter;
  readonly rooms: readonly Room[];
  readonly squares: readonly Region["squares"][];
  /** Which room each cell is in; one that a wall cuts in two is in neither. */
  readonly roomAt = new Map<number, number>();
  /** And which each part of a cut one is in. */
  readonly partAt = new Map<string, number>();
  /** Cells with anything in at all. */
  readonly used = new Set<number>();
  /** Cells inside an airlock. */
  readonly lock = new Set<number>();
  private readonly lifts = new Set<number>();

  constructor(
    readonly deck: number,
    plan: FloorPlan,
    components: ReadonlyMap<string, Component>,
  ) {
    this.fit = new Fitter(deck);
    const found = regions(plan.decks[deck]!);
    this.squares = found.map((r) => r.squares);
    this.rooms = found.map((region, n) => {
      const cells = new Set<number>();
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [cx, cy, half] of region.squares) {
        const [x, y] = [cx * 2, cy * 2];
        this.used.add(at(x, y));
        if (half !== undefined) {
          this.partAt.set(cellKey(cx, cy, half), n);
          continue;
        }
        cells.add(at(x, y));
        this.roomAt.set(at(x, y), n);
        [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x + 1), Math.min(y0, y), Math.max(y1, y + 1)];
      }
      return { key: region.owner, component: components.get(baseKey(region.owner)), cells, box: [x0, x1, y0, y1] };
    });
    for (const f of plan.fixtures) if (f.deck === deck && joinsDecks(f)) for (const key of accessCells(f)) this.lifts.add(at(...(key.split(",").map((v) => Number(v) * 2) as [number, number])));
  }

  readonly outside = (key: number): boolean => !this.used.has(key);
  readonly onLift = (key: number): boolean => this.lifts.has(key);
  /** A passage anyone can stand in: not one end of it shut off as an airlock. */
  readonly passage = (key: number): boolean => this.rooms[this.roomAt.get(key) ?? -1]?.key === CORRIDOR && !this.lock.has(key);

  /** Ways into a room from the passages beside it. */
  ways(room: Room): Run[] {
    return runsOf(room.cells, this.passage).filter((r) => r.long >= 2);
  }

  /** A way into a room through a slanted wall, from the passage beside it. */
  slantedWay(n: number): Slanted | undefined {
    const passage = slantsOf(this.squares[n]!, (x, y, half) => this.rooms[this.partAt.get(cellKey(x, y, half)) ?? -1]?.key === CORRIDOR);
    return slantedDoor(passage, 0, 2);
  }

  /** Shut some cells off as an airlock, unless that leaves a room beside them with no other way in. */
  private shut(chamber: readonly number[]): boolean {
    const beside = new Set(chamber.flatMap((key) => {
      const [x, y] = spot(key);
      return Object.values(STEPS).map(([dx, dy]) => this.roomAt.get(at(x + dx, y + dy)) ?? -1);
    }));
    const had = [...beside].map((n) => this.rooms[n]).filter((r) => r !== undefined && r.key !== CORRIDOR && this.ways(r).length > 0) as Room[];
    for (const key of chamber) this.lock.add(key);
    if (had.every((r) => this.ways(r).length > 0)) return true;
    for (const key of chamber) this.lock.delete(key);
    return false;
  }

  /** Airlocks where a passage runs out to the hull, up to so many. Gives the sides they are on. */
  passageLocks(most: number): SideOf[] {
    const sides: SideOf[] = [];
    for (const room of this.rooms) {
      if (room.key !== CORRIDOR) continue;
      for (const run of runsOf(room.cells, this.outside)) {
        if (run.long < 2 || run.long > 4 || sides.length >= most) continue;
        const [dx, dy] = STEPS[run.side];
        const flat = run.side === "n" || run.side === "s";
        /** A cell so far in from the hull and so far along the wall. */
        const cell = (deep: number, along: number) => (flat ? at(run.x + along, dy < 0 ? run.y + deep : run.y - 1 - deep) : at(dx < 0 ? run.x + deep : run.x - 1 - deep, run.y + along));
        const lane = Array.from({ length: run.long }, (_, k) => k);
        const chamber = [0, 1, 2, 3].flatMap((deep) => lane.map((k) => cell(deep, k)));
        const beside = [0, 1, 2, 3].flatMap((deep) => [cell(deep, -1), cell(deep, run.long)]);
        if (!chamber.every((k) => this.passage(k) && !this.onLift(k)) || beside.some(this.passage) || !lane.every((k) => this.passage(cell(4, k)))) continue;
        if (!this.shut(chamber)) continue;
        this.fit.door("iris", run, 2);
        this.fit.bulkhead(flat ? { ...run, y: run.y - dy * 4 } : { ...run, x: run.x - dx * 4 });
        sides.push(run.side);
      }
    }
    return sides;
  }

  /** An airlock walled off in a corner of a room, or of a passage, against the hull on one of some sides. */
  walledLock(room: Room, sides: readonly SideOf[]): boolean {
    for (const [wide, deep] of [[2, 4], [4, 2], [2, 2]] as const) {
      if (room.cells.size < wide * deep * 3) continue;
      for (const run of runsOf(room.cells, this.outside)) {
        if (run.long < wide || !sides.includes(run.side)) continue;
        const [dx, dy] = STEPS[run.side];
        const flat = run.side === "n" || run.side === "s";
        const ends = [0, run.long - wide];
        for (const along of [...ends, ...Array.from({ length: Math.min(200, run.long - wide) }, (_, k) => k).filter((k) => !ends.includes(k))]) {
          const [x, y] = flat ? [run.x + along, dy < 0 ? run.y : run.y - deep] : [dx < 0 ? run.x : run.x - deep, run.y + along];
          const [w, h] = flat ? [wide, deep] : [deep, wide];
          const chamber = Array.from({ length: w * h }, (_, k) => at(x + (k % w), y + Math.floor(k / w)));
          const inside = new Set(chamber);
          if (!chamber.every((k) => room.cells.has(k) && !this.fit.taken.has(k) && !this.onLift(k) && !this.lock.has(k))) continue;
          // No slants beside it, where a wall would not meet them.
          const round = [...Array.from({ length: w }, (_, k) => [at(x + k, y - 1), at(x + k, y + h)]), ...Array.from({ length: h }, (_, k) => [at(x - 1, y + k), at(x + w, y + k)])].flat();
          if (round.some((k) => (this.used.has(k) && !this.roomAt.has(k)) || this.lock.has(k))) continue;
          const walls = runsOf(inside, (k) => room.cells.has(k));
          const opposite = { n: "s", s: "n", w: "e", e: "w" }[run.side];
          const way = walls.filter((r) => r.long >= 2).sort((a, b) => Number(b.side === opposite) - Number(a.side === opposite))[0];
          if (way === undefined || !this.whole(room, inside) || !this.shut(chamber)) continue;
          for (const wall of walls) if (wall !== way) this.fit.wall(wall);
          this.fit.bulkhead(way);
          this.fit.door("iris", flat ? { ...run, x: run.x + along, long: wide } : { ...run, y: run.y + along, long: wide }, 2);
          for (const k of chamber) this.fit.taken.add(k);
          return true;
        }
      }
    }
    return false;
  }

  /** Whether the rest of a room is still all one room without some of its cells. */
  private whole(room: Room, without: ReadonlySet<number>): boolean {
    const left = new Set([...room.cells].filter((k) => !without.has(k) && !this.lock.has(k)));
    const queue = [...left].slice(0, 1);
    for (const key of queue) left.delete(key);
    while (queue.length > 0) {
      const [x, y] = spot(queue.pop()!);
      for (const [dx, dy] of Object.values(STEPS)) if (left.delete(at(x + dx, y + dy))) queue.push(at(x + dx, y + dy));
    }
    return left.size === 0;
  }

  /** The stretches of wall between each two rooms, longest first. */
  between(): { readonly a: number; readonly b: number; readonly run: Run; readonly slanted?: Slanted }[] {
    const lines = new Map<string, number[]>();
    for (const [key, a] of this.roomAt) {
      if (this.lock.has(key)) continue;
      const [x, y] = spot(key);
      for (const side of ["s", "e"] as const) {
        const next = side === "s" ? at(x, y + 1) : at(x + 1, y);
        const b = this.roomAt.get(next);
        if (b === undefined || b === a || this.lock.has(next)) continue;
        const line = `${a},${b},${side},${side === "s" ? y + 1 : x + 1}`;
        const list = lines.get(line);
        if (list === undefined) lines.set(line, [side === "s" ? x : y]);
        else list.push(side === "s" ? x : y);
      }
    }
    const out: { a: number; b: number; run: Run; slanted?: Slanted }[] = [];
    const slants = new Map<string, string[]>();
    for (const [key, a] of this.partAt) {
      const [x, y, half] = parseCell(key) as [number, number, Half];
      const b = this.partAt.get(cellKey(x, y, otherHalf(half)));
      if (b === undefined || b <= a) continue;
      const pair = `${a},${b}`;
      slants.set(pair, [...(slants.get(pair) ?? []), `${x},${y},${slantOf(half)}`]);
    }
    for (const [pair, wall] of slants) {
      const [a, b] = pair.split(",").map(Number) as [number, number];
      const slanted = slantedDoor(wall, 0, 2);
      if (slanted !== undefined) out.push({ a, b, run: { side: "s", x: 0, y: 0, long: slanted.length * 2 }, slanted });
    }
    for (const [line, list] of lines) {
      const [a, b, side, across] = line.split(",") as [string, string, SideOf, string];
      list.sort((p, q) => p - q);
      let from = 0;
      for (let i = 1; i <= list.length; i++) {
        if (i < list.length && list[i] === list[i - 1]! + 1) continue;
        out.push({ a: Number(a), b: Number(b), run: { side, ...(side === "s" ? { x: list[from]!, y: Number(across) } : { x: Number(across), y: list[from]! }), long: i - from } });
        from = i;
      }
    }
    return out.sort((p, q) => q.run.long - p.run.long);
  }
}

/** The kind of door a room has, and how wide in a stretch of wall. */
const kindFor = ({ key, component }: Room): EdgeKind => (key === "bridge" || component?.group === "weapons" || component?.group === "fuel" || component?.key === "manoeuvre" ? "iris" : "door");
function widthFor(room: Room, run: Run): number {
  const large = room.component?.group === "cargo" || room.component?.group === "craft" || (room.key !== CORRIDOR && room.cells.size > 240);
  return kindFor(room) === "door" && large ? (run.long >= 12 ? 8 : run.long >= 6 ? 4 : 2) : 2;
}

/** A way into each room on a deck, and out of the hull for freight, craft and drones. */
function doors(floor: Floor, deck: Deck): void {
  const { fit } = floor;
  for (const [n, room] of floor.rooms.entries()) {
    if (room.key === CORRIDOR || room.cells.size === 0 || isSolid(room.component)) continue;
    const { component, box: [x0, x1], cells } = room;
    const group = component?.group;
    const ways = floor.ways(room);
    const first = ways.find((r) => r.side === "n" || r.side === "s");
    const cabin = cabinWay(room, ways);
    const kind = kindFor(room);
    if (cabin !== undefined) fit.door("door", cabin, 2);
    else if (ways.length > 0) {
      // Big rooms have big doors, and a second where there is another long wall on a passage.
      if (/^Workshop/.test(component?.label ?? "") && x1 - x0 === 8 && cells.size === 48 && first !== undefined && first.long === 8) fit.door(kind, { ...first, x: first.side === "n" ? x0 + 2 : x0 + 4, long: 2 }, 2);
      else {
        fit.door(kind, ways[0]!, widthFor(room, ways[0]!));
        const second = group === "cargo" ? ways.slice(1).find((r) => r.long >= 12 && r.side !== ways[0]!.side) : undefined;
        if (second !== undefined) fit.door(kind, second, widthFor(room, second));
      }
    } else if (floor.slantedWay(n) !== undefined) fit.slanted(kind, floor.slantedWay(n)!);
    else {
      // No passage beside it, so a way through from the next room.
      const next = runsOf(cells, (k) => {
        const other = floor.rooms[floor.roomAt.get(k) ?? -1];
        return other !== undefined && !floor.lock.has(k) && !isSolid(other.component) && other.component?.group !== "fuel" && baseKey(other.key) !== "staterooms";
      }).find((r) => r.long >= 2);
      if (next !== undefined) fit.door(kind, next, 2);
    }
    // Doors out through the hull, for freight, craft and drones. A tube's is the whole of one end of it.
    if (isTube(component)) {
      const ends = runsOf(cells, floor.outside);
      const end = ends.find((r) => r.side === "e") ?? ends.find((r) => r.side === "w") ?? ends[0];
      if (end !== undefined && end.long >= 2) fit.door("door", end, end.long >= 8 ? end.long - 2 : end.long);
      continue;
    }
    if (!(isHold(component) || (cells.size >= 40 && (group === "craft" || /Drones/.test(component?.label ?? ""))))) continue;
    const hull = runsOf(cells, floor.outside).filter((r) => r.long >= (isHold(component) ? FREIGHT : 6));
    const bow = isHold(component) ? undefined : hull.find((r) => r.side === "w");
    const sides = (["n", "s"] as const).map((side) => hull.find((r) => r.side === side)).filter((r) => r !== undefined);
    const chosen = bow !== undefined ? [bow] : sides.length > 0 || !isHold(component) ? sides : hull.slice(0, 1);
    for (const run of chosen) fit.door("door", run, hullDoor(run.long));
    if (chosen.length > 0 || !isHold(component)) continue;
    const slanted = slantedDoor(hullSlants(deck, floor.squares[n]!), 0, 12);
    if (slanted !== undefined) fit.slanted("door", slanted);
    else {
      const small = runsOf(cells, floor.outside).find((r) => r.long >= 2);
      if (small !== undefined) fit.door("door", small, small.long);
    }
  }
}

/** A cabin's own way in, in a corner, if it is the standard cabin beside a passage. */
function cabinWay(room: Room, ways: readonly Run[]): Run | undefined {
  const [x0, x1, y0, y1] = room.box;
  if (baseKey(room.key) !== "staterooms" || x1 - x0 !== 4 || y1 - y0 !== 6 || room.cells.size !== 24) return undefined;
  const way = ways.find((r) => (r.side === "n" || r.side === "s") && r.long === 4);
  return way === undefined ? undefined : { ...way, x: way.side === "n" ? x0 : x0 + 2, long: 2 };
}

/** Doors more, until every room on every deck can be walked to from the others. */
function joinUp(floors: readonly Floor[], plan: FloorPlan): void {
  const starts: number[] = [];
  let count = 0;
  for (const floor of floors) {
    starts.push(count);
    count += floor.rooms.length;
  }
  const group = Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!;
    return i;
  };
  const join = (a: number | undefined, b: number | undefined) => {
    if (a !== undefined && b !== undefined) group[find(a)] = find(b);
  };
  const roomOn = (deck: number, x: number, y: number): number | undefined => {
    const n = floors[deck]!.roomAt.get(at(x, y));
    return n === undefined ? undefined : starts[deck]! + n;
  };
  for (const { deck, fit } of floors) {
    for (const f of fit.fixtures) {
      if (!("edge" in f) || (f.kind !== "door" && f.kind !== "iris")) continue;
      for (const key of edgesOf(f)) {
        const [x, y, edge] = key.split(",");
        const [cx, cy] = [Number(x) * 2, Number(y) * 2];
        if (edge === "n") join(roomOn(deck, cx, cy), roomOn(deck, cx, cy - 1));
        else if (edge === "w") join(roomOn(deck, cx, cy), roomOn(deck, cx - 1, cy));
        else {
          const [a, b] = partsOf(edge as Slant).map((half) => floors[deck]!.partAt.get(cellKey(Number(x), Number(y), half)));
          if (a !== undefined && b !== undefined) join(starts[deck]! + a, starts[deck]! + b);
        }
      }
    }
  }
  /** What a lift stands in, by where it is. */
  const shafts = new Map<string, number>();
  for (const f of plan.fixtures) {
    if (!joinsDecks(f)) continue;
    for (const key of accessCells(f)) {
      const [x, y] = key.split(",").map((v) => Number(v) * 2) as [number, number];
      const here = roomOn(f.deck, x, y);
      if (here === undefined) continue;
      join(here, shafts.get(key));
      shafts.set(key, here);
    }
  }
  const rooms = floors.flatMap((f) => f.rooms);
  const minds = rooms.map((r) => bother(r.component, r.key));
  const walls = floors.flatMap((floor, i) => floor.between().map((w) => ({ ...w, floor, a: starts[i]! + w.a, b: starts[i]! + w.b })));
  // Out from the biggest part there is, by whichever door is least bother.
  const size = new Map<number, number>();
  const members = new Map<number, number[]>();
  rooms.forEach((r, i) => {
    const part = find(i);
    size.set(part, (size.get(part) ?? 0) + r.cells.size);
    members.set(part, [...(members.get(part) ?? []), i]);
  });
  const beside = new Map<number, typeof walls>();
  for (const wall of walls) for (const i of [wall.a, wall.b]) beside.set(i, [...(beside.get(i) ?? []), wall]);
  const main = [...size].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (main === undefined) return;
  const reached = new Set<number>();
  /** Rooms with no way to them yet, but for bulkheads, which are only gone through to get to something past them. */
  let left = rooms.filter((r) => !isSolid(r.component)).length;
  /** Doors there could be from what is reached so far, by how much bother they are. */
  const could: { wall: (typeof walls)[number]; into: number }[][] = [];
  const reach = (part: number) => {
    const here = members.get(part)!;
    for (const i of here) {
      reached.add(i);
      if (!isSolid(rooms[i]!.component)) left -= 1;
    }
    for (const from of here) {
      for (const wall of beside.get(from) ?? []) {
        const into = wall.a === from ? wall.b : wall.a;
        if (!reached.has(into)) (could[minds[from]! * 10 + minds[into]! + (wall.run.long < 2 ? 500 : 0)] ??= []).push({ wall, into });
      }
    }
  };
  reach(main);
  while (left > 0) {
    const cost = could.findIndex((list) => list !== undefined && list.length > 0);
    if (cost < 0) return;
    // The walls come longest first.
    const { wall, into } = could[cost]!.shift()!;
    if (reached.has(into)) continue;
    const pair = [rooms[wall.a]!, rooms[wall.b]!];
    const kind = pair.some((r) => kindFor(r) === "iris") ? "iris" : "door";
    if (wall.slanted !== undefined) wall.floor.fit.slanted(kind, wall.slanted);
    else wall.floor.fit.door(kind, wall.run, widthFor(rooms[into]!, wall.run));
    reach(find(into));
  }
}

/** Somewhere for the crew to get out: an airlock if there is room for one anywhere, and if not a hatch. */
function wayOut(floors: readonly Floor[], locks: readonly SideOf[], station: boolean): void {
  // One among the drives is no way to board a ship.
  if (locks.some((side) => station || side !== "e")) return;
  const wanted: readonly SideOf[] = station ? ["n", "s", "w", "e"] : ["n", "s", "w"];
  const rank = ({ key, component }: Room): number | undefined => {
    const group = component?.group;
    if (key === CORRIDOR) return 0;
    if (group === "fuel" || group === "weapons" || baseKey(key) === "staterooms" || key === "manoeuvre") return undefined;
    return group === "cargo" ? 1 : group === "craft" ? 2 : baseKey(key) === "commonAreas" ? 3 : group === "engineering" ? 5 : key === "bridge" ? 6 : 4;
  };
  const rooms = floors.flatMap((floor) => floor.rooms.map((room) => ({ floor, room, rank: rank(room) }))).filter((r) => r.rank !== undefined).sort((a, b) => a.rank! - b.rank! || b.room.cells.size - a.room.cells.size);
  for (const { floor, room } of rooms) if (floor.walledLock(room, wanted)) return;
  if (locks.length > 0) return;
  for (const { floor, room } of rooms) {
    const run = runsOf(room.cells, floor.outside).find((r) => r.long >= 2);
    if (run !== undefined) return floor.fit.door("iris", run, 2);
  }
}

/** The plan with a way into every room, a big door out of the hold and an airlock, and with what stands in the rooms, as asked for. */
export function fitOut(manifest: Manifest, bare: FloorPlan, wanted: Fittings = { doors: true, furniture: true }): FloorPlan {
  const components = new Map(manifest.components.map((c) => [c.key, c]));
  const plan = wanted.doors ? holdToHull(components, bare) : bare;
  const floors = plan.decks.map((_, i) => new Floor(i, plan, components));
  if (wanted.doors) {
    const locks: SideOf[] = [];
    for (const floor of floors) locks.push(...floor.passageLocks(24 - locks.length));
    for (const floor of floors) doors(floor, plan.decks[floor.deck]!);
    wayOut(floors, locks, manifest.station === true);
    joinUp(floors, plan);
  }
  if (wanted.furniture) {
    for (const floor of floors) {
      for (const room of floor.rooms) {
        if (room.key === CORRIDOR || room.cells.size === 0 || isSolid(room.component)) continue;
        const ways = floor.ways(room);
        const cabin = cabinWay(room, ways);
        if (cabin !== undefined) floor.fit.put(room, "stateroom-1", room.box[0], room.box[2], cabin.side === "n" ? 180 : 0, true);
        else furnish(floor.fit, room, ways.find((r) => r.side === "n" || r.side === "s")?.side === "n" ? "s" : "n");
      }
    }
  }
  return { ...plan, fixtures: [...plan.fixtures, ...floors.flatMap((f) => f.fit.fixtures)] };
}
