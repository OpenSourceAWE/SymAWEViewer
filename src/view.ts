import * as THREE from "three";
import { NO_FORCES_SHOWN, type ForcesShown } from "./ForceControls";
import { anchorPoints, kitePoints, partRow, type Part, type PartKind } from "./parts";
import { prefersReducedMotion, SPEEDS } from "./playback";
import {
  defaultPanels,
  distinctPanels,
  findQuantity,
  nearestFrame,
  type Quantity,
  type ForceArrows,
} from "./quantities";
import type { LineGradeId } from "./lines";
import type { Controls } from "./settings";
import { boxFraming, frameBox, framing } from "./Structure";
import type { Run } from "./run";
import { isRecord } from "./topology";

/** A point in the simulation frame: east, north and up [m]. */
export type ViewPoint = [number, number, number];

/** Where the camera stands and what it looks at. */
export interface CameraView {
  /**
   * `follow`: carried along with the kite, `position` and `target` measured from the kite;
   * `free`: left where the user puts it, measured from the origin.
   */
  mode: "follow" | "free";
  position: ViewPoint;
  target: ViewPoint;
}

/** What the viewer shows: the state a host reads with `onViewChange` and sets with `view`. */
export interface ViewerView {
  /** The time at the cursor [s], or the frame number for a run with no `time` column. */
  time: number;
  playing: boolean;
  /** Playback speed as a multiple of real time, one of `SPEEDS`. */
  speed: number;
  camera: CameraView;
  /** The part the inspector is open on, if any. */
  selection: Part | null;
  /** The panels under the scene, each a list of quantity ids sharing an axis. */
  panels: string[][];
  /** Whether the panels are unfolded. */
  panelsOpen: boolean;
  /** What the lines are coloured by, null for their roles. */
  lines: LineGradeId | null;
  /** Which of the run's force arrows are drawn. */
  forces: ForcesShown;
  /** The names of the references hidden; every other reference is drawn. */
  hiddenReferences: string[];
}

/** A view given in part: any field, or any field of its `camera` and `forces`, left out. */
export type PartialView = Partial<Omit<ViewerView, "camera" | "forces">> & {
  camera?: Partial<CameraView>;
  forces?: Partial<ForcesShown>;
};

/** What a view is checked against: a run and what the viewer derives from it. */
export interface ViewContext {
  run: Run;
  /** Whether the run was whole when this was taken. */
  complete: boolean;
  /** The time of each frame, as `runTimes` gives them. */
  times: Float64Array;
  quantities: Quantity[];
  arrows: ForceArrows[];
  /** What the lines can be coloured by so far. */
  grades: LineGradeId[];
  /** The kite's position in every frame so far, as `kitePath` gives it; none without a kite. */
  path?: Float64Array;
  /** The names of the references the host gives. */
  references: string[];
  /** How the camera looks at the whole flight. */
  wholeFlight: Controls["whole_flight"];
}

const PART_KINDS: PartKind[] = ["point", "segment", "wing", "winch", "tether"];

/** `value` [m] rounded to the millimetre. */
const toMillimetre = (value: number) => Math.round(value * 1000) / 1000;

/** A simulation-frame point in three.js axes. */
export function threePoint([x, y, z]: ViewPoint): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

/** A three.js point in the simulation frame, to the millimetre. */
export function viewPoint(point: THREE.Vector3): ViewPoint {
  return [point.x, -point.z, point.y].map(toMillimetre) as ViewPoint;
}

/** The kite's position at `frame` of a flat path, in the simulation frame. */
export function kiteAt(path: Float64Array, frame: number): ViewPoint {
  return [path[frame * 3], path[frame * 3 + 1], path[frame * 3 + 2]];
}

/** How many kite spans [-] the opening camera stands from the kite it follows. */
const FOLLOW_DISTANCE = 4;

/** The camera's vertical field of view [deg] in a view at least as wide as it is tall. */
export const FIELD_OF_VIEW = 45;

/** Half of what that view sees across, over the distance [-]. */
const SLOPE = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2));

/**
 * The vertical field of view [deg] in a view `aspect` [-] times as wide as it is tall:
 * `FIELD_OF_VIEW`, widened in a view narrower than square to see as far across as a
 * square one does.
 */
export function fieldOfView(aspect: number): number {
  if (!(aspect < 1)) return FIELD_OF_VIEW;
  return THREE.MathUtils.radToDeg(2 * Math.atan(SLOPE / aspect));
}

/**
 * How many pixels an orthographic view of `size` [px] gives a metre to show as much as a
 * perspective one does around what it looks at from `distance` [m], and the other way round.
 */
export function orthographicZoom(size: { width: number; height: number }, distance: number): number {
  return Math.min(size.width, size.height) / (2 * SLOPE * distance);
}

/** The share of half the view [-] that reaches the far edge of a flight looked at along +x. */
const FILLED = 0.92;

/** From where a camera looking along +x at `target` sees all of `flight` [three.js axes]. */
function standBehind(flight: THREE.Box3, target: THREE.Vector3): THREE.Vector3 {
  const below = target.clone().sub(flight.min);
  const above = flight.max.clone().sub(target);
  const reach = Math.max(below.y, below.z, above.y, above.z);
  return target.clone().setX(flight.min.x - Math.max(reach, 1) / (FILLED * SLOPE));
}

/** The share of the view's height [-] left free above a whole flight, for the buttons there. */
const HEADROOM = 0.15;

/** The free camera that sees all that one at `position` looking at `target` does, below `HEADROOM`. */
function belowButtons(position: THREE.Vector3, target: THREE.Vector3): CameraView {
  const back = position.clone().sub(target).divideScalar(1 - HEADROOM);
  const up = new THREE.Vector3(0, 1, 0).projectOnPlane(back.clone().normalize());
  const raised = target.clone().add(up.setLength(HEADROOM * SLOPE * back.length()));
  return { mode: "free", position: viewPoint(back.add(raised)), target: viewPoint(raised) };
}

/**
 * The camera `context`'s run opens with in `mode`: following, beside the kite and towards
 * the ground station so the tether leads into view; free, on the whole flight so far, the
 * first frame and every place the kite flies through, as `wholeFlight` says.
 */
export function openingCamera(
  { run, path, wholeFlight }: ViewContext,
  mode: CameraView["mode"],
): CameraView {
  const [first] = run.frames;
  if (mode === "follow") {
    const kite = threePoint(kiteAt(path!, 0));
    const anchors = anchorPoints(run.topology);
    const station = anchors.length > 0 ? framing(first, anchors).centre : new THREE.Vector3();
    const downwind = kite.clone().sub(station).setY(0);
    if (downwind.lengthSq() === 0) downwind.set(1, 0, 0);
    downwind.normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(downwind);
    const distance = FOLLOW_DISTANCE * framing(first, kitePoints(run)).span;
    const offset = side.addScaledVector(downwind, -0.5).add(new THREE.Vector3(0, 0.35, 0));
    return {
      mode,
      position: viewPoint(offset.setLength(distance)),
      target: [0, 0, 0],
    };
  }
  const kite = new THREE.Box3();
  for (let frame = 0; path && frame * 3 < path.length; frame++) {
    kite.expandByPoint(threePoint(kiteAt(path, frame)));
  }
  const flight = frameBox(first).union(kite);
  if (wholeFlight === "along_x") {
    const target = (path ? kite : flight).getCenter(new THREE.Vector3());
    return belowButtons(standBehind(flight, target), target);
  }
  const { centre, span } = boxFraming(flight);
  const position = centre.clone().add(new THREE.Vector3(-span, span * 0.4, span));
  return belowButtons(position, centre);
}

/** `camera`, following the kite now at `kite`, let go of it to stand free where it is. */
export function letGo({ position, target }: CameraView, kite: ViewPoint): CameraView {
  const origin = threePoint(kite);
  return {
    mode: "free",
    position: viewPoint(threePoint(position).add(origin)),
    target: viewPoint(threePoint(target).add(origin)),
  };
}

/**
 * The view `context`'s run opens on under `controls` when the host gives none: on the whole
 * flight, or following the kite where the run is still growing.
 */
export function openingView(context: ViewContext, controls: Controls): ViewerView {
  const { run, complete, times, quantities, path } = context;
  return {
    time: times[0],
    playing: controls.play && !run.single && !prefersReducedMotion(),
    speed: 1,
    camera: openingCamera(context, path && !complete ? "follow" : "free"),
    selection: null,
    panels: defaultPanels(quantities, controls.open_panels),
    panelsOpen: controls.panels === "open",
    lines: null,
    forces: NO_FORCES_SHOWN,
    hiddenReferences: [],
  };
}

const isPoint = (value: unknown): value is ViewPoint =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

/**
 * `given` as a field of a view on `context`'s run, or undefined to drop it; `drop` names
 * a part of it the run cannot show, which is left out.
 */
type Check<T> = (
  given: unknown,
  context: ViewContext,
  opening: ViewerView,
  drop: (what: string) => void,
) => T | undefined;

const isBoolean = (given: unknown) => (typeof given === "boolean" ? given : undefined);

/** How each field of a view is checked. */
const CHECKS: { [Field in keyof ViewerView]: Check<ViewerView[Field]> } = {
  time: (given, { times }) =>
    Number.isFinite(given) ? times[nearestFrame(times, given as number)] : undefined,
  playing: isBoolean,
  speed: (given) => (SPEEDS.includes(given as number) ? (given as number) : undefined),
  camera: checkCamera,
  selection: (given, { run }) => {
    if (given === null) return null;
    if (!isRecord(given) || typeof given.name !== "string") return undefined;
    if (!PART_KINDS.includes(given.kind as PartKind)) return undefined;
    const part = { kind: given.kind as PartKind, name: given.name };
    return partRow(run, part) < 0 ? undefined : part;
  },
  panels: (given, { run, quantities }, _, drop) => {
    if (!Array.isArray(given) || !given.every(Array.isArray)) return undefined;
    const has = (id: unknown) => {
      const found = typeof id === "string" && findQuantity(run, quantities, id) !== undefined;
      if (!found) drop(`panel ${String(id)}`);
      return found;
    };
    return distinctPanels((given as unknown[][]).map((panel) => panel.filter(has) as string[]));
  },
  panelsOpen: isBoolean,
  lines: (given, { grades }) =>
    given === null || grades.includes(given as LineGradeId)
      ? (given as LineGradeId | null)
      : undefined,
  forces: (given, { arrows }, { forces: opening }, drop) => {
    if (!isRecord(given)) return undefined;
    const offered = { aero: false, drag: false };
    arrows.forEach(({ key }) => (offered[key] = true));
    const shown = { ...opening };
    for (const [key, value] of Object.entries(given)) {
      if (!Object.hasOwn(offered, key) || typeof value !== "boolean") drop(`forces.${key}`);
      else if (value && !offered[key as keyof ForcesShown]) drop(`forces.${key}`);
      else shown[key as keyof ForcesShown] = value;
    }
    return shown;
  },
  hiddenReferences: (given, { references }, _, drop) => {
    if (!Array.isArray(given)) return undefined;
    return given.filter((name) => {
      const known = references.includes(name);
      if (!known) drop(`reference ${String(name)}`);
      return known;
    });
  },
};

function checkCamera(
  given: unknown,
  context: ViewContext,
  { camera: opening }: ViewerView,
  drop: (what: string) => void,
): CameraView | undefined {
  if (!isRecord(given)) return undefined;
  const { mode = opening.mode } = given;
  if (mode !== "free" && !(mode === "follow" && context.path)) return undefined;
  const camera = { ...(mode === opening.mode ? opening : openingCamera(context, mode)) };
  for (const end of ["position", "target"] as const) {
    const point = given[end];
    if (isPoint(point)) camera[end] = point.map(toMillimetre) as ViewPoint;
    else if (point !== undefined) drop(`camera.${end}`);
  }
  return camera;
}

/**
 * The view `given` on `context`'s run: each field it gives that the run can show, the rest
 * from `opening`; and what it gave that was dropped, an unknown field or one the run lacks.
 */
export function resolveView(
  given: unknown,
  context: ViewContext,
  opening: ViewerView,
): { view: ViewerView; dropped: string[] } {
  if (given === undefined) return { view: opening, dropped: [] };
  if (!isRecord(given)) return { view: opening, dropped: ["the view, not an object"] };
  const view = { ...opening };
  const dropped: string[] = [];
  const drop = (what: string) => dropped.push(what);
  for (const [field, value] of Object.entries(given)) {
    if (value === undefined) continue;
    const check = Object.hasOwn(CHECKS, field) && CHECKS[field as keyof ViewerView];
    const checked = check ? (check as Check<unknown>)(value, context, opening, drop) : undefined;
    if (checked === undefined) drop(field);
    else Object.assign(view, { [field]: checked });
  }
  return { view, dropped };
}
