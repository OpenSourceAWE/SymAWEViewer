import type { CSSProperties } from "react";
import { buttonStyle } from "./chrome";
import type { Theme } from "./settings";

/** One button of a group. */
export interface GroupedButton {
  label: string;
  /** What it does, where `label` does not say. */
  title?: string;
  /** Whether it is the choice made, or undefined for one that is no choice. */
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** `style` as the button at `index` of `count` joined side by side. */
function joined(style: CSSProperties, index: number, count: number): CSSProperties {
  const radius = `${style.borderRadius}px`;
  const [left, right] = [index === 0 ? radius : "0", index === count - 1 ? radius : "0"];
  return {
    ...style,
    borderRadius: `${left} ${right} ${right} ${left}`,
    borderLeftWidth: index === 0 ? undefined : 0,
  };
}

/** The padding and letter spacing of a button where there is little room. */
const compactStyle: CSSProperties = { padding: "0.25rem 0.4rem", letterSpacing: 0 };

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
      {buttons.map(({ label, title, pressed, disabled = false, onClick }, index) => (
        <button
          key={label}
          type="button"
          title={title}
          aria-label={title}
          aria-pressed={pressed}
          disabled={disabled}
          onClick={onClick}
          style={{
            ...joined(buttonStyle(theme, pressed, !disabled), index, buttons.length),
            ...(compact ? compactStyle : {}),
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
