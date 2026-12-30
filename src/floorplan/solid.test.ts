/**
 * The plan in the round. FloorPlanSpec section 13.
 */

import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import type { Component } from "./manifest";
import type { FloorPlan } from "./plan";
import { addDeck, area, CELL, emptyPlan, paint, placeFixture, readPlan } from "./plan";
import { deckCells, heading, levelOf, mounts, outerDoors, rectangles, shafts, wallRuns } from "./solid";

const lengthOf = (plan: FloorPlan, outer: boolean) =>
  wallRuns(plan, 0)
    .filter((r) => r.outer === outer)
    .reduce((sum, r) => sum + r.length, 0);

/** Two rooms three squares by two, side by side. */
const rooms = () => paint(paint(emptyPlan(), 0, area(0, 0, 3, 2), "bridge"), 0, area(3, 0, 3, 2), "cargo");

describe("walls in the round", () => {
  it("run the whole length of a side, the hull apart from the walls between rooms", () => {
    const runs = wallRuns(rooms(), 0);
    expect(runs).toHaveLength(5);
    expect(runs).toContainEqual({ x: 0, y: 0, edge: "n", length: 6, outer: true });
    expect(runs.filter((r) => !r.outer)).toEqual([{ x: 3, y: 0, edge: "w", length: 2, outer: false }]);
  });

  it("leave a gap for a door, an iris valve and an opening", () => {
    for (const kind of ["door", "iris", "open"] as const) {
      const plan = placeFixture(rooms(), { kind, deck: 0, x: 3, y: 0, edge: "w" });
      expect(wallRuns(plan, 0).filter((r) => !r.outer)).toEqual([{ x: 3, y: 1, edge: "w", length: 1, outer: false }]);
    }
  });

  it("include a wall put in to split a room, with a door cut through it", () => {
    let plan = placeFixture(rooms(), { kind: "wall", deck: 0, x: 1, y: 0, edge: "w", length: 2 });
    expect(lengthOf(plan, false)).toBe(4);
    plan = placeFixture(plan, { kind: "door", deck: 0, x: 1, y: 0, edge: "w" });
    expect(lengthOf(plan, false)).toBe(3);
    expect(lengthOf(plan, true)).toBe(16);
  });
});

describe("floors in the round", () => {
  it("cover every whole cell of every ship once, in far fewer pieces", () => {
    for (const { design } of CATALOGUE) {
      const decks = readPlan(design.floorPlan)?.decks ?? [];
      // A dreadnought's decks are much alike, so one in fifteen will do.
      for (const deck of decks.length > 40 ? decks.filter((_, i) => i % 15 === 0) : decks) {
        const cells = deckCells(deck);
        const found = rectangles(cells);
        const covered = found.flatMap((r) => area(r.x, r.y, r.w, r.h).map(String));
        expect(new Set(covered).size).toBe(covered.length);
        // The parts of cells along slanted walls are drawn by themselves.
        expect(covered.sort()).toEqual(cells.filter((cell) => cell[2] === undefined).map(String).sort());
      }
    }
    expect(rectangles(area(0, 0, 4, 3))).toEqual([{ x: 0, y: 0, w: 4, h: 3 }]);
  });
});

describe("decks in the round", () => {
  it("joins a lift to the one on the next deck, and leaves a shaft that stops short", () => {
    let plan = addDeck(addDeck(emptyPlan()));
    for (const deck of [0, 1]) plan = placeFixture(plan, { kind: "lift", deck, x: 2, y: 3, rotation: 0 });
    plan = placeFixture(plan, { kind: "hatch", deck: 2, x: 5, y: 5, rotation: 0 });
    expect(shafts(plan)).toEqual([{ kind: "lift", deck: 0, x: 2.5, y: 3.5 }]);
  });

  it("puts the first deck on top unless the plan says otherwise, and keeps that through a save", () => {
    const plan = addDeck(addDeck(emptyPlan()));
    expect([0, 1, 2].map((d) => levelOf(plan, d))).toEqual([2, 1, 0]);
    const keel = readPlan(JSON.parse(JSON.stringify({ ...plan, firstDeck: "bottom" })))!;
    expect([0, 1, 2].map((d) => levelOf(keel, d))).toEqual([0, 1, 2]);
    expect("firstDeck" in readPlan(JSON.parse(JSON.stringify(plan)))!).toBe(false);
  });

  it("finds the doors in the ship's outside walls, and which way they open", () => {
    let plan = placeFixture(rooms(), { kind: "door", deck: 0, x: 3, y: 0, edge: "w" });
    expect(outerDoors(plan)).toEqual([]);
    plan = placeFixture(plan, { kind: "iris", deck: 0, x: 0, y: 1, edge: "w" });
    plan = placeFixture(plan, { kind: "door", deck: 0, x: 3, y: 2, edge: "n", length: 2 });
    expect(outerDoors(plan)).toEqual([
      { deck: 0, x: 0, y: 1.5, out: [-1, 0], length: 1, iris: true, room: "bridge" },
      { deck: 0, x: 4, y: 2, out: [0, 1], length: 2, iris: false, room: "cargo" },
    ]);
    // One that looks across a gap at another room is not outside.
    plan = paint(plan, 0, area(3, 5, 3, 2), "cargo");
    expect(outerDoors(plan).map((d) => d.room)).toEqual(["bridge"]);
  });

  it("points the ship from its drives to its bridge", () => {
    expect(heading(emptyPlan())).toEqual([0, -1]);
    expect(heading(paint(rooms(), 0, area(10, 0, 2, 2), "manoeuvre"))).toEqual([-1, 0]);
  });

  it("mounts a gun on a turret and a barbette, not on a bay or a magazine", () => {
    const weapon = (key: string): Component => ({ key, label: key, group: "weapons", tons: 1, target: 2, count: 1, rooms: 1, required: true });
    let plan = paint(emptyPlan(), 0, area(0, 0, 2, 1), "weapon:0#1");
    plan = paint(plan, 0, area(5, 0, 2, 5), "weapon:1");
    plan = paint(plan, 0, area(10, 0, 10, 10), "weapon:2");
    plan = paint(plan, 0, area(30, 0, 1, 1), "ordnance:0");
    const found = mounts(plan, ["weapon:0", "weapon:1", "weapon:2", "ordnance:0"].map(weapon));
    expect(found.map((m) => [m.x, m.y])).toEqual([[1, 0.5], [6, 2.5]]);
    expect(found.every((m) => m.radius >= CELL * 0.8 && m.radius <= 0.85)).toBe(true);
  });
});
