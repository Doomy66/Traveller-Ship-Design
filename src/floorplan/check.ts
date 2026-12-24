/**
 * What a plan has placed, what it is missing, and what is wrong with it.
 * FloorPlanSpec sections 5, 6 and 9.
 *
 * `check` is pure, as the sheet is: same manifest, same plan, same answer.
 * The screen draws what it says and works nothing out for itself.
 */

import { regions } from "./geometry";
import type { Component, ComponentGroup, Manifest } from "./manifest";
import { SQUARES_PER_TON } from "./manifest";
import type { Fixture, FloorPlan, SquareFixture } from "./plan";
import { ACCESS_KINDS, allSquares, baseKey, cellKey, CORRIDOR, squaresUnder, tileFootprint, usable } from "./plan";
import { ACCESS_SYMBOLS, footprint, symbolById } from "./symbols";

/** The whole ship may be this far either way of two squares a ton. FP 5.3. */
export const SHIP_TOLERANCE = 0.1;

export type Status = "met" | "short" | "over" | "unplaced";

export interface Tally {
  readonly key: string;
  readonly label: string;
  readonly group: ComponentGroup;
  readonly target: number;
  readonly placed: number;
  readonly required: boolean;
  readonly status: Status;
  /** For a component of several rooms, staterooms and the like: rooms wanted and rooms drawn. FP 5.4. */
  readonly rooms?: { readonly wanted: number; readonly drawn: number };
  /** Squares placed for each of a component's several things, by number. */
  readonly instances?: Readonly<Record<number, number>>;
}

export interface Orphan {
  readonly key: string;
  readonly label: string;
  readonly squares: number;
}

export interface PlanProblem {
  readonly severity: "warning" | "note";
  readonly message: string;
  /** The FloorPlanSpec clause the rule is in. */
  readonly clause: string;
  /** The component or the deck it is about, where it is about one, so the screen can go there. */
  readonly component?: string;
  readonly deck?: number;
}

export interface Report {
  readonly tallies: readonly Tally[];
  readonly orphans: readonly Orphan[];
  readonly corridor: number;
  /** Every non-empty square, corridors and orphans included. FP 5.3. */
  readonly total: number;
  /**
   * The band the whole plan should fall in. `undrawn` is the squares of
   * optional components, fuel, left off the plan, which the target leaves out.
   */
  readonly ship: { readonly target: number; readonly low: number; readonly high: number; readonly undrawn: number };
  /** Decks with no way to the first deck. FP 6.2. */
  readonly cutOff: readonly number[];
  readonly problems: readonly PlanProblem[];
}

/** Squares, by the whole quarters in them, as they are counted. FP 4.2.4. */
export const formatSquares = (n: number): string => String(usable(n));
const squares = (n: number) => `${formatSquares(n)} ${n === 1 ? "square" : "squares"}`;

function statusOf(component: Component, placed: number): Status {
  // A 0t item needs no squares; any it is given only mark where it is. FP 3.4.1.
  if (component.target === 0) return placed === 0 ? "unplaced" : "met";
  if (placed === 0) return component.required ? "short" : "unplaced";
  if (placed < component.target) return "short";
  if (placed > component.target) return "over";
  return "met";
}

export function check(manifest: Manifest, plan: FloorPlan): Report {
  const problems: PlanProblem[] = [];
  type About = Pick<PlanProblem, "component" | "deck">;
  const warn = (message: string, clause: string, about: About = {}) => problems.push({ severity: "warning", message, clause, ...about });
  const note = (message: string, clause: string, about: About = {}) => problems.push({ severity: "note", message, clause, ...about });

  // Count every square by the component it belongs to. A 0t item's squares
  // only mark where it is, so they do not count towards the whole ship. FP 3.4.1.
  const markers = new Set(manifest.components.filter((c) => c.target === 0).map((c) => c.key));
  const placed = new Map<string, number>();
  const instances = new Map<string, Record<number, number>>();
  let corridor = 0;
  let total = 0;
  for (const square of allSquares(plan)) {
    if (!markers.has(baseKey(square.owner))) total += square.area;
    if (square.owner === CORRIDOR) {
      corridor += square.area;
      continue;
    }
    const key = baseKey(square.owner);
    placed.set(key, (placed.get(key) ?? 0) + square.area);
    const hash = square.owner.indexOf("#");
    if (hash !== -1) {
      const n = Number(square.owner.slice(hash + 1));
      const counts = instances.get(key) ?? {};
      counts[n] = (counts[n] ?? 0) + square.area;
      instances.set(key, counts);
    }
  }

  // Slivers along slanted walls are added up before what is left over is dropped. FP 4.2.4.
  for (const [key, squares] of placed) placed.set(key, usable(squares));
  for (const counts of instances.values()) for (const n of Object.keys(counts)) counts[Number(n)] = usable(counts[Number(n)]!);
  corridor = usable(corridor);
  total = usable(total);

  // Rooms drawn for each component, counted over every deck. FP 5.4.
  const roomsDrawn = new Map<string, number>();
  for (const deck of plan.decks) {
    for (const region of regions(deck)) {
      const key = baseKey(region.owner);
      roomsDrawn.set(key, (roomsDrawn.get(key) ?? 0) + 1);
    }
  }

  const known = new Set(manifest.components.map((c) => c.key));
  // Components not started are listed together, so a new plan opens on one
  // line of what is left rather than a warning for every part of the ship.
  const untouched: string[] = [];
  const tallies: Tally[] = manifest.components.map((component) => {
    const count = placed.get(component.key) ?? 0;
    const status = statusOf(component, count);
    if (status === "short" && count === 0) {
      untouched.push(component.label);
    } else if (status === "short") {
      warn(`${component.label} has ${squares(count)} of ${component.target}.`, "5.2", { component: component.key });
    } else if (status === "over") {
      warn(`${component.label} has ${squares(count)}, ${formatSquares(count - component.target)} more than its ${component.target}.`, "5.2", { component: component.key });
    }
    let rooms: Tally["rooms"];
    if (component.rooms > 1) {
      rooms = { wanted: component.rooms, drawn: count === 0 ? 0 : (roomsDrawn.get(component.key) ?? 0) };
      // Too many rooms is wrong at once; too few only once all the squares are down,
      // since until then the rest are simply not drawn yet.
      const tooMany = rooms.drawn > rooms.wanted;
      const tooFew = rooms.drawn < rooms.wanted && count >= component.target;
      if (tooMany || tooFew) {
        const what = component.key === "staterooms" ? `${rooms.wanted} staterooms are` : `${component.label} is ${rooms.wanted} rooms,`;
        warn(`${what} drawn as ${rooms.drawn} ${rooms.drawn === 1 ? "room" : "rooms"}.`, "5.4", { component: component.key });
      }
    }
    const its = instances.get(component.key);
    return {
      key: component.key,
      label: component.label,
      group: component.group,
      target: component.target,
      placed: count,
      required: component.required,
      status,
      ...(rooms === undefined ? {} : { rooms }),
      ...(its === undefined ? {} : { instances: its }),
    };
  });

  if (untouched.length > 0) {
    problems.unshift({
      severity: "warning",
      message: `Not placed yet: ${untouched.join(", ")}.`,
      clause: "5.2",
    });
  }

  // Squares whose component the design no longer has. FP 5.5 and 9.2.
  const orphans: Orphan[] = [];
  for (const [key, count] of placed) {
    if (known.has(key)) continue;
    const label = plan.remembered[key]?.label ?? key;
    orphans.push({ key, label, squares: count });
    warn(`${squares(count)} belong to ${label}, which the design no longer has.`, "9.2", { component: key });
  }

  // Components whose tonnage moved since the plan was saved. FP 9.3.
  for (const component of manifest.components) {
    const was = plan.remembered[component.key];
    if (was !== undefined && was.tons !== component.tons) {
      note(`${component.label} was ${was.tons} tons when the plan was drawn and is ${component.tons} now.`, "9.3", { component: component.key });
    }
  }

  // The whole ship, ten per cent either way, less any fuel not drawn, since
  // the plan may leave it off. FP 5.3.
  const undrawn = manifest.components
    .filter((c) => !c.required)
    .reduce((sum, c) => sum + Math.max(0, c.target - (placed.get(c.key) ?? 0)), 0);
  // Armour and the like are part of the hull but not of the plan. FP 3.4.
  const target = (manifest.usableTons - manifest.offPlanTons) * SQUARES_PER_TON - undrawn;
  const low = Math.ceil(target * (1 - SHIP_TOLERANCE));
  const high = Math.floor(target * (1 + SHIP_TOLERANCE));
  // Only once every required component is started: until then the total is
  // short because the plan is unfinished, which the list above already says.
  if (total > 0 && untouched.length === 0 && (total < low || total > high)) {
    const without = undrawn > 0 ? ` with ${squares(undrawn)} of fuel not drawn` : "";
    const off = manifest.offPlanTons > 0 ? `, less ${Math.round(manifest.offPlanTons * 100) / 100} tons of armour and hull options,` : "";
    warn(`The plan covers ${squares(total)}, outside the ${low} to ${high} a ${manifest.usableTons}-ton ship${off} allows${without}.`, "5.3");
  }

  // Every deck joined to the first, through lifts, hatches and stairs that line up. FP 6.1, 6.2.
  const cutOff = unreachableDecks(plan);
  for (const deck of cutOff) {
    warn(`${plan.decks[deck]?.name ?? `Deck ${deck + 1}`} has no lift, hatch or stairs to the rest of the ship.`, "6.2", { deck });
  }

  return {
    tallies,
    orphans,
    corridor,
    total,
    ship: { target, low, high, undrawn },
    cutOff,
    problems,
  };
}

/** Library pieces in the access section that do not join decks. */
const NOT_BETWEEN_DECKS: ReadonlySet<string> = new Set(["airlock"]);

/**
 * Whether a fixture joins decks: a lift, hatch or stairs placed with those
 * tools, or a piece from the library's access section, the elevators,
 * stairwells and hatches, but not the airlock. FP 6.1.
 */
export function joinsDecks(fixture: Fixture): fixture is SquareFixture {
  if ("edge" in fixture) return false;
  if ((ACCESS_KINDS as readonly string[]).includes(fixture.kind)) return true;
  const symbol = symbolById(fixture.symbol);
  return fixture.kind === "symbol" && symbol?.category === "access" && !NOT_BETWEEN_DECKS.has(symbol.id);
}

/** The cells a fixture that joins decks covers, by its footprint as turned. */
export function accessCells(fixture: SquareFixture): string[] {
  const symbol = symbolById(fixture.symbol ?? (fixture.kind === "symbol" ? undefined : ACCESS_SYMBOLS[fixture.kind]));
  const [w, h] = symbol === undefined ? [1, 1] : footprint(symbol, fixture.rotation);
  return squaresUnder(fixture.x, fixture.y, w, h).map(([x, y]) => cellKey(x, y));
}

/** Geomorph tiles whose names say they carry a way between decks. FP 12.2.1. */
const ACCESS_TILE = /(^|-)(lifts?|stairs|elevator|vertical-access|hatch(es)?|ladders?)(-|$)/;

/**
 * Decks that cannot be reached from the first. Two decks are joined where
 * each has a lift, hatch, stairs or elevator and the two overlap on the
 * shared grid (FP 4.3.1), so a pair of elevators joins decks as a lift does.
 * A geomorph tile counts as one over its whole footprint when its name says
 * it has a lift, stairs, an elevator, a hatch or vertical access. An empty
 * deck is not counted as cut off; there is nothing on it to reach.
 */
export function unreachableDecks(plan: FloorPlan): number[] {
  if (plan.decks.length < 2) return [];
  const shafts = new Map<string, Set<number>>();
  const join = (deck: number, cells: readonly string[]) => {
    for (const at of cells) {
      const decks = shafts.get(at) ?? new Set<number>();
      decks.add(deck);
      shafts.set(at, decks);
    }
  };
  for (const fixture of plan.fixtures) if (joinsDecks(fixture)) join(fixture.deck, accessCells(fixture));
  for (const tile of plan.tiles) {
    if (!ACCESS_TILE.test(tile.tile)) continue;
    const [w, h] = tileFootprint(tile);
    join(tile.deck, squaresUnder(tile.x, tile.y, w, h).map(([x, y]) => cellKey(x, y)));
  }
  const reached = new Set<number>([0]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const decks of shafts.values()) {
      if (decks.size < 2) continue;
      const touches = [...decks].some((d) => reached.has(d));
      if (!touches) continue;
      for (const d of decks) {
        if (!reached.has(d)) {
          reached.add(d);
          grew = true;
        }
      }
    }
  }
  return plan.decks
    .map((deck, at) => ({ deck, at }))
    .filter(({ deck, at }) => !reached.has(at) && Object.keys(deck.cells).length > 0)
    .map(({ at }) => at);
}
