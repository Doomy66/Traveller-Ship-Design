/**
 * The hull made up for a plan. FloorPlanSpec section 14.
 */

import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import type { Hull } from "./hull";
import { hullFor, PITCH, straightened, styleFor } from "./hull";
import type { Component } from "./manifest";
import { manifest } from "./manifest";
import type { Exterior, FloorPlan } from "./plan";
import { addDeck, area, emptyPlan, HULL_STYLES, paint, readPlan } from "./plan";

const SHIP = { usableTons: 60, configuration: "standard", components: [] as Component[] };
/** Those whose hull is found from their plan's outlines. A ball's is not, and has tests of its own in sphere.test.ts. */
const OUTLINED = CATALOGUE.filter(({ design }) => (design.floorPlan as Partial<FloorPlan> | undefined)?.exterior?.style !== "sphere");
const hull = (plan: FloorPlan, exterior: Exterior = {}): Hull => hullFor(plan, SHIP, exterior)!;

/** Nose up the page: a bridge, cargo behind it and drives at the stern, five squares wide. */
const body = () => {
  let plan = paint(emptyPlan(), 0, area(0, 0, 5, 3), "bridge");
  plan = paint(plan, 0, area(0, 3, 5, 10), "cargo");
  return paint(plan, 0, area(0, 13, 5, 2), "manoeuvre");
};
/** The same with fuel eight squares out on either side, and a gun at the end of each. */
const winged = () => {
  let plan = body();
  for (const x of [-8, 5]) plan = paint(plan, 0, area(x, 6, 8, 5), "fuel");
  return paint(paint(plan, 0, area(-8, 6, 2, 2), "weapon:0#1"), 0, area(11, 6, 2, 2), "weapon:0#2");
};

/** Every edge of the skin is shared by two triangles, so there is no hole in it. */
function holes(h: Hull): number {
  const seen = new Map<string, number>();
  const at = (i: number) => [0, 1, 2].map((k) => h.positions[i * 3 + k]!.toFixed(4)).join();
  for (let t = 0; t < h.positions.length / 3; t += 3) {
    const c = [at(t), at(t + 1), at(t + 2)];
    if (new Set(c).size < 3) continue;
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const key = [c[a]!, c[b]!].sort().join("|");
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  return [...seen.values()].filter((n) => n % 2 === 1).length;
}

describe("a hull", () => {
  it("is nothing for an empty plan", () => {
    expect(hullFor(emptyPlan(), SHIP)).toBeUndefined();
  });

  it("closes round the ship in every style, with no holes and nothing missing", () => {
    for (const style of HULL_STYLES) {
      const h = hull(body(), { style });
      expect(h.style).toBe(style);
      expect(h.positions.every(Number.isFinite)).toBe(true);
      expect(holes(h)).toBe(0);
      // u runs ahead, from the stern at -15 to the bow at 0.
      expect(h.min[0]).toBeLessThanOrEqual(-15);
      expect(h.max[0]).toBeGreaterThanOrEqual(0);
      expect(h.min[1]).toBeLessThanOrEqual(0);
      expect(h.max[1]).toBeGreaterThanOrEqual(5);
    }
  });

  it("comes out the same on both sides of a lopsided plan, unless told not to", () => {
    const plan = paint(body(), 0, area(5, 5, 3, 4), "staterooms");
    const even = hull(plan);
    expect(even.keel).toBe(2.5);
    expect(even.max[1] - even.keel).toBeCloseTo(even.keel - even.min[1], 1);
    const odd = hull(plan, { lopsided: true });
    expect(odd.max[1] - odd.keel).toBeGreaterThan(odd.keel - odd.min[1] + 2);
  });

  it("is made without any fuel on the plan, and fuller for what is left off", () => {
    const small = hullFor(body(), { ...SHIP, usableTons: 37.5 }, { style: "smooth" })!;
    const large = hullFor(body(), { ...SHIP, usableTons: 75 }, { style: "smooth" })!;
    expect(small.winged).toBe(false);
    expect(large.max[1]).toBeGreaterThan(small.max[1] + 0.5);
  });

  it("finds where a line meets the skin, and which way it faces there", () => {
    const h = hull(body(), { style: "boxy" });
    const roof = h.meet([-8, 2.5, 10], [0, 0, -1])!;
    expect(roof.at[2]).toBeCloseTo(2, 1);
    expect(roof.facing[2]).toBeCloseTo(1, 2);
    expect(h.meet([-8, 30, 10], [0, 0, -1])).toBeUndefined();
  });
});

describe("a ship wider than she is long", () => {
  // Fourteen squares across and eight long, as the Roam Pod is.
  const wide = () => paint(paint(emptyPlan(), 0, area(0, 0, 14, 6), "bridge"), 0, area(4, 6, 6, 2), "manoeuvre");

  it("has a blunt front rather than a beak", () => {
    for (const style of HULL_STYLES) expect(hull(wide(), { style }).max[0]).toBeLessThan(5);
  });

  it("is closed at the sides, and so is every ship in the fullest style", () => {
    for (const style of HULL_STYLES) expect(holes(hull(wide(), { style }))).toBe(0);
    for (const { design } of OUTLINED) {
      const plan = readPlan(design.floorPlan);
      if (plan !== undefined) expect([design.name, holes(hullFor(plan, manifest(design), { style: "organic" }, 0.1)!)]).toEqual([design.name, 0]);
    }
  }, 60_000);
});

describe("the nose", () => {
  it("is as long as it is asked to be, in any style, or not there at all", () => {
    for (const style of HULL_STYLES) {
      const [none, short, long] = [0, 20, 60].map((nose) => hullFor(body(), SHIP, { style, nose }, 0.2)!);
      expect(none!.nose).toBe(0);
      expect(short!.max[0]).toBeGreaterThan(none!.max[0] + 1);
      // Forty per cent more of a ship fifteen squares long, less what the roundest styles take off the tip.
      expect(Math.abs(long!.max[0] - short!.max[0] - 6)).toBeLessThan(1.5);
      expect(long!.nose).toBeCloseTo(60);
      expect(holes(long!)).toBe(0);
    }
    expect(hull(body(), { style: "boxy" }).nose).toBe(0);
    expect(hull(body(), { style: "smooth" }).nose).toBeGreaterThan(10);
  });

  it("is one nose for all the decks that reach the bow", () => {
    let plan = body();
    plan = { ...plan, decks: [...plan.decks, { ...plan.decks[0]!, name: "Lower" }] };
    for (const style of ["angular", "dart"] as const) {
      const h = hullFor(plan, SHIP, { style }, 0.3)!;
      expect(h.nose).toBeGreaterThan(5);
      const one = hullFor(body(), SHIP, { style }, 0.3)!;
      expect(h.max[0]).toBeCloseTo(one.max[0], 0);
      expect(holes(h)).toBe(0);
      // Straight up through the middle of the nose, there is skin below and above and no gap between.
      for (const share of [0.3, 0.6]) {
        const u = h.max[0] * share;
        let faces = 0;
        for (let i = 0; i < h.positions.length; i += 9) {
          const at = (k: number) => [h.positions[i + k * 3]! - u, h.positions[i + k * 3 + 1]! - h.keel - 0.013] as const;
          const [a, b, c] = [at(0), at(1), at(2)];
          const sides = [a[0] * b[1] - a[1] * b[0], b[0] * c[1] - b[1] * c[0], c[0] * a[1] - c[1] * a[0]];
          if (sides.every((x) => x > 0) || sides.every((x) => x < 0)) faces++;
        }
        expect([style, faces]).toEqual([style, 2]);
      }
    }
  });
});

describe("wings", () => {
  it("are fuel standing out past the rooms, guns at the tips and all", () => {
    expect(hull(winged()).winged).toBe(true);
    expect(hull(body()).winged).toBe(false);
  });

  it("bend up, down or not at all, and take their guns with them", () => {
    for (const style of ["angular", "smooth"] as const) {
      const up = hull(winged(), { style, wings: 40 });
      const flat = hull(winged(), { style, wings: 0 });
      const down = hull(winged(), { style, wings: -40 });
      expect(up.max[2]).toBeGreaterThan(flat.max[2] + 3);
      expect(down.min[2]).toBeLessThan(flat.min[2] - 3);
      expect(flat.liftAt(0, -7, 12)).toBeCloseTo(0);
      expect(up.liftAt(0, -7, 12)).toBeGreaterThan(3);
      expect(up.liftAt(0, -7, 12)).toBeCloseTo(-down.liftAt(0, -7, 12));
      // The rooms stay where they are.
      expect(up.liftAt(0, -7, 2.5)).toBe(0);
    }
  });

  it("are part of the hull where another deck's rooms lie over or under them", () => {
    const squares = Object.keys(winged().decks[0]!.cells).map((k) => k.split(",").map(Number) as [number, number]);
    const plan = paint(addDeck(winged()), 1, squares, "cargo");
    for (const firstDeck of [undefined, "bottom"] as const) {
      for (const wings of [undefined, 30, -30]) {
        const h = hull({ ...plan, ...(firstDeck && { firstDeck }) }, wings === undefined ? {} : { wings });
        expect(h.winged).toBe(false);
        expect(h.min[2]).toBeGreaterThan(-0.6);
      }
    }
  });

  it("bend as one where they lie one over the other", () => {
    let plan = addDeck(winged());
    for (const x of [-6, 5]) plan = paint(plan, 1, area(x, 6, 6, 5), "fuel");
    plan = paint(plan, 1, area(0, 0, 5, 15), "cargo");
    for (const style of ["angular", "smooth"] as const) {
      const h = hull(plan, { style, wings: 40 });
      expect(holes(h)).toBe(0);
      for (const v of [8, 10]) {
        const lift = h.liftAt(0, -8, v);
        expect(lift).toBeGreaterThan(0.5);
        expect(h.liftAt(1, -8, v)).toBeCloseTo(lift);
        // One skin round the pair, with nothing between them.
        const under = h.meet([-8, v, -20], [0, 0, 1])!.at[2];
        const over = h.meet([-8, v, 30], [0, 0, -1])!.at[2];
        expect(over - under).toBeGreaterThan(PITCH);
        for (let w = under + 0.2; w < over - 0.2; w += 0.2) expect(h.meet([-8, v, w], [0, 0, 1])).toBeUndefined();
      }
    }
  });

  it("come apart when they are split, and only then", () => {
    let plan = addDeck(winged());
    for (const x of [-6, 5]) plan = paint(plan, 1, area(x, 6, 6, 5), "fuel");
    plan = paint(plan, 1, area(0, 0, 5, 15), "cargo");
    const h = hull(plan, { split: true });
    expect(h.splits && hull(plan).splits).toBe(true);
    expect(holes(h)).toBe(0);
    // The first deck is the top one: its wings go up and the lower deck's down.
    expect(h.liftAt(1, -8, 10)).toBeGreaterThan(1);
    expect(h.liftAt(0, -8, 10)).toBeLessThan(-0.5);
    expect(hull(body()).splits).toBe(false);

    const { design } = CATALOGUE.find((c) => c.design.name === "Swan")!;
    const swan = (exterior: Exterior) => hullFor(readPlan(design.floorPlan)!, manifest(design), exterior, 0.05)!;
    expect(swan({})).toMatchObject({ winged: false, splits: true });
    expect(swan({ split: true })).toMatchObject({ winged: true, splits: true });
    expect(swan({ split: true }).max[2]).toBeGreaterThan(swan({}).max[2] + 1);
  });

  it("never come away from a deck they lie on, on any ship", () => {
    for (const { design } of OUTLINED) {
      const plan = readPlan(design.floorPlan);
      if (plan === undefined) continue;
      for (const wings of [undefined, 45, -45]) {
        const h = hullFor(plan, manifest(design), wings === undefined ? {} : { wings }, 0.02)!;
        const decks = new Set(h.cells.map((c) => `${c.level},${c.u},${c.v}`));
        const apart = h.cells.filter((c) => decks.has(`${c.level + 1},${c.u},${c.v}`) && Math.abs(h.liftAt(c.level, c.u, c.v) - h.liftAt(c.level + 1, c.u, c.v)) > 0.01);
        expect([design.name, wings, apart.length]).toEqual([design.name, wings, 0]);
      }
    }
  }, 60_000);
});

describe("the style", () => {
  it("comes from the hull and what the ship is for", () => {
    const styles = Object.fromEntries(CATALOGUE.map(({ design }) => [design.name, styleFor(manifest(design))]));
    expect(styles["Far Trader"]).toBe("smooth");
    expect(styles["Gremlin Strike Boat"]).toBe("angular");
    expect(styles["Lodestar Mining Ship"]).toBe("industrial");
    expect(styles["Mercenary Cruiser"]).toBe("organic");
    expect(styles["Subsidised Liner"]).toBe("boxy");
  });

  it("is kept with the plan, less anything that makes no sense", () => {
    const kept = { style: "angular", wings: 30, nose: 25, split: true, lopsided: true, hull: "#aabbcc", stripe: "#112233" } as const;
    expect(readPlan({ ...body(), exterior: kept })?.exterior).toEqual(kept);
    expect(readPlan({ ...body(), exterior: { style: "plaid", wings: 400, nose: -5, hull: "red" } })?.exterior).toEqual({ wings: 60, nose: 0 });
    expect(readPlan({ ...body(), exterior: { style: "plaid" } })).not.toHaveProperty("exterior");
  });

  it("straightens a staircase and keeps a corner", () => {
    const steps = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3], [4, 3], [4, 4], [0, 4]] as const;
    expect(straightened(steps, 0.8)).toHaveLength(3);
    expect(straightened([[0, 0], [9, 0], [9, 4], [5, 4], [5, 9], [0, 9]], 0.8)).toHaveLength(6);
  });
});

describe("every ship in the catalogue", () => {
  const laid = OUTLINED.filter(({ design }) => design.floorPlan !== undefined);
  it.each(laid.map(({ design }) => [design.name, design] as const))("%s has a hull", (_, design) => {
    const plan = readPlan(design.floorPlan)!;
    const h = hullFor(plan, manifest(design))!;
    expect(h.positions.length).toBeGreaterThan(9000);
    expect(h.positions.every(Number.isFinite)).toBe(true);
    expect(h.normals.every(Number.isFinite)).toBe(true);
  });
});
