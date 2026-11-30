/**
 * Marines and ship's troops: carried, not crew. ShipSpec 4.10.5.
 */

import { describe, expect, it } from "vitest";
import { DESTROYER_ESCORT } from "../fixtures/destroyerEscort";
import { FREE_TRADER } from "../fixtures/freeTrader";
import type { Design } from "./design";
import { sheet } from "./sheet";

const messages = (design: Design) => sheet(design).problems.map((p) => p.message);

describe("marines", () => {
  // Two tons of barracks for two marines: the trader's staterooms are full.
  const trooper: Design = {
    ...FREE_TRADER,
    marines: 2,
    systems: [...(FREE_TRADER.systems ?? []), { perTon: "barracks", tons: 2 }],
  };

  it("carries them without adding to the crew or its wages", () => {
    const plain = sheet({ ...FREE_TRADER, systems: trooper.systems });
    const carried = sheet(trooper);
    expect(carried.marines).toBe(2);
    expect(carried.crew).toEqual(plain.crew);
    expect(carried.wageBill).toBe(plain.wageBill);
  });

  it("wants a berth for each of them", () => {
    expect(messages(trooper).some((m) => m.includes("awake"))).toBe(false);
    expect(messages({ ...trooper, marines: 3 }).some((m) => m.includes("awake"))).toBe(true);
  });

  it("counts them for a commercial ship's medics, as passengers, and not for officers", () => {
    const big: Design = { ...trooper, marines: 120, systems: [...(FREE_TRADER.systems ?? []), { perTon: "barracks", tons: 120 }] };
    const count = (role: string) => sheet(big).crew.find((entry) => entry.role === role)?.count ?? 0;
    expect(count("medic")).toBe(1);
    expect(count("officer")).toBe(0);
  });

  it("checks an armoury against the crew and the marines", () => {
    // The Destroyer Escort's two armouries serve its own crew.
    expect(messages(DESTROYER_ESCORT).some((m) => m.includes("armoury"))).toBe(false);
    const crew = sheet(DESTROYER_ESCORT).crewTotal;
    const marines = 10;
    const boarded: Design = { ...DESTROYER_ESCORT, marines };
    const needed = Math.ceil(crew / 25 + marines / 5);
    expect(needed).toBeGreaterThan(2);
    expect(messages(boarded)).toContain(`2 tons of armoury for ${crew} crew and ${marines} marines, which want ${needed}.`);
  });

  it("notes marines carried with no armoury", () => {
    expect(messages(trooper)).toContain("2 marines and no armoury: 1 ton would hold the crew's and marines' arms.");
  });
});
