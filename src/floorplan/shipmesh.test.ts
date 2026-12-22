/**
 * The ship as bare numbers, for a game. FloorPlanSpec 14.8.
 */

import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue/index";
import { manifest } from "./manifest";
import type { Exterior } from "./plan";
import { emptyPlan, readPlan } from "./plan";
import type { ShipPart } from "./shipmesh";
import { shipMesh } from "./shipmesh";

const design = (name: string) => CATALOGUE.find((c) => c.design.name === name)!.design;
const mesh = (name: string, exterior?: Exterior) => {
  const ship = design(name);
  const plan = readPlan(ship.floorPlan)!;
  return shipMesh(exterior === undefined ? plan : { ...plan, exterior }, manifest(ship))!;
};
const span = (part: ShipPart, axis: 0 | 1 | 2) => {
  const list = part.positions.filter((_, i) => i % 3 === axis);
  return list.reduce((far, x) => Math.max(far, x), -Infinity) - list.reduce((far, x) => Math.min(far, x), Infinity);
};
/** The middle of a part along one axis, by its corners. */
const mean = (part: ShipPart, axis: 0 | 1 | 2) => part.positions.reduce((sum, x, i) => sum + (i % 3 === axis ? x : 0), 0) / (part.positions.length / 3);

describe("a ship for a game", () => {
  it("is nothing for an empty plan", () => {
    expect(shipMesh(emptyPlan(), manifest(design("Far Trader")))).toBeUndefined();
  });

  it("comes in metres, nose along z, with every triangle facing out", () => {
    const ship = mesh("Far Trader");
    const hull = ship.plates!;
    expect(span(hull, 2)).toBeGreaterThan(25);
    expect(span(hull, 2)).toBeLessThan(60);
    expect(span(hull, 1)).toBeLessThan(span(hull, 0));
    // The drives' glow is what is furthest astern of the lights.
    const lights = ship.lights!;
    const astern = lights.positions.filter((_, i) => i % 3 === 2).reduce((far, x) => Math.min(far, x), Infinity);
    expect(astern).toBeLessThan(mean(hull, 2));
    for (const part of [hull, ship.fittings!, lights]) {
      expect(part.normals.length).toBe(part.positions.length);
      expect(part.colours.length / 4).toBe(part.positions.length / 3);
      expect(part.uvs.length / 2).toBe(part.positions.length / 3);
      expect(part.positions.every(Number.isFinite)).toBe(true);
      expect(part.indices.every((i) => i < part.positions.length / 3)).toBe(true);
      const at = (list: Float32Array, i: number) => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!] as const;
      let inwards = 0;
      for (let t = 0; t < part.indices.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at(part.positions, part.indices[t + k]!)) as unknown as [readonly number[], readonly number[], readonly number[]];
        const [e, f] = [b.map((x, d) => x - a[d]!), c.map((x, d) => x - a[d]!)];
        const face = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
        const n = [0, 1, 2].map((d) => [0, 1, 2].reduce((sum, k) => sum + at(part.normals, part.indices[t + k]!)[d]!, 0));
        if (face.reduce((sum, x, d) => sum + x * n[d]!, 0) < 0) inwards += 1;
      }
      expect(inwards).toBe(0);
    }
  });

  it("wears what its owner chose", () => {
    const flat = mesh("Gremlin Strike Boat", { wings: 0 });
    const bent = mesh("Gremlin Strike Boat", { wings: 50, style: "dart", hull: "#ff0000" });
    expect(bent.style).toBe("dart");
    expect(span(bent.plates!, 1)).toBeGreaterThan(span(flat.plates!, 1));
    const [r, g, b] = bent.plates!.colours;
    expect(r!).toBeGreaterThan(0);
    expect([g, b]).toEqual([0, 0]);
  });

  it("is light enough to show several at once", () => {
    for (const name of ["Swan", "Leviathan Merchant Cruiser"]) {
      const ship = mesh(name);
      const triangles = [ship.plates, ship.fittings, ship.lights].reduce((sum, p) => sum + (p?.indices.length ?? 0) / 3, 0);
      expect(triangles).toBeLessThan(50_000);
    }
  });
});
