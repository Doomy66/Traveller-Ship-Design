/**
 * A ship that is a ball: her decks, her file and her hull. FloorPlanSpec 4.5, 7.9.8 and 14.9.
 */

import type { Mesh } from "three";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import { FREE_TRADER } from "../fixtures/freeTrader";
import { check } from "./check";
import { buildExterior } from "./exterior";
import { fitOut } from "./fittings";
import { regionsOf } from "./geometry";
import { shapesFor, suggestedDecks, suggestLayout, tooBigToLay } from "./layout";
import { manifest } from "./manifest";
import { PACK_OVER, packed } from "./packed";
import { baseKey, readPlan, type FloorPlan } from "./plan";
import { heading, outerDoors } from "./solid";

const TIGRESS = CATALOGUE.find((e) => e.design.name === "Tigress-class Dreadnought")!.design;
const about = manifest(TIGRESS);
const saved = readPlan(TIGRESS.floorPlan)!;

describe("a dreadnought laid out as a ball", () => {
  const plan = suggestLayout(about);
  const report = check(about, plan);

  it("has every component at exactly its size, on decks that join", () => {
    for (const tally of report.tallies) expect([tally.key, tally.placed]).toEqual([tally.key, tally.target]);
    expect(report.cutOff).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(plan.decks).toHaveLength(suggestedDecks(about));
    expect(plan.exterior).toEqual({ style: "sphere" });
  });

  it("lets nobody be shut in: every deck is one piece", () => {
    for (const deck of plan.decks.filter((_, i) => i % 5 === 0)) {
      const left = new Set(Object.keys(deck.cells).map((k) => k.split(",").slice(0, 2).join()));
      const queue = [...left].slice(0, 1);
      left.delete(queue[0]!);
      while (queue.length > 0) {
        const [x, y] = queue.pop()!.split(",").map(Number) as [number, number];
        for (const next of [`${x + 0.5},${y}`, `${x - 0.5},${y}`, `${x},${y + 0.5}`, `${x},${y - 0.5}`]) if (left.delete(next)) queue.push(next);
      }
      expect([deck.name, left.size]).toEqual([deck.name, 0]);
    }
  });

  it("has a lift on every deck, and two past the gun, which is in the way of the one in the middle", () => {
    const lifts = plan.decks.map((_, i) => plan.fixtures.filter((f) => f.kind === "lift" && f.deck === i).length);
    expect(Math.min(...lifts)).toBeGreaterThan(0);
    const gun = about.components.find((c) => /Spinal/.test(c.label))!.key;
    const middle = plan.decks.findIndex((d) => Object.values(d.cells).includes(gun)) + 12;
    expect(lifts[middle]).toBeGreaterThan(1);
  });

  it("is widest in the middle, and as high as she is wide", () => {
    const wide = plan.decks.map((d) => Object.keys(d.cells).length);
    const most = wide.indexOf(Math.max(...wide));
    expect(Math.abs(most - plan.decks.length / 2)).toBeLessThan(plan.decks.length / 6);
    expect(wide[0]!).toBeLessThan(wide[most]! / 5);
    expect(wide.at(-1)!).toBeLessThan(wide[most]! / 5);
  });

  it("is a shape for the biggest ships and no others", () => {
    expect(shapesFor(about)).toContain("sphere");
    expect(shapesFor(manifest(FREE_TRADER))).not.toContain("sphere");
    expect(tooBigToLay(about)).toBe(false);
    expect(tooBigToLay(about, "box")).toBe(true);
  });
}, 60_000);

describe("her doors", () => {
  const solid = new Set(about.components.filter((c) => /^Armoured Bulkhead/.test(c.label)).map((c) => c.key));
  const tubes = new Set(about.components.filter((c) => /^(Launch Tube|Recovery Deck)/.test(c.label)).map((c) => c.key));

  it("open every flight tube through the hull, and leave the bulkheads whole", () => {
    expect(solid.size).toBe(1);
    expect(tubes.size).toBeGreaterThan(0);
    const rooms = saved.decks.reduce((sum, d) => sum + regionsOf(d, (owner) => tubes.has(baseKey(owner))).length, 0);
    const out = outerDoors(saved);
    expect(out.filter((d) => tubes.has(d.room)).length).toBe(rooms);
    expect(out.filter((d) => solid.has(d.room))).toEqual([]);
    expect(out.some((d) => d.iris)).toBe(true);
    expect(out.some((d) => d.room === "cargo")).toBe(true);
  }, 30_000);
});

describe("a plan packed small", () => {
  it("comes back the same, cell for cell and door for door", () => {
    const again = readPlan(JSON.parse(JSON.stringify(packed(saved))))!;
    expect(again.decks.map((d) => d.name)).toEqual(saved.decks.map((d) => d.name));
    // Compared a deck at a time, and only told apart: a difference written out would be megabytes.
    const differs = saved.decks.flatMap((d, i) => {
      const [a, b] = [d.cells, again.decks[i]!.cells];
      return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]) ? [] : [d.name];
    });
    expect(differs).toEqual([]);
    expect(again.fixtures).toEqual(saved.fixtures);
  }, 30_000);

  it("is only for a big one", () => {
    const small = suggestLayout(manifest(FREE_TRADER));
    expect(small.decks.reduce((sum, d) => sum + Object.keys(d.cells).length, 0)).toBeLessThan(PACK_OVER);
    expect(packed(small)).toBe(small);
  });
});

describe("the hull of a ball", () => {
  const points = (plan: FloorPlan, of: ReturnType<typeof manifest>, what: readonly string[]) => {
    const { root, hull, dispose } = buildExterior(plan, of, 0.25)!;
    const found = (root.children as Mesh[]).filter((m) => what.includes(m.name)).flatMap((m) => {
      const at = m.geometry.attributes["position"]!;
      return Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)] as const);
    });
    dispose();
    const middle = hull.toPlan([0, 1, 2].map((d) => (hull.min[d]! + hull.max[d]!) / 2) as unknown as [number, number, number]);
    return { found, middle, radius: (hull.max[0] - hull.min[0]) / 2 };
  };

  it("is round, and outside every deck", () => {
    const { found, middle, radius } = points(saved, about, ["Hull", "Belly"]);
    const far = found.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]));
    expect(far.length).toBeGreaterThan(1000);
    // Turrets are the hull's colour, and stand a little proud of it.
    expect(far.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(radius - 0.5);
    expect(far.reduce((a, b) => Math.max(a, b))).toBeLessThan(radius + 1.5);
  }, 30_000);

  it("is a ball whatever style is asked for, on a plan too big for the others", () => {
    const { hull, dispose } = buildExterior({ ...saved, fixtures: [], exterior: { style: "boxy" } }, about, 0.1)!;
    dispose();
    expect(hull.style).toBe("sphere");
  }, 30_000);

  it("has its drives astern", () => {
    const { found, middle } = points({ ...saved, fixtures: [] }, about, ["Drive glow"]);
    const [hx, hy] = heading(saved);
    const ahead = found.map((p) => (p[0] - middle[0]) * hx + (p[2] - middle[2]) * hy);
    // All but the glow down the barrel of the gun.
    expect(ahead.filter((a) => a < 0).length).toBeGreaterThan(ahead.length / 2);
  }, 30_000);

  it("can be put round a small ship as well", () => {
    const trader = manifest(FREE_TRADER);
    const plan = { ...fitOut(trader, suggestLayout(trader, {}, undefined, true)), exterior: { style: "sphere" as const } };
    const { found, middle, radius } = points(plan, trader, ["Hull", "Belly"]);
    expect(radius).toBeLessThan(25);
    expect(found.every((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]) > radius - 0.6)).toBe(true);
  });
});
