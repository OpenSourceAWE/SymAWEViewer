/** The significant figures of the largest value a panel reads. */
export const PANEL_FIGURES = 3;

/** The significant figures of the largest value the inspector reads. */
export const INSPECTOR_FIGURES = 4;

/** A quantity whose largest magnitude is below this is written with an exponent. */
const SMALLEST_FIXED = 1e-4;

/** How the values of one quantity are written, all with the same decimals. */
export interface ValueFormat {
  /** A value as text, or a dash where it is not finite. */
  write: (value: number) => string;
  /** The characters the widest value takes. */
  width: number;
}

/** `value` with `decimals` decimals, and no minus sign on a zero. */
function fixed(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  return Number(text) === 0 ? (0).toFixed(decimals) : text;
}

/**
 * The format of a quantity within `range`: the decimals giving its largest magnitude
 * `figures` significant figures, whatever value is being written.
 */
export function valueFormat(range: [number, number] = [0, 0], figures: number): ValueFormat {
  const peak = Math.max(...range.map(Math.abs));
  const whole = Math.floor(Math.log10(peak)) + 1;
  const decimals = peak > 0 ? Math.max(0, figures - whole) : 0;
  const written = (value: number) =>
    peak > 0 && peak < SMALLEST_FIXED ? value.toExponential(figures - 1) : fixed(value, decimals);
  return {
    write: (value) => (Number.isFinite(value) ? written(value) : "–"),
    width: Math.max(...range.map((end) => written(end).length)),
  };
}

/** The decimals `value` has when written in full. */
function decimalsOf(value: number): number {
  const [digits, exponent] = value.toExponential().split("e");
  return Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(exponent));
}

/** `ticks` as text in full, all with the decimals of the one that has most. */
export function tickLabels(ticks: number[]): string[] {
  const decimals = Math.max(0, ...ticks.map(decimalsOf));
  return ticks.map((tick) => fixed(tick, decimals));
}

/** `value` to four significant figures, or a dash where it is not finite. */
export function formatValue(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : "–";
}

/** A run shorter than this [s] has tenths on its clock. */
const TENTHS_BELOW = 60;

/** `seconds` into a run of `duration` [s] as minutes and seconds, with tenths in a short run. */
export function clock(seconds: number, duration: number): string {
  const tenths = duration < TENTHS_BELOW;
  const shown = tenths ? Math.floor(seconds * 10 + 1e-6) / 10 : Math.floor(seconds + 1e-6);
  const minutes = Math.floor(shown / 60);
  const rest = (shown - minutes * 60).toFixed(tenths ? 1 : 0);
  return `${minutes}:${rest.padStart(tenths ? 4 : 2, "0")}`;
}
