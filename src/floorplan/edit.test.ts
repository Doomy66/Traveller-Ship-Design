import { describe, expect, it } from "vitest";
import { besides, copyGroup, middleLine, mirrorCell, mirrorFixture, ownersForCopy, paintBoth, pasteClip, regionAt, roomGroup, turnGroup } from "./edit";
import type { FloorPlan, Group } from "./plan";
import { area, CORRIDOR, emptyPlan, paint, placeFixture } from "./plan";

/** A stateroom two by three beside a corridor, with a bed in it and a door between them, and a bridge past the corridor. */
const cabin = (): FloorPlan => {
  let plan = paint(emptyPlan(), 0, area(0, 0, 2, 3), "staterooms#1");
  plan = paint(plan, 0, area(2, 0, 1, 6), CORRIDOR);
  plan = paint(plan, 0, area(3, 0, 4, 4), "bridge");
  plan = placeFixture(plan, { kind: "symbol", deck: 0, x: 0, y: 0, rotation: 0, symbol: "missing" });
  plan = placeFixture(plan, { kind: "door", deck: 0, x: 2, y: 1, edge: "w" });
  return placeFixture(plan, { kind: "door", deck: 0, x: 3, y: 1, edge: "w" });
};
const room = (plan: FloorPlan, x = 0, y = 0): Group => roomGroup(plan, 0, regionAt(plan, 0, x, y)!);
const owners = (plan: FloorPlan, owner: string) => Object.entries(plan.decks[0]!.cells).filter(([, o]) => o === owner).map(([k]) => k).sort();

describe("a room picked up", () => {
  it("takes its furniture and its doors, and not the room's across the corridor", () => {
    expect(room(cabin()).fixtures).toEqual([0, 1]);
    expect(room(cabin(), 3, 0).fixtures).toEqual([2]);
    expect(room(cabin(), 2, 0)).toMatchObject({ fixtures: [], tiles: [] });
    expect(regionAt(cabin(), 0, 20, 20)).toBeUndefined();
  });

  it("turns with what is in it, and is back where it was after four turns or two flips", () => {
    const start = cabin();
    const group = room(start);
    const once = turnGroup(start, 0, group, "turn");
    // Two by three becomes three by two, and the door in its right-hand wall is in its bottom one.
    const xs = once.group.squares.map((s) => s[0]);
    const ys = once.group.squares.map((s) => s[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(2.5);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(1.5);
    expect(once.plan.fixtures[1]).toMatchObject({ edge: "n", y: Math.max(...ys) + 0.5 });
    expect(once.plan.fixtures[0]).toMatchObject({ rotation: 90 });
    for (const [how, times] of [["turn", 4], ["flip", 2]] as const) {
      let now = { plan: paint(start, 0, area(2, 0, 5, 6), undefined), group };
      const before = now.plan;
      for (let i = 0; i < times; i++) now = turnGroup(now.plan, 0, now.group, how);
      expect(now.plan.decks).toEqual(before.decks);
      expect(now.plan.fixtures.map(({ x, y }) => [x, y])).toEqual(before.fixtures.map(({ x, y }) => [x, y]));
    }
  });
});

describe("a copy", () => {
  it("of a stateroom is the next one, furniture and door with it, beside the first", () => {
    const start = cabin();
    const clip = copyGroup(start, 0, room(start))!;
    const [x, y] = besides(start, 0, clip, 0, 0);
    expect([x, y]).toEqual([0, 3]);
    const done = pasteClip(start, 0, clip, x, y, ownersForCopy(start, () => 4));
    expect(owners(done.plan, "staterooms#2")).toHaveLength(24);
    expect(owners(done.plan, "staterooms#1")).toEqual(owners(start, "staterooms#1"));
    expect(done.group.fixtures).toHaveLength(2);
    expect(done.plan.fixtures.at(-1)).toMatchObject({ kind: "door", x: 2, y: 4 });
  });

  it("of a room there is only one of, or the last stateroom, is more of the same", () => {
    const start = cabin();
    const to = ownersForCopy(start, () => 1);
    expect(to("bridge")).toBe("bridge");
    expect(to("staterooms#1")).toBe("staterooms#1");
    const two = ownersForCopy(start, () => 3);
    expect([two("staterooms#1"), two("staterooms#7"), two("staterooms#1")]).toEqual(["staterooms#2", "staterooms#3", "staterooms#2"]);
  });
});

describe("the middle line", () => {
  it("is where the plan is most nearly the same both sides, not the middle of the page", () => {
    let plan = paint(emptyPlan(), 0, area(0, 0, 10, 4), "cargo");
    plan = paint(plan, 0, area(10, 1, 3, 1), "weapon:0");
    expect(middleLine(plan, "x")).toEqual({ across: "x", at: 5 });
    expect(middleLine(plan, "y")).toEqual({ across: "y", at: 2 });
    expect(middleLine(emptyPlan(), "x")).toBeUndefined();
  });

  it("puts cells, doors and pieces on the other side", () => {
    const line = { across: "x", at: 5 } as const;
    expect(mirrorCell([0, 3], line)).toEqual([9.5, 3]);
    expect(mirrorCell([9.5, 3], line)).toEqual([0, 3]);
    expect(mirrorCell([1, 0], { across: "y", at: 2 })).toEqual([1, 3.5]);
    expect(mirrorFixture({ kind: "door", deck: 0, x: 1, y: 2, edge: "n", length: 2 }, line)).toMatchObject({ x: 7, y: 2, edge: "n" });
    expect(mirrorFixture({ kind: "door", deck: 0, x: 1, y: 2, edge: "w" }, line)).toMatchObject({ x: 9, y: 2, edge: "w" });
    expect(mirrorFixture({ kind: "lift", deck: 0, x: 1, y: 2, rotation: 90 }, line)).toMatchObject({ x: 8, y: 2, rotation: 270, flip: true });
    expect(mirrorFixture({ kind: "lift", deck: 0, x: 1, y: 0, rotation: 90 }, { across: "y", at: 2 })).toMatchObject({ x: 1, y: 3, rotation: 90, flip: true });
  });

  it("paints a stateroom each side, and one room where it reaches across", () => {
    const line = { across: "x", at: 5 } as const;
    let plan = paintBoth(emptyPlan(), 0, area(0, 0, 2, 2), "staterooms#1", line, () => 4);
    expect(owners(plan, "staterooms#1")).toHaveLength(16);
    expect(owners(plan, "staterooms#2")).toHaveLength(16);
    // More of the first is more of the one across from it.
    plan = paintBoth(plan, 0, area(0, 2, 2, 1), "staterooms#1", line, () => 4);
    expect(owners(plan, "staterooms#2")).toHaveLength(24);
    expect(owners(plan, "staterooms#3")).toHaveLength(0);
    const middle = paintBoth(emptyPlan(), 0, area(4, 0, 2, 1), "staterooms#1", line, () => 4);
    expect(new Set(Object.values(middle.decks[0]!.cells))).toEqual(new Set(["staterooms#1"]));
    expect(owners(paintBoth(emptyPlan(), 0, area(0, 0, 2, 2), "bridge", line, () => 1), "bridge")).toHaveLength(32);
    expect(paintBoth(plan, 0, area(0, 0, 2, 3), undefined, line, () => 4).decks[0]!.cells).toEqual({});
  });
});
