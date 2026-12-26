/**
 * The application: one design, a form that edits it, a sheet that reads it.
 *
 * There is no state beyond the design itself, the file handle it was last
 * written to, and a copy the browser keeps in case the page is lost. Everything on screen is `sheet(design)` drawn out, so nothing can
 * drift from what the rules say.
 */

import { sheet } from "./engine/sheet";
import type { Design } from "./engine/design";
import { DESTROYER_ESCORT } from "./fixtures/destroyerEscort";
import { FREE_TRADER } from "./fixtures/freeTrader";
import { PATROL_CORVETTE } from "./fixtures/patrolCorvette";
import { SCOUT_COURIER } from "./fixtures/scoutCourier";
import { CATALOGUE, GROUP_LABELS, STATIONS, type CatalogueGroup } from "./catalogue/index";
import { canRewrite, fileNameFor, open as openDesign, save, type FileHandle } from "./io/save";
import { find } from "./ui/dom";
import { anyOpen, renderForm, setAllOpen } from "./ui/form";
import type { FormHost } from "./ui/form";
import { drafts, storeOf } from "./io/draft";
import { inPlace, redrawer } from "./ui/redraw";
import { renderSheet } from "./ui/sheetview";
import type { Manifest } from "./floorplan/manifest";
import { manifest as manifestOf } from "./floorplan/manifest";
import type { FloorPlan } from "./floorplan/plan";
import { emptyPlan, readPlan, remember } from "./floorplan/plan";
import type { ModelView } from "./floorplan/model";
import type { FloorPlanHost, FloorPlanView } from "./floorplan/view";
import { renderFloorPlan } from "./floorplan/view";
import { printPages } from "./floorplan/export";
import { withoutPieces } from "./floorplan/plan";
import { APP_VERSION, HELP, RELEASE_NOTES, suggestionLink } from "./version";

/** A bare hull to start from: the smallest thing the rules will price. */
const EMPTY: Design = {
  name: "New Ship",
  tl: 12,
  hull: { tons: 100, configuration: "standard" },
  powerPlant: { type: "fusion12", tons: 4, weeks: 4 },
  bridge: { kind: "standard" },
  sensors: "basic",
  software: [{ software: "manoeuvre" }],
};

/** The smallest station the book has in mind, with power to run itself and hold its orbit. ShipSpec 4.16. */
const EMPTY_STATION: Design = {
  name: "New Station",
  tl: 12,
  station: true,
  hull: { tons: 1_000, configuration: "dispersedStructure" },
  manoeuvre: 0,
  powerPlant: { type: "fusion12", tons: 20, weeks: 4 },
  bridge: { kind: "standard" },
  sensors: "basic",
};

/** The book's own ships, which reproduce their printed sheets and are tested against them. */
const BOOK: readonly { readonly label: string; readonly design: Design }[] = [
  { label: "Scout/Courier", design: SCOUT_COURIER },
  { label: "Free Trader", design: FREE_TRADER },
  { label: "Patrol Corvette", design: PATROL_CORVETTE },
  { label: "Destroyer Escort", design: DESTROYER_ESCORT },
];

/**
 * Every ship there is to open: the book's four first, then the catalogue. The
 * index into this list is what the menus carry as their value.
 */
const EXAMPLES: readonly { readonly label: string; readonly group: CatalogueGroup; readonly design: Design }[] = [
  ...BOOK.map((example) => ({ ...example, group: "highGuard" as const })),
  ...[...CATALOGUE, ...STATIONS].map((entry) => ({ label: entry.design.name, group: entry.group, design: entry.design })),
];

/** Fill a menu with the examples under their groups, leaving out any the caller has elsewhere. */
function fillExamples(menu: HTMLSelectElement, skip: (at: number) => boolean = () => false): void {
  for (const group of Object.keys(GROUP_LABELS) as CatalogueGroup[]) {
    const holder = document.createElement("optgroup");
    holder.label = GROUP_LABELS[group];
    for (const [at, example] of EXAMPLES.entries()) {
      if (example.group === group && !skip(at)) holder.append(new Option(example.label, String(at)));
    }
    if (holder.children.length > 0) menu.append(holder);
  }
}

let design: Design = EMPTY;
let handle: FileHandle | undefined;
let dirty = false;
/** Whether a design has been opened yet, which is what Carry on goes back to. */
let started = false;
/** Which screen is up under the bar. */
let screen: "design" | "plan" | "model" = "design";
/** The ship kept by the browser against the page being lost. ShipSpec 8.8. */
const draft = drafts(storeOf("sessionStorage"), storeOf("localStorage"));
let keepTimer: number | undefined;

function keepDraft(): void {
  clearTimeout(keepTimer);
  keepTimer = undefined;
  if (started) draft.keep({ design, dirty, screen: document.body.classList.contains("at-landing") ? "landing" : screen });
}

/** Keep it shortly, so a run of changes is written once. */
function keepSoon(): void {
  keepTimer ??= setTimeout(keepDraft, 300) as unknown as number;
}

let planView: FloorPlanView | undefined;
let modelView: ModelView | undefined;

/**
 * How long the confirmation of a save stays up. A save through the picker ends
 * with the filename on show, but one that goes out as a download leaves nothing
 * behind at all, and a dismissed picker looks exactly the same. Long enough to
 * catch, short enough not to be mistaken for the state.
 */
const SAVED_FOR_MS = 3000;
let savedUntil = 0;
let savedTimer: number | undefined;

/** Put up the confirmation, and take it down again when it has been seen. */
function confirmSaved(): void {
  savedUntil = Date.now() + SAVED_FOR_MS;
  if (savedTimer !== undefined) clearTimeout(savedTimer);
  savedTimer = setTimeout(() => {
    savedTimer = undefined;
    showState();
  }, SAVED_FOR_MS) as unknown as number;
}

/**
 * The form reads the live design through this rather than a copy, so a handler
 * drawn ten edits ago still writes back against what is there now.
 */
const host: FormHost = {
  get design() {
    return design;
  },
  update(patch) {
    apply(patch);
    drawSheet();
    showState();
  },
  rebuild(patch) {
    apply(patch);
    drawSheet();
    showState();
    redrawForm();
  },
  async chooseDesign() {
    try {
      const opened = await openDesign();
      if (opened === null) {
        alert("That file is not a ship design.");
        return undefined;
      }
      return opened.design;
    } catch {
      // The picker was dismissed.
      return undefined;
    }
  },
};

/**
 * The sheet, with the notes wired back to the design. A note commits on leaving
 * the box, and redrawing then would only replace the box the cursor has already
 * left, so the state is marked and nothing is thrown away.
 */
function drawSheet(): void {
  inPlace(find("#sheet"), () =>
    renderSheet(find("#sheet"), sheet(design), (notes) => {
      apply({ notes });
      showState();
    }),
  );
}

// ------------------------------------------------------------ the floor plan

/**
 * The manifest, worked out once per design. The floor plan screen asks for it
 * many times a drawing, and every change to the design is a new object, so
 * the design itself is the key.
 */
let manifestFor: { design: Design; manifest: Manifest } | undefined;
function currentManifest(): Manifest {
  if (manifestFor?.design !== design) manifestFor = { design, manifest: manifestOf(design) };
  return manifestFor.manifest;
}

/**
 * The plan, read once per saved value. A plan made on the screen is stored as
 * the object it is and comes straight back; one loaded from a file is read and
 * checked the first time it is asked for. FloorPlanSpec 4.4.
 */
let planFor: { raw: unknown; plan: FloorPlan } | undefined;
function currentPlan(): FloorPlan {
  if (planFor === undefined || planFor.raw !== design.floorPlan) {
    planFor = { raw: design.floorPlan, plan: readPlan(design.floorPlan) ?? emptyPlan() };
  }
  return planFor.plan;
}

const planHost: FloorPlanHost = {
  get manifest() {
    return currentManifest();
  },
  get plan() {
    return currentPlan();
  },
  setPlan(plan) {
    apply({ floorPlan: plan });
    planFor = { raw: plan, plan };
    showState();
  },
};

/**
 * The 3D screen. Its code is fetched the first time it is asked for, since it
 * carries a drawing library far larger than the rest of the application.
 */
async function showModel(): Promise<void> {
  if (modelView === undefined) {
    const holder = find("#model");
    holder.textContent = "Loading the 3D view…";
    try {
      const { renderModel } = await import("./floorplan/model");
      // Asked for twice while loading, the first to arrive makes the view.
      modelView ??= renderModel(holder, planHost);
    } catch (error) {
      console.error(error);
      holder.textContent = "The 3D view could not start. It needs a browser with WebGL turned on.";
      return;
    }
  }
  if (screen === "model") modelView.refresh();
}

function showScreen(next: "design" | "plan" | "model"): void {
  screen = next;
  document.body.classList.toggle("at-plan", next === "plan");
  document.body.classList.toggle("at-model", next === "model");
  find("#view-design").classList.toggle("on", next === "design");
  find("#view-plan").classList.toggle("on", next === "plan");
  find("#view-model").classList.toggle("on", next === "model");
  if (next === "design") {
    render();
    return;
  }
  if (next === "model") {
    void showModel();
    showState();
    return;
  }
  // A ship opening its floor plan for the first time starts with one empty
  // deck that already knows the components, so a later change to the design
  // shows up. Starting a plan is not an edit, so nothing is marked unsaved.
  if (design.floorPlan === undefined) {
    const plan = remember(emptyPlan(), currentManifest().components);
    design = { ...design, floorPlan: plan };
    planFor = { raw: plan, plan };
  }
  if (planView === undefined) planView = renderFloorPlan(find("#floorplan"), planHost);
  else planView.refresh();
  showState();
}

function apply(patch: Partial<Design>): void {
  design = { ...design, ...patch };
  dirty = true;
}

function showState(): void {
  keepSoon();
  find("#fold").textContent = anyOpen(find("#form")) ? "Collapse all" : "Expand all";
  find("#ship-name").textContent = design.name;
  find("#ship-name").title = design.name;
  // The file only where it is called something other than the ship, which is named beside it.
  const file = handle === undefined || handle.name === fileNameFor(design) ? "" : handle.name;
  find("#where").textContent = [file, dirty ? "Unsaved" : ""].filter((part) => part !== "").join(" · ");
  // An edit during the three seconds takes the confirmation down with it: it
  // would otherwise be saying "Saved" over a design that no longer is.
  const saved = dirty === false && Date.now() < savedUntil;
  find("#saved").textContent = saved ? "✓ Saved" : "";
  find("#saved").classList.toggle("on", saved);
  document.title = `${design.name} — Traveller Ship Designer`;
  find("#filename").textContent = fileNameFor(design);
  // Rebuilt here rather than wired once, so the issue it opens names the ship
  // being designed now and not whatever was on screen when the page loaded.
  find<HTMLAnchorElement>("#suggest").href = suggestionLink({ ship: design.name });
}

/**
 * Draw both halves. The form is thrown away and rebuilt, which loses the scroll
 * position, so it is put back: a designer half way down the weapons should not
 * be returned to the top for having added a turret.
 */
function drawForm(): void {
  const panel = find(".panel-form");
  const scroll = panel.scrollTop;
  inPlace(find("#form"), () => renderForm(find("#form"), host));
  panel.scrollTop = scroll;
}

/** The form again after a change made in it, once any press under way is over. */
const redrawForm = redrawer(find("#form"), () => {
  drawForm();
  showState();
});

function render(): void {
  drawForm();
  drawSheet();
  showState();
}

function load(next: Design, from?: FileHandle): void {
  design = next;
  handle = from;
  dirty = false;
  planView?.open();
  // A ship from the landing starts at its design, whatever the last one was left on.
  if (document.body.classList.contains("at-landing")) showScreen("design");
  showEditor();
  render();
  window.scrollTo(0, 0);
  if (screen === "plan") {
    showScreen("plan");
  } else if (screen === "model") {
    modelView?.fit();
    showScreen("model");
  }
}

/**
 * The way in, over the editor. Going back to it keeps the design open, so
 * Carry on returns to it with nothing lost. A ship left unsaved is there for a
 * new tab too.
 */
function showLanding(): void {
  document.body.classList.add("at-landing");
  find<HTMLButtonElement>("#landing-resume").disabled = !started;
  if (started) {
    const s = sheet(design);
    find("#landing-current").textContent = `${design.name}, ${s.hullTons.toLocaleString()} tons.`;
    find("#landing-current-extra").textContent = `TL${s.tl} · MCr${s.purchaseCost.toFixed(1)}${dirty ? " · not saved" : ""}`;
  }
  find<HTMLAnchorElement>("#landing-suggest").href = suggestionLink(started ? { ship: design.name } : {});
  document.title = "Traveller Ship Designer";
  keepSoon();
}

function showEditor(): void {
  started = true;
  document.body.classList.remove("at-landing");
}

/** Open a ship from its file, from either the bar or the landing. */
async function openFromFile(): Promise<void> {
  try {
    const opened = await openDesign();
    if (opened === null) {
      alert("That file is not a ship design.");
      return;
    }
    load(opened.design, opened.handle);
  } catch {
    // The picker was dismissed. Nothing to report.
  }
}

function wire(): void {
  find("#new").addEventListener("click", () => {
    if (dirty && !confirm("Start a new ship and lose the changes to this one?")) return;
    load({ ...EMPTY });
  });

  find("#open").addEventListener("click", async () => {
    if (dirty && !confirm("Open another ship and lose the changes to this one?")) return;
    await openFromFile();
  });

  const write = async (asNew: boolean) => {
    // The plan remembers what each component was when it was saved, so a
    // change made to the design afterwards is noticed. FloorPlanSpec 9.1.
    if (design.floorPlan !== undefined) {
      const plan = remember(currentPlan(), currentManifest().components);
      design = { ...design, floorPlan: plan };
      planFor = { raw: plan, plan };
    }
    try {
      handle = await save(design, asNew ? undefined : handle);
      dirty = false;
      confirmSaved();
      render();
    } catch {
      // Dismissed, as above.
    }
  };
  find("#save").addEventListener("click", () => void write(false));
  find("#save-as").addEventListener("click", () => void write(true));
  if (!canRewrite()) find("#save-as").remove();

  // Print gives the design's sheet and then every deck of the floor plan, from
  // either screen, each deck on the page in hand when it fits there whole. The decks follow the
  // floor plan's Names or Numbers switch.
  find("#print").addEventListener("click", async () => {
    drawSheet();
    const pages = design.floorPlan === undefined ? undefined : await printPages(currentManifest(), planView?.piecesShown() === false ? withoutPieces(currentPlan()) : currentPlan(), planView?.labels() ?? "names");
    if (pages !== undefined) document.body.append(pages);
    const done = () => {
      pages?.remove();
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  });

  find("#view-design").addEventListener("click", () => showScreen("design"));
  find("#view-plan").addEventListener("click", () => showScreen("plan"));
  find("#view-model").addEventListener("click", () => showScreen("model"));
  // The floor plan's own keys: undo, turning a fitting, holding Space to move.
  for (const type of ["keydown", "keyup"] as const) {
    window.addEventListener(type, (event) => {
      if (screen !== "plan" || document.body.classList.contains("at-landing")) return;
      if (planView?.key(event) === true) event.preventDefault();
    });
  }

  // One control for all fifteen steps, which is quicker than fifteen clicks
  // whichever way the designer wants them.
  find("#fold").addEventListener("click", () => {
    setAllOpen(!anyOpen(find("#form")));
    render();
  });

  // Folding a step by hand changes what the button should offer next.
  find("#form").addEventListener("click", (event) => {
    if ((event.target as Element).closest("summary") === null) return;
    queueMicrotask(showState);
  });

  const examples = find<HTMLSelectElement>("#examples");
  fillExamples(examples);
  examples.addEventListener("change", () => {
    const chosen = EXAMPLES[Number(examples.value)];
    examples.value = "";
    if (chosen === undefined) return;
    if (dirty && !confirm("Open an example and lose the changes to this ship?")) return;
    load(structuredClone(chosen.design));
  });

  find("#version").textContent = APP_VERSION;
  find<HTMLAnchorElement>("#notes").href = RELEASE_NOTES;

  // The landing's own ways in. Each asks before losing changes, as the bar does.
  const keep = (what: string) => !dirty || confirm(`${what} and lose the changes to ${design.name}?`);
  find("#home").addEventListener("click", showLanding);
  find("#landing-resume").addEventListener("click", () => {
    showEditor();
    showState();
  });
  find("#landing-new").addEventListener("click", () => {
    if (keep("Start a new ship")) load({ ...EMPTY });
  });
  find("#landing-new-station").addEventListener("click", () => {
    if (keep("Start a new station")) load({ ...EMPTY_STATION });
  });
  find("#landing-open").addEventListener("click", () => {
    if (keep("Open another ship")) void openFromFile();
  });
  // The book's four as buttons, since they are the ones worth starting from,
  // and the rest of the catalogue in a menu beside them: thirty-odd buttons
  // would bury the landing.
  const book = find("#landing-book");
  for (const example of BOOK) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = example.label;
    button.addEventListener("click", () => {
      if (keep(`Open the ${example.label}`)) load(structuredClone(example.design));
    });
    book.append(button);
  }
  const more = document.createElement("select");
  more.className = "examples";
  more.setAttribute("aria-label", "Open another example ship");
  more.append(new Option(`${CATALOGUE.length + STATIONS.length} more…`, ""));
  fillExamples(more, (at) => at < BOOK.length);
  more.addEventListener("change", () => {
    const chosen = EXAMPLES[Number(more.value)];
    more.value = "";
    if (chosen === undefined) return;
    if (keep(`Open the ${chosen.label}`)) load(structuredClone(chosen.design));
  });
  book.append(more);
  find("#landing-version").textContent = `v${APP_VERSION}`;
  find<HTMLAnchorElement>("#landing-notes").href = RELEASE_NOTES;
  find<HTMLAnchorElement>("#landing-help").href = HELP;

  // A phone gives no other warning before it drops a page.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") keepDraft();
  });
  window.addEventListener("pagehide", keepDraft);

  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
  });

}

/** Take up what was kept: this tab as it was, or the landing with the ship to carry on with. */
function begin(): void {
  const back = draft.back();
  if (back !== undefined) {
    design = back.draft.design;
    dirty = back.draft.dirty;
    started = true;
  }
  render();
  const at = back?.sameTab === true ? back.draft.screen : "landing";
  if (at !== "design" && at !== "plan" && at !== "model") {
    showLanding();
    return;
  }
  showEditor();
  showState();
  if (at !== "design") showScreen(at);
}

wire();
begin();
