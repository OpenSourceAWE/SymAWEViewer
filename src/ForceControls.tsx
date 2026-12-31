import type { CSSProperties, ReactNode } from "react";
import { boxStyle, buttonStyle, labelStyle, selectStyle, themeBorder, themeFont } from "./chrome";
import { gradeLabel, type LineGrade, type LineGradeId } from "./lines";
import type { ForceArrows } from "./quantities";
import { KeyCap, SHORTCUTS } from "./shortcuts";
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
  /** Whether the key of each control is printed on it. */
  keys?: boolean;
  onLines: (grade: LineGradeId | null) => void;
  onChange: (shown: ForcesShown) => void;
}

const choicesStyle: CSSProperties = {
  display: "grid",
  justifyItems: "end",
  gap: "0.4rem",
  pointerEvents: "auto",
};

const unfoldedStyle: CSSProperties = {
  position: "absolute",
  right: 0,
  zIndex: 1,
  boxSizing: "border-box",
  width: "max-content",
  maxWidth: "100%",
  marginTop: "0.4rem",
};

const rowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: "0.3rem 0.6rem",
};

const newtons = (force: number) => `${Math.round(force)} N`;

/** `value` of `grade` in its unit, to a tenth. */
const reading = (value: number, { scale }: LineGrade) => (value * scale).toFixed(1);

interface ToggleProps {
  label: string;
  checked: boolean;
  theme: Theme;
  shortcut?: string;
  onChange: (checked: boolean) => void;
  /** Drawn before the label while checked. */
  children?: ReactNode;
}

function Toggle({ label, checked, theme, shortcut, onChange, children }: ToggleProps) {
  return (
    <div style={rowStyle}>
      {checked && children}
      <label style={{ ...rowStyle, ...labelStyle(theme), cursor: "pointer" }}>
        <span>
          {label}
          <KeyCap name={shortcut} />
        </span>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          style={{ margin: 0, accentColor: "currentColor" }}
        />
      </label>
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
    <>
      <div style={{ ...rowStyle, color: theme.text.ink }}>
        <span>{compressive ? `-${top}` : bottom}</span>
        <div
          style={{
            width: "8rem",
            height: 8,
            borderRadius: theme.surface.radius,
            border: themeBorder(theme),
            background: lineGradient(theme.forces, compressive),
          }}
        />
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
    </>
  );
}

/** A choice of what colours the lines among `grades`, with the legend of the one chosen. */
function LineChoice({ grades, lines, theme, shortcut, onLines }: {
  grades: LineGradeId[];
  lines: LineGrade | null;
  theme: Theme;
  shortcut?: string;
  onLines: (grade: LineGradeId | null) => void;
}) {
  return (
    <>
      <label style={{ ...rowStyle, ...labelStyle(theme) }}>
        <span>
          colour lines by
          <KeyCap name={shortcut} />
        </span>
        <select
          value={lines?.id ?? ""}
          onChange={(event) => onLines((event.target.value || null) as LineGradeId | null)}
          style={selectStyle(theme)}
        >
          <option value="">role</option>
          {grades.map((id) => (
            <option key={id} value={id}>
              {gradeLabel(id)}
            </option>
          ))}
        </select>
      </label>
      {lines && <LineLegend grade={lines} theme={theme} />}
    </>
  );
}

/**
 * A choice of what colours the lines, and a toggle per force arrow `arrows` offers, under each
 * other, or in a box behind a "forces" button where `folded`.
 */
export function ForceControls({
  grades,
  lines,
  arrows,
  shown,
  theme = DEFAULT_THEME,
  folded = false,
  keys = false,
  onLines,
  onChange,
}: ForceControlsProps) {
  if (grades.length === 0 && arrows.length === 0) return null;
  const choices = (
    <>
      {grades.length > 0 && (
        <LineChoice
          grades={grades}
          lines={lines}
          theme={theme}
          shortcut={keys ? SHORTCUTS.lines : undefined}
          onLines={onLines}
        />
      )}
      {arrows.map(({ key, label, largest }) => (
        <Toggle
          key={key}
          label={label}
          checked={shown[key]}
          theme={theme}
          shortcut={keys ? SHORTCUTS[key] : undefined}
          onChange={(checked) => onChange({ ...shown, [key]: checked })}
        >
          <span>
            <span style={{ color: theme.forces[key] }}>━▶</span> longest {newtons(largest)}
          </span>
        </Toggle>
      ))}
    </>
  );
  const style = { ...choicesStyle, color: theme.text.muted, font: themeFont(theme) };
  if (!folded) return <div style={style}>{choices}</div>;
  return (
    <details style={{ pointerEvents: "auto" }}>
      <summary style={{ ...buttonStyle(theme), display: "inline-block", listStyle: "none" }}>
        forces
      </summary>
      <div style={{ ...boxStyle(theme), ...style, ...unfoldedStyle }}>{choices}</div>
    </details>
  );
}
