/**
 * Space stations. ShipSpec 4.16. The figures are the chapter's own, High Guard
 * Update 2022, PDF pages 65-70.
 */

import { describe, expect, it } from "vitest";
import { controlCentreCost, controlCentreTons } from "../rules/index";
import { parse, serialise } from "../io/save";
import { manifest } from "../floorplan/manifest";
import { suggestLayout, suggestedDecks, tooBigToLay } from "../floorplan/layout";
import { STATIONS } from "../catalogue/index";
import type { Design, SystemChoice } from "./design";
import { sheet } from "./sheet";

const station = (over: Partial<Design> = {}): Design => ({
  name: "Test Station",
  tl: 12,
  station: true,
  hull: { tons: 10_000, configuration: "dispersedStructure" },
  manoeuvre: 0,
  powerPlant: { type: "fusion12", tons: 400, weeks: 4 },
  bridge: { kind: "standard" },
  sensors: "basic",
  ...over,
});
const line = (design: Design, key: string) => sheet(design).lines.find((l) => l.key === key);
const errors = (design: Design) => sheet(design).problems.filter((p) => p.severity === "error").map((p) => p.message);
const crew = (design: Design, label: string) => sheet(design).crew.find((c) => c.label === label)?.count ?? 0;
const withSystems = (...systems: SystemChoice[]) => station({ systems });

describe("a space station", () => {
  it("is never streamlined, and has no cockpit", () => {
    expect(errors(station())).toEqual([]);
    expect(errors(station({ hull: { tons: 10_000, configuration: "streamlined" } }))).toContain("A space station cannot be streamlined.");
    expect(errors(station({ hull: { tons: 40, configuration: "standard" }, powerPlant: { type: "fusion12", tons: 2, weeks: 4 }, bridge: { kind: "cockpit" } })))
      .toContain("A space station has a control centre, not a cockpit.");
  });

  it("may have a non-gravity hull of any size, where a ship may not", () => {
    const hull = { tons: 2_000_000, configuration: "dispersedStructure", specialised: ["nonGravity"] } as const;
    const big = station({ hull, powerPlant: { type: "fusion12", tons: 80_000, weeks: 4 } });
    expect(errors(big)).toEqual([]);
    expect(errors({ ...big, station: undefined } as unknown as Design).length).toBeGreaterThan(0);
  });

  it("holds its orbit with a drive of a quarter of a per cent at MCr1 a ton", () => {
    expect(line(station(), "manoeuvre")).toMatchObject({ tons: 25, cost: 25, power: 1_000 });
    expect(sheet(station({ manoeuvre: undefined } as unknown as Partial<Design>)).problems.map((p) => p.clause)).toContain("4.16.2");
    expect(sheet(station({ manoeuvre: 2 })).problems.map((p) => p.message)).toContain("A space station takes a drive of Thrust 0, not 2.");
  });

  it("has a control centre sized by the table", () => {
    expect([500, 501, 5_000, 5_001, 20_000, 20_001, 100_000, 100_001, 2_500_000, 2_500_001].map(controlCentreTons)).toEqual([10, 20, 20, 40, 40, 60, 60, 80, 80, 100]);
    expect(controlCentreCost(10_001)).toBeCloseTo(10.1);
    expect(line(station(), "bridge")).toMatchObject({ section: "Control Centre", tons: 40, cost: 10 });
    expect(line(station({ bridge: { kind: "standard", command: true } }), "bridge")).toMatchObject({ label: "Command and Control Centre", tons: 40, cost: 20 });
  });

  it("has an airlock to five hundred tons", () => {
    expect(sheet(station()).airlocks).toBe(20);
  });

  it("has no pilot, astrogator or steward, and hands for what it is fitted with", () => {
    const s = withSystems({ perTon: "shipyard", tons: 200 }, { perTon: "fuelRefinery7", tons: 51 }, { perTon: "dockingFacility", tons: 300 });
    expect([crew(s, "Pilot"), crew(s, "Astrogator"), crew({ ...s, passengers: { high: 20 } } as Design, "Steward")]).toEqual([0, 0, 0]);
    // 20 for the yard, 2 for the refinery, 3 for the docks.
    expect(crew(s, "General Crew")).toBe(25);
  });

  it("keeps three crews to a weapon if it is military", () => {
    const small = { hull: { tons: 5_000, configuration: "dispersedStructure" }, weapons: [{ kind: "turret", mount: "single", weapons: ["beamLaser"], quantity: 10 }] } as Partial<Design>;
    expect(crew(station(small), "Gunner")).toBe(10);
    expect(crew(station({ ...small, military: true }), "Gunner")).toBe(30);
  });

  it("counts the small craft aboard towards its maintenance", () => {
    const craft = [{ label: "Cutter", tons: 500, cost: 1, kind: "smallCraft", berth: "none", quantity: 2 }] as unknown as Design["craft"];
    const at = { hull: { tons: 4_000, configuration: "dispersedStructure" } } as Partial<Design>;
    expect([crew(station(at), "Maintenance"), crew(station({ ...at, craft } as Partial<Design>), "Maintenance")]).toEqual([4, 5]);
  });

  it("prices and powers what it is fitted with by the tables", () => {
    const of = (choice: SystemChoice) => {
      const l = sheet(withSystems(choice)).lines.find((x) => x.key.startsWith("system"))!;
      return [l.tons, l.cost, l.power ?? 0];
    };
    expect(of({ perTon: "residentialLow", tons: 101 })).toEqual([101, 5.05, 2]);
    expect(of({ perTon: "residentialLuxury", tons: 100 })).toEqual([100, 75, 5]);
    expect(of({ perTon: "commercialZone", tons: 400 })).toEqual([400, 80, 2]);
    expect(of({ perTon: "dockingFacility", tons: 300 })).toEqual([300, 75, 0]);
    expect(of({ perTon: "fuelRefinery10", tons: 10 })).toEqual([10, 10, 10]);
    expect(of({ perTon: "mineralRefinery7", tons: 10 })).toEqual([10, 5, 50]);
    expect(of({ perTon: "manufacturingAdvanced", tons: 100 })).toEqual([100, 40, 200]);
    expect(of({ perTon: "jumpShipyard", tons: 100 })).toEqual([100, 75, 100]);
    expect(of({ flat: "commsRelay12" })).toEqual([250, 100, 0]);
  });

  it("says what it docks, builds, houses and makes in a day", () => {
    const s = sheet(withSystems(
      { perTon: "dockingFacility", tons: 600 }, { perTon: "jumpShipyard", tons: 400 }, { perTon: "residentialMedium", tons: 100 },
      { perTon: "fuelRefinery7", tons: 10 }, { perTon: "smelter", tons: 10 }, { perTon: "manufacturingAdvanced", tons: 50 },
    )).station!;
    expect(s.docking).toEqual({ outside: 20_000, inside: 200 });
    expect(s.shipyard).toEqual({ tons: 200, jump: 3 });
    expect(s.residents).toBe(25);
    expect(s.output).toEqual([{ label: "Refined fuel", tons: 100 }, { label: "Raw materials", tons: 1 }, { label: "Advanced goods", tons: 2 }]);
  });

  it("wants half of all that is lived in as common areas", () => {
    const messages = (commonAreaTons: number) =>
      sheet(station({ staterooms: 10, commonAreaTons, systems: [{ perTon: "residentialHigh", tons: 60 }] })).problems.filter((p) => p.clause === "6.4").length;
    expect([messages(49), messages(50)]).toEqual([1, 0]);
  });

  it("is fit for the starport its facilities reach", () => {
    const port = (tons: number, sensors: Design["sensors"], ...systems: SystemChoice[]) =>
      sheet(station({ hull: { tons, configuration: "dispersedStructure" }, sensors, systems })).station!;
    expect(port(10_000, "basic").starport).toBe("E");
    expect(port(200, "basic", { perTon: "commercialZone", tons: 100 }).starport).toBe("D");
    const a = [{ perTon: "commercialZone", tons: 25_000 }, { perTon: "residentialLow", tons: 10_000 }, { perTon: "shipyard", tons: 25_000 }] as SystemChoice[];
    expect(port(100_000, "improved", ...a, { perTon: "fuelRefinery7", tons: 250 })).toMatchObject({ starport: "A", berthing: 1_000 });
    expect(port(100_000, "civilian", ...a, { perTon: "fuelRefinery7", tons: 240 })).toMatchObject({
      starport: "B", next: { class: "A", wants: ["improved sensors", "100 more tons of refined fuel a day"] },
    });
  });

  it("saves and opens as a station", () => {
    expect(parse(serialise(station()))?.station).toBe(true);
  });
});

describe("a ship", () => {
  const ship = (over: Partial<Design> = {}): Design => ({ ...station(over), station: undefined } as unknown as Design);

  it("has none of a station's figures", () => {
    expect(sheet(ship()).station).toBeUndefined();
    expect(line(ship(), "bridge")?.section).toBe("Bridge");
  });

  it("may be fitted as a station is, with a note that the Referee has to agree", () => {
    const s = ship({ systems: [{ perTon: "smelter", tons: 10 }] });
    expect(sheet(s).problems.filter((p) => p.clause === "4.16.6").map((p) => p.severity)).toEqual(["note"]);
    expect(sheet(ship()).problems.map((p) => p.clause)).not.toContain("4.16.6");
  });
});

describe("a station's suggested layout", () => {
  it.each(STATIONS.map((entry) => [entry.design.name, entry.design] as const))("%s has decks much of a size", (_, design) => {
    const about = manifest(design);
    const plan = suggestLayout(about);
    expect(plan.decks).toHaveLength(suggestedDecks(about));
    const sizes = plan.decks.map((deck) => Object.keys(deck.cells).length).slice(1);
    expect(Math.min(...sizes)).toBeGreaterThan(Math.max(...sizes) * 0.6);
  }, 20_000);

  it("is not tried on one too big to draw", () => {
    const at = (tons: number) => tooBigToLay(manifest(station({ hull: { tons, configuration: "dispersedStructure" } })));
    expect([at(100_000), at(1_000_000)]).toEqual([false, true]);
  });
});
