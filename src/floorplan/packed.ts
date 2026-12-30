/**
 * How a big plan is written down. FloorPlanSpec 4.5.
 *
 * A cell to a line is easy to read and to mend, and a ship of a few thousand
 * tons is some hundreds of kilobytes of it. A dreadnought would be over a
 * hundred megabytes, so past a certain size a deck is written as runs instead,
 * along its rows from the top left: so many of one thing, or so many the same
 * as in the row above.
 */

import type { Cell, Deck, Fixture, FloorPlan, Half, Owner } from "./plan";
import { CELL, HALVES, cellKey, parseCell } from "./plan";

/** Cells on all the decks together before a plan is packed. */
export const PACK_OVER = 200_000;

/** A deck as it is written. The rows are separated by commas, and each is runs: a number, in base 36, and what of. */
interface PackedDeck {
  readonly name: string;
  /** The top left corner of the first cell of the first row. */
  readonly at: readonly [number, number];
  readonly rows: string;
}

/** What is in a cell is a letter or several, counted A to Z, AA and on. */
function letters(n: number): string {
  let out = "";
  for (let left = n + 1; left > 0; left = Math.floor((left - 1) / 26)) out = String.fromCharCode(65 + ((left - 1) % 26)) + out;
  return out;
}

const fixtureText = (f: Fixture): string =>
  "edge" in f
    ? [f.kind, f.deck, f.x, f.y, f.edge, ...(f.length === undefined ? [] : [f.length])].join(" ")
    : [f.kind, f.deck, f.x, f.y, f.rotation, f.flip === true ? "flip" : "-", ...(f.symbol === undefined ? [] : [f.symbol])].join(" ");

function readFixture(text: string): Record<string, unknown> {
  const [kind, deck, x, y, how, ...rest] = text.split(" ");
  const base = { kind, deck: Number(deck), x: Number(x), y: Number(y) };
  if (how !== undefined && /^\d+$/.test(how)) return { ...base, rotation: Number(how), ...(rest[0] === "flip" ? { flip: true } : {}), ...(rest[1] === undefined ? {} : { symbol: rest[1] }) };
  return { ...base, edge: how, ...(rest[0] === undefined ? {} : { length: Number(rest[0]) }) };
}

/** A plan as it is to be saved: as it is, or packed if it is a big one. Whatever is not a plan is left alone. */
export function packed(plan: unknown): unknown {
  const it = plan as Partial<FloorPlan> | undefined | null;
  if (typeof it !== "object" || it === null || !Array.isArray(it.decks) || it.decks.some((d: Partial<Deck> | null) => typeof d?.cells !== "object" || d.cells === null)) return plan;
  const whole = it as FloorPlan;
  let count = 0;
  for (const d of whole.decks) for (const _ in d.cells) count += 1;
  if (count <= PACK_OVER) return plan;

  // What can be in a cell: one owner's, or one owner's each side of a slanted wall.
  const things = new Map<string, number>();
  const thing = (name: string): number => {
    let n = things.get(name);
    if (n === undefined) things.set(name, (n = things.size + 1));
    return n;
  };
  const grids = whole.decks.map(({ cells }) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const found: [Cell, Owner][] = [];
    for (const key in cells) {
      const cell = parseCell(key);
      found.push([cell, cells[key]!]);
      [x0, y0, x1, y1] = [Math.min(x0, cell[0]), Math.min(y0, cell[1]), Math.max(x1, cell[0]), Math.max(y1, cell[1])];
    }
    const [wide, high] = found.length === 0 ? [0, 0] : [(x1 - x0) / CELL + 1, (y1 - y0) / CELL + 1];
    const grid = new Int32Array(wide * high);
    const cut = new Map<number, string>();
    for (const [[x, y, half], owner] of found) {
      const at = ((y - y0) / CELL) * wide + (x - x0) / CELL;
      if (half === undefined) grid[at] = thing(owner);
      else cut.set(at, [...(cut.has(at) ? [cut.get(at)!] : []), `${half}|${owner}`].sort().join("|"));
    }
    for (const [at, name] of cut) grid[at] = thing(`|${name}`);
    return { grid, wide, high, x0: found.length === 0 ? 0 : x0, y0: found.length === 0 ? 0 : y0 };
  });
  // The commonest have the shortest names.
  const often = new Float64Array(things.size + 1);
  for (const { grid, wide } of grids) grid.forEach((n, i) => (often[n]! += n !== 0 && (i % wide === 0 || grid[i - 1] !== n) ? 1 : 0));
  const order = [...things.values()].sort((a, b) => often[b]! - often[a]!);
  const named = new Map(order.map((n, i) => [n, letters(i)]));
  named.set(0, "-");
  const names = [...things.keys()];

  const decks = whole.decks.map((deck, i): PackedDeck => {
    const { grid, wide, high, x0, y0 } = grids[i]!;
    const rows: string[] = [];
    for (let y = 0; y < high; y++) {
      let row = "";
      for (let x = 0; x < wide; ) {
        const at = y * wide + x;
        let same = 0;
        while (y > 0 && x + same < wide && grid[at + same] === grid[at + same - wide]) same += 1;
        let run = 1;
        while (x + run < wide && grid[at + run] === grid[at]) run += 1;
        const [long, what] = same >= run ? [same, "^"] : [run, named.get(grid[at]!)!];
        if (x + long === wide && what === "-") break;
        // One after a letter says so, or the two would read as one name.
        row += (long === 1 && !/[A-Z]$/.test(row) ? "" : long.toString(36)) + what;
        x += long;
      }
      rows.push(row);
    }
    return { name: deck.name, at: [x0, y0], rows: rows.join(",") };
  });
  return { ...whole, things: order.map((n) => names[n - 1]!).join(";"), decks, fixtures: whole.fixtures.map(fixtureText).join(";") };
}

/** The cells of a packed deck, or none if they cannot be read. */
function cellsOf(deck: PackedDeck, things: readonly string[], keys: Map<number, string>): Record<string, Owner> {
  const cells: Record<string, Owner> = {};
  const [x0, y0] = deck.at;
  const numbers = new Map(things.map((_, i) => [letters(i), i + 1]));
  let above: number[] = [];
  deck.rows.split(",").forEach((text, j) => {
    const row: number[] = [];
    for (const [, count, what] of text.matchAll(/([0-9a-z]*)([A-Z]+|-|\^)/g)) {
      const long = Math.min(count === "" ? 1 : parseInt(count!, 36), 100_000);
      const n = what === "^" ? undefined : (numbers.get(what!) ?? 0);
      for (let k = 0; k < long; k++) row.push(n ?? above[row.length] ?? 0);
    }
    row.forEach((n, i) => {
      if (n === 0) return;
      const [x, y] = [x0 + i * CELL, y0 + j * CELL];
      const name = things[n - 1]!;
      if (!name.startsWith("|")) {
        const spot = (x + 4096) * 32768 + (y + 4096) * 2;
        let key = keys.get(spot);
        if (key === undefined) keys.set(spot, (key = cellKey(x, y)));
        cells[key] = name;
        return;
      }
      const parts = name.slice(1).split("|");
      for (let k = 0; k + 1 < parts.length; k += 2) if ((HALVES as readonly string[]).includes(parts[k]!) && parts[k + 1] !== "") cells[cellKey(x, y, parts[k] as Half)] = parts[k + 1]!;
    });
    above = row;
  });
  return cells;
}

/** A packed plan as it was before, still to be checked as any other is, or whatever else it is given as it is. */
export function unpacked(raw: Record<string, unknown>): Record<string, unknown> {
  if (typeof raw["things"] !== "string" || !Array.isArray(raw["decks"])) return raw;
  const { things, decks, fixtures, ...rest } = raw as { things: string; decks: unknown[]; fixtures?: unknown };
  const names = things.split(";");
  const keys = new Map<number, string>();
  return {
    ...rest,
    fixtures: typeof fixtures === "string" && fixtures !== "" ? fixtures.split(";").map(readFixture) : [],
    decks: decks.map((d) => {
      const it = d as Partial<PackedDeck> | null;
      if (typeof it?.rows !== "string" || !Array.isArray(it.at) || !it.at.every((n) => Number.isFinite(n) && (n * 2) % 1 === 0)) return d;
      return { name: it.name, whole: true, cells: cellsOf(it as PackedDeck, names, keys) };
    }),
  };
}
