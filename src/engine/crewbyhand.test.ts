/**
 * A crew set by hand, in place of the Crew Requirements table's. ShipSpec 4.10.6.
 */

import { describe, expect, it } from "vitest";
import { FREE_TRADER } from "../fixtures/freeTrader";
import type { Design } from "./design";
import { sheet } from "./sheet";

describe("a crew set by hand", () => {
  const table = sheet(FREE_TRADER);
  const merged: Design = {
    ...FREE_TRADER,
    crew: [{ roles: ["pilot", "astrogator"] }, { roles: ["engineer"] }, { roles: ["steward"] }, { roles: ["sensorOperator"] }],
  };

  it("leaves the table's crew alone when there is none", () => {
    expect(table.crew).toEqual(table.tableCrew);
    expect(table.problems.some((p) => p.clause === "4.10.6")).toBe(false);
  });

  it("merges jobs in one person, paid as the best paid of them", () => {
    const result = sheet(merged);
    const pilot = result.crew.find((entry) => entry.role === "pilot");
    expect(pilot).toMatchObject({ label: "Pilot/Astrogator", roles: ["pilot", "astrogator"], count: 1, salary: 6_000 });
    expect(result.crew.some((entry) => entry.role === "sensorOperator")).toBe(true);
    expect(result.crewTotal).toBe(4);
    expect(result.tableCrew).toEqual(table.crew);
  });

  it("says nothing when every job the table asks for is still covered", () => {
    expect(sheet(merged).problems.some((p) => p.clause === "4.10.6")).toBe(false);
  });

  it("notes a job covered fewer times than the table asks", () => {
    const short: Design = { ...FREE_TRADER, crew: [{ roles: ["pilot"] }, { roles: ["engineer"] }, { roles: ["steward"] }] };
    expect(sheet(short).problems.map((p) => p.message))
      .toContain("The crew set by hand has 0 astrogator where the Crew Requirements table asks for 1.");
  });

  it("counts a crew set by hand for berths and wages", () => {
    const big: Design = { ...FREE_TRADER, crew: [{ roles: ["gunner"], count: 30 }] };
    const result = sheet(big);
    expect(result.wageBill).toBe(30 * 2_000);
    expect(result.problems.some((p) => p.message.includes("awake"))).toBe(true);
  });
});
