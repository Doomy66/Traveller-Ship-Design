/**
 * The ship from outside: `hull.ts`'s skin, painted, with what the plan has at
 * its edges put on it. FloorPlanSpec section 14.
 *
 * Everything put on is dropped onto the skin along a straight line, from
 * ahead, above, below or the side, so it lies on whatever shape the style has
 * made there. Built in the ship's directions and turned to the plan's last.
 */

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import type { Hull, ShipCell, Vec3 } from "./hull";
import { heavilyArmed, hullFor, PITCH } from "./hull";
import type { Manifest } from "./manifest";
import type { FloorPlan, HullStyle } from "./plan";
import { drawPanels, PANEL_PIXELS } from "./panels";
import { CELL } from "./plan";
import { levelOf, mounts, outerDoors } from "./solid";

/** What a style is painted before its owner says otherwise. FP 14.6. */
const PAINT: Partial<Record<HullStyle, { hull: string; stripe: string }>> = {
  industrial: { hull: "#b79a5c", stripe: "#3b3b3d" },
  rock: { hull: "#8d8175", stripe: "#8d8175" },
};
const HULL = "#b3b7be";
const STRIPE_TRADER = "#4f7fc0";
const STRIPE_ARMED = "#b8443f";

/** The colours a ship has until its owner picks: a trader's blue line, or red for one that goes looking for a fight. */
export function paintFor(manifest: Manifest, style: HullStyle): { hull: string; stripe: string } {
  return PAINT[style] ?? { hull: HULL, stripe: heavilyArmed(manifest) ? STRIPE_ARMED : STRIPE_TRADER };
}

/** Half the width of the line painted round the ship, in squares. */
const LINE = 0.13;

/** The panels as a picture, or nothing where there is no canvas to paint one on. */
function panels(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = Object.assign(document.createElement("canvas"), { width: PANEL_PIXELS, height: PANEL_PIXELS });
  drawPanels(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
/** Squares of hull one repeat of the panels covers. */
const PANEL_SPAN = 9;

/** Triangles gathered into one shape in the ship's directions. */
class Skin {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  /** Turned to the plan's directions, with every triangle wound to face the way its corners do. */
  geometry(hull: Hull): BufferGeometry {
    const count = this.position.length / 3;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const uv = new Float32Array(this.uv.length);
    const corner = (list: readonly number[], i: number): Vec3 => hull.toPlan([list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!]);
    for (let t = 0; t < count; t += 3) {
      const [a, b, c] = [corner(this.position, t), corner(this.position, t + 1), corner(this.position, t + 2)];
      const n = corner(this.normal, t);
      const [e, f] = [b.map((x, d) => x - a[d]!), c.map((x, d) => x - a[d]!)] as unknown as [Vec3, Vec3];
      const out = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
      (out >= 0 ? [t, t + 1, t + 2] : [t, t + 2, t + 1]).forEach((from, k) => {
        position.set(corner(this.position, from), (t + k) * 3);
        normal.set(corner(this.normal, from), (t + k) * 3);
        if (uv.length > 0) uv.set([this.uv[from * 2]!, this.uv[from * 2 + 1]!], (t + k) * 2);
      });
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("normal", new BufferAttribute(normal, 3));
    if (uv.length > 0) g.setAttribute("uv", new BufferAttribute(uv, 2));
    return g;
  }
}

/** The hull cut along the line painted round it: above it, the line itself, and below. */
function painted(hull: Hull): readonly [Skin, Skin, Skin] {
  const out = [new Skin(), new Skin(), new Skin()] as const;
  type Corner = readonly [number, number, number, number, number, number, number];
  const cut = (shape: readonly Corner[], at: number, above: boolean): Corner[] => {
    const kept: Corner[] = [];
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]!;
      const [da, db] = above ? [a[6] - at, b[6] - at] : [at - a[6], at - b[6]];
      if (da >= 0) kept.push(a);
      if (da >= 0 !== db >= 0) kept.push(a.map((x, k) => x + ((b[k]! - x) * da) / (da - db)) as unknown as Corner);
    });
    return kept;
  };
  const put = (skin: Skin, shape: readonly Corner[]) => {
    if (shape.length < 3) return;
    // Panels are laid on from whichever side the face looks towards most.
    const n = [0, 1, 2].map((k) => Math.abs(shape.reduce((s, c) => s + c[k + 3]!, 0)));
    const flat = n[2]! >= n[0]! && n[2]! >= n[1]! ? 2 : n[1]! >= n[0]! ? 1 : 0;
    for (let k = 1; k + 1 < shape.length; k++) {
      for (const c of [shape[0]!, shape[k]!, shape[k + 1]!]) {
        skin.position.push(c[0], c[1], c[2]);
        skin.normal.push(c[3], c[4], c[5]);
        const [s, t] = flat === 2 ? [c[0], c[1] - hull.keel] : flat === 1 ? [c[0], c[2]] : [c[1] - hull.keel, c[2]];
        skin.uv.push(s / PANEL_SPAN, t / PANEL_SPAN);
      }
    }
  };
  for (let t = 0; t < hull.heights.length; t += 3) {
    const shape = [0, 1, 2].map((k): Corner => {
      const at = (t + k) * 3;
      return [hull.positions[at]!, hull.positions[at + 1]!, hull.positions[at + 2]!, hull.normals[at]!, hull.normals[at + 1]!, hull.normals[at + 2]!, hull.heights[t + k]!];
    });
    put(out[0], cut(shape, LINE, true));
    put(out[1], cut(cut(shape, LINE, false), -LINE, true));
    put(out[2], cut(shape, -LINE, false));
  }
  return out;
}

const AHEAD: Vec3 = [1, 0, 0];
const UP: Vec3 = [0, 0, 1];
const FAR = 100;
/** Squares the skin may be out from a door the plan has: there may be a nose ahead of it. */
const BEHIND = 12;

export interface Outside {
  readonly root: Group;
  readonly hull: Hull;
  dispose(): void;
}

/** The whole ship from outside, or nothing when nothing is laid out. `detail` is hullFor's. */
export function buildExterior(plan: FloorPlan, manifest: Manifest, detail = 1): Outside | undefined {
  const hull = hullFor(plan, manifest, plan.exterior, detail);
  if (hull === undefined) return undefined;
  const { cells, keel, style } = hull;
  const root = new Group();
  root.name = manifest.shipName;
  const paint = { ...paintFor(manifest, style), ...plan.exterior };
  const seams = panels();
  const plain = style === "rock";
  const made = {
    hull: new MeshStandardMaterial({ name: "Hull", color: paint.hull, map: plain ? null : seams, roughness: 0.62, metalness: 0.12 }),
    belly: new MeshStandardMaterial({ name: "Belly", color: new Color(paint.hull).multiplyScalar(plain ? 1 : 0.5), map: plain ? null : seams, roughness: 0.7, metalness: 0.12 }),
    stripe: new MeshStandardMaterial({ name: "Stripe", color: paint.stripe, roughness: 0.55 }),
    metal: new MeshStandardMaterial({ name: "Metal", color: "#767b84", roughness: 0.45, metalness: 0.4 }),
    dark: new MeshStandardMaterial({ name: "Dark metal", color: "#30343b", roughness: 0.5, metalness: 0.35, side: DoubleSide }),
    glass: new MeshStandardMaterial({ name: "Glass", color: "#0d1a29", emissive: "#274866", emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.5 }),
    lit: new MeshStandardMaterial({ name: "Lit windows", color: "#e8c98d", emissive: "#ffc46b", emissiveIntensity: 0.85 }),
    drive: new MeshStandardMaterial({ name: "Drive glow", color: "#cfe6ff", emissive: "#7fbcff", emissiveIntensity: 2.2 }),
  };
  type Paint = keyof typeof made;

  // The parts are built with +x ahead, +y up and +z to starboard, then turned onto the plan.
  const frame = new Group();
  const [ox, oy, oz] = [hull.toPlan([0, 0, 0]), 0, 0].flat() as [number, number, number];
  const [ax, uy, sz] = [hull.toPlan(AHEAD), hull.toPlan(UP), hull.toPlan([0, 1, 0])];
  frame.matrixAutoUpdate = false;
  frame.matrix.makeBasis(new Vector3(...ax), new Vector3(...uy), new Vector3(...sz)).setPosition(ox, oy, oz);
  const local = ([u, v, w]: Vec3): [number, number, number] => [u, w, v];
  const add = (geometry: BufferGeometry, what: Paint, name: string, into: Object3D = frame): Mesh => {
    const mesh = new Mesh(geometry, made[what]);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    into.add(mesh);
    return mesh;
  };

  const [top, line, belly] = painted(hull);
  root.add(frame);
  for (const [skin, what, name] of [[top, "hull", "Hull"], [line, plain ? "hull" : "stripe", "Stripe"], [belly, "belly", "Belly"]] as const) {
    if (skin.position.length > 0) add(skin.geometry(hull), what, name, root);
  }

  /**
   * A patch lying on the skin where a rectangle of lines meets it. `at` is the
   * rectangle's middle, `along` and `over` its two sides, `way` the lines, each
   * along an axis. It is cut out of the skin itself, so it bends where that does.
   * A `round` one has its corners taken off, to eight sides.
   */
  const patches = new Map<Paint, Skin>();
  const patch = (what: Paint, at: Vec3, along: Vec3, wide: number, over: Vec3, high: number, way: Vec3, off = 0.03, deep = Infinity, round = false): boolean => {
    const across = Math.max(1, Math.ceil(wide / 0.45));
    const down = Math.max(1, Math.ceil(high / 0.45));
    const depth: number[] = [];
    for (let j = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++) {
        const [s, t] = [(i / across - 0.5) * wide, (j / down - 0.5) * high];
        const p = [0, 1, 2].map((d) => at[d]! + along[d]! * s + over[d]! * t) as unknown as Vec3;
        const from = p.map((x, d) => (way[d] === 0 ? x : way[d]! > 0 ? hull.min[d]! - 1 : hull.max[d]! + 1)) as unknown as Vec3;
        const hit = hull.meet(from, way, FAR * 2);
        if (hit === undefined) return false;
        // Too far out from what it belongs to, there is something in the way.
        if (Math.abs([0, 1, 2].reduce((sum, d) => sum + (hit.at[d]! - p[d]!) * way[d]!, 0)) > deep) return false;
        // Nothing hangs off an edge.
        if ([0, 1, 2].reduce((sum, d) => sum - hit.facing[d]! * way[d]!, 0) < 0.12) return false;
        depth.push(hit.at[0] * way[0] + hit.at[1] * way[1] + hit.at[2] * way[2]);
      }
    }
    // One corner much further in than the next means the patch has gone over a step.
    if (Math.max(...depth) - Math.min(...depth) > Math.max(wide, high) * 1.3 + 0.3) return false;
    const skin = patches.get(what) ?? new Skin();
    patches.set(what, skin);
    // The box to cut out: the rectangle, as deep as the skin was found to be.
    const [near, far] = [Math.min(...depth) - 0.2, Math.max(...depth) + 0.2];
    const box = [0, 1, 2].map((d) => {
      if (way[d] !== 0) return way[d]! > 0 ? ([near, far] as const) : ([-far, -near] as const);
      const half = (Math.abs(along[d]!) * wide + Math.abs(over[d]!) * high) / 2;
      return [at[d]! - half, at[d]! + half] as const;
    });
    // How far inside each of its edges a point is.
    const edges = box.flatMap(([low, high], d) => [(c: readonly number[]) => c[d]! - low, (c: readonly number[]) => high - c[d]!]);
    if (round) {
      const from = (c: readonly number[], side: Vec3) => [0, 1, 2].reduce((sum, d) => sum + (c[d]! - at[d]!) * side[d]!, 0);
      for (const [s, t] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) edges.push((c) => Math.min(wide, high) * Math.SQRT1_2 - from(c, along) * s - from(c, over) * t);
    }
    const { positions, normals } = hull;
    for (let t = 0; t < positions.length; t += 9) {
      const outside = box.some(([low, high], d) => {
        const [a, b, c] = [positions[t + d]!, positions[t + 3 + d]!, positions[t + 6 + d]!];
        return (a < low && b < low && c < low) || (a > high && b > high && c > high);
      });
      if (outside) continue;
      let shape = [0, 3, 6].map((k) => [positions, normals].flatMap((list) => [0, 1, 2].map((d) => list[t + k + d]!)));
      // Not the far side of something thin.
      if (shape.reduce((sum, c) => sum + c[3]! * way[0] + c[4]! * way[1] + c[5]! * way[2], 0) >= 0) continue;
      for (const inside of edges) {
        const kept: number[][] = [];
        shape.forEach((a, i) => {
          const b = shape[(i + 1) % shape.length]!;
          const [da, db] = [inside(a), inside(b)];
          if (da >= 0) kept.push(a);
          if (da >= 0 !== db >= 0) kept.push(a.map((x, k) => x + ((b[k]! - x) * da) / (da - db)));
        });
        shape = kept;
      }
      for (let k = 1; k + 1 < shape.length; k++) {
        for (const c of [shape[0]!, shape[k]!, shape[k + 1]!]) {
          skin.position.push(c[0]! + c[3]! * off, c[1]! + c[4]! * off, c[2]! + c[5]! * off);
          skin.normal.push(c[3]!, c[4]!, c[5]!);
        }
      }
    }
    return true;
  };

  const middle = (level: number) => level * PITCH + PITCH / 2;
  const edge = (list: readonly ShipCell[], of: (c: ShipCell) => number, sign: 1 | -1) => list.reduce((far, c) => (sign > 0 ? Math.max(far, of(c)) : Math.min(far, of(c))), -Infinity * sign) + (CELL / 2) * sign;
  const mean = (list: readonly ShipCell[], of: (c: ShipCell) => number) => list.reduce((sum, c) => sum + of(c), 0) / list.length;
  const rooms = (wanted: (key: string) => boolean) => cells.filter((c) => wanted(c.key));
  const grouped = <K>(list: readonly ShipCell[], by: (c: ShipCell) => K) => {
    const out = new Map<K, ShipCell[]>();
    for (const c of list) out.set(by(c), [...(out.get(by(c)) ?? []), c]);
    return out;
  };

  // ---------------------------------------------------------------- the bridge

  const bridges = grouped(rooms((k) => k === "bridge"), (c) => c.level);
  const [bridgeLevel, bridge] = [...bridges].sort((a, b) => edge(b[1], (c) => c.u, 1) - edge(a[1], (c) => c.u, 1))[0] ?? [];
  if (bridge !== undefined && bridgeLevel !== undefined) {
    const front = edge(bridge, (c) => c.u, 1);
    const [left, right] = [edge(bridge.filter((c) => c.u > front - 1), (c) => c.v, -1), edge(bridge.filter((c) => c.u > front - 1), (c) => c.v, 1)];
    const wide = Math.min(right - left, 9);
    const centre = (left + right) / 2;
    const panes = Math.max(2, Math.round(wide / 1.1));
    const w = middle(bridgeLevel);
    let seen = 0;
    if (!hull.upright) {
      for (let k = 0; k < panes; k++) {
        const v = centre + ((k + 0.5) / panes - 0.5) * wide;
        // On the slope of the nose where there is one, over the bridge's own front where not.
        if (patch("glass", [front, v, w + 0.42], [0, 1, 0], (wide / panes) * 0.86, UP, 0.42, [-1, 0, 0], 0.035, 7)) seen += 1;
      }
    }
    if (seen === 0) {
      // A bridge back from the front looks out of the roof, or the side.
      for (let k = 0; k < panes; k++) patch("glass", [front - 0.9, centre + ((k + 0.5) / panes - 0.5) * wide, w], [0, 1, 0], (wide / panes) * 0.86, AHEAD, 0.9, [0, 0, -1], 0.035, 1.9);
    }
    for (const side of [-1, 1] as const) {
      const rim = bridge.filter((c) => c.u > front - 4 && Math.abs(c.v - (side > 0 ? right : left)) < 1.5);
      if (rim.length > 0 && style !== "rock") for (const back of [1, 2.1]) patch("glass", [front - back, side > 0 ? right : left, w + 0.42], AHEAD, 0.85, UP, 0.36, [0, -side, 0], 0.035, 2.5);
    }
  }

  // --------------------------------------------- windows, cargo doors, airlocks

  /** The plan's x and y in the ship's directions, by asking where ahead and starboard went. */
  const turn = (x: number, y: number): readonly [number, number] => [x * ax[0] + y * ax[2], x * sz[0] + y * sz[2]];

  /** The cell nearest each side of the ship at every half square along it. */
  const flanks = ([-1, 1] as const).flatMap((side) =>
    [...grouped(cells, (c) => `${c.level},${c.u}`).values()].map((slice) => ({ side, cell: slice.reduce((far, c) => ((c.v - far.v) * side > 0 ? c : far)) })),
  );
  const quarters = new Set(manifest.components.filter((c) => c.group === "accommodation").map((c) => c.key));
  if (style !== "rock") {
    for (const { side, cell } of flanks) {
      if (!quarters.has(cell.key) || cell.u % 1 !== 0.25) continue;
      patch("lit", [cell.u, cell.v, middle(cell.level) + 0.28], AHEAD, 0.42, UP, 0.24, [0, -side, 0], 0.03, 2.5);
    }
  }
  const doors: { side: Vec3; level: number; at: Vec3; along: Vec3; wide: number }[] = [];
  const holds = new Set(["cargo", ...manifest.components.filter((c) => c.carries !== undefined).map((c) => c.key)]);
  // The doors the plan has in its outside walls: into a hold or a hangar, or wide, a cargo door, and otherwise an airlock.
  const locks: { side: Vec3; at: Vec3; along: Vec3; round: boolean }[] = [];
  for (const o of outerDoors(plan)) {
    const [u, v] = turn(o.x, o.y);
    const [du, dv] = turn(...o.out);
    const level = levelOf(plan, o.deck);
    const at: Vec3 = [u, v, middle(level) + hull.liftAt(level, u, v)];
    const side: Vec3 = [-du, -dv, 0];
    const along: Vec3 = du === 0 ? AHEAD : [0, 1, 0];
    if (holds.has(o.room) || o.length >= 2) doors.push({ side, level, at, along, wide: Math.max(0.9, o.length - 0.1) });
    else locks.push({ side, at, along, round: o.iris });
  }
  const drawn = doors.length;
  // With none of those into a hold, there is one wherever a hold or a hangar reaches the side.
  const guessed = !outerDoors(plan).some((o) => holds.has(o.room));
  if (guessed) for (const side of [-1, 1] as const) {
    const runs: ShipCell[][] = [];
    for (const { cell } of flanks.filter((f) => f.side === side && holds.has(f.cell.key)).sort((a, b) => a.cell.level - b.cell.level || a.cell.u - b.cell.u)) {
      const run = runs.at(-1);
      const last = run?.at(-1);
      if (run !== undefined && last !== undefined && last.level === cell.level && cell.u - last.u <= CELL && Math.abs(cell.v - run[0]!.v) < 0.6 && last.key === cell.key) run.push(cell);
      else runs.push([cell]);
    }
    const longest = runs.sort((a, b) => b.length - a.length)[0];
    if (longest === undefined || longest.length * CELL < 3) continue;
    const { level, v } = longest[0]!;
    doors.push({ side: [0, -side, 0], level, at: [mean(longest, (c) => c.u), v, middle(level)], along: AHEAD, wide: Math.min(4, longest.length * CELL - 1) });
  }
  if (guessed) for (const [end, way] of [[1, -1], [-1, 1]] as const) {
    // A hold that runs right to the bow or the stern opens there.
    const levels = grouped(cells, (c) => c.level);
    for (const [level, list] of levels) {
      const tip = edge(list, (c) => c.u, end);
      const last = list.filter((c) => Math.abs(c.u - tip) < CELL && holds.has(c.key));
      if (last.length * CELL < 3 || Math.abs(mean(last, (c) => c.v) - keel) > 2) continue;
      doors.push({ side: [way, 0, 0], level, at: [tip, mean(last, (c) => c.v), middle(level)], along: [0, 1, 0], wide: Math.min(5, last.length * CELL - 1) });
    }
  }
  /**
   * The frame of a door the plan has, shrunk if it must be to fit a hull that
   * curves away, and how to lay the rest of it in there. Where the hull is more
   * roof or belly than side, it lies on that as a ramp does, and where a corner
   * of the ship is cut off, it goes round it.
   */
  const framed = (at: Vec3, along: Vec3, side: Vec3, wide: number, high: number, round = false) => {
    const from = at.map((x, d) => (side[d] === 0 ? x : side[d]! > 0 ? hull.min[d]! - 1 : hull.max[d]! + 1)) as unknown as Vec3;
    const hit = hull.meet(from, side, FAR * 2);
    if (hit === undefined) return undefined;
    const wall = { at, along, over: UP, way: side, deep: BEHIND };
    // Round the corner, where the hull has cut it off and faces more that way.
    const askew = [0, 1, 2].reduce((sum, d) => sum + hit.facing[d]! * along[d]!, 0);
    const turned = (back: number) => ({ at: hit.at.map((x, d) => x + side[d]! * back) as unknown as Vec3, along: side.map(Math.abs) as unknown as Vec3, over: UP, way: along.map((x) => (x === 0 ? 0 : -x * Math.sign(askew))) as unknown as Vec3, deep: 3 });
    const flat = side.map(Math.abs) as unknown as Vec3;
    // In from the edge by `back`, on the roof or the belly.
    const ramp = (back: number, up: 1 | -1) => ({ at: hit.at.map((x, d) => x + side[d]! * back) as unknown as Vec3, along, over: flat, way: [0, 0, -up] as Vec3, deep: 2.5 });
    const slope = hit.facing[2] > 0 ? 1 : -1;
    const aside = [-0.7, 0.7].map((by) => ({ ...wall, at: at.map((x, d) => x + along[d]! * by) as unknown as Vec3 }));
    const lies = [wall, ...aside, turned(0), turned(1.5), turned(3), ramp(0, slope), ramp(high / 2 + 0.2, slope), ramp(high / 2 + 0.2, slope > 0 ? -1 : 1)];
    if (Math.abs(hit.facing[2]) > 0.7) lies.unshift(ramp(0, slope));
    else if (Math.abs(askew) > 0.8) lies.unshift(turned(0));
    for (const lie of lies) {
      for (const size of [1, 0.8, 0.6]) {
        const put = (what: Paint, right: number, up: number, w: number, h: number, off: number) =>
          patch(what, lie.at.map((x, d) => x + (lie.along[d]! * right + lie.over[d]! * up) * size) as unknown as Vec3, lie.along, w * size, lie.over, h * size, lie.way, off, lie.deep, round);
        if (put("stripe", 0, 0, wide, high, 0.02)) return put;
      }
    }
    return undefined;
  };
  for (const [n, d] of doors.entries()) {
    const leaves = Math.max(2, Math.round(d.wide));
    const each = d.wide / leaves;
    const put = n < drawn ? framed(d.at, d.along, d.side, d.wide + 0.3, 1.5) : undefined;
    if (n < drawn ? put === undefined : !patch("stripe", d.at, d.along, d.wide + 0.3, UP, 1.5, d.side, 0.02, 3)) continue;
    for (let k = 0; k < leaves; k++) {
      const off = (k + 0.5) * each - d.wide / 2;
      if (put !== undefined) put("metal", off, 0, each - 0.07, 1.26, 0.05);
      else patch("metal", d.at.map((x, i) => x + d.along[i]! * off) as unknown as Vec3, d.along, each - 0.07, UP, 1.26, d.side, 0.05, 3);
    }
  }
  for (const { side, at, along, round } of locks) {
    const [wide, high] = round ? [1.15, 1.15] : [0.95, 1.4];
    const put = framed(at, along, side, wide, high, round);
    put?.("metal", 0, 0, wide - 0.24, high - 0.24, 0.05);
    // An iris has its eye in the middle, and a door a small window at head height.
    if (round) put?.("dark", 0, 0, 0.3, 0.3, 0.07);
    else put?.("glass", 0, 0.28, 0.3, 0.24, 0.07);
  }

  // ------------------------------------------------------------------ the drives

  const thrusters = rooms((k) => k === "manoeuvre" || k === "reaction" || k === "highBurn");
  const engines = thrusters.length > 0 ? thrusters : rooms((k) => k === "jump" || k === "powerPlant");
  const bells: { v: number; w: number; r: number; u?: number }[] = [];
  if (hull.upright) {
    const [a, b, c, d] = [edge(engines, (x) => x.u, -1), edge(engines, (x) => x.u, 1), edge(engines, (x) => x.v, -1), edge(engines, (x) => x.v, 1)];
    const r = Math.max(0.7, Math.min(b - a, d - c) * 0.2);
    for (const [s, t] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) bells.push({ u: (a + b) / 2 + s * r * 1.15, v: (c + d) / 2 + t * r * 1.15, w: 0, r });
  } else {
    // Decks with drives one over the other share their bells.
    const rows: { from: number; to: number; low: number; high: number }[] = [];
    for (const [level, list] of [...grouped(engines, (c) => c.level)].sort((a, b) => a[0] - b[0])) {
      const vs = [...new Set(list.map((c) => c.v))].sort((a, b) => a - b);
      let start = vs[0]!;
      vs.forEach((v, i) => {
        if (vs[i + 1] !== undefined && vs[i + 1]! - v <= 1.01) return;
        const run = { from: start - CELL / 2, to: v + CELL / 2, low: level, high: level };
        start = vs[i + 1] ?? 0;
        const under = rows.find((r) => r.high === level - 1 && Math.min(r.to, run.to) - Math.max(r.from, run.from) > Math.min(r.to - r.from, run.to - run.from) * 0.6);
        if (under === undefined) rows.push(run);
        else Object.assign(under, { from: Math.min(under.from, run.from), to: Math.max(under.to, run.to), high: level });
      });
    }
    for (const run of rows) {
      const wide = run.to - run.from;
      const tall = (run.high - run.low + 1) * PITCH;
      const most = Math.min(tall * 0.4, 1.9);
      const many = Math.max(1, Math.min(6, Math.round(wide / (most * 2.5))));
      const r = Math.min(most, (wide / many) * 0.44);
      if (r < 0.3) continue;
      for (let k = 0; k < many; k++) bells.push({ v: run.from + ((k + 0.5) / many) * wide, w: (middle(run.low) + middle(run.high)) / 2, r });
    }
  }
  for (const { u, v, w, r } of bells) {
    const hit = u === undefined ? hull.meet([hull.min[0] - 1, v, w], AHEAD, FAR * 2) : hull.meet([u, v, hull.min[2] - 1], UP, FAR);
    if (hit === undefined) continue;
    // Built with its mouth towards +y, then laid down to point astern, or turned over to point down.
    const bell = new Group();
    bell.name = "Drive";
    bell.position.set(...local(hit.at));
    bell.rotation.z = u === undefined ? Math.PI / 2 : Math.PI;
    const deep = r * 0.95;
    add(new CylinderGeometry(r, r * 0.74, deep, 28, 1, true).translate(0, deep / 2 - r * 0.25, 0), "dark", "Bell", bell);
    add(new CylinderGeometry(r * 1.06, r * 1.06, r * 0.16, 28, 1, true).translate(0, deep - r * 0.3, 0), "metal", "Rim", bell);
    add(new CylinderGeometry(r * 0.78, r * 0.78, 0.05, 28).translate(0, r * 0.12, 0), "drive", "Glow", bell);
    frame.add(bell);
  }

  // Slatted vents over the engines.
  const plant = rooms((k) => k === "powerPlant" || k === "manoeuvre" || k === "jump");
  if (plant.length > 0 && !plain) {
    const wide = Math.min(3, Math.max(1.2, (edge(plant, (c) => c.v, 1) - edge(plant, (c) => c.v, -1)) * 0.18));
    const stern = edge(plant, (c) => c.u, -1);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) patch("dark", [stern + 2.2 + k * 0.62, keel + side * wide * 1.35, 0], [0, 1, 0], wide, AHEAD, 0.34, [0, 0, -1], 0.03);
    }
  }

  // ------------------------------------------------------------------- the guns

  const labels = new Map(manifest.components.map((c) => [c.key, c.label]));
  for (const m of mounts(plan, manifest.components)) {
    const [u, v] = turn(m.x, m.y);
    const level = cells.find((c) => c.deck === m.deck)?.level ?? 0;
    const here = cells.filter((c) => c.level === level).reduce((a, b) => (Math.hypot(a.u - u, a.v - v) <= Math.hypot(b.u - u, b.v - v) ? a : b));
    const label = labels.get(here.key) ?? "";
    if (/screen|damper|globe|point defence/i.test(label)) continue;
    const heavy = /barbette|cannon|bay|spinal/i.test(label);
    const barrels = heavy ? 1 : /triple/i.test(label) ? 3 : /single|fixed/i.test(label) ? 1 : 2;
    const r = Math.max(0.45, m.radius);
    const lift = hull.liftAt(level, u, v);
    const w = middle(level) + lift;
    // A gun out on a wing's tip, or at the bow, is built into it and fires past its leading edge.
    const reach = Math.max(...cells.filter((c) => c.level === level && Math.abs(c.v - v) < 0.6).map((c) => c.u));
    const outboard = Math.abs(v - keel) > (edge(cells, (c) => Math.abs(c.v - keel), 1)) * 0.72;
    if (heavy && (outboard || lift !== 0) && reach - u < 4) {
      const hit = hull.meet([hull.max[0] + 1, v, w], [-1, 0, 0], FAR * 2);
      if (hit !== undefined) {
        const long = Math.max(3, r * 4.5);
        const gun = new Group();
        gun.name = "Heavy gun";
        gun.position.set(...local([hit.at[0], v, w]));
        gun.rotation.z = -Math.PI / 2;
        add(new CylinderGeometry(r * 0.3, r * 0.44, long, 18).translate(0, long / 2 - 0.8, 0), "dark", "Barrel", gun);
        add(new CylinderGeometry(r * 0.46, r * 0.42, r * 0.7, 18).translate(0, long - 0.9, 0), "metal", "Muzzle", gun);
        add(new CylinderGeometry(r * 0.6, r * 0.75, r * 0.8, 18).translate(0, 0, 0), "metal", "Collar", gun);
        frame.add(gun);
        continue;
      }
    }
    const above = hull.meet([u, v, hull.max[2] + 1], [0, 0, -1], FAR);
    const below = hull.meet([u, v, hull.min[2] - 1], UP, FAR);
    const onTop = above !== undefined && above.at[2] <= w + PITCH * 1.45;
    const under = below !== undefined && below.at[2] >= w - PITCH * 0.75;
    const turret = new Group();
    turret.name = "Turret";
    if (onTop || !under) {
      if (above === undefined) continue;
      turret.position.set(...local([u, v, above.at[2] - 0.08]));
    } else {
      turret.position.set(...local([u, v, below.at[2] + 0.08]));
      turret.scale.y = -1;
    }
    add(new CylinderGeometry(r * 1.02, r * 1.12, r * 0.34, 28).translate(0, r * 0.14, 0), "metal", "Ring", turret);
    add(new SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.72, 1).translate(0, r * 0.28, 0), "hull", "Dome", turret);
    for (let k = 0; k < barrels; k++) {
      const long = r * (heavy ? 3 : 2.1);
      const thick = r * (heavy ? 0.2 : 0.1);
      add(new CylinderGeometry(thick * 0.8, thick, long, 12).rotateZ(-Math.PI / 2).translate(long / 2 + r * 0.45, r * 0.55, (k - (barrels - 1) / 2) * r * 0.5), "dark", "Barrel", turret);
    }
    frame.add(turret);
  }

  // ------------------------------------------------------------- odds and ends

  const sensors = rooms((k) => k === "sensors");
  if (sensors.length > 0) {
    const at: Vec3 = [mean(sensors, (c) => c.u), mean(sensors, (c) => c.v), hull.max[2] + 1];
    const hit = hull.meet(at, [0, 0, -1], FAR);
    if (hit !== undefined && hit.facing[2] > 0.6) {
      add(new SphereGeometry(0.55, 24, 12).scale(1, 0.6, 1), "metal", "Sensor dome").position.set(...local(hit.at));
      add(new CylinderGeometry(0.03, 0.05, 1.5, 8).translate(0, 0.75, 0), "dark", "Aerial").position.set(...local([hit.at[0] - 0.7, hit.at[1], hit.at[2] - 0.05]));
    }
  }
  if (style === "industrial") {
    // Pipes, tanks and boxes bolted wherever there is flat plate to take them.
    let seed = Math.round(cells.length * 7 + 13);
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const roof = [...new Map(cells.map((c) => [`${c.u},${c.v}`, c])).values()];
    const guns = mounts(plan, manifest.components).map((m) => turn(m.x, m.y));
    for (let n = 0; n < Math.min(70, roof.length / 18); n++) {
      const c = roof[Math.floor(next() * roof.length)]!;
      if (guns.some(([u, v]) => Math.hypot(u - c.u, v - c.v) < 2.6)) continue;
      const [long, wide, tall] = [0.5 + next() * 2, 0.4 + next() * 1.1, 0.15 + next() * 0.4];
      const hits = [-0.5, 0.5].flatMap((s) => [-0.5, 0.5].map((t) => hull.meet([c.u + s * long, c.v + t * wide, hull.max[2] + 1], [0, 0, -1], FAR)));
      if (hits.some((h) => h === undefined || Math.abs(h.at[2] - hits[0]!.at[2]) > 0.05)) continue;
      const tank = next() < 0.35;
      const shape = tank ? new CylinderGeometry(tall * 0.9, tall * 0.9, long, 16).rotateZ(Math.PI / 2) : new BoxGeometry(long, tall, wide);
      add(shape, tank ? "metal" : next() < 0.5 ? "belly" : "dark", "Plant").position.set(...local([c.u, c.v, hits[0]!.at[2] + (tank ? tall * 0.55 : tall / 2)]));
    }
  }

  for (const [what, skin] of patches) add(skin.geometry(hull), what, made[what].name, root).castShadow = false;
  // Laid down for good, so an exported model needs no odd frame of its own.
  frame.matrixWorldNeedsUpdate = true;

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
