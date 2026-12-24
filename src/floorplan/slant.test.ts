import { describe, expect, it } from "vitest";
import { check } from "./check";
import { copyGroup, mirrorCell, mirrorFixture, paintBoth, pasteClip, regionAt, roomGroup, turnGroup } from "./edit";
import { regions, storedEdge, walls } from "./geometry";
import type { Manifest } from "./manifest";
import type { Cell, FloorPlan, Owner, Slope } from "./plan";
import { allSquares, area, cornersOf, HALVES, middleOfCell, otherHalf, pieceAt, slantEnds, SLOPES, edgeEnds, CORRIDOR, edgesOf, emptyPlan, moveGroup, moveGroupToDeck, addDeck, paint, parseCell, placeFixture, readPlan, removeGroup, shiftDeck, squaresIn } from "./plan";
import { cellsPath, PAPER, wallsMarkup } from "./render";
import { besideCut, cutOff, lineOf, sideToCut, slanted, slantNear, slantSpan, straighten, triangleOn } from "./slant";
import { outerDoors, wallRuns } from "./solid";

const block = (plan: FloorPlan, owner: Owner, x: number, y: number, w: number, h: number) => paint(plan, 0, area(x, y, w, h), owner);
const floor = (plan: FloorPlan, owner?: Owner) => [...allSquares(plan)].filter((c) => owner === undefined || c.owner === owner).reduce((sum, c) => sum + c.area, 0);
const cut = (plan: FloorPlan, from: [number, number], to: [number, number], owner?: Owner) => {
  const line = lineOf(from, to)!;
  return cutOff(plan, 0, triangleOn(line, sideToCut(plan.decks[0]!, line)), owner);
};
/** A cargo bay eight squares by eight with both its front corners cut off, three squares each way. */
const bay = () => cut(cut(block(emptyPlan(), "cargo", 0, 0, 8, 8), [0, 3], [3, 0]), [5, 0], [8, 3]);

describe("a cell cut corner to corner", () => {
  it("counts by halves, and is a whole cell again when both are one room's", () => {
    let plan = block(emptyPlan(), "cargo", 0, 0, 1, 1);
    plan = paint(plan, 0, [[0, 0, "nw"]], "fuel");
    expect(plan.decks[0]!.cells).toMatchObject({ "0,0,nw": "fuel", "0,0,se": "cargo" });
    expect(plan.decks[0]!.cells["0,0"]).toBeUndefined();
    expect([floor(plan), floor(plan, "fuel")]).toEqual([1, 0.125]);
    expect(paint(plan, 0, [[0, 0, "nw"]], "cargo").decks[0]!.cells["0,0"]).toBe("cargo");
    // Cut the other way, the new half has the cell.
    const crossed = paint(plan, 0, [[0, 0, "ne"]], CORRIDOR).decks[0]!.cells;
    expect(Object.keys(crossed).filter((k) => /^0,0(,|$)/.test(k))).toEqual(["0,0"]);
  });

  it("joins rooms only across the sides it has", () => {
    let plan = paint(emptyPlan(), 0, [[1, 1, "nw"]], "fuel");
    plan = paint(plan, 0, [[1.5, 1]], "fuel");
    expect(regions(plan.decks[0]!)).toHaveLength(2);
    expect(regions(paint(plan, 0, [[1, 0.5]], "fuel").decks[0]!)).toHaveLength(2);
    expect(regions(paint(plan, 0, [[1, 1, "se"]], "fuel").decks[0]!)).toHaveLength(1);
  });

  it("is saved and read back, and nonsense in a file is not two owners of one place", () => {
    const plan = bay();
    expect(readPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    const odd = readPlan({ ...plan, decks: [{ name: "A", cells: { "0,0": "cargo", "0,0,nw": "fuel", "0,0,ne": "bridge", "1,1,up": "fuel" } }] })!;
    expect(floor(odd)).toBeLessThanOrEqual(0.25);
  });
});

describe("cutting along a line", () => {
  it("takes a room's corner off, whichever way the line is drawn", () => {
    const plan = bay();
    expect(floor(plan)).toBe(64 - 9);
    expect(regions(plan.decks[0]!)).toHaveLength(1);
    expect(cut(block(emptyPlan(), "cargo", 0, 0, 8, 8), [3, 0], [0, 3]).decks).toEqual(cut(block(emptyPlan(), "cargo", 0, 0, 8, 8), [0, 3], [3, 0]).decks);
    const slants = walls(plan.decks[0]!).filter((s) => s.side.length !== 1 || s.side === "d" || s.side === "u");
    expect(slants).toHaveLength(12);
  });

  it("trims every room a side of the ship runs past, and takes the doors that were out there", () => {
    let plan = block(emptyPlan(), "fuel", 0, 0, 4, 10);
    plan = block(plan, "cargo", 4, 0, 4, 10);
    plan = block(plan, "bridge", 8, 0, 6, 10);
    plan = placeFixture(plan, { kind: "door", deck: 0, x: 1, y: 0, edge: "n" });
    plan = placeFixture(plan, { kind: "symbol", deck: 0, x: 0, y: 0, rotation: 0, symbol: "missing" });
    plan = placeFixture(plan, { kind: "door", deck: 0, x: 10, y: 0, edge: "n" });
    const done = cut(plan, [0, 8], [8, 0]);
    expect(floor(done)).toBe(140 - 32);
    expect([floor(done, "fuel"), floor(done, "cargo"), floor(done, "bridge")]).toEqual([16, 32, 60]);
    expect(done.fixtures).toMatchObject([{ x: 10 }]);
    // Or it is all made into something.
    expect(floor(cut(plan, [0, 8], [8, 0], CORRIDOR), CORRIDOR)).toBe(32);
  });

  it("gives an inside corner to the room next to it, and an outside one to nobody", () => {
    let plan = block(emptyPlan(), CORRIDOR, 0, 0, 10, 10);
    plan = block(plan, "cargo", 2, 2, 5, 5);
    const d = plan.decks[0]!;
    const inside = lineOf([2, 4], [4, 2])!;
    expect(sideToCut(d, inside)).toBe("nw");
    expect(besideCut(d, inside, "nw")).toBe(CORRIDOR);
    const outside = lineOf([0, 2], [2, 0])!;
    expect(besideCut(d, outside, sideToCut(d, outside))).toBeUndefined();
  });
});

describe("what is done to a slanted room", () => {
  it("turns, flips, moves, copies and goes to another deck, floor for floor", () => {
    let start = block(emptyPlan(), "cargo", 0, 0, 6, 4);
    start = cut(start, [0, 2], [2, 0]);
    start = placeFixture(start, { kind: "door", deck: 0, x: 0, y: 0, edge: "u", length: 2 });
    const group = roomGroup(start, 0, regionAt(start, 0, 5, 3)!);
    expect(group.fixtures).toEqual([0]);
    for (const [how, times] of [["turn", 4], ["flip", 2]] as const) {
      let now = { plan: start, group };
      for (let i = 0; i < times; i++) {
        now = turnGroup(now.plan, 0, now.group, how);
        expect(floor(now.plan)).toBe(22);
        // The door goes on standing in the slanted wall.
        const door = now.plan.fixtures[0]!;
        const slants = new Set(walls(now.plan.decks[0]!).filter((s) => s.side.length !== 1 || s.side === "d" || s.side === "u").map((s) => `${s.x},${s.y},${s.side}`));
        expect("edge" in door && edgesOf(door).every((e) => slants.has(e))).toBe(true);
      }
      expect(now.plan.fixtures).toEqual(start.fixtures);
      expect(now.plan.decks).toEqual(start.decks);
    }
    expect(moveGroup(moveGroup(start, 0, group, 3.5, 1), 0, { ...group, squares: group.squares.map(([x, y, h]): Cell => (h === undefined ? [x + 3.5, y + 1] : [x + 3.5, y + 1, h])) }, -3.5, -1).decks).toEqual(start.decks);
    expect(floor(shiftDeck(start, 0, 2, 2))).toBe(22);
    const copy = pasteClip(start, 0, copyGroup(start, 0, group)!, 10, 0, (o) => o);
    expect(floor(copy.plan)).toBe(44);
    expect(floor(removeGroup(copy.plan, 0, group))).toBe(22);
    const sent = moveGroupToDeck(addDeck(start), 0, group, 1)!;
    expect([sent.plan.decks[0]!.cells, sent.plan.decks[1]!.cells]).toEqual([{}, start.decks[0]!.cells]);
  });

  it("fits a slanted room into the empty half of a cut cell, without disturbing the other half", () => {
    const start = cut(block(emptyPlan(), "cargo", 0, 0, 4, 4), [0, 4], [4, 0]);
    const filled = paint(start, 0, triangleOn(lineOf([0, 4], [4, 0])!, "nw"), "fuel");
    expect([floor(filled, "cargo"), floor(filled, "fuel")]).toEqual([8, 8]);
    const fuel = roomGroup(filled, 0, regionAt(filled, 0, 0, 0)!);
    expect(moveGroup(filled, 0, fuel, -6, 0).decks[0]!.cells).toMatchObject(start.decks[0]!.cells);
  });

  it("mirrors", () => {
    const line = { across: "x", at: 4 } as const;
    expect(mirrorCell([0, 0, "nw"], line)).toEqual([7.5, 0, "ne"]);
    expect(mirrorFixture({ kind: "door", deck: 0, x: 0, y: 1, edge: "u", length: 2 }, line)).toMatchObject({ x: 6, y: 1, edge: "d", length: 2 });
    const both = paintBoth(emptyPlan(), 0, triangleOn(lineOf([0, 2], [2, 0])!, "se"), "fuel", line, () => 1);
    expect(floor(both)).toBe(4);
  });
});

describe("drawing on the slant", () => {
  it("makes a room turned 45 degrees, exactly its size, from corner to corner", () => {
    for (const to of [[6, 1], [-5, 2], [1, 7], [3, -8], [5.5, 0.5]] as const) {
      const it = slanted(emptyPlan().decks[0]!, [0, 0], to);
      expect(it.band).toBe(false);
      expect(squaresIn(it.cells)).toBeCloseTo(it.wide * it.long, 6);
      expect(regions(paint(emptyPlan(), 0, it.cells, "cargo").decks[0]!)).toHaveLength(1);
    }
  });

  it("makes a corridor 1.06 squares wide along a slope, whichever way it is dragged", () => {
    for (const to of [[5, 5], [-5, 5], [5, -5], [-5, -5]] as const) {
      const it = slanted(emptyPlan().decks[0]!, [0, 0], to);
      expect(it).toMatchObject({ band: true });
      expect(it.wide).toBeCloseTo(1.06, 2);
      expect(squaresIn(it.cells)).toBeCloseTo(it.wide * it.long, 6);
      expect(regions(paint(emptyPlan(), 0, it.cells, CORRIDOR).decks[0]!)).toHaveLength(1);
    }
  });
});

describe("a door in a slanted wall", () => {
  it("is found by the wall, and is as long as the drag or the wall", () => {
    const d = bay().decks[0]!;
    const near = slantNear(d, 1.6, 1.6, 0.45)!;
    expect(near.slant).toBe("u");
    const at = near;
    expect(slantSpan(d, at, 1.6, 1.6, false)).toMatchObject({ edge: "u", length: 1 });
    expect(slantSpan(d, at, 0.1, 9, false)).toEqual({ x: 0, y: 0, edge: "u", length: 3 });
    expect(slantNear(d, 4, 4, 0.45)).toBeUndefined();
  });

  it("opens the hull, and is a gap in the walls of the solid model", () => {
    const plan = placeFixture(bay(), { kind: "door", deck: 0, x: 5.5, y: 0.5, edge: "d", length: 2 });
    expect(outerDoors(plan)).toMatchObject([{ x: 6.5, y: 1.5, room: "cargo", length: 2, out: [1, 0] }]);
    const slants = wallRuns(plan, 0).filter((r) => r.edge === "d" || r.edge === "u");
    expect(slants.map((r) => [r.x, r.y, r.edge, r.length, r.outer]).sort()).toEqual([
      [0, 0, "u", 3, true],
      [5, 0, "d", 0.5, true],
      [7.5, 2.5, "d", 0.5, true],
    ]);
  });
});

describe("straightening steps", () => {
  /** A flight of steps a square each way, on a block. */
  const stairs = () => {
    let plan = block(emptyPlan(), "fuel", 0, 0, 6, 12);
    for (let i = 0; i < 5; i++) plan = block(plan, "fuel", 6 + i, i + 1, 1, 11 - i);
    return plan;
  };

  it("makes one line of them, for the same floor give or take an eighth", () => {
    const start = stairs();
    const done = straighten(start, 0);
    expect(Math.abs(floor(done) - floor(start))).toBeLessThanOrEqual(0.125);
    const slants = wallRuns(done, 0).filter((r) => r.edge === "d");
    expect(slants).toHaveLength(1);
    expect(slants[0]!.length).toBeGreaterThanOrEqual(5);
    // And there is nothing more to do.
    expect(straighten(done, 0)).toBe(done);
  });

  it("leaves a plain room, an L and steps with a door in them as they are", () => {
    const plain = block(emptyPlan(), "cargo", 0, 0, 6, 4);
    expect(straighten(plain, 0)).toBe(plain);
    const ell = block(plain, "cargo", 0, 4, 2, 2);
    expect(straighten(ell, 0)).toBe(ell);
    const doored = placeFixture(stairs(), { kind: "door", deck: 0, x: 8, y: 2, edge: "n" });
    expect(straighten(doored, 0).fixtures).toHaveLength(1);
  });

  it("of a room gives what comes off to the room beside it", () => {
    const start = paint(stairs(), 0, area(6, 0, 6, 1), CORRIDOR);
    let full = start;
    for (let i = 0; i < 5; i++) full = paint(full, 0, area(6 + i, 0, 1, i + 1), CORRIDOR);
    full = paint(full, 0, area(11, 0, 1, 12), CORRIDOR);
    const done = straighten(full, 0, regionAt(full, 0, 0, 0)!);
    expect(floor(done)).toBe(floor(full));
    expect(done).not.toBe(full);
  });
});

describe("drawing and counting", () => {
  it("draws a triangle for a half and counts rooms by their whole quarters", () => {
    expect(cellsPath([[0, 0, "nw"]])).toBe("M0 0L0.5 0L0 0.5Z");
    const manifest = { shipName: "T", usableTons: 28, components: [{ key: "cargo", label: "Cargo", group: "cargo", target: 55, required: true, rooms: 1 }] } as unknown as Manifest;
    expect(check(manifest, bay()).tallies[0]).toMatchObject({ placed: 55, status: "met" });
    // An eighth over is too little to use, so it is not counted, but two of them are.
    let over = paint(bay(), 0, [[0, 2, "nw"]], "cargo");
    expect(floor(over)).toBe(55.125);
    expect(check(manifest, over).tallies[0]).toMatchObject({ placed: 55, status: "met" });
    over = paint(over, 0, [[0.5, 1.5, "nw"]], "cargo");
    expect(check(manifest, over).tallies[0]).toMatchObject({ placed: 55.25, status: "over" });
    const svg = wallsMarkup(bay().decks[0]!, PAPER);
    expect(svg).toContain("l0.5 -0.5");
    expect(Object.keys(bay().decks[0]!.cells).map(parseCell).filter((c) => c[2] !== undefined)).toHaveLength(12);
  });
});

/** The loose ends of a deck's walls: places where one stops short. Round floor there are none. */
function looseEnds(plan: FloorPlan): string[] {
  const met = new Map<string, number>();
  const at = (x: number, y: number) => met.set(`${x},${y}`, (met.get(`${x},${y}`) ?? 0) + 1);
  for (const side of walls(plan.decks[0]!)) {
    const { x, y, edge, part } = storedEdge(side);
    if (edge !== "n" && edge !== "w") {
      for (const [ex, ey] of slantEnds(x, y, edge)) at(ex, ey);
      continue;
    }
    // Each half by itself, so one that is only half there shows its end.
    for (const p of part === undefined ? [0, 1] : [part]) for (const d of [p * 0.25, p * 0.25 + 0.25]) at(edge === "n" ? x + d : x, edge === "w" ? y + d : y);
  }
  return [...met].filter(([, n]) => n === 1).map(([key]) => key);
}

describe("slopes of two to one", () => {
  const box = () => block(emptyPlan(), "cargo", 0, 0, 8, 8);

  it("cut a cell into parts that make it up again", () => {
    expect(HALVES).toHaveLength(20);
    for (const half of HALVES) {
      const [cell, rest]: [Cell, Cell] = [[3, 2, half], [3, 2, otherHalf(half)]];
      expect(squaresIn([cell]) + squaresIn([rest])).toBeCloseTo(0.25, 9);
      const plan = paint(paint(emptyPlan(), 0, [cell], "fuel"), 0, [rest], "cargo");
      expect(pieceAt(plan.decks[0]!.cells, ...middleOfCell(cell))).toEqual(cell);
      expect(looseEnds(plan)).toEqual([]);
      expect(cornersOf([3, 2, half]).length).toBe(squaresIn([cell]) > 0.125 ? 4 : 3);
      expect(paint(plan, 0, [rest], "fuel").decks[0]!.cells).toEqual({ "3,2": "fuel" });
      expect(readPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    }
  });

  it("cut corners off exactly, from every corner, whichever way the line is drawn", () => {
    for (const [wide, high] of [[4, 2], [2, 4], [6, 3], [1, 2]] as const) {
      for (const [a, b] of [[[0, high], [wide, 0]], [[8 - wide, 0], [8, high]], [[0, 8 - high], [wide, 8]], [[8 - wide, 8], [8, 8 - high]]] as const) {
        const done = cut(box(), [...a], [...b]);
        expect(lineOf(a, b)).toMatchObject({ wide, high });
        expect(floor(done)).toBe(64 - (wide * high) / 2);
        expect(regions(done.decks[0]!)).toHaveLength(1);
        expect(looseEnds(done)).toEqual([]);
        expect(cut(box(), [...b], [...a]).decks).toEqual(done.decks);
        const slants = wallRuns(done, 0).filter((run) => run.edge !== "n" && run.edge !== "w");
        expect(slants).toMatchObject([{ length: Math.max(wide, high), outer: true }]);
        const ends = edgeEnds(slants[0]!).map(String);
        expect([ends, [...ends].reverse()]).toContainEqual([String(a), String(b)]);
      }
    }
  });

  it("cut deeper into a side already cut on another slope, without a notch", () => {
    // From the end of a cut at 45 degrees, up a steeper one.
    const first = cut(box(), [0, 5], [3, 8]);
    const done = cut(first, [0, 2], [3, 8]);
    expect(floor(done)).toBe(64 - 9);
    expect(done.decks).toEqual(cut(box(), [0, 2], [3, 8]).decks);
    // A line that only passes a cut side takes nothing of what is on its other side.
    expect(cut(done, [0, 5], [3, 8])).toBe(done);
  });

  it("follow whichever slope a drag is nearest", () => {
    const edges = [[5, 0.6], [5, 2.5], [5, 3.4], [5, 4], [4, 5], [3, 5], [1, 5], [-5, 2.4], [-2, 5]].map(([x, y]) => lineOf([0, 0], [x!, y!])?.edge);
    expect(edges).toEqual(["df", "df", "df", "d", "d", "dt", "dt", "uf", "ut"]);
  });

  it("turn, flip and mirror with their doors", () => {
    for (const [to, edge] of [[[4, 0], "uf"], [[1, 0], "ut"]] as const) {
      let start = cut(block(emptyPlan(), "cargo", 0, 0, 6, 4), [0, 2], [...to]);
      const area = floor(start);
      start = placeFixture(start, { kind: "door", deck: 0, x: 0, y: 0, edge, length: edge === "uf" ? 4 : 2 });
      const group = roomGroup(start, 0, regionAt(start, 0, 5, 3)!);
      expect(group.fixtures).toEqual([0]);
      for (const [how, times] of [["turn", 4], ["flip", 2]] as const) {
        let now = { plan: start, group };
        for (let i = 0; i < times; i++) {
          now = turnGroup(now.plan, 0, now.group, how);
          expect(floor(now.plan)).toBe(area);
          expect(looseEnds(now.plan)).toEqual([]);
          const door = now.plan.fixtures[0]!;
          const slants = new Set(walls(now.plan.decks[0]!).map((s) => `${s.x},${s.y},${s.side}`));
          expect("edge" in door && edgesOf(door).every((e) => slants.has(e))).toBe(true);
        }
        expect(now.plan).toEqual(start);
      }
    }
    expect(mirrorCell([0, 0, "nwf"], { across: "x", at: 4 })).toEqual([7.5, 0, "nef"]);
    expect(mirrorCell([0, 0, "nwT"], { across: "y", at: 4 })).toEqual([0, 7.5, "swT"]);
  });

  it("make rooms of the size asked and corridors a square wide, either way up", () => {
    for (const tilt of ["45", "27", "63"] as const) {
      for (let i = 0; i < 24; i++) {
        const angle = (i * Math.PI) / 12 + 0.1;
        for (const far of [3, 6.3, 9]) {
          const it = slanted(emptyPlan().decks[0]!, [0.2, 0.7], [0.2 + far * Math.cos(angle), 0.7 + far * Math.sin(angle)], tilt);
          const plan = paint(emptyPlan(), 0, it.cells, "cargo");
          expect(regions(plan.decks[0]!)).toHaveLength(1);
          expect(looseEnds(plan)).toEqual([]);
          if (!it.band) expect(floor(plan)).toBeCloseTo(it.wide * it.long, 6);
          else expect(it.wide).toBeCloseTo(tilt === "45" ? 1.06 : 1.12, 2);
        }
      }
    }
  });

  it("count the same wherever a room is and however it is turned", () => {
    const manifest = { shipName: "T", usableTons: 28, components: [{ key: "cargo", label: "Cargo", group: "cargo", target: 20, required: true, rooms: 1 }] } as unknown as Manifest;
    for (const tilt of ["45", "27", "63"] as const) {
      const counts = new Set<number>();
      for (let i = 0; i < 12; i++) {
        const [x, y] = [i * 0.5, (i % 5) * 1.5];
        let plan = paint(emptyPlan(), 0, slanted(emptyPlan().decks[0]!, [x, y], [x + 5, y + (tilt === "27" ? 0 : 1)], tilt).cells, "cargo");
        plan = paint(plan, 0, [[20, 20, "nwf"]], "cargo");
        for (let turn = 0; turn < i % 4; turn++) plan = turnGroup(plan, 0, roomGroup(plan, 0, [...regions(plan.decks[0]!)].sort((a, b) => b.squares.length - a.squares.length)[0]!), "turn").plan;
        counts.add(check(manifest, plan).tallies[0]!.placed);
      }
      expect([...counts]).toHaveLength(1);
      expect([...counts][0]! * 4 % 1).toBe(0);
    }
  });

  it("take doors, by whole squares along the wall", () => {
    const plan = cut(box(), [4, 0], [8, 2]);
    const d = plan.decks[0]!;
    const near = slantNear(d, 6.4, 1.2, 0.45)!;
    expect(near.slant).toBe("df1");
    expect(slantSpan(d, near, 6.4, 6.4, true)).toEqual({ x: 6, y: 1, edge: "df", length: 1 });
    expect(slantSpan(d, near, 5.2, 6.8, false)).toEqual({ x: 5, y: 0.5, edge: "df", length: 2 });
    expect(slantSpan(d, near, 0, 20, false)).toEqual({ x: 4, y: 0, edge: "df", length: 4 });
    const doored = placeFixture(plan, { kind: "door", deck: 0, x: 5, y: 0.5, edge: "df", length: 2 });
    expect(outerDoors(doored)).toMatchObject([{ x: 6, y: 1, out: [0, -1], length: 2, room: "cargo" }]);
    expect(wallRuns(doored, 0).filter((run) => run.edge === "df").map((run) => [run.x, run.y, run.length])).toEqual([[4, 0, 1], [7, 1.5, 1]]);
    // A steep one, seen from the side.
    const steep = placeFixture(cut(box(), [6, 0], [8, 4]), { kind: "door", deck: 0, x: 6.5, y: 1, edge: "dt", length: 2 });
    expect(outerDoors(steep)).toMatchObject([{ x: 7, y: 2, out: [1, 0], length: 2 }]);
    for (const edge of SLOPES as readonly Slope[]) {
      const door = { kind: "door", deck: 0, x: 2, y: 3, edge, length: 3 } as const;
      expect(readPlan({ ...plan, fixtures: [door] })!.fixtures).toEqual([door]);
      expect(new Set(edgesOf(door)).size).toBe(6);
    }
  });

  it("are what steps of two to one straighten into, flat and steep", () => {
    for (const [wide, high] of [[2, 1], [1, 2], [4, 2]] as const) {
      let start = block(emptyPlan(), "fuel", 0, 0, 4, 7 * high);
      for (let i = 0; i < 5; i++) start = block(start, "fuel", 4 + i * wide, (i + 1) * high, wide, (6 - i) * high);
      const done = straighten(start, 0);
      expect(Math.abs(floor(done) - floor(start))).toBeLessThanOrEqual((wide * high) / 8);
      expect(looseEnds(done)).toEqual([]);
      const slants = wallRuns(done, 0).filter((run) => run.edge === (wide > high ? "df" : "dt"));
      expect(slants).toHaveLength(1);
      expect(slants[0]!.length).toBeGreaterThanOrEqual(5 * Math.max(wide, high) - 1);
      expect(straighten(done, 0)).toBe(done);
    }
  });

  it("leave no loose walls when parts of every kind are laid over one another", () => {
    let seed = 7;
    const next = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
    let plan = emptyPlan();
    for (let i = 0; i < 1500; i++) {
      const half = HALVES[next(HALVES.length + 6)];
      const [x, y] = [next(8) / 2, next(8) / 2];
      plan = paint(plan, 0, [half === undefined ? [x, y] : [x, y, half]], ([CORRIDOR, "fuel", "cargo", undefined] as const)[next(4)]);
      // Never more than two parts of a cell, nor more floor than there is room for.
      if (i % 50 === 49) {
        expect(looseEnds(plan)).toEqual([]);
        expect(floor(plan)).toBeLessThanOrEqual(16);
        expect(floor(plan)).toBeGreaterThan(i < 500 ? 0 : 6);
        expect(readPlan(JSON.parse(JSON.stringify(plan)))!.decks).toEqual(plan.decks);
      }
    }
  });
});
