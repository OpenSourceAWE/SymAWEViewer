import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  displayUnit,
  findQuantity,
  inDisplayUnits,
  nearestFrame,
  quantitiesCsv,
  quantityLabel,
  runTimes,
  type Quantity,
} from "./quantities";
import {
  buttonStyle,
  cardStyle,
  labelStyle,
  plainButton,
  selectStyle,
  themeFont,
} from "./chrome";
import { clock, formatValue, PANEL_FIGURES, tickLabels, valueFormat } from "./format";
import { framesWithin, type LoadedReference } from "./references";
import { DEFAULT_SETTINGS, DEFAULT_THEME, type Controls, type Theme } from "./settings";
import type { Run } from "./run";
import { framePieces, Series } from "./series";

/** The colour of line `line` of a panel. */
export function seriesColor(theme: Theme, line: number): string {
  const { series } = theme.plots;
  return series[line % series.length];
}

export const PLOT_HEIGHT = 108;
export const MARGIN = { left: 44, right: 8, top: 6, bottom: 18 };
const DEFAULT_WIDTH = 400;
/** The value axis [deg] of a panel of angles held within one turn, and its inner gridlines. */
const ONE_TURN: [number, number] = [-180, 180];
const QUARTER_TURNS = [-90, 0, 90];

/** The strip under the scene holding the scrubber and the panels, in `theme`. */
export function stripStyle(theme: Theme): CSSProperties {
  return {
    flex: "0 1 auto",
    maxHeight: "45%",
    overflowY: "auto",
    background: theme.surface.strip,
    color: theme.text.muted,
    font: themeFont(theme),
  };
}

/** The grid the panels lie in, in `theme`. */
export function gridStyle(theme: Theme): CSSProperties {
  return {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 330px), 1fr))",
    gap: theme.surface.gap,
  };
}

/** The card one panel is drawn on, in `theme`. */
function panelStyle(theme: Theme): CSSProperties {
  if (!theme.plots.fill) return {};
  return {
    ...cardStyle(theme),
    background: theme.plots.fill,
    padding: "0.5rem 0.75rem 0.3rem",
  };
}

export const barStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "0.5rem 0.75rem",
};

const cellStyle: CSSProperties = { padding: "0 0.75rem 0 0", textAlign: "left", fontWeight: 400 };

/** Round axis ticks inside `min..max`, at most about `count + 1` of them. */
export function niceTicks(min: number, max: number, count: number): number[] {
  const rough = (max - min) / count || 1;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((factor) => factor * magnitude >= rough)! * magnitude;
  const ticks: number[] = [];
  for (let tick = Math.ceil(min / step); tick * step <= max + step * 1e-9; tick++) {
    ticks.push(Number((tick * step).toPrecision(12)));
  }
  return ticks;
}

/** `value` to seven significant figures, as an SVG path writes it. */
const coordinate = (value: number) => String(Number(value.toPrecision(7)));

/**
 * SVG path of `values` over `times` through the scales `x` and `y`: a gap at a value
 * that is not finite and, for a `periodic` angle, where it wraps.
 */
export function seriesPath(
  values: Float64Array,
  times: Float64Array,
  x: (time: number) => number,
  y: (value: number) => number,
  periodic: boolean,
): string {
  let path = "";
  let joined = false;
  values.forEach((value, i) => {
    if (!Number.isFinite(value)) {
      joined = false;
      return;
    }
    const wrapped = periodic && i > 0 && Math.abs(value - values[i - 1]) > 180;
    path += `${joined && !wrapped ? "L" : "M"}${coordinate(x(times[i]))} ${coordinate(y(value))}`;
    joined = true;
  });
  return path;
}

/** The time under pixel `px` of a panel `width` wide, clamped to `start..end`. */
export function timeAtX(px: number, width: number, start: number, end: number): number {
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const fraction = Math.max(0, Math.min(1, (px - MARGIN.left) / plotWidth));
  return start + fraction * (end - start);
}

/**
 * Pixel positions in a plot `width` wide and `height` high of an x in `left..right` and a value
 * in `min..max`.
 */
export function plotScales(
  width: number,
  [left, right]: [number, number],
  [min, max]: [number, number],
  height = PLOT_HEIGHT,
) {
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.bottom - MARGIN.top;
  return {
    x: (along: number) => MARGIN.left + ((along - left) / (right - left)) * plotWidth,
    y: (value: number) => MARGIN.top + ((max - value) / (max - min)) * plotHeight,
  };
}

/** The share of its magnitude a range must span to count as more than rounding noise. */
const FLAT = 1e-9;

/**
 * The span of `ranges`, each the finite range of a line or none, with a margin either side:
 * a twentieth of the span, or of the value where the lines hold one but for rounding.
 */
function paddedRange(ranges: ([number, number] | undefined)[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const range of ranges) {
    if (!range) continue;
    min = Math.min(min, range[0]);
    max = Math.max(max, range[1]);
  }
  if (min === Infinity) return [0, 1];
  const magnitude = Math.max(Math.abs(min), Math.abs(max));
  const extent = max - min > FLAT * magnitude ? max - min : magnitude;
  const margin = extent * 0.05 || 1;
  return [min - margin, max + margin];
}

/** The finite range of `series`, widened where they are flat. */
export function valueRange(series: ArrayLike<number>[]): [number, number] {
  return paddedRange(series.map((values) => Series.of(values).range));
}

/**
 * The range of the axis that `quantities` share, whose lines and references span `ranges`, and
 * its ticks.
 */
export function valueAxis(quantities: Quantity[], ranges: ([number, number] | undefined)[]) {
  if (quantities.every(({ periodic }) => periodic)) return { range: ONE_TURN, ticks: QUARTER_TURNS };
  const range = paddedRange(ranges);
  return { range, ticks: niceTicks(...range, 4) };
}

interface LinePieceProps {
  quantity: Quantity;
  times: Float64Array;
  from: number;
  to: number;
  /** The value the path's ordinates are measured from. */
  base: number;
  color: string;
  width: number;
  dashed: boolean;
}

/**
 * Frames `from` to `to` of `quantity` as a path in time since the first of `times` and value
 * above `base`, which a transform scales.
 */
const LinePiece = memo(
  function LinePiece({ quantity, times, from, to, base, color, width, dashed }: LinePieceProps) {
    return (
      <path
        d={seriesPath(
          quantity.values.subarray(from, to + 1),
          times.subarray(from, to + 1),
          (time) => time - times[0],
          (value) => value - base,
          quantity.periodic,
        )}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashed ? "4 3" : undefined}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  },
  // The frames a piece has drawn never change, so only a longer piece is drawn again.
  (before, after) =>
    before.quantity === after.quantity &&
    before.from === after.from &&
    before.to === after.to &&
    before.base === after.base &&
    before.color === after.color &&
    before.width === after.width,
);

/** The lines of the run, or of one reference, that a panel draws. */
interface PanelLinesProps {
  quantities: Quantity[];
  times: Float64Array;
  /** The first and last frame drawn. */
  frames: [number, number];
  /** The colour of line `line`. */
  colour: (line: number) => string;
  width: number;
  /** The reference the lines belong to, drawn dashed; the run itself where not given. */
  reference?: string;
  x: (time: number) => number;
  y: (value: number) => number;
}

/** Each of `quantities` over `times` through the scales `x` and `y`. */
function PanelLines({
  quantities,
  times,
  frames: [first, last],
  colour,
  width,
  reference,
  x,
  y,
}: PanelLinesProps) {
  const start = times[0];
  return quantities.map((quantity, line) => {
    const base = quantity.values.find(Number.isFinite) ?? 0;
    const scales = `${x(start + 1) - x(start)} 0 0 ${y(base + 1) - y(base)}`;
    return (
      <g key={quantity.id} data-series={quantity.id} data-reference={reference}>
        <g transform={`matrix(${scales} ${x(start)} ${y(base)})`}>
          {framePieces(first, last).map(([from, to]) => (
            <LinePiece
              key={from}
              quantity={quantity}
              times={times}
              from={from}
              to={to}
              base={base}
              color={colour(line)}
              width={width}
              dashed={reference !== undefined}
            />
          ))}
        </g>
      </g>
    );
  });
}

/** The width of the element behind the returned ref, following it as it resizes. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useLayoutEffect(() => {
    if (!ref.current) return;
    if (ref.current.clientWidth > 0) setWidth(ref.current.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const readoutStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: "0.3rem 0.75rem",
  marginBottom: "0.3rem",
};

const readoutLinesStyle: CSSProperties = {
  display: "flex",
  flex: 1,
  flexWrap: "wrap",
  gap: "0.3rem 1rem",
  minWidth: 0,
};

const readoutLineStyle: CSSProperties = {
  display: "flex",
  flex: "1 0 auto",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  maxWidth: "100%",
};

/** A value on a fill of `color`, as wide whatever it reads. */
function ValueBadge({ quantity, read, color, theme }: {
  quantity: Quantity;
  read: number;
  color: string;
  theme: Theme;
}) {
  const { write, width } = valueFormat(quantity.range, PANEL_FIGURES);
  return (
    <output
      style={{
        boxSizing: "content-box",
        flex: "none",
        minWidth: `${width}ch`,
        padding: "0 0.5rem",
        borderRadius: theme.surface.radius,
        background: color,
        color: theme.plots.fill ?? theme.surface.strip,
        font: themeFont(theme, 1.15, 1.5),
        fontWeight: 500,
        fontVariantNumeric: "tabular-nums",
        textAlign: "right",
      }}
    >
      {write(quantity.values[read])}
    </output>
  );
}

/** The label, unit and value of each line at frame `read`, the legend of a panel. */
function PanelReadout({ quantities, read, theme, onRemove }: {
  quantities: Quantity[];
  read: number;
  theme: Theme;
  onRemove?: () => void;
}) {
  return (
    <div style={readoutStyle}>
      <div style={readoutLinesStyle}>
        {quantities.map((quantity, line) => (
          <div key={quantity.id} style={readoutLineStyle}>
            <span style={{ ...labelStyle(theme), whiteSpace: "normal", minWidth: 0 }}>
              {quantityLabel(quantity)}{" "}
              <span style={{ letterSpacing: 0, textTransform: "none" }}>[{quantity.unit}]</span>
            </span>
            <ValueBadge
              quantity={quantity}
              read={read}
              color={quantities.length > 1 ? seriesColor(theme, line) : theme.text.ink}
              theme={theme}
            />
          </div>
        ))}
      </div>
      {onRemove && (
        <button
          type="button"
          aria-label={`remove ${quantities.map(quantityLabel).join(", ")}`}
          onClick={onRemove}
          style={plainButton}
        >
          ×
        </button>
      )}
    </div>
  );
}

/** The space between the value labels and the plot [px]. */
export const LABEL_GAP = 4;
/** The width of a digit, as a share of its font's size. */
export const DIGIT_WIDTH = 0.6;

/** The font size [px], at most `size`, at which `label` fits beside the plot. */
export function fittingSize(label: string, size: number): number {
  return Math.min(size, (MARGIN.left - LABEL_GAP) / (label.length * DIGIT_WIDTH));
}

/**
 * The axes of a panel, gridlines at the ticks of both with their values, and `xLabel`, what
 * `x` is and its unit, in the corner below the values.
 */
export function PanelAxes({ valueTicks, xTicks, xLabel, x, y, right, theme }: {
  valueTicks: number[];
  xTicks: number[];
  xLabel?: string;
  x: (time: number) => number;
  y: (value: number) => number;
  right: number;
  theme: Theme;
}) {
  const { muted } = theme.text;
  const fontSize = theme.font.size * 0.85;
  const bottom = PLOT_HEIGHT - MARGIN.bottom;
  const values = tickLabels(valueTicks);
  const along = tickLabels(xTicks);
  return (
    <>
      <path
        data-axis="lines"
        d={`M${MARGIN.left} ${MARGIN.top}V${bottom}H${right}`}
        fill="none"
        stroke={muted}
      />
      {valueTicks.map((tick, i) => (
        <g key={tick}>
          <line
            x1={MARGIN.left}
            x2={right}
            y1={y(tick)}
            y2={y(tick)}
            stroke={muted}
            strokeOpacity={0.25}
          />
          <text
            x={MARGIN.left - LABEL_GAP}
            y={y(tick) + 3}
            textAnchor="end"
            fontSize={fittingSize(values[i], fontSize)}
            fill={muted}
          >
            {values[i]}
          </text>
        </g>
      ))}
      {xTicks.map((tick, i) => (
        <g key={tick}>
          <line
            x1={x(tick)}
            x2={x(tick)}
            y1={MARGIN.top}
            y2={bottom}
            stroke={muted}
            strokeOpacity={0.25}
          />
          <text
            x={x(tick)}
            y={PLOT_HEIGHT - 5}
            textAnchor="middle"
            fontSize={fontSize}
            fill={muted}
          >
            {along[i]}
          </text>
        </g>
      ))}
      <text
        data-axis="x"
        x={MARGIN.left - fontSize}
        y={PLOT_HEIGHT - 5}
        textAnchor="end"
        fontSize={fontSize}
        fill={muted}
      >
        {xLabel}
      </text>
    </>
  );
}

/** The lines of one reference on a panel: its quantities of the same ids as the panel's. */
export interface PanelReference {
  name: string;
  colour: string;
  /** The time of each of the reference's frames [s]. */
  times: Float64Array;
  quantities: Quantity[];
}

/** A reference loaded and the colour it is drawn in. */
export interface ColouredReference {
  reference: LoadedReference;
  colour: string;
}

const NO_REFERENCES: PanelReference[] = [];

/** Lines of a panel and the frames of them that its time axis spans. */
interface SpannedLines {
  quantities: Quantity[];
  /** The first and last frame on the axis. */
  frames: [number, number];
}

/** The part of a panel's references that its time axis spans, in the panel's unit. */
type OverlaidReference = PanelReference & SpannedLines;

/** Those of `references` with frames in `start..end` [s], each quantity as `shown` gives it. */
export function overlaidWithin(
  references: PanelReference[],
  start: number,
  end: number,
  shown: (quantity: Quantity) => Quantity,
): OverlaidReference[] {
  return references.flatMap((reference) => {
    const [first, past] = framesWithin(reference.times, start, end);
    if (past <= first) return [];
    return [{ ...reference, quantities: reference.quantities.map(shown), frames: [first, past - 1] }];
  });
}

/** The finite range of each of `quantities` over `frames`. */
export const rangesWithin = ({ quantities, frames: [first, last] }: SpannedLines) =>
  quantities.map(({ values }) => Series.of(values.subarray(first, last + 1)).range);

/** What a panel's time axis is labelled, `timed` in seconds or else in frame numbers. */
export const timeLabel = (timed: boolean) => (timed ? "t [s]" : "frame");

export interface TimePanelProps {
  /** The lines to draw on one axis, all in the first one's unit, shown prefixed where large. */
  quantities: Quantity[];
  times: Float64Array;
  /** Lines of references, each dashed in its colour where its times overlap `times`. */
  references?: PanelReference[];
  /** Times [s] marked by a line across the panel, such as where pumping cycles begin. */
  marks?: number[];
  /** Whether `times` are seconds rather than frame numbers. */
  timed?: boolean;
  /** The frame the cursor stands at. */
  frame: number;
  /** Called with the frame clicked or dragged to; without it the panel only reads. */
  onSeek?: (frame: number) => void;
  onRemove?: () => void;
  /** The default theme where not given. */
  theme?: Theme;
}

/** One 2D plot over time: click or drag to seek, where `onSeek` is given, and hover to read. */
export function TimePanel({
  quantities: given,
  times,
  references = NO_REFERENCES,
  marks = [],
  timed = true,
  frame,
  onSeek,
  onRemove,
  theme = DEFAULT_THEME,
}: TimePanelProps) {
  const { muted, accent } = theme.text;
  const [box, width] = useWidth();
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = displayUnit([...given, ...references.flatMap((other) => other.quantities)]);
  const quantities = given.map(shown);
  const { unit } = quantities[0];

  const start = times[0];
  // One frame so far: a second of axis for the line to grow along.
  const end = times.length > 1 ? times[times.length - 1] : start + 1;
  const bottom = PLOT_HEIGHT - MARGIN.bottom;
  // `unit` stands for `shown`, which is made afresh each time but changes only with it.
  const overlaid = useMemo(
    () => overlaidWithin(references, start, end, shown),
    [given, references, start, end, unit],
  );
  const overlaidRanges = useMemo(() => overlaid.flatMap(rangesWithin), [overlaid]);
  const {
    range: [min, max],
    ticks: valueTicks,
  } = valueAxis(quantities, [...quantities.map(({ range }) => range), ...overlaidRanges]);
  const { x, y } = useMemo(
    () => plotScales(width, [start, end], [min, max]),
    [width, start, end, min, max],
  );
  const axes = useMemo(
    () => (
      <PanelAxes
        valueTicks={valueTicks}
        xTicks={niceTicks(start, end, 4)}
        xLabel={timeLabel(timed)}
        x={x}
        y={y}
        right={width - MARGIN.right}
        theme={theme}
      />
    ),
    [x, y, timed, theme],
  );

  const frameUnder = (event: PointerEvent<SVGSVGElement>) => {
    const left = event.currentTarget.getBoundingClientRect().left;
    return nearestFrame(times, timeAtX(event.clientX - left, width, start, end));
  };

  return (
    <div style={panelStyle(theme)}>
      <PanelReadout
        quantities={quantities}
        read={hovered ?? frame}
        theme={theme}
        onRemove={onRemove}
      />
      <div ref={box}>
      <svg
        width={width}
        height={PLOT_HEIGHT}
        style={{ display: "block", cursor: "crosshair", touchAction: "none" }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          onSeek?.(frameUnder(event));
        }}
        onPointerMove={(event) => {
          const under = frameUnder(event);
          setHovered(under);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) onSeek?.(under);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {axes}
        {marks.map((time) => (
          <line
            key={time}
            data-mark={time}
            x1={x(time)}
            x2={x(time)}
            y1={MARGIN.top}
            y2={bottom}
            stroke={muted}
            strokeOpacity={0.6}
          />
        ))}
        {overlaid.map((reference) => (
          <PanelLines
            key={reference.name}
            quantities={reference.quantities}
            times={reference.times}
            frames={reference.frames}
            colour={() => reference.colour}
            width={theme.plots.line_width}
            reference={reference.name}
            x={x}
            y={y}
          />
        ))}
        <PanelLines
          quantities={quantities}
          times={times}
          frames={[0, times.length - 1]}
          colour={(line) => seriesColor(theme, line)}
          width={theme.plots.line_width}
          x={x}
          y={y}
        />
        {hovered !== null && hovered !== frame && (
          <line
            x1={x(times[hovered])}
            x2={x(times[hovered])}
            y1={MARGIN.top}
            y2={bottom}
            stroke={muted}
            strokeDasharray="2 3"
          />
        )}
        <line
          data-cursor="time"
          x1={x(times[frame])}
          x2={x(times[frame])}
          y1={MARGIN.top}
          y2={bottom}
          stroke={accent}
          strokeWidth={2}
        />
        {quantities.map(
          ({ id, values }) =>
            Number.isFinite(values[frame]) && (
              <circle
                key={id}
                data-cursor={id}
                cx={x(times[frame])}
                cy={y(values[frame])}
                r={4.5}
                fill={accent}
              />
            ),
        )}
      </svg>
      </div>
    </div>
  );
}

/** Each quantity's value in a run's only frame, one row each. */
function FrameTable({ quantities, ink }: { quantities: Quantity[]; ink: string }) {
  const shown = quantities.flatMap((quantity) => inDisplayUnits([quantity]));
  return (
    <table style={{ borderCollapse: "collapse" }}>
      <tbody>
        {shown.map(({ id, label, unit, values }) => (
          <tr key={id}>
            <th scope="row" style={{ ...cellStyle, color: ink }}>{label}</th>
            <td style={{ ...cellStyle, textAlign: "right" }}>{formatValue(values[0])}</td>
            <td style={cellStyle}>{unit}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface RunPanelsProps {
  run: Run;
  /** The quantities of the whole run, as `runQuantities` gives them. */
  quantities: Quantity[];
  /** References whose quantities of a panel's ids are drawn on it beside the run's. */
  references?: ColouredReference[];
  /** Times [s] marked on every panel, such as where pumping cycles begin. */
  marks?: number[];
  frame: number;
  /** Whether the run plays backwards, which marks the clock ◀. */
  backwards?: boolean;
  onSeek: (frame: number) => void;
  /** The panels to draw, each a list of quantity ids sharing an axis. */
  panels: string[][];
  /** The selected part's panels, drawn first where `panels` lacks them and not removable. */
  partPanels?: string[][];
  onPanelsChange: (panels: string[][]) => void;
  /** Whether the panels are unfolded; as `controls.panels` opens them where not given. */
  open?: boolean;
  /** Called with whether the panels were unfolded or folded. */
  onOpenChange?: (open: boolean) => void;
  /** Drawn before the clock and the scrubber, such as play and pause. */
  transport?: ReactNode;
  /** Drawn after the scrubber, such as the speeds. */
  afterScrubber?: ReactNode;
  /** Drawn under the scrubber and over the panels, such as an inspector. */
  children?: ReactNode;
  /** Whether the panels show, and which of their controls; the defaults where not given. */
  controls?: Controls;
  /** The default theme where not given. */
  theme?: Theme;
}

const NO_PANELS: string[][] = [];

/** The lines of each run reference holding a quantity of `panel`'s ids, those that hold one. */
export function panelReferences(panel: string[], references: ColouredReference[]): PanelReference[] {
  return references.flatMap(({ reference: { name, run, times, quantities }, colour }) => {
    if (!run) return [];
    const found = panel.flatMap((id) => findQuantity(run, quantities, id) ?? []);
    return found.length > 0 ? [{ name, colour, times, quantities: found }] : [];
  });
}

/** The time of frame `cursor` since the first of `times`, of how long they last. */
function playClock(times: Float64Array, cursor: number): string {
  const duration = times[times.length - 1] - times[0];
  return `${clock(times[cursor] - times[0], duration)} / ${clock(duration, duration)}`;
}

/** Hand the browser `text` to save as `filename`. */
function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

/**
 * The scrubber and the 2D panels of a run, with a list adding a quantity of the run as
 * a panel and a button saving every panel's quantities over time as CSV; for a run of
 * one frame, a table of its quantities instead.
 */
export function RunPanels({
  run,
  quantities,
  references = [],
  marks,
  frame,
  backwards = false,
  onSeek,
  panels,
  partPanels = NO_PANELS,
  onPanelsChange,
  open: given,
  onOpenChange,
  transport,
  afterScrubber,
  children,
  controls = DEFAULT_SETTINGS.controls,
  theme = DEFAULT_THEME,
}: RunPanelsProps) {
  const mode = controls.panels;
  const times = useMemo(() => runTimes(run), [run]).values;
  const [ownOpen, setOwnOpen] = useState(mode === "open");
  const open = given ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  const shown = useMemo(() => new Set(panels.flat()), [panels]);
  const addable = useMemo(
    () =>
      quantities
        .filter(({ id }) => !shown.has(id))
        .map(({ id, label, unit }) => (
          <option key={id} value={id}>
            {label} [{unit}]
          </option>
        )),
    [quantities, shown],
  );
  const picked = partPanels.filter((panel) => !panel.every((id) => shown.has(id)));
  const drawn = [...picked, ...panels];
  const lines = useMemo(
    () => drawn.map((panel) => panel.flatMap((id) => findQuantity(run, quantities, id) ?? [])),
    [run, panels, partPanels, quantities],
  );
  const overlays = useMemo(
    () => drawn.map((panel) => panelReferences(panel, references)),
    [panels, partPanels, references],
  );
  const cursor = Math.min(frame, times.length - 1);
  const removePanel = (index: number) =>
    onPanelsChange(panels.filter((_, other) => other !== index));
  const showPanels = mode !== "hidden" && open;
  const timed = Boolean(run.column("time"));
  const { single } = run;
  const saveCsv = () =>
    download(
      `${run.topology.metadata.name}.csv`,
      quantitiesCsv(times, timed ? "time [s]" : "frame", lines.flat()),
    );

  const toggle = mode !== "hidden" && (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={plainButton}>
      {open ? "▾" : "▸"} {single ? "quantities" : "panels"}
    </button>
  );

  if (single) {
    const listed = quantities.length > 0 && mode !== "hidden";
    if (!listed && !children) return null;
    return (
      <div style={stripStyle(theme)}>
        {children}
        {listed && mode === "collapsed" && toggle}
        {listed && open && (
          <div style={{ columns: "18rem" }}>
            <FrameTable quantities={quantities} ink={theme.text.ink} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={stripStyle(theme)}>
      <div style={barStyle}>
        {controls.timeline && (
          <>
            {transport}
            <span
              data-clock
              style={{
                color: theme.text.ink,
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {backwards && "◀ "}
              {timed ? playClock(times, cursor) : `frame ${cursor} / ${times.length - 1}`}
            </span>
            <input
              type="range"
              aria-label="time"
              min={0}
              max={times.length - 1}
              value={cursor}
              onChange={(event) => onSeek(Number(event.target.value))}
              style={{ flex: "1 1 8rem", minWidth: 0, accentColor: theme.text.accent }}
            />
          </>
        )}
        {afterScrubber}
        {toggle}
        {showPanels && controls.add_panel && (
            <select
              aria-label="add a panel"
              value=""
              onChange={(event) => onPanelsChange([...panels, [event.target.value]])}
              style={{ ...selectStyle(theme), maxWidth: "9rem" }}
            >
              <option value="" disabled>
                add a panel…
              </option>
              {addable}
            </select>
        )}
        {showPanels && controls.csv && (
            <button
              type="button"
              title="save the panels' quantities over time as CSV"
              disabled={lines.flat().length === 0}
              onClick={saveCsv}
              style={buttonStyle(theme, false, lines.flat().length > 0)}
            >
              CSV
            </button>
        )}
      </div>
      {children && <div style={{ marginTop: theme.surface.gap }}>{children}</div>}
      {showPanels && (
        <div style={{ ...gridStyle(theme), marginTop: theme.surface.gap }}>
          {drawn.map(
            (panel, i) =>
              lines[i].length > 0 && (
                <TimePanel
                  key={panel.join()}
                  quantities={lines[i]}
                  times={times}
                  references={overlays[i]}
                  marks={marks}
                  timed={timed}
                  frame={cursor}
                  onSeek={controls.timeline ? onSeek : undefined}
                  onRemove={
                    controls.add_panel && i >= picked.length
                      ? () => removePanel(i - picked.length)
                      : undefined
                  }
                  theme={theme}
                />
              ),
          )}
        </div>
      )}
    </div>
  );
}
