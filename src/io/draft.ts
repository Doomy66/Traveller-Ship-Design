/**
 * The ship in hand, kept by the browser until it is saved. ShipSpec 8.8.
 *
 * A phone drops a page it has not shown for a while and loads it afresh when it
 * is looked at again, which takes everything typed with it. So the design is
 * put by in two places, neither of which leaves the machine. The tab's own
 * store brings the same tab back as it was. The browser's store outlives the
 * tab, and holds the last ship with changes not saved to a file, for a new tab
 * to carry on with; it goes once that ship is saved or given up.
 */

import type { Design } from "../engine/design";
import { parse, serialise } from "./save";

export interface Draft {
  readonly design: Design;
  /** Whether it has changes its file does not. */
  readonly dirty: boolean;
  /** Which screen it was on, or the landing. */
  readonly screen: string;
}

/** Other applications share this address, so the name says whose it is. */
const KEY = "traveller-ship-designer.draft";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface Kept {
  readonly ship: string;
  readonly dirty: boolean;
  readonly screen: string;
  /** Whether the browser's store holds this tab's ship, so this tab may clear it. */
  readonly ours: boolean;
}

function read(store: Store | undefined): (Draft & { ours: boolean }) | undefined {
  try {
    const kept = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Kept> | null;
    if (kept === null || typeof kept !== "object" || typeof kept.ship !== "string") return undefined;
    const design = parse(kept.ship);
    if (design === null) return undefined;
    return { design, dirty: kept.dirty === true, screen: String(kept.screen ?? "design"), ours: kept.ours === true };
  } catch {
    return undefined;
  }
}

/** False where the browser has no room or will not keep anything. */
function write(store: Store | undefined, kept: Kept): boolean {
  if (store === undefined) return false;
  try {
    store.setItem(KEY, JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}

export interface Drafts {
  /** What this tab had when it was last open, or else a ship left unsaved by another. */
  back(): { draft: Draft; sameTab: boolean } | undefined;
  keep(draft: Draft): void;
}

export function drafts(tab: Store | undefined, browser: Store | undefined): Drafts {
  let ours = false;
  return {
    back() {
      const here = read(tab);
      if (here !== undefined) {
        ours = here.ours;
        return { draft: here, sameTab: true };
      }
      const left = read(browser);
      if (left === undefined) return undefined;
      ours = true;
      return { draft: left, sameTab: false };
    },
    keep({ design, dirty, screen }) {
      const ship = serialise(design);
      if (dirty) ours = write(browser, { ship, dirty, screen, ours: true }) || ours;
      else if (ours) {
        try {
          browser?.removeItem(KEY);
        } catch {
          // Nothing kept, nothing to clear.
        }
        ours = false;
      }
      write(tab, { ship, dirty, screen, ours });
    },
  };
}

/** A store the browser offers, or none: asking for one can itself be refused. */
export function storeOf(which: "sessionStorage" | "localStorage"): Store | undefined {
  try {
    return window[which];
  } catch {
    return undefined;
  }
}
