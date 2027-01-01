import type { CSSProperties } from "react";
import { buttonStyle } from "./chrome";
import { KeyCap } from "./shortcuts";
import type { Theme } from "./settings";

/** One button of a group. */
export interface GroupedButton {
  label: string;
  /** What it does, where `label` does not say. */
  title?: string;
  /** Whether it is the choice made, or undefined for one that is no choice. */
  pressed?: boolean;
  disabled?: boolean;
  /** The key that does the same, printed on it. */
  shortcut?: string;
  onClick: () => void;
}

/** The corners of the button at `index` of `count` side by side, and its overlap of the last. */
function joint({ surface }: Theme, index: number, count: number): CSSProperties {
  const radius = `${surface.radius}px`;
  const [left, right] = [index === 0 ? radius : "0", index === count - 1 ? radius : "0"];
  return {
    borderRadius: `${left} ${right} ${right} ${left}`,
    marginLeft: index === 0 ? 0 : -surface.border_width,
  };
}

/** The padding and letter spacing of a button where there is little room. */
export const compactStyle: CSSProperties = { padding: "0.25rem 0.4rem", letterSpacing: 0 };

/** Buttons joined in one outline, announced as `label`. */
export function ButtonGroup({ label, buttons, theme, compact = false }: {
  label: string;
  buttons: GroupedButton[];
  theme: Theme;
  /** Whether there is little room, as on a phone. */
  compact?: boolean;
}) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", flex: "none" }}>
      {buttons.map(({ label, title, pressed, disabled = false, shortcut, onClick }, index) => (
        <button
          key={label}
          type="button"
          title={title}
          aria-label={title}
          aria-pressed={pressed}
          disabled={disabled}
          onClick={onClick}
          style={{
            ...buttonStyle(theme, pressed, !disabled),
            ...joint(theme, index, buttons.length),
            ...(compact ? compactStyle : {}),
          }}
        >
          {label}
          <KeyCap name={shortcut} />
        </button>
      ))}
    </div>
  );
}
