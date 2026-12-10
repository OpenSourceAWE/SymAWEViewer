import { DataType } from "apache-arrow";
import { kitePath, partRow, type Part, type PartKind } from "./parts";
import {
  canopyPositions,
  columnValues,
  pointIndexOf,
  wingOriginSlots,
  type Run,
} from "./topology";
import type { NameList, NamePair } from "./generated/structure";
import { DEFAULT_SETTINGS } from "./settings";

const OPEN_PANELS = DEFAULT_SETTINGS.controls.open_panels;

/** One number per frame of a run, ready to plot. */
export interface Quantity {
  /** Unique within a run: the column, then the element where the column has several. */
  id: string;
  /** The column, or derived quantity, this belongs to. */
  column: string;
  label: string;
  unit: string;
  /** One value per frame, in `unit`. */
  values: Float64Array;
  /** An angle held within one turn, -180 to 180°, so a jump of a turn in it is not a change. */
  periodic: boolean;
  /** The part it belongs to, as `segment 1_seg_6`; absent for a quantity of the whole run. */
  of?: string;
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

/** Each named plottable column: those of `sysstate.yaml`, and those SymbolicAWEModels adds. */
const COLUMNS: ColumnSpec[] = [
  plain("winch force", "winch_force", "N"),
  plain("apparent wind", "v_app", "m/s"),
  angle("AoA", ["AoA", "AoAs"]),
  angle("heading", ["heading", "headings"], true),
  angle("course", ["course", "courses"], true),
  plain("tether length", "l_tether", "m"),
  plain("depower", "depower", "-"),
  plain("steering", "steering", "-"),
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
  plain("steering setting", "set_steering", "-"),
  plain("steering at the KCU", "kcu_steering", "-"),
  plain("CL logged", "CL2", "-"),
  plain("CD logged", "CD2", "-"),
  angle("alpha3", "alpha3"),
  angle("alpha4", "alpha4"),
  plain("mechanical energy", "e_mech", "Wh"),
  plain("mechanical power", "mechanical_power", "W"),
  plain("height", "height", "m"),
  plain("flight phase", "flight_phase", "-"),
];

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

/** The share of a run's spring forces the colour scale spans; the largest rest saturate. */
const SPRING_SCALE_SHARE = 0.999;

/** The longest force arrow of a run, as a share of the kite's span. */
const LONGEST_ARROW_SHARE = 0.5;

/** The columns of a force held per slot of a frame, each drawn as arrows. */
const ARROW_COLUMNS = [
  { key: "aero", column: "aero_force", label: "aero force arrows" },
  { key: "drag", column: "drag_force", label: "drag force arrows" },
] as const;

/** Each frame's force on every segment. */
export interface SpringForces {
  /** One row per frame, one force per segment [N], tension positive. */
  rows: ArrayLike<number>[];
  /** The most compressive force of the run [N]. */
  min: number;
  /** The most tensile force of the run [N]. */
  max: number;
  /** The force either side of zero at which the colour scale saturates [N]. */
  limit: number;
}

/** A force of each slot of each frame, drawn as arrows from the slot's position. */
export interface ForceArrows {
  key: (typeof ARROW_COLUMNS)[number]["key"];
  label: string;
  /** The force's x, y and z rows, one row per frame, one value per slot [N]. */
  force: ArrayLike<number>[][];
  /** The X, Y and Z rows the force's slots are positioned by [m]. */
  positions: ArrayLike<number>[][];
  /** The largest magnitude of the force over the run [N]. */
  largest: number;
}

/** The forces of a run that can be drawn on its structure. */
export interface RunForces {
  spring?: SpringForces;
  arrows: ForceArrows[];
}

/** The quantity's label, preceded by the part it belongs to. */
export function quantityLabel({ label, of }: Quantity): string {
  return of ? `${of} ${label}` : label;
}

/**
 * `quantities`, drawn on one axis, in a thousand or a million of their unit where their
 * largest magnitude reaches that, for a unit of force, power, energy or torque.
 */
export function inDisplayUnits(quantities: Quantity[]): Quantity[] {
  const unit = quantities[0]?.unit;
  if (!PREFIXED_UNITS.has(unit)) return quantities;
  let peak = 0;
  for (const { values } of quantities) {
    for (const value of values) {
      if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value));
    }
  }
  const step = PREFIXES.find(({ size }) => peak >= size);
  if (!step) return quantities;
  return quantities.map((quantity) => ({
    ...quantity,
    unit: `${step.prefix}${quantity.unit}`,
    values: quantity.values.map((value) => value / step.size),
  }));
}

/** Each row of list column `name` as an array, or undefined without the column. */
function listRows(run: Run, name: string): ArrayLike<number>[] | undefined {
  const column = run.table.getChild(name);
  if (!column || !DataType.isList(column.type)) return undefined;
  return Array.from({ length: run.table.numRows }, (_, frame) => column.get(frame).toArray());
}

/** The rows of each of `names`, or undefined where one is missing. */
function vectorRows(run: Run, names: string[]): ArrayLike<number>[][] | undefined {
  const rows = names.map((name) => listRows(run, name));
  return rows.includes(undefined) ? undefined : (rows as ArrayLike<number>[][]);
}

/** The x, y and z rows of the per-slot force `column`, or undefined where one is missing. */
function forceRows(run: Run, column: string): ArrayLike<number>[][] | undefined {
  return vectorRows(run, XYZ.map((axis) => `${column}_${axis}`));
}

/** The series column `name` holds: one for a scalar, one per element for a list. */
function columnSeries(run: Run, name: string): Float64Array[] {
  const column = run.table.getChild(name);
  if (!column) return [];
  const frames = run.table.numRows;
  const rows = listRows(run, name);
  if (!rows) return [Float64Array.from({ length: frames }, (_, i) => Number(column.get(i)))];
  return Array.from({ length: rows[0].length }, (_, element) =>
    Float64Array.from(rows, (row) => row[element]),
  );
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

function fromColumn(run: Run, spec: ColumnSpec): Quantity[] {
  const name = spec.names.find((candidate) => run.table.getChild(candidate));
  if (!name) return [];
  const declared = run.table.schema.fields
    .find((field) => field.name === name)!
    .metadata.get("unit");
  const scale = unitScale(declared, spec);
  if (scale === undefined) {
    console.warn(`SymAWEViewer leaves out column ${name}, whose unit ${declared} it cannot read`);
    return [];
  }
  const series = columnSeries(run, name);
  const convert = spec.periodic
    ? (value: number) => withinTurn(value * scale)
    : (value: number) => value * scale;
  return series.map((values, element) => {
    const suffix = series.length > 1 ? (spec.elements?.[element] ?? `${element + 1}`) : "";
    return {
      id: suffix ? `${spec.names[0]}/${suffix}` : spec.names[0],
      column: spec.names[0],
      label: suffix ? `${spec.label} ${suffix}` : spec.label,
      unit: spec.unit,
      values: values.map(convert),
      periodic: spec.periodic ?? false,
    };
  });
}

/** Whether `type` holds numbers, or lists of numbers. */
function isNumeric(type: DataType): boolean {
  const element = DataType.isList(type) ? type.children[0].type : type;
  return DataType.isFloat(element) || DataType.isInt(element);
}

/**
 * Every numeric column `COLUMNS` does not name and the structure does not use, such as
 * the generic `var_NN`: under the name and unit its column metadata gives, else its own
 * name, unitless. A list with a value per position slot belongs to the points, not here.
 */
function loggedColumns(run: Run): Quantity[] {
  const named = new Set([...STRUCTURE_COLUMNS, ...COLUMNS.flatMap(({ names }) => names)]);
  const rowLength = (name: string): number | undefined => run.table.getChild(name)?.get(0)?.length;
  const slots = rowLength("X");
  return run.table.schema.fields
    .filter(({ name, type }) => isNumeric(type) && !named.has(name) && rowLength(name) !== slots)
    .flatMap(({ name, metadata }) =>
      fromColumn(run, {
        names: [name],
        label: metadata.get("name") ?? name,
        unit: metadata.get("unit") ?? "-",
      }),
    );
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

function derived(id: string, label: string, unit: string, values: Float64Array, periodic = false) {
  return { id, column: id, label, unit, values, periodic };
}

/** A reader of the quaternion per frame of orientation slot `slot`, if the log holds one. */
function quaternionRows(run: Run, slot = 0) {
  const [w, x, y, z] = ["Qw", "Qx", "Qy", "Qz"].map((name) => listRows(run, name));
  if (!w || !x || !y || !z || w[0].length <= slot) return undefined;
  return (i: number) => [w[i][slot], x[i][slot], y[i][slot], z[i][slot]] as const;
}

const ANGLES = ["roll", "pitch", "yaw"] as const;

/** Roll, pitch and yaw [deg] in every frame of orientation slot `slot`, if the log holds it. */
function attitudes(run: Run, slot: number) {
  const quaternion = quaternionRows(run, slot);
  if (!quaternion) return undefined;
  const frames = Array.from({ length: run.table.numRows }, (_, i) =>
    kiteAttitude(...quaternion(i)),
  );
  return Object.fromEntries(
    ANGLES.map((angle) => [angle, Float64Array.from(frames, (frame) => frame[angle] * DEGREES)]),
  ) as Record<(typeof ANGLES)[number], Float64Array>;
}

/** Roll, pitch and yaw of the first wing, each periodic but pitch. */
function attitudeQuantities(run: Run): Quantity[] {
  const angles = attitudes(run, 0);
  if (!angles) return [];
  return ANGLES.map((angle) => derived(angle, angle, "deg", angles[angle], angle !== "pitch"));
}

/**
 * The kite's speed, the length of `vel_kite`, and, where the run logs none, its height,
 * that of its mean point.
 */
function flightQuantities(run: Run): Quantity[] {
  const quantities: Quantity[] = [];
  const velocity = listRows(run, "vel_kite");
  if (velocity) {
    const speed = Float64Array.from(velocity, (row) => Math.hypot(row[0], row[1], row[2]));
    quantities.push(derived("kite_speed", "kite speed", "m/s", speed));
  }
  const path = run.table.getChild("height") ? [] : kitePath(run);
  if (path.length > 0) {
    const height = Float64Array.from(run.frames, (_, i) => path[i * 3 + 2]);
    quantities.push(derived("height", "height", "m", height));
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
  const quaternion = quaternionRows(run);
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

/** The sum over its slots of each row. */
function summed(rows: ArrayLike<number>[]): Float64Array {
  return Float64Array.from(rows, (row) => {
    let sum = 0;
    for (let i = 0; i < row.length; i++) sum += row[i];
    return sum;
  });
}

/** Lift and drag against the apparent wind, L/D, and CL and CD where a canopy gives an area. */
function aeroQuantities(run: Run): Quantity[] {
  const forces = forceRows(run, "aero_force");
  const wind = listRows(run, "v_wind_kite");
  const velocity = listRows(run, "vel_kite");
  if (!forces || !wind || !velocity) return [];
  const [fx, fy, fz] = forces.map(summed);

  const frames = run.table.numRows;
  const lift = new Float64Array(frames);
  const drag = new Float64Array(frames);
  const pressure = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    const apparent = [0, 1, 2].map((axis) => wind[i][axis] - velocity[i][axis]);
    const speed = Math.hypot(...apparent);
    drag[i] = (fx[i] * apparent[0] + fy[i] * apparent[1] + fz[i] * apparent[2]) / speed;
    lift[i] = Math.sqrt(Math.max(0, fx[i] ** 2 + fy[i] ** 2 + fz[i] ** 2 - drag[i] ** 2));
    pressure[i] = 0.5 * AIR_DENSITY * speed * speed;
  }
  const quantities = [
    derived("lift", "lift", "N", lift),
    derived("drag", "drag", "N", drag),
    derived("lift_over_drag", "L/D", "-", lift.map((value, i) => value / drag[i])),
  ];
  const area = projectedCanopyArea(run);
  if (area === 0) return quantities;
  return [
    ...quantities,
    derived("CL", "CL (estimate)", "-", lift.map((value, i) => value / (pressure[i] * area))),
    derived("CD", "CD (estimate)", "-", drag.map((value, i) => value / (pressure[i] * area))),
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
 * The mechanical power at `run`'s winches and its pumping cycles, where it logs a winch
 * force and a reel-out speed per winch; else undefined.
 */
export function pumpingPower(run: Run): PumpingPower | undefined {
  const force = columnSeries(run, "winch_force");
  const speed = columnSeries(run, "v_reelout");
  if (force.length === 0 || force.length !== speed.length) return undefined;
  const power = new Float64Array(run.table.numRows);
  force.forEach((winchForce, winch) =>
    winchForce.forEach((value, frame) => (power[frame] += value * speed[winch][frame])),
  );
  return { power, cycles: pumpingCycles(runTimes(run), speed[0], power) };
}

/** Pumping power, and each complete cycle's average power over its frames, NaN elsewhere. */
function powerQuantities(run: Run): Quantity[] {
  const pumping = pumpingPower(run);
  if (!pumping) return [];
  const average = new Float64Array(run.table.numRows).fill(NaN);
  for (const { start, end, power } of pumping.cycles) average.fill(power, start, end);
  return [
    derived("power", "pumping power", "W", pumping.power),
    derived("cycle_power", "cycle average power", "W", average),
  ];
}

/**
 * Everything of `run` that can be plotted over time, in degrees where it is an angle:
 * the columns of `openPanels`, those a run opens on, and any other numeric column holding
 * a value besides zero and NaN.
 */
export function runQuantities(run: Run, openPanels: string[][] = OPEN_PANELS): Quantity[] {
  const quantities = [
    ...COLUMNS.flatMap((spec) => fromColumn(run, spec)),
    ...flightQuantities(run),
    ...attitudeQuantities(run),
    ...aeroQuantities(run),
    ...powerQuantities(run),
    ...loggedColumns(run),
  ];
  const kept = new Set(openPanels.flat());
  for (const { column, values } of quantities) {
    if (values.some((value) => value !== 0 && !Number.isNaN(value))) kept.add(column);
  }
  return quantities.filter(({ column }) => kept.has(column));
}

/** The rows of `spring_force`, where each holds a force per segment. */
function springRows(run: Run): ArrayLike<number>[] | undefined {
  const rows = listRows(run, "spring_force");
  const segments = run.topology.segments.data.length;
  return rows?.every((row) => row.length === segments) ? rows : undefined;
}

/** `spring_force` where its rows index the segments and it holds a value besides zero and NaN. */
function springForces(run: Run): SpringForces | undefined {
  const rows = springRows(run);
  if (!rows) return undefined;
  let [min, max] = [Infinity, -Infinity];
  const known: number[] = [];
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      if (!Number.isFinite(row[i])) continue;
      known.push(Math.abs(row[i]));
      min = Math.min(min, row[i]);
      max = Math.max(max, row[i]);
    }
  }
  const magnitudes = Float64Array.from(known).sort();
  const largest = magnitudes.at(-1) ?? 0;
  if (largest === 0) return undefined;
  const limit = magnitudes[Math.floor(SPRING_SCALE_SHARE * (magnitudes.length - 1))] || largest;
  return { rows, min, max, limit };
}

/** The largest force of `force` where every row has a slot per position; else 0. */
function largestForce([x, y, z]: ArrayLike<number>[][], positions: ArrayLike<number>[][]) {
  let largest = 0;
  for (let frame = 0; frame < x.length; frame++) {
    const slots = positions[0][frame].length;
    if ([x, y, z].some((axis) => axis[frame].length !== slots)) return 0;
    for (let slot = 0; slot < slots; slot++) {
      const magnitude = Math.hypot(x[frame][slot], y[frame][slot], z[frame][slot]);
      if (magnitude > largest) largest = magnitude;
    }
  }
  return largest;
}

/** The forces of `run` that hold a value besides zero and NaN, and fit its segments or slots. */
export function runForces(run: Run): RunForces {
  const positions = vectorRows(run, ["X", "Y", "Z"])!;
  const arrows = ARROW_COLUMNS.flatMap(({ key, column, label }) => {
    const force = forceRows(run, column);
    const largest = force ? largestForce(force, positions) : 0;
    return largest > 0 ? [{ key, label, force: force!, positions, largest }] : [];
  });
  return { spring: springForces(run), arrows };
}

/**
 * Metres per newton making the longest arrow a fixed share of the kite's `span` [m];
 * 0 without arrows.
 */
export function arrowScale({ arrows }: RunForces, span: number): number {
  if (arrows.length === 0) return 0;
  return (span * LONGEST_ARROW_SHARE) / Math.max(...arrows.map(({ largest }) => largest));
}

/**
 * Flat `[x, y, z, ...]` start and end of an arrow per slot holding a force in `frame`,
 * `scale` metres long per newton, in the simulation frame.
 */
export function arrowEnds(arrows: ForceArrows, frame: number, scale: number): Float32Array {
  const [fx, fy, fz] = arrows.force.map((axis) => axis[frame]);
  const [x, y, z] = arrows.positions.map((axis) => axis[frame]);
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
 * of `openPanels`, sharing an axis; empty ones dropped.
 */
export function defaultPanels(
  quantities: Quantity[],
  openPanels: string[][] = OPEN_PANELS,
): string[][] {
  return openPanels.map((columns) =>
    quantities.filter(({ column }) => columns.includes(column)).map(({ id }) => id),
  ).filter((panel) => panel.length > 0);
}

/** The time of each frame [s], or the frame numbers for a run with no `time` column. */
export function runTimes(run: Run): Float64Array {
  const [times] = columnSeries(run, "time");
  return times ?? Float64Array.from(run.frames, (_, frame) => frame);
}

/** The frame whose time is nearest `time`, in ascending `times`. */
export function nearestFrame(times: Float64Array, time: number): number {
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle;
    else high = middle;
  }
  return time - times[low] <= times[high] - time ? low : high;
}

/** Slot `slot` of list column `name` in every frame, or undefined where no row reaches it. */
function slotSeries(run: Run, name: string, slot: number): Float64Array | undefined {
  const rows = listRows(run, name);
  if (!rows?.every((row) => row.length > slot)) return undefined;
  return Float64Array.from(rows, (row) => row[slot]);
}

type Make = (
  key: string,
  label: string,
  unit: string,
  values: Float64Array,
  periodic?: boolean,
) => Quantity;

/** The column every quantity of `part` belongs to. */
function partColumn(part: Part): string {
  return `${part.kind}:${part.name}`;
}

/** A maker of the quantities of `part`, each with an id unique to the part. */
function quantityMaker(part: Part): Make {
  const of = `${part.kind} ${part.name}`;
  const column = partColumn(part);
  return (key, label, unit, values, periodic = false) =>
    ({ id: `${column}/${key}`, column, label, unit, values, periodic, of });
}

/** Position and, where the log holds it, velocity and speed of frame slot `slot`. */
function motion(run: Run, slot: number, make: Make): Quantity[] {
  const position = ["X", "Y", "Z"].map((name) => slotSeries(run, name, slot));
  const velocity = ["VX", "VY", "VZ"].map((name) => slotSeries(run, name, slot));
  const quantities = XYZ.flatMap((axis, i) =>
    position[i] ? [make(axis, `position ${axis}`, "m", position[i])] : [],
  );
  if (velocity.includes(undefined)) return quantities;
  const [vx, vy, vz] = velocity as Float64Array[];
  return [
    ...quantities,
    ...XYZ.map((axis, i) => make(`v${axis}`, `velocity ${axis}`, "m/s", velocity[i]!)),
    make("speed", "speed", "m/s", vx.map((value, i) => Math.hypot(value, vy[i], vz[i]))),
  ];
}

/** The drag on frame slot `slot` in every frame [N]: `point_drag`, else `drag_force_*`'s length. */
function slotDrag(run: Run, slot: number): Float64Array | undefined {
  const logged = slotSeries(run, "point_drag", slot);
  if (logged) return logged;
  const [x, y, z] = XYZ.map((axis) => slotSeries(run, `drag_force_${axis}`, slot));
  return x && y && z && x.map((value, i) => Math.hypot(value, y[i], z[i]));
}

function pointQuantities(run: Run, row: number, make: Make): Quantity[] {
  const drag = slotDrag(run, row);
  return [...motion(run, row, make), ...(drag ? [make("drag", "drag", "N", drag)] : [])];
}

/** The length of segment `row` in every frame [m]. */
function segmentLength(run: Run, row: number): Float64Array {
  const [a, b] = columnValues<NamePair>(run.topology.segments, "points")[row].map((name) =>
    pointIndexOf(run, name, "segment"),
  );
  return Float64Array.from(run.frames, ({ x, y, z }) =>
    Math.hypot(x[b] - x[a], y[b] - y[a], z[b] - z[a]),
  );
}

/** The spring force of segment `row` in every frame [N], where `spring_force` indexes segments. */
function segmentForce(run: Run, row: number): Float64Array | undefined {
  const rows = springRows(run);
  return rows && Float64Array.from(rows, (forces) => forces[row]);
}

/** The rows of the tether holding segment `row` and of the winch reeling it, -1 for none. */
function reeling(run: Run, row: number): { tether: number; winch: number } {
  const { segments, tethers, winches } = run.topology;
  const name = columnValues<string>(segments, "name")[row];
  const tether = columnValues<NameList>(tethers, "segments").findIndex((members) =>
    members.includes(name),
  );
  const tetherName = columnValues<string>(tethers, "name")[tether];
  const winch = columnValues<NameList>(winches, "tethers").findIndex((reeled) =>
    reeled.includes(tetherName),
  );
  return { tether, winch };
}

/**
 * The unstretched length of segment `row` in every frame [m]: its share of the tether
 * length its winch has reeled out, else the rest length the document gives it.
 */
function restLength(run: Run, row: number): Float64Array {
  const { tether, winch } = reeling(run, row);
  const reeled = winch < 0 ? undefined : slotSeries(run, "l_tether", winch);
  if (reeled) {
    const count = columnValues<NameList>(run.topology.tethers, "segments")[tether].length;
    return reeled.map((length) => length / count);
  }
  const rest = columnValues<number>(run.topology.segments, "rest_length")[row];
  return new Float64Array(run.frames.length).fill(rest);
}

/** Length, rest length, stretch and strain from `length` and `rest` [m], with any force. */
function stretch(make: Make, length: Float64Array, rest: Float64Array, force?: Float64Array) {
  const stretched = length.map((value, i) => value - rest[i]);
  return [
    ...(force ? [make("force", "force", "N", force)] : []),
    make("length", "length", "m", length),
    make("rest_length", "rest length", "m", rest),
    make("stretch", "stretch", "mm", stretched.map((value) => value * 1000)),
    make("strain", "strain", "-", stretched.map((value, i) => value / rest[i])),
  ];
}

/** The columns of the winch reeling a segment's tether that the segment shows. */
const REELED_COLUMNS = ["l_tether", "winch_force", "v_reelout"];

function segmentQuantities(run: Run, row: number, make: Make): Quantity[] {
  const own = stretch(make, segmentLength(run, row), restLength(run, row), segmentForce(run, row));
  const { winch } = reeling(run, row);
  return winch < 0 ? own : [...own, ...winchColumns(run, winch, make, REELED_COLUMNS)];
}

function wingQuantities(run: Run, row: number, make: Make): Quantity[] {
  const slot = wingOriginSlots(run.table, run.topology.wings.data.length)[row];
  const angles = attitudes(run, row);
  if (slot === undefined || !angles) return [];
  return [
    ...motion(run, slot, make),
    ...ANGLES.map((angle) => make(angle, angle, "deg", angles[angle], angle !== "pitch")),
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
    const spec = COLUMNS.find(({ names }) => names[0] === name)!;
    const values = slotSeries(run, name, row);
    return values ? [make(name, spec.label, spec.unit, values)] : [];
  });
}

function winchQuantities(run: Run, row: number, make: Make): Quantity[] {
  const quantities = winchColumns(run, row, make, WINCH_COLUMNS);
  const force = slotSeries(run, "winch_force", row);
  const speed = slotSeries(run, "v_reelout", row);
  if (!force || !speed) return quantities;
  return [...quantities, make("power", "power", "W", force.map((value, i) => value * speed[i]))];
}

function tetherQuantities(run: Run, row: number, make: Make): Quantity[] {
  const { tethers, segments } = run.topology;
  const names = columnValues<string>(segments, "name");
  const members = columnValues<NameList>(tethers, "segments")[row].map((name) =>
    names.indexOf(name),
  );
  const length = new Float64Array(run.frames.length);
  const rest = new Float64Array(run.frames.length);
  for (const member of members) {
    segmentLength(run, member).forEach((value, i) => (length[i] += value));
    restLength(run, member).forEach((value, i) => (rest[i] += value));
  }
  const quantities = stretch(make, length, rest);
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
 * then a column per quantity headed by its label and unit. A value that is not finite is empty.
 */
export function quantitiesCsv(
  times: Float64Array,
  timeHeader: string,
  quantities: Quantity[],
): string {
  const units = quantities.map((quantity) => `${quantityLabel(quantity)} [${quantity.unit}]`);
  const header = [timeHeader, ...units];
  const rows = Array.from(times, (time, frame) =>
    [time, ...quantities.map(({ values }) => values[frame])]
      .map((value) => (Number.isFinite(value) ? String(value) : ""))
      .join(","),
  );
  return [header.map(csvField).join(","), ...rows].join("\n") + "\n";
}
