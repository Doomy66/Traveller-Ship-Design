/**
 * The catalogue. Nothing in it reproduces a printed sheet, so the only promise
 * is that every design is legal: it opens with no errors.
 */

import { describe, expect, it } from "vitest";
import { sheet } from "../engine/sheet";
import { CATALOGUE, STATIONS } from "./index";

describe("the ship catalogue", () => {
  it("holds every design it was given", () => {
    expect(CATALOGUE.length).toBe(44);
  });

  it.each(CATALOGUE.map((entry) => [entry.design.name, entry] as const))("%s opens with no errors", (_, entry) => {
    const errors = sheet(entry.design).problems.filter((p) => p.severity === "error").map((p) => p.message);
    expect(errors).toEqual([]);
  });

  it("names every design differently", () => {
    const names = [...CATALOGUE, ...STATIONS].map((entry) => entry.design.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("the stations", () => {
  it("are kept apart from the ships, which is where TravellerOne finds its traffic", () => {
    expect(STATIONS.map((entry) => entry.design.name)).toEqual(["Lantern-class Waystation", "Meridian-class Highport"]);
    expect(CATALOGUE.filter((entry) => entry.design.station === true)).toEqual([]);
  });

  it.each(STATIONS.map((entry) => [entry.design.name, entry] as const))("%s opens with nothing wrong", (_, entry) => {
    const s = sheet(entry.design);
    expect(s.problems).toEqual([]);
    expect(s.cargoTons).toBeGreaterThan(0);
  });

  it("are fit for the starports they say", () => {
    expect(STATIONS.map((entry) => sheet(entry.design).station?.starport)).toEqual(["D", "C"]);
  });
});
