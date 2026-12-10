import type { CSSProperties, ReactNode } from "react";
import { boxStyle, themeBorder } from "./chrome";
import type { RunForces, SpringForces } from "./quantities";
import { DEFAULT_THEME, type ForceColours, type Theme } from "./settings";

/** Which of a run's forces are drawn. */
export interface ForcesShown {
  spring: boolean;
  aero: boolean;
  drag: boolean;
}

/** The forces drawn when a run opens: none, so segments wear their role colours. */
export const NO_FORCES_SHOWN: ForcesShown = { spring: false, aero: false, drag: false };

/** The forces to offer, which of them are shown, and where a toggle reports the new choice. */
export interface ForceControlsProps {
  forces: Pick<RunForces, "spring" | "arrows">;
  shown: ForcesShown;
  /** The default theme where not given. */
  theme?: Theme;
  onChange: (shown: ForcesShown) => void;
}

const placeStyle: CSSProperties = {
  position: "absolute",
  left: "0.75rem",
  bottom: "0.75rem",
  maxWidth: "calc(100% - 1.5rem)",
};

const scaleEndsStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "0.75rem",
};

const newtons = (force: number) => `${Math.round(force)} N`;

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}

function Toggle({ label, checked, onChange, children }: ToggleProps) {
  return (
    <div>
      <label style={{ display: "block", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          style={{ margin: "0 0.4rem 0 0", verticalAlign: "middle", accentColor: "currentColor" }}
        />
        {label}
      </label>
      {checked && children}
    </div>
  );
}

/** The CSS gradient of the spring force scale, from most compressive to most tensile. */
export function springGradient({ compression, unloaded, tension }: ForceColours): string {
  const stops = [...compression].reverse().concat(unloaded, tension);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

/** The scale of the spring force, and the range the run really reaches. */
function SpringLegend({ spring, theme }: { spring: SpringForces; theme: Theme }) {
  const { limit, min, max } = spring;
  return (
    <div style={{ margin: "0.2rem 0 0.3rem" }}>
      <div
        style={{
          height: 8,
          borderRadius: theme.surface.radius,
          border: themeBorder(theme),
          background: springGradient(theme.forces),
        }}
      />
      <div style={{ ...scaleEndsStyle, color: theme.text.ink }}>
        <span>-{newtons(limit)}</span>
        <span>0</span>
        <span>+{newtons(limit)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem" }}>
        <span>compression</span>
        <span>tension</span>
      </div>
      <div>
        run {Math.round(min)} to {newtons(max)}
      </div>
    </div>
  );
}

/** A toggle per force `forces` offers, with the legend of each one shown. */
export function ForceControls({
  forces,
  shown,
  theme = DEFAULT_THEME,
  onChange,
}: ForceControlsProps) {
  const { spring, arrows } = forces;
  if (!spring && arrows.length === 0) return null;
  return (
    <div style={{ ...placeStyle, ...boxStyle(theme) }}>
      {spring && (
        <Toggle
          label="spring force"
          checked={shown.spring}
          onChange={(checked) => onChange({ ...shown, spring: checked })}
        >
          <SpringLegend spring={spring} theme={theme} />
        </Toggle>
      )}
      {arrows.map(({ key, label, largest }) => (
        <Toggle
          key={key}
          label={label}
          checked={shown[key]}
          onChange={(checked) => onChange({ ...shown, [key]: checked })}
        >
          <div>
            <span style={{ color: theme.forces[key] }}>━▶</span> longest {newtons(largest)}
          </div>
        </Toggle>
      ))}
    </div>
  );
}
