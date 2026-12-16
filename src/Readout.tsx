import { Fragment, type CSSProperties } from "react";
import { themeFont } from "./chrome";
import { clock } from "./format";
import type { Quantity } from "./quantities";
import type { Theme } from "./settings";

interface ReadoutLine {
  /** The column read, summed over its quantities where there is one per winch. */
  column: string;
  label: string;
  unit: string;
  /** Factor from the quantity's unit to `unit`. */
  scale: number;
  digits: number;
}

const LINES: ReadoutLine[] = [
  { column: "kite_speed", label: "speed", unit: "m/s", scale: 1, digits: 1 },
  { column: "height", label: "height", unit: "m", scale: 1, digits: 0 },
  { column: "winch_force", label: "force", unit: "kN", scale: 1e-3, digits: 2 },
  { column: "power", label: "power", unit: "kW", scale: 1e-3, digits: 2 },
  { column: "cycle_power", label: "cycle average", unit: "kW", scale: 1e-3, digits: 2 },
];

/** Each line of the readout that `quantities` give a finite value at `frame`, with that value. */
export function readoutValues(quantities: Quantity[], frame: number) {
  return LINES.flatMap(({ column, label, unit, scale, digits }) => {
    const read = quantities.filter((candidate) => candidate.column === column);
    const value = read.reduce((sum, { values }) => sum + values[frame], 0);
    if (read.length === 0 || !Number.isFinite(value)) return [];
    return [{ label, unit, value: (value * scale).toFixed(digits) }];
  });
}

const readoutStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "max-content max-content",
  columnGap: "1rem",
  margin: "0.4rem 0 0",
  fontVariantNumeric: "tabular-nums",
};

/**
 * Kite speed, height, the force of all winches together, pumping power, the average power of
 * the cycle `frame` is in, and the time since the run's first frame at `frame`, those the run
 * carries, the time marked ◀ while the run plays `backwards`.
 */
export function FlightReadout({ quantities, times, timed, backwards = false, frame, theme }: {
  quantities: Quantity[];
  times: Float64Array;
  /** Whether `times` are seconds rather than frame numbers. */
  timed: boolean;
  backwards?: boolean;
  frame: number;
  theme: Theme;
}) {
  const { ink, muted } = theme.text;
  const lines = readoutValues(quantities, frame);
  if (timed) {
    const elapsed = clock(times[frame] - times[0], times[times.length - 1] - times[0]);
    const value = `${backwards ? "◀ " : ""}${elapsed}`;
    lines.push({ label: "time", unit: "", value });
  }
  return (
    <dl style={{ ...readoutStyle, color: muted, font: themeFont(theme, 1, 1.7) }}>
      {lines.map(({ label, unit, value }) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd style={{ margin: 0, color: ink, textAlign: "right" }}>
            {value} {unit}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
