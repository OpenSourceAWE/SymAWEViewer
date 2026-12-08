import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  defaultPanels,
  findQuantity,
  nearestFrame,
  quantitiesCsv,
  quantityLabel,
  runTimes,
  type Quantity,
} from "./quantities";
import { monospace, SERIES_COLORS } from "./chrome";
import { DEFAULT_SCENE, type SceneTheme } from "./Scene";
import type { Run } from "./topology";

export const seriesColor = (line: number) => SERIES_COLORS[line % SERIES_COLORS.length];

export const PLOT_HEIGHT = 96;
export const MARGIN = { left: 44, right: 8, top: 6, bottom: 18 };
const DEFAULT_WIDTH = 400;

export const stripStyle: CSSProperties = {
  flex: "0 1 auto",
  maxHeight: "45%",
  overflowY: "auto",
  padding: "0.5rem 0.75rem",
  font: monospace(12, 1.5),
};

export const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
  gap: "0.5rem 0.75rem",
};

/** A borderless button in the text colour around it. */
export const buttonStyle: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
};

/** A drop-down list in the text colour around it. */
export const plainSelect: CSSProperties = {
  background: "transparent",
  color: "inherit",
  font: "inherit",
};

export const barStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "0.5rem 0.75rem",
};

/** The colours of text and axes. */
type Ink = Pick<SceneTheme, "ink" | "muted">;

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
    path += `${joined && !wrapped ? "L" : "M"}${x(times[i]).toFixed(1)} ${y(value).toFixed(1)}`;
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

/** Pixel positions in a panel `width` wide of an x in `left..right` and a value in `min..max`. */
export function plotScales(
  width: number,
  [left, right]: [number, number],
  [min, max]: [number, number],
) {
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = PLOT_HEIGHT - MARGIN.bottom - MARGIN.top;
  return {
    x: (along: number) => MARGIN.left + ((along - left) / (right - left)) * plotWidth,
    y: (value: number) => MARGIN.top + ((max - value) / (max - min)) * plotHeight,
  };
}

/** The finite range of `series`, widened where they are flat. */
export function valueRange(series: ArrayLike<number>[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const values of series) {
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (min === Infinity) return [0, 1];
  const margin = (max - min) * 0.05 || Math.abs(max) * 0.05 || 1;
  return [min - margin, max + margin];
}

/** `value` to four significant figures, or a dash where it is not finite. */
export function formatValue(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : "–";
}

/** The width of the element behind the returned ref, following it as it resizes. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The labelled value of each line at frame `read`, the legend of a panel. */
function PanelReadout({ quantities, read, ink, onRemove }: {
  quantities: Quantity[];
  read: number;
  ink: string;
  onRemove?: () => void;
}) {
  return (
    <div style={{ ...barStyle, justifyContent: "space-between" }}>
      <span>
        {quantities.map((quantity, line) => (
          <span key={quantity.id} style={{ marginRight: "0.75rem", whiteSpace: "nowrap" }}>
            {quantities.length > 1 && <span style={{ color: seriesColor(line) }}>━ </span>}
            <span style={{ color: ink }}>{quantityLabel(quantity)}</span>{" "}
            {formatValue(quantity.values[read])}
          </span>
        ))}
        <span>{quantities[0].unit}</span>
      </span>
      {onRemove && (
        <button
          type="button"
          aria-label={`remove ${quantities.map(quantityLabel).join(", ")}`}
          onClick={onRemove}
          style={buttonStyle}
        >
          ×
        </button>
      )}
    </div>
  );
}

/** Horizontal gridlines with their values, and the ticks of `x` along the bottom. */
export function PanelAxes({ valueTicks, xTicks, x, y, right, muted }: {
  valueTicks: number[];
  xTicks: number[];
  x: (time: number) => number;
  y: (value: number) => number;
  right: number;
  muted: string;
}) {
  return (
    <>
      {valueTicks.map((tick) => (
        <g key={tick}>
          <line
            x1={MARGIN.left}
            x2={right}
            y1={y(tick)}
            y2={y(tick)}
            stroke={muted}
            strokeOpacity={0.25}
          />
          <text x={MARGIN.left - 4} y={y(tick) + 3} textAnchor="end" fontSize={10} fill={muted}>
            {formatValue(tick)}
          </text>
        </g>
      ))}
      {xTicks.map((tick) => (
        <text
          key={tick}
          x={x(tick)}
          y={PLOT_HEIGHT - 5}
          textAnchor="middle"
          fontSize={10}
          fill={muted}
        >
          {formatValue(tick)}
        </text>
      ))}
    </>
  );
}

export interface TimePanelProps {
  /** The lines to draw on one axis, all in the first one's unit. */
  quantities: Quantity[];
  times: Float64Array;
  /** The frame the cursor stands at. */
  frame: number;
  onSeek: (frame: number) => void;
  onRemove?: () => void;
  /** Colours of the text and the axes. */
  theme?: Ink;
}

/** One 2D plot over time: click or drag to seek, hover to read a frame off it. */
export function TimePanel({
  quantities,
  times,
  frame,
  onSeek,
  onRemove,
  theme: { ink, muted } = DEFAULT_SCENE,
}: TimePanelProps) {
  const [box, width] = useWidth();
  const [hovered, setHovered] = useState<number | null>(null);

  const start = times[0];
  const end = times[times.length - 1];
  const bottom = PLOT_HEIGHT - MARGIN.bottom;

  const { x, y, valueTicks, paths } = useMemo(() => {
    const [min, max] = valueRange(quantities.map(({ values }) => values));
    const { x, y } = plotScales(width, [start, end], [min, max]);
    return {
      x,
      y,
      valueTicks: niceTicks(min, max, 2),
      paths: quantities.map(({ values, periodic }) => seriesPath(values, times, x, y, periodic)),
    };
  }, [quantities, times, width, start, end]);

  const frameUnder = (event: PointerEvent<SVGSVGElement>) => {
    const left = event.currentTarget.getBoundingClientRect().left;
    return nearestFrame(times, timeAtX(event.clientX - left, width, start, end));
  };

  return (
    <div ref={box}>
      <PanelReadout quantities={quantities} read={hovered ?? frame} ink={ink} onRemove={onRemove} />
      <svg
        width={width}
        height={PLOT_HEIGHT}
        style={{ display: "block", cursor: "crosshair", touchAction: "none" }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          onSeek(frameUnder(event));
        }}
        onPointerMove={(event) => {
          const under = frameUnder(event);
          setHovered(under);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) onSeek(under);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        <PanelAxes
          valueTicks={valueTicks}
          xTicks={niceTicks(start, end, 4)}
          x={x}
          y={y}
          right={width - MARGIN.right}
          muted={muted}
        />
        {paths.map((path, line) => (
          <path
            key={quantities[line].id}
            data-series={quantities[line].id}
            d={path}
            fill="none"
            stroke={seriesColor(line)}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ))}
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
          stroke={ink}
        />
      </svg>
    </div>
  );
}

/** Each quantity's value in a run's only frame, one row each. */
function FrameTable({ quantities, ink }: { quantities: Quantity[]; ink: string }) {
  return (
    <table style={{ borderCollapse: "collapse" }}>
      <tbody>
        {quantities.map(({ id, label, unit, values }) => (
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

/** Whether the 2D panels show, start folded away behind a toggle, or are left out. */
export type PanelsMode = "open" | "collapsed" | "hidden";

export interface RunPanelsProps {
  run: Run;
  /** The quantities of the whole run, as `runQuantities` gives them. */
  quantities: Quantity[];
  frame: number;
  onSeek: (frame: number) => void;
  /** The panels to draw, each a list of quantity ids sharing an axis. */
  panels: string[][];
  onPanelsChange: (panels: string[][]) => void;
  /** Controls drawn before the scrubber, such as play and pause. */
  controls?: ReactNode;
  /** Whether the panels show, start collapsed behind a toggle, or are left out. */
  mode?: PanelsMode;
  /** Colours of the text and the axes. */
  theme?: Ink;
}

/** The panels someone chose on `run`, each a list of quantity ids sharing an axis. */
export interface PanelChoice {
  run: Run;
  panels: string[][];
}

/** The panels of `choice` if it was made on `run`, else the default panels of `run`. */
export function panelsOfRun(
  choice: PanelChoice | null,
  run: Run,
  quantities: Quantity[],
): string[][] {
  return choice?.run === run ? choice.panels : defaultPanels(quantities);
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
  frame,
  onSeek,
  panels,
  onPanelsChange,
  controls,
  mode = "open",
  theme = DEFAULT_SCENE,
}: RunPanelsProps) {
  const times = useMemo(() => runTimes(run), [run]);
  const [open, setOpen] = useState(mode === "open");
  const lines = useMemo(
    () => panels.map((panel) => panel.flatMap((id) => findQuantity(run, quantities, id) ?? [])),
    [run, panels, quantities],
  );
  const cursor = Math.min(frame, times.length - 1);
  const shown = new Set(panels.flat());
  const showPanels = mode !== "hidden" && open;
  const timed = Boolean(run.table.getChild("time"));
  const saveCsv = () =>
    download(
      `${run.topology.metadata.name}.csv`,
      quantitiesCsv(times, timed ? "time [s]" : "frame", lines.flat()),
    );

  const toggle = mode !== "hidden" && (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={buttonStyle}>
      {open ? "▾" : "▸"} {times.length === 1 ? "quantities" : "panels"}
    </button>
  );

  if (times.length === 1) {
    if (quantities.length === 0 || mode === "hidden") return null;
    return (
      <div style={{ ...stripStyle, color: theme.muted }}>
        {mode === "collapsed" && toggle}
        {open && (
          <div style={{ columns: "18rem" }}>
            <FrameTable quantities={quantities} ink={theme.ink} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ ...stripStyle, color: theme.muted }}>
      <div style={barStyle}>
        {controls}
        <input
          type="range"
          aria-label="time"
          min={0}
          max={times.length - 1}
          value={cursor}
          onChange={(event) => onSeek(Number(event.target.value))}
          style={{ flex: "1 1 8rem", minWidth: 0, accentColor: theme.ink }}
        />
        <span style={{ color: theme.ink, whiteSpace: "nowrap" }}>
          {timed ? `${times[cursor].toFixed(2)} s` : `frame ${cursor}`}
        </span>
        {toggle}
        {showPanels && (
          <>
            <select
              aria-label="add a panel"
              value=""
              onChange={(event) => onPanelsChange([...panels, [event.target.value]])}
              style={{ ...plainSelect, maxWidth: "9rem" }}
            >
              <option value="" disabled>
                add a panel…
              </option>
              {quantities
                .filter(({ id }) => !shown.has(id))
                .map(({ id, label, unit }) => (
                  <option key={id} value={id}>
                    {label} [{unit}]
                  </option>
                ))}
            </select>
            <button
              type="button"
              title="save the panels' quantities over time as CSV"
              disabled={lines.flat().length === 0}
              onClick={saveCsv}
              style={{
                ...buttonStyle,
                padding: "0 0.3em",
                border: `1px solid ${theme.muted}`,
                borderRadius: 3,
              }}
            >
              CSV
            </button>
          </>
        )}
      </div>
      {showPanels && (
        <div style={{ ...gridStyle, marginTop: "0.5rem" }}>
          {panels.map(
            (panel, i) =>
              lines[i].length > 0 && (
                <TimePanel
                  key={panel.join()}
                  quantities={lines[i]}
                  times={times}
                  frame={cursor}
                  onSeek={onSeek}
                  onRemove={() => onPanelsChange(panels.filter((_, other) => other !== i))}
                  theme={theme}
                />
              ),
          )}
        </div>
      )}
    </div>
  );
}
