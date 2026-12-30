/**
 * What a ship from outside is made of: triangles gathered into a skin, the line
 * painted round it, and its paints. FloorPlanSpec 14.6. `exterior.ts` puts it
 * round the shape `hull.ts` finds, and `sphere.ts` round a ball.
 */

import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import type { Hull, Vec3 } from "./hull";
import { heavilyArmed } from "./hull";
import type { Manifest } from "./manifest";
import { drawPanels, PANEL_PIXELS } from "./panels";
import type { FloorPlan, HullStyle } from "./plan";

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
export const LINE = 0.13;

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
export class Skin {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  /** Turned to the plan's directions, with every triangle wound to face the way its corners do. */
  geometry(hull: Pick<Hull, "toPlan">): BufferGeometry {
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
export function painted(hull: Pick<Hull, "positions" | "normals" | "heights" | "keel">): readonly [Skin, Skin, Skin] {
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

/** Everything a ship is painted with, and the panels, which want throwing away with it. */
export function paints(manifest: Manifest, plan: FloorPlan, style: HullStyle) {
  const paint = { ...paintFor(manifest, style), ...plan.exterior };
  const seams = panels();
  const plain = style === "rock";
  return {
    seams,
    made: {
      hull: new MeshStandardMaterial({ name: "Hull", color: paint.hull, map: plain ? null : seams, roughness: 0.62, metalness: 0.12 }),
      belly: new MeshStandardMaterial({ name: "Belly", color: new Color(paint.hull).multiplyScalar(plain ? 1 : 0.5), map: plain ? null : seams, roughness: 0.7, metalness: 0.12 }),
      stripe: new MeshStandardMaterial({ name: "Stripe", color: paint.stripe, roughness: 0.55 }),
      metal: new MeshStandardMaterial({ name: "Metal", color: "#767b84", roughness: 0.45, metalness: 0.4 }),
      dark: new MeshStandardMaterial({ name: "Dark metal", color: "#30343b", roughness: 0.5, metalness: 0.35, side: DoubleSide }),
      glass: new MeshStandardMaterial({ name: "Glass", color: "#0d1a29", emissive: "#274866", emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.5 }),
      lit: new MeshStandardMaterial({ name: "Lit windows", color: "#e8c98d", emissive: "#ffc46b", emissiveIntensity: 0.85 }),
      drive: new MeshStandardMaterial({ name: "Drive glow", color: "#cfe6ff", emissive: "#7fbcff", emissiveIntensity: 2.2 }),
    },
  };
}
export type Paint = keyof ReturnType<typeof paints>["made"];
