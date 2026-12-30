/**
 * The floor plan screen. FloorPlanSpec section 10.
 *
 * The tools across the top; the ship's components down the left, numbered as
 * the plan's key numbers them; the deck in the middle, with what is selected
 * and what can be done to it over it; the pieces down the right. The screen
 * holds the editing state (which deck, which tool, what is selected, where
 * the view is, the undo history) and nothing about the ship. The ship arrives
 * as a manifest and a plan through the host, every change goes back through
 * `setPlan`, and what the panels show is `check`'s report drawn out.
 */

import "./floorplan.css";
import type { PlanProblem, Report, Tally } from "./check";
import { check, formatSquares } from "./check";
import type { Clip, MiddleLine } from "./edit";
import {
  besides,
  copyGroup,
  groupBox,
  middleLine,
  mirrorCell,
  mirrorFixture,
  mirrorTile,
  ownersForCopy,
  paintBoth,
  pasteClip,
  pieceSize,
  roomGroup,
  turnGroup,
} from "./edit";
import { exportPng, exportSvg } from "./export";
import type { Bounds, Region } from "./geometry";
import { bounds, middleOf, regions, regionsOf, storedEdge, walls, tallyOf } from "./geometry";
import type { IconName } from "./icons";
import { icon } from "./icons";
import { fitOut, type Fittings } from "./fittings";
import { shapesFor, suggestedDecks, suggestLayout, tooBigToLay, type LayoutShape } from "./layout";
import type { Component, ComponentGroup, Manifest } from "./manifest";
import { squaresPerRoom } from "./manifest";
import type { AccessKind, Cell, EdgeFixture, EdgeKind, Fixture, FloorPlan, Group, Owner, PlacedTile, Rotation, Stretch } from "./plan";
import {
  addDeck,
  CORRIDOR,
  cellKey,
  edgesOf,
  instanceOf,
  instanceOwner,
  baseKey,
  moveDeck,
  moveGroup,
  parseCell,
  moveGroupToDeck,
  removeGroup,
  openings,
  paint,
  placeFixture,
  placeTile,
  removeDeck,
  removeFixture,
  removeTile,
  renameDeck,
  replaceFixture,
  replaceTile,
  shiftDeck,
  allSquares,
  isBare,
  edgeEnds,
  usable,
  SLANTS,
  keyOf,
  middleOfCell,
  pieceAt,
  slantEnds,
  slopeOf,
  shifted,
  squaresIn,
  edgeSize,
  tiledSquares,
  tileFootprint,
  withoutPieces,
  area,
  CELL,
  cellOf,
  toHalf,
} from "./plan";
import type { LabelMode } from "./render";
import {
  cellsPath,
  edgePath,
  fixturesMarkup,
  floorsMarkup,
  gridMarkup,
  GROUP_ORDER,
  numbered,
  labelsMarkup,
  looksFor,
  overlayMarkup,
  roomGridMarkup,
  SCREEN,
  shortLabel,
  symbolMarkup,
  tileMarkup,
  tilesMarkup,
  unmatchedAccessMarkup,
  wallsMarkup,
} from "./render";
import type { NearSlant, SlantLine, Tilt } from "./slant";
import { besideCut, cutOff, distanceTo, lineOf, piecesUnder, sidesOf, sideToCut, slanted, slantNear, slantSpan, straighten, takenOff, TILTS, triangleOn } from "./slant";
import { heading } from "./solid";
import type { SymbolCategory } from "./symbols";
import { ACCESS_SYMBOLS, CATEGORY_LABELS, footprint, symbolById, SYMBOLS } from "./symbols";
import type { TileEntry } from "./tiles";
import {
  canLoadFolder,
  chooseFolder,
  folderTiles,
  inFolder,
  loadedFolder,
  readFolderImage,
  readTile,
  reconnectFolder,
  rememberedFolder,
  tileById,
  tileHref,
} from "./tiles";

export interface FloorPlanHost {
  /** Read afresh whenever the screen draws. */
  readonly manifest: Manifest;
  readonly plan: FloorPlan;
  setPlan(plan: FloorPlan): void;
}

export interface FloorPlanView {
  /** Draw everything again, after the design or the plan changed outside the screen. */
  refresh(): void;
  /** Start afresh on another ship: its first deck, fitted, with nothing of the last one to undo. */
  open(): void;
  /** Fit the whole plan into view. */
  fit(): void;
  /** Keys pressed while the screen is showing. Returns true if it used the key. */
  key(event: KeyboardEvent): boolean;
  /** How rooms are labelled just now, which printing follows. */
  labels(): LabelMode;
  /** Whether pieces are shown just now, which printing follows too. FP 10.4.1. */
  piecesShown(): boolean;
}

type Tool =
  | { readonly kind: "move" }
  | { readonly kind: "paint"; readonly owner: Owner }
  | { readonly kind: "corridor" }
  | { readonly kind: "erase" }
  | { readonly kind: "cut" }
  | { readonly kind: "edge"; readonly edge: EdgeKind }
  | { readonly kind: "access"; readonly access: AccessKind; readonly symbol?: string }
  | { readonly kind: "symbol"; readonly id: string }
  | { readonly kind: "tile"; readonly id: string };

type Selection =
  | { readonly type: "fixture"; readonly index: number }
  | { readonly type: "tile"; readonly index: number }
  /** Several things together; or, with `room`, one room and what goes with it. */
  | ({ readonly type: "group"; readonly room?: Owner } & Group);

const GROUP_NAMES: Readonly<Record<ComponentGroup, string>> = {
  engineering: "Engineering",
  fuel: "Fuel",
  command: "Command",
  weapons: "Weapons",
  craft: "Craft",
  accommodation: "Accommodation",
  systems: "Systems",
  cargo: "Cargo",
};

/** How much history Undo keeps. Plans are small and shared, so this is cheap. */
const HISTORY = 200;

/** The most tiles the browser lists at once; a search narrows the rest. */
const TILE_LIST_LIMIT = 120;

/** How many of the pieces last placed are kept to hand at the top of the library. */
const RECENT = 6;

/** The pieces most wanted in each kind of room, which the library puts first for it. FP 7.7. */
const SUITS: Readonly<Record<ComponentGroup, readonly SymbolCategory[]>> = {
  engineering: ["engineering", "consoles"],
  fuel: ["engineering"],
  command: ["consoles", "furniture"],
  weapons: ["turrets", "consoles"],
  craft: ["craft"],
  accommodation: ["rooms", "freshers", "furniture", "common"],
  systems: ["modules", "medical", "consoles", "furniture"],
  cargo: ["cargo"],
};

/** How tall a room's name is on screen, where the room has space for it. */
const LABEL_PIXELS = 13;

const EDGE_NAMES: Readonly<Record<EdgeKind, string>> = { door: "Door", iris: "Iris valve", open: "Opening", wall: "Wall" };

/** The keys, as the help lists them. FP 10.6.1. */
const KEYS: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  ["Tools", [["V", "Select and move"], ["B", "Paint the last room again"], ["C", "Corridor"], ["E", "Erase"], ["K", "Cut on a slant: a room's corner, or a whole side of the ship"], ["D  I", "Door, iris valve"], ["O  W", "Opening, wall"], ["L  H  S", "Lift, hatch, stairs"], ["X", "Box, or Brush if it is Box already; Shift for the other"], ["N", "Draw on the slant"], ["M", "Mirror: both sides at once"], ["Alt + click", "Paint with what is under the pointer"]]],
  ["What is selected", [["Drag, arrows", "Move it by half squares; Shift + arrow for a whole one"], ["R  F", "Turn, flip"], ["Ctrl + D", "Another beside it"], ["Ctrl + C  X  V", "Copy, cut, paste: in the same place on another deck, or the nearest space"], ["Delete", "Take it away"], ["Page Up  Down", "Send it a deck up or down"], ["Shift + drag", "Everything in a box"], ["Ctrl + click", "Add one, or leave it out"], ["Ctrl + A", "Everything on the deck"], ["Right-click", "Put the tool down and select what is there"], ["Esc", "Let go"]]],
  ["Looking", [["Wheel", "Zoom"], ["Right-drag, Space + drag", "Move the view"], ["0", "Fit the ship in"], ["[  ]", "The deck above, the deck below"], ["Ctrl + Z  Y", "Undo, redo"]]],
];

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | undefined> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined) node.setAttribute(name, value);
  for (const child of children) node.append(child);
  return node;
}

function button(label: string, onClick: () => void, attrs: Record<string, string | undefined> = {}): HTMLButtonElement {
  const node = el("button", { type: "button", ...attrs }, [label]);
  node.addEventListener("click", onClick);
  return node;
}

const symbolHref = (file: string) => `./${file}`;

/** Every square on the straight line between two, so a fast drag leaves no gaps. */
function line(a: readonly [number, number], b: readonly [number, number]): [number, number][] {
  const out: [number, number][] = [];
  let [x, y] = a;
  const [x1, y1] = b;
  const dx = Math.abs(x1 - x);
  const dy = -Math.abs(y1 - y);
  const sx = x < x1 ? 1 : -1;
  const sy = y < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x, y]);
    if (x === x1 && y === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Squares past which laying a ship out takes long enough to say so. */
const LONG_TO_LAY = 100_000;

/** Pixels to a square at the furthest out: enough for a dreadnought's deck to be seen whole on a phone. */
const FURTHEST = 1.5;

/** Decks there can be a tab for each of. */
const MOST_TABS = 12;

export function renderFloorPlan(root: HTMLElement, host: FloorPlanHost): FloorPlanView {
  let deck = 0;
  /** "above" follows the current deck; a number pins one deck; null shows none. */
  let overlay: "above" | number | null = "above";
  let tool: Tool = { kind: "move" };
  /** What was last painted, for B to take up again. */
  let lastOwner: Owner | undefined;
  /** Whether a drag paints a rectangle or wherever the brush goes; Shift does the other. FP 10.3. */
  let shape: "box" | "brush" | "slant" = "box";
  /** The slope Slant draws at. FP 10.12.2. */
  let tilt: Tilt = "45";
  /** Who has the piece Cut takes off: the room next to it, nobody, or whoever is chosen. FP 10.12.1. */
  let cutTo: "beside" | "nobody" | Owner = "beside";
  /** The line both sides are painted about, while mirroring. FP 10.10. */
  let mirror: MiddleLine | undefined;
  let rotation: Rotation = 0;
  let labels: LabelMode = "names";
  /** Whether library pieces and tiles are drawn. Hidden, they can be neither seen nor picked up. FP 10.4.1. */
  let piecesShown = true;
  /** Whether the next piece placed is mirrored. FP 7.1.2. */
  let flipped = false;
  let library: "pieces" | "tiles" = "pieces";
  let pieceSearch = "";
  let pieceKind: SymbolCategory | "" = "";
  /** The kind of room last selected or painted, whose pieces the library puts first. */
  let suits: ComponentGroup | undefined;
  let recent: string[] = [];
  let tileCategory = "";
  let tileSearch = "";
  /** Whether the component list leaves out what is finished. */
  let toDoOnly = false;
  /** The menu standing open over the deck, kept open while what it shows is redrawn. */
  let openMenu: string | undefined;
  /** The deck whose name is being typed over. */
  let renaming = false;
  let selection: Selection | undefined;
  let copied: { clip: Clip; deck: number; x: number; y: number } | undefined;
  let view = { x: -2, y: -2, scale: 28 };
  /** Each change's plan as it was, and the deck it was made on. */
  const undo: { plan: FloorPlan; deck: number }[] = [];
  const redo: { plan: FloorPlan; deck: number }[] = [];
  /** The deck on show when the screen was last drawn, which is the one a change is made on. */
  let shown = 0;
  let report: Report = check(host.manifest, host.plan);
  let hover: Point | undefined;
  /** The component pointed at in the list, lit up on the deck. */
  let lit: string | undefined;
  let fitted = false;
  let folderNote: { name: string; allowed: boolean } | undefined;

  // ------------------------------------------------------------------ layout

  const left = el("aside", { class: "fp-left", "aria-label": "The ship's components" });
  const right = el("aside", { class: "fp-right", "aria-label": "Pieces to place" });
  const toolBar = el("div", { class: "fp-toolbar", role: "toolbar", "aria-label": "Tools" });
  const deckBar = el("div", { class: "fp-deckbar" });
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "fp-svg");
  const layers = {
    grid: document.createElementNS(SVG_NS, "g"),
    overlay: document.createElementNS(SVG_NS, "g"),
    floors: document.createElementNS(SVG_NS, "g"),
    tiles: document.createElementNS(SVG_NS, "g"),
    walls: document.createElementNS(SVG_NS, "g"),
    fixtures: document.createElementNS(SVG_NS, "g"),
    labels: document.createElementNS(SVG_NS, "g"),
    marks: document.createElementNS(SVG_NS, "g"),
    lit: document.createElementNS(SVG_NS, "g"),
    selection: document.createElementNS(SVG_NS, "g"),
    preview: document.createElementNS(SVG_NS, "g"),
    middle: document.createElementNS(SVG_NS, "g"),
  };
  for (const layer of Object.values(layers)) svg.append(layer);
  layers.labels.setAttribute("pointer-events", "none");
  const canvas = el("div", { class: "fp-canvas" });
  /** What is selected and what can be done to it, over the deck. FP 10.9.2. */
  const inspector = el("div", { class: "fp-inspect", role: "group", "aria-label": "What is selected" });
  /** The size of what is being drawn, by the pointer. */
  const readout = el("div", { class: "fp-readout", "aria-hidden": "true" });
  const start = el("div", { class: "fp-start" });
  const viewTools = el("div", { class: "fp-view" }, [
    button("−", () => zoom(1 / 1.25), { class: "fp-small", title: "Zoom out", "aria-label": "Zoom out" }),
    button("Fit", () => fit(), { class: "fp-small", title: "Fit the ship to the window (0)" }),
    button("+", () => zoom(1.25), { class: "fp-small", title: "Zoom in", "aria-label": "Zoom in" }),
  ]);
  canvas.append(svg, start, inspector, viewTools, readout);
  const statusWhere = el("span", { class: "fp-where" });
  const statusHint = el("span", { class: "fp-hinting" });
  const status = el("div", { class: "fp-status" }, [statusWhere, statusHint]);
  const help = el("dialog", { class: "fp-help", "aria-label": "Keys and shortcuts" }, [
    el("div", { class: "fp-keys" }, KEYS.map(([title, rows]) =>
      el("section", {}, [el("h3", { class: "fp-group" }, [title]), el("dl", {}, rows.flatMap(([keys, what]) => [el("dt", {}, [keys]), el("dd", {}, [what])]))]),
    )),
    button("Close", () => help.close(), { class: "fp-small" }),
  ]);
  help.addEventListener("click", (event) => event.target === help && help.close());
  const main = el("section", { class: "fp-main", "aria-label": "Decks" }, [deckBar, canvas, status]);
  root.replaceChildren(el("div", { class: "fp" }, [toolBar, left, main, right]), help);
  // A menu closes when something else is clicked.
  root.addEventListener("pointerdown", (event) => {
    for (const menu of root.querySelectorAll<HTMLDetailsElement>("details.fp-menu[open]")) if (!menu.contains(event.target as Node)) menu.open = false;
  });

  // ----------------------------------------------------------------- helpers

  // On a phone the lists are under the deck, so a choice there goes back up to it. FP 10.13.
  for (const [side, chosen] of [[left, ".fp-pick, .fp-find, .fp-chip"], [right, ".fp-symbol, .fp-tileitem"]] as const) {
    side.addEventListener("click", (event) => {
      if ((event.target as Element).closest(chosen) === null) return;
      if (side.getBoundingClientRect().top >= main.getBoundingClientRect().bottom - 1) toolBar.scrollIntoView({ block: "start" });
    });
  }

  const plan = () => host.plan;
  /** The plan as drawn: with its pieces, or without them when they are hidden. */
  const drawn = () => (piecesShown ? host.plan : withoutPieces(host.plan));
  const components = () => host.manifest.components;
  const look = () => looksFor(components(), plan(), labels);

  function overlayDeck(): number | undefined {
    if (overlay === null) return undefined;
    const at = overlay === "above" ? deck - 1 : overlay;
    return at >= 0 && at < plan().decks.length && at !== deck ? at : undefined;
  }

  function commit(next: FloorPlan, keep?: Selection): void {
    if (next === plan()) return;
    undo.push({ plan: plan(), deck: shown });
    if (undo.length > HISTORY) undo.shift();
    redo.length = 0;
    selection = keep;
    host.setPlan(next);
    draw();
  }

  /** Go back or forward one change, to the deck it was made on. */
  function step(from: typeof undo, to: typeof undo): void {
    const last = from.pop();
    if (last === undefined) return;
    to.push({ plan: plan(), deck: last.deck });
    selection = undefined;
    deck = last.deck;
    host.setPlan(last.plan);
    draw();
  }
  const undoOnce = () => step(undo, redo);
  const redoOnce = () => step(redo, undo);

  /** The colour a brush paints, for the stroke preview. */
  function floorColour(owner: Owner | undefined): string {
    if (owner === undefined) return SCREEN.warn;
    return SCREEN.floor[looksFor(components(), plan())(owner).floor];
  }

  function selectTool(next: Tool): void {
    tool = next;
    if (next.kind !== "move") selection = undefined;
    if (next.kind === "paint") {
      lastOwner = next.owner;
      suits = components().find((c) => c.key === baseKey(next.owner))?.group ?? suits;
    }
    if (next.kind === "tile") library = "tiles";
    drawTools();
    drawLeft();
    drawRight();
    drawStart();
    drawSelection();
    drawPreview();
    drawStatus();
    canvas.dataset["tool"] = next.kind;
    if (next.kind === "tile" && inFolder(next.id)) void readFolderImage(next.id).then(drawPreview);
  }

  /** How many rooms a component has, which a copy of one is numbered by. */
  const roomsOf = (key: string) => components().find((c) => c.key === key)?.rooms ?? 1;
  const nameOf = (owner: Owner) => (owner === CORRIDOR ? "Corridor" : looksFor(components(), plan())(owner).label);

  /** Take up a component's brush: its next room not yet drawn, where it has several. */
  function brushFor(component: Component): void {
    selectTool({ kind: "paint", owner: component.rooms > 1 ? nextRoom(component, report.tallies.find((t) => t.key === component.key)) : component.key });
  }

  /** Go to a deck, keeping the tool in hand. */
  function showDeck(at: number): void {
    if (at < 0 || at >= plan().decks.length || at === deck) return;
    deck = at;
    selection = undefined;
    draw();
  }

  /** Bring part of the deck into view, if it is not there already. */
  function bring(box: { x: number; y: number; w: number; h: number } | undefined): void {
    if (box === undefined) return;
    const [w, h] = [canvas.clientWidth / view.scale, canvas.clientHeight / view.scale];
    if (box.x >= view.x && box.y >= view.y && box.x + box.w <= view.x + w && box.y + box.h <= view.y + h) return;
    view = { ...view, x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2 };
    placeViewBox();
  }

  /** The last component gone to and which of its rooms, so asking again goes to the next. */
  let found: { key: string; at: number } | undefined;

  /** Go to where a component is and select it, on whichever deck; asked again, its next room. FP 10.2. */
  function locate(key: string): void {
    // Counted first, and then only looked for on the deck it is on.
    const many = plan().decks.map((d) => tallyOf(d).rooms.get(key) ?? 0);
    const all = many.reduce((sum, n) => sum + n, 0);
    if (all === 0) return;
    found = { key, at: found?.key === key ? (found.at + 1) % all : 0 };
    let [at, left] = [0, found.at];
    while (left >= many[at]!) left -= many[at++]!;
    const region = regionsOf(plan().decks[at]!, (owner) => baseKey(owner) === key)[left]!;
    deck = at;
    tool = { kind: "move" };
    selection = { type: "group", room: region.owner, ...withShown(roomGroup(plan(), deck, region)) };
    suits = components().find((c) => c.key === key)?.group ?? suits;
    draw();
    bring(groupBox(plan(), selection));
  }

  /** Light a component up on the deck, and the tabs of the decks it is on. */
  function light(key: string | undefined): void {
    lit = key;
    const cells = Object.entries(plan().decks[deck]?.cells ?? {}).filter(([, owner]) => key !== undefined && baseKey(owner) === key).map(([at]) => parseCell(at));
    layers.lit.innerHTML = cells.length === 0 ? "" : `<path d="${cellsPath(cells)}" fill="${SCREEN.fixture}" fill-opacity="0.35" pointer-events="none"/>`;
    for (const [at, tab] of deckBar.querySelectorAll(".fp-tab[data-deck]").entries()) {
      const d = plan().decks[at];
      tab.classList.toggle("lit", key !== undefined && d !== undefined && tallyOf(d).rooms.has(key));
    }
  }

  // ----------------------------------------------------------------- the tools

  function drawTools(): void {
    const item = (name: IconName, label: string, key: string, title: string, on: boolean, act: () => void, off = false) => {
      const node = button("", act, { class: `fp-tool${on ? " on" : ""}`, title: `${title}${key === "" ? "" : ` (${key})`}`, "aria-pressed": String(on), ...(off ? { disabled: "" } : {}) });
      node.append(icon(name), el("span", {}, [label]));
      return node;
    };
    const edge = (kind: EdgeKind, label: string, key: string, title: string) =>
      item(kind, label, key, title, tool.kind === "edge" && tool.edge === kind, () => selectTool({ kind: "edge", edge: kind }));
    const access = (name: IconName, label: string, key: string, title: string, kind: AccessKind, symbol?: string) =>
      item(
        name,
        label,
        key,
        title,
        tool.kind === "access" && tool.access === kind && (tool.symbol ?? ACCESS_SYMBOLS[kind]) === (symbol ?? ACCESS_SYMBOLS[kind]),
        () => selectTool({ kind: "access", access: kind, ...(symbol === undefined ? {} : { symbol }) }),
      );
    const set = (...items: HTMLElement[]) => el("div", { class: "fp-toolset" }, items);
    toolBar.replaceChildren(
      set(
        item("move", "Select", "V", "Select and move rooms, pieces, doors and tiles", tool.kind === "move", () => selectTool({ kind: "move" })),
        item("room", "Room", "B", "Paint a room: the last one again, or the first still to place. Pick another on the left.", tool.kind === "paint", paintAgain),
        item("corridor", "Corridor", "C", "Paint corridor and access space, which belongs to no component", tool.kind === "corridor", () => selectTool({ kind: "corridor" })),
        item("erase", "Erase", "E", "Clear the deck: a box takes the pieces in it too, a brush only the floor", tool.kind === "erase", () => selectTool({ kind: "erase" })),
        item("cut", "Cut", "K", "Cut on a slant: drag a line across a room's corner, or along a whole side of the ship, and what is outside it comes off", tool.kind === "cut", () => selectTool({ kind: "cut" })),
      ),
      set(
        edge("door", "Door", "D", "Click a wall for a door; drag along it for a wider one"),
        edge("iris", "Iris", "I", "Click a wall for an iris valve in it"),
        edge("open", "Opening", "O", "Take the wall out between two rooms: click for a square of it, drag along it for more"),
        edge("wall", "Wall", "W", "Put a wall in, to split a room: click for a square of it, drag along the line for more"),
      ),
      set(
        access("lift", "Lift", "L", "A lift joins every deck with one on the same square", "lift"),
        access("irisFloor", "Floor iris", "", "An iris valve in the floor, to the deck below", "hatch", "iris-floor"),
        access("irisCeiling", "Ceiling iris", "", "An iris valve in the ceiling, to the deck above", "hatch", "iris-ceiling"),
        access("hatch", "Hatch", "H", "A hatch and ladder, up and down, joins decks where they line up", "hatch", "sheet-hatch-updown"),
        access("stairs", "Stairs", "S", "Stairs join decks where they line up", "stairs"),
      ),
      set(
        item("box", "Box", "X", "Room, Corridor and Erase work in boxes: a drag goes corner to corner. Shift for a brush.", shape === "box", () => setShape("box")),
        item("brush", "Brush", "X", "Room, Corridor and Erase work wherever a drag goes. Shift for a box.", shape === "brush", () => setShape("brush")),
        item("slant", "Slant", "N", "Room and Corridor draw on a slant, and Erase clears on one: drag along the slope for a corridor, corner to corner for a room. Shift for a box.", shape === "slant", () => setShape("slant")),
      ),
      set(
        item("mirror", "Mirror", "M", "Paint both sides of the ship at once, doors and pieces too", mirror !== undefined, toggleMirror),
      ),
      set(
        item("undo", "Undo", "Ctrl+Z", "Undo", false, undoOnce, undo.length === 0),
        item("redo", "Redo", "Ctrl+Y", "Redo", false, redoOnce, redo.length === 0),
        item("help", "Keys", "?", "Every key and shortcut", false, () => help.showModal()),
      ),
    );
  }

  /** The room last painted, or the first component still wanting squares. */
  function paintAgain(): void {
    const last = lastOwner === undefined ? undefined : components().find((c) => c.key === baseKey(lastOwner!));
    if (last !== undefined && lastOwner !== undefined) {
      const tally = report.tallies.find((t) => t.key === last.key);
      const n = instanceOf(lastOwner);
      if (n !== undefined && (tally?.instances?.[n] ?? 0) >= squaresPerRoom(last)) brushFor(last);
      else selectTool({ kind: "paint", owner: lastOwner });
      return;
    }
    const wanting = numbered(components()).map(({ component }) => component).find((c) => report.tallies.some((t) => t.key === c.key && t.required && t.placed < t.target));
    const next = wanting ?? components()[0];
    if (next !== undefined) brushFor(next);
  }

  /** How a drag paints. One of the three is always in hand, and shows which. */
  function setShape(to: typeof shape): void {
    shape = to;
    drawTools();
    drawInspector();
    drawStatus();
  }

  /** The middle line runs the way the ship points, where the plan is most nearly the same both sides. */
  function toggleMirror(): void {
    if (mirror !== undefined) mirror = undefined;
    else {
      const across = heading(plan())[0] !== 0 ? "y" : "x";
      const seen = visibleArea();
      mirror = middleLine(plan(), across) ?? { across, at: Math.round(across === "x" ? (seen.minX + seen.maxX) / 2 : (seen.minY + seen.maxY) / 2) };
    }
    drawTools();
    drawMiddle();
    drawStatus();
  }

  /** The middle line, and the grip at its end that moves it. */
  function drawMiddle(): void {
    if (mirror === undefined) {
      layers.middle.innerHTML = "";
      return;
    }
    const { across, at: where } = mirror;
    const px = 1 / view.scale;
    const [w, h] = [canvas.clientWidth * px, canvas.clientHeight * px];
    const [gx, gy] = across === "x" ? [where, view.y + h - 18 * px] : [view.x + 18 * px, where];
    const lineAt = across === "x" ? `M${where} ${view.y}V${view.y + h}` : `M${view.x} ${where}H${view.x + w}`;
    const arrows = across === "x" ? "M-3 -4L-7 0L-3 4M3 -4L7 0L3 4" : "M-4 -3L0 -7L4 -3M-4 3L0 7L4 3";
    layers.middle.innerHTML =
      `<path d="${lineAt}" stroke="${SCREEN.fixture}" stroke-opacity="0.8" stroke-width="${1.5 * px}" stroke-dasharray="${8 * px} ${5 * px}" pointer-events="none"/>` +
      `<g class="fp-grip fp-grip-${across}" transform="translate(${gx} ${gy}) scale(${px})"><title>Drag to move the middle line; double-click to turn it</title><circle r="11" fill="#3a3015" stroke="${SCREEN.fixture}" stroke-width="1.5"/><path d="${arrows}" fill="none" stroke="${SCREEN.fixture}" stroke-width="1.6"/></g>`;
  }

  // ------------------------------------------------------- the left: components

  /** A chip for each of a component's rooms, staterooms and the like, to paint each on its own. FP 5.4.1. */
  function roomChips(component: Component, tally: Tally): HTMLElement {
    const chips = el("div", { class: "fp-chips" });
    const each = squaresPerRoom(component);
    for (let i = 1; i <= component.rooms; i++) {
      const placed = tally.instances?.[i] ?? 0;
      const state = placed === 0 ? "empty" : placed === each ? "met" : placed < each ? "short" : "over";
      const owner = instanceOwner(component.key, i);
      const chosen = tool.kind === "paint" && tool.owner === owner;
      chips.append(
        button(String(i), () => selectTool({ kind: "paint", owner }), {
          class: `fp-chip fp-${state}${chosen ? " on" : ""}`,
          title: `${shortLabel(component)} ${i}: ${formatSquares(placed)} of ${each} squares`,
        }),
      );
    }
    return chips;
  }

  /** The first of a component's rooms not yet drawn, or the first if all are. */
  function nextRoom(component: Component, tally: Tally | undefined, after = 0): Owner {
    const each = squaresPerRoom(component);
    for (let step = 1; step <= component.rooms; step++) {
      const i = ((after + step - 1) % component.rooms) + 1;
      if ((tally?.instances?.[i] ?? 0) < each) return instanceOwner(component.key, i);
    }
    return instanceOwner(component.key, 1);
  }

  function componentRow(component: Component, number: number, tally: Tally): HTMLElement {
    const several = component.rooms > 1;
    const chosen = tool.kind === "paint" && baseKey(tool.owner) === component.key;
    const picked = selection?.type === "group" && selection.room !== undefined && baseKey(selection.room) === component.key;
    const row = el("div", { class: `fp-row fp-${tally.status}${chosen ? " on" : ""}${picked ? " picked" : ""}`, "data-key": component.key });
    const pick = button("", () => brushFor(component), { class: "fp-pick", title: `${number}. ${component.label}. Pick to paint its squares.` });
    pick.append(
      el("span", { class: "fp-number" }, [String(number)]),
      el("span", { class: "fp-swatch", style: `background:${SCREEN.floor[component.group]}` }),
      el("span", { class: "fp-name" }, [shortLabel(component)]),
      el("span", { class: "fp-count" }, [
        tally.target === 0
          ? `${tally.placed > 0 ? `${formatSquares(tally.placed)}, ` : ""}0t`
          : `${formatSquares(tally.placed)} / ${tally.target}${tally.required ? "" : " opt"}`,
      ]),
    );
    const find = button("", () => locate(component.key), {
      class: "fp-find",
      title: several ? "Go to it on the deck; again for the next one" : "Go to it on the deck",
      "aria-label": `Find ${shortLabel(component)} on the deck`,
      ...(tally.placed === 0 ? { disabled: "" } : {}),
    });
    find.append(icon("find", 14));
    row.append(pick, find);
    if (several) row.append(roomChips(component, tally));
    return row;
  }

  /** Whether a component still wants attention, which is what To do lists. */
  const toDo = (t: Tally) => t.status === "over" || (t.required && t.status !== "met");

  // Pointing at a line lights its rooms up on the deck. FP 10.2.
  left.addEventListener("pointerover", (event) => {
    const key = (event.target as HTMLElement).closest<HTMLElement>(".fp-row")?.dataset["key"];
    if (key !== lit) light(key);
  });
  left.addEventListener("pointerleave", () => light(undefined));

  function drawLeft(): void {
    const scroll = left.querySelector(".fp-list")?.scrollTop ?? 0;
    const tallies = new Map(report.tallies.map((t) => [t.key, t]));
    const list = el("div", { class: "fp-list" });
    const all = numbered(components()).map(({ component, number }) => ({ c: component, number }));
    const wanting = all.filter(({ c }) => tallies.has(c.key) && toDo(tallies.get(c.key)!)).length;
    for (const group of GROUP_ORDER) {
      const members = all.filter(({ c }) => c.group === group && (!toDoOnly || (tallies.has(c.key) && toDo(tallies.get(c.key)!))));
      if (members.length === 0) continue;
      list.append(el("h3", { class: "fp-group" }, [GROUP_NAMES[group]]));
      for (const { c, number } of members) {
        const tally = tallies.get(c.key);
        if (tally !== undefined) list.append(componentRow(c, number, tally));
      }
    }
    if (toDoOnly && wanting === 0) list.append(el("p", { class: "fp-hint" }, ["Everything has its squares."]));
    if (report.orphans.length > 0) {
      list.append(el("h3", { class: "fp-group" }, ["No longer in the design"]));
      for (const orphan of report.orphans) {
        list.append(
          el("div", { class: "fp-row fp-orphaned", "data-key": orphan.key }, [
            el("span", { class: "fp-name" }, [orphan.label]),
            el("span", { class: "fp-count" }, [formatSquares(orphan.squares)]),
            button("Clear", () => clearOrphan(orphan.key), { class: "fp-clear", title: "Clear these squares on every deck" }),
          ]),
        );
      }
    }
    const ship = report.ship;
    const inBand = report.total >= ship.low && report.total <= ship.high;
    left.replaceChildren(
      el("div", { class: "fp-lefthead" }, [
        el("h2", { class: "fp-heading" }, [host.manifest.shipName]),
        el("div", { class: "fp-seg" }, [
          button("All", () => showToDo(false), { class: `fp-small${toDoOnly ? "" : " on"}`, title: "Every component" }),
          button(`To do ${wanting}`, () => showToDo(true), { class: `fp-small${toDoOnly ? " on" : ""}`, title: "Only those short of their squares, or over" }),
        ]),
      ]),
      list,
      el("div", { class: "fp-totals" }, [
        el("div", {}, [`Corridors ${formatSquares(report.corridor)}`]),
        el("div", { class: report.total === 0 ? "" : inBand ? "fp-met" : "fp-short" }, [
          `Plan ${formatSquares(report.total)} of ${ship.target} squares (${ship.low} to ${ship.high})${ship.undrawn > 0 ? `, less ${formatSquares(ship.undrawn)} for fuel not drawn` : ""}`,
        ]),
      ]),
    );
    const restored = left.querySelector(".fp-list");
    if (restored !== null) restored.scrollTop = scroll;
  }

  function showToDo(only: boolean): void {
    toDoOnly = only;
    drawLeft();
  }

  const nothingDrawn = () => plan().decks.every((d) => isBare(d)) && plan().fixtures.length === 0 && plan().tiles.length === 0;

  /** The button that lays the ship out, and how many decks to use. */
  const suggestRow = () => {
    let decks = decksBox();
    const fuel = tickBox("fuel tanks", "Draw the fuel tanks as well, round the engines, or as the wings of a winged ship", layoutFuel || layoutShape === "wings", (on) => (layoutFuel = on));
    const fuelBox = fuel.querySelector("input")!;
    fuelBox.disabled = layoutShape === "wings";
    return el("div", { class: "fp-suggest" }, [
      button("Suggest a layout", suggest, {
        title: `Lay the whole ${host.manifest.station === true ? "station" : "ship"} out, to change from there. Undo puts back what was here.`,
      }),
      shapeBox(() => {
        // Wings are tanks, so they come with the fuel drawn.
        fuelBox.disabled = layoutShape === "wings";
        fuelBox.checked = layoutFuel || layoutShape === "wings";
        // A shape has a number of decks that suits it.
        if (host.manifest.station === true || shapesFor(host.manifest).includes("sphere")) layoutDecks = undefined;
        const next = decksBox();
        decks.replaceWith(next);
        decks = next;
      }),
      decks,
      fuel,
      tickBox("doors", "Put in a way to every room, a big door out of the hold, and an airlock for the crew", layoutFitted.doors, (on) => (layoutFitted = { ...layoutFitted, doors: on })),
      tickBox("furniture", "Put a few pieces in each room to show what it is", layoutFitted.furniture, (on) => (layoutFitted = { ...layoutFitted, furniture: on })),
    ]);
  };

  /** What to do first, on a ship with nothing laid out. FP 10.11. */
  function drawStart(): void {
    start.hidden = !nothingDrawn() || tool.kind !== "move" || !piecesShown;
    if (start.hidden) return;
    start.replaceChildren(
      el("h2", {}, [host.manifest.station === true ? "Lay the station out" : "Lay the ship out"]),
      el("p", {}, ["Start from a layout made for you, every room placed and sized, and move things about from there:"]),
      suggestRow(),
      el("p", {}, ["Or draw your own: pick a component from the list and drag its room out on the grid. The size shows as you go."]),
    );
  }

  /** The decks the suggested layout is to have, if changed from the number it offers. FP 7.9. */
  let layoutDecks: number | undefined;

  /** The number of decks for Suggest a layout, filled with the number that suits the ship. */
  function decksBox(): HTMLElement {
    const offered = suggestedDecks(host.manifest, layoutShape);
    const most = Math.max(host.manifest.station === true ? 40 : 20, offered + 24);
    const box = el("input", {
      class: "fp-decks",
      type: "number",
      min: "1",
      max: String(most),
      value: String(layoutDecks ?? offered),
      "aria-label": "Decks for the suggested layout",
      title: `Decks for the suggested layout; ${offered} suits this ${host.manifest.station === true ? "station" : "ship"}`,
    }) as HTMLInputElement;
    box.addEventListener("change", () => {
      const n = Math.round(Number(box.value));
      layoutDecks = Number.isFinite(n) && n >= 1 && n !== offered ? Math.min(most, n) : undefined;
      box.value = String(layoutDecks ?? offered);
    });
    return el("label", { class: "fp-decks-label" }, [box, " decks"]);
  }

  /** Whether the suggested layout draws the fuel, which a plan may leave off. FP 3.5. */
  let layoutFuel = true;
  /** Whether it has doors, and furniture. FP 7.9.4. */
  let layoutFitted: Fittings = { doors: false, furniture: false };
  /** The shape it is laid out to, if not the one that suits the hull. FP 7.9.3. */
  let layoutShape: LayoutShape | undefined;

  const SHAPE_NAMES: Readonly<Record<LayoutShape, string>> = { box: "Box", taper: "Tapered bow", wedge: "Wedge", wings: "Winged", tube: "Tube", sphere: "Sphere", cube: "Cube", mushroom: "Mushroom", wheel: "Wheel" };

  function tickBox(name: string, title: string, on: boolean, change: (on: boolean) => void): HTMLElement {
    const box = el("input", { type: "checkbox" }) as HTMLInputElement;
    box.checked = on;
    box.addEventListener("change", () => change(box.checked));
    return el("label", { class: "fp-decks-label", title }, [box, ` ${name}`]);
  }

  function shapeBox(changed: () => void): HTMLElement {
    const box = el("select", { "aria-label": "Shape of the suggested layout", title: host.manifest.station === true ? "The shape of the station; the first suits its hull" : "The shape of the ship; the first suits her hull" }, [
      el("option", { value: "" }, ["Shape to suit"]),
      ...shapesFor(host.manifest).map((shape) => el("option", { value: shape }, [SHAPE_NAMES[shape]])),
    ]) as HTMLSelectElement;
    box.value = layoutShape ?? "";
    box.addEventListener("change", () => {
      layoutShape = shapesFor(host.manifest).find((s) => s === box.value);
      changed();
    });
    return box;
  }

  /** A first layout from the manifest, in place of whatever is drawn. FP 7.9. */
  function suggest(): void {
    if (tooBigToLay(host.manifest, layoutShape)) {
      alert("This is too big to lay out whole. Draw the part of it you need instead.");
      return;
    }
    if (!nothingDrawn() && !confirm("Replace this plan with a suggested layout? Undo will bring it back.")) return;
    deck = 0;
    openMenu = undefined;
    const lay = () => {
      const laid = suggestLayout(host.manifest, plan().remembered, layoutDecks ?? suggestedDecks(host.manifest, layoutShape), layoutFuel, layoutShape);
      const painted = plan().exterior;
      // A shape that says what the hull is keeps the colours chosen for it.
      commit(fitOut(host.manifest, laid.exterior === undefined || painted === undefined ? laid : { ...laid, exterior: { ...painted, ...laid.exterior } }, layoutFitted));
      fit();
    };
    if (report.ship.target < LONG_TO_LAY) return lay();
    // Seconds of work: the page says so first, and takes no clicks meanwhile.
    const busy = el("div", { class: "fp-busy", role: "status" }, ["Laying the ship out…"]);
    root.append(busy);
    requestAnimationFrame(() =>
      setTimeout(() => {
        try {
          lay();
        } finally {
          busy.remove();
        }
      }),
    );
  }

  function clearOrphan(key: string): void {
    let next = plan();
    for (const [at, d] of next.decks.entries()) {
      const squares = Object.entries(d.cells)
        .filter(([, owner]) => owner === key || owner.startsWith(`${key}#`))
        .map(([k]) => k.split(",").map(Number) as [number, number]);
      next = paint(next, at, squares, undefined);
    }
    commit(next);
  }

  // ------------------------------------------------- the right: tools, tiles, furniture

  /** What the library was last drawn from. It is the slowest panel to build and most changes leave it alone. */
  let rightFrom = "";
  function drawRight(): void {
    const folder = loadedFolder();
    const from = JSON.stringify([
      library, tool.kind === "symbol" || tool.kind === "tile" ? tool.id : "", pieceSearch, pieceKind, suits, recent,
      tileCategory, tileSearch, folder?.name, folder?.tiles, folderNote, folderTiles().length,
    ]);
    if (from === rightFrom) return;
    rightFrom = from;
    const scroll = right.querySelector(".fp-browse")?.scrollTop ?? 0;
    const focused = right.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement ? document.activeElement.selectionStart : undefined;
    const browse = el("div", { class: "fp-browse" });
    const head = el("div", { class: "fp-libhead" }, [
      el("div", { class: "fp-seg" }, [
        button("Pieces", () => showLibrary("pieces"), { class: `fp-small${library === "pieces" ? " on" : ""}`, title: "Furniture, fittings, turrets and rooms" }),
        button("Geomorph tiles", () => showLibrary("tiles"), { class: `fp-small${library === "tiles" ? " on" : ""}`, title: "Whole tiles from your own copy of the geomorph archive" }),
      ]),
    ]);
    if (library === "pieces") fillLibrary(head, browse);
    else fillTiles(head, browse);
    right.replaceChildren(head, browse);
    browse.scrollTop = scroll;
    // Typing in the search goes on where it was.
    if (focused !== undefined) {
      const search = right.querySelector<HTMLInputElement>("input[type=search]");
      search?.focus();
      if (focused !== null) search?.setSelectionRange(focused, focused);
    }
  }

  function showLibrary(which: typeof library): void {
    library = which;
    drawRight();
  }

  function setPieces(show: boolean): void {
    piecesShown = show;
    if (!show) selection = undefined;
    draw();
  }

  function setLabels(mode: LabelMode): void {
    labels = mode;
    drawDeckBar();
    drawCanvas();
  }

  function pieceItem(symbol: (typeof SYMBOLS)[number]): HTMLElement {
    const chosen = tool.kind === "symbol" && tool.id === symbol.id;
    const item = button("", () => selectTool({ kind: "symbol", id: symbol.id }), {
      class: `fp-symbol${chosen ? " on" : ""}`,
      title: `${symbol.name}, ${symbol.squares[0]} by ${symbol.squares[1]} squares`,
    });
    item.append(el("img", { src: symbolHref(symbol.file), alt: "", loading: "lazy" }), el("span", {}, [symbol.name]));
    return item;
  }

  /**
   * The library: furniture, fittings and the few geomorph pieces most ships
   * want. A search looks through all of it; otherwise the kinds that suit the
   * room in hand come first. FP 7.7.
   */
  function fillLibrary(head: HTMLElement, into: HTMLElement): void {
    const categories = (Object.keys(CATEGORY_LABELS) as SymbolCategory[]).filter((c) => SYMBOLS.some((s) => s.category === c));
    const search = el("input", { type: "search", placeholder: "Search pieces", value: pieceSearch, "aria-label": "Search pieces" });
    search.addEventListener("input", () => {
      pieceSearch = search.value;
      drawRight();
    });
    const pick = el("select", { "aria-label": "Kind of piece" });
    pick.append(new Option("Every kind", ""));
    for (const c of categories) pick.append(new Option(CATEGORY_LABELS[c], c));
    pick.value = pieceKind;
    pick.addEventListener("change", () => {
      pieceKind = pick.value as SymbolCategory | "";
      drawRight();
      right.querySelector(".fp-browse")!.scrollTop = 0;
    });
    head.append(el("div", { class: "fp-tilefilter" }, [search, pick]));

    const words = pieceSearch.toLowerCase().split(/\s+/).filter((w) => w !== "");
    const found = SYMBOLS.filter(
      (s) => (pieceKind === "" || s.category === pieceKind) && words.every((w) => ` ${s.name} ${CATEGORY_LABELS[s.category]}`.toLowerCase().includes(` ${w}`)),
    );
    const section = (title: string, items: readonly (typeof SYMBOLS)[number][]) => {
      if (items.length > 0) into.append(el("h3", { class: "fp-group" }, [title]), el("div", { class: "fp-symbols" }, items.map(pieceItem)));
    };
    if (words.length === 0 && pieceKind === "") section("Last used", recent.map(symbolById).filter((s) => s !== undefined));
    const first = suits === undefined ? [] : SUITS[suits];
    const order = [...first, ...categories.filter((c) => !first.includes(c))];
    for (const category of order) section(CATEGORY_LABELS[category], found.filter((s) => s.category === category));
    if (found.length === 0) into.append(el("p", { class: "fp-hint" }, ["No pieces match."]));
    into.append(credit("Robert Pearce's Traveller Starship Symbols and Adventure Class Geomorphs"));
  }

  /** The licence asks for this wherever the art appears. FP 7.3, 12.1. */
  function credit(what: string): HTMLElement {
    return el("p", { class: "fp-credit" }, [
      `${what}, rendered by Eric B. Smith, under `,
      el("a", { href: "https://creativecommons.org/licenses/by-nc/4.0/", target: "_blank", rel: "noopener" }, ["CC BY-NC 4.0"]),
      ".",
    ]);
  }

  /** Thumbnails of folder tiles are read when they scroll into view, not all at once. */
  const thumbnails = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target as HTMLImageElement;
      const id = img.dataset["tile"];
      thumbnails.unobserve(img);
      if (id !== undefined) void readFolderImage(id).then((read) => read !== undefined && (img.src = read.uri));
    }
  });

  /** Geomorph tiles from the designer's own folder, for larger ships. FP 12. */
  function fillTiles(head: HTMLElement, into: HTMLElement): void {
    const folder = loadedFolder();
    const source = el("div", { class: "fp-source" });
    if (folder !== undefined) {
      source.append(el("span", {}, [`${folder.name}: ${folder.tiles} tiles.`]), " ", button("Change", () => void pickFolder(), { class: "fp-small" }));
    } else if (folderNote !== undefined && !folderNote.allowed) {
      source.append(
        button(`Reconnect ${folderNote.name}`, () => void reconnect(), { class: "fp-small", title: "Allow the geomorph folder chosen last time" }),
        " ",
        button("Choose another", () => void pickFolder(), { class: "fp-small" }),
      );
    } else if (canLoadFolder()) {
      source.append(
        el("span", {}, ["For larger ships, the whole geomorph archive from your own disk. "]),
        button("Load geomorph folder…", () => void pickFolder(), { class: "fp-small", title: "Point at your copy of the Adventure Class geomorphs" }),
      );
    } else {
      source.append(el("span", {}, ["Loading a geomorph folder needs Edge or Chrome."]));
    }
    head.append(source);

    const all = folderTiles();
    if (all.length === 0) return;
    const categories = [...new Set(all.map((t) => t.category))].sort();
    const pick = el("select", { class: "fp-tilecat", "aria-label": "Tile category" });
    for (const c of categories) pick.append(new Option(c, c));
    pick.value = categories.includes(tileCategory) ? tileCategory : categories[0]!;
    pick.addEventListener("change", () => {
      tileCategory = pick.value;
      drawRight();
    });
    const search = el("input", { class: "fp-tilesearch", type: "search", placeholder: "Search all tiles", value: tileSearch, "aria-label": "Search tiles" });
    search.addEventListener("input", () => {
      tileSearch = search.value;
      drawRight();
    });
    head.append(el("div", { class: "fp-tilefilter" }, [search, pick]));

    const words = tileSearch.toLowerCase().split(/\s+/).filter((w) => w !== "");
    const matches = all.filter((t) =>
      words.length > 0
        ? words.every((w) => `${t.code} ${t.name} ${t.category} ${t.side ?? ""}`.toLowerCase().includes(w))
        : t.category === pick.value,
    );
    matches.sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
    const grid = el("div", { class: "fp-tiles" });
    for (const t of matches.slice(0, TILE_LIST_LIMIT)) grid.append(tileItem(t));
    into.append(grid);
    if (matches.length > TILE_LIST_LIMIT) into.append(el("p", { class: "fp-hint" }, [`${matches.length - TILE_LIST_LIMIT} more; search to narrow them.`]));
    if (matches.length === 0) into.append(el("p", { class: "fp-hint" }, ["No tiles match."]));
  }

  function tileItem(t: TileEntry): HTMLElement {
    const chosen = tool.kind === "tile" && tool.id === t.id;
    const size = `${t.squares[0]}×${t.squares[1]}`;
    const item = button("", () => selectTool({ kind: "tile", id: t.id }), {
      class: `fp-tileitem${chosen ? " on" : ""}`,
      title: `${t.code}${t.side === null ? "" : ` (${t.side})`}: ${t.name}. ${size} squares${t.tons === null ? "" : `, ${t.tons} tons`}${t.overlay ? ", overlay" : ""}.`,
    });
    const img = el("img", { alt: "", loading: "lazy" });
    const href = tileHref(t.id);
    if (href !== undefined) img.src = href;
    else {
      img.dataset["tile"] = t.id;
      thumbnails.observe(img);
    }
    item.append(
      img,
      el("span", { class: "fp-tilecode" }, [`${t.code}${t.side === null ? "" : ` ${t.side[0]}`}`]),
      el("span", { class: "fp-tilemeta" }, [`${size}${t.tons === null ? (t.overlay ? " overlay" : "") : ` · ${t.tons}t`}`]),
    );
    return item;
  }

  async function pickFolder(): Promise<void> {
    if (await chooseFolder()) {
      folderNote = undefined;
      drawRight();
      drawCanvas();
    }
  }

  async function reconnect(): Promise<void> {
    if (await reconnectFolder()) {
      folderNote = undefined;
      drawRight();
      drawCanvas();
    }
  }

  // ------------------------------------------------------- the decks and menus

  /** A menu over the deck, which stays open while what is in it is used. */
  function menu(name: string, label: (Node | string)[], items: HTMLElement[], cls = ""): HTMLElement {
    const node = el("details", { class: `fp-menu ${cls}`, ...(openMenu === name ? { open: "" } : {}) }, [
      el("summary", {}, label),
      el("div", { class: "fp-menubody" }, items),
    ]);
    node.addEventListener("toggle", () => {
      if (!node.isConnected) return;
      if (node.open) {
        for (const other of deckBar.querySelectorAll<HTMLDetailsElement>("details[open]")) if (other !== node) other.open = false;
        openMenu = name;
      } else if (openMenu === name) openMenu = undefined;
    });
    return node;
  }

  const switches = (label: string, choices: readonly (readonly [string, boolean, () => void, string])[]) =>
    el("div", { class: "fp-field" }, [
      el("span", {}, [label]),
      el("div", { class: "fp-seg" }, choices.map(([name, on, act, title]) => button(name, act, { class: `fp-small${on ? " on" : ""}`, title, "aria-pressed": String(on) }))),
    ]);

  /** Take a problem's reader to what it is about. FP 10.5. */
  function goTo(p: PlanProblem): void {
    openMenu = undefined;
    if (p.deck !== undefined) {
      if (p.deck !== deck) showDeck(p.deck);
      else drawDeckBar();
      fit();
      return;
    }
    if (p.component === undefined) return;
    const placed = plan().decks.some((d) => Object.values(d.cells).some((o) => baseKey(o) === p.component));
    if (placed) locate(p.component);
    else {
      const component = components().find((c) => c.key === p.component);
      if (component !== undefined) brushFor(component);
      drawDeckBar();
    }
  }

  /** What `check` has to say, behind one button that says how much there is of it. */
  function checksMenu(): HTMLElement {
    const list = report.problems;
    if (nothingDrawn()) return el("span", {});
    if (list.length === 0) return el("span", { class: "fp-allgood" }, ["✓ Every component has its squares"]);
    const serious = list.some((p) => p.severity === "warning");
    return menu(
      "checks",
      [`${list.length} to check`],
      [
        el("ul", { class: "fp-problems" }, list.map((p) => {
          const goes = p.component !== undefined || p.deck !== undefined;
          return el("li", { class: `fp-problem fp-${p.severity}` }, [goes ? button(p.message, () => goTo(p), { class: "fp-goto", title: "Go to it" }) : p.message]);
        })),
      ],
      serious ? "fp-checks fp-serious" : "fp-checks",
    );
  }

  function rename(): void {
    renaming = true;
    openMenu = undefined;
    drawDeckBar();
    const box = deckBar.querySelector<HTMLInputElement>(".fp-deckname");
    box?.focus();
    box?.select();
  }

  function drawDeckBar(): void {
    const decks = plan().decks;
    // A big ship's tabs would fill the screen, so it has a list to pick from.
    const listed = decks.length > MOST_TABS;
    const tabs = el("div", { class: "fp-tabs", ...(listed ? {} : { role: "tablist" }) });
    if (listed) {
      const pick = el("select", { class: "fp-deckpick", "aria-label": "Deck", title: "The deck on show; [ and ] go up and down the decks" }, decks.map((d, at) => el("option", { value: String(at) }, [`${d.name}${report.cutOff.includes(at) ? " (cut off)" : ""}`]))) as HTMLSelectElement;
      pick.value = String(deck);
      pick.addEventListener("change", () => showDeck(Number(pick.value)));
      tabs.append(
        button("↑", () => showDeck(deck - 1), { class: "fp-tab", title: "The deck before ([)", "aria-label": "The deck before", ...(deck === 0 ? { disabled: "" } : {}) }),
        ...(renaming ? [] : [pick]),
        button("↓", () => showDeck(deck + 1), { class: "fp-tab", title: "The next deck (])", "aria-label": "The next deck", ...(deck >= decks.length - 1 ? { disabled: "" } : {}) }),
      );
    }
    for (const [at, d] of decks.entries()) {
      if (listed && !(renaming && at === deck)) continue;
      if (renaming && at === deck) {
        const name = el("input", { class: "fp-deckname", type: "text", value: d.name, "aria-label": "Deck name" });
        const done = (keep: boolean) => {
          if (!renaming) return;
          renaming = false;
          const next = name.value.trim() || `Deck ${at + 1}`;
          if (keep && next !== d.name) commit(renameDeck(plan(), at, next));
          else drawDeckBar();
        };
        name.addEventListener("blur", () => done(true));
        name.addEventListener("keydown", (event) => {
          if (event.key === "Enter") done(true);
          else if (event.key === "Escape") done(false);
        });
        tabs.append(name);
        continue;
      }
      const cut = report.cutOff.includes(at);
      const tab = el("button", {
        type: "button",
        class: `fp-tab${at === deck ? " on" : ""}${cut ? " fp-cut" : ""}`,
        role: "tab",
        "data-deck": String(at),
        "aria-selected": String(at === deck),
        title: `${cut ? "No way to the rest of the ship. " : ""}Double-click to rename; [ and ] go up and down the decks`,
      }, [d.name]);
      tab.addEventListener("click", (event) => {
        showDeck(at);
        if (event.detail === 2) rename();
      });
      tabs.append(tab);
    }
    tabs.append(
      button("+", () => {
        const next = addDeck(plan());
        deck = next.decks.length - 1;
        commit(next);
      }, { class: "fp-tab fp-add", title: "Add a deck below the others", "aria-label": "Add a deck" }),
    );

    const move = (by: -1 | 1) => {
      const next = moveDeck(plan(), deck, by);
      deck += by;
      commit(next);
    };
    const shift = (dx: number, dy: number, label: string, title: string) =>
      button(label, () => commit(shiftDeck(plan(), deck, dx, dy)), { class: "fp-small", title });
    const deckMenu = menu("deck", ["Deck"], [
      button("Rename…", rename, { class: "fp-item" }),
      button("Move up the order", () => move(-1), { class: "fp-item", ...(deck === 0 ? { disabled: "" } : {}) }),
      button("Move down the order", () => move(1), { class: "fp-item", ...(deck >= decks.length - 1 ? { disabled: "" } : {}) }),
      button("Straighten stepped edges", () => commit(straighten(plan(), deck)), { class: "fp-item", title: "Turn the steps up the ship's slopes into straight walls, for the same floor", ...(straighten(plan(), deck) === plan() ? { disabled: "" } : {}) }),
      button("Delete deck", () => {
        const d = plan().decks[deck];
        const used = d !== undefined && (!isBare(d) || plan().tiles.some((t) => t.deck === deck) || plan().fixtures.some((f) => f.deck === deck));
        if (used && !confirm(`Delete ${d.name} and everything on it? Undo will bring it back.`)) return;
        const next = removeDeck(plan(), deck);
        deck = Math.max(0, deck - 1);
        commit(next);
      }, { class: "fp-item", ...(decks.length <= 1 ? { disabled: "" } : {}) }),
      el("div", { class: "fp-field" }, [
        el("span", {}, ["Shift it all a square"]),
        el("div", { class: "fp-shift" }, [
          shift(-1, 0, "←", "Shift this deck one square left"),
          shift(0, -1, "↑", "Shift this deck one square up"),
          shift(0, 1, "↓", "Shift this deck one square down"),
          shift(1, 0, "→", "Shift this deck one square right"),
        ]),
      ]),
      el("div", { class: "fp-field fp-above" }, [el("span", {}, ["Lay the ship out afresh"]), suggestRow()]),
    ]);

    const overlayPick = el("select", { "aria-label": "Deck shown faintly", title: "Show another deck faintly underneath, to line them up" });
    overlayPick.append(new Option("None", "none"), new Option("The deck above", "above"));
    for (const [at, d] of decks.entries()) if (at !== deck) overlayPick.append(new Option(d.name, String(at)));
    overlayPick.value = overlay === null ? "none" : overlay === "above" || overlay === deck ? "above" : String(overlay);
    overlayPick.addEventListener("change", () => {
      const v = overlayPick.value;
      overlay = v === "none" ? null : v === "above" ? "above" : Number(v);
      drawCanvas();
    });
    const viewMenu = menu("view", ["View"], [
      switches("Room labels", [
        ["Names", labels === "names", () => setLabels("names"), "Label rooms by name while designing"],
        ["Numbers", labels === "numbers", () => setLabels("numbers"), "Number rooms, as a finished plan is, with a key on export"],
        ["Off", labels === "off", () => setLabels("off"), "No room labels, on screen, in exports or in print"],
      ]),
      switches("Pieces", [
        ["Show", piecesShown, () => setPieces(true), "Draw the furniture, fittings and tiles"],
        ["Hide", !piecesShown, () => setPieces(false), "Leave out the furniture, fittings and tiles, on screen, in exports and in print; doors, walls and lifts stay"],
      ]),
      el("label", { class: "fp-field" }, [el("span", {}, ["Faintly underneath"]), overlayPick]),
    ]);
    const exportMenu = menu("export", ["Export"], [
      button("SVG drawing", () => void exportSvg(host.manifest, drawn(), deck, labels), { class: "fp-item", title: "Save this deck as an SVG drawing" }),
      button("PNG picture", () => void exportPng(host.manifest, drawn(), deck, labels), { class: "fp-item", title: "Save this deck as a PNG image" }),
    ]);
    deckBar.replaceChildren(tabs, el("div", { class: "fp-menus" }, [checksMenu(), deckMenu, viewMenu, exportMenu]));
  }

  // ------------------------------------------------------------------ canvas

  function visibleArea(): Bounds {
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 600;
    return {
      minX: Math.floor(view.x) - 1,
      minY: Math.floor(view.y) - 1,
      maxX: Math.ceil(view.x + w / view.scale) + 1,
      maxY: Math.ceil(view.y + h / view.scale) + 1,
    };
  }

  function placeViewBox(): void {
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 600;
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${w / view.scale} ${h / view.scale}`);
    layers.grid.innerHTML = gridMarkup(visibleArea(), SCREEN);
    if (labelledAt !== view.scale) drawLabels();
    drawMiddle();
  }

  /** The size labels were last drawn for. */
  let labelledAt = 0;
  /** Names at a size to read at whatever zoom, or as large as their rooms allow: never sprawled over the furniture. FP 8.3. */
  function drawLabels(): void {
    const d = plan().decks[deck];
    if (d === undefined) return;
    labelledAt = view.scale;
    layers.labels.innerHTML = labelsMarkup(d, look(), SCREEN, LABEL_PIXELS / view.scale);
  }

  let pendingImages = false;
  /** Tiles from the folder are read once and drawn when they arrive. */
  function readMissingTiles(): void {
    if (pendingImages) return;
    const wanted = [...new Set(plan().tiles.filter((t) => t.deck === deck && tileHref(t.tile) === undefined && inFolder(t.tile)).map((t) => t.tile))];
    if (wanted.length === 0) return;
    pendingImages = true;
    void Promise.all(wanted.map(readFolderImage)).then(() => {
      pendingImages = false;
      drawCanvas();
    });
  }

  function drawCanvas(): void {
    const d = plan().decks[deck];
    if (d === undefined) return;
    const looks = look();
    placeViewBox();
    const under = overlayDeck();
    const below = under === undefined ? undefined : plan().decks[under];
    const tiled = tiledSquares(drawn(), deck);
    layers.overlay.innerHTML = below === undefined ? "" : overlayMarkup(below, SCREEN);
    layers.floors.innerHTML = floorsMarkup(d, looks, SCREEN) + roomGridMarkup(d, SCREEN);
    layers.tiles.innerHTML = tilesMarkup(drawn(), deck, SCREEN, tileHref);
    layers.walls.innerHTML = wallsMarkup(d, SCREEN, 0.1, "", tiled, openings(plan(), deck));
    layers.fixtures.innerHTML = fixturesMarkup(drawn(), deck, SCREEN, symbolHref);
    drawLabels();
    layers.marks.innerHTML = under === undefined ? "" : unmatchedAccessMarkup(plan(), deck, under, SCREEN);
    if (lit !== undefined) light(lit);
    readMissingTiles();
    drawSelection();
    drawPreview();
  }

  // ------------------------------------------------------------ hit testing

  /**
   * Where a pointer is: exactly, in squares, and the half-square cell it is
   * in, with how far across that cell it is. Everything sits on the half
   * square. FP 4.2.1.
   */
  interface Point {
    readonly px: number;
    readonly py: number;
    readonly x: number;
    readonly y: number;
    readonly fx: number;
    readonly fy: number;
  }

  function at(event: PointerEvent | WheelEvent): Point {
    const box = svg.getBoundingClientRect();
    const px = view.x + (event.clientX - box.left) / view.scale;
    const py = view.y + (event.clientY - box.top) / view.scale;
    const x = cellOf(px);
    const y = cellOf(py);
    return { px, py, x, y, fx: (px - x) / CELL, fy: (py - y) / CELL };
  }

  /** What is painted under the pointer. */
  function ownerAt(p: Point): Owner | undefined {
    const cells = plan().decks[deck]?.cells ?? {};
    const piece = pieceAt(cells, p.px, p.py);
    return piece === undefined ? undefined : cells[keyOf(piece)];
  }

  /** The half-square stretch of wall nearest the pointer, in the stored north-or-west form, and how far away it is in squares. */
  function nearestEdge(p: Point) {
    const choices = [
      { side: "n" as const, d: p.fy },
      { side: "s" as const, d: 1 - p.fy },
      { side: "w" as const, d: p.fx },
      { side: "e" as const, d: 1 - p.fx },
    ].sort((a, b) => a.d - b.d);
    return { ...storedEdge({ x: p.x, y: p.y, side: choices[0]!.side }), distance: choices[0]!.d * CELL };
  }

  /**
   * Where something of a size goes so the pointer is in its middle. Editing
   * puts things on whole squares; only Move goes in half squares. FP 4.2.2.
   */
  function centredOrigin(p: Point, w: number, h: number): [number, number] {
    return [Math.round(p.px - w / 2), Math.round(p.py - h / 2)];
  }

  /** The whole-square wall nearest the pointer, in the stored north-or-west form, for putting a door in. */
  function nearestWall(p: Point): { x: number; y: number; edge: "n" | "w" } | NearSlant {
    const d = plan().decks[deck];
    const slant = d === undefined ? undefined : slantNear(d, p.px, p.py, 0.45);
    // A slanted wall within reach comes first, unless a level one is nearer and is really there.
    if (d !== undefined && slant !== undefined) {
      const level = nearestEdge(p);
      const here = level.distance < slant.distance && walls(d).some((side) => {
        const e = storedEdge(side);
        return e.x === level.x && e.y === level.y && e.edge === level.edge;
      });
      if (!here) return slant;
    }
    const sx = Math.floor(p.px);
    const sy = Math.floor(p.py);
    const fx = p.px - sx;
    const fy = p.py - sy;
    const choices = [
      { x: sx, y: sy, edge: "n" as const, d: fy },
      { x: sx, y: sy + 1, edge: "n" as const, d: 1 - fy },
      { x: sx, y: sy, edge: "w" as const, d: fx },
      { x: sx + 1, y: sy, edge: "w" as const, d: 1 - fx },
    ].sort((a, b) => a.d - b.d);
    const best = choices[0]!;
    return { x: best.x, y: best.y, edge: best.edge };
  }

  /** The square fixture on this deck under a point, if any, with its index. */
  function fixtureAt(x: number, y: number): number | undefined {
    const fixtures = plan().fixtures;
    for (let i = fixtures.length - 1; i >= 0; i--) {
      const f = fixtures[i]!;
      if (f.deck !== deck || "edge" in f || (!piecesShown && f.kind === "symbol")) continue;
      const [w, h] = pieceSize(f);
      if (x >= f.x && x < f.x + w && y >= f.y && y < f.y + h) return i;
    }
    return undefined;
  }

  /** The door or iris valve in the wall nearest the pointer, if the pointer is close to it. */
  function edgeFixtureAt(p: Point): number | undefined {
    const near: { x: number; y: number; edge: Stretch; distance: number }[] = [
      nearestEdge(p),
      ...SLANTS.map((edge) => ({ x: p.x, y: p.y, edge, distance: distanceTo(p.x, p.y, edge, p.px, p.py) })),
    ].filter((e) => e.distance <= 0.2).sort((a, b) => a.distance - b.distance);
    const fixtures = plan().fixtures;
    for (const { x, y, edge } of near) {
      const key = `${x},${y},${edge}`;
      for (let i = fixtures.length - 1; i >= 0; i--) {
        const f = fixtures[i]!;
        if (f.deck === deck && "edge" in f && edgesOf(f).includes(key)) return i;
      }
    }
    return undefined;
  }

  /** The topmost tile on this deck under a point, if any. */
  function tileAt(x: number, y: number): number | undefined {
    if (!piecesShown) return undefined;
    const tiles = plan().tiles;
    for (let i = tiles.length - 1; i >= 0; i--) {
      const t = tiles[i]!;
      if (t.deck !== deck) continue;
      const [w, h] = tileFootprint(t);
      if (x >= t.x && x < t.x + w && y >= t.y && y < t.y + h) return i;
    }
    return undefined;
  }

  /** Which room each cell of a deck is in, or half of one, worked out once for each deck as it stands. */
  const roomMaps = new WeakMap<object, Map<string, Region>>();
  function roomAt(x: number, y: number): Region | undefined {
    const d = plan().decks[deck];
    if (d === undefined) return undefined;
    let map = roomMaps.get(d);
    if (map === undefined) {
      map = new Map();
      for (const region of regions(d)) for (const c of region.squares) map.set(keyOf(c), region);
      roomMaps.set(d, map);
    }
    const piece = pieceAt(d.cells, x, y);
    return piece === undefined ? undefined : map.get(keyOf(piece));
  }

  /** Less anything hidden, so nothing unseen is moved or taken away. FP 10.4.1. */
  function withShown(group: Group): Group {
    if (piecesShown) return group;
    return { squares: group.squares, fixtures: group.fixtures.filter((i) => plan().fixtures[i]?.kind !== "symbol"), tiles: [] };
  }

  const asRoom = (region: Region): Selection => ({ type: "group", room: region.owner, ...withShown(roomGroup(plan(), deck, region)) });

  /** Everything at a point, topmost first: a fitting, a door, a room, a tile. FP 10.9. */
  function stackAt(p: Point): Selection[] {
    const out: Selection[] = [];
    const fixture = fixtureAt(p.px, p.py);
    if (fixture !== undefined) out.push({ type: "fixture", index: fixture });
    const edge = edgeFixtureAt(p);
    if (edge !== undefined) out.push({ type: "fixture", index: edge });
    const region = roomAt(p.px, p.py);
    if (region !== undefined) out.push(asRoom(region));
    const tile = tileAt(p.px, p.py);
    if (tile !== undefined) out.push({ type: "tile", index: tile });
    return out;
  }

  /** Whether two selections are the same thing. Rooms are the same if they share a square. */
  function same(a: Selection | undefined, b: Selection | undefined): boolean {
    if (a === undefined || b === undefined || a.type !== b.type) return false;
    if (a.type === "group" || b.type === "group") {
      if (a.type !== "group" || b.type !== "group" || a.room !== b.room || a.squares.length !== b.squares.length) return false;
      const first = a.squares[0];
      return first !== undefined && b.squares.some((c) => keyOf(c) === keyOf(first));
    }
    return a.index === b.index;
  }

  /**
   * Everything on this deck within a box, by where its middle is: rooms,
   * fittings, doors and walls, and tiles. What Shift and a drag pick up with
   * Move, which takes a room whole when its middle is in the box and corridor
   * square by square; and what Shift and a drag clear with Erase, square by
   * square. FP 10.9.1.
   */
  function gather(x0: number, y0: number, x1: number, y1: number, wholeRooms: boolean): Group {
    const inside = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const d = plan().decks[deck];
    const cellInside = (cell: Cell) => inside(...middleOfCell(cell));
    let squares: Cell[];
    if (!wholeRooms || d === undefined) {
      squares = Object.keys(d?.cells ?? {}).map(parseCell).filter(cellInside);
    } else {
      squares = [];
      for (const region of regions(d)) {
        if (region.owner === CORRIDOR) {
          squares.push(...region.squares.filter(cellInside));
          continue;
        }
        if (inside(...middleOf(region))) squares.push(...region.squares);
      }
    }
    const fixtures: number[] = [];
    for (const [i, f] of plan().fixtures.entries()) {
      if (f.deck !== deck || (!piecesShown && !("edge" in f) && f.kind === "symbol")) continue;
      if ("edge" in f) {
        const [w, h] = edgeSize(f);
        if (inside(f.x + w / 2, f.y + h / 2)) fixtures.push(i);
      } else {
        const [w, h] = pieceSize(f);
        if (inside(f.x + w / 2, f.y + h / 2)) fixtures.push(i);
      }
    }
    const tiles: number[] = [];
    for (const [i, t] of plan().tiles.entries()) {
      const [w, h] = tileFootprint(t);
      if (piecesShown && t.deck === deck && inside(t.x + w / 2, t.y + h / 2)) tiles.push(i);
    }
    return { squares, fixtures, tiles };
  }

  /** A selection as a group, whatever it was. */
  function asGroup(sel: Selection | undefined): Group {
    if (sel === undefined) return { squares: [], fixtures: [], tiles: [] };
    if (sel.type === "group") return sel;
    if (sel.type === "fixture") return { squares: [], fixtures: [sel.index], tiles: [] };
    return { squares: [], fixtures: [], tiles: [sel.index] };
  }

  /** A selection with one thing added, or taken out if it was in it. */
  function toggled(sel: Selection | undefined, item: Selection | undefined): Selection | undefined {
    if (item === undefined) return sel;
    const group = asGroup(sel);
    const add = asGroup(item);
    const has = (list: readonly number[], i: number) => list.includes(i);
    const key = keyOf;
    const inside = new Set(group.squares.map(key));
    // A room is in if its floor is: the door it shares with its neighbour may have come with that.
    const already =
      add.squares.length > 0
        ? add.squares.every((c) => inside.has(key(c)))
        : add.fixtures.some((i) => has(group.fixtures, i)) || add.tiles.some((i) => has(group.tiles, i));
    const out = new Set(add.squares.map(key));
    const next: Group = already
      ? {
          squares: group.squares.filter((c) => !out.has(key(c))),
          fixtures: group.fixtures.filter((i) => !has(add.fixtures, i)),
          tiles: group.tiles.filter((i) => !has(add.tiles, i)),
        }
      : {
          squares: [...group.squares, ...add.squares.filter((c) => !inside.has(key(c)))],
          fixtures: [...group.fixtures, ...add.fixtures.filter((i) => !has(group.fixtures, i))],
          tiles: [...group.tiles, ...add.tiles.filter((i) => !has(group.tiles, i))],
        };
    const count = next.squares.length + next.fixtures.length + next.tiles.length;
    return count === 0 ? undefined : { type: "group", ...next };
  }

  /** Whether a point is on something in a group, so a drag there moves the group. */
  function inGroup(group: Group, p: Point): boolean {
    const piece = pieceAt(plan().decks[deck]?.cells ?? {}, p.px, p.py);
    if (piece !== undefined && group.squares.some((c) => keyOf(c) === keyOf(piece))) return true;
    const fixture = fixtureAt(p.px, p.py) ?? edgeFixtureAt(p);
    if (fixture !== undefined && group.fixtures.includes(fixture)) return true;
    const tile = tileAt(p.px, p.py);
    return tile !== undefined && group.tiles.includes(tile);
  }

  // ------------------------------------------------------- selection and preview

  /** The outline of a selection, moved by an offset while it is being dragged. */
  function selectionMarkup(sel: Selection, dx: number, dy: number, colour: string): string {
    const outline = (x: number, y: number, w: number, h: number) =>
      `<rect x="${x + dx - 0.05}" y="${y + dy - 0.05}" width="${w + 0.1}" height="${h + 0.1}" fill="none" stroke="${colour}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-dasharray="6 4"/>`;
    if (sel.type === "tile") {
      const t = plan().tiles[sel.index];
      if (t === undefined) return "";
      const [w, h] = tileFootprint(t);
      const ghost = dx === 0 && dy === 0 ? "" : tileMarkup({ ...t, x: t.x + dx, y: t.y + dy }, SCREEN, tileHref(t.tile), 0.6);
      return ghost + outline(t.x, t.y, w, h);
    }
    if (sel.type === "fixture") {
      const f = plan().fixtures[sel.index];
      if (f === undefined) return "";
      if ("edge" in f) {
        return stripMarkup({ ...f, x: f.x + dx, y: f.y + dy }, 0.25, `fill="none" stroke="${colour}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-dasharray="6 4"`, 0.05);
      }
      const [w, h] = pieceSize(f);
      const ghost =
        dx === 0 && dy === 0
          ? ""
          : symbolMarkup({ ...f, x: f.x + dx, y: f.y + dy, symbol: f.symbol ?? (f.kind === "symbol" ? undefined : ACCESS_SYMBOLS[f.kind]) }, SCREEN, symbolHref, 0.6);
      return ghost + outline(f.x, f.y, w, h);
    }
    const still = dx === 0 && dy === 0;
    const moved = sel.squares.map((c) => shifted(c, dx, dy));
    const floor = moved.length === 0 ? "" : `<path d="${cellsPath(moved)}" fill="${colour}" fill-opacity="${still ? 0.16 : 0.3}"/>${outlineMarkup(moved, colour)}`;
    // A room's own furniture is not marked piece by piece; its outline says enough.
    if (sel.room !== undefined && still) return floor;
    // In a wider selection, only what stands clear of the rooms picked up is marked by itself.
    const covered: Record<string, Owner> = Object.fromEntries(still ? moved.map((c) => [keyOf(c), "it"]) : []);
    const clear = (i: number) => {
      const f = plan().fixtures[i];
      if (f === undefined || moved.length === 0) return true;
      const [w, h] = "edge" in f ? [0, 0] : pieceSize(f);
      return pieceAt(covered, f.x + w / 2, f.y + h / 2) === undefined;
    };
    return [
      floor,
      ...sel.fixtures.filter(clear).map((index) => selectionMarkup({ type: "fixture", index }, dx, dy, colour)),
      ...sel.tiles.map((index) => selectionMarkup({ type: "tile", index }, dx, dy, colour)),
    ].join("");
  }

  /** A strip lying along a door's stretch of wall, so far out each side of it and so far on past its ends. */
  function stripMarkup(f: Pick<EdgeFixture, "x" | "y" | "edge" | "length">, out: number, look: string, past = 0): string {
    const [a, b] = edgeEnds(f);
    const [w, h] = [b[0] - a[0], b[1] - a[1]];
    return `<rect transform="translate(${a[0]} ${a[1]}) rotate(${(Math.atan2(h, w) * 180) / Math.PI})" x="${-past}" y="${-out}" width="${Math.hypot(w, h) + past * 2}" height="${out * 2}" ${look}/>`;
  }

  /** A line round cells, as thick on screen at any zoom. */
  function outlineMarkup(cells: readonly Cell[], colour: string, opacity = 1): string {
    const round = { name: "", cells: Object.fromEntries(cells.map((c) => [keyOf(c), "it"])) };
    const d = walls(round).map((side) => edgePath(storedEdge(side))).join("");
    return `<path d="${d}" fill="none" stroke="${colour}" stroke-opacity="${opacity}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="square" pointer-events="none"/>`;
  }

  function drawSelection(): void {
    layers.selection.innerHTML = selection === undefined ? "" : selectionMarkup(selection, drag?.dx ?? 0, drag?.dy ?? 0, SCREEN.fixture);
    drawInspector();
  }

  /** Select something, or nothing, and put the pieces that suit its room first in the library. */
  function select(sel: Selection | undefined): void {
    selection = sel;
    if (sel?.type === "group" && sel.room !== undefined) {
      const group = components().find((c) => c.key === baseKey(sel.room!))?.group;
      if (group !== undefined && group !== suits) {
        suits = group;
        drawRight();
        if (pieceSearch === "" && pieceKind === "" && library === "pieces") right.querySelector(".fp-browse")!.scrollTop = 0;
      }
    }
    for (const row of left.querySelectorAll<HTMLElement>(".fp-row[data-key]")) {
      row.classList.toggle("picked", sel?.type === "group" && sel.room !== undefined && baseKey(sel.room) === row.dataset["key"]);
    }
    drawSelection();
  }

  /** Give the selected room to another component, or make corridor of it. FP 9.2. */
  function reassign(to: string): void {
    const sel = selection;
    if (sel?.type !== "group" || sel.room === undefined) return;
    const component = components().find((c) => c.key === to);
    const owner = component === undefined ? CORRIDOR : component.rooms > 1 ? nextRoom(component, report.tallies.find((t) => t.key === to)) : to;
    commit(paint(plan(), deck, sel.squares, owner), { ...sel, room: owner });
  }

  /** What is selected, or about to be placed, and what can be done to it. FP 10.9.2. */
  function drawInspector(): void {
    const act = (label: string, what: () => void, title: string) => button(label, what, { class: "fp-small", title });
    const parts: HTMLElement[] = [];
    if (tool.kind === "symbol" || tool.kind === "tile" || tool.kind === "access") {
      const name = tool.kind === "symbol" ? symbolById(tool.id)?.name : tool.kind === "tile" ? tileById(tool.id)?.name : tool.access === "hatch" ? "Hatch" : tool.access === "lift" ? "Lift" : "Stairs";
      parts.push(
        el("strong", {}, [`Placing: ${name ?? "a piece"}`]),
        act(rotation === 0 ? "Turn" : `Turn (${rotation}°)`, turn, "Turn it a quarter (R)"),
        act(flipped ? "Flip (flipped)" : "Flip", flip, "Mirror it (F)"),
        act("Done", () => selectTool({ kind: "move" }), "Back to selecting (Esc)"),
      );
    } else if (shape === "slant" && strokeOwner() !== null) {
      const names: Readonly<Record<Tilt, string>> = { 45: "45°", 27: "Shallow, 2 to 1", 63: "Steep, 2 to 1" };
      parts.push(
        el("strong", {}, ["Slope"]),
        ...TILTS.map((t) => button(names[t], () => { tilt = t; drawInspector(); }, { class: `fp-small${t === tilt ? " on" : ""}`, "aria-pressed": String(t === tilt), title: "The slope a drag draws at, and the one square to it" })),
      );
    } else if (tool.kind === "cut") {
      const to = el("select", { "aria-label": "Who has the piece cut off", title: "What becomes of the piece cut off" });
      to.append(new Option("goes to what is next to it", "beside"), new Option("is taken away", "nobody"), new Option("becomes corridor", CORRIDOR));
      for (const { component, number } of numbered(components())) to.append(new Option(`becomes ${number}. ${shortLabel(component)}`, component.key));
      to.value = cutTo;
      if (to.value === "") to.value = cutTo = "beside";
      to.addEventListener("change", () => (cutTo = to.value));
      parts.push(el("strong", {}, ["The piece cut off"]), to, act("Done", () => selectTool({ kind: "move" }), "Back to selecting (Esc)"));
    } else if (selection !== undefined && drag?.moved !== true) {
      const sel = selection;
      const edge = sel.type === "fixture" ? plan().fixtures[sel.index] : undefined;
      const isEdge = edge !== undefined && "edge" in edge;
      if (sel.type === "group" && sel.room !== undefined) {
        const room = sel.room;
        const pick = el("select", { "aria-label": "What this room is", title: "Make this room something else" });
        const key = baseKey(room);
        const known = room === CORRIDOR || components().some((c) => c.key === key);
        if (!known) pick.append(new Option(`${nameOf(room)} (not in the design)`, key));
        for (const { component, number } of numbered(components())) pick.append(new Option(component.key === key ? nameOf(room) : `${number}. ${shortLabel(component)}`, component.key));
        pick.append(new Option("Corridor", CORRIDOR));
        pick.value = key;
        pick.addEventListener("change", () => reassign(pick.value));
        const size = formatSquares(squaresIn(sel.squares));
        const component = components().find((c) => c.key === key);
        const tally = report.tallies.find((t) => t.key === key);
        const wanted = component === undefined || tally === undefined || tally.target === 0 ? "" : component.rooms > 1 ? ` of ${squaresPerRoom(component)}` : formatSquares(tally.placed) === size ? ` of ${tally.target}` : ` here, ${formatSquares(tally.placed)} of ${tally.target}`;
        parts.push(pick, el("span", { class: "fp-count" }, [`${size}${wanted} squares`]));
        const region = roomOf(sel);
        if (region !== undefined && straighten(plan(), deck, region) !== plan()) parts.push(act("Straighten", () => straightenRoom(region), "Turn the steps in its edges into straight lines"));
        if (known) parts.push(act("Paint", () => selectTool(room === CORRIDOR ? { kind: "corridor" } : { kind: "paint", owner: room }), "Take up its brush, to add to it"));
      } else {
        parts.push(el("strong", {}, [titleOf(sel)]));
        if (sel.type !== "group" && !isEdge) {
          const under = roomUnder(sel);
          if (under !== undefined) parts.push(act("Its room", () => select(asRoom(under)), "Select the room it stands in; clicking it again does the same"));
        }
      }
      if (!isEdge) parts.push(act("Turn", turn, "Turn it a quarter (R)"), act("Flip", flip, "Mirror it (F)"));
      if (!isEdge) parts.push(act("Copy", duplicate, "Another of it, in the nearest space (Ctrl+D)"));
      if (!isEdge) {
        const to = el("select", { "aria-label": "Send to another deck", title: "Send it to another deck (Page Up, Page Down)" });
        to.append(new Option("To deck…", ""));
        for (const [i, d] of plan().decks.entries()) if (i !== deck) to.append(new Option(d.name, String(i)));
        to.append(new Option("A new deck", "new"));
        to.addEventListener("change", () => sendSelection(to.value === "new" ? "new" : Number(to.value)));
        parts.push(to);
      }
      parts.push(act("Delete", removeSelection, "Take it away (Delete)"));
    }
    inspector.hidden = parts.length === 0;
    inspector.replaceChildren(...parts);
  }

  /** The room a selection is, if it is one. */
  function roomOf(sel: Selection): Region | undefined {
    const first = sel.type === "group" && sel.room !== undefined ? sel.squares[0] : undefined;
    return first === undefined ? undefined : roomAt(...middleOfCell(first));
  }

  /** Straighten a room's steps, and keep it selected. FP 10.12.3. */
  function straightenRoom(region: Region): void {
    const next = straighten(plan(), deck, region);
    const now = next.decks[deck]!;
    // The room is wherever most of what it was still is.
    const old = new Set(region.squares.map(keyOf));
    const share = (r: Region) => r.squares.filter((c) => old.has(keyOf(c))).length;
    const [same] = regions(now).filter((r) => r.owner === region.owner).sort((a, b) => share(b) - share(a));
    commit(next, same === undefined ? undefined : { type: "group", room: same.owner, ...withShown(roomGroup(next, deck, same)) });
  }

  /** The room a piece stands in, by where its middle is. */
  function roomUnder(sel: Extract<Selection, { index: number }>): Region | undefined {
    const it = sel.type === "tile" ? plan().tiles[sel.index] : plan().fixtures[sel.index];
    if (it === undefined || "edge" in it) return undefined;
    const [w, h] = "tile" in it ? tileFootprint(it) : pieceSize(it);
    return roomAt(it.x + w / 2, it.y + h / 2);
  }

  /** How wide a door is, in squares: one in a slanted wall is longer than the squares it crosses. */
  const widthOf = (f: EdgeFixture): string => String(Math.round(Math.hypot(...edgeSize(f)) * 100) / 100);

  function titleOf(sel: Selection): string {
    if (sel.type === "tile") return plan().tiles[sel.index]?.code ?? "Tile";
    if (sel.type === "fixture") {
      const f = plan().fixtures[sel.index];
      if (f === undefined) return "";
      if ("edge" in f) return `${EDGE_NAMES[f.kind]}, ${widthOf(f)} wide`;
      return symbolById(f.symbol ?? (f.kind === "symbol" ? undefined : ACCESS_SYMBOLS[f.kind]))?.name ?? "Piece";
    }
    const rooms = new Set(sel.squares.map((c) => roomAt(...middleOfCell(c)))).size;
    const others = sel.fixtures.length + sel.tiles.length;
    const some = (n: number, what: string) => (n === 0 ? [] : [`${n} ${what}${n === 1 ? "" : "s"}`]);
    return [...some(rooms, "room"), ...some(others, others === 1 && rooms === 0 ? "piece" : "piece or door")].join(", ").replace("piece or doors", "pieces and doors");
  }

  /** Send what is selected to another deck, a new one with "new", into empty space there, and follow it. FP 4.3.3. */
  function sendSelection(to: number | "new"): void {
    const sel = selection;
    if (sel === undefined) return;
    let next = plan();
    const target = to === "new" ? next.decks.length : to;
    if (to === "new") next = addDeck(next);
    const moved = moveGroupToDeck(next, deck, asGroup(sel), target);
    if (moved === undefined) return;
    deck = target;
    commit(moved.plan, sel.type === "group" ? { ...sel, ...moved.group } : sel);
    bring(groupBox(plan(), asGroup(selection)));
  }

  // ------------------------------------------------------------------- copies

  /** Lay a copy down in the nearest space to a place, and select it. */
  function layCopy(clip: Clip, x: number, y: number): void {
    const [px, py] = besides(plan(), deck, clip, x, y);
    const to = ownersForCopy(plan(), roomsOf);
    const done = pasteClip(plan(), deck, clip, px, py, to);
    const { squares, fixtures, tiles } = done.group;
    const d = done.plan.decks[deck];
    const owners = new Set(squares.map((c) => d?.cells[keyOf(c)]));
    const [only] = owners;
    const alone = squares.length === 0 && fixtures.length + tiles.length === 1;
    tool = { kind: "move" };
    commit(
      done.plan,
      alone
        ? fixtures.length === 1 ? { type: "fixture", index: fixtures[0]! } : { type: "tile", index: tiles[0]! }
        : { type: "group", ...(owners.size === 1 && only !== undefined ? { room: only } : {}), ...done.group },
    );
    bring(groupBox(plan(), done.group));
  }

  /** Another of what is selected, beside it. */
  function duplicate(): void {
    const group = asGroup(selection);
    const box = groupBox(plan(), group);
    const clip = copyGroup(plan(), deck, group);
    if (box !== undefined && clip !== undefined) layCopy(clip, box.x, box.y);
  }

  function copySelection(): void {
    const group = asGroup(selection);
    const box = groupBox(plan(), group);
    const clip = copyGroup(plan(), deck, group);
    if (box !== undefined && clip !== undefined) copied = { clip, deck, x: box.x, y: box.y };
  }

  function pasteCopied(): void {
    if (copied !== undefined) layCopy(copied.clip, copied.x, copied.y);
  }

  /**
   * A stroke of the brush: the cells painted so far, and the corner of the
   * brush where it last was. With Shift it is a rectangle from where it began.
   */
  let stroke:
    | { readonly owner: Owner | undefined; cells: Map<string, [number, number]>; last: [number, number]; anchor?: [number, number]; slant?: { from: readonly [number, number]; to: readonly [number, number] } }
    | undefined;
  /** A door, valve, opening or wall being drawn: which way it runs, its line, its two ends along it, and where the drag began. One in a slanted wall has the cell of that it began in instead of a line. */
  let doorDrag: { edge: "n" | "w"; fixed: number; start: number; end: number; from: readonly [number, number]; slant?: NearSlant } | undefined;
  /** A line being drawn with Cut, and whether Shift asks for its other side. */
  let cutDrag: { from: readonly [number, number]; to: readonly [number, number]; other: boolean } | undefined;
  /** Something being dragged: `again` when it was selected already, so a click without a drag goes on to what is under it. */
  let drag: { from: [number, number]; dx: number; dy: number; again: boolean; moved: boolean } | undefined;
  /** The middle line being dragged along. */
  let lineDrag = false;
  /** A box being drawn with Shift and a drag, to pick up or clear everything in it. FP 10.9.1. */
  let marquee: { from: [number, number]; to: [number, number] } | undefined;
  let pan: { x: number; y: number; vx: number; vy: number; click?: Point; moved: boolean } | undefined;
  let spaceHeld = false;
  /** Fingers on the deck, and where each is. Two of them move the view and zoom it. FP 10.13. */
  const fingers = new Map<number, { clientX: number; clientY: number }>();
  /** Two fingers have been down, and until all are up none of them draws. */
  let pinching = false;
  /** A finger down with a piece in hand, which is placed where the finger lifts. */
  let placing = false;

  /** The middle of the two fingers, and how far apart they are. */
  function spread(): { clientX: number; clientY: number; apart: number } {
    const [a, b] = [...fingers.values()] as [{ clientX: number; clientY: number }, { clientX: number; clientY: number }];
    return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2, apart: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) };
  }

  /** Let go of whatever was being drawn or moved, leaving the plan as it was. */
  function dropGesture(): void {
    pan = undefined;
    canvas.classList.remove("fp-panning");
    lineDrag = false;
    marquee = undefined;
    stroke = undefined;
    doorDrag = undefined;
    cutDrag = undefined;
    drag = undefined;
    placing = false;
    drawSelection();
    drawPreview();
  }

  function strokeOwner(): Owner | undefined | null {
    if (tool.kind === "paint") return tool.owner;
    if (tool.kind === "corridor") return CORRIDOR;
    if (tool.kind === "erase") return undefined;
    return null;
  }

  /** The square under the pointer, which is where the brush paints: editing is in whole squares. FP 4.2.2. */
  function brushAt(p: Point): [number, number] {
    return [Math.floor(p.px), Math.floor(p.py)];
  }

  /** The cells a stroke covers: everywhere the brush went, or the rectangle from where it began to where it is. */
  function strokeCells(s: NonNullable<typeof stroke>): readonly Cell[] {
    if (s.slant !== undefined) return slanted(plan().decks[deck]!, s.slant.from, s.slant.to, tilt).cells;
    if (s.anchor === undefined) return [...s.cells.values()];
    const x0 = Math.min(s.anchor[0], s.last[0]);
    const y0 = Math.min(s.anchor[1], s.last[1]);
    const x1 = Math.max(s.anchor[0], s.last[0]);
    const y1 = Math.max(s.anchor[1], s.last[1]);
    return area(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /** Lay the brush everywhere between its last corner and this one, so a fast drag leaves no gaps. */
  function sweep(s: NonNullable<typeof stroke>, to: [number, number]): void {
    for (const [sx, sy] of line(s.last, to)) for (const c of area(sx, sy, 1, 1)) s.cells.set(cellKey(c[0], c[1]), c);
  }

  /**
   * The door or valve being placed, on whole squares: a click puts one in the
   * square of wall under the pointer, a drag along the wall makes a door as
   * many squares long as the drag. An iris valve is always a square. Move can
   * slide either half a square afterwards. FP 7.1.1.
   */
  function doorSpan(): EdgeFixture | undefined {
    if (doorDrag === undefined || tool.kind !== "edge") return undefined;
    const { edge, fixed, start, end, slant, from: began } = doorDrag;
    if (slant !== undefined) return { kind: tool.edge, deck, ...slantSpan(plan().decks[deck]!, slant, start, end, tool.edge === "iris") };
    // A wall put in can run on the slant where there is no wall yet, if that is the way the drag goes.
    if (tool.edge === "wall" && hover !== undefined) {
      const [dx, dy] = [Math.abs(hover.px - began[0]), Math.abs(hover.py - began[1])];
      const line = Math.min(dx, dy) > Math.max(dx, dy) * 0.24 ? lineOf(began, [hover.px, hover.py]) : undefined;
      if (line !== undefined) return { kind: "wall", deck, x: line.x, y: line.y, edge: line.edge, length: Math.max(line.wide, line.high) };
    }
    const a = Math.floor(start);
    const b = tool.edge === "iris" ? a : Math.floor(end);
    const from = Math.min(a, b);
    const length = Math.abs(b - a) + 1;
    const at = edge === "n" ? { x: from, y: fixed } : { x: fixed, y: from };
    return { kind: tool.edge, deck, ...at, edge, ...(length !== 1 ? { length } : {}) };
  }

  /** How far along a slanted wall a point is, as `slantSpan` measures it, twice over for a click. */
  function alongSlant({ x, y, slant }: NearSlant, p: Point): [number, number] {
    const [a, b] = slantEnds(x, y, slant);
    const [wx, wy] = [b[0] - a[0], b[1] - a[1]];
    const s = ((p.px - a[0]) * wx + (p.py - a[1]) * wy) / (wx * wx + wy * wy);
    const along = slopeOf(slant).endsWith("t") ? a[1] + wy * s : a[0] + wx * s;
    return [along, along];
  }

  /** What Cut would take off just now: its line, the cells to that side of it, and whose they become. FP 10.12.1. */
  function cutting(): { line: SlantLine; cells: Cell[]; owner: Owner | undefined } | undefined {
    const d = plan().decks[deck];
    const line = cutDrag === undefined ? undefined : lineOf(cutDrag.from, cutDrag.to);
    if (d === undefined || line === undefined) return undefined;
    const side = sideToCut(d, line);
    const half = cutDrag!.other ? sidesOf(line).find((h) => h !== side)! : side;
    const component = components().find((c) => c.key === cutTo);
    const owner =
      cutTo === "nobody" ? undefined
      : cutTo === "beside" ? besideCut(d, line, half)
      : component !== undefined && component.rooms > 1 ? nextRoom(component, report.tallies.find((t) => t.key === component.key))
      : cutTo;
    return { line, cells: triangleOn(line, half), owner };
  }

  function drawPreview(): void {
    const parts: string[] = [];
    if (cutDrag !== undefined) {
      const cut = cutting();
      if (cut !== undefined) {
        for (const reflect of mirror === undefined ? [(c: Cell) => c] : [(c: Cell) => c, (c: Cell) => mirrorCell(c, mirror!)]) {
          const cells = cut.cells.map(reflect);
          const colour = floorColour(cut.owner);
          parts.push(`<path d="${cellsPath(cells)}" fill="${colour}" opacity="${cut.owner === undefined ? 0.4 : 0.85}"/>${outlineMarkup(cells, cut.owner === undefined ? SCREEN.warn : SCREEN.fixture)}`);
        }
      }
    }
    if (marquee !== undefined) {
      const x = Math.min(marquee.from[0], marquee.to[0]);
      const y = Math.min(marquee.from[1], marquee.to[1]);
      const w = Math.abs(marquee.to[0] - marquee.from[0]);
      const h = Math.abs(marquee.to[1] - marquee.from[1]);
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${SCREEN.fixture}" fill-opacity="0.08" stroke="${SCREEN.fixture}" stroke-width="0.05" stroke-dasharray="0.2 0.12"/>`);
    } else if (stroke !== undefined) {
      const colour = floorColour(stroke.owner);
      // One shape, so the preview has no seams either; erasing shows as a faint red wash.
      const cells = strokeCells(stroke);
      const both = mirror === undefined ? cells : [...cells, ...cells.map((c) => mirrorCell(c, mirror!))];
      parts.push(`<path d="${cellsPath(both)}" fill="${colour}" opacity="${stroke.owner === undefined ? 0.35 : 0.85}"/>${outlineMarkup(both, stroke.owner === undefined ? SCREEN.warn : SCREEN.fixture)}`);
    } else if (doorDrag !== undefined) {
      const span = doorSpan();
      for (const it of span === undefined ? [] : bothSides(span)) {
        if (!("edge" in it)) continue;
        parts.push(stripMarkup(it, 0.15, `fill="${SCREEN.fixture}" fill-opacity="0.5"`));
      }
    } else if (hover !== undefined && drag === undefined) {
      if (tool.kind === "symbol") {
        const symbol = symbolById(tool.id);
        if (symbol !== undefined) {
          const [w, h] = footprint(symbol, rotation);
          const [ox, oy] = centredOrigin(hover, w, h);
          parts.push(`<rect x="${ox}" y="${oy}" width="${w}" height="${h}" fill="${SCREEN.fixture}" fill-opacity="0.12" stroke="${SCREEN.fixture}" stroke-width="0.04"/>`);
          for (const it of bothSides({ kind: "symbol", deck, x: ox, y: oy, rotation, flip: flipped, symbol: tool.id })) {
            if (!("edge" in it)) parts.push(symbolMarkup(it, SCREEN, symbolHref, 0.7));
          }
        }
      } else if (tool.kind === "tile") {
        const entry = tileById(tool.id);
        if (entry !== undefined) {
          const ghost = ghostTile(entry, hover);
          const [w, h] = tileFootprint(ghost);
          parts.push(`<rect x="${ghost.x}" y="${ghost.y}" width="${w}" height="${h}" fill="${SCREEN.fixture}" fill-opacity="0.08" stroke="${SCREEN.fixture}" stroke-width="0.05"/>`);
          parts.push(tileMarkup(ghost, SCREEN, tileHref(entry.id), 0.65));
        }
      } else if (tool.kind === "access") {
        const [ox, oy] = centredOrigin(hover, 1, 1);
        parts.push(symbolMarkup({ x: ox, y: oy, rotation, flip: flipped, symbol: tool.symbol ?? ACCESS_SYMBOLS[tool.access] }, SCREEN, symbolHref, 0.6));
      } else if (tool.kind === "edge") {
        const edge = nearestWall(hover);
        const span =
          "slant" in edge ? slantSpan(plan().decks[deck]!, edge, ...alongSlant(edge, hover), true)
          : edge.edge === "n" ? { ...edge, x: Math.floor(hover.px) }
          : { ...edge, y: Math.floor(hover.py) };
        parts.push(stripMarkup(span, 0.12, `fill="${SCREEN.fixture}" fill-opacity="0.35"`));
      } else if (tool.kind === "move") {
        // What a press here would pick up.
        const stack = stackAt(hover);
        if (stack[0] !== undefined && !stack.some((it) => same(it, selection)) && !(selection?.type === "group" && inGroup(selection, hover))) {
          const it = stack[0];
          parts.push(it.type === "group" ? outlineMarkup(it.squares, SCREEN.fixture, 0.55) : `<g opacity="0.6">${selectionMarkup(it, 0, 0, SCREEN.fixture)}</g>`);
        }
      } else if (tool.kind === "cut" || (shape === "slant" && strokeOwner() !== null)) {
        // Where a line would start from: the half square nearest.
        if (cutDrag === undefined) parts.push(`<circle cx="${toHalf(hover.px)}" cy="${toHalf(hover.py)}" r="0.14" fill="${SCREEN.fixture}" fill-opacity="0.8"/>`);
      } else {
        const [bx, by] = brushAt(hover);
        parts.push(`<rect x="${bx}" y="${by}" width="1" height="1" fill="none" stroke="${floorColour(strokeOwner() ?? undefined)}" stroke-width="0.06"/>`);
      }
    }
    layers.preview.innerHTML = parts.join("");
    drawReadout();
  }

  /** A door or a piece, and with Mirror its fellow across the middle line, unless it stands on the line. FP 10.10. */
  function bothSides(f: Fixture): Fixture[] {
    if (mirror === undefined) return [f];
    const other = mirrorFixture(f, mirror);
    return other.x === f.x && other.y === f.y ? [f] : [other, f];
  }

  /** The size of what is being drawn or how far it has been dragged, and how much of the room that makes. FP 10.3.1. */
  function drawReadout(): void {
    let text = "";
    if (cutDrag !== undefined) {
      const cut = cutting();
      const d = plan().decks[deck];
      if (cut !== undefined && d !== undefined) {
        text = `${cut.line.wide} × ${cut.line.high}: ${formatSquares(cut.owner === undefined ? takenOff(d, cut.cells) : squaresIn(piecesUnder(d, cut.cells)))} off${cut.owner === undefined ? "" : ` to ${nameOf(cut.owner)}`}`;
      }
      readout.dataset["fit"] = "";
    } else if (stroke !== undefined) {
      const cells = strokeCells(stroke);
      const [w, h] = stroke.anchor === undefined ? [0, 0] : [Math.abs(stroke.last[0] - stroke.anchor[0]) + 1, Math.abs(stroke.last[1] - stroke.anchor[1]) + 1];
      const size = formatSquares(squaresIn(cells));
      if (stroke.slant !== undefined) {
        const it = slanted(plan().decks[deck]!, stroke.slant.from, stroke.slant.to, tilt);
        text = it.band ? `${it.wide.toFixed(2)} wide = ${size}` : `${it.wide.toFixed(2)} × ${it.long.toFixed(2)} = ${size}`;
      } else text = stroke.anchor === undefined ? `${size} squares` : `${w} × ${h} = ${size}`;
      const owner = stroke.owner;
      const component = owner === undefined ? undefined : components().find((c) => c.key === baseKey(owner));
      const tally = component === undefined ? undefined : report.tallies.find((t) => t.key === component.key);
      if (owner !== undefined && component !== undefined && tally !== undefined && tally.target > 0) {
        const there = plan().decks[deck]?.cells ?? {};
        const n = instanceOf(owner);
        const mine = (o: Owner | undefined) => o !== undefined && (n === undefined ? baseKey(o) === component.key : o === owner);
        // With Mirror, a stateroom's other half is another stateroom, but anything else counts both sides.
        const all = new Map<string, Cell>((mirror === undefined || n !== undefined ? cells : [...cells, ...cells.map((c) => mirrorCell(c, mirror!))]).map((c) => [keyOf(c), c]));
        const fresh = squaresIn([...all.values()].filter((c) => {
          const piece = pieceAt(there, ...middleOfCell(c));
          return !mine(piece === undefined ? undefined : there[keyOf(piece)]);
        }));
        // Slivers and all, so those of what is there and those of what is new are added up together. FP 4.2.4.
        const before = [...allSquares(plan())].reduce((sum, square) => sum + (mine(square.owner) ? square.area : 0), 0);
        const now = usable(before + fresh);
        const target = n === undefined ? tally.target : squaresPerRoom(component);
        text += `   ${nameOf(owner)} ${now} of ${target}`;
        readout.dataset["fit"] = now === target ? "met" : now > target ? "over" : "";
      } else readout.dataset["fit"] = "";
    } else if (drag?.moved === true) {
      const way = (v: number, more: string, less: string) => (v === 0 ? [] : [`${v > 0 ? more : less} ${Math.abs(v)}`]);
      text = [...way(drag.dx, "→", "←"), ...way(drag.dy, "↓", "↑")].join("  ");
      readout.dataset["fit"] = "";
    } else if (doorDrag !== undefined) {
      const span = doorSpan();
      text = span === undefined || (span.length ?? 1) === 1 ? "" : `${widthOf(span)} wide`;
      readout.dataset["fit"] = "";
    }
    readout.hidden = text === "" || hover === undefined;
    readout.textContent = text;
    if (hover === undefined || readout.hidden) return;
    const x = (hover.px - view.x) * view.scale + 16;
    const y = (hover.py - view.y) * view.scale + 18;
    readout.style.left = `${Math.min(x, canvas.clientWidth - readout.offsetWidth - 6)}px`;
    readout.style.top = `${Math.min(y, canvas.clientHeight - readout.offsetHeight - 6)}px`;
  }

  function ghostTile(entry: TileEntry, p: Point): PlacedTile {
    const footprintOf = rotation === 90 || rotation === 270 ? [entry.squares[1], entry.squares[0]] : [entry.squares[0], entry.squares[1]];
    const [ox, oy] = centredOrigin(p, footprintOf[0]!, footprintOf[1]!);
    // Adventure Class images carry two squares of margin all round; the real size replaces this once the image is read.
    const pixels = readTile(entry.id)?.pixels ?? ([(entry.squares[0] + 4) * 60, (entry.squares[1] + 4) * 60] as const);
    return { deck, x: ox, y: oy, rotation, ...(flipped ? { flip: true } : {}), tile: entry.id, squares: entry.squares, pixels, code: entry.code };
  }

  /** Where the pointer is and what is there, and what the tool in hand does. */
  function drawStatus(): void {
    if (hover === undefined) statusWhere.textContent = "";
    else {
      const owner = ownerAt(hover);
      statusWhere.textContent = `${hover.px.toFixed(1)}, ${hover.py.toFixed(1)}  ${owner === undefined ? "Empty" : nameOf(owner)}`;
    }
    const other = shape === "box" ? "Shift for a brush" : "Shift for a box";
    const drags = { box: "Drag a box", brush: "Drag to paint", slant: "Drag along a slope for a corridor, corner to corner for a room" }[shape];
    const hints: Record<Tool["kind"], string> = {
      move: selection === undefined ? "Click a room, a piece or a door to select it; drag to move it. Shift+drag selects everything in a box." : "Drag or arrows move it, by half squares. Click it again for what is under it. Ctrl+click adds more.",
      paint: `Painting ${tool.kind === "paint" ? nameOf(tool.owner) : ""}. ${drags}; ${other}. Alt+click paints with what is under the pointer.`,
      corridor: `Painting corridor. ${drags}; ${other}.`,
      cut: "Drag a line across a room's corner, or along a side of the ship, at 45° or two to one: what is outside it comes off. Shift takes the other side.",
      erase: shape === "slant" ? "Drag on the slant to clear floor; Shift for a box, which takes the pieces too." : shape === "box" ? "Drag a box to clear it, pieces and all; Shift for a brush, which clears only floor." : "Drag to clear floor; Shift for a box, which takes the pieces too.",
      edge:
        tool.kind !== "edge" ? "" : { door: "Click a wall for a door, drag along it for a wider one. Click it again to take it out.", iris: "Click a wall for an iris valve. Click it again to take it out.", open: "Click a wall to take a square of it out, drag along it for more.", wall: "Click a square's edge for a wall, drag along the line for a longer one." }[tool.edge],
      access: "Click to place it. R turns, F flips.",
      symbol: "Click to place it, as many as you like. R turns, F flips, Esc when done.",
      tile: "Click to place it. R turns, F flips, Esc when done.",
    };
    if (matchMedia("(pointer: coarse)").matches) {
      hints.move = "Tap a room, a piece or a door to select it, then drag to move it. Two fingers move the deck and zoom.";
      hints.paint = `Painting ${tool.kind === "paint" ? nameOf(tool.owner) : ""}. ${drags}.`;
      hints.corridor = `Painting corridor. ${drags}.`;
      hints.cut = "Drag a line across a room's corner, or along a side of the ship, at 45° or two to one: what is outside it comes off.";
      hints.erase = shape === "slant" ? "Drag on the slant to clear floor." : shape === "box" ? "Drag a box to clear it, pieces and all." : "Drag to clear floor.";
      hints.edge = hints.edge.replaceAll("Click", "Tap");
      hints.access = hints.symbol = hints.tile = "Drag it into place and lift to put it down.";
    }
    statusHint.textContent = `${hints[tool.kind]}${mirror !== undefined && tool.kind !== "move" ? " Mirror is on: both sides at once." : ""}`;
  }

  // ------------------------------------------------------------ interaction

  svg.addEventListener("contextmenu", (event) => event.preventDefault());

  svg.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      if (event.isPrimary) {
        fingers.clear();
        pinching = false;
      }
      fingers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
      if (fingers.size > 1) {
        pinching = true;
        hover = undefined;
        svg.setPointerCapture(event.pointerId);
        dropGesture();
        return;
      }
    }
    if (event.button === 1 || event.button === 2 || spaceHeld) {
      pan = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false, ...(event.button === 2 && !spaceHeld ? { click: at(event) } : {}) };
      svg.setPointerCapture(event.pointerId);
      canvas.classList.add("fp-panning");
      return;
    }
    if (event.button !== 0) return;
    const p = at(event);
    hover = p;
    svg.setPointerCapture(event.pointerId);
    if (mirror !== undefined && (event.target as Element).closest(".fp-grip") !== null) {
      lineDrag = true;
      return;
    }
    // Alt and a click takes up the brush of whatever is under the pointer. FP 10.6.1.
    if (event.altKey) {
      const owner = ownerAt(p);
      if (owner === CORRIDOR) selectTool({ kind: "corridor" });
      else if (owner !== undefined && components().some((c) => c.key === baseKey(owner))) selectTool({ kind: "paint", owner });
      return;
    }

    if (tool.kind === "move") {
      if (event.shiftKey) {
        marquee = { from: [p.px, p.py], to: [p.px, p.py] };
        drawPreview();
        return;
      }
      // Ctrl and a click adds what is under the pointer to the selection, or
      // takes it out if it is in already. FP 10.9.1.
      if (event.ctrlKey || event.metaKey) {
        drag = undefined;
        select(toggled(selection, stackAt(p)[0]));
        return;
      }
      // A drag on what is selected already moves it, whatever lies over it there.
      const stack = stackAt(p);
      const several = selection?.type === "group" && selection.room === undefined;
      const again = several ? inGroup(asGroup(selection), p) : stack.some((it) => same(it, selection));
      if (!again) select(stack[0]);
      // A finger on empty deck moves the view, which has no other button to do it with.
      if (event.pointerType === "touch" && stack.length === 0 && !again) {
        pan = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false };
        return;
      }
      drag = selection === undefined ? undefined : { from: [p.px, p.py], dx: 0, dy: 0, again, moved: false };
      drawPreview();
      return;
    }
    if (tool.kind === "cut") {
      cutDrag = { from: [p.px, p.py], to: [p.px, p.py], other: event.shiftKey };
      drawPreview();
      return;
    }
    const owner = strokeOwner();
    if (owner !== null) {
      const start = brushAt(p);
      if (shape === "slant" && !event.shiftKey) {
        stroke = { owner, cells: new Map(), last: start, slant: { from: [p.px, p.py], to: [p.px, p.py] } };
        drawPreview();
        return;
      }
      stroke = { owner, cells: new Map(), last: start, ...((shape === "box") !== event.shiftKey ? { anchor: start } : {}) };
      sweep(stroke, start);
      drawPreview();
      return;
    }
    if (tool.kind === "edge") {
      const edge = nearestWall(p);
      if ("slant" in edge) {
        const [along] = alongSlant(edge, p);
        doorDrag = { edge: "n", fixed: 0, start: along, end: along, from: [p.px, p.py], slant: edge };
        drawPreview();
        return;
      }
      const along = edge.edge === "n" ? p.px : p.py;
      doorDrag = { edge: edge.edge, fixed: edge.edge === "n" ? edge.y : edge.x, start: along, end: along, from: [p.px, p.py] };
      drawPreview();
      return;
    }
    // A finger places when it lifts: until then it may turn out to be the first of two.
    if (event.pointerType === "touch") {
      placing = true;
      drawPreview();
      return;
    }
    placeAt(p);
  });

  /** Put the piece in hand down. */
  function placeAt(p: Point): void {
    if (tool.kind === "tile") {
      const entry = tileById(tool.id);
      if (entry === undefined) return;
      // The image is read first, so the tile is placed knowing its true size.
      void readFolderImage(entry.id).then(() => {
        const tile = ghostTile(entry, p);
        const other = mirror === undefined ? tile : mirrorTile(tile, mirror);
        const next = other.x === tile.x && other.y === tile.y ? plan() : placeTile(plan(), other);
        commit(placeTile(next, tile));
      });
      return;
    }
    // Placing always places, even over another piece: a chair goes on a
    // fitted room's floor. Taking a piece away is Move and Delete.
    if (tool.kind === "access") {
      const [ox, oy] = centredOrigin(p, 1, 1);
      const fixture: Fixture = {
        kind: tool.access,
        deck,
        x: ox,
        y: oy,
        rotation,
        ...(flipped ? { flip: true } : {}),
        ...(tool.symbol === undefined ? {} : { symbol: tool.symbol }),
      };
      placeBoth(fixture);
      return;
    }
    if (tool.kind === "symbol") {
      const symbol = symbolById(tool.id);
      if (symbol === undefined) return;
      const [w, h] = footprint(symbol, rotation);
      const [ox, oy] = centredOrigin(p, w, h);
      recent = [symbol.id, ...recent.filter((id) => id !== symbol.id)].slice(0, RECENT);
      placeBoth({ kind: "symbol", deck, x: ox, y: oy, rotation, ...(flipped ? { flip: true } : {}), symbol: symbol.id });
    }
  }

  function placeBoth(f: Fixture): void {
    commit(bothSides(f).reduce((next, it) => placeFixture(next, it), plan()));
  }

  svg.addEventListener("dblclick", (event) => {
    if (mirror === undefined || (event.target as Element).closest(".fp-grip") === null) return;
    const across = mirror.across === "x" ? "y" : "x";
    const seen = visibleArea();
    mirror = middleLine(plan(), across) ?? { across, at: Math.round(across === "x" ? (seen.minX + seen.maxX) / 2 : (seen.minY + seen.maxY) / 2) };
    drawMiddle();
  });

  svg.addEventListener("pointermove", (event) => {
    if (fingers.has(event.pointerId)) {
      const before = fingers.size === 2 ? spread() : undefined;
      fingers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
      if (before !== undefined) {
        const now = spread();
        view = { ...view, x: view.x - (now.clientX - before.clientX) / view.scale, y: view.y - (now.clientY - before.clientY) / view.scale };
        zoom(now.apart / before.apart, now);
      }
    }
    if (pinching && event.pointerType === "touch") return;
    if (pan !== undefined) {
      if (Math.hypot(event.clientX - pan.x, event.clientY - pan.y) > 3) pan.moved = true;
      if (!pan.moved) return;
      view = { ...view, x: pan.vx - (event.clientX - pan.x) / view.scale, y: pan.vy - (event.clientY - pan.y) / view.scale };
      placeViewBox();
      return;
    }
    const p = at(event);
    const before = hover;
    hover = p;
    if (lineDrag && mirror !== undefined) {
      mirror = { ...mirror, at: toHalf(mirror.across === "x" ? p.px : p.py) };
      drawMiddle();
      return;
    }
    if (marquee !== undefined) {
      marquee = { ...marquee, to: [p.px, p.py] };
      drawPreview();
      return;
    }
    if (drag !== undefined) {
      const dx = toHalf(p.px - drag.from[0]);
      const dy = toHalf(p.py - drag.from[1]);
      if (dx !== drag.dx || dy !== drag.dy) {
        drag = { ...drag, dx, dy, moved: true };
        drawSelection();
      }
      drawReadout();
      return;
    }
    if (cutDrag !== undefined) {
      cutDrag = { ...cutDrag, to: [p.px, p.py], other: event.shiftKey };
      drawPreview();
      return;
    }
    if (stroke?.slant !== undefined) {
      stroke.slant = { ...stroke.slant, to: [p.px, p.py] };
      drawPreview();
      return;
    }
    if (stroke !== undefined) {
      const next = brushAt(p);
      if (next[0] !== stroke.last[0] || next[1] !== stroke.last[1]) {
        if (stroke.anchor === undefined) sweep(stroke, next);
        stroke.last = next;
        drawPreview();
      } else drawReadout();
      return;
    }
    if (doorDrag?.slant !== undefined) {
      doorDrag = { ...doorDrag, end: alongSlant(doorDrag.slant, p)[0] };
      drawPreview();
      return;
    }
    if (doorDrag !== undefined) {
      // A drag runs the way it goes: along the grid line nearest where it
      // began, across or down, whichever the pointer has gone further.
      const [ox, oy] = doorDrag.from;
      const dx = Math.abs(p.px - ox);
      const dy = Math.abs(p.py - oy);
      const runs: "n" | "w" = dx >= dy ? "n" : "w";
      if (Math.max(dx, dy) >= 0.75 && runs !== doorDrag.edge) {
        doorDrag = runs === "n"
          ? { ...doorDrag, edge: "n", fixed: Math.round(oy), start: ox, end: ox }
          : { ...doorDrag, edge: "w", fixed: Math.round(ox), start: oy, end: oy };
      }
      const end = doorDrag.edge === "n" ? p.px : p.py;
      if (Math.floor(end) !== Math.floor(doorDrag.end) || (tool.kind === "edge" && tool.edge === "wall")) {
        doorDrag = { ...doorDrag, end };
        drawPreview();
      } else drawReadout();
      return;
    }
    if (before === undefined || before.x !== p.x || before.y !== p.y || tool.kind === "edge" || tool.kind === "symbol" || tool.kind === "tile" || tool.kind === "move" || tool.kind === "cut" || shape === "slant") {
      drawStatus();
      drawPreview();
    }
  });

  /** Take off what Cut has marked, on both sides with Mirror. FP 10.12.1. */
  function endCut(): void {
    const cut = cutting();
    cutDrag = undefined;
    if (cut !== undefined) {
      const next = cutOff(plan(), deck, cut.cells, cut.owner);
      commit(mirror === undefined ? next : cutOff(next, deck, cut.cells.map((c) => mirrorCell(c, mirror!)), cut.owner));
    }
    drawPreview();
  }

  function endStroke(): void {
    if (stroke === undefined) return;
    const done = stroke;
    stroke = undefined;
    // Erasing a box with Shift clears the pieces in it as well as the floor. FP 10.9.1.
    if (done.owner === undefined && done.anchor !== undefined) {
      const [x0, x1] = [Math.min(done.anchor[0], done.last[0]), Math.max(done.anchor[0], done.last[0]) + 1];
      const [y0, y1] = [Math.min(done.anchor[1], done.last[1]), Math.max(done.anchor[1], done.last[1]) + 1];
      let next = plan();
      const boxes = [[x0, y0, x1, y1] as const];
      if (mirror !== undefined) {
        const { across, at: line } = mirror;
        boxes.push(across === "x" ? [2 * line - x1, y0, 2 * line - x0, y1] : [x0, 2 * line - y1, x1, 2 * line - y0]);
      }
      const groups = boxes.map((b) => gather(...b, false));
      const together = (pick: (g: Group) => readonly number[]) => [...new Set(groups.flatMap(pick))];
      next = removeGroup(next, deck, { squares: groups.flatMap((g) => g.squares), fixtures: together((g) => g.fixtures), tiles: together((g) => g.tiles) });
      commit(next);
      drawPreview();
      return;
    }
    const cells = strokeCells(done);
    if (done.slant !== undefined && done.owner === undefined) {
      const both = mirror === undefined ? cells : [...cells, ...cells.map((c) => mirrorCell(c, mirror!))];
      commit(cutOff(plan(), deck, both, undefined));
      drawPreview();
      return;
    }
    commit(mirror === undefined ? paint(plan(), deck, cells, done.owner) : paintBoth(plan(), deck, cells, done.owner, mirror, roomsOf));
    advanceStateroom();
  }

  /** Pick up everything in the box drawn with Shift, as one selection. */
  function endMarquee(): void {
    const done = marquee;
    marquee = undefined;
    if (done === undefined) return;
    const group = gather(
      Math.min(done.from[0], done.to[0]),
      Math.min(done.from[1], done.to[1]),
      Math.max(done.from[0], done.to[0]),
      Math.max(done.from[1], done.to[1]),
      true,
    );
    const empty = group.squares.length === 0 && group.fixtures.length === 0 && group.tiles.length === 0;
    drawPreview();
    select(empty ? undefined : { type: "group", ...group });
    drawStatus();
  }

  function endDoor(): void {
    const span = doorSpan();
    doorDrag = undefined;
    if (span === undefined) return;
    // Clicking a wall that already has exactly this door or valve takes it out.
    const like = (it: EdgeFixture) =>
      plan().fixtures.find(
        (f) => "edge" in f && f.deck === deck && f.kind === it.kind && f.x === it.x && f.y === it.y && f.edge === it.edge && (f.length ?? 1) === (it.length ?? 1),
      );
    if (like(span) === undefined) {
      placeBoth(span);
      return;
    }
    const gone = bothSides(span).flatMap((it) => ("edge" in it ? [like(it)] : [])).filter((f) => f !== undefined);
    commit(gone.reduce((next, f) => removeFixture(next, f), plan()));
  }

  function endDrag(): void {
    const done = drag;
    drag = undefined;
    if (done === undefined || selection === undefined || (done.dx === 0 && done.dy === 0)) {
      // A click on what was selected already goes on to the next thing there: a bed, the room it is in, the tile under that.
      if (done?.again === true && !done.moved && hover !== undefined) {
        const stack = stackAt(hover);
        const now = stack.findIndex((it) => same(it, selection));
        select(stack[(now + 1) % stack.length]);
      } else drawSelection();
      drawPreview();
      drawStatus();
      return;
    }
    moveSelection(done.dx, done.dy);
  }

  /** Move the selection by whole or half squares. FP 10.9. */
  function moveSelection(dx: number, dy: number): void {
    const sel = selection;
    if (sel === undefined) return;
    if (sel.type === "fixture") {
      const f = plan().fixtures[sel.index];
      if (f !== undefined) commit(replaceFixture(plan(), sel.index, { ...f, x: toHalf(f.x + dx), y: toHalf(f.y + dy) }), sel);
    } else if (sel.type === "tile") {
      const t = plan().tiles[sel.index];
      if (t !== undefined) commit(replaceTile(plan(), sel.index, { ...t, x: toHalf(t.x + dx), y: toHalf(t.y + dy) }), sel);
    } else {
      commit(moveGroup(plan(), deck, sel, dx, dy), {
        ...sel,
        squares: sel.squares.map((c) => shifted(c, dx, dy)),
      });
    }
  }

  /** After drawing one of a component's rooms, move the brush on to the next one not yet drawn. */
  function advanceStateroom(): void {
    if (tool.kind !== "paint") return;
    const n = instanceOf(tool.owner);
    if (n === undefined) return;
    const key = baseKey(tool.owner);
    const component = components().find((c) => c.key === key);
    const tally = report.tallies.find((t) => t.key === key);
    if (component === undefined || tally === undefined) return;
    if ((tally.instances?.[n] ?? 0) < squaresPerRoom(component)) return;
    selectTool({ kind: "paint", owner: nextRoom(component, tally, n) });
  }

  svg.addEventListener("pointerup", (event) => {
    fingers.delete(event.pointerId);
    if (pinching && event.pointerType === "touch") return;
    if (placing) {
      placing = false;
      placeAt(at(event));
      return;
    }
    if (pan !== undefined) {
      const { click, moved } = pan;
      pan = undefined;
      canvas.classList.remove("fp-panning");
      // The right button without a drag lets go of the tool and selects what is there.
      if (click !== undefined && !moved) {
        const stack = stackAt(click);
        if (tool.kind !== "move") selectTool({ kind: "move" });
        select(stack.find((it) => same(it, selection)) ?? stack[0]);
      }
      return;
    }
    if (lineDrag) {
      lineDrag = false;
      return;
    }
    if (marquee !== undefined) endMarquee();
    else if (drag !== undefined) endDrag();
    else if (doorDrag !== undefined) endDoor();
    else if (cutDrag !== undefined) endCut();
    else endStroke();
  });
  svg.addEventListener("pointercancel", (event) => {
    fingers.delete(event.pointerId);
    dropGesture();
  });
  svg.addEventListener("pointerleave", () => {
    if (stroke === undefined && drag === undefined && doorDrag === undefined && cutDrag === undefined && marquee === undefined) {
      hover = undefined;
      drawPreview();
      drawStatus();
    }
  });

  function zoom(factor: number, around?: { clientX: number; clientY: number }): void {
    const box = svg.getBoundingClientRect();
    const cx = around === undefined ? box.width / 2 : around.clientX - box.left;
    const cy = around === undefined ? box.height / 2 : around.clientY - box.top;
    const scale = Math.max(FURTHEST, Math.min(160, view.scale * factor));
    const wx = view.x + cx / view.scale;
    const wy = view.y + cy / view.scale;
    view = { scale, x: wx - cx / scale, y: wy - cy / scale };
    placeViewBox();
  }

  svg.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, event);
      hover = at(event);
      drawPreview();
    },
    { passive: false },
  );

  function fit(): void {
    const cells = bounds(plan().decks);
    let area = cells ?? { minX: 0, minY: 0, maxX: 24, maxY: 14 };
    for (const t of plan().tiles) {
      const [w, h] = tileFootprint(t);
      area = {
        minX: Math.min(area.minX, t.x),
        minY: Math.min(area.minY, t.y),
        maxX: Math.max(area.maxX, t.x + w - 1),
        maxY: Math.max(area.maxY, t.y + h - 1),
      };
    }
    const w = canvas.clientWidth || 800;
    // What is selected is told over the top of the deck, so the ship keeps clear of it.
    const top = 40;
    const h = (canvas.clientHeight || 600) - top;
    const spanX = area.maxX - area.minX + 5;
    const spanY = area.maxY - area.minY + 5;
    const scale = Math.max(FURTHEST, Math.min(60, Math.min(w / spanX, h / spanY)));
    view = { scale, x: area.minX - 2.5 - (w / scale - spanX) / 2, y: area.minY - 2.5 - (h / scale - spanY) / 2 - top / scale };
    placeViewBox();
  }

  let wide = 0;
  new ResizeObserver(() => {
    // A phone turned on its side is a new window, and the ship is put back in it.
    const was = wide;
    wide = canvas.clientWidth;
    const turned = was > 0 && wide > 0 && Math.max(was / wide, wide / was) > 1.4;
    if ((!fitted || turned) && canvas.clientWidth > 0) {
      fitted = true;
      fit();
    } else {
      placeViewBox();
    }
  }).observe(canvas);

  // ------------------------------------------------------ the selection's keys

  function removeSelection(): void {
    const sel = selection;
    if (sel === undefined) return;
    if (sel.type === "fixture") {
      const f = plan().fixtures[sel.index];
      if (f !== undefined) commit(removeFixture(plan(), f));
    } else if (sel.type === "tile") commit(removeTile(plan(), sel.index));
    else commit(removeGroup(plan(), deck, sel));
  }

  /** Turn a quarter, or mirror, what is selected: a room and what is in it, several things together, or one piece. FP 7.1.2. */
  function change(how: "turn" | "flip"): boolean {
    const sel = selection;
    if (sel === undefined) return false;
    if (sel.type === "group") {
      const done = turnGroup(plan(), deck, sel, how);
      commit(done.plan, { ...sel, ...done.group });
      return true;
    }
    const changed = <T extends { readonly rotation: Rotation; readonly flip?: boolean }>(it: T): T =>
      how === "turn" ? { ...it, rotation: ((it.rotation + 90) % 360) as Rotation } : { ...it, flip: it.flip !== true };
    if (sel.type === "tile") {
      const t = plan().tiles[sel.index];
      if (t !== undefined) commit(replaceTile(plan(), sel.index, changed(t)), sel);
      return true;
    }
    const f = plan().fixtures[sel.index];
    if (f === undefined || "edge" in f) return true;
    commit(replaceFixture(plan(), sel.index, changed(f)), sel);
    return true;
  }

  function isEdgeSelected(): boolean {
    const f = selection?.type === "fixture" ? plan().fixtures[selection.index] : undefined;
    return f !== undefined && "edge" in f;
  }

  /** Turn the selection with Move, or whatever is about to be placed with any other tool. */
  function turn(): void {
    if (tool.kind === "move" && change("turn")) return;
    rotation = ((rotation + 90) % 360) as Rotation;
    drawInspector();
    drawPreview();
  }

  function flip(): void {
    if (tool.kind === "move" && change("flip")) return;
    flipped = !flipped;
    drawInspector();
    drawPreview();
  }

  // -------------------------------------------------------------------- draw

  /** What the report was made from, so going to another deck does not make it again. */
  let checked = { manifest: host.manifest, plan: host.plan };

  function draw(): void {
    if (checked.manifest !== host.manifest || checked.plan !== plan()) {
      checked = { manifest: host.manifest, plan: plan() };
      report = check(checked.manifest, checked.plan);
    }
    deck = Math.min(deck, plan().decks.length - 1);
    // A brush for a component the design no longer has goes back to Move.
    if (tool.kind === "paint") {
      const key = tool.owner.split("#")[0]!;
      if (!components().some((c) => c.key === key)) tool = { kind: "move" };
    }
    shown = deck;
    drawTools();
    drawLeft();
    drawRight();
    drawDeckBar();
    drawStart();
    drawCanvas();
    drawStatus();
    canvas.dataset["tool"] = tool.kind;
  }

  draw();
  void rememberedFolder().then((found) => {
    folderNote = found;
    drawRight();
    drawCanvas();
  });

  return {
    refresh: draw,
    open() {
      deck = 0;
      overlay = "above";
      tool = { kind: "move" };
      selection = undefined;
      mirror = undefined;
      lastOwner = undefined;
      suits = undefined;
      openMenu = undefined;
      renaming = false;
      layoutDecks = undefined;
      layoutShape = undefined;
      undo.length = 0;
      redo.length = 0;
      draw();
      // Off the screen there is no size to fit to, so it fits as it is next shown.
      fitted = canvas.clientWidth > 0;
      if (fitted) fit();
    },
    fit,
    labels: () => labels,
    piecesShown: () => piecesShown,
    key(event) {
      const target = event.target as HTMLElement | null;
      if (target !== null && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return false;
      if (help.open) return false;
      const mod = event.ctrlKey || event.metaKey;
      const down = event.type === "keydown";
      if (down && mod && event.key.toLowerCase() === "z") {
        if (event.shiftKey) redoOnce();
        else undoOnce();
        return true;
      }
      if (down && mod && event.key.toLowerCase() === "y") {
        redoOnce();
        return true;
      }
      if (down && mod && !event.shiftKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "a") {
          const all = gather(-Infinity, -Infinity, Infinity, Infinity, true);
          if (tool.kind !== "move") selectTool({ kind: "move" });
          select(all.squares.length + all.fixtures.length + all.tiles.length === 0 ? undefined : { type: "group", ...all });
          return true;
        }
        if (key === "v" && copied !== undefined) {
          pasteCopied();
          return true;
        }
        if (selection !== undefined && (key === "c" || key === "x" || key === "d")) {
          if (key === "d") duplicate();
          else copySelection();
          if (key === "x") removeSelection();
          return true;
        }
      }
      if (down && !mod && event.key.toLowerCase() === "r") {
        turn();
        return true;
      }
      if (down && !mod && event.key.toLowerCase() === "f") {
        flip();
        return true;
      }
      if (down && tool.kind === "move" && selection !== undefined) {
        if (event.key === "Delete" || event.key === "Backspace") {
          removeSelection();
          return true;
        }
        if ((event.key === "PageUp" || event.key === "PageDown") && !isEdgeSelected()) {
          const to = deck + (event.key === "PageUp" ? -1 : 1);
          if (to >= 0 && to < plan().decks.length) sendSelection(to);
          return true;
        }
        const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const step = arrows[event.key];
        if (step !== undefined) {
          // Half a square, or a whole one with Shift.
          const unit = event.shiftKey ? 1 : CELL;
          moveSelection(step[0] * unit, step[1] * unit);
          return true;
        }
      }
      if (event.key === " ") {
        spaceHeld = down;
        canvas.classList.toggle("fp-grab", down);
        return true;
      }
      if (down && !mod && !event.altKey) {
        const pick: Record<string, () => void> = {
          v: () => selectTool({ kind: "move" }),
          b: paintAgain,
          c: () => selectTool({ kind: "corridor" }),
          e: () => selectTool({ kind: "erase" }),
          d: () => selectTool({ kind: "edge", edge: "door" }),
          i: () => selectTool({ kind: "edge", edge: "iris" }),
          o: () => selectTool({ kind: "edge", edge: "open" }),
          w: () => selectTool({ kind: "edge", edge: "wall" }),
          l: () => selectTool({ kind: "access", access: "lift" }),
          h: () => selectTool({ kind: "access", access: "hatch", symbol: "sheet-hatch-updown" }),
          s: () => selectTool({ kind: "access", access: "stairs" }),
          k: () => selectTool({ kind: "cut" }),
          x: () => setShape(shape === "box" ? "brush" : "box"),
          n: () => setShape("slant"),
          m: toggleMirror,
          "0": fit,
          "[": () => showDeck(deck - 1),
          "]": () => showDeck(deck + 1),
          "?": () => help.showModal(),
        };
        const act = pick[event.key.toLowerCase()];
        // A key held down does not go on switching things.
        if (act !== undefined) {
          if (!event.repeat || event.key === "[" || event.key === "]") act();
          return true;
        }
      }
      if (down && event.key === "Escape") {
        if (openMenu !== undefined) {
          openMenu = undefined;
          drawDeckBar();
          return true;
        }
        marquee = undefined;
        stroke = undefined;
        doorDrag = undefined;
        cutDrag = undefined;
        drag = undefined;
        selection = undefined;
        selectTool({ kind: "move" });
        return true;
      }
      return false;
    },
  };
}
