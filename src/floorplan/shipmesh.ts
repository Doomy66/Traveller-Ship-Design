/**
 * The ship from outside as bare numbers, for a game with an engine of its own:
 * `exterior.ts`'s model in as few pieces as it can be drawn in, light enough
 * to show several at once. TravellerOne reads this. FloorPlanSpec 14.8.
 *
 * Needs no page, so it can be worked out in a worker.
 */

import type { BufferAttribute } from "three";
import { Matrix4, Mesh, type MeshStandardMaterial, Vector3 } from "three";
import { buildExterior } from "./exterior";
import type { Manifest } from "./manifest";
import type { FloorPlan, HullStyle } from "./plan";

/** Metres to a square. FP 2.1. */
const METRES = 1.5;

/** How finely a hull is measured for a game, against 1 in the designer. */
const DETAIL = 0.25;

/**
 * Triangles that are drawn together. Three numbers to a corner's place and
 * normal and four to its colour, which is linear, not sRGB. Every triangle is
 * wound so that (b - a) x (c - a) points out of the ship.
 */
export interface ShipPart {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colours: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * In metres, with x to starboard, y up and z ahead, so the frame is left-handed.
 * A ship that stands on her drives is laid down to fly nose first.
 */
export interface ShipMesh {
  readonly style: HullStyle;
  /** The hull plates. `panels.ts` is laid over them by their uvs. */
  readonly plates?: ShipPart;
  /** Everything else that takes the light. */
  readonly fittings?: ShipPart;
  /** What gives its own light: windows and drives. Colours go past 1 where they should glow. */
  readonly lights?: ShipPart;
}

/** Gathers corners into one part, sharing any that are the same. */
class Gather {
  private readonly at = new Map<string, number>();
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colours: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  private corner(p: Vector3, n: Vector3, colour: readonly number[], uv: readonly [number, number]): number {
    const key = [p.x, p.y, p.z, n.x, n.y, n.z, ...uv, ...colour].map((x) => Math.round(x * 500)).join();
    let i = this.at.get(key);
    if (i === undefined) {
      i = this.at.size;
      this.at.set(key, i);
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.colours.push(...colour, 1);
      this.uvs.push(...uv);
    }
    return i;
  }

  add(mesh: Mesh, place: Matrix4, colour: readonly number[], bothSides: boolean): void {
    const { position, normal, uv } = mesh.geometry.attributes as Record<string, BufferAttribute | undefined>;
    const index = mesh.geometry.index;
    if (position === undefined || normal === undefined) return;
    const [e, f] = [new Vector3(), new Vector3()];
    for (let t = 0; t + 2 < (index?.count ?? position.count); t += 3) {
      const corners = [0, 1, 2].map((k) => {
        const i = index?.getX(t + k) ?? t + k;
        return {
          p: new Vector3().fromBufferAttribute(position, i).applyMatrix4(place),
          n: new Vector3().fromBufferAttribute(normal, i).transformDirection(place),
          uv: [uv?.getX(i) ?? 0, uv?.getY(i) ?? 0] as const,
        };
      });
      const [a, b, c] = corners as [(typeof corners)[number], (typeof corners)[number], (typeof corners)[number]];
      const face = e.subVectors(b.p, a.p).cross(f.subVectors(c.p, a.p));
      if (face.lengthSq() < 1e-12) continue;
      const ordered = face.dot(a.n) + face.dot(b.n) + face.dot(c.n) >= 0 ? [a, b, c] : [a, c, b];
      const [i, j, k] = ordered.map((x) => this.corner(x.p, x.n, colour, x.uv)) as [number, number, number];
      if (i !== j && j !== k && k !== i) this.indices.push(i, j, k);
      if (bothSides) {
        const [x, y, z] = ordered.map((o) => this.corner(o.p, o.n.clone().negate(), colour, o.uv)) as [number, number, number];
        if (x !== y && y !== z && z !== x) this.indices.push(x, z, y);
      }
    }
  }

  get part(): ShipPart | undefined {
    if (this.indices.length === 0) return undefined;
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      colours: new Float32Array(this.colours),
      uvs: new Float32Array(this.uvs),
      indices: new Uint32Array(this.indices),
    };
  }
}

/** The ship ready to draw, or nothing when nothing is laid out. */
export function shipMesh(plan: FloorPlan, manifest: Manifest, detail = DETAIL): ShipMesh | undefined {
  const outside = buildExterior(plan, manifest, detail);
  if (outside === undefined) return undefined;
  const { hull, root } = outside;
  root.updateMatrixWorld(true);
  const [o, ahead, starboard, up] = ([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((v) => new Vector3(...hull.toPlan(v)));
  for (const v of [ahead!, starboard!, up!]) v.sub(o!);
  const axes = hull.upright ? ([starboard!, ahead!.negate(), up!] as const) : ([starboard!, up!, ahead!] as const);
  const turn = new Matrix4().makeBasis(...axes).setPosition(o!).invert().premultiply(new Matrix4().makeScale(METRES, METRES, METRES));

  const [plates, fittings, lights] = [new Gather(), new Gather(), new Gather()];
  root.traverse((thing) => {
    if (!(thing instanceof Mesh)) return;
    const paint = thing.material as MeshStandardMaterial;
    const place = turn.clone().multiply(thing.matrixWorld);
    // Whatever has a glow of its own is a light.
    const glow = paint.emissive.clone().multiplyScalar(paint.emissiveIntensity);
    if (glow.r + glow.g + glow.b > 0) lights.add(thing, place, [glow.r, glow.g, glow.b], false);
    else {
      const plated = hull.style !== "rock" && (paint.name === "Hull" || paint.name === "Belly");
      (plated ? plates : fittings).add(thing, place, [paint.color.r, paint.color.g, paint.color.b], thing.name === "Bell");
    }
  });
  outside.dispose();
  const parts = { plates: plates.part, fittings: fittings.part, lights: lights.part };
  return { style: hull.style, ...(Object.fromEntries(Object.entries(parts).filter(([, p]) => p !== undefined)) as Omit<ShipMesh, "style">) };
}
