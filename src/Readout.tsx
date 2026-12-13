import type { CSSProperties } from "react";
import { themeFont } from "./chrome";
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
  position: "absolute",
  bottom: "1rem",
  right: "1.5rem",
  margin: 0,
  pointerEvents: "none",
  textAlign: "right",
};

/**
 * Kite speed, height, the force of all winches together, pumping power, the average power of
 * the cycle `frame` is in, and time at `frame`, those the run carries, the time marked ◀
 * while the run plays `backwards`.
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
    const value = `${backwards ? "◀ " : ""}${times[frame].toFixed(2)}`;
    lines.push({ label: "time", unit: "s", value });
  }
  return (
    <dl style={{ ...readoutStyle, color: muted, font: themeFont(theme, 1, 1.7) }}>
      {lines.map(({ label, unit, value }) => (
        <div key={label}>
          <dt style={{ display: "inline" }}>{label} </dt>
          <dd style={{ display: "inline", margin: 0, color: ink }}>
            {value} {unit}
          </dd>
        </div>
      ))}
    </dl>
  );
}
