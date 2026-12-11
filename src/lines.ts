import {
  listRows,
  segmentLength,
  segmentRestLengths,
  springRows,
} from "./quantities";
import type { Controls } from "./settings";
import { columnValues, optionalColumnValues, pointIndexOf, type Run } from "./topology";
import type { NamePair } from "./generated/structure";

/** What the segments can be coloured by. */
export type LineGradeId = Controls["line_colours"][number];

/** The share of a grade's values the top of its colour scale stays above. */
const SCALE_SHARE = 0.98;

/** One frame's value of every segment, in the grade's SI unit. */
type GradeRows = ArrayLike<number>[];

interface GradeSpec {
  label: string;
  unit: string;
  /** Factor from the SI value to `unit`. */
  scale: number;
  /** What the scale's two ends say, where numbers would not read. */
  ends?: [string, string];
  /** Every frame's values, or undefined where the run does not log what the grade needs. */
  rows: (run: Run) => GradeRows | undefined;
}

/** A grade of every segment in every frame, with the colour scale it is drawn on. */
export interface LineGrade {
  id: LineGradeId;
  label: string;
  unit: string;
  /** Factor from the values to `unit`. */
  scale: number;
  ends?: [string, string];
  /** One row per frame, one value per segment, in SI units. */
  rows: GradeRows;
  /** The bottom of the colour scale: the lowest value, not below zero. */
  low: number;
  /** The top of the colour scale: the value 98 % of the values stay under. */
  high: number;
  /** The lowest and highest value of the run. */
  min: number;
  max: number;
}

/** The series `series` gives of every segment, turned into one row per frame. */
function byFrame(run: Run, series: (row: number) => ArrayLike<number>): GradeRows {
  const segments = Array.from(run.topology.segments.data, (_, row) => series(row));
  return Array.from(run.frames, (_, frame) =>
    Float64Array.from(segments, (values) => values[frame]),
  );
}

/** The cross-section of every segment [m²], where every one has a `diameter`. */
function crossSections(run: Run): Float64Array | undefined {
  const diameters = optionalColumnValues<number | null>(run.topology.segments, "diameter");
  if (!diameters?.every((diameter) => typeof diameter === "number" && diameter > 0)) {
    return undefined;
  }
  return Float64Array.from(diameters as number[], (diameter) => Math.PI * (diameter / 2) ** 2);
}

/** The highest tension of every segment over the run [N], at least zero. */
function peaks(forces: GradeRows): Float64Array {
  const peak = new Float64Array(forces[0].length);
  for (const row of forces) {
    for (let i = 0; i < row.length; i++) peak[i] = Math.max(peak[i], row[i]);
  }
  return peak;
}

/** Each frame's mean `point_drag` at every segment's two ends [N], where rows reach every point. */
function segmentDrag(run: Run): GradeRows | undefined {
  const drag = listRows(run, "point_drag");
  if (!drag) return undefined;
  const ends = columnValues<NamePair>(run.topology.segments, "points").map((pair) =>
    pair.map((name) => pointIndexOf(run, name, "segment")),
  );
  const slots = Math.max(...ends.flat()) + 1;
  if (!drag.every((row) => row.length >= slots)) return undefined;
  return drag.map((row) => Float64Array.from(ends, ([a, b]) => (row[a] + row[b]) / 2));
}

/** `spring_force`, where its rows index the segments and it holds a value besides zero and NaN. */
function springForces(run: Run): GradeRows | undefined {
  const rows = springRows(run);
  const loaded = (row: ArrayLike<number>) =>
    Array.prototype.some.call(row, (force: number) => force !== 0 && !Number.isNaN(force));
  return rows?.some(loaded) ? rows : undefined;
}

/** Each of `rows` with `grade` of each value and its segment. */
const map = (rows: GradeRows, grade: (value: number, segment: number) => number) =>
  rows.map((row) => Float64Array.from(row, grade));

const GRADES: Record<LineGradeId, GradeSpec> = {
  force: { label: "line force", unit: "kN", scale: 1e-3, rows: springForces },
  stress: {
    label: "line stress",
    unit: "MPa",
    scale: 1e-6,
    rows: (run) => {
      const forces = springForces(run);
      const area = crossSections(run);
      return forces && area && map(forces, (force, i) => force / area[i]);
    },
  },
  strain: {
    label: "line strain",
    unit: "%",
    scale: 100,
    rows: (run) => {
      const rest = segmentRestLengths(run);
      return byFrame(run, (row) =>
        segmentLength(run, row).map((length, frame) => length / rest[row][frame] - 1),
      );
    },
  },
  peak: {
    label: "share of own peak force",
    unit: "%",
    scale: 100,
    rows: (run) => {
      const forces = springForces(run);
      if (!forces) return undefined;
      const peak = peaks(forces);
      return map(forces, (force, i) => Math.max(force, 0) / (peak[i] || 1));
    },
  },
  slack: {
    label: "slack lines",
    unit: "",
    scale: 1,
    ends: ["taut", "slack"],
    rows: (run) => {
      const forces = springForces(run);
      return forces && map(forces, (force) => (force <= 0 ? 1 : 0));
    },
  },
  drag: { label: "drag", unit: "N", scale: 1, rows: segmentDrag },
};

/** Every grade, in the order they are offered. */
export const LINE_GRADES = Object.keys(GRADES) as LineGradeId[];

/** What grade `id` colours the lines by, as a label. */
export const gradeLabel = (id: LineGradeId) => GRADES[id].label;

/** The grades `run` logs what they need for, in `LINE_GRADES` order. */
export function runGrades(run: Run): LineGradeId[] {
  const forces = springForces(run) !== undefined;
  const offered: Record<LineGradeId, boolean> = {
    force: forces,
    stress: forces && crossSections(run) !== undefined,
    strain: true,
    peak: forces,
    slack: forces,
    drag: segmentDrag(run) !== undefined,
  };
  return LINE_GRADES.filter((id) => offered[id]);
}

/** The finite values of `rows`, sorted. */
function sortedValues(rows: GradeRows): Float64Array {
  const values: number[] = [];
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) if (Number.isFinite(row[i])) values.push(row[i]);
  }
  return Float64Array.from(values).sort();
}

/** Grade `id` of every segment of `run` in every frame, or undefined where the run lacks it. */
export function lineGrade(run: Run, id: LineGradeId): LineGrade | undefined {
  const { rows: gradeRows, ...spec } = GRADES[id];
  const rows = gradeRows(run);
  if (!rows) return undefined;
  const values = sortedValues(rows);
  const [min, max] = [values[0] ?? 0, values.at(-1) ?? 0];
  const top = values[Math.floor(SCALE_SHARE * (values.length - 1))] ?? 0;
  return { id, ...spec, rows, low: Math.max(min, 0), high: top > 0 ? top : max, min, max };
}
