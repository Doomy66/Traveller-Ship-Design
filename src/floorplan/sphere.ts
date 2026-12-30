/**
 * A ship that is a ball, from outside. FloorPlanSpec 14.9.
 *
 * The skin is a true sphere round every deck, whatever shape they are, so
 * nothing has to be found out from the plan's outlines, which on a dreadnought
 * would take minutes. What the plan has at its edges is put on the ball where
 * it comes out: the mouth of a spinal mount at the bow, the drives astern, the
 * tubes of the flight decks, bays, turrets, doors, and lights where people live.
 */

import { BufferGeometry, CylinderGeometry, Group, LatheGeometry, Matrix4, Mesh, SphereGeometry, Vector2, Vector3 } from "three";
import type { Outside } from "./exterior";
import { regionsOf } from "./geometry";
import type { Vec3 } from "./hull";
import { PITCH } from "./hull";
import type { Manifest } from "./manifest";
import type { FloorPlan } from "./plan";
import { baseKey, CELL, parseCell, squaresIn } from "./plan";
import { LINE, painted, paints, Skin, type Paint } from "./skin";
import { heading, levelOf, outerDoors } from "./solid";

/** Cells past which no shape is found from the plan's outlines, and a ship is a ball whatever style she is given. */
const MOST_OUTLINED = 1_000_000;
/** Whether a plan is too big for any hull but a ball. */
export function onlyBall(plan: FloorPlan): boolean {
  let count = 0;
  for (const d of plan.decks) for (const _ in d.cells) if ((count += 1) > MOST_OUTLINED) return true;
  return false;
}

/** Squares between the furthest corner of a deck and the skin. */
const SHELL = 0.6;

/** Triangles of a ball, as a cube blown up: `n` squares along each edge of it, and none that `drop` says to leave out. */
function ball(radius: number, n: number, drop: (middle: Vec3) => boolean): { positions: Float32Array; normals: Float32Array } {
  const positions: number[] = [];
  const normals: number[] = [];
  /** Even angles, or the squares in the middle of a face would be twice the size of those at its edges. */
  const along = (i: number) => Math.tan((i / n - 0.5) * (Math.PI / 2));
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const corner = (i: number, j: number): Vec3 => {
        const p = [0, 0, 0] as [number, number, number];
        p[axis] = sign;
        p[(axis + 1) % 3] = along(i);
        p[(axis + 2) % 3] = along(j);
        const long = Math.hypot(...p);
        return [p[0] / long, p[1] / long, p[2] / long];
      };
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
          for (const t of [[a, b, c], [a, c, d]] as const) {
            const middle = [0, 1, 2].map((k) => ((t[0][k]! + t[1][k]! + t[2][k]!) / 3) * radius) as unknown as Vec3;
            if (drop(middle)) continue;
            for (const p of t) {
              positions.push(p[0] * radius, p[1] * radius, p[2] * radius);
              normals.push(...p);
            }
          }
        }
      }
    }
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals) };
}

/** The ship, or nothing when nothing is laid out. */
export function buildSphere(plan: FloorPlan, manifest: Manifest, detail = 1): Outside | undefined {
  const [hx, hy] = heading(plan);
  /** The plan's x and y as ahead and to starboard. */
  const turn = (x: number, y: number): readonly [number, number] => [hx * x + hy * y, -hy * x + hx * y];
  const labels = new Map(manifest.components.map((c) => [c.key, c]));

  // The cell at each end of every row of each deck, along the page and down it, is all of a deck's edge that is needed.
  interface Rim {
    readonly level: number;
    readonly u: number;
    readonly v: number;
    readonly key: string;
  }
  interface Spot {
    readonly x: number;
    readonly y: number;
    readonly at: string;
  }
  const rims: Rim[] = [];
  for (const [deck, d] of plan.decks.entries()) {
    /** By row and by column, the first cell and the last. */
    const ends = [new Map<number, Spot>(), new Map<number, Spot>(), new Map<number, Spot>(), new Map<number, Spot>()] as const;
    for (const at in d.cells) {
      const [x, y] = parseCell(at);
      let spot: Spot | undefined;
      for (let k = 0; k < 4; k++) {
        const [line, off] = k === 0 ? [y, -x] : k === 1 ? [y, x] : k === 2 ? [x, -y] : [x, y];
        const was = ends[k]!.get(line);
        if (was === undefined || off > (k === 0 ? -was.x : k === 1 ? was.x : k === 2 ? -was.y : was.y)) ends[k]!.set(line, (spot ??= { x, y, at }));
      }
    }
    const level = levelOf(plan, deck);
    for (const { x, y, at } of new Set(ends.flatMap((e) => [...e.values()]))) {
      const [u, v] = turn(x + CELL / 2, y + CELL / 2);
      rims.push({ level, u, v, key: baseKey(d.cells[at]!) });
    }
  }
  if (rims.length === 0) return undefined;
  const range = (of: (r: Rim) => number) => rims.reduce(([low, high], r) => [Math.min(low, of(r)), Math.max(high, of(r))], [Infinity, -Infinity]) as [number, number];
  const middleOf = ([low, high]: readonly [number, number]) => (low + high) / 2;
  const [cu, cv] = [middleOf(range((r) => r.u)), middleOf(range((r) => r.v))];
  const [bottom, top] = range((r) => r.level);
  const cw = ((bottom + top + 1) * PITCH) / 2;
  const heightOf = (level: number) => level * PITCH + PITCH / 2 - cw;
  const radius = SHELL + rims.reduce((far, r) => Math.max(far, Math.hypot(Math.abs(r.u - cu) + CELL / 2, Math.abs(r.v - cv) + CELL / 2, Math.abs(heightOf(r.level)) + PITCH / 2)), 0);

  const { made, seams } = paints(manifest, plan, "sphere");
  const skins = new Map<Paint, Skin>();
  const skinOf = (what: Paint): Skin => {
    const skin = skins.get(what) ?? new Skin();
    skins.set(what, skin);
    return skin;
  };
  const toPlan = ([u, v, w]: Vec3): Vec3 => [hx * u - hy * v, w, hy * u + hx * v];
  const fine = Math.max(0.35, Math.sqrt(detail));
  const around = (n: number) => Math.max(6, Math.round(n * fine));

  /** A shape of three.js's own, its y pointing out of the ship at a place on it, and its x aft along the skin or as near as may be. */
  const stand = (what: Paint, shape: BufferGeometry, at: Vec3, out: Vec3) => {
    const y = new Vector3(...out).normalize();
    const x = new Vector3(1, 0, 0).addScaledVector(y, -y.x);
    if (x.lengthSq() < 1e-4) x.set(0, 0, 1);
    x.normalize();
    const z = new Vector3().crossVectors(x, y);
    const place = new Matrix4().makeBasis(x, y, z).setPosition(...at);
    const flat = shape.index === null ? shape : shape.toNonIndexed();
    flat.applyMatrix4(place);
    const [position, normal] = [flat.getAttribute("position"), flat.getAttribute("normal")];
    const skin = skinOf(what);
    for (let i = 0; i < position.count; i++) {
      skin.position.push(position.getX(i), position.getY(i), position.getZ(i));
      skin.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
    }
    shape.dispose();
    flat.dispose();
  };

  /** Where a point off the middle line comes out on the skin, `u`, `v` or `w` being told by the other two. */
  const outAt = (u: number, v: number, w: number): Vec3 => {
    const high = Math.max(-0.98, Math.min(0.98, w / radius));
    const flat = Math.hypot(u, v) || 1;
    const wide = Math.sqrt(1 - high * high);
    return [(u / flat) * wide * radius, (v / flat) * wide * radius, high * radius];
  };
  /** A rectangle lying on the skin, or an eight-sided one, so wide along the deck and so high up the side. */
  const patch = (what: Paint, at: Vec3, wide: number, high: number, off: number, right = 0, up = 0, round = false) => {
    const n = at.map((x) => x / radius) as unknown as Vec3;
    const level = Math.hypot(n[0], n[1]) || 1;
    const t: Vec3 = [-n[1] / level, n[0] / level, 0];
    const b: Vec3 = [-n[2] * t[1], n[2] * t[0], n[0] * t[1] - n[1] * t[0]];
    const point = (s: number, h: number) => {
      const p = [0, 1, 2].map((d) => at[d]! + t[d]! * (right + s * wide) + b[d]! * (up + h * high));
      const long = Math.hypot(...p);
      return p.map((x) => x / long);
    };
    const skin = skinOf(what);
    const put = (corners: readonly (readonly number[])[]) => {
      for (let k = 1; k + 1 < corners.length; k++) for (const c of [corners[0]!, corners[k]!, corners[k + 1]!]) {
        skin.position.push(...c.map((x) => x * (radius + off)));
        skin.normal.push(...c);
      }
    };
    if (round) return put(Array.from({ length: 8 }, (_, k) => point(0.54 * Math.cos(((k + 0.5) * Math.PI) / 4), 0.54 * Math.sin(((k + 0.5) * Math.PI) / 4))));
    const [across, down] = [Math.max(1, Math.ceil(wide / (radius * 0.08))), Math.max(1, Math.ceil(high / (radius * 0.08)))];
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
      const [s, h] = [i / across - 0.5, j / down - 0.5];
      put([point(s, h), point(s + 1 / across, h), point(s + 1 / across, h + 1 / down), point(s, h + 1 / down)]);
    }
  };

  // ------------------------------------------------------------- the gun's mouth

  /** Half as wide across as the widest deck of the gun. */
  let bore = 0;
  const spinal = new Set(manifest.components.filter((c) => /spinal/i.test(c.label)).map((c) => c.key));
  for (const r of rims) if (spinal.has(r.key) && r.u > cu) bore = Math.max(bore, Math.abs(r.v - cv));
  const mouth = Math.min(bore * 0.8, radius * 0.3);
  const lip = Math.sqrt(radius * radius - mouth * mouth);
  if (mouth > 0) {
    const sides = around(72);
    // Down the barrel in steps, to something bright at the bottom.
    const profile = ([[1, 0.5], [1, -0.25], [0.84, -0.35], [0.84, -0.95], [0.66, -1.05], [0.66, -1.7], [0.46, -1.8], [0.46, -2.4], [0.02, -2.4]] as const).map(([r, y]) => new Vector2(r * mouth, y * mouth * 0.55));
    stand("dark", new LatheGeometry(profile, sides), [lip, 0, 0], [1, 0, 0]);
    for (const [r, y] of [[0.84, -0.32], [0.66, -1.02], [0.46, -1.77]] as const) stand("metal", new CylinderGeometry(r * mouth * 1.015, r * mouth * 1.015, mouth * 0.05, sides, 1, true), [lip + y * mouth * 0.55, 0, 0], [1, 0, 0]);
    stand("drive", new CylinderGeometry(mouth * 0.2, mouth * 0.2, 0.1, sides), [lip - mouth * 1.31, 0, 0], [1, 0, 0]);
    // The collar covers the ragged edge of the hole in the skin.
    const collar = [[1, -0.3], [1, 0.12], [1.06, 0.16], [1.16, 0.1], [1.24, -0.12]].map(([r, y]) => new Vector2(r! * mouth, y! * mouth));
    stand("metal", new LatheGeometry(collar, sides), [lip, 0, 0], [1, 0, 0]);
    for (let k = 0; k < 12; k++) {
      const a = ((k + 0.5) * Math.PI) / 6;
      const r = mouth * 1.13;
      stand("dark", new CylinderGeometry(mouth * 0.035, mouth * 0.045, mouth * 0.16, around(10)), [lip + mouth * 0.1, r * Math.cos(a), r * Math.sin(a)], [1, 0, 0]);
    }
  }

  // --------------------------------------------------------------------- the skin

  const { positions, normals } = ball(radius, Math.round(72 * fine), (p) => p[0] > 0 && Math.hypot(p[1], p[2]) < mouth * 1.12);
  // A line round the middle in keeping with the size of her.
  const line = Math.max(LINE, radius * 0.012);
  const heights = Float32Array.from({ length: positions.length / 3 }, (_, i) => (positions[i * 3 + 2]! * LINE) / line);
  const [above, band, below] = painted({ positions, normals, heights, keel: 0 });
  skins.set("hull", above);
  skins.set("belly", below);
  const stripes = skinOf("stripe");
  for (const part of ["position", "normal", "uv"] as const) for (const x of band[part]) stripes[part].push(x);

  // ------------------------------------------------- the flight decks, and the drives

  const tubes = new Set(manifest.components.filter((c) => /^(Launch Tube|Recovery Deck)/.test(c.label)).map((c) => c.key));
  /** Openings, as what they take up of the stern or the bow: how far to starboard, how high, and how big. */
  const gates: { v: number; w: number; wide: number; high: number; u: number; launch: boolean }[] = [];
  for (const [deck, d] of plan.decks.entries()) {
    const w = heightOf(levelOf(plan, deck));
    for (const room of tubes.size === 0 ? [] : regionsOf(d, (owner) => tubes.has(baseKey(owner)))) {
      const all = room.squares.map(([x, y]) => turn(x + CELL / 2, y + CELL / 2));
      const [vs, us] = [all.map(([, v]) => v - cv), all.map(([u]) => u - cu)];
      const [v0, v1] = [vs.reduce((a, b) => Math.min(a, b)), vs.reduce((a, b) => Math.max(a, b))];
      const aft = us.reduce((sum, u) => sum + u, 0) < 0;
      gates.push({ v: (v0 + v1) / 2, w, wide: (v1 - v0 + CELL) * 0.86, high: PITCH * 0.82, u: aft ? -1 : 1, launch: /^Launch/.test(labels.get(baseKey(room.owner))!.label) });
    }
  }
  /** A rectangle seen square on from ahead or astern, laid on the skin. */
  const facing = (what: Paint, u: number, v: number, w: number, wide: number, high: number, off: number) => {
    const skin = skinOf(what);
    const n = Math.max(1, Math.ceil(wide / (radius * 0.06)));
    const point = (s: number, h: number): readonly number[] => {
      const [y, z] = [v + s * wide, w + h * high];
      return [(u * Math.sqrt(Math.max(0, radius * radius - y * y - z * z))) / radius, y / radius, z / radius];
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = [i / n - 0.5, (i + 1) / n - 0.5];
      const [p, q, r, s] = [point(a, -0.5), point(b, -0.5), point(b, 0.5), point(a, 0.5)];
      for (const c of [p, q, r, p, r, s]) {
        skin.position.push(...c.map((x) => x * (radius + off)));
        skin.normal.push(...c);
      }
    }
  };
  for (const g of gates) {
    facing("stripe", g.u, g.v, g.w, g.wide + 1, g.high + 1, 0.05);
    facing("dark", g.u, g.v, g.w, g.wide, g.high, 0.1);
    // Lit from inside, along the sill to go out by and along the lintel to come in by.
    facing("lit", g.u, g.v, g.w + (g.launch ? -1 : 1) * g.high * 0.36, g.wide * 0.94, g.high * 0.12, 0.14);
  }

  const engine = [["manoeuvre", "reaction", "highBurn"], ["jump", "powerPlant"]].find((keys) => keys.some((k) => labels.has(k)));
  if (engine !== undefined) {
    const [ring, big, small] = [radius * 0.3, radius * 0.1, radius * 0.068];
    const spots = [{ v: 0, w: 0, r: big }, ...Array.from({ length: 10 }, (_, k) => ({ v: ring * Math.cos((k * Math.PI) / 5), w: ring * Math.sin((k * Math.PI) / 5), r: small }))];
    for (const { v, w, r } of spots) {
      if (gates.some((g) => g.u < 0 && Math.abs(g.v - v) < g.wide / 2 + r * 1.1 && Math.abs(g.w - w) < g.high / 2 + r * 1.1)) continue;
      const at: Vec3 = [-Math.sqrt(radius * radius - v * v - w * w), v, w];
      const deep = r * 0.95;
      const sides = around(32);
      stand("metal", new CylinderGeometry(r * 1.16, r * 1.3, r * 0.3, sides), at, [-1, 0, 0]);
      stand("dark", new CylinderGeometry(r, r * 0.74, deep, sides, 1, true).translate(0, deep / 2, 0), at, [-1, 0, 0]);
      stand("metal", new CylinderGeometry(r * 1.05, r * 1.05, r * 0.14, sides, 1, true).translate(0, deep, 0), at, [-1, 0, 0]);
      stand("drive", new CylinderGeometry(r * 0.8, r * 0.8, 0.05, sides).translate(0, r * 0.2, 0), at, [-1, 0, 0]);
    }
  }
  /** Whether something put here would be in the way of the gun, the drives or a flight deck. */
  const busy = ([u, v, w]: Vec3, room: number): boolean =>
    (u > 0 && Math.hypot(v, w) < mouth * 1.3 + room) || (engine !== undefined && u < 0 && Math.hypot(v, w) < radius * 0.4 + room) || gates.some((g) => g.u * u > 0 && Math.abs(g.v - v) < g.wide / 2 + 1 + room && Math.abs(g.w - w) < g.high / 2 + 0.6 + room);

  // ------------------------------------------------------------------- the weapons

  const weapons = new Set(manifest.components.filter((c) => c.group === "weapons" && c.key.startsWith("weapon:") && !spinal.has(c.key) && !/screen|damper|globe/i.test(c.label)).map((c) => c.key));
  for (const [deck, d] of plan.decks.entries()) {
    const w = heightOf(levelOf(plan, deck));
    for (const room of regionsOf(d, (owner) => weapons.has(baseKey(owner)))) {
      const all = room.squares.map(([x, y]) => turn(x + CELL / 2, y + CELL / 2));
      const at = outAt(all.reduce((sum, [u]) => sum + u, 0) / all.length - cu, all.reduce((sum, [, v]) => sum + v, 0) / all.length - cv, w);
      if (busy(at, 0.6)) continue;
      const label = labels.get(baseKey(room.owner))?.label ?? "";
      const size = squaresIn(room.squares);
      if (size > 10) {
        // A bay's doors, wider the bigger it is, and a point defence battery's cluster of small ones.
        const wide = Math.min(radius * 0.09, Math.sqrt(size) * 0.55);
        patch("metal", at, wide + 0.7, 1.9, 0.05);
        patch("dark", at, wide, 1.3, 0.09);
        const leaves = Math.max(2, Math.round(wide / 1.3));
        for (let k = 1; k < leaves; k++) patch("metal", at, 0.12, 1.3, 0.12, (k / leaves - 0.5) * wide);
        continue;
      }
      const r = 0.62;
      const out = at.map((x) => x / radius) as unknown as Vec3;
      stand("metal", new CylinderGeometry(r * 1.02, r * 1.2, r * 0.5, around(16)).translate(0, r * 0.15, 0), at, out);
      stand("hull", new SphereGeometry(r, around(12), 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, r * 0.36, 0), at, out);
      const barrels = /triple/i.test(label) ? 3 : /single|fixed/i.test(label) ? 1 : 2;
      for (let k = 0; k < barrels; k++) stand("dark", new CylinderGeometry(r * 0.09, r * 0.11, r * 2.2, 6).rotateZ(-Math.PI / 2.6).translate(r * 1.05, r * 0.95, (k - (barrels - 1) / 2) * r * 0.5), at, out);
    }
  }

  // ------------------------------------------------------- doors, and lights at home

  const homes = new Set(manifest.components.filter((c) => c.group === "accommodation").map((c) => c.key));
  for (const { level, u, v, key } of rims) {
    // A window to every square and a half of a deck's edge, where there is anyone behind it.
    if (!homes.has(key) && key !== "bridge") continue;
    const at = outAt(u - cu, v - cv, heightOf(level) + 0.3);
    const arc = Math.atan2(at[1], at[0]) * Math.hypot(at[0], at[1]);
    if (Math.abs(arc / 1.5 - Math.round(arc / 1.5)) > CELL / 3 || busy(at, 0.4)) continue;
    if (key === "bridge") patch("glass", at, 1.3, 0.7, 0.06);
    else patch("lit", at, 0.6, 0.34, 0.05);
  }
  const holds = new Set(["cargo", ...manifest.components.filter((c) => c.carries !== undefined).map((c) => c.key)]);
  for (const o of plan.fixtures.length === 0 ? [] : outerDoors(plan)) {
    if (tubes.has(o.room)) continue;
    const [u, v] = turn(o.x, o.y);
    const at = outAt(u - cu, v - cv, heightOf(levelOf(plan, o.deck)));
    if (busy(at, 0.4)) continue;
    if (holds.has(o.room) || o.length >= 2) {
      const wide = Math.max(0.9, o.length - 0.1);
      patch("stripe", at, wide + 0.4, 1.7, 0.05);
      const leaves = Math.max(2, Math.round(wide));
      for (let k = 0; k < leaves; k++) patch("metal", at, wide / leaves - 0.07, 1.4, 0.09, ((k + 0.5) / leaves - 0.5) * wide);
    } else {
      patch("stripe", at, 1.25, 1.25, 0.05, 0, 0, o.iris);
      patch("metal", at, 0.95, 0.95, 0.09, 0, 0, o.iris);
      patch("dark", at, 0.3, 0.3, 0.12, 0, 0, o.iris);
    }
  }

  // --------------------------------------------------------------- plates and aerials

  // Only on a ship with skin to spare for them: raised plates, the same each time she is drawn.
  if (radius > 25) {
    let seed = Math.round(radius * 97) + 5;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 150; n++) {
      const [a, w] = [next() * Math.PI * 2, (next() * 1.8 - 0.9) * radius];
      const at = outAt(Math.cos(a), Math.sin(a), w);
      const [wide, high] = [radius * (0.03 + next() * 0.08), radius * (0.015 + next() * 0.035)];
      if (!busy(at, wide / 2)) patch(w > 0 ? "hull" : "belly", at, wide, high, 0.03);
    }
  }
  for (const [v, tall] of [[0, 0.09], [-0.045, 0.05], [0.05, 0.035]] as const) {
    const at: Vec3 = [-radius * Math.abs(v), radius * v, Math.sqrt(1 - 2 * v * v) * radius];
    const out: Vec3 = [0, 0, 1];
    stand("metal", new SphereGeometry(Math.max(0.5, radius * 0.018), around(20), around(10)).scale(1, 0.6, 1), at, out);
    stand("dark", new CylinderGeometry(radius * 0.0012 + 0.02, radius * 0.0025 + 0.03, radius * tall, 6).translate(0, (radius * tall) / 2, 0), at, out);
  }

  const root = new Group();
  root.name = manifest.shipName;
  for (const [what, skin] of skins) {
    // Plates laid on the skin have no panels of their own, so they take them from where they are.
    if (what === "hull" || what === "belly") for (let i = skin.uv.length / 2; i < skin.position.length / 3; i++) skin.uv.push(skin.position[i * 3]! / 9 + 0.37, skin.position[i * 3 + 2]! / 9 + 0.21);
    else skin.uv.length = 0;
    if (skin.position.length === 0) continue;
    // Built round the middle of the ship, and put where that is on the plan.
    for (let i = 0; i < skin.position.length; i++) skin.position[i]! += [cu, cv, cw][i % 3]!;
    const mesh = new Mesh(skin.geometry({ toPlan }), made[what]);
    mesh.name = made[what].name;
    mesh.castShadow = what === "hull" || what === "belly" || what === "metal" || what === "dark";
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const [min, max] = [-1, 1].map((s): Vec3 => [cu + s * radius, cv + s * radius, cw + s * radius]) as [Vec3, Vec3];
  const hull: Outside["hull"] = { style: "sphere", upright: false, winged: false, splits: false, min, max, toPlan };
  return {
    root,
    hull,
    dispose() {
      root.traverse((o) => {
        if (o instanceof Mesh) (o.geometry as BufferGeometry).dispose();
      });
      seams?.dispose();
      for (const m of Object.values(made)) m.dispose();
    },
  };
}
