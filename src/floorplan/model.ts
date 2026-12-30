/**
 * The floor plan in the round. FloorPlanSpec section 13.
 *
 * Each deck is its own drawing laid flat as a floor, with its walls stood up
 * on it, and the decks are stacked on the grid they already share. The screen
 * holds where the camera is and how far apart the decks are pulled, and
 * nothing about the ship; the plan arrives through the same host the floor
 * plan screen uses. Only this file knows about Three.js, and it is fetched
 * only when the screen is first opened.
 *
 * One square of the plan is one unit. North on the plan is -z, and up is +y.
 */

import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./model.css";
import { formatSquares } from "./check";
import { download, embedded, floorDocument, rasterise } from "./export";
import { bounds, regions, tallyOf } from "./geometry";
import type { Outside } from "./exterior";
import { buildExterior } from "./exterior";
import { styleFor } from "./hull";
import { onlyBall } from "./sphere";
import { paintFor } from "./skin";
import type { Cell, Exterior, FloorPlan, HullStyle } from "./plan";
import { CELL, cornersOf, CORRIDOR, edgeEnds, HULL_STYLES, isBare, isSlanted, keyOf, LONGEST_NOSE, pieceAt, squaresIn, STEEPEST_WING, withoutPieces } from "./plan";
import type { Palette } from "./render";
import { looksFor, PAPER } from "./render";
import { deckCells, heading, levelOf, mounts, rectangles, shafts, wallRuns } from "./solid";
import type { FloorPlanHost } from "./view";

export interface ModelView {
  /** Build the model again if the plan or the design has changed, and draw it. */
  refresh(): void;
  /** Bring the whole ship into view the next time it is drawn. */
  fit(): void;
}

/** Floors bright enough to be lit, with the symbols' black line art still reading over them. */
const MODEL: Palette = {
  ...PAPER,
  background: "#f4f5f7",
  label: "#14161a",
  floor: {
    engineering: "#d9925f",
    fuel: "#5f9fca",
    command: "#947dd6",
    weapons: "#d3686b",
    craft: "#66b184",
    accommodation: "#d0b75d",
    systems: "#62adbc",
    cargo: "#ac967d",
    corridor: "#c6cbd3",
    orphan: "#c08484",
  },
};

/** From one floor to the next: three metres, which is two squares. FP 13.3. */
const PITCH = 2;
const SLAB = 0.12;
/** Pixels to the square on a floor, less on a deck too long for the texture a browser will take. */
const FLOOR_SCALE = 64;
const MAX_TEXTURE = 4096;
/** Decks past which only those asked for are built: a dreadnought's would take minutes, and more memory than there is. */
const MOST_BUILT = 24;
/** Decks at the finest there is that a graphics card is asked to hold between them. */
const FINEST = 12;
/** The plan's square in metres, which is what an exported model is measured in. */
const METRES = 1.5;

/** Boxes gathered into one shape, so a deck's walls are one thing to draw rather than hundreds. */
class Boxes {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly index: number[] = [];

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const face = (n: readonly [number, number, number], ...corners: (readonly [number, number, number])[]) => {
      const at = this.position.length / 3;
      for (const c of corners) {
        this.position.push(...c);
        this.normal.push(...n);
      }
      this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    };
    face([0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    face([0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    face([0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    face([0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    face([1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    face([-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  }

  /** An upright block on any flat shape whose corners go clockwise on the plan. */
  prism(corners: readonly (readonly [number, number])[], y0: number, y1: number): void {
    const cap = (y: number, up: 1 | -1, round: typeof corners) => {
      const at = this.position.length / 3;
      for (const [x, z] of round) {
        this.position.push(x, y, z);
        this.normal.push(0, up, 0);
      }
      for (let i = 1; i + 1 < round.length; i++) this.index.push(at, at + i, at + i + 1);
    };
    cap(y1, 1, [...corners].reverse());
    cap(y0, -1, corners);
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % corners.length]!;
      const long = Math.hypot(bx - ax, bz - az);
      const at = this.position.length / 3;
      this.position.push(ax, y0, az, ax, y1, az, bx, y1, bz, bx, y0, bz);
      for (let k = 0; k < 4; k++) this.normal.push((bz - az) / long, 0, (ax - bx) / long);
      this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    });
  }

  /** A block along a line from one point to another, so thick each side of it and running on past both ends. */
  along([ax, az]: readonly [number, number], [bx, bz]: readonly [number, number], half: number, past: number, y0: number, y1: number): void {
    const long = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
    const corner = (end: 0 | 1, side: number): [number, number] => {
      const on = end === 0 ? -past : long + past;
      return [ax + ux * on - uz * half * side, az + uz * on + ux * half * side];
    };
    this.prism([corner(0, -1), corner(1, -1), corner(1, 1), corner(0, 1)], y0, y1);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** Flat ground over some cells, with the deck's drawing stretched over the deck's bounds. */
function flat(cells: readonly Cell[], over: { x: number; y: number; w: number; h: number }): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const lay = (corners: readonly (readonly [number, number])[]) => {
    const at = position.length / 3;
    for (const [x, y] of corners) {
      position.push(x, 0, y);
      normal.push(0, 1, 0);
      uv.push((x - over.x) / over.w, 1 - (y - over.y) / over.h);
    }
    for (let i = 1; i + 1 < corners.length; i++) index.push(at, at + i, at + i + 1);
  };
  for (const r of rectangles(cells)) {
    lay([
      [r.x, r.y + r.h],
      [r.x + r.w, r.y + r.h],
      [r.x + r.w, r.y],
      [r.x, r.y],
    ]);
  }
  for (const cell of cells) if (cell[2] !== undefined) lay(cornersOf([cell[0], cell[1], cell[2]]).reverse());
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

const STYLE_NAMES: Readonly<Record<HullStyle, string>> = {
  boxy: "Boxy",
  industrial: "Industrial",
  angular: "Angular",
  dart: "Dart",
  smooth: "Smooth",
  organic: "Organic",
  sphere: "Sphere",
  rock: "Asteroid",
};

/** A short piece of the page. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
}

/** Built once per plan: a group to each deck, and the parts the sliders move. */
interface Model {
  readonly root: Group;
  readonly decks: readonly Group[];
  readonly floors: readonly Mesh[];
  /** Built one square high and stretched to the height wanted. */
  readonly standing: readonly Mesh[];
  /** Turrets' heads, which ride on top of the walls. */
  readonly heads: readonly Group[];
  readonly shafts: readonly { readonly mesh: Mesh; readonly deck: number }[];
}

export function renderModel(holder: HTMLElement, host: Pick<FloorPlanHost, "manifest" | "plan" | "setPlan">): ModelView {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const scene = new Scene();
  scene.background = new Color("#0e1116");
  const camera = new PerspectiveCamera(35, 1, 0.1, 2000);
  const sun = new DirectionalLight("#fff4e2", 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(new HemisphereLight("#dfe8ff", "#3a3f4a", 1.7), sun, sun.target);
  const controls = new OrbitControls(camera, renderer.domElement);

  const hull = new MeshStandardMaterial({ name: "Hull", color: "#76808f", roughness: 0.55, metalness: 0.25 });
  const inner = new MeshStandardMaterial({ name: "Walls", color: "#dfe3ea", roughness: 0.85 });
  const doors = new MeshStandardMaterial({ name: "Doors", color: "#e0b341", roughness: 0.6 });
  const metal = new MeshStandardMaterial({ name: "Mounts", color: "#a9b1bd", roughness: 0.4, metalness: 0.35 });
  const barrel = new MeshStandardMaterial({ name: "Barrels", color: "#3c424d", roughness: 0.45, metalness: 0.4 });
  const shaft = new MeshStandardMaterial({ name: "Shafts", color: "#e0b341", transparent: true, opacity: 0.45, depthWrite: false });
  const glow = new MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.38, depthWrite: false });

  // ------------------------------------------------------------ what is shown

  let model: Model | undefined;
  /** The ship from outside, which is what the screen opens on. */
  let outside: Outside | undefined;
  let outsideOf: { plan: FloorPlan; manifest: FloorPlanHost["manifest"] } | undefined;
  let exterior = true;
  let built: { plan: FloorPlan; manifest: FloorPlanHost["manifest"]; names: boolean; pieces: boolean; decks: string } | undefined;
  /** The ship whose decks were last hidden to begin with, being too many to build. */
  let startedOn: string | undefined;
  let building = 0;
  let wantFit = true;
  let gap = 2.5;
  let wallHeight = 1.1;
  let names = true;
  let pieces = true;
  const hidden = new Set<number>();
  let lit: { mesh: Mesh; key: string } | undefined;

  // ----------------------------------------------------------------- the page

  const canvas = el("div", { className: "md-canvas" });
  const tip = el("div", { className: "md-tip", hidden: true });
  const message = el("p", { className: "md-message", hidden: true });
  canvas.append(renderer.domElement, tip, message);

  const button = (text: string, title: string, click: () => void) => {
    const made = el("button", { type: "button", textContent: text, title });
    made.addEventListener("click", click);
    return made;
  };
  const slider = (label: string, min: number, max: number, value: number, set: (v: number) => void) => {
    const input = el("input", { type: "range", min: String(min), max: String(max), step: "0.05", value: String(value) });
    input.addEventListener("input", () => {
      set(Number(input.value));
      arrange();
      draw();
    });
    return el("label", { className: "md-slider" }, el("span", {}, label), input);
  };
  const tick = (label: string, on: boolean, set: (on: boolean) => void) => {
    const input = el("input", { type: "checkbox", checked: on });
    input.addEventListener("change", () => set(input.checked));
    return el("label", { className: "md-tick" }, input, label);
  };

  const deckList = el("div", { className: "md-decks" });
  /** Which way up the decks go, saved with the ship. */
  const putFirst = (at: "top" | "bottom") => {
    const { firstDeck, ...rest } = host.plan;
    if ((firstDeck ?? "top") === at) return;
    host.setPlan(at === "top" ? rest : { ...rest, firstDeck: at });
    view.refresh();
  };
  const orderName = el("span");
  const atTop = button("Top", "The first deck is the top one, and the rest go under it", () => putFirst("top"));
  const atBottom = button("Bottom", "The first deck is the lowest, and the rest go over it", () => putFirst("bottom"));
  const order = el("div", { className: "md-order" }, orderName, el("div", { className: "md-row" }, atTop, atBottom));
  const light = (made: HTMLButtonElement, on: boolean) => {
    made.classList.toggle("on", on);
    made.setAttribute("aria-pressed", String(on));
  };
  const exportButton = button("Export GLB", "Save what is on show as a model for Blender and other 3D software, in metres", () => void exportModel());

  /** Change what the ship looks like from outside, which is saved with its plan. */
  const choose = (change: { [K in keyof Exterior]: Exterior[K] | undefined }) => {
    const { exterior: before, ...rest } = host.plan;
    const next = Object.fromEntries(Object.entries({ ...before, ...change }).filter(([, v]) => v !== undefined)) as Exterior;
    host.setPlan(Object.keys(next).length === 0 ? rest : { ...rest, exterior: next });
    view.refresh();
  };
  const styles = el("select", { title: "How the hull is shaped round the floor plan" });
  styles.addEventListener("change", () => choose({ style: styles.value === "" ? undefined : (styles.value as HullStyle) }));
  const bend = el("input", { type: "range", min: String(-STEEPEST_WING), max: String(STEEPEST_WING), step: "2" });
  const bendText = el("span");
  bend.addEventListener("input", () => (bendText.textContent = degrees(Number(bend.value))));
  bend.addEventListener("change", () => choose({ wings: Number(bend.value) }));
  const degrees = (v: number) => (v === 0 ? "Wings flat" : `Wings ${v > 0 ? "up" : "down"} ${Math.abs(v)}°`);
  const wingRow = el("div", {}, el("label", { className: "md-slider" }, bendText, bend), button("Set the wings for me", "Bend each deck's wings the way its place in the ship suggests", () => choose({ wings: undefined })));
  const reach = el("input", { type: "range", min: "0", max: String(LONGEST_NOSE), step: "1" });
  const reachText = el("span");
  const noseWords = (v: number) => (v === 0 ? "No nose" : `Nose ${v}%`);
  reach.addEventListener("input", () => (reachText.textContent = noseWords(Number(reach.value))));
  reach.addEventListener("change", () => choose({ nose: Number(reach.value) }));
  const noseRow = el("div", {}, el("label", { className: "md-slider", title: "How far the nose stands out ahead of the rooms, for the ship's length" }, reachText, reach), button("Set the nose for me", "The length that suits the style", () => choose({ nose: undefined })));
  const split = el("input", { type: "checkbox" });
  split.addEventListener("change", () => choose({ split: split.checked ? true : undefined }));
  const splitRow = el("label", { className: "md-tick", title: "Each deck's wings bend by themselves, even where the floor plan has decks one over the other" }, split, "Split wings");
  const evenly = el("input", { type: "checkbox" });
  evenly.addEventListener("change", () => choose({ lopsided: evenly.checked ? undefined : true }));
  const colour = (which: "hull" | "stripe") => {
    const input = el("input", { type: "color" });
    input.addEventListener("change", () => choose({ [which]: input.value }));
    return input;
  };
  const [hullColour, stripeColour] = [colour("hull"), colour("stripe")];

  const outsideTab = button("Exterior", "The ship from outside", () => show(true));
  const insideTab = button("Decks", "The decks, with the hull off", () => show(false));
  const outsideControls = el(
    "div",
    {},
    el("h2", {}, "Hull"),
    el("label", { className: "md-slider" }, "Style", styles),
    noseRow,
    wingRow,
    splitRow,
    el("label", { className: "md-tick", title: "Off, the hull follows the plan exactly on each side" }, evenly, "Same on both sides"),
    el("div", { className: "md-row" }, el("label", { className: "md-colour" }, hullColour, "Hull"), el("label", { className: "md-colour" }, stripeColour, "Stripe"), button("Reset", "Back to the style's own colours", () => choose({ hull: undefined, stripe: undefined }))),
  );
  const side = el(
    "aside",
    { className: "md-side" },
    el("div", { className: "md-row md-tabs" }, outsideTab, insideTab),
    el("h2", {}, "View"),
    el(
      "div",
      { className: "md-row" },
      button("Aft", "From above and behind", () => look([-0.45, 0.8, -1])),
      button("Fore", "From above and ahead", () => look([0.5, 0.45, 1])),
      button("Side", "From the side", () => look([1, 0.12, 0])),
      button("Top", "From straight above", () => look([0, 1, -0.001])),
    ),
    outsideControls,
  );
  const insideControls = el(
    "div",
    {},
    slider("Decks apart", 0, 10, gap, (v) => (gap = v)),
    slider("Wall height", 0.1, PITCH - SLAB, wallHeight, (v) => (wallHeight = v)),
    tick("Room names", names, (on) => {
      names = on;
      view.refresh();
    }),
    tick("Furniture", pieces, (on) => {
      pieces = on;
      view.refresh();
    }),
    el("h2", {}, "Decks"),
    deckList,
  );
  const hint = el("p", { className: "md-hint" });
  side.append(insideControls, order, el("h2", {}, "Take it away"), exportButton, hint);
  holder.replaceChildren(el("div", { className: "md" }, canvas, side));

  /** Change between the ship from outside and its decks. */
  function show(out: boolean): void {
    exterior = out;
    wantFit = true;
    view.refresh();
  }

  function putOutside(): void {
    arrange();
    if (wantFit && outside !== undefined) fitNow();
    draw();
  }

  function drawControls(): void {
    outsideTab.classList.toggle("on", exterior);
    insideTab.classList.toggle("on", !exterior);
    outsideControls.hidden = !exterior;
    insideControls.hidden = exterior;
    hint.textContent = matchMedia("(pointer: coarse)").matches
      ? `One finger turns it, two move it and zoom.${exterior ? "" : " Tap a room for its name."}`
      : `Drag to turn, right drag to move, wheel to zoom.${exterior ? "" : " Point at a room for its name."}`;
    const { plan, manifest } = host;
    const chosen = plan.exterior ?? {};
    const own = styleFor(manifest);
    styles.replaceChildren(el("option", { value: "", textContent: `From the design (${STYLE_NAMES[own]})` }), ...HULL_STYLES.map((s) => el("option", { value: s, textContent: STYLE_NAMES[s] })));
    styles.value = chosen.style ?? "";
    // Too big for any other shape to be worked out.
    const ball = outside !== undefined && outside.hull.style === "sphere" && onlyBall(plan);
    if (ball) styles.value = "sphere";
    styles.disabled = ball;
    evenly.parentElement!.hidden = styles.value === "sphere";
    const paint = { ...paintFor(manifest, chosen.style ?? own), ...chosen };
    hullColour.value = paint.hull;
    stripeColour.value = paint.stripe;
    evenly.checked = chosen.lopsided !== true;
    noseRow.hidden = outside?.hull.nose === undefined;
    reach.value = String(Math.round(chosen.nose ?? outside?.hull.nose ?? 0));
    reachText.textContent = chosen.nose === undefined ? "Nose" : noseWords(chosen.nose);
    split.checked = chosen.split === true;
    splitRow.hidden = outside?.hull.splits !== true;
    wingRow.hidden = outside?.hull.winged !== true;
    bend.value = String(chosen.wings ?? 0);
    bendText.textContent = chosen.wings === undefined ? "Wings" : degrees(chosen.wings);
  }

  const big = () => host.plan.decks.length > MOST_BUILT;
  /** Which decks are built, on a ship with too many for all of them to be. */
  const wanted = () => (big() ? host.plan.decks.map((_, at) => at).filter((at) => !hidden.has(at)).join() : "all");
  /** After decks are shown or hidden: some may not have been built yet. */
  function reveal(): void {
    if (big()) view.refresh();
    else {
      arrange();
      draw();
    }
  }

  function drawDeckList(): void {
    const decks = host.plan.decks.map((d, at) => ({ name: d.name, at })).sort((a, b) => levelOf(host.plan, b.at) - levelOf(host.plan, a.at));
    const alone = (at: number) => decks.length > 1 && decks.every((d) => hidden.has(d.at) === (d.at !== at));
    const onlys = new Map<number, HTMLButtonElement>();
    const lightOnlys = () => onlys.forEach((made, at) => light(made, alone(at)));
    deckList.replaceChildren(
      ...decks.map(({ name, at }) => {
        const only = button("Only", `Show ${name} on its own, or every deck again`, () => {
          const was = alone(at);
          hidden.clear();
          if (!was) for (const d of decks) if (d.at !== at) hidden.add(d.at);
          drawDeckList();
          reveal();
        });
        only.hidden = decks.length < 2;
        onlys.set(at, only);
        return el(
          "div",
          { className: "md-deck" },
          tick(name, !hidden.has(at), (on) => {
            if (on) hidden.delete(at);
            else hidden.add(at);
            lightOnlys();
            reveal();
          }),
          only,
        );
      }),
    );
    lightOnlys();
    order.hidden = decks.length < 2;
    orderName.textContent = `${host.plan.decks[0]?.name ?? "Deck 1"} is at the`;
    light(atTop, host.plan.firstDeck !== "bottom");
    light(atBottom, host.plan.firstDeck === "bottom");
  }

  // ------------------------------------------------------------ building it

  async function build(): Promise<Model> {
    const all = pieces ? host.plan : withoutPieces(host.plan);
    const some = big();
    const plan = some ? { ...all, decks: all.decks.map((d, at) => (hidden.has(at) ? { ...d, cells: {} } : d)), fixtures: all.fixtures.filter((f) => !hidden.has(f.deck)) } : all;
    const count = plan.decks.filter((d) => !isBare(d)).length;
    const largest = Math.floor(MAX_TEXTURE * Math.min(1, Math.sqrt(FINEST / Math.max(1, count))));
    const mine = building;
    const manifest = host.manifest;
    const sources = await embedded(plan);
    const root = new Group();
    root.name = manifest.shipName;
    const decks: Group[] = [];
    const floors: Mesh[] = [];
    const standing: Mesh[] = [];
    const heads: Group[] = [];

    for (const [at, deck] of plan.decks.entries()) {
      const group = new Group();
      group.name = deck.name;
      decks.push(group);
      root.add(group);
      const b = bounds([deck]);
      if (b === undefined) continue;
      if (some) {
        message.hidden = false;
        message.textContent = `Building ${deck.name}…`;
        // Time for the page to say so, and to notice if something else is wanted instead.
        await new Promise((done) => setTimeout(done, 0));
        if (mine !== building) break;
      }
      const cells = deckCells(deck);
      const over = { x: b.minX, y: b.minY, w: b.maxX + CELL - b.minX, h: b.maxY + CELL - b.minY };

      const scale = Math.min(FLOOR_SCALE, Math.floor(largest / Math.max(over.w, over.h)));
      const texture = new CanvasTexture(await rasterise(floorDocument(manifest, plan, at, sources, MODEL, scale, names ? "names" : "off")));
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const floor = new Mesh(flat(cells, over), new MeshStandardMaterial({ name: `${deck.name} floor`, map: texture, roughness: 0.9 }));
      floor.name = "Floor";
      floor.userData["deck"] = at;
      floor.receiveShadow = true;
      floors.push(floor);

      const slab = new Boxes();
      for (const r of rectangles(cells)) slab.add(r.x, -SLAB, r.y, r.x + r.w, -0.004, r.y + r.h);
      for (const cell of cells) if (cell[2] !== undefined) slab.prism(cornersOf([cell[0], cell[1], cell[2]]), -SLAB, -0.004);
      const under = new Mesh(slab.geometry(), hull);
      under.name = "Deck plate";
      under.castShadow = true;
      group.add(floor, under);

      const outside = new Boxes();
      const between = new Boxes();
      for (const run of wallRuns(plan, at)) {
        // Walls between rooms stop a little short of the hull's height, so the two never share a surface.
        const half = run.outer ? 0.08 : 0.045;
        const top = run.outer ? 1 : 0.97;
        if (isSlanted(run.edge)) {
          // Its ends stop inside the walls it meets, rather than coming through the far side of them.
          const [from, to] = edgeEnds(run);
          (run.outer ? outside : between).along(from, to, half, half * 0.41, 0, top);
          continue;
        }
        const x1 = run.x + (run.edge === "n" ? run.length : 0);
        const y1 = run.y + (run.edge === "n" ? 0 : run.length);
        (run.outer ? outside : between).add(run.x - half, 0, run.y - half, x1 + half, top, y1 + half);
      }
      const leaves = new Boxes();
      for (const f of plan.fixtures) {
        if (f.deck !== at || !("edge" in f) || (f.kind !== "door" && f.kind !== "iris")) continue;
        const length = f.length ?? 1;
        if (isSlanted(f.edge)) {
          const [a, b] = edgeEnds(f);
          const at = (s: number) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s] as const;
          const jamb = 0.12 / Math.hypot(b[0] - a[0], b[1] - a[1]);
          between.along(at(0), at(jamb), 0.07, 0, 0, 0.97);
          between.along(at(1 - jamb), at(1), 0.07, 0, 0, 0.97);
          leaves.along(at(jamb), at(1 - jamb), 0.03, 0, 0, 0.85);
          continue;
        }
        const flatways = f.edge === "n";
        const part = (from: number, to: number, half: number, top: number, into: Boxes) =>
          flatways
            ? into.add(f.x + from, 0, f.y - half, f.x + to, top, f.y + half)
            : into.add(f.x - half, 0, f.y + from, f.x + half, top, f.y + to);
        part(0, 0.12, 0.07, 0.97, between);
        part(length - 0.12, length, 0.07, 0.97, between);
        part(0.12, length - 0.12, 0.03, 0.85, leaves);
      }
      for (const [name, boxes, material] of [
        ["Hull", outside, hull],
        ["Walls", between, inner],
        ["Doors", leaves, doors],
      ] as const) {
        const geometry = boxes.geometry();
        if (geometry.index === null || geometry.index.count === 0) continue;
        const mesh = new Mesh(geometry, material);
        mesh.name = name;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        standing.push(mesh);
        group.add(mesh);
      }
    }

    // A turret or barbette on each weapon room, pointing the way the ship does.
    const [hx, hy] = heading(host.plan);
    for (const m of mounts(plan, manifest.components)) {
      const group = decks[m.deck]!;
      const base = new Mesh(new CylinderGeometry(m.radius * 0.9, m.radius, 1, 24).translate(0, 0.5, 0), metal);
      base.name = "Mount";
      base.position.set(m.x, 0, m.y);
      standing.push(base);
      const head = new Group();
      head.name = "Turret";
      head.position.set(m.x, 0, m.y);
      // Built pointing north on the plan, then turned about.
      head.rotation.y = Math.atan2(-hx, -hy);
      const dome = new Mesh(new SphereGeometry(m.radius, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), metal);
      const guns = [-1, 1].map((s) => {
        const gun = new Mesh(new CylinderGeometry(m.radius * 0.11, m.radius * 0.14, m.radius * 2.2, 10).rotateX(Math.PI / 2), barrel);
        gun.position.set(s * m.radius * 0.3, m.radius * 0.32, -m.radius * 1.5);
        return gun;
      });
      head.add(dome, ...guns);
      for (const mesh of [base, dome, ...guns]) mesh.castShadow = true;
      heads.push(head);
      group.add(base, head);
    }

    const joins = shafts(plan).map((s) => {
      const width = s.kind === "hatch" ? 0.45 : 0.7;
      const mesh = new Mesh(new BoxGeometry(width, 1, width), shaft);
      mesh.name = "Shaft";
      mesh.position.set(s.x, 0, s.y);
      root.add(mesh);
      return { mesh, deck: s.deck };
    });
    return { root, decks, floors, standing, heads, shafts: joins };
  }

  function dispose(old: Model): void {
    scene.remove(old.root);
    old.root.traverse((o) => {
      if (o instanceof Mesh) (o.geometry as BufferGeometry).dispose();
    });
    for (const floor of old.floors) {
      const material = floor.material as MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
    }
  }

  // ----------------------------------------------------------- arranging it

  /** Put the decks where the sliders say, and hide those switched off. */
  function arrange(): void {
    if (model !== undefined) model.root.visible = !exterior;
    if (outside !== undefined) outside.root.visible = exterior;
    unlight();
    if (!exterior && model !== undefined) stand(model);
    const box = shown();
    const middle = box.getCenter(new Vector3());
    const reach = Math.max(1, box.getSize(new Vector3()).length() / 2);
    sun.target.position.copy(middle);
    sun.position.copy(middle).add(new Vector3(-0.55, 1, -0.35).normalize().multiplyScalar(reach * 2));
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: reach * 0.5, far: reach * 3.5 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  function stand(model: Model): void {
    const height = (deck: number) => levelOf(host.plan, deck) * (PITCH + gap);
    for (const [at, group] of model.decks.entries()) {
      group.position.y = height(at);
      group.visible = !hidden.has(at);
    }
    for (const mesh of model.standing) mesh.scale.y = wallHeight;
    for (const head of model.heads) head.position.y = wallHeight;
    for (const { mesh, deck } of model.shafts) {
      const from = height(deck);
      const to = height(deck + 1);
      mesh.visible = !hidden.has(deck) && !hidden.has(deck + 1);
      mesh.position.y = (from + to) / 2;
      mesh.scale.y = Math.abs(to - from);
    }
  }

  /** The box round whatever is on show, or a square of nothing when there are none. */
  function shown(): Box3 {
    const box = new Box3();
    if (exterior) {
      if (outside !== undefined) box.expandByObject(outside.root);
      return box.isEmpty() ? new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)) : box;
    }
    model?.root.updateMatrixWorld(true);
    for (const group of model?.decks ?? []) if (group.visible) box.expandByObject(group);
    return box.isEmpty() ? new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)) : box;
  }

  /**
   * Look at everything on show from a direction given in the ship's terms:
   * to starboard, up, and ahead, from its middle to the camera.
   */
  function look([starboard, up, ahead]: readonly [number, number, number]): void {
    const [hx, hy] = heading(host.plan);
    const from = new Vector3(hx * ahead - hy * starboard, up, hy * ahead + hx * starboard).normalize();
    const box = shown();
    const middle = box.getCenter(new Vector3());
    const forward = from.clone().negate();
    const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
    const above = new Vector3().crossVectors(right, forward);
    const tall = Math.tan((camera.fov * Math.PI) / 360);
    const wide = tall * camera.aspect;
    // Far enough back that every corner of every floor, and the walls over it, is in the frame.
    let distance = 0;
    const corner = new Vector3();
    if (exterior) {
      for (const mesh of outside?.root.children ?? []) {
        if (!(mesh instanceof Mesh)) continue;
        const at = (mesh.geometry as BufferGeometry).getAttribute("position");
        for (let i = 0; i < at.count; i += 3) {
          corner.fromBufferAttribute(at, i).sub(middle);
          const back = corner.dot(from);
          distance = Math.max(distance, back + Math.abs(corner.dot(right)) / wide, back + Math.abs(corner.dot(above)) / tall);
        }
      }
      distance *= 1.05;
    }
    for (const floor of exterior ? [] : (model?.floors ?? [])) {
      if (floor.parent?.visible !== true) continue;
      const at = floor.geometry.getAttribute("position");
      for (let i = 0; i < at.count * 2; i++) {
        corner.fromBufferAttribute(at, i >> 1).setY(floor.parent.position.y + (i & 1 ? wallHeight : 0)).sub(middle);
        const back = corner.dot(from);
        distance = Math.max(distance, back + Math.abs(corner.dot(right)) / wide, back + Math.abs(corner.dot(above)) / tall);
      }
    }
    distance = Math.max(distance, 1);
    camera.position.copy(middle).addScaledVector(from, distance * 1.06);
    controls.target.copy(middle);
    controls.update();
    draw();
  }

  let queued = false;
  /** Draw once, next frame, however many things asked for it. Nothing moves by itself, so nothing is drawn between. */
  function draw(): void {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      // From far enough back to see a big ship, a floor and the plate under it are too close for the eye to tell apart
      // unless nothing is looked for right in front of it.
      const near = Math.max(0.1, camera.position.distanceTo(controls.target) / 200);
      if (Math.abs(near - camera.near) > camera.near * 0.05) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
    });
  }
  controls.addEventListener("change", draw);

  /** The width the picture was last made for. */
  let wide = 0;
  /** Make the picture the size of its place, and the camera the shape of it. False where it has none yet. */
  function measure(): boolean {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w === 0 || h === 0) return false;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    wide = w;
    return true;
  }

  new ResizeObserver(() => {
    const was = wide;
    if (!measure()) return;
    // A phone turned on its side is a new window, and the ship is put back in it.
    if (was > 0 && Math.max(was / wide, wide / was) > 1.4) wantFit = true;
    if (wantFit && (exterior ? outside : model) !== undefined) fitNow();
    draw();
  }).observe(canvas);

  function fitNow(): void {
    // Wait for a size to fit it to.
    if (!measure()) return;
    wantFit = false;
    look(exterior ? [0.95, 0.5, 1] : [-0.45, 0.8, -1]);
  }

  // --------------------------------------------------------- pointing at it

  const raycaster = new Raycaster();

  function unlight(): void {
    tip.hidden = true;
    if (lit === undefined) return;
    lit.mesh.removeFromParent();
    lit.mesh.geometry.dispose();
    lit = undefined;
  }

  function point(event: PointerEvent): void {
    if (exterior || model === undefined || built === undefined || (event.buttons !== 0 && event.type !== "pointerup")) return;
    const area = renderer.domElement.getBoundingClientRect();
    const x = event.clientX - area.left;
    const y = event.clientY - area.top;
    raycaster.setFromCamera(new Vector2((x / area.width) * 2 - 1, 1 - (y / area.height) * 2), camera);
    const hit = raycaster.intersectObjects(model.floors.filter((f) => !hidden.has(f.userData["deck"] as number)), false)[0];
    const at = hit?.object.userData["deck"] as number | undefined;
    const deck = at === undefined ? undefined : built.plan.decks[at];
    if (hit === undefined || at === undefined || deck === undefined) {
      const was = lit !== undefined;
      unlight();
      if (was) draw();
      return;
    }
    const cell = pieceAt(deck.cells, hit.point.x, hit.point.z);
    const under = cell === undefined ? "" : keyOf(cell);
    const region = regions(deck).find((r) => r.squares.some((c) => keyOf(c) === under));
    if (region === undefined) return;
    const key = `${at}:${region.squares[0]!.join()}`;
    if (lit?.key !== key) {
      unlight();
      const mesh = new Mesh(flat(region.squares, { x: 0, y: 0, w: 1, h: 1 }), glow);
      mesh.position.y = 0.015;
      model.decks[at]!.add(mesh);
      lit = { mesh, key };
      const label = region.owner === CORRIDOR ? "Corridor" : looksFor(built.manifest.components, built.plan)(region.owner).label;
      tip.textContent = `${label} · ${deck.name} · ${formatSquares(squaresIn(region.squares))} squares`;
      draw();
    }
    tip.hidden = false;
    tip.style.left = `${Math.min(x + 14, Math.max(0, area.width - tip.offsetWidth - 4))}px`;
    tip.style.top = `${Math.min(y + 14, Math.max(0, area.height - tip.offsetHeight - 4))}px`;
  }
  renderer.domElement.addEventListener("pointermove", point);
  // A finger has no pointing without touching: a tap names the room, and the name stays.
  let tapped: [number, number] | undefined;
  renderer.domElement.addEventListener("pointerdown", (event) => {
    tapped = event.pointerType === "touch" && event.isPrimary ? [event.clientX, event.clientY] : undefined;
  });
  renderer.domElement.addEventListener("pointerup", (event) => {
    if (tapped !== undefined && Math.hypot(event.clientX - tapped[0], event.clientY - tapped[1]) < 8) point(event);
  });
  renderer.domElement.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    unlight();
    draw();
  });

  // ---------------------------------------------------------- taking it away

  async function exportModel(): Promise<void> {
    const root = (exterior ? outside : model)?.root;
    if (root === undefined) return;
    unlight();
    exportButton.disabled = true;
    try {
      const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
      root.scale.setScalar(METRES);
      root.updateMatrixWorld(true);
      const data = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
      const stem = host.manifest.shipName.replace(/[^A-Za-z0-9 _-]/g, "").trim();
      download(`${stem === "" ? "ship" : stem}.glb`, new Blob([data as ArrayBuffer], { type: "model/gltf-binary" }));
    } catch (error) {
      console.error(error);
      alert("The model could not be exported.");
    } finally {
      root.scale.setScalar(1);
      root.updateMatrixWorld(true);
      exportButton.disabled = false;
      draw();
    }
  }

  // --------------------------------------------------------------------------

  const view: ModelView = {
    refresh() {
      const { plan, manifest } = host;
      const empty = plan.decks.every((d) => isBare(d));
      message.hidden = !empty;
      message.textContent = "Nothing is laid out yet. Draw the ship on the Floor plan screen, or use Suggest layout there, and it stands up here.";
      exportButton.disabled = empty;
      if (exterior) {
        drawControls();
        drawDeckList();
        if (outsideOf?.plan === plan && outsideOf.manifest === manifest) putOutside();
        else {
          // It takes a second or so, so the page says what it is doing first.
          if (!empty) {
            message.hidden = false;
            message.textContent = "Shaping the hull…";
          }
          outsideOf = { plan, manifest };
          setTimeout(() => {
            // Only the newest is worth the wait.
            if (outsideOf?.plan !== plan || outsideOf.manifest !== manifest) return;
            if (outside !== undefined) {
              scene.remove(outside.root);
              outside.dispose();
              outside = undefined;
            }
            try {
              outside = buildExterior(plan, manifest);
              message.hidden = !empty;
            } catch (error) {
              console.error(error);
              message.textContent = "The hull could not be built.";
            }
            if (outside !== undefined) scene.add(outside.root);
            drawControls();
            putOutside();
          }, 30);
        }
        return;
      }
      if (big() && startedOn !== manifest.shipName) {
        // The deck with the bridge on it, to begin with.
        startedOn = manifest.shipName;
        const first = Math.max(0, plan.decks.findIndex((d) => tallyOf(d).rooms.has("bridge")));
        hidden.clear();
        plan.decks.forEach((_, at) => at !== first && hidden.add(at));
        wantFit = true;
      }
      drawControls();
      const same = built !== undefined && built.plan === plan && built.manifest === manifest && built.names === names && built.pieces === pieces && built.decks === wanted();
      if (same) {
        arrange();
        if (model !== undefined && wantFit) fitNow();
        draw();
        return;
      }
      built = { plan, manifest, names, pieces, decks: wanted() };
      for (const at of hidden) if (at >= plan.decks.length) hidden.delete(at);
      drawDeckList();
      // The drawings take a moment, so only the newest build is put up.
      const mine = (building += 1);
      build().then(
        (next) => {
          if (mine !== building) {
            dispose(next);
            return;
          }
          unlight();
          message.hidden = true;
          if (model !== undefined) dispose(model);
          model = next;
          scene.add(model.root);
          arrange();
          if (wantFit) fitNow();
          draw();
        },
        (error: unknown) => {
          if (mine !== building) return;
          console.error(error);
          built = undefined;
          message.hidden = false;
          message.textContent = "The model could not be built.";
        },
      );
    },
    fit() {
      wantFit = true;
      startedOn = undefined;
      hidden.clear();
    },
  };
  return view;
}
