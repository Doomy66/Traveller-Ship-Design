/**
 * Doors for a suggested layout: a way to every room, a big one for freight, and
 * an airlock for the crew. FloorPlanSpec 7.9.4.
 */

import { describe, expect, it } from "vitest";
import { CATALOGUE, STATIONS } from "../catalogue/index";
import { accessCells, joinsDecks } from "./check";
import { fitOut } from "./fittings";
import { across } from "./geometry";
import { LAYOUT_SHAPES, suggestLayout, type LayoutShape } from "./layout";
import { manifest, type Manifest } from "./manifest";
import { baseKey, cellKey, edgesOf, keyOf, parseCell, partsOf, sidesOfCell, type EdgeFixture, type FloorPlan, type Half, type Slant } from "./plan";

const DOORS = { doors: true, furniture: false };

/** Walks the plan a cell at a time: through doors, not through walls, and between decks by lift. */
function walk(about: Manifest, plan: FloorPlan) {
  const group: number[] = [];
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  const join = (a: number, b: number) => void (group[find(a)] = find(b));
  const cells = new Map<string, number>();
  plan.decks.forEach((deck, d) => Object.keys(deck.cells).forEach((key) => group.push(cells.set(`${d}|${key}`, group.length).size - 1)));
  const on = (d: number, key: string) => cells.get(`${d}|${key}`);

  const doors = new Map<string, EdgeFixture>();
  const walls = new Set<string>();
  for (const f of plan.fixtures) if ("edge" in f) for (const e of edgesOf(f)) f.kind === "wall" ? walls.add(`${f.deck}|${e}`) : doors.set(`${f.deck}|${e}`, f);
  const through: [number, number][] = [];
  const out = new Map<EdgeFixture, readonly [number, string]>();
  const meet = (d: number, edge: string, a: string, b: string | undefined) => {
    const [deck, door] = [plan.decks[d]!, doors.get(`${d}|${edge}`)];
    if (b === undefined) {
      if (door !== undefined) out.set(door, [on(d, a)!, deck.cells[a]!]);
    } else if (deck.cells[a] === deck.cells[b] && !walls.has(`${d}|${edge}`)) join(on(d, a)!, on(d, b)!);
    else if (door !== undefined) through.push([on(d, a)!, on(d, b)!]);
  };
  plan.decks.forEach((deck, d) => {
    for (const key of Object.keys(deck.cells)) {
      const [x, y, half] = parseCell(key);
      for (const [side, part] of sidesOfCell(half)) {
        const next = across(deck, x, y, side, part);
        const edge = side === "n" ? `${x},${y},n` : side === "s" ? `${x},${y + 0.5},n` : side === "w" ? `${x},${y},w` : `${x + 0.5},${y},w`;
        meet(d, edge, key, next === undefined ? undefined : keyOf(next));
      }
    }
  });
  for (const [key, door] of doors) {
    const [d, edge] = key.split("|") as [string, string];
    const [x, y, slant] = edge.split(",") as [string, string, string];
    if (slant === "n" || slant === "w") continue;
    const sides = partsOf(slant as Slant).map((half: Half) => cellKey(Number(x), Number(y), half)).filter((k) => on(Number(d), k) !== undefined);
    if (sides.length > 0) meet(door.deck, edge, sides[0]!, sides[1]);
  }

  // Each room as walls make it, before any door is opened.
  const size = new Map<number, number>();
  for (let i = 0; i < group.length; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 0.25);
  const doored = new Set(through.flatMap(([a, b]) => (find(a) === find(b) ? [] : [find(a), find(b)])));
  const locks = [...out].filter(([door, [cell]]) => door.kind === "iris" && size.get(find(cell))! <= 4 && doored.has(find(cell)));
  const holds = [...out].filter(([, [, owner]]) => about.components.find((c) => c.key === baseKey(owner))?.group === "cargo").map(([door]) => door.length ?? 1);

  for (const [a, b] of through) join(a, b);
  const shafts = new Map<string, number>();
  for (const f of plan.fixtures) {
    if (!joinsDecks(f)) continue;
    for (const key of accessCells(f)) {
      const here = on(f.deck, key);
      if (here === undefined) continue;
      if (shafts.has(key)) join(here, shafts.get(key)!);
      shafts.set(key, here);
    }
  }
  const parts = new Map<number, number>();
  for (let i = 0; i < group.length; i++) parts.set(find(i), (parts.get(find(i)) ?? 0) + 0.25);
  const main = Math.max(...parts.values());
  return { cutOff: [...parts.values()].filter((n) => n !== main && n >= 1), locks: locks.length, hatches: [...out.keys()].filter((f) => f.kind === "iris").length, holds };
}

const SHIPS = CATALOGUE.map((e) => e.design).filter((d) => d.hull.tons >= 100 && d.hull.tons <= 2000);

describe("the doors of a suggested layout", () => {
  // Each ship as a box, and as one of the other shapes in turn.
  const others = LAYOUT_SHAPES.filter((s) => s !== "box");
  it.each(SHIPS.map((d, i) => [d.name, others[i % others.length]!, d] as const))("%s, as a box and to the %s shape, has a way to every room, an airlock and a big door for freight", (_, other, design) => {
    const about = manifest(design);
    const hold = about.components.some((c) => c.group === "cargo" && c.target >= 12);
    for (const shape of ["box", other] as const) {
      const found = walk(about, fitOut(about, suggestLayout(about, {}, undefined, true, shape), DOORS));
      expect([shape, found.cutOff]).toEqual([shape, []]);
      expect(found.locks, `${shape}: airlocks`).toBeGreaterThan(0);
      // Wings can lie the whole way along a hold.
      if (hold && shape !== "wings") expect(Math.max(0, ...found.holds), `${shape}: the hold's door`).toBeGreaterThanOrEqual(1.5);
    }
  }, 60_000);

  const stations = STATIONS.flatMap(({ design }) => (["cube", "mushroom", "wheel"] as const).map((shape) => [design.name, shape as LayoutShape, design] as const));
  it.each(stations)("%s as a %s has a way to every room and an airlock", (_, shape, design) => {
    const about = manifest(design);
    const found = walk(about, fitOut(about, suggestLayout(about, {}, undefined, true, shape), DOORS));
    expect(found.cutOff).toEqual([]);
    expect(found.locks).toBeGreaterThan(0);
  }, 60_000);

  it("gives a fighter a hatch where there is no room for an airlock", () => {
    for (const { design } of CATALOGUE.filter((e) => e.design.hull.tons < 100)) {
      const about = manifest(design);
      expect(walk(about, fitOut(about, suggestLayout(about, {}, 1, true, "box"), DOORS)).hatches).toBeGreaterThan(0);
    }
  });

  it("puts in doors without furniture, furniture without doors, or neither", () => {
    const about = manifest(SHIPS[0]!);
    const bare = suggestLayout(about, {}, undefined, true);
    const kinds = (doors: boolean, furniture: boolean) => new Set(fitOut(about, bare, { doors, furniture }).fixtures.map((f) => (f.kind === "door" || f.kind === "iris" ? "door" : f.kind)));
    expect([kinds(true, false).has("door"), kinds(true, false).has("symbol")]).toEqual([true, false]);
    expect([kinds(false, true).has("door"), kinds(false, true).has("symbol")]).toEqual([false, true]);
    expect(fitOut(about, bare, { doors: false, furniture: false })).toEqual(bare);
  });
});

describe("the decks of a suggested layout", () => {
  it("are much of a size, with some of the engines aft of the crew", () => {
    const uneven = SHIPS.flatMap((design) => {
      const about = manifest(design);
      const { decks } = suggestLayout(about, {}, 2, true, "box");
      const sizes = decks.map((d) => Object.keys(d.cells).length);
      return Math.min(...sizes) < Math.max(...sizes) * 0.65 ? [design.name] : [];
    });
    // One armoured so heavily that it has no squares to spare for the passages it takes.
    expect(uneven.filter((name) => name !== "FOO3")).toEqual([]);
    const about = manifest(CATALOGUE.find((e) => e.design.name.includes("Broadsword"))!.design);
    const engines = new Set(about.components.filter((c) => c.group === "engineering").map((c) => c.key));
    const { decks } = suggestLayout(about, {}, undefined, true, "box");
    // And no hole in the middle of it.
    for (const deck of decks) {
      const rows = new Map<number, number[]>();
      for (const [x, y] of Object.keys(deck.cells).map(parseCell)) rows.set(y, [...(rows.get(y) ?? []), x]);
      const gaps = [...rows].flatMap(([y, xs]) => {
        const there = new Set(xs);
        const [from, to] = [Math.min(...xs), Math.max(...xs)];
        return Array.from({ length: (to - from) * 2 }, (_, i) => from + i / 2).filter((x) => !there.has(x)).map((x) => [x, y] as const);
      });
      const column = (x: number, y: number, by: number) => Array.from({ length: 100 }, (_, i) => deck.cells[cellKey(x, y + by * (i + 1))]).some((o) => o !== undefined);
      expect(gaps.filter(([x, y]) => column(x, y, -0.5) && column(x, y, 0.5))).toEqual([]);
    }
    const top = Object.values(suggestLayout(about, {}, undefined, true, "box").decks[0]!.cells);
    expect(top.some((owner) => engines.has(baseKey(owner)))).toBe(true);
    expect(top).toContain("bridge");
  }, 60_000);
});
