import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

/** The key of each control that has one, as printed on it. */
export const SHORTCUTS = {
  follow: "F",
  whole: "G",
  reset: "V",
  resetBody: "B",
  aero: "X",
  drag: "C",
  lines: "L",
} as const;

/** The box of a viewer on the page. */
type ViewerBox = RefObject<HTMLElement | null>;

/** What each key does, by its name: `F`, `Space`, `Shift+ArrowLeft`. */
export type KeyActions = Partial<Record<string, () => void>>;

/** The fields that keep every key pressed in them. */
const TYPED_IN =
  "select, textarea, input:not([type=checkbox], [type=radio], [type=button], [type=range])";

/** The keys that go on acting while held. */
const ARROWS = ["ArrowLeft", "ArrowRight"];

/** Whether the element that has the focus keeps the key of `event` for itself. */
function isKept({ target, code }: KeyboardEvent): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches(TYPED_IN)) return true;
  if (code === "Space") return target.matches("input, button");
  return ARROWS.includes(code) && target.matches("input");
}

/** The action of `actions` that `event` asks for, if any. */
function actionOf(event: KeyboardEvent, actions: KeyActions) {
  const { code, key, shiftKey, ctrlKey, metaKey, altKey, repeat } = event;
  if (ctrlKey || metaKey || altKey || isKept(event)) return undefined;
  if (repeat && !ARROWS.includes(code)) return undefined;
  const shift = shiftKey ? "Shift+" : "";
  return actions[shift + code] ?? actions[shift + key?.toUpperCase()];
}

/** The boxes of the viewers on the page. */
const viewers = new Set<ViewerBox>();

/** The box of the viewer the user last pressed or focused, if any. */
let chosen: ViewerBox | null = null;

/** Whether the viewer in `box` takes the keys: it was chosen, or it is alone and none was. */
function takesKeys(box: ViewerBox): boolean {
  return chosen === box || (chosen === null && viewers.size === 1);
}

/**
 * Runs what `actions` has for each key pressed on the page, while the viewer in `box` is the
 * one last pressed or focused, or the only one on the page with none chosen. A viewer calls
 * it once.
 */
export function useKeys(box: ViewerBox, actions: KeyActions) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    viewers.add(box);
    const choose = (event: Event) => {
      if (box.current?.contains(event.target as Node)) chosen = box;
      else if (chosen === box) chosen = null;
    };
    const press = (event: KeyboardEvent) => {
      const action = takesKeys(box) && actionOf(event, latest.current);
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("pointerdown", choose, true);
    window.addEventListener("focusin", choose, true);
    window.addEventListener("keydown", press);
    return () => {
      viewers.delete(box);
      if (chosen === box) chosen = null;
      window.removeEventListener("pointerdown", choose, true);
      window.removeEventListener("focusin", choose, true);
      window.removeEventListener("keydown", press);
    };
  }, [box]);
}

const keyStyle: CSSProperties = {
  display: "inline-block",
  minWidth: "1.1em",
  marginLeft: "0.5em",
  border: "1px solid currentColor",
  borderRadius: 3,
  font: "inherit",
  fontSize: "0.85em",
  lineHeight: 1.25,
  letterSpacing: 0,
  textAlign: "center",
};

/** The key of a control, printed on it; nothing without one. */
export function KeyCap({ name }: { name?: string }) {
  return name ? <kbd style={keyStyle}>{name}</kbd> : null;
}
