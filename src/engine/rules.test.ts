/**
 * The rules the two fixture ships never touch.
 *
 * A standard trader exercises a narrow path: one hull shape, one armour, a
 * bridge of the ordinary size, no cockpit, no reaction drive, nothing over
 * 5,000 tons. Everything else in the engine is checked here, against the book's
 * own worked examples where it gives one.
 */

import { describe, expect, it } from "vitest";
import type { Design } from "./design";
import { refitCost } from "../rules/index";
import { sheet } from "./sheet";
import type { Sheet } from "./sheet";

/** A minimal legal ship to vary one thing at a time against. */
const BASE: Design = {
  name: "Test",
  tl: 15,
  hull: { tons: 200, configuration: "standard" },
  powerPlant: { type: "fusion12", tons: 5, weeks: 4 },
  bridge: { kind: "standard" },
};

function line(result: Sheet, label: string) {
  const found = result.lines.find((entry) => entry.label.startsWith(label));
  if (found === undefined) throw new Error(`no line starting "${label}" in: ${result.lines.map((l) => l.label).join(" | ")}`);
  return found;
}

function errors(result: Sheet): string[] {
  return result.problems.filter((problem) => problem.severity === "error").map((problem) => problem.message);
}

describe("hulls", () => {
  it("prices a configuration and then a specialised hull on top, as the book's example does", () => {
    // Page 14: a 2,000-ton light cruiser. MCr100 base, streamlined to MCr120,
    // reinforced to MCr180.
    const cruiser = sheet({
      ...BASE,
      hull: { tons: 2_000, configuration: "streamlined", specialised: ["reinforced"] },
    });
    expect(line(cruiser, "2000 tons").cost).toBe(180);
  });

  it("adds two specialised hull costs together before applying them", () => {
    // Page 14 again: reinforced and military are added, not compounded, so a
    // 6,000-ton hull at MCr300 goes to MCr300 x 1.75, not x 1.5 x 1.25.
    const capital = sheet({
      ...BASE,
      hull: { tons: 6_000, configuration: "standard", specialised: ["reinforced", "military"] },
    });
    expect(line(capital, "6000 tons").cost).toBe(525);
  });

  it("gives a big ship more Hull points per ton", () => {
    expect(sheet({ ...BASE, hull: { tons: 20_000, configuration: "standard" } }).hullPoints).toBe(8_000);
    expect(sheet({ ...BASE, hull: { tons: 30_000, configuration: "standard" } }).hullPoints).toBe(15_000);
    expect(sheet({ ...BASE, hull: { tons: 100_000, configuration: "standard" } }).hullPoints).toBe(66_666);
  });

  it("hollows out a planetoid and armours it for nothing", () => {
    const rock = sheet({ ...BASE, hull: { tons: 1_000, configuration: "planetoid" } });
    expect(line(rock, "1000 tons").cost).toBe(4);
    expect(rock.usableTons).toBe(800);
    expect(rock.hullPoints).toBe(500);
    expect(rock.armourProtection).toBe(2);
  });

  it("halves basic systems power for a hull with no grav plating", () => {
    const spun = sheet({ ...BASE, hull: { tons: 200, configuration: "standard", specialised: ["nonGravity"] } });
    expect(spun.powerRequirements[0]).toEqual({ label: "Basic Ship Systems", power: 20 });
  });

  it("refuses a military hull on a ship too small for one", () => {
    const small = sheet({ ...BASE, hull: { tons: 1_000, configuration: "standard", specialised: ["military"] } });
    expect(errors(small)).toEqual(["A military hull needs more than 5,000 tons."]);
  });
});

describe("armour", () => {
  it("costs a small hull four times the tonnage, as the book's light fighter does", () => {
    // Page 14: a 10-ton fighter with crystaliron pays 1.25% x 4, so 5% a point.
    const fighter = sheet({
      ...BASE,
      hull: { tons: 10, configuration: "standard" },
      armour: { type: "crystaliron", protection: 1 },
      bridge: { kind: "cockpit" },
    });
    expect(line(fighter, "Crystaliron").tons).toBe(0.5);
  });

  it("counts a dispersed structure's doubled armour volume", () => {
    const frame = sheet({
      ...BASE,
      hull: { tons: 1_000, configuration: "dispersedStructure" },
      armour: { type: "crystaliron", protection: 4 },
    });
    expect(line(frame, "Crystaliron").tons).toBe(100);
  });

  it("caps protection at the Tech Level, and a military hull doubles the cap", () => {
    // A TL10 shipyard, so a TL10 power plant too.
    const yard = { ...BASE, tl: 10, powerPlant: { type: "fusion8", tons: 5, weeks: 4 } } as const;

    const over = sheet({ ...yard, armour: { type: "titaniumSteel", protection: 10 } });
    expect(errors(over)).toEqual(["Titanium Steel at TL10 allows Protection 9, not 10."]);

    const warship = sheet({
      ...yard,
      hull: { tons: 6_000, configuration: "standard", specialised: ["military"] },
      armour: { type: "titaniumSteel", protection: 10 },
    });
    expect(errors(warship)).toEqual([]);
  });
});

describe("drives and fuel", () => {
  it("raises a small jump drive to its ten-ton minimum and says so", () => {
    const short = sheet({ ...BASE, hull: { tons: 100, configuration: "standard" }, jump: 1 });
    expect(line(short, "Jump 1").tons).toBe(10);
    expect(short.problems.map((problem) => problem.message)).toContain(
      "The jump drive is raised to its 10-ton minimum.",
    );
  });

  it("burns reaction fuel by thrust and by the hour", () => {
    const rocket = sheet({ ...BASE, hull: { tons: 100, configuration: "standard" }, reaction: { thrust: 4, hours: 4 } });
    expect(rocket.fuel.reaction).toBe(40);
  });

  it("feeds a chemical plant by the fortnight and everything else by the month", () => {
    expect(sheet({ ...BASE, powerPlant: { type: "chemical", tons: 5, weeks: 4 } }).fuel.powerPlant).toBe(100);
    expect(sheet({ ...BASE, powerPlant: { type: "fusion12", tons: 40, weeks: 8 } }).fuel.powerPlant).toBe(8);
  });

  it("refuses a jump on a plant that cannot make the burst", () => {
    const fission = sheet({ ...BASE, jump: 1, powerPlant: { type: "fission", tons: 20, weeks: 4 } });
    expect(errors(fission)).toContain("A Fission power plant cannot drive a jump.");
  });

  it("charges a thrust 0 drive a quarter of the power", () => {
    const station = sheet({ ...BASE, manoeuvre: 0 });
    expect(station.powerRequirements).toContainEqual({ label: "Manoeuvre Drive", power: 5 });
  });
});

describe("bridges", () => {
  it("lets a hundred-ton scout have a six-ton bridge at half the price", () => {
    // Page 20 says exactly this ship.
    const scout = sheet({ ...BASE, hull: { tons: 100, configuration: "standard" }, bridge: { kind: "smaller" } });
    expect(line(scout, "Bridge (smaller)")).toMatchObject({ tons: 6, cost: 0.25 });
  });

  it("grows past a hundred thousand tons in twenty-ton steps", () => {
    expect(line(sheet({ ...BASE, hull: { tons: 100_000, configuration: "standard" } }), "Bridge").tons).toBe(60);
    expect(line(sheet({ ...BASE, hull: { tons: 250_000, configuration: "standard" } }), "Bridge").tons).toBe(100);
  });

  it("gives a cockpit no airlock and refuses it to a larger ship", () => {
    const fighter = sheet({ ...BASE, hull: { tons: 10, configuration: "standard" }, bridge: { kind: "cockpit" } });
    expect(line(fighter, "Cockpit")).toMatchObject({ tons: 1.5, cost: 0.01 });
    expect(fighter.airlocks).toBe(0);

    const tooBig = sheet({ ...BASE, bridge: { kind: "cockpit" } });
    expect(errors(tooBig)).toContain("A cockpit is only for a hull of 50 tons or less.");
  });

  it("puts a command bridge only on a capital ship", () => {
    const flagship = sheet({
      ...BASE,
      hull: { tons: 20_000, configuration: "standard" },
      bridge: { kind: "standard", command: true },
    });
    expect(line(flagship, "Bridge, command").tons).toBe(100);
    expect(errors(sheet({ ...BASE, bridge: { kind: "standard", command: true } }))).toContain(
      "A command bridge needs more than 5,000 tons.",
    );
  });
});

describe("computers", () => {
  it("charges half again for each option and double for both", () => {
    const bis = sheet({ ...BASE, computer: { processing: 20, bis: true } });
    expect(line(bis, "Computer/20bis").cost).toBe(7.5);
    const both = sheet({ ...BASE, computer: { processing: 20, bis: true, fib: true } });
    expect(line(both, "Computer/20bisfib").cost).toBe(10);
  });

  it("refuses Jump Control the computer cannot run, and allows what /bis buys", () => {
    const short = sheet({
      ...BASE,
      jump: 2,
      computer: { processing: 5 },
      software: [{ software: "jumpControl", level: 2 }],
    });
    expect(errors(short)).toContain("Jump Control needs 10 bandwidth against Processing 5.");

    const specialised = sheet({
      ...BASE,
      jump: 2,
      computer: { processing: 5, bis: true },
      software: [{ software: "jumpControl", level: 2 }],
    });
    expect(errors(specialised)).toEqual([]);
  });

  it("includes Jump Control in a core", () => {
    const capital = sheet({
      ...BASE,
      hull: { tons: 50_000, configuration: "standard" },
      jump: 4,
      computer: { processing: 40, core: true },
      software: [{ software: "jumpControl", level: 4 }],
    });
    expect(capital.software.jumpControl).toBe(0);
    expect(errors(capital)).toEqual([]);
  });
});

describe("weapons", () => {
  it("counts a hardpoint for every hundred tons and firmpoints below that", () => {
    expect(sheet({ ...BASE, hull: { tons: 800, configuration: "standard" } }).hardpoints).toMatchObject({
      available: 8,
      firmpoints: false,
    });
    expect(sheet({ ...BASE, hull: { tons: 40, configuration: "standard" }, bridge: { kind: "cockpit" } }).hardpoints)
      .toMatchObject({ available: 2, firmpoints: true });
  });

  it("refuses more mounts than there are hardpoints", () => {
    const bristling = sheet({
      ...BASE,
      weapons: [{ kind: "turret", mount: "triple", weapons: ["pulseLaser"], quantity: 3 }],
    });
    expect(errors(bristling)).toContain("3 mounts against 2 hardpoints.");
  });

  it("prices a turret with its weapons and draws power only when it is armed", () => {
    const armed = sheet({ ...BASE, weapons: [{ kind: "turret", mount: "triple", weapons: ["beamLaser", "beamLaser"] }] });
    expect(line(armed, "Triple Turret")).toMatchObject({ tons: 1, cost: 2, power: 9 });
    const empty = sheet({ ...BASE, weapons: [{ kind: "turret", mount: "triple" }] });
    expect(line(empty, "Triple Turret").power).toBeUndefined();
  });
});

describe("crew", () => {
  it("crews a small craft with one pilot", () => {
    const launch = sheet({
      ...BASE,
      hull: { tons: 20, configuration: "standard" },
      bridge: { kind: "cockpit" },
      manoeuvre: 4,
    });
    expect(launch.crew).toEqual([{ role: "pilot", label: "Pilot", count: 1, salary: 6_000 }]);
  });

  it("reduces the reducible roles on a large ship and works officers out afterwards", () => {
    const cruiser = sheet({
      ...BASE,
      military: true,
      hull: { tons: 10_000, configuration: "standard" },
      manoeuvre: 3,
      jump: 2,
      powerPlant: { type: "fusion15", tons: 500, weeks: 8 },
      staterooms: 200,
    });
    const count = (role: string) => cruiser.crew.find((entry) => entry.role === role)?.count ?? 0;
    // Maintenance is 1 per 500 tons on a military ship, so 20, then three quarters.
    expect(count("maintenance")).toBe(15);
    // Officers are 1 per full 10 crew, counted after the reduction.
    expect(count("officer")).toBe(Math.floor((cruiser.crewTotal - count("officer")) / 10));
  });

  it("wants a steward for high passengers and a medic only once there are enough people", () => {
    const liner = sheet({
      ...BASE,
      hull: { tons: 2_000, configuration: "standard" },
      jump: 2,
      staterooms: 200,
      passengers: { high: 150, middle: 0, low: 0 },
    });
    const count = (role: string) => liner.crew.find((entry) => entry.role === role)?.count ?? 0;
    expect(count("steward")).toBe(15);
    expect(count("medic")).toBe(1);
  });
});

describe("finalising", () => {
  it("discounts a standard design and charges an architect for a new one", () => {
    const standard = sheet({ ...BASE, standardDesign: true });
    expect(standard.purchaseCost).toBe(Math.round(standard.totalCost * 0.9 * 1e6) / 1e6);
    const bespoke = sheet({ ...BASE });
    expect(bespoke.purchaseCost).toBe(Math.round(bespoke.totalCost * 1.01 * 1e6) / 1e6);
  });

  it("builds faster at a higher Tech Level", () => {
    const slow = sheet({ ...BASE, tl: 11 });
    const fast = sheet({ ...BASE, tl: 16 });
    expect(fast.constructionDays).toBe(Math.ceil(slow.constructionDays * 0.5));
  });

  it("refuses a ship whose components do not fit", () => {
    const stuffed = sheet({ ...BASE, hull: { tons: 100, configuration: "standard" }, staterooms: 30 });
    expect(errors(stuffed)[0]).toMatch(/^Components come to /);
    expect(stuffed.cargoTons).toBeLessThan(0);
  });
});

describe("the heavier weapons", () => {
  /** A capital ship to hang things off. */
  const CAPITAL: Design = {
    ...BASE,
    military: true,
    hull: { tons: 20_000, configuration: "standard" },
    powerPlant: { type: "fusion15", tons: 2_000, weeks: 4 },
  };

  it("gives a barbette five tons and a hardpoint", () => {
    const armed = sheet({ ...CAPITAL, weapons: [{ kind: "barbette", weapon: "particle" }] });
    expect(line(armed, "Particle Barbette")).toMatchObject({ tons: 5, cost: 8, power: 15 });
    expect(armed.hardpoints.used).toBe(1);
  });

  it("puts one weapon on a firmpoint, and lets only one firmpoint be a single turret", () => {
    const fighter = { ...BASE, hull: { tons: 40, configuration: "streamlined" as const }, bridge: { kind: "cockpit" as const } };
    const crowded = sheet({ ...fighter, weapons: [{ kind: "turret", mount: "fixed", weapons: ["pulseLaser", "missileRack"] }] });
    expect(errors(crowded)).toContain("A firmpoint holds one weapon, not 2.");
    const turrets = sheet({
      ...fighter,
      weapons: [
        { kind: "turret", mount: "single", weapons: ["pulseLaser"] },
        { kind: "turret", mount: "single", weapons: ["missileRack"] },
      ],
    });
    expect(errors(turrets)).toContain("Only one firmpoint may be upgraded to a single turret, not 2.");
    const legal = sheet({
      ...fighter,
      weapons: [
        { kind: "turret", mount: "single", weapons: ["pulseLaser"] },
        { kind: "turret", mount: "fixed", weapons: ["missileRack"] },
      ],
    });
    expect(errors(legal).filter((e) => /firmpoint/i.test(e))).toEqual([]);
    // A turret on a hardpoint still carries all it can.
    expect(errors(sheet({ ...BASE, weapons: [{ kind: "turret", mount: "triple", weapons: ["pulseLaser", "pulseLaser"] }] }))).toEqual([]);
  });

  it("takes three firmpoints for a barbette on a small hull, and two more tons for a missile one", () => {
    const boat = sheet({
      ...BASE,
      hull: { tons: 80, configuration: "standard" },
      weapons: [{ kind: "barbette", weapon: "missile" }],
    });
    expect(line(boat, "Missile Barbette").tons).toBe(7);
    expect(boat.hardpoints).toMatchObject({ available: 3, used: 3, firmpoints: true });
  });

  it("sizes a bay by the bay and prices it by the weapon", () => {
    const small = sheet({ ...CAPITAL, weapons: [{ kind: "bay", size: "small", weapon: "particleBeam" }] });
    expect(line(small, "Particle Beam Bay")).toMatchObject({ tons: 50, cost: 20, power: 30 });
    const large = sheet({ ...CAPITAL, weapons: [{ kind: "bay", size: "large", weapon: "particleBeam" }] });
    expect(line(large, "Particle Beam Bay")).toMatchObject({ tons: 500, cost: 60, power: 80 });
    expect(large.hardpoints.used).toBe(5);
  });

  it("scales a spinal mount by its multiple, as the book's worked example does", () => {
    // Page 36: a 15,000-ton meson spinal mount, so two multiples of 7,500,
    // consumes 2,000 Power, deals 12D and costs MCr4000.
    const meson = sheet({
      ...CAPITAL,
      hull: { tons: 40_000, configuration: "standard" },
      weapons: [{ kind: "spinal", weapon: "meson", multiple: 2 }],
    });
    expect(line(meson, "Meson Spinal Mount x2")).toMatchObject({ tons: 15_000, cost: 4_000, power: 2_000 });
    expect(meson.hardpoints.used).toBe(150);
  });

  it("shrinks a spinal mount built above its Tech Level and charges for it", () => {
    const advanced = sheet({
      ...CAPITAL,
      tl: 15,
      hull: { tons: 40_000, configuration: "standard" },
      weapons: [{ kind: "spinal", weapon: "meson", multiple: 2, levelsAboveBase: 3 }],
    });
    // Three levels above TL12: a fifth off the tonnage, three tenths on the price.
    expect(line(advanced, "Meson Spinal Mount x2")).toMatchObject({ tons: 12_000, cost: 5_200 });
  });

  it("reads a spinal mount's greatest size against what it comes to as built", () => {
    // Eleven multiples of 7,500 are 82,500 tons, over the 75,000 there may be, and 66,000 built three levels up.
    const gun = (multiple: number, levelsAboveBase?: number) =>
      errors(sheet({
        ...CAPITAL,
        tl: 15,
        hull: { tons: 500_000, configuration: "sphere" },
        weapons: [{ kind: "spinal", weapon: "meson", multiple, ...(levelsAboveBase === undefined ? {} : { levelsAboveBase }) }],
      })).filter((message) => /75,?000/.test(message));
    expect(gun(11, 3)).toEqual([]);
    expect(gun(11)).toHaveLength(1);
    expect(gun(13, 3)).toHaveLength(1);
  });

  it("refuses a spinal mount over half the ship", () => {
    const overgrown = sheet({
      ...CAPITAL,
      hull: { tons: 10_000, configuration: "standard" },
      weapons: [{ kind: "spinal", weapon: "meson", multiple: 1 }],
    });
    expect(errors(overgrown)).toContain("A spinal mount cannot exceed half the tonnage of the ship carrying it.");
  });

  it("gives a screen no hardpoint but a gunner, and a point defence battery both", () => {
    const screened = sheet({ ...CAPITAL, tl: 15, weapons: [{ kind: "screen", screen: "mesonScreen" }] });
    expect(line(screened, "Meson Screen")).toMatchObject({ tons: 10, cost: 20, power: 30 });
    expect(screened.hardpoints.used).toBe(0);

    const defended = sheet({ ...CAPITAL, weapons: [{ kind: "pointDefence", battery: "laser", type: "typeII" }] });
    expect(line(defended, "Point Defence Laser Battery Type II")).toMatchObject({ tons: 20, cost: 10 });
    expect(defended.hardpoints.used).toBe(1);
  });

  it("crews bays and spinal mounts at military rates on a civilian ship, and says so", () => {
    const civilian = sheet({
      ...CAPITAL,
      military: false,
      weapons: [{ kind: "bay", size: "large", weapon: "missile" }],
    });
    const gunners = civilian.crew.find((entry) => entry.role === "gunner")?.count ?? 0;
    // Four for a large bay, then the three-quarters reduction a 20,000-ton hull gets.
    expect(gunners).toBe(3);
    expect(civilian.problems.map((problem) => problem.message)).toContain(
      "Bay and spinal weapons require military crewing, so they are crewed at military rates.",
    );
  });

  it("buys ordnance by the ton it comes in, and keeps it out of the ship's price", () => {
    const loaded = sheet({
      ...CAPITAL,
      ordnance: [
        { missile: "standard", count: 24 },
        { torpedo: "nuclear", count: 6 },
        { canister: "sand", count: 40 },
      ],
    });
    // Twelve missiles, three torpedoes and twenty canisters to a ton.
    expect(line(loaded, "Standard Missile x24").tons).toBe(2);
    expect(line(loaded, "Nuclear Torpedo x6").tons).toBe(2);
    expect(line(loaded, "Sand Canister x40").tons).toBe(2);
    // The cost is reported apart, and no ammunition line carries one.
    expect(loaded.ordnanceCost).toBe(1);
    for (const entry of loaded.lines.filter((l) => l.section === "Ammunition")) {
      expect(entry.cost).toBeUndefined();
    }
  });

  it("discounts the power of a weapon on a firmpoint by a quarter", () => {
    const fighter = sheet({
      ...BASE,
      hull: { tons: 20, configuration: "standard" },
      bridge: { kind: "cockpit" },
      weapons: [{ kind: "turret", mount: "single", weapons: ["beamLaser"] }],
    });
    // A single turret and a beam laser want 5; three quarters of that, rounded up.
    expect(line(fighter, "Single Turret").power).toBe(4);
  });
});

describe("customising ships", () => {
  /**
   * The Gazelle-class Close Escort, page 182, is the chapter's worked example,
   * even though the book never calls it one. Two of its three drive lines fall
   * straight out of the rules and pin down the arithmetic; the third does not
   * and is discussed in ShipSpec 9.2.3.
   */
  const GAZELLE: Design = {
    ...BASE,
    tl: 14,
    hull: { tons: 400, configuration: "closeStructure" },
    armour: { type: "bondedSuperdense", protection: 3 },
    manoeuvre: {
      thrust: 5,
      sizedForTons: 420,
      customisation: { grade: "budget", traits: ["manoeuvreIncreasedSize"] },
    },
    jump: { rating: 5, customisation: { grade: "budget", traits: ["jumpEnergyInefficient"] } },
    powerPlant: {
      type: "fusion12",
      tons: 38,
      weeks: 8,
      customisation: { grade: "budget", traits: ["plantIncreasedSize"] },
    },
    bridge: { kind: "smaller" },
    // Its longest jumps are made on drop tanks, so it tanks for a jump-3 only.
    fuelForJump: 3,
  };

  const gazelle = sheet(GAZELLE);

  it("grows the drive but prices the drive it started as", () => {
    // 5% of 420 is 21 tons. Increased Size makes it 26.25, and the price stays
    // on the 21 the book charges for: 21 x MCr2, less a quarter for Budget.
    expect(line(gazelle, "Thrust 5")).toMatchObject({ tons: 26.25, cost: 31.5 });
  });

  it("keeps a plant's output on the tonnage it was reckoned from", () => {
    // 38 tons of TL12 fusion is Power 570 however much room it ends up taking,
    // and it costs 38 x MCr1 less a quarter.
    expect(line(gazelle, "Fusion (TL12), Power 570")).toMatchObject({ tons: 47.5, cost: 28.5 });
  });

  it("burns fuel for the plant it actually installed", () => {
    // 47.5 tons, so five tons of fuel a month and ten for eight weeks, on top
    // of 120 for the jump. The book prints 130.
    expect(gazelle.fuel.powerPlant).toBe(10);
    expect(gazelle.fuel.total).toBe(130);
  });

  it("makes an energy inefficient jump drive draw three tenths more", () => {
    expect(gazelle.powerRequirements).toContainEqual({
      label: "Jump Drive",
      power: 260,
      whenJumping: true,
    });
  });

  it("has nothing wrong with it", () => {
    expect(errors(gazelle)).toEqual([]);
  });
});

describe("advantages and disadvantages", () => {
  const AT_TL15: Design = { ...BASE, tl: 15 };

  it("adds alterations rather than compounding them", () => {
    // Two Size Reductions on a High Technology drive: a fifth off, not 19%.
    const twice = sheet({
      ...AT_TL15,
      manoeuvre: {
        thrust: 2,
        customisation: {
          grade: "veryAdvanced",
          traits: ["manoeuvreSizeReduction", "manoeuvreSizeReduction"],
        },
      },
    });
    // 2% of 200 is 4 tons, less a fifth is 3.2. Priced on the 4, plus a quarter.
    expect(line(twice, "Thrust 2")).toMatchObject({ tons: 3.2, cost: 10 });
  });

  it("raises the Tech Level a component needs", () => {
    const tooAdvanced = sheet({
      ...BASE,
      tl: 10,
      powerPlant: { type: "fusion8", tons: 5, weeks: 4 },
      manoeuvre: { thrust: 2, customisation: { grade: "highTechnology", traits: ["manoeuvreSizeReduction", "manoeuvreSizeReduction", "manoeuvreSizeReduction"] } },
    });
    // A Thrust 2 drive is TL10; three levels up makes it TL13.
    expect(errors(tooAdvanced)).toContain("Thrust 2 here is TL13.");
  });

  it("refuses an advantage on a grade that grants disadvantages", () => {
    const muddled = sheet({
      ...AT_TL15,
      manoeuvre: { thrust: 2, customisation: { grade: "budget", traits: ["manoeuvreEnergyEfficient"] } },
    });
    expect(errors(muddled)).toContain("Budget grants disadvantages, and Energy Efficient is an advantage.");
  });

  it("refuses a trait from the wrong category", () => {
    const wrong = sheet({
      ...AT_TL15,
      manoeuvre: { thrust: 2, customisation: { grade: "budget", traits: ["jumpIncreasedSize"] } },
    });
    expect(errors(wrong)).toContain("Increased Size is a jump trait and cannot go on a manoeuvre component.");
  });

  it("insists the grade's slots are filled exactly", () => {
    const short = sheet({
      ...AT_TL15,
      manoeuvre: { thrust: 2, customisation: { grade: "veryAdvanced", traits: ["manoeuvreSizeReduction"] } },
    });
    expect(errors(short)).toContain("Very Advanced allows 2 advantages, and 1 was taken.");

    // Increased Power is a two-slot advantage, so it fills Very Advanced alone.
    const exact = sheet({
      ...AT_TL15,
      powerPlant: {
        type: "fusion12",
        tons: 100,
        weeks: 4,
        customisation: { grade: "veryAdvanced", traits: ["increasedPower"] },
      },
    });
    expect(errors(exact)).toEqual([]);
    // 100 tons of TL12 fusion is Power 1,500, and a tenth more is 1,650.
    expect(exact.powerAvailable).toBe(1_650);
  });

  it("lets Size Reduction take a jump drive under its ten-ton floor", () => {
    const small = sheet({
      ...AT_TL15,
      hull: { tons: 100, configuration: "standard" },
      jump: { rating: 1, customisation: { grade: "advanced", traits: ["jumpSizeReduction"] } },
    });
    // 2.5% of 100 plus five is 7.5, a tenth off is 6.75, and the floor does not bite.
    expect(line(small, "Jump 1").tons).toBe(6.75);
  });

  it("prices a refit against the system going in, or the one coming out", () => {
    expect(refitCost("major", 40, 60)).toBe(90);
    expect(refitCost("major", 40)).toBe(20);
    expect(refitCost("minor", 10, 20)).toBe(22);
    expect(refitCost("minor", 10)).toBe(1);
  });
});

describe("passengers", () => {
  const LINER: Design = {
    ...BASE,
    hull: { tons: 400, configuration: "standard" },
    jump: 1,
    staterooms: 20,
    lowBerths: 10,
  };

  it("wants a steward for high passengers and reports who is aboard", () => {
    const empty = sheet(LINER);
    expect(empty.crew.find((c) => c.role === "steward")).toBeUndefined();

    const carrying = sheet({ ...LINER, passengers: { high: 5, middle: 0, low: 0 } });
    expect(carrying.crew.find((c) => c.role === "steward")?.count).toBe(1);
    expect(carrying.passengers).toEqual({ high: 5, middle: 0, low: 0 });
  });

  it("wants one steward per ten high and per hundred middle", () => {
    const busy = sheet({ ...LINER, staterooms: 60, passengers: { high: 25, middle: 150, low: 0 } });
    // Three for the high passengers, two for the middle.
    expect(busy.crew.find((c) => c.role === "steward")?.count).toBe(5);
  });

  it("says when there are not berths enough for the people aboard", () => {
    // Twenty high passengers want two stewards, so there are twenty-five aboard:
    // pilot, astrogator, engineer, two stewards and the passengers themselves.
    const crowded = sheet({ ...LINER, staterooms: 4, passengers: { high: 20, middle: 0, low: 0 } });
    expect(crowded.problems.map((p) => p.message)).toContain("4 berths for 25 people awake aboard.");
  });

  it("counts a high or luxury stateroom bought among the systems", () => {
    // A ship with one standard stateroom for its pilot and a luxury one for the
    // passenger has somewhere for both, however the second was bought.
    const yacht: Design = {
      ...BASE,
      hull: { tons: 100, configuration: "standard" },
      staterooms: 1,
      passengers: { high: 1, middle: 0, low: 0 },
      systems: [{ flat: "luxuryStateroom" }],
    };
    expect(sheet(yacht).problems.map((p) => p.message).filter((m) => m.includes("awake"))).toEqual([]);
    // Take the luxury stateroom away and there is nowhere for them.
    expect(sheet({ ...yacht, systems: [] }).problems.map((p) => p.message))
      .toContain("1 berth for 2 people awake aboard.");
  });

  it("counts barracks and cabin space by the tons they take", () => {
    const trooper = sheet({
      ...BASE,
      hull: { tons: 400, configuration: "standard" },
      staterooms: 4,
      passengers: { high: 0, middle: 20, low: 0 },
      // Twenty tons of barracks is twenty places, one to the ton.
      systems: [{ perTon: "barracks", tons: 20 }],
    });
    expect(trooper.problems.map((p) => p.message).filter((m) => m.includes("awake"))).toEqual([]);
  });

  it("does not count a brig or a medical bay as somewhere to sleep", () => {
    const wrong = sheet({
      ...BASE,
      hull: { tons: 200, configuration: "standard" },
      staterooms: 1,
      passengers: { high: 4, middle: 0, low: 0 },
      systems: [{ flat: "brig" }, { flat: "medicalBay" }],
    });
    expect(wrong.problems.map((p) => p.message).some((m) => m.includes("awake"))).toBe(true);
  });

  it("says when low passengers outnumber the berths to freeze them in", () => {
    const oversold = sheet({ ...LINER, passengers: { high: 0, middle: 0, low: 30 } });
    expect(oversold.problems.map((p) => p.message)).toContain("10 low berths for 30 low passengers.");

    // Emergency berths hold four apiece and count towards it.
    const fitted = sheet({ ...LINER, emergencyLowBerths: 5, passengers: { high: 0, middle: 0, low: 30 } });
    expect(fitted.problems.map((p) => p.message)).not.toContain("10 low berths for 30 low passengers.");
  });

  it("wants a medic once there are enough souls aboard", () => {
    const small = sheet({ ...LINER, staterooms: 60, passengers: { high: 50, middle: 0, low: 0 } });
    expect(small.crew.find((c) => c.role === "medic")).toBeUndefined();
    const large = sheet({ ...LINER, staterooms: 200, passengers: { high: 150, middle: 0, low: 0 } });
    expect(large.crew.find((c) => c.role === "medic")?.count).toBe(1);
  });
});

describe("carried craft", () => {
  const FIGHTER = { label: "Fighter", tons: 40, cost: 27.8, kind: "smallCraft", berth: "fullHangar" } as const;
  const CARRIER: Design = {
    ...BASE,
    military: true,
    hull: { tons: 2_000, configuration: "standard" },
    manoeuvre: 2,
    jump: 1,
    powerPlant: { type: "fusion12", tons: 100, weeks: 4 },
    staterooms: 40,
  };

  it("carries a squadron on one line exactly as it would that many single craft", () => {
    const squadron = sheet({ ...CARRIER, craft: [{ ...FIGHTER, quantity: 12 }] });
    const singly = sheet({ ...CARRIER, craft: Array.from({ length: 12 }, () => ({ ...FIGHTER })) });
    expect(squadron.tonsUsed).toBe(singly.tonsUsed);
    expect(squadron.totalCost).toBeCloseTo(singly.totalCost, 6);
    expect(squadron.crew).toEqual(singly.crew);
    // One hangar line and one craft line, not twelve of each.
    expect(line(squadron, "Full Hangar (40 tons) x12").tons).toBe(960);
    expect(line(squadron, "Fighter x12").cost).toBeCloseTo(333.6, 6);
    expect(squadron.lines.filter((l) => l.section === "Craft")).toHaveLength(2);
  });

  it("gives every craft in a squadron a pilot and counts every engine room", () => {
    const pilots = (result: Sheet) => result.crew.find((c) => c.role === "pilot")?.count ?? 0;
    const engineers = (result: Sheet) => result.crew.find((c) => c.role === "engineer")?.count ?? 0;
    const bare = sheet(CARRIER);
    const carrying = sheet({ ...CARRIER, craft: [{ ...FIGHTER, quantity: 12, driveAndPlantTons: 6.4 }] });
    expect(pilots(carrying)).toBe(pilots(bare) + 12);
    // Twelve engine rooms of 6.4 tons is 76.8 tons, about two engineers more.
    expect(engineers(carrying)).toBe(engineers(bare) + 2);
  });

  it("reports what a design's own engine room weighs, for a carrier to count", () => {
    const fighter = sheet({
      ...BASE,
      tl: 12,
      hull: { tons: 40, configuration: "streamlined" },
      manoeuvre: 6,
      powerPlant: { type: "fusion12", tons: 4, weeks: 4 },
      bridge: { kind: "cockpit" },
    });
    // Thrust 6 is 6% of 40 tons, and the plant is 4.
    expect(fighter.driveAndPlantTons).toBeCloseTo(6.4, 6);
  });

  it("takes the standard design discount off the craft once, with the rest of the ship", () => {
    const standard = sheet({ ...CARRIER, standardDesign: true, craft: [{ ...FIGHTER, quantity: 12 }] });
    expect(standard.purchaseCost).toBeCloseTo(standard.totalCost * 0.9, 6);
  });
});

describe("small craft", () => {
  const FIGHTER: Design = {
    ...BASE,
    tl: 12,
    hull: { tons: 40, configuration: "streamlined" },
    manoeuvre: 6,
    powerPlant: { type: "fusion12", tons: 4, weeks: 4 },
    bridge: { kind: "cockpit" },
  };
  const awake = (result: Sheet) => result.problems.map((p) => p.message).filter((m) => m.includes("awake"));

  it("does not want a stateroom for a pilot who lives aboard the carrier", () => {
    expect(awake(sheet(FIGHTER))).toEqual([]);
  });

  it("still wants one on anything with a jump drive, and on a 100-ton hull", () => {
    expect(awake(sheet({ ...FIGHTER, hull: { tons: 100, configuration: "streamlined" }, bridge: { kind: "standard" } })))
      .not.toEqual([]);
    expect(awake(sheet({ ...FIGHTER, jump: 1, bridge: { kind: "standard" } }))).not.toEqual([]);
  });
});
