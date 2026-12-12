import type { CSSProperties, ReactNode } from "react";
import { boxStyle, buttonStyle, selectStyle, themeBorder, themeFont } from "./chrome";
import { gradeLabel, type LineGrade, type LineGradeId } from "./lines";
import type { ForceArrows } from "./quantities";
import { DEFAULT_THEME, type ForceColours, type Theme } from "./settings";

/** Which of a run's force arrows are drawn. */
export interface ForcesShown {
  aero: boolean;
  drag: boolean;
}

/** The arrows drawn when a run opens: none. */
export const NO_FORCES_SHOWN: ForcesShown = { aero: false, drag: false };

/** What the lines can be coloured by and the arrows offered, and what is chosen. */
export interface ForceControlsProps {
  /** The grades to offer, in order. */
  grades: LineGradeId[];
  /** The grade the lines wear, null for their role colours. */
  lines: LineGrade | null;
  arrows: ForceArrows[];
  shown: ForcesShown;
  /** The default theme where not given. */
  theme?: Theme;
  /** Whether the box folds to a button until opened, as on a narrow viewer. */
  folded?: boolean;
  onLines: (grade: LineGradeId | null) => void;
  onChange: (shown: ForcesShown) => void;
}

const placeStyle: CSSProperties = {
  position: "absolute",
  left: "0.75rem",
  bottom: "0.75rem",
  maxWidth: "calc(100% - 1.5rem)",
};

const unfoldedStyle: CSSProperties = { marginTop: "0.4rem" };

const scaleEndsStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "0.75rem",
};

const newtons = (force: number) => `${Math.round(force)} N`;

/** `value` of `grade` in its unit, to a tenth. */
const reading = (value: number, { scale }: LineGrade) => (value * scale).toFixed(1);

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

/**
 * The CSS gradient of a line colour scale, from its bottom to its top, or from minus its
 * top through zero when `compressive`.
 */
export function lineGradient(
  { compression, unloaded, tension }: ForceColours,
  compressive: boolean,
): string {
  const stops = [...(compressive ? [...compression].reverse() : []), unloaded, ...tension];
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

/** The scale of `grade`, and the range the run really reaches. */
function LineLegend({ grade, theme }: { grade: LineGrade; theme: Theme }) {
  const compressive = grade.min < 0;
  const [bottom, top] = grade.ends ?? [reading(grade.low, grade), reading(grade.high, grade)];
  const unit = grade.ends ? "" : ` ${grade.unit}`;
  return (
    <div style={{ margin: "0.2rem 0 0.3rem" }}>
      <div
        style={{
          height: 8,
          borderRadius: theme.surface.radius,
          border: themeBorder(theme),
          background: lineGradient(theme.forces, compressive),
        }}
      />
      <div style={{ ...scaleEndsStyle, color: theme.text.ink }}>
        {compressive && <span>-{top}</span>}
        <span>{bottom}</span>
        <span>
          {top}
          {unit}
        </span>
      </div>
      {!grade.ends && (
        <div>
          run {reading(grade.min, grade)} to {reading(grade.max, grade)}
          {unit}
        </div>
      )}
    </div>
  );
}

/** A choice of what colours the lines among `grades`, with the legend of the one chosen. */
function LineChoice({ grades, lines, theme, onLines }: {
  grades: LineGradeId[];
  lines: LineGrade | null;
  theme: Theme;
  onLines: (grade: LineGradeId | null) => void;
}) {
  return (
    <div>
      <label>
        colour{" "}
        <select
          value={lines?.id ?? ""}
          onChange={(event) => onLines((event.target.value || null) as LineGradeId | null)}
          style={selectStyle(theme)}
        >
          <option value="">by role</option>
          {grades.map((id) => (
            <option key={id} value={id}>
              {gradeLabel(id)}
            </option>
          ))}
        </select>
      </label>
      {lines && <LineLegend grade={lines} theme={theme} />}
    </div>
  );
}

/**
 * A choice of what colours the lines, and a toggle per force arrow `arrows` offers, in a box
 * over the scene's bottom-left corner, behind a "forces" button where `folded`.
 */
export function ForceControls({
  grades,
  lines,
  arrows,
  shown,
  theme = DEFAULT_THEME,
  folded = false,
  onLines,
  onChange,
}: ForceControlsProps) {
  if (grades.length === 0 && arrows.length === 0) return null;
  const choices = (
    <>
      {grades.length > 0 && (
        <LineChoice grades={grades} lines={lines} theme={theme} onLines={onLines} />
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
    </>
  );
  if (!folded) return <div style={{ ...placeStyle, ...boxStyle(theme) }}>{choices}</div>;
  return (
    <details style={{ ...placeStyle, font: themeFont(theme) }}>
      <summary style={{ ...buttonStyle(theme), display: "inline-block", listStyle: "none" }}>
        forces
      </summary>
      <div style={{ ...boxStyle(theme), ...unfoldedStyle }}>{choices}</div>
    </details>
  );
}
