/**
 * The suggested first layout. FloorPlanSpec 7.9.
 */

import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import type { Design } from "../engine/design";
import { DESTROYER_ESCORT } from "../fixtures/destroyerEscort";
import { FREE_TRADER } from "../fixtures/freeTrader";
import { PATROL_CORVETTE } from "../fixtures/patrolCorvette";
import { SCOUT_COURIER } from "../fixtures/scoutCourier";
import { check } from "./check";
import { regions } from "./geometry";
import { fitOut } from "./fittings";
import { LAYOUT_SHAPES, suggestedDecks, suggestLayout } from "./layout";
import { manifest } from "./manifest";
import { CORRIDOR, cellKey, parseCell } from "./plan";

/** The one laid out as a ball has other rules and tests of its own, in sphere.test.ts. */
const SHIPS = CATALOGUE.map((entry) => entry.design).filter((d) => d.hull.tons < 100_000);
const EVERY_SHIP: readonly Design[] = [
  SCOUT_COURIER,
  FREE_TRADER,
  PATROL_CORVETTE,
  DESTROYER_ESCORT,
  ...SHIPS,
];

/** Each ship's own layout, worked out once: the biggest take a second. */
const laid = new Map<Design, ReturnType<typeof suggestLayout>>();
const layoutOf = (design: Design) => {
  const found = laid.get(design) ?? suggestLayout(manifest(design));
  laid.set(design, found);
  return found;
};

const fuelled = new Map<Design, ReturnType<typeof suggestLayout>>();
const fuelledLayoutOf = (design: Design) => {
  const found = fuelled.get(design) ?? suggestLayout(manifest(design), {}, undefined, true);
  fuelled.set(design, found);
  return found;
};

describe("the suggested layout", () => {
  it.each(EVERY_SHIP.map((d) => [d.name, d] as const))("places every component of the %s at its target, bar fuel, on joined decks", (_, design) => {
    const m = manifest(design);
    const plan = layoutOf(design);
    const report = check(m, plan);
    for (const tally of report.tallies) expect([tally.key, tally.placed]).toEqual([tally.key, tally.key === "fuel" ? 0 : tally.target]);
    expect(report.cutOff).toEqual([]);
    // A fighter's cockpit and drives leave no room for a passage; anything bigger is within the tenth the book allows.
    expect(report.problems.filter((p) => p.severity === "warning" && (p.clause !== "5.3" || design.hull.tons >= 50))).toEqual([]);
  });

  it("gives each stateroom its own room of six squares", () => {
    const m = manifest(SCOUT_COURIER);
    const plan = suggestLayout(m);
    const tally = check(m, plan).tallies.find((t) => t.key === "staterooms");
    expect(tally?.rooms).toEqual({ wanted: 4, drawn: 4 });
    expect(check(m, plan).tallies.find((t) => t.key === "fuel")?.status).toBe("unplaced");
  });

  it("keeps every room in one piece", () => {
    const plan = suggestLayout(manifest(FREE_TRADER));
    // The thrusters stand either side of the stern. The lounges are two rooms, port and starboard, each with a number of its own.
    const owners = regions(plan.decks[0]!).map((r) => r.owner).filter((o) => o !== CORRIDOR && o !== "manoeuvre");
    expect(new Set(owners).size).toBe(owners.length);
  });

  it("starts at the bow with the bridge and ends aft with the drives", () => {
    const plan = suggestLayout(manifest(SCOUT_COURIER));
    const xs = (owner: string) => Object.entries(plan.decks[0]!.cells).filter(([, o]) => o === owner).map(([k]) => parseCell(k)[0]);
    expect(Math.min(...xs("bridge"))).toBeLessThan(Math.min(...xs("jump")));
  });

  it("puts a long ship on several decks, joined by a lift", () => {
    const big = SHIPS.reduce((a, b) => (b.hull.tons > a.hull.tons ? b : a));
    const plan = suggestLayout(manifest(big));
    expect(plan.decks.length).toBeGreaterThan(1);
    expect(plan.fixtures.filter((f) => f.kind === "lift")).toHaveLength(plan.decks.length);
  });

  it.each(EVERY_SHIP.map((d) => [d.name, d] as const))("puts the lifts of the %s amidships, one over another, each beside a passage", (_, design) => {
    const plan = layoutOf(design);
    const lifts = plan.fixtures.filter((f) => f.kind === "lift");
    expect(lifts).toHaveLength(plan.decks.length > 1 ? plan.decks.length : 0);
    expect(new Set(lifts.map((f) => `${f.x},${f.y}`)).size).toBeLessThanOrEqual(1);
    for (const { deck, x, y } of lifts) {
      const cells = plan.decks[deck]!.cells;
      expect(cells[cellKey(x, y)]).toBe(CORRIDOR);
      const next = [[x - 0.5, y], [x + 1, y], [x, y + 1], [x, y - 0.5]].map(([a, b]) => cells[cellKey(a!, b!)]);
      expect(next).toContain(CORRIDOR);
      const xs = Object.keys(cells).map((k) => parseCell(k)[0]);
      const along = (x - Math.min(...xs)) / (Math.max(...xs) - Math.min(...xs));
      expect(along).toBeGreaterThan(0.2);
      expect(along).toBeLessThan(0.85);
    }
  });

  it.each(EVERY_SHIP.map((d) => [d.name, d] as const))("lets nobody in the %s be shut in: every room is beside a passage or another room", (_, design) => {
    const plan = layoutOf(design);
    // Every deck is one piece, so there is a way round it.
    for (const deck of plan.decks) {
      const all = [...new Set(Object.keys(deck.cells).map((k) => cellKey(...(parseCell(k).slice(0, 2) as [number, number]))))];
      const there = new Set(all);
      const seen = new Set([all[0]!]);
      const queue = [all[0]!];
      while (queue.length > 0) {
        const [x, y] = parseCell(queue.pop()!);
        for (const key of [cellKey(x + 0.5, y), cellKey(x - 0.5, y), cellKey(x, y + 0.5), cellKey(x, y - 0.5)]) {
          if (!there.has(key) || seen.has(key)) continue;
          seen.add(key);
          queue.push(key);
        }
      }
      expect(seen.size).toBe(all.length);
    }
  });

  it("gives a trader one hold right across the ship, with the drives aft of it and the crew ahead", () => {
    const { cells } = suggestLayout(manifest(FREE_TRADER)).decks[0]!;
    const of = (wanted: (o: string) => boolean) => Object.entries(cells).filter(([, o]) => wanted(o)).map(([k]) => parseCell(k));
    const middle = (list: ReturnType<typeof of>, axis: 0 | 1) => list.reduce((sum, c) => sum + c[axis], 0) / list.length;
    const hold = of((o) => o === "cargo");
    const beam = (list: ReturnType<typeof of>) => Math.max(...list.map(([, y]) => y)) - Math.min(...list.map(([, y]) => y));
    expect(beam(hold)).toBe(beam(of(() => true)));
    expect(middle(of((o) => o.startsWith("staterooms")), 0)).toBeLessThan(middle(hold, 0));
    expect(middle(of((o) => o === "jump"), 0)).toBeGreaterThan(middle(hold, 0));
    expect(middle(of((o) => o === "manoeuvre"), 0)).toBeGreaterThan(middle(of((o) => o === "jump"), 0));
  });

  it.each(EVERY_SHIP.map((d) => [d.name, d] as const))("puts tanks either side in the %s when fuel is asked for, all of it", (_, design) => {
    const m = manifest(design);
    const report = check(m, fuelledLayoutOf(design));
    for (const tally of report.tallies) expect([tally.key, tally.placed]).toEqual([tally.key, tally.target]);
    expect(report.cutOff).toEqual([]);
  }, 20_000);
});

describe("what the suggested layout draws", () => {
  it.each(EVERY_SHIP.map((d) => [d.name, d] as const))("lays only floors and lifts on the %s, no doors or library pieces", (_, design) => {
    const plan = layoutOf(design);
    expect(new Set(plan.fixtures.map((f) => f.kind))).toEqual(new Set(plan.decks.length > 1 ? ["lift"] : []));
    expect(plan.tiles).toEqual([]);
  });

  it("still draws each stateroom two squares by three, along the corridor", () => {
    const m = manifest(FREE_TRADER);
    const plan = suggestLayout(m);
    const rooms = plan.decks.flatMap((d) => regions(d)).filter((r) => r.owner.startsWith("staterooms#"));
    expect(rooms).toHaveLength(m.components.find((c) => c.key === "staterooms")!.count);
    for (const room of rooms) {
      const xs = room.squares.map(([x]) => x);
      const ys = room.squares.map(([, y]) => y);
      expect([Math.max(...xs) + 0.5 - Math.min(...xs), Math.max(...ys) + 0.5 - Math.min(...ys)]).toEqual([2, 3]);
    }
  });
});

describe("craft in their docking spaces", () => {
  it("draws the Scout's air/raft bay two squares by five", () => {
    const m = manifest(SCOUT_COURIER);
    const berth = m.components.find((c) => c.carries?.startsWith("Air/Raft"))!;
    expect(berth.target).toBe(10);
    const plan = suggestLayout(m);
    const bay = plan.decks.flatMap((d) => regions(d)).find((r) => r.owner === berth.key)!;
    const xs = bay.squares.map(([x]) => x);
    const ys = bay.squares.map(([, y]) => y);
    expect([Math.max(...xs) + 0.5 - Math.min(...xs), Math.max(...ys) + 0.5 - Math.min(...ys)].sort((a, b) => a - b)).toEqual([2, 5]);
  });
});

describe("room shapes and rooms of their own", () => {
  const regionsOf = (design: Design) => {
    const m = manifest(design);
    const plan = layoutOf(design);
    return { m, plan, regions: plan.decks.flatMap((d) => regions(d)).filter((r) => r.owner !== CORRIDOR) };
  };

  it("draws rooms that read as rooms: nearly square to the ship, and few of them long and thin", () => {
    let [ragged, thin, all] = [0, 0, 0];
    for (const design of EVERY_SHIP) {
      for (const room of regionsOf(design).regions) {
        const squares = room.squares.length / 4;
        const xs = room.squares.map(([x]) => x);
        const ys = room.squares.map(([, y]) => y);
        const w = Math.max(...xs) + 0.5 - Math.min(...xs);
        const h = Math.max(...ys) + 0.5 - Math.min(...ys);
        all += squares;
        if (squares / (w * h) < 0.65) ragged += squares;
        if (Math.max(w, h) / Math.min(w, h) > 6) thin += squares;
      }
    }
    expect(ragged / all).toBeLessThan(0.05);
    expect(thin / all).toBeLessThan(0.05);
  });

  it("gives each turret and each of several fitted rooms a room of its own, with its own number", () => {
    const corvette = PATROL_CORVETTE;
    const { m, plan } = regionsOf(corvette);
    const turrets = m.components.find((c) => c.label.startsWith("Triple Turret") && c.count > 1) ?? m.components.find((c) => c.key.startsWith("weapon:") && c.rooms > 1);
    if (turrets !== undefined) {
      const owners = new Set(Object.values(plan.decks.flatMap((d) => Object.values(d.cells))).filter((o) => o.startsWith(`${turrets.key}#`)));
      expect(owners.size).toBe(turrets.rooms);
    }
    const ships = SHIPS;
    const bays = ships.find((d) => manifest(d).components.some((c) => c.label.startsWith("Medical Bay x")))!;
    const mb = manifest(bays).components.find((c) => c.label.startsWith("Medical Bay x"))!;
    const laid = suggestLayout(manifest(bays));
    const report = check(manifest(bays), laid);
    expect(report.tallies.find((t) => t.key === mb.key)?.rooms).toEqual({ wanted: mb.rooms, drawn: mb.rooms });
  });
});

describe("the number of decks", () => {
  it("offers the number it would choose by itself, and uses it when not told otherwise", () => {
    for (const design of [SCOUT_COURIER, FREE_TRADER, PATROL_CORVETTE, DESTROYER_ESCORT]) {
      const m = manifest(design);
      expect(suggestLayout(m).decks).toHaveLength(suggestedDecks(m));
    }
  });

  it("lays the ship over as many decks as asked, joined by lifts", () => {
    const m = manifest(FREE_TRADER);
    for (const wanted of [1, 2, 3]) {
      const plan = suggestLayout(m, {}, wanted);
      expect(plan.decks).toHaveLength(wanted);
      const report = check(m, plan);
      expect(report.cutOff).toEqual([]);
      for (const tally of report.tallies) expect(tally.placed).toBe(tally.key === "fuel" ? 0 : tally.target);
      if (wanted > 1) expect(plan.decks.every((d) => Object.keys(d.cells).length > 0)).toBe(true);
    }
  });

  it("leaves a deck empty, ready to draw on, when asked for more than the rooms can fill", () => {
    const plan = suggestLayout(manifest(SCOUT_COURIER), {}, 40);
    expect(plan.decks).toHaveLength(40);
    expect(plan.decks.filter((d) => Object.keys(d.cells).length === 0).length).toBeGreaterThan(0);
  });
});

describe("the shapes a ship can be laid out to", () => {
  const some = EVERY_SHIP.filter((d) => d.hull.tons >= 100 && d.hull.tons <= 2000).filter((_, i) => i % 3 === 0);
  it.each(LAYOUT_SHAPES)("places everything exactly as a %s", (shape) => {
    for (const design of some) {
      const m = manifest(design);
      const report = check(m, suggestLayout(m, {}, undefined, true, shape));
      for (const tally of report.tallies) expect([design.name, tally.key, tally.placed]).toEqual([design.name, tally.key, tally.target]);
      expect(report.cutOff).toEqual([]);
    }
  }, 60_000);

  const size = (shape: (typeof LAYOUT_SHAPES)[number]) => {
    const plan = suggestLayout(manifest(PATROL_CORVETTE), {}, 2, true, shape);
    const cells = plan.decks.flatMap((d) => Object.keys(d.cells)).map(parseCell);
    const [xs, ys] = [cells.map(([x]) => x), cells.map(([, y]) => y)];
    return { plan, long: Math.max(...xs) - Math.min(...xs), broad: Math.max(...ys) - Math.min(...ys) };
  };

  it("makes a tube longer for its breadth than a box, and a wedge shorter", () => {
    const [tube, box, wedge] = (["tube", "box", "wedge"] as const).map((s) => size(s)).map((s) => s.long / s.broad);
    expect(tube!).toBeGreaterThan(box! * 1.3);
    expect(wedge!).toBeLessThan(box!);
  });

  it("puts a winged ship's tanks out past everything else, fuel asked for or not", () => {
    const plan = suggestLayout(manifest(PATROL_CORVETTE), {}, 2, false, "wings");
    const reach = (fuel: boolean) => Math.max(...plan.decks.flatMap((d) => Object.entries(d.cells)).filter(([, o]) => (o === "fuel") === fuel).map(([k]) => parseCell(k)[1]));
    expect(reach(true)).toBeGreaterThan(reach(false) + 3);
  });

  it("cuts the bow on a slant rather than in steps", () => {
    for (const shape of LAYOUT_SHAPES) expect(Object.keys(size(shape).plan.decks[0]!.cells).some((k) => parseCell(k)[2] !== undefined)).toBe(true);
  });
});

describe("doors and fittings", () => {
  const some = EVERY_SHIP.filter((d) => d.hull.tons >= 100 && d.hull.tons <= 2000);
  it.each(some.map((d) => [d.name, d] as const))("gives every room of the %s a way in, a way off the ship, and nothing outside a room", (_, design) => {
    const m = manifest(design);
    const bare = fuelledLayoutOf(design);
    const plan = fitOut(m, bare);
    // The hold and the tanks may have changed places, but nothing has grown or gone.
    expect(plan.decks.map((d) => Object.keys(d.cells).sort())).toEqual(bare.decks.map((d) => Object.keys(d.cells).sort()));
    expect(check(m, plan).tallies).toEqual(check(m, bare).tallies);
    expect(check(m, plan).problems).toEqual(check(m, bare).problems);
    plan.decks.forEach((deck, i) => {
      const ways = plan.fixtures.filter((f) => f.deck === i && (f.kind === "door" || f.kind === "iris"));
      const beside = new Set(ways.flatMap((f) => {
        if (!("edge" in f)) return [];
        const [dx, dy] = f.edge === "n" ? [0, -0.5] : [-0.5, 0];
        return [cellKey(f.x, f.y), cellKey(f.x + dx, f.y + dy)];
      }));
      for (const room of regions(deck)) if (room.owner !== CORRIDOR && room.squares.length >= 8) expect([room.owner, room.squares.some(([x, y]) => beside.has(cellKey(x, y)))]).toEqual([room.owner, true]);
      for (const f of plan.fixtures) if (f.deck === i && f.kind === "symbol") expect(deck.cells[cellKey(f.x, f.y)]).toBeDefined();
    });
    const outer = plan.fixtures.filter((f) => f.kind === "iris" && "edge" in f && [[0, 0], f.edge === "n" ? [0, -0.5] : [-0.5, 0]].some(([dx, dy]) => regions(plan.decks[f.deck]!).every((r) => r.squares.every(([x, y]) => x !== f.x + dx! || y !== f.y + dy!))));
    expect(outer.length).toBeGreaterThan(0);
  });
});
