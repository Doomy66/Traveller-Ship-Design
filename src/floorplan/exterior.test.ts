/**
 * What is put on the hull. FloorPlanSpec 14.5.
 */

import type { BufferAttribute, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import { buildExterior } from "./exterior";
import type { Hull, Vec3 } from "./hull";
import { manifest } from "./manifest";
import type { Manifest } from "./manifest";
import type { FloorPlan, HullStyle } from "./plan";
import { readPlan } from "./plan";
import { outerDoors } from "./solid";

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** How far along a line the skin is, by its own triangles rather than the shape they were taken from. */
function depth({ positions }: Hull, from: Vec3, way: Vec3): number {
  let nearest = Infinity;
  for (let t = 0; t < positions.length; t += 9) {
    if (Math.abs(positions[t]! - from[0]) > 3 || Math.abs(positions[t + 1]! - from[1]) > 3) continue;
    const [a, b, c] = [0, 3, 6].map((k) => [positions[t + k]!, positions[t + k + 1]!, positions[t + k + 2]!]) as unknown as [Vec3, Vec3, Vec3];
    const [e, f, s] = [b, c, from].map((x) => [x[0] - a[0], x[1] - a[1], x[2] - a[2]]) as unknown as [Vec3, Vec3, Vec3];
    const h = cross(way, f);
    const size = dot(e, h);
    if (Math.abs(size) < 1e-9) continue;
    const q = cross(s, e);
    const [i, j, along] = [dot(s, h) / size, dot(way, q) / size, dot(f, q) / size];
    if (i >= 0 && j >= 0 && i + j <= 1 && along > 0) nearest = Math.min(nearest, along);
  }
  return nearest;
}

describe("the windows", () => {
  const cases = [["Swan", "smooth"], ["Gremlin Strike Boat", "smooth"], ["Gremlin Strike Boat", "angular"], ["Far Trader", "organic"]] as const;
  it.each(cases.flatMap(([name, style]) => ([1, 0.25] as const).map((detail) => [name, style, detail] as const)))("lie on the skin of the %s, %s, at detail %s", (name, style: HullStyle, detail) => {
    const { design } = CATALOGUE.find((c) => c.design.name === name)!;
    const { root, hull, dispose } = buildExterior({ ...readPlan(design.floorPlan)!, exterior: { style } }, manifest(design), detail)!;
    // Back from the plan's directions to the ship's.
    const o = hull.toPlan([0, 0, 0]);
    const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((v) => hull.toPlan(v).map((x, d) => x - o[d]!));
    const home = (p: readonly number[], from: readonly number[]) => axes.map((a) => a.reduce((sum, x, d) => sum + x * (p[d]! - from[d]!), 0)) as unknown as Vec3;
    let panes = 0;
    let sunk = 0;
    for (const what of ["Glass", "Lit windows"]) {
      const mesh = root.children.find((c) => c.name === what) as Mesh | undefined;
      if (mesh === undefined) continue;
      const { position, normal } = mesh.geometry.attributes as Record<string, BufferAttribute>;
      const middle = (list: BufferAttribute, t: number) => [0, 1, 2].map((d) => (list.getComponent(t, d) + list.getComponent(t + 1, d) + list.getComponent(t + 2, d)) / 3);
      for (let t = 0; t < position!.count; t += 3) {
        const p = home(middle(position!, t), o);
        const n = home(middle(normal!, t), [0, 0, 0]);
        // Straight in from just above the middle of the pane, the pane is met before the skin.
        const above = p.map((x, d) => x + n[d]! * 0.2) as unknown as Vec3;
        if (depth(hull as Hull, above, n.map((x) => -x) as unknown as Vec3) < 0.199) sunk += 1;
        panes += 1;
      }
    }
    dispose();
    expect(panes).toBeGreaterThan(4);
    expect(sunk / panes).toBeLessThan(0.01);
  });
});

describe("the outside doors", () => {
  const ship = (name: string) => {
    const { design } = CATALOGUE.find((c) => c.design.name === name)!;
    return { plan: readPlan(design.floorPlan)!, about: manifest(design) };
  };
  /** Triangles of door on the hull: what is in it, frame and all. */
  const leaves = (plan: FloorPlan, about: Manifest, style?: HullStyle) => {
    const { root, dispose } = buildExterior({ ...plan, exterior: style === undefined ? {} : { style } }, about, 0.2)!;
    const count = (root.children.filter((c) => c.name === "Metal") as Mesh[]).reduce((n, m) => n + m.geometry.attributes["position"]!.count / 3, 0);
    dispose();
    return count;
  };

  it.each(["Roam Pod", "Swan", "Gremlin Strike Boat", "Far Trader", "Yacht", "Safari Ship"])("are where the plan of the %s has them", (name) => {
    const { plan, about } = ship(name);
    const doors = outerDoors(plan);
    expect(doors.length).toBeGreaterThan(0);
    const all = leaves(plan, about);
    for (const door of doors) {
      const without = plan.fixtures.filter((f) => {
        if (f.kind !== "door" && f.kind !== "iris") return true;
        const [x, y] = f.edge === "w" ? [f.x, f.y + (f.length ?? 1) / 2] : [f.x + (f.length ?? 1) / 2, f.y];
        return f.deck !== door.deck || x !== door.x || y !== door.y;
      });
      // The rest of the holds' doors stay drawn, so none is guessed in its place.
      const others = outerDoors({ ...plan, fixtures: without }).filter((d) => d.room === door.room);
      if (/^(cargo|craft)/.test(door.room) && others.length === 0) continue;
      expect(leaves({ ...plan, fixtures: without }, about)).toBeLessThan(all);
    }
  });

  it("are guessed for a hold only when the plan has none", () => {
    const { plan: drawn, about } = ship("Subsidised Merchant");
    const plan = { ...drawn, fixtures: drawn.fixtures.filter((f) => f.kind !== "door" && f.kind !== "iris") };
    expect(outerDoors(plan).some((d) => d.room === "cargo")).toBe(false);
    expect(leaves(plan, about)).toBeGreaterThan(0);
  });
});
