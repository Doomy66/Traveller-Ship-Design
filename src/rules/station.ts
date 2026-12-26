/**
 * Space Stations. High Guard Update 2022, PDF pages 65-70. ShipSpec 4.16.
 *
 * A station is built as a ship is, and every rule for ships holds but where
 * the chapter says otherwise. What it says otherwise is here. What a station
 * may be fitted with is in systems.ts beside everything else, since the book
 * lets a ship carry the same things.
 */

import type { CrewInputs, CrewRole } from "./crew";
import type { SensorGrade } from "./sensors";

/** A station's only manoeuvre drive: Thrust 0, to hold its orbit. Page 65. ShipSpec 4.16.2. */
export const STATION_DRIVE = { hullFraction: 0.0025, costPerTon: 1, powerPerHullTon: 0.1 } as const;

/** Control centre sizes, page 65. ShipSpec 4.16.3. */
export const CONTROL_CENTRE_SIZES: readonly { readonly upToTons: number; readonly tons: number }[] = [
  { upToTons: 500, tons: 10 },
  { upToTons: 5_000, tons: 20 },
  { upToTons: 20_000, tons: 40 },
  { upToTons: 100_000, tons: 60 },
  { upToTons: 2_500_000, tons: 80 },
  { upToTons: Infinity, tons: 100 },
];

/** MCr per 100 tons of station or part. */
export const CONTROL_CENTRE_COST_PER_100_TONS = 0.1;

/** A command and control centre is the same room at this many times the price. */
export const COMMAND_AND_CONTROL = { costFactor: 2, tacticsDm: 1 } as const;

function controlCentreRow(hullTons: number): number {
  return CONTROL_CENTRE_SIZES.findIndex((size) => hullTons <= size.upToTons);
}

export function controlCentreTons(hullTons: number): number {
  return CONTROL_CENTRE_SIZES[controlCentreRow(hullTons)]!.tons;
}

/** One row up the table, as a ship's smaller bridge is. ShipSpec 4.6.2. */
export function smallerControlCentreTons(hullTons: number): number {
  return CONTROL_CENTRE_SIZES[Math.max(0, controlCentreRow(hullTons) - 1)]!.tons;
}

export function controlCentreCost(hullTons: number): number {
  return CONTROL_CENTRE_COST_PER_100_TONS * Math.ceil(hullTons / 100);
}

/** Page 66. A ship has one to every hundred tons. */
export const STATION_TONS_PER_FREE_AIRLOCK = 500;

/** Common areas are this share of everything lived in, residential zones included. Page 66. */
export const STATION_COMMON_AREA_FRACTION = 0.5;

/** Ships of up to this many times its own tonnage can dock outside a station. Page 68. */
export const EXTERNAL_DOCKING_FACTOR = 2;
/** Tons of docking facility to a ton of ship inside it. Page 68. */
export const DOCKING_FACILITY_FACTOR = 3;
/** Tons of shipyard to a ton of ship building in it. Page 70. */
export const SHIPYARD_FACTOR = 2;
/** A ton of smelter turns this much ore into half as much raw material in a day. Page 70. */
export const SMELTER_ORE_PER_TON = 0.2;
export const SMELTER_YIELD = 0.5;

/** Attack rolls against a station, which cannot get out of the way. Page 67. */
export const STATION_ATTACK_DM = 4;

/** A military station keeps three crews to a weapon where a commercial one keeps one. Page 66. ShipSpec 4.16.5.2. */
export const MILITARY_GUN_CREWS = 3;

const gunCrews = (i: CrewInputs): number =>
  i.armedTurrets + i.barbettes + i.screens + i.smallBays + 2 * i.mediumBays + 4 * i.largeBays;

type Count = (inputs: CrewInputs) => number;

/**
 * Where the station's own Crew Requirements table, page 66, differs from a
 * ship's. It has no pilot, astrogator or steward: the pilots here are those of
 * the small craft aboard, and an astrogator comes only with a jump drive.
 */
export const STATION_CREW: Partial<Readonly<Record<CrewRole, { readonly commercial: Count; readonly military: Count }>>> = {
  pilot: { commercial: (i) => i.smallCraft, military: (i) => i.smallCraft },
  steward: { commercial: () => 0, military: () => 0 },
  maintenance: {
    commercial: (i) => Math.floor((i.hullTons + i.craftTons) / 1_000),
    military: (i) => Math.floor((i.hullTons + i.craftTons) / 500),
  },
  gunner: {
    commercial: (i) => gunCrews(i) + Math.floor(i.spinalTons / 100),
    military: (i) => MILITARY_GUN_CREWS * gunCrews(i) + Math.floor(i.spinalTons / 100),
  },
};

export type StarportClass = "A" | "B" | "C" | "D" | "E";

/** The least a station must offer to be fit to call a starport of a class. */
export interface StarportRule {
  readonly class: StarportClass;
  readonly sensors?: SensorGrade;
  /** Tons of ships that can be docked at once, inside and out. */
  readonly docking: number;
  /** Cr, times a die. */
  readonly berthing: number;
  /** Tons of refined fuel a day. */
  readonly fuel: number;
  /** Tons of each. */
  readonly commercial: number;
  readonly residential: number;
  readonly shipyard: number;
}

/** Starports table, page 70, best first. ShipSpec 4.16.7. */
export const STARPORTS: readonly StarportRule[] = [
  { class: "A", sensors: "improved", docking: 100_000, berthing: 1_000, fuel: 2_500, commercial: 25_000, residential: 10_000, shipyard: 25_000 },
  { class: "B", sensors: "civilian", docking: 50_000, berthing: 500, fuel: 1_000, commercial: 5_000, residential: 2_500, shipyard: 10_000 },
  { class: "C", sensors: "civilian", docking: 20_000, berthing: 100, fuel: 0, commercial: 100, residential: 100, shipyard: 200 },
  { class: "D", sensors: "basic", docking: 400, berthing: 10, fuel: 0, commercial: 100, residential: 0, shipyard: 0 },
  { class: "E", docking: 0, berthing: 0, fuel: 0, commercial: 0, residential: 0, shipyard: 0 },
];
