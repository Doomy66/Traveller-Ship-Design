/**
 * When the form may be drawn again, and where the cursor goes when it is.
 *
 * A number is taken when its box is left, which is the moment something else is
 * pressed. Drawing the form again there and then takes away the very control
 * under the finger, and the press comes to nothing. So while a press or a Tab
 * is under way the drawing waits for it to finish. The form's handlers read the
 * live design, so what the press does is right even on the form as it was.
 */

const CONTROLS = "input, select, button, summary, textarea";

/** What a control is called, alike in the form before and after. */
function kindOf(control: Element): string {
  const named = control.closest("label") ?? (control.matches("button") ? control : null);
  const name = named?.querySelector(".field-name") ?? named;
  return `${control.tagName} ${control.getAttribute("type") ?? ""} ${name === null || control.matches("summary") ? "" : name.textContent}`;
}

function alike(form: Element, step: string | undefined, kind: string): HTMLElement[] {
  const within = step === undefined ? form : form.querySelector(`.step[data-step="${step}"]`);
  return [...(within?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].filter((c) => kindOf(c) === kind);
}

/** Remember which control has the cursor; what comes back gives it to the same one again. */
function keepCursor(form: Element): () => void {
  const had = document.activeElement;
  if (had === null || !form.contains(had) || !had.matches(CONTROLS)) return () => {};
  const step = had.closest<HTMLElement>(".step")?.dataset["step"];
  const kind = kindOf(had);
  const nth = alike(form, step, kind).indexOf(had as HTMLElement);
  return () => {
    const now = alike(form, step, kind)[nth];
    now?.focus({ preventScroll: true });
    if (now instanceof HTMLInputElement && now.matches(".num, .text")) now.select();
  };
}

/**
 * Draws a part of the page afresh with the page staying where it is. On a phone
 * the page itself scrolls, and while a part is empty the page is short, so the
 * browser would go up to the top of what is left.
 */
export function inPlace(part: HTMLElement, draw: () => void): void {
  const { scrollX, scrollY } = window;
  part.style.minHeight = `${part.offsetHeight}px`;
  draw();
  part.style.minHeight = "";
  if (window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
}

/**
 * Wraps the drawing of the form. The function returned draws it, now or as
 * soon as the press under way is over.
 */
export function redrawer(form: HTMLElement, draw: () => void): () => void {
  let held = false;
  let owed = false;
  let entered = false;

  const drawKeeping = (typing: boolean) => {
    const typed = document.activeElement?.matches("input.num, input.text") === true;
    // A phone's Done leaves the box, so the cursor, and the keyboard with it, stays gone.
    const back = typed && !typing ? () => {} : keepCursor(form);
    draw();
    back();
  };
  const release = () => {
    if (!held) return;
    // After the click or the change of focus this belongs to.
    setTimeout(() => {
      held = false;
      if (!owed) return;
      owed = false;
      drawKeeping(true);
    }, 0);
  };

  window.addEventListener("mousedown", () => (held = true), true);
  window.addEventListener("mouseup", release, true);
  window.addEventListener("blur", release);
  form.addEventListener("keydown", (event) => {
    entered = event.key === "Enter";
    if (event.key !== "Tab") return;
    held = true;
    release();
  }, true);
  form.addEventListener("keyup", () => (entered = false), true);
  // A list opened by a press may never tell of its release.
  form.addEventListener("change", (event) => {
    if (event.target instanceof HTMLSelectElement) held = false;
  }, true);

  return () => {
    if (held) owed = true;
    else {
      owed = false;
      drawKeeping(entered);
    }
  };
}
