/** The ship kept by the browser until it is saved. ShipSpec 8.8. */

import { describe, expect, it } from "vitest";
import { DESTROYER_ESCORT } from "../fixtures/destroyerEscort";
import { SCOUT_COURIER } from "../fixtures/scoutCourier";
import { drafts } from "./draft";

function store() {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  };
}
const full = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("no"); } };

describe("the draft", () => {
  it("brings the same tab back to the ship and the screen it was on, saved or not", () => {
    const [tab, browser] = [store(), store()];
    drafts(tab, browser).keep({ design: SCOUT_COURIER, dirty: false, screen: "plan" });
    const back = drafts(tab, browser).back();
    expect(back).toMatchObject({ sameTab: true, draft: { dirty: false, screen: "plan" } });
    expect(back!.draft.design).toMatchObject(SCOUT_COURIER);
  });

  it("offers an unsaved ship to a new tab, and stops once it is saved", () => {
    const browser = store();
    const first = drafts(store(), browser);
    first.keep({ design: SCOUT_COURIER, dirty: true, screen: "design" });
    expect(drafts(store(), browser).back()).toMatchObject({ sameTab: false, draft: { dirty: true, design: { name: SCOUT_COURIER.name } } });
    first.keep({ design: SCOUT_COURIER, dirty: false, screen: "design" });
    expect(drafts(store(), browser).back()).toBeUndefined();
  });

  it("clears a ship it took over from a tab that has gone, across a reload too", () => {
    const browser = store();
    drafts(store(), browser).keep({ design: SCOUT_COURIER, dirty: true, screen: "design" });
    const tab = store();
    const taken = drafts(tab, browser);
    const { draft } = taken.back()!;
    taken.keep(draft);
    const again = drafts(tab, browser);
    again.back();
    again.keep({ ...draft, dirty: false });
    expect(browser.held.size).toBe(0);
  });

  it("leaves another tab's unsaved ship alone while its own has no changes", () => {
    const browser = store();
    const other = drafts(store(), browser);
    drafts(store(), browser).keep({ design: SCOUT_COURIER, dirty: true, screen: "design" });
    other.keep({ design: DESTROYER_ESCORT, dirty: false, screen: "design" });
    expect(drafts(store(), browser).back()!.draft.design.name).toBe(SCOUT_COURIER.name);
  });

  it("does without where the browser keeps nothing, and refuses what is not a ship", () => {
    const none = drafts(full, undefined);
    expect(() => none.keep({ design: SCOUT_COURIER, dirty: true, screen: "design" })).not.toThrow();
    expect(() => none.keep({ design: SCOUT_COURIER, dirty: false, screen: "design" })).not.toThrow();
    expect(none.back()).toBeUndefined();
    const odd = store();
    for (const text of ["not json", "{}", '{"ship":"{}"}', "3"]) {
      odd.setItem("traveller-ship-designer.draft", text);
      expect(drafts(odd, odd).back()).toBeUndefined();
    }
  });
});
