import { useEffect, useRef, type CSSProperties } from "react";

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

/** The controls that keep the focus after a click but take no text. */
const NOT_TYPED_IN = "input:is([type=checkbox], [type=radio], [type=button], [type=range])";

/** Whether the key is pressed on its own and not in a field that is typed in. */
function isFree({ target, ctrlKey, metaKey, altKey, shiftKey, repeat }: KeyboardEvent): boolean {
  const typing =
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      (target.matches("input, textarea") && !target.matches(NOT_TYPED_IN)));
  return !(typing || ctrlKey || metaKey || altKey || shiftKey || repeat);
}

/** Calls what `actions` has for a letter pressed anywhere on the page, where `on`. */
export function useShortcuts(on: boolean, actions: Partial<Record<string, () => void>>) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    if (!on) return;
    const press = (event: KeyboardEvent) => {
      const action = latest.current[event.key?.toUpperCase()];
      if (!action || !isFree(event)) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [on]);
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
