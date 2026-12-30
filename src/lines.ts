import { segmentLengthAt, segmentRestLengthAt, springColumn, strain } from "./quantities";
import type { Run, RunColumn } from "./run";
import { RunningQuantile, Series } from "./series";
import type { Controls } from "./settings";
import { columnValues, optionalColumnValues, pointIndexOf } from "./topology";
import type { NamePair } from "./generated/structure";

/** What the segments can be coloured by. */
export type LineGradeId = Controls["line_colours"][number];

/** The share of a grade's values the top of its colour scale stays above. */
const SCALE_SHARE = 0.98;

/**
 * The value of every segment in a frame, in the grade's SI unit; one relative to the flight is
 * relative to it up to frame `until`, the newest where left out.
 */
type FrameValues = (frame: number, until?: number) => ArrayLike<number>;

interface GradeSpec {
  label: string;
  unit: string;
  /** Factor from the SI value to `unit`. */
  scale: number;
  /** What the scale's two ends say, where numbers would not read. */
  ends?: [string, string];
  /** Whether it is offered only once a spring force so far is not zero. */
  loaded: boolean;
  /** The bottom and top of the scale, where the values are a share rather than measured. */
  span?: [number, number];
  /** The values of a frame, or undefined where the run does not log what the grade needs. */
  values: (run: Run) => FrameValues | undefined;
}

/** The cross-section of every segment [m²], where every one has a `diameter`. */
function crossSections(run: Run): Float64Array | undefined {
  const diameters = optionalColumnValues<number | null>(run.topology.segments, "diameter");
  if (!diameters?.every((diameter) => typeof diameter === "number" && diameter > 0)) {
    return undefined;
  }
  return Float64Array.from(diameters as number[], (diameter) => Math.PI * (diameter / 2) ** 2);
}

/** The highest tension of every segment up to each frame [N], at least zero. */
function peaks(run: Run, spring: RunColumn): Series {
  const peak = new Float64Array(spring.width);
  return new Series(
    run,
    (frame) => {
      spring.row(frame).forEach((force, i) => {
        if (force > peak[i]) peak[i] = force;
      });
      return peak;
    },
    spring.width,
  );
}

/** Each frame's mean `point_drag` at every segment's two ends [N], where it holds every point. */
function segmentDrag(run: Run): FrameValues | undefined {
  const drag = run.column("point_drag");
  if (!drag?.list) return undefined;
  const ends = columnValues<NamePair>(run.topology.segments, "points").map((pair) =>
    pair.map((name) => pointIndexOf(run, name, "segment")),
  );
  if (drag.width <= Math.max(...ends.flat())) return undefined;
  const mean = (frame: number, [a, b]: number[]) => (drag.at(frame, a) + drag.at(frame, b)) / 2;
  return (frame) => Float64Array.from(ends, (pair) => mean(frame, pair));
}

/** Each frame's `spring_force` mapped by `grade` of each force and its segment. */
function fromForces(
  run: Run,
  grade: (force: number, segment: number) => number,
): FrameValues | undefined {
  const spring = springColumn(run);
  return spring && ((frame) => Float64Array.from(spring.row(frame), grade));
}

const GRADES: Record<LineGradeId, GradeSpec> = {
  force: {
    label: "line force",
    unit: "kN",
    scale: 1e-3,
    loaded: true,
    values: (run) => fromForces(run, (force) => force),
  },
  stress: {
    label: "line stress",
    unit: "MPa",
    scale: 1e-6,
    loaded: true,
    values: (run) => {
      const area = crossSections(run);
      return area && fromForces(run, (force, i) => force / area[i]);
    },
  },
  strain: {
    label: "line strain",
    unit: "%",
    scale: 100,
    loaded: false,
    values: (run) => {
      const rows = run.topology.segments.data.map((_, row) => row);
      const lengths = rows.map((row) => segmentLengthAt(run, row));
      const rests = rows.map((row) => segmentRestLengthAt(run, row));
      return (frame) => Float64Array.from(lengths, (at, i) => strain(at(frame), rests[i](frame)));
    },
  },
  peak: {
    label: "share of own peak force",
    unit: "%",
    scale: 100,
    loaded: true,
    span: [0, 1],
    values: (run) => {
      const spring = springColumn(run);
      if (!spring) return undefined;
      const peak = peaks(run, spring);
      return (frame, until = run.length - 1) => {
        const highest = peak.row(until);
        return Float64Array.from(spring.row(frame), (force, i) =>
          Math.max(force, 0) / (highest[i] || 1),
        );
      };
    },
  },
  slack: {
    label: "slack lines",
    unit: "",
    scale: 1,
    ends: ["taut", "slack"],
    loaded: true,
    span: [0, 1],
    values: (run) => fromForces(run, (force) => (force <= 0 ? 1 : 0)),
  },
  drag: { label: "drag", unit: "N", scale: 1, loaded: false, values: segmentDrag },
};

/** Every grade, in the order they are offered. */
export const LINE_GRADES = Object.keys(GRADES) as LineGradeId[];

/** What grade `id` colours the lines by, as a label. */
export const gradeLabel = (id: LineGradeId) => GRADES[id].label;

/** A grade of every segment in each frame so far, with the colour scale it is drawn on. */
export class LineGrade {
  readonly label: string;
  readonly unit: string;
  /** Factor from the values to `unit`. */
  readonly scale: number;
  readonly ends?: [string, string];
  private readonly span?: [number, number];
  /** The measured values, each frame computed once; none where `span` sets the scale. */
  private readonly measured?: Series;
  private readonly top = new RunningQuantile(SCALE_SHARE);

  constructor(
    run: Run,
    readonly id: LineGradeId,
    private readonly values: FrameValues,
  ) {
    ({ label: this.label, unit: this.unit, scale: this.scale, ends: this.ends } = GRADES[id]);
    this.span = GRADES[id].span;
    if (this.span) return;
    const segments = run.topology.segments.data.length;
    this.measured = new Series(run, (frame) => this.measure(frame), segments);
  }

  /**
   * The value of every segment in frame `frame`, in SI units; a share of a peak is of the
   * peak up to frame `until`, the newest where left out.
   */
  row(frame: number, until?: number): ArrayLike<number> {
    return this.measured ? this.measured.row(frame) : this.values(frame, until);
  }

  /** The lowest value so far. */
  get min(): number {
    return this.span?.[0] ?? this.measured!.range?.[0] ?? 0;
  }

  /** The highest value so far. */
  get max(): number {
    return this.span?.[1] ?? this.measured!.range?.[1] ?? 0;
  }

  /** The bottom of the colour scale: the lowest value, not below zero. */
  get low(): number {
    return Math.max(this.min, 0);
  }

  /**
   * The top of the colour scale: the value 98 % of the values so far stay under, or the
   * largest magnitude where none is above zero.
   */
  get high(): number {
    // Reading the maximum first brings the quantile up to the newest frame.
    const max = this.max;
    const top = this.span ? 0 : (this.top.value ?? 0);
    if (top > 0) return top;
    return max > 0 ? max : Math.abs(this.min);
  }

  /** Whether a value so far is something other than zero and NaN. */
  get informative(): boolean {
    return this.measured?.informative ?? true;
  }

  /** The values of frame `frame`, adding them to the quantile. */
  private measure(frame: number): ArrayLike<number> {
    const values = this.values(frame);
    for (let i = 0; i < values.length; i++) {
      if (Number.isFinite(values[i])) this.top.add(values[i]);
    }
    return values;
  }
}

/** The line grades of a run, each made once and extending as its frames arrive. */
export class LineGrades {
  private readonly grades = new Map<LineGradeId, LineGrade>();

  constructor(run: Run) {
    for (const id of LINE_GRADES) {
      const values = GRADES[id].values(run);
      if (values) this.grades.set(id, new LineGrade(run, id, values));
    }
  }

  /** The grades the run logs what they need for so far, in `LINE_GRADES` order. */
  get offered(): LineGradeId[] {
    const loaded = this.grades.get("force")?.informative ?? false;
    return [...this.grades.keys()].filter((id) => loaded || !GRADES[id].loaded);
  }

  /** Grade `id`, where the run logs what it needs. */
  get(id: LineGradeId): LineGrade | undefined {
    return this.grades.get(id);
  }
}
