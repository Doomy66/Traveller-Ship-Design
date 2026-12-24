/**
 * Doors and fittings for a suggested layout. FloorPlanSpec 7.9.4.
 *
 * Works from the rooms as they are drawn: a way into each from the passage
 * beside it, cargo doors in the ship's side, airlocks where a passage meets
 * the hull, and library pieces to say what each room is. The fittings are a
 * token few, clear of the doors, for the designer to add to or clear away.
 *
 * Positions here are in half squares until a fixture is made.
 */

import { regions, type Region } from "./geometry";
import type { Component, Manifest } from "./manifest";
import type { EdgeKind, Fixture, FloorPlan, Rotation } from "./plan";
import { CORRIDOR, baseKey } from "./plan";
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
  private readonly taken = new Set<number>();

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

  /** A wall across a passage with a hatch in it. */
  bulkhead(run: Run): void {
    const flat = run.side === "n" || run.side === "s";
    this.fixtures.push({ kind: "wall", deck: this.deck, x: run.x / 2, y: run.y / 2, edge: flat ? "n" : "w", ...(run.long === 2 ? {} : { length: run.long / 2 }) });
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

/** The plan with its rooms' doors, the ship's airlocks and cargo doors, and what stands in the rooms. */
export function fitOut(manifest: Manifest, plan: FloorPlan): FloorPlan {
  const components = new Map(manifest.components.map((c) => [c.key, c]));
  const fixtures: Fixture[] = [...plan.fixtures];
  let locks = 0;
  /** Where a hatch out could go, should no passage have the length for an airlock. */
  let spare: { readonly deck: number; readonly run: Run } | undefined;
  /** Or, where no passage reaches the hull at all, out of a room. */
  let last: typeof spare;

  plan.decks.forEach((deck, i) => {
    const fit = new Fitter(i);
    const inside = new Map<number, string>();
    const slanted = new Set<number>();
    const roomOf = (region: Region): Room => {
      const cells = new Set<number>();
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [cx, cy, half] of region.squares) {
        const [x, y] = [cx * 2, cy * 2];
        inside.set(at(x, y), region.owner);
        if (half !== undefined) {
          slanted.add(at(x, y));
          continue;
        }
        cells.add(at(x, y));
        [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x + 1), Math.min(y0, y), Math.max(y1, y + 1)];
      }
      return { key: region.owner, component: components.get(baseKey(region.owner)), cells, box: [x0, x1, y0, y1] };
    };
    const rooms = regions(deck).map(roomOf).filter((r) => r.cells.size > 0);
    const lift = plan.fixtures.find((f) => f.deck === i && f.kind === "lift");
    const onLift = (key: number): boolean => {
      const [x, y] = spot(key);
      return lift !== undefined && x >= lift.x * 2 && x < lift.x * 2 + 2 && y >= lift.y * 2 && y < lift.y * 2 + 2;
    };
    const outside = (key: number) => !inside.has(key);
    const passage = (key: number) => inside.get(key) === CORRIDOR && !slanted.has(key);

    const done = new Set<Room>();
    const outer = new Map<Room, "n" | "s">();
    for (const room of rooms) {
      if (room.key === CORRIDOR) continue;
      const { component, box: [x0, x1, y0, y1], cells } = room;
      const group = component?.group;
      const ways = runsOf(cells, passage).filter((r) => r.long >= 2);
      const first = ways.find((r) => r.side === "n" || r.side === "s");
      outer.set(room, first?.side === "n" ? "s" : "n");
      // A cabin has its own way in, in a corner.
      if (baseKey(room.key) === "staterooms" && x1 - x0 === 4 && y1 - y0 === 6 && cells.size === 24) {
        const way = ways.find((r) => (r.side === "n" || r.side === "s") && r.long === 4);
        if (way !== undefined) {
          const above = way.side === "n";
          fit.door("door", { ...way, x: above ? x0 : x0 + 2, long: 2 }, 2);
          fit.put(room, "stateroom-1", x0, y0, above ? 180 : 0, true);
          done.add(room);
          continue;
        }
      }
      const kind: EdgeKind = room.key === "bridge" || group === "weapons" || group === "fuel" || component?.key === "manoeuvre" ? "iris" : "door";
      const large = group === "cargo" || group === "craft" || cells.size > 240;
      if (ways.length > 0) {
        // Big rooms have big doors, and a second where there is another long wall on a passage.
        const wide = (r: Run) => (kind === "door" && large && r.long >= 12 ? 8 : kind === "door" && large && r.long >= 6 ? 4 : 2);
        if (/^Workshop/.test(component?.label ?? "") && x1 - x0 === 8 && cells.size === 48 && first !== undefined && first.long === 8) fit.door(kind, { ...first, x: first.side === "n" ? x0 + 2 : x0 + 4, long: 2 }, 2);
        else {
          fit.door(kind, ways[0]!, wide(ways[0]!));
          const second = group === "cargo" ? ways.slice(1).find((r) => r.long >= 12 && r.side !== ways[0]!.side) : undefined;
          if (second !== undefined) fit.door(kind, second, wide(second));
        }
      } else {
        // No passage beside it, so a way through from the next room.
        const next = runsOf(cells, (k) => {
          const owner = inside.get(k);
          return owner !== undefined && !slanted.has(k) && components.get(baseKey(owner))?.group !== "fuel" && baseKey(owner) !== "staterooms";
        }).find((r) => r.long >= 2);
        if (next !== undefined) fit.door(kind, next, 2);
      }
      if (last === undefined && group !== "fuel" && group !== "weapons") {
        const run = runsOf(cells, outside).find((r) => r.long >= 4 && (r.side === "n" || r.side === "s"));
        if (run !== undefined) last = { deck: i, run };
      }
      // Doors out through the hull, for freight, craft and drones.
      if (cells.size < 40 || !(group === "cargo" || group === "craft" || /Drones/.test(component?.label ?? ""))) continue;
      const hull = runsOf(cells, outside).filter((r) => r.long >= 6);
      const bow = group === "cargo" ? undefined : hull.find((r) => r.side === "w");
      const sides = (["n", "s"] as const).map((side) => hull.find((r) => r.side === side)).filter((r) => r !== undefined);
      for (const run of bow !== undefined ? [bow] : sides) fit.door("door", run, Math.min(12, Math.floor((run.long - 2) / 2) * 2));
    }

    // Airlocks, where a passage runs out to the hull.
    for (const room of rooms) {
      if (room.key !== CORRIDOR) continue;
      for (const run of runsOf(room.cells, outside)) {
        if (run.long < 2) continue;
        spare ??= { deck: i, run };
        if (run.long > 4 || locks >= 24) continue;
        const [dx, dy] = STEPS[run.side];
        const flat = run.side === "n" || run.side === "s";
        /** A cell so far in from the hull and so far along the wall. */
        const cell = (deep: number, along: number) => (flat ? at(run.x + along, dy < 0 ? run.y + deep : run.y - 1 - deep) : at(dx < 0 ? run.x + deep : run.x - 1 - deep, run.y + along));
        const lane = Array.from({ length: run.long }, (_, k) => k);
        const chamber = [0, 1, 2, 3].flatMap((deep) => lane.map((k) => cell(deep, k)));
        const beside = [0, 1, 2, 3].flatMap((deep) => [cell(deep, -1), cell(deep, run.long)]);
        if (!chamber.every((k) => passage(k) && !onLift(k)) || beside.some(passage) || !lane.every((k) => passage(cell(4, k)))) continue;
        fit.door("iris", run, 2);
        fit.bulkhead(flat ? { ...run, y: run.y - dy * 4 } : { ...run, x: run.x - dx * 4 });
        locks += 1;
      }
    }

    for (const room of rooms) if (room.key !== CORRIDOR && !done.has(room)) furnish(fit, room, outer.get(room)!);
    fixtures.push(...fit.fixtures);
  });

  const out = spare ?? last;
  if (locks === 0 && out !== undefined) {
    const fit = new Fitter(out.deck);
    fit.door("iris", out.run, 2);
    fixtures.push(...fit.fixtures);
  }
  return { ...plan, fixtures };
}
