import { kitePath, partRow, type Part, type PartKind } from "./parts";
import { wingOriginSlots, type Run, type RunColumn } from "./run";
import { Series } from "./series";
import { canopyPositions, columnValues, pointIndexOf } from "./topology";
import type { NameList, NamePair } from "./generated/structure";
import { DEFAULT_SETTINGS } from "./settings";

const OPEN_PANELS = DEFAULT_SETTINGS.controls.open_panels;

/** What a quantity is, beside its values. */
export interface QuantityFields {
  /** Unique within a run: the column, then the element where the column has several. */
  id: string;
  /** The column, or derived quantity, this belongs to; the id where not given. */
  column?: string;
  label: string;
  unit: string;
  /** An angle held within one turn, -180 to 180°, so a jump of a turn in it is not a change. */
  periodic?: boolean;
  /** The part it belongs to, as `segment 1_seg_6`; absent for a quantity of the whole run. */
  of?: string;
}

/** One number per frame of a run, ready to plot, extending as the run grows. */
export class Quantity {
  readonly id: string;
  readonly column: string;
  readonly label: string;
  readonly unit: string;
  readonly periodic: boolean;
  readonly of?: string;
  /** The same in the unit the run logs it in, unconverted; itself where none is given. */
  readonly logged: Quantity;
  private readonly inPrefix = new Map<string, Quantity>();

  constructor(
    { id, column = id, label, unit, periodic = false, of }: QuantityFields,
    private readonly series: Series,
    logged?: Quantity,
  ) {
    this.id = id;
    this.column = column;
    this.label = label;
    this.unit = unit;
    this.periodic = periodic;
    this.of = of;
    this.logged = logged ?? this;
  }

  /** One value per frame so far, in `unit`; a view valid until the run grows. */
  get values(): Float64Array {
    return this.series.values;
  }

  /** The smallest and largest finite value so far, or undefined while there is none. */
  get range(): [number, number] | undefined {
    return this.series.range;
  }

  /** Whether a value so far is something other than zero and NaN. */
  get informative(): boolean {
    return this.series.informative;
  }

  /** This quantity in `prefix` of its unit, of which `size` make one. */
  prefixed(prefix: string, size: number): Quantity {
    let shown = this.inPrefix.get(prefix);
    if (!shown) {
      const { id, column, label, periodic, of } = this;
      const fields = { id, column, label, unit: `${prefix}${this.unit}`, periodic, of };
      shown = new Quantity(fields, this.series.map((value) => value / size), this.logged);
      this.inPrefix.set(prefix, shown);
    }
    return shown;
  }
}

interface ColumnSpec {
  /** The column's names across KiteUtils versions; the first is the quantity's id. */
  names: string[];
  label: string;
  unit: string;
  /** The unit KiteUtils logs it in, read where the column declares none; `unit` where absent. */
  logged?: string;
  /** Factor from `logged` to `unit`. */
  scale?: number;
  periodic?: boolean;
  /** Names of a vector's elements; an element is otherwise named by its number. */
  elements?: string[];
}

const DEGREES = 180 / Math.PI;
const XYZ = ["x", "y", "z"];

/** The angle `degrees` brought within one turn, into -180..180 [deg]. */
function withinTurn(degrees: number): number {
  return degrees - 360 * Math.round(degrees / 360);
}

function angle(label: string, names: string | string[], periodic = false): ColumnSpec {
  return { names: [names].flat(), label, unit: "deg", logged: "rad", scale: DEGREES, periodic };
}

function rate(label: string, name: string, elements?: string[]): ColumnSpec {
  return { names: [name], label, unit: "deg/s", logged: "rad/s", scale: DEGREES, elements };
}

function plain(label: string, name: string, unit: string, elements?: string[]): ColumnSpec {
  return { names: [name], label, unit, elements };
}

function share(label: string, name: string): ColumnSpec {
  return { names: [name], label, unit: "%", logged: "-", scale: 100 };
}

/** Each named plottable column: those of `sysstate.yaml`, and those SymbolicAWEModels adds. */
const COLUMNS: ColumnSpec[] = [
  plain("winch force", "winch_force", "N"),
  plain("apparent wind", "v_app", "m/s"),
  angle("AoA", ["AoA", "AoAs"]),
  angle("heading", ["heading", "headings"], true),
  angle("course", ["course", "courses"], true),
  plain("tether length", "l_tether", "m"),
  share("depower", "depower"),
  share("steering", "steering"),
  plain("reel-out speed", "v_reelout", "m/s"),
  angle("elevation", ["elevation", "elevations"]),
  angle("azimuth", ["azimuth", "azimuths"]),
  rate("azimuth rate", "azimuth_rate"),
  rate("heading rate", "heading_rate"),
  angle("bearing", "bearing", true),
  angle("side slip", "side_slip"),
  plain("kite speed", "vel_kite", "m/s", XYZ),
  plain("kite acceleration", "acc", "m/s²"),
  plain("wind at the kite", "v_wind_kite", "m/s", XYZ),
  plain("wind at the ground", "v_wind_gnd", "m/s", XYZ),
  plain("wind at 200 m", "v_wind_200m", "m/s", XYZ),
  rate("turn rate", "turn_rates", XYZ),
  plain("aero force KA x", "aero_force_KA_x", "N"),
  plain("aero force KA y", "aero_force_KA_y", "N"),
  plain("aero force KA z", "aero_force_KA_z", "N"),
  plain("aero moment KA x", "aero_moment_KA_x", "N·m"),
  plain("aero moment KA y", "aero_moment_KA_y", "N·m"),
  plain("aero moment KA z", "aero_moment_KA_z", "N·m"),
  angle("twist", "twist_angles"),
  angle("flap", "flap_angle"),
  plain("pulley length", "pulley_len", "m"),
  plain("pulley speed", "pulley_vel", "m/s"),
  plain("winch torque setting", "set_torque", "N·m"),
  plain("winch speed setting", "set_speed", "m/s"),
  plain("winch force setting", "set_force", "N"),
  share("steering setting", "set_steering"),
  share("steering at the KCU", "kcu_steering"),
  plain("CL logged", "CL2", "-"),
  plain("CD logged", "CD2", "-"),
  angle("alpha3", "alpha3"),
  angle("alpha4", "alpha4"),
  plain("mechanical energy", "e_mech", "Wh"),
  plain("mechanical power", "mechanical_power", "W"),
  plain("height", "height", "m"),
  plain("flight phase", "flight_phase", "-"),
];

/** The entry of `COLUMNS` whose first name is `name`. */
function specOf(name: string): ColumnSpec {
  return COLUMNS.find(({ names }) => names[0] === name)!;
}

/** Columns read for the structure or the attitude rather than plotted as logged. */
const STRUCTURE_COLUMNS = new Set(["time", "spring_force", "Qw", "Qx", "Qy", "Qz"]);

/** Units shown with a k or M prefix once a quantity reaches a thousand or a million of them. */
const PREFIXED_UNITS = new Set(["N", "W", "Wh", "N·m"]);

const PREFIXES = [
  { prefix: "M", size: 1e6 },
  { prefix: "k", size: 1e3 },
];

/** Air density the aero coefficients are referred to [kg/m³], ISA at sea level. */
const AIR_DENSITY = 1.225;

/** The longest arrow of a force in a run, as a share of the kite's span. */
export const LONGEST_ARROW_SHARE = 0.5;

/** The columns of a force held per slot of a frame, each drawn as arrows. */
const ARROW_COLUMNS = [
  { key: "aero", column: "aero_force", label: "aero force arrows" },
  { key: "drag", column: "drag_force", label: "drag force arrows" },
] as const;

/** A force on each slot of each frame, drawn as arrows from the slot's position. */
export class ForceArrows {
  /** The largest magnitude of the force in each frame [N]. */
  private readonly strongest: Series;

  constructor(
    run: Run,
    readonly key: (typeof ARROW_COLUMNS)[number]["key"],
    readonly label: string,
    /** The force's x, y and z columns [N], one value per slot. */
    private readonly force: RunColumn[],
  ) {
    this.strongest = new Series(run, (frame) => this.strongestOf(frame));
  }

  /** The force's x, y and z at `frame` [N], which may lie between two, one value per slot. */
  forceAt(frame: number): ArrayLike<number>[] {
    return this.force.map((axis) => axis.row(frame));
  }

  /** The largest magnitude of the force so far [N]. */
  get largest(): number {
    return this.strongest.range?.[1] ?? 0;
  }

  /** The largest magnitude of the force in frame `frame` [N]. */
  private strongestOf(frame: number): number {
    const [x, y, z] = this.forceAt(frame);
    let most = 0;
    for (let slot = 0; slot < x.length; slot++) {
      most = Math.max(most, Math.hypot(x[slot], y[slot], z[slot]));
    }
    return most;
  }
}

/** The `spring_force` column of `run`, where it holds one force per segment. */
export function springColumn(run: Run): RunColumn | undefined {
  const spring = run.column("spring_force");
  return spring?.list && spring.width === run.topology.segments.data.length ? spring : undefined;
}

/** The forces of `run` that can be drawn as arrows: those whose columns fit its slots. */
export function runForces(run: Run): ForceArrows[] {
  const slots = run.column("X")?.width;
  return ARROW_COLUMNS.flatMap(({ key, column, label }) => {
    const axes = XYZ.map((axis) => run.column(`${column}_${axis}`));
    const fits = axes.every((axis) => axis?.list && axis.width === slots);
    return fits ? [new ForceArrows(run, key, label, axes as RunColumn[])] : [];
  });
}

/** The quantity's label, preceded by the part it belongs to. */
export function quantityLabel({ label, of }: Quantity): string {
  return of ? `${of} ${label}` : label;
}

/**
 * What shows a quantity on the axis `quantities` share: one in the first one's unit in a
 * thousand or a million of it where their largest magnitude so far reaches that, for a unit
 * of force, power, energy or torque.
 */
export function displayUnit(quantities: Quantity[]): (quantity: Quantity) => Quantity {
  const asIs = (quantity: Quantity) => quantity;
  const unit = quantities[0]?.unit;
  if (!PREFIXED_UNITS.has(unit)) return asIs;
  const alike = quantities.filter((quantity) => quantity.unit === unit);
  const peak = Math.max(0, ...alike.flatMap(({ range }) => range?.map(Math.abs) ?? []));
  const step = PREFIXES.find(({ size }) => peak >= size);
  if (!step) return asIs;
  return (quantity) =>
    quantity.unit === unit ? quantity.prefixed(step.prefix, step.size) : quantity;
}

/** `quantities`, drawn on one axis, each as `displayUnit` shows it. */
export function inDisplayUnits(quantities: Quantity[]): Quantity[] {
  return quantities.map(displayUnit(quantities));
}

/**
 * The factor from values in `declared` to `spec.unit`: none where they are in it already,
 * `spec.scale` where they are in KiteUtils' unit or declare none, undefined for any other.
 */
function unitScale(declared: string | undefined, spec: ColumnSpec): number | undefined {
  if (declared === spec.unit) return 1;
  if (declared === undefined || declared === (spec.logged ?? spec.unit)) return spec.scale ?? 1;
  return undefined;
}

/** The column `spec` names, by the first of its names `run` logs. */
function specColumn(run: Run, { names }: ColumnSpec): RunColumn | undefined {
  const name = names.find((candidate) => run.column(candidate));
  return name === undefined ? undefined : run.column(name);
}

/**
 * The elements of the column `spec` names, each a series in the spec's unit; none where
 * `run` lacks the column or logs it in a unit that cannot be read.
 */
function specSeries(run: Run, spec: ColumnSpec): Series[] {
  const column = specColumn(run, spec);
  const scale = column && unitScale(column.unit, spec);
  if (!column || scale === undefined) return [];
  const convert = spec.periodic
    ? (value: number) => withinTurn(value * scale)
    : (value: number) => value * scale;
  return Array.from(
    { length: column.width },
    (_, element) => new Series(run, (frame) => convert(column.at(frame, element))),
  );
}

function fromColumn(run: Run, spec: ColumnSpec): Quantity[] {
  const column = specColumn(run, spec);
  const elements = specSeries(run, spec);
  if (column && column.width > 0 && elements.length === 0) {
    const { name, unit } = column;
    console.warn(`SymAWEViewer leaves out column ${name}, whose unit ${unit} it cannot read`);
  }
  return elements.map((series, element) => {
    const suffix = elements.length > 1 ? (spec.elements?.[element] ?? `${element + 1}`) : "";
    const fields = {
      id: suffix ? `${spec.names[0]}/${suffix}` : spec.names[0],
      column: spec.names[0],
      label: suffix ? `${spec.label} ${suffix}` : spec.label,
      unit: spec.unit,
      periodic: spec.periodic,
    };
    const unit = column!.unit ?? spec.logged ?? spec.unit;
    const values = new Series(run, (frame) => column!.at(frame, element));
    return new Quantity(fields, series, new Quantity({ ...fields, unit }, values));
  });
}

/**
 * Every column `COLUMNS` does not name and the structure does not use, such as the generic
 * `var_NN`: under the name and unit its column metadata gives, else its own name, unitless.
 * A list with a value per position slot belongs to the points, not here.
 */
function loggedColumns(run: Run): Quantity[] {
  const named = new Set([...STRUCTURE_COLUMNS, ...COLUMNS.flatMap(({ names }) => names)]);
  const slots = run.column("X")?.width;
  return run.columnNames
    .map((name) => run.column(name)!)
    .filter(({ name, list, width }) => !named.has(name) && !(list && width === slots))
    .flatMap(({ name, label, unit = "-" }) => fromColumn(run, { names: [name], label, unit }));
}

/**
 * Roll, pitch and yaw [rad] of a kite whose KA orientation is the quaternion
 * `w, x, y, z`: as KiteUtils' `euler_KS`, measured against NED with z-y-x angles.
 */
export function kiteAttitude(w: number, x: number, y: number, z: number) {
  return {
    roll: Math.atan2(-2 * (y * z + w * x), 1 - 2 * (x * x + y * y)),
    pitch: Math.asin(Math.max(-1, Math.min(1, -2 * (x * z - w * y)))),
    yaw: Math.atan2(-(1 - 2 * (y * y + z * z)), -2 * (x * y + w * z)),
  };
}

/** An orientation as the quaternion `w, x, y, z`. */
export type Quaternion = readonly [number, number, number, number];

/** A reader of the quaternion per frame of orientation slot `slot`, if the log holds one. */
export function quaternionAt(run: Run, slot = 0): ((frame: number) => Quaternion) | undefined {
  const [w, x, y, z] = ["Qw", "Qx", "Qy", "Qz"].map((name) => run.column(name));
  if (!w || !x || !y || !z || w.width <= slot) return undefined;
  return (frame) => [w.at(frame, slot), x.at(frame, slot), y.at(frame, slot), z.at(frame, slot)];
}

const ANGLES = ["roll", "pitch", "yaw"] as const;

/** Roll, pitch and yaw [deg] of orientation slot `slot` in every frame, if the log holds it. */
function attitudes(run: Run, slot: number) {
  const quaternion = quaternionAt(run, slot);
  if (!quaternion) return undefined;
  const angles = new Series(run, (frame) => {
    const attitude = kiteAttitude(...quaternion(frame));
    return ANGLES.map((angle) => attitude[angle] * DEGREES);
  }, ANGLES.length);
  return ANGLES.map((_, i) => angles.component(i));
}

/** Roll, pitch and yaw of the first wing, each periodic but pitch. */
function attitudeQuantities(run: Run): Quantity[] {
  const angles = attitudes(run, 0);
  if (!angles) return [];
  return ANGLES.map(
    (angle, i) =>
      new Quantity(
        { id: angle, label: angle, unit: "deg", periodic: angle !== "pitch" },
        angles[i],
      ),
  );
}

/**
 * The kite's speed, the length of `vel_kite`, and, where the run logs none, its height,
 * that of its mean point.
 */
function flightQuantities(run: Run): Quantity[] {
  const quantities: Quantity[] = [];
  const velocity = run.column("vel_kite");
  if (velocity?.list && velocity.width >= 3) {
    const speed = new Series(run, (frame) => Math.hypot(...velocity.row(frame).subarray(0, 3)));
    quantities.push(new Quantity({ id: "kite_speed", label: "kite speed", unit: "m/s" }, speed));
  }
  const path = run.column("height") ? undefined : kitePath(run);
  if (path) {
    quantities.push(new Quantity({ id: "height", label: "height", unit: "m" }, path.component(2)));
  }
  return quantities;
}

/** Twice the area vector of the triangle at offset `i` of flat `corners`. */
function triangleNormal(corners: Float32Array, i: number): number[] {
  const edge = (corner: number) =>
    [0, 1, 2].map((axis) => corners[i + corner * 3 + axis] - corners[i + axis]);
  const [ax, ay, az] = edge(1);
  const [bx, by, bz] = edge(2);
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/** Canopy area in the first frame, projected along the kite's KA z axis [m²]; 0 without one. */
function projectedCanopyArea(run: Run): number {
  const corners = canopyPositions(run, run.frames[0]);
  const quaternion = quaternionAt(run);
  if (corners.length === 0 || !quaternion) return 0;
  const [w, x, y, z] = quaternion(0);
  const up = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  let area = 0;
  for (let i = 0; i < corners.length; i += 9) {
    const normal = triangleNormal(corners, i);
    area += Math.abs(normal[0] * up[0] + normal[1] * up[1] + normal[2] * up[2]) / 2;
  }
  return area;
}

/** The sum of `row`. */
function sum(row: ArrayLike<number>): number {
  let total = 0;
  for (let i = 0; i < row.length; i++) total += row[i];
  return total;
}

/** Lift and drag against the apparent wind, L/D, and CL and CD where a canopy gives an area. */
function aeroQuantities(run: Run): Quantity[] {
  const forces = XYZ.map((axis) => run.column(`aero_force_${axis}`));
  const wind = run.column("v_wind_kite");
  const velocity = run.column("vel_kite");
  if (forces.includes(undefined) || !wind || !velocity) return [];
  const [fx, fy, fz] = forces as RunColumn[];

  // Lift, drag and dynamic pressure, in that order, per frame.
  const aero = new Series(run, (frame) => {
    const apparent = [0, 1, 2].map((axis) => wind.at(frame, axis) - velocity.at(frame, axis));
    const speed = Math.hypot(...apparent);
    const force = [fx, fy, fz].map((axis) => sum(axis.row(frame)));
    const drag = (force[0] * apparent[0] + force[1] * apparent[1] + force[2] * apparent[2]) / speed;
    const lift = Math.sqrt(Math.max(0, force[0] ** 2 + force[1] ** 2 + force[2] ** 2 - drag ** 2));
    return [lift, drag, 0.5 * AIR_DENSITY * speed * speed];
  }, 3);
  const [lift, drag] = [aero.component(0), aero.component(1)];
  const ratio = new Series(run, (frame) => lift.at(frame) / drag.at(frame));
  const quantities = [
    new Quantity({ id: "lift", label: "lift", unit: "N" }, lift),
    new Quantity({ id: "drag", label: "drag", unit: "N" }, drag),
    new Quantity({ id: "lift_over_drag", label: "L/D", unit: "-" }, ratio),
  ];
  const area = projectedCanopyArea(run);
  if (area === 0) return quantities;
  const coefficient = (force: Series) =>
    new Series(run, (frame) => force.at(frame) / (aero.at(frame, 2) * area));
  return [
    ...quantities,
    new Quantity({ id: "CL", label: "CL (estimate)", unit: "-" }, coefficient(lift)),
    new Quantity({ id: "CD", label: "CD (estimate)", unit: "-" }, coefficient(drag)),
  ];
}

/** One complete pumping cycle: a reel-out phase and the reel-in phase after it. */
export interface PumpingCycle {
  /** The frame its reel-out starts at. */
  start: number;
  /** The frame the next reel-out starts at, where this cycle ends. */
  end: number;
  /** Mechanical power at the winches averaged over the cycle's time [W]. */
  power: number;
}

/** Mechanical power at the winches and the pumping cycles it makes. */
export interface PumpingPower {
  /** Winch force times reel-out speed, summed over the winches, per frame [W]. */
  power: Float64Array;
  /** Each complete cycle, in order; the first winch's reel-out speed sets the phases. */
  cycles: PumpingCycle[];
}

/** Reel-out speed [m/s] a winch must pass, either way, before its phase counts as changed. */
const REEL_BAND = 0.2;

/** Shortest phase [s]; a briefer one counts as part of the phase around it. */
const MIN_PHASE = 1;

/** A stretch of frames from `start` on reeling one way. */
interface Phase {
  start: number;
  reelingOut: boolean;
}

/**
 * The phases of `speed` over `times`: the speed reels out once it passes `REEL_BAND` and in
 * once it passes `-REEL_BAND`, and a phase shorter than `MIN_PHASE` counts as part of the
 * phase around it.
 */
function reelPhases(times: Float64Array, speed: Float64Array): Phase[] {
  const crossings: Phase[] = [];
  speed.forEach((value, frame) => {
    const reelingOut = value > 0;
    if (Math.abs(value) > REEL_BAND && crossings.at(-1)?.reelingOut !== reelingOut) {
      crossings.push({ start: frame, reelingOut });
    }
  });
  const phases: Phase[] = [];
  crossings.forEach((phase, i) => {
    const end = times[crossings[i + 1]?.start ?? times.length - 1];
    if (end - times[phase.start] < MIN_PHASE) return;
    if (phases.at(-1)?.reelingOut !== phase.reelingOut) phases.push(phase);
  });
  return phases;
}

/**
 * The complete cycles of `speed` over `times`, each from the start of a reel-out phase after
 * a reel-in phase to the next, phases as `REEL_BAND` and `MIN_PHASE` set them, a start being
 * the frame the speed last turned positive; `power` averaged over each by the trapezoidal
 * rule.
 */
export function pumpingCycles(
  times: Float64Array,
  speed: Float64Array,
  power: Float64Array,
): PumpingCycle[] {
  const starts = reelPhases(times, speed).flatMap(({ start, reelingOut }, i) => {
    if (!reelingOut || i === 0) return [];
    let frame = start;
    while (frame > 0 && speed[frame - 1] > 0) frame--;
    return [frame];
  });
  return starts.slice(1).map((end, i) => {
    const start = starts[i];
    let energy = 0;
    for (let frame = start; frame < end; frame++) {
      energy += ((power[frame] + power[frame + 1]) / 2) * (times[frame + 1] - times[frame]);
    }
    return { start, end, power: energy / (times[end] - times[start]) };
  });
}

/**
 * Winch force times reel-out speed, summed over `run`'s winches, in every frame [W], and the
 * first winch's reel-out speed [m/s]; undefined where it logs no force and speed per winch.
 */
function winchPower(run: Run): { power: Series; speed: Series } | undefined {
  const force = specSeries(run, specOf("winch_force"));
  const speed = specSeries(run, specOf("v_reelout"));
  if (force.length === 0 || force.length !== speed.length) return undefined;
  const power = new Series(run, (frame) =>
    force.reduce((total, winch, i) => total + winch.at(frame) * speed[i].at(frame), 0),
  );
  return { power, speed: speed[0] };
}

/**
 * The mechanical power at `run`'s winches over the frames so far and the pumping cycles it
 * makes, where it logs a winch force and a reel-out speed per winch; else undefined.
 */
export function pumpingPower(run: Run): PumpingPower | undefined {
  const winches = winchPower(run);
  if (!winches) return undefined;
  const power = winches.power.values;
  return { power, cycles: pumpingCycles(runTimes(run).values, winches.speed.values, power) };
}

/**
 * Pumping power, and once the run is whole each complete cycle's average power over its
 * frames, NaN elsewhere.
 */
function powerQuantities(run: Run): Quantity[] {
  const winches = winchPower(run);
  if (!winches) return [];
  const power = new Quantity({ id: "power", label: "pumping power", unit: "W" }, winches.power);
  const average = new Float64Array(run.length).fill(NaN);
  const cycles = run.complete ? pumpingPower(run)!.cycles : [];
  for (const cycle of cycles) average.fill(cycle.power, cycle.start, cycle.end);
  const label = "cycle average power";
  const series = new Series(run, (frame) => average[frame] ?? NaN);
  return [power, new Quantity({ id: "cycle_power", label, unit: "W" }, series)];
}

/**
 * Everything of `run` that can be plotted over time, in degrees where it is an angle,
 * whether or not it holds anything yet.
 */
export function candidateQuantities(run: Run): Quantity[] {
  return [
    ...COLUMNS.flatMap((spec) => fromColumn(run, spec)),
    ...flightQuantities(run),
    ...attitudeQuantities(run),
    ...aeroQuantities(run),
    ...powerQuantities(run),
    ...loggedColumns(run),
  ];
}

/**
 * Those of `quantities` worth a panel so far: the columns of `openPanels`, those a run
 * opens on, and any other holding a value besides zero and NaN.
 */
export function informativeQuantities(
  quantities: Quantity[],
  openPanels: string[][] = OPEN_PANELS,
): Quantity[] {
  const kept = new Set(openPanels.flat());
  for (const { column, informative } of quantities) if (informative) kept.add(column);
  return quantities.filter(({ column }) => kept.has(column));
}

/** Everything of `run` worth a panel so far, as `informativeQuantities` chooses. */
export function runQuantities(run: Run, openPanels: string[][] = OPEN_PANELS): Quantity[] {
  return informativeQuantities(candidateQuantities(run), openPanels);
}

/** Metres per newton making the longest of `arrows` a fixed share of the kite's `span` [m]; 0 without a force. */
export function arrowScale({ largest }: ForceArrows, span: number): number {
  return largest > 0 ? (span * LONGEST_ARROW_SHARE) / largest : 0;
}

/**
 * Flat `[x, y, z, ...]` start and end of an arrow per slot holding a force at `frame`, which
 * may lie between two, `scale` metres long per newton, in the simulation frame.
 */
export function arrowEnds(
  run: Run,
  arrows: ForceArrows,
  frame: number,
  scale: number,
): Float32Array {
  const [fx, fy, fz] = arrows.forceAt(frame);
  const [x, y, z] = ["X", "Y", "Z"].map((name) => run.column(name)!.row(frame));
  const ends: number[] = [];
  for (let slot = 0; slot < x.length; slot++) {
    if (!(Math.hypot(fx[slot], fy[slot], fz[slot]) > 0)) continue;
    ends.push(x[slot], y[slot], z[slot]);
    ends.push(x[slot] + fx[slot] * scale, y[slot] + fy[slot] * scale, z[slot] + fz[slot] * scale);
  }
  return Float32Array.from(ends);
}

/**
 * The panels a run opens on, each a list of the ids of `quantities` of one list of columns
 * of `openPanels`, sharing an axis.
 */
export function defaultPanels(
  quantities: Quantity[],
  openPanels: string[][] = OPEN_PANELS,
): string[][] {
  return distinctPanels(
    openPanels.map((columns) =>
      quantities.filter(({ column }) => columns.includes(column)).map(({ id }) => id),
    ),
  );
}

/** `panels`, each once, without the empty ones. */
export function distinctPanels(panels: string[][]): string[][] {
  const byIds = new Map(panels.map((panel) => [panel.join(), panel]));
  return [...byIds.values()].filter((panel) => panel.length > 0);
}

/** The time of each frame [s], or the frame numbers for a run with no `time` column. */
export function runTimes(run: Run): Series {
  const time = run.column("time");
  return new Series(run, (frame) => (time ? time.at(frame) : frame));
}

/** The frame whose time is nearest `time`, in ascending `times`, the last of those sharing it. */
export function nearestFrame(times: Float64Array, time: number): number {
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle;
    else high = middle;
  }
  let nearest = time - times[low] <= times[high] - time ? low : high;
  while (times[nearest + 1] === times[nearest]) nearest++;
  return nearest;
}

/**
 * The frame at `time` [s] in ascending `times`, held within them: 12.4 for a time 40 % of the
 * way from frame 12 to frame 13, and the last of those sharing it.
 */
export function betweenFrames(times: Float64Array, time: number): number {
  const nearest = nearestFrame(times, time);
  const before = times[nearest] > time ? nearest - 1 : nearest;
  if (before < 0 || before === times.length - 1) return nearest;
  return before + (time - times[before]) / (times[before + 1] - times[before]);
}

/** The time at `frame` in `times` [s], which may lie between two. */
export function timeAt(times: Float64Array, frame: number): number {
  const [before, after] = [times[Math.floor(frame)], times[Math.ceil(frame)]];
  return before + (frame % 1) * (after - before);
}

/** Slot `slot` of column `name` in every frame, or undefined where its rows are shorter. */
function slotSeries(run: Run, name: string, slot: number): Series | undefined {
  const column = run.column(name);
  if (!column || column.width <= slot) return undefined;
  return new Series(run, (frame) => column.at(frame, slot));
}

type Make = (
  key: string,
  label: string,
  unit: string,
  series: Series,
  periodic?: boolean,
  logged?: Quantity,
) => Quantity;

/** The column every quantity of `part` belongs to. */
function partColumn(part: Part): string {
  return `${part.kind}:${part.name}`;
}

/** A maker of the quantities of `part`, each with an id unique to the part. */
function quantityMaker(part: Part): Make {
  const of = `${part.kind} ${part.name}`;
  const column = partColumn(part);
  return (key, label, unit, series, periodic = false, logged) =>
    new Quantity({ id: `${column}/${key}`, column, label, unit, periodic, of }, series, logged);
}

/** Position and, where the log holds it, velocity and speed of frame slot `slot`. */
function motion(run: Run, slot: number, make: Make): Quantity[] {
  const position = ["X", "Y", "Z"].map((name) => slotSeries(run, name, slot));
  const velocity = ["VX", "VY", "VZ"].map((name) => slotSeries(run, name, slot));
  const quantities = XYZ.flatMap((axis, i) =>
    position[i] ? [make(axis, `position ${axis}`, "m", position[i])] : [],
  );
  if (velocity.includes(undefined)) return quantities;
  const [vx, vy, vz] = velocity as Series[];
  const speed = new Series(run, (frame) => Math.hypot(vx.at(frame), vy.at(frame), vz.at(frame)));
  return [
    ...quantities,
    ...XYZ.map((axis, i) => make(`v${axis}`, `velocity ${axis}`, "m/s", velocity[i]!)),
    make("speed", "speed", "m/s", speed),
  ];
}

/** The drag on frame slot `slot` in every frame [N]: `point_drag`, else `drag_force_*`'s length. */
function slotDrag(run: Run, slot: number): Series | undefined {
  const logged = slotSeries(run, "point_drag", slot);
  if (logged) return logged;
  const [x, y, z] = XYZ.map((axis) => slotSeries(run, `drag_force_${axis}`, slot));
  if (!x || !y || !z) return undefined;
  return new Series(run, (frame) => Math.hypot(x.at(frame), y.at(frame), z.at(frame)));
}

function pointQuantities(run: Run, row: number, make: Make): Quantity[] {
  const drag = slotDrag(run, row);
  return [...motion(run, row, make), ...(drag ? [make("drag", "drag", "N", drag)] : [])];
}

/** The length of segment `row` in frame `frame` [m]. */
export function segmentLengthAt(run: Run, row: number): (frame: number) => number {
  const [a, b] = columnValues<NamePair>(run.topology.segments, "points")[row].map((name) =>
    pointIndexOf(run, name, "segment"),
  );
  return (frame) => {
    const { x, y, z } = run.frames[frame];
    return Math.hypot(x[b] - x[a], y[b] - y[a], z[b] - z[a]);
  };
}

/** The spring force of segment `row` in every frame [N], where `spring_force` indexes segments. */
function segmentForce(run: Run, row: number): Series | undefined {
  return springColumn(run) && slotSeries(run, "spring_force", row);
}

/** The rows of the tethers of `run`, each listing the rows of its segments. */
function tetherMembers(run: Run): number[][] {
  const { tethers, segments } = run.topology;
  const names = columnValues<string>(segments, "name");
  return columnValues<NameList>(tethers, "segments").map((members) =>
    members.map((name) => names.indexOf(name)),
  );
}

/**
 * The unstretched length of segment `row` in frame `frame` [m]: an even share of the length
 * the winch reeling its tether has out, where that is logged and not zero, else its
 * `rest_length`.
 */
export function segmentRestLengthAt(run: Run, row: number): (frame: number) => number {
  const rest = columnValues<number>(run.topology.segments, "rest_length")[row];
  const winch = reelingWinch(run, row);
  const reeled = specSeries(run, specOf("l_tether"))[winch];
  if (!reeled) return () => rest;
  const shared = tetherMembers(run).find((members) => members.includes(row))!.length;
  return (frame) => (reeled.at(frame) === 0 ? rest : reeled.at(frame) / shared);
}

/** The row of the winch reeling the tether that holds segment `row`, -1 for none. */
function reelingWinch(run: Run, row: number): number {
  const { tethers, winches } = run.topology;
  const tether = tetherMembers(run).findIndex((members) => members.includes(row));
  const name = columnValues<string>(tethers, "name")[tether];
  return columnValues<NameList>(winches, "tethers").findIndex((reeled) => reeled.includes(name));
}

/** The strain [-] of a line `length` long that is `rest` long unstretched, both [m]. */
export function strain(length: number, rest: number): number {
  return (length - rest) / rest;
}

/** Length, rest length, stretch and strain from `length` and `rest` [m], with any force. */
function stretch(
  run: Run,
  make: Make,
  length: Series,
  rest: (frame: number) => number,
  force?: Series,
) {
  const restLength = new Series(run, rest);
  const stretched = new Series(run, (frame) => length.at(frame) - restLength.at(frame));
  const ratio = new Series(run, (frame) => strain(length.at(frame), restLength.at(frame)));
  return [
    ...(force ? [make("force", "force", "N", force)] : []),
    make("length", "length", "m", length),
    make("rest_length", "rest length", "m", restLength),
    make("stretch", "stretch", "mm", stretched.map((value) => value * 1000)),
    make(
      "strain",
      "strain",
      "%",
      ratio.map((value) => 100 * value),
      false,
      make("strain", "strain", "-", ratio),
    ),
  ];
}

/** The columns of the winch reeling a segment's tether that the segment shows. */
const REELED_COLUMNS = ["l_tether", "winch_force", "v_reelout"];

function segmentQuantities(run: Run, row: number, make: Make): Quantity[] {
  const length = new Series(run, segmentLengthAt(run, row));
  const own = stretch(run, make, length, segmentRestLengthAt(run, row), segmentForce(run, row));
  const winch = reelingWinch(run, row);
  return winch < 0 ? own : [...own, ...winchColumns(run, winch, make, REELED_COLUMNS)];
}

function wingQuantities(run: Run, row: number, make: Make): Quantity[] {
  const slot = wingOriginSlots(run)[row];
  const angles = attitudes(run, row);
  if (slot === undefined || !angles) return [];
  return [
    ...motion(run, slot, make),
    ...ANGLES.map((angle, i) => make(angle, angle, "deg", angles[i], angle !== "pitch")),
  ];
}

/** The columns holding one value per winch, by their first name in `COLUMNS`. */
const WINCH_COLUMNS = [
  "l_tether",
  "v_reelout",
  "winch_force",
  "set_force",
  "set_speed",
  "set_torque",
];

function winchColumns(run: Run, row: number, make: Make, names: string[]): Quantity[] {
  return names.flatMap((name) => {
    const spec = specOf(name);
    const series = specSeries(run, spec)[row];
    return series ? [make(name, spec.label, spec.unit, series)] : [];
  });
}

function winchQuantities(run: Run, row: number, make: Make): Quantity[] {
  const quantities = winchColumns(run, row, make, WINCH_COLUMNS);
  const force = specSeries(run, specOf("winch_force"))[row];
  const speed = specSeries(run, specOf("v_reelout"))[row];
  if (!force || !speed) return quantities;
  const power = new Series(run, (frame) => force.at(frame) * speed.at(frame));
  return [...quantities, make("power", "power", "W", power)];
}

function tetherQuantities(run: Run, row: number, make: Make): Quantity[] {
  const { tethers, segments } = run.topology;
  const members = tetherMembers(run)[row];
  const lengths = members.map((member) => segmentLengthAt(run, member));
  const rests = members.map((member) => segmentRestLengthAt(run, member));
  const total = (parts: ((frame: number) => number)[]) => (frame: number) =>
    parts.reduce((sum, at) => sum + at(frame), 0);
  const length = new Series(run, total(lengths));
  const quantities = stretch(run, make, length, total(rests));
  const ends = columnValues<NamePair>(segments, "points");
  for (const end of ["start_point", "end_point"]) {
    const point = columnValues<string>(tethers, end)[row];
    const member = members.find((segment) => ends[segment].includes(point));
    const force = member === undefined ? undefined : segmentForce(run, member);
    if (force) quantities.push(make(`force_${end}`, `force at point ${point}`, "N", force));
  }
  return quantities;
}

const PART_QUANTITIES: Record<PartKind, (run: Run, row: number, make: Make) => Quantity[]> = {
  point: pointQuantities,
  segment: segmentQuantities,
  wing: wingQuantities,
  winch: winchQuantities,
  tether: tetherQuantities,
};

/** The keys of the quantities picking a part of each kind plots. */
const PART_PLOTS: Record<PartKind, string[]> = {
  point: ["z", "drag"],
  segment: ["force", "stretch"],
  wing: ["z"],
  winch: ["winch_force", "v_reelout"],
  tether: ["force_start_point", "stretch"],
};

/** The panels picking `part` opens, one per quantity it plots among its `quantities`. */
export function partPanels(part: Part, quantities: Quantity[]): string[][] {
  const ids = new Set(quantities.map(({ id }) => id));
  return PART_PLOTS[part.kind]
    .map((key) => `${partColumn(part)}/${key}`)
    .filter((id) => ids.has(id))
    .map((id) => [id]);
}

/**
 * The state of `part` in every frame: position, velocity and drag of a point; force,
 * length, rest length, stretch and strain of a segment or a tether, with the state of the
 * winch reeling a segment's tether; position, velocity and attitude of a wing; and the
 * logged state and power of a winch. Empty for a part `run` does not hold.
 */
export function partQuantities(run: Run, part: Part): Quantity[] {
  const row = partRow(run, part);
  return row < 0 ? [] : PART_QUANTITIES[part.kind](run, row, quantityMaker(part));
}

/** The quantity with `id`, of the whole run among `quantities` or of a part of `run`. */
export function findQuantity(
  run: Run,
  quantities: Quantity[],
  id: string,
): Quantity | undefined {
  const own = quantities.find((quantity) => quantity.id === id);
  const [, kind, name] = /^(\w+):(.+)\/[^/]+$/.exec(id) ?? [];
  if (own || !Object.hasOwn(PART_QUANTITIES, kind ?? "")) return own;
  return partQuantities(run, { kind: kind as PartKind, name }).find((part) => part.id === id);
}

/** A CSV field, quoted where it holds a comma, a quote or a line break. */
function csvField(text: string): string {
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * `quantities` as CSV, one row per frame: a first column of `times` headed `timeHeader`,
 * then a column per quantity in its logged unit, headed by its label and that unit. A value
 * that is not finite is empty.
 */
export function quantitiesCsv(
  times: Float64Array,
  timeHeader: string,
  quantities: Quantity[],
): string {
  const saved = quantities.map(({ logged }) => logged);
  const header = [timeHeader, ...saved.map((each) => `${quantityLabel(each)} [${each.unit}]`)];
  const columns = saved.map(({ values }) => values);
  const rows = Array.from(times, (time, frame) =>
    [time, ...columns.map((values) => values[frame])]
      .map((value) => (Number.isFinite(value) ? String(value) : ""))
      .join(","),
  );
  return [header.map(csvField).join(","), ...rows].join("\n") + "\n";
}
