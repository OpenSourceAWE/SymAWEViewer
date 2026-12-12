import * as THREE from "three";
import { NO_FORCES_SHOWN, type ForcesShown } from "./ForceControls";
import { anchorPoints, kitePoints, partRow, type Part, type PartKind } from "./parts";
import { prefersReducedMotion, SPEEDS } from "./playback";
import {
  defaultPanels,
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

/**
 * The vertical field of view [deg] in a view `aspect` [-] times as wide as it is tall:
 * `FIELD_OF_VIEW`, widened in a view narrower than square to see as far across as a
 * square one does.
 */
export function fieldOfView(aspect: number): number {
  if (!(aspect < 1)) return FIELD_OF_VIEW;
  const across = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2)) / aspect;
  return THREE.MathUtils.radToDeg(2 * Math.atan(across));
}

/**
 * The camera `context`'s run opens with in `mode`: following, beside the kite and towards
 * the ground station so the tether leads into view; free, framing the whole flight so far,
 * the first frame and every place the kite flies through.
 */
export function openingCamera(
  { run, path }: ViewContext,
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
  const flight = frameBox(first);
  for (let frame = 0; path && frame * 3 < path.length; frame++) {
    flight.expandByPoint(threePoint(kiteAt(path, frame)));
  }
  const { centre, span } = boxFraming(flight);
  const position = centre.clone().add(new THREE.Vector3(span, span * 0.4, span));
  return { mode, position: viewPoint(position), target: viewPoint(centre) };
}

/**
 * `camera` switched between following the kite and standing free, keeping its view of the
 * kite at `kite`: starting to follow centres it on the kite at the same distance.
 */
export function toggleFollow(camera: CameraView, kite: ViewPoint): CameraView {
  const { position, target } = camera;
  if (camera.mode === "free") {
    return {
      mode: "follow",
      position: viewPoint(threePoint(position).sub(threePoint(target))),
      target: [0, 0, 0],
    };
  }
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
  const { run, times, quantities, path } = context;
  return {
    time: times[0],
    playing: controls.play && !run.single && !prefersReducedMotion(),
    speed: 1,
    camera: openingCamera(context, path && !run.complete ? "follow" : "free"),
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
    return (given as unknown[][])
      .map((panel) => panel.filter(has) as string[])
      .filter((panel) => panel.length > 0);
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

function checkCamera(given: unknown, context: ViewContext, opening: ViewerView) {
  if (!isRecord(given)) return undefined;
  const mode =
    given.mode === "free" || (given.mode === "follow" && context.path)
      ? given.mode
      : opening.camera.mode;
  const fallback = mode === opening.camera.mode ? opening.camera : openingCamera(context, mode);
  const point = (value: unknown, otherwise: ViewPoint) =>
    isPoint(value) ? (value.map(toMillimetre) as ViewPoint) : otherwise;
  return {
    mode,
    position: point(given.position, fallback.position),
    target: point(given.target, fallback.target),
  };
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
    const check = CHECKS[field as keyof ViewerView] as Check<unknown> | undefined;
    const checked = check?.(value, context, opening, drop);
    if (checked === undefined) drop(field);
    else Object.assign(view, { [field]: checked });
  }
  return { view, dropped };
}
