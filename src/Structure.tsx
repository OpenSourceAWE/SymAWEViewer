import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { roundPoints, type PointLook } from "./materials";
import {
  anchorPoints,
  kitePoints,
  partPoints,
  partSegments,
  pointGroups,
  pointPick,
  segmentRoles,
  tubeEnds,
  type Part,
  type PointGroup,
  type PointPick,
  type SegmentRole,
} from "./parts";
import { inflatedWing, partsBeside } from "./inflated";
import { DEFAULT_THEME, type ForceColours, type Theme } from "./settings";
import {
  canopyPositions,
  canopyWings,
  columnValues,
  optionalColumnValues,
  pointPositions,
  segmentPositions,
} from "./topology";
import type { Frame, Run } from "./run";

/** The simulation frame is z-up; three.js is y-up. */
export const Z_UP_TO_Y_UP: [number, number, number] = [-Math.PI / 2, 0, 0];

/** What a structure highlights and colours, and what a click on it does. */
export type StructureMarks = Omit<StructureProps, "run" | "frame" | "theme">;

export interface StructureProps {
  run: Run;
  frame: Frame;
  /** Colours, line width, point size and lighting; the default theme where not given. */
  theme?: Theme;
  /** The group whose points are drawn in the highlight color. */
  highlight?: PointGroup | null;
  onPick?: (pick: PointPick) => void;
  /** Flat `[r, g, b, ...]` for each segment's two ends, in place of its role's color. */
  segmentColors?: Float32Array;
  /** The part drawn wider, in the theme's colour for it or in its own. */
  selected?: Part | null;
  /** The part under the pointer, as `onHover` gave it: drawn as `selected` is, and clicked. */
  hovered?: Part | null;
  /** Called with the point, segment, wing or winch under a click. */
  onSelect?: (part: Part) => void;
  /** Called with the part a click would select as the pointer comes to it, null off every one. */
  onHover?: (part: Part | null) => void;
  /** Called on a click that picks no part. */
  onMiss?: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);

/** How many anchor cone heights a structure spans. */
const MARKERS_PER_SPAN = 40;

/** The largest share of the kite's span a point, or the marker of a bare wing, is drawn across. */
const LARGEST_POINT = 1 / 60;

/** The length of an arrow's head as a share of the kite's span. */
const HEAD_LENGTH = 1 / 25;

/** The width of an arrow's head as a share of its length. */
const HEAD_WIDTH = 0.5;

/** How far from a point or a segment's centre line a press still picks it [px]. */
const PICK_PIXELS = 5;

/** How far the pointer may move between press and release for it to count as a click [px]. */
const CLICK_SLOP = 4;

/** The `Line2` raycast threshold picking a `lineWidth` [px] segment `PICK_PIXELS` from it. */
export function segmentPickThreshold(lineWidth: number): number {
  return Math.max(2 * PICK_PIXELS - lineWidth, 0);
}

/** The size [m] of one pixel at `distance` [m] from `camera`, in a view `height` [px] tall. */
export function pixelSize(camera: THREE.Camera, distance: number, height: number): number {
  if (camera instanceof THREE.OrthographicCamera)
    return (camera.top - camera.bottom) / camera.zoom / height;
  const fov = (camera as THREE.PerspectiveCamera).getEffectiveFOV();
  return (2 * distance * Math.tan(THREE.MathUtils.degToRad(fov) / 2)) / height;
}

/**
 * Of the `hits` of a ray on points and wide segments, the one the pointer is on, seen by
 * `camera` in a view `height` [px] tall: the point nearest the pointer within `PICK_PIXELS`,
 * else the nearest segment.
 */
function nearestHit(
  hits: THREE.Intersection[],
  camera: THREE.Camera,
  height: number,
): THREE.Intersection | undefined {
  const offsets = hits.map((hit) => {
    const onPoint = hit.distanceToRay != null;
    const offset = onPoint ? hit.distanceToRay! : hit.point.distanceTo(hit.pointOnLine!);
    return { hit, onPoint, pixels: offset / pixelSize(camera, hit.distance, height) };
  });
  offsets.sort((a, b) => a.pixels - b.pixels);
  const point = offsets.find(({ onPoint, pixels }) => onPoint && pixels <= PICK_PIXELS);
  return (point ?? offsets.find(({ onPoint }) => !onPoint))?.hit;
}

/** What a click on a drawn part chooses: `part`, and the point of row `index` where it is one. */
interface Target {
  part: Part;
  index?: number;
}

/** Whether `a` and `b` are the same part, or both none. */
function samePart(a: Part | null | undefined, b: Part | null | undefined): boolean {
  return a?.kind === b?.kind && a?.name === b?.name;
}

/**
 * `pointer(target)` makes a drawn part's pointer handlers, where `target` gives what a click
 * there chooses, or undefined to leave it to what lies behind. `onHover` hears the part as
 * the pointer moves over it, or it moves under a still pointer, and null once it leaves. A
 * click on the canvas calls `onChoose` with the part `drawn` as hovered as it was pressed,
 * else with what the press landed on, else calls `onMiss`. Without `drawn`, the part last
 * heard by `onHover` counts as drawn. A click moves at most `CLICK_SLOP`.
 */
function usePointer({ onChoose, onHover, onMiss, drawn }: {
  onChoose: (target: Target) => void;
  onHover?: (part: Part | null) => void;
  onMiss?: () => void;
  drawn?: Part | null;
}) {
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const latest = useRef({ onChoose, onMiss, drawn });
  latest.current = { onChoose, onMiss, drawn };
  const inside = useRef(false);
  const heard = useRef<Part | null>(null);
  /** The last part hovered here, and by which pointer. */
  const reported = useRef<{ target: Target; pointerId: number } | null>(null);
  const down = useRef<PointerEvent | null>(null);
  const pressed = useRef<{ target: Target; down: Event } | null>(null);
  useEffect(() => {
    const canvas = gl.domElement;
    const enter = () => (inside.current = true);
    const leave = () => (inside.current = false);
    const record = (event: PointerEvent) => {
      // A second finger down makes a pinch of the press.
      down.current = event.isPrimary ? event : null;
      const { drawn } = latest.current;
      const shown = drawn === undefined ? heard.current : drawn;
      const last = reported.current;
      if (shown && last?.pointerId === event.pointerId && samePart(last.target.part, shown))
        pressed.current = { target: last.target, down: event };
    };
    const release = (event: PointerEvent) => {
      const start = down.current;
      if (!start) return;
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > CLICK_SLOP)
        return;
      const { onChoose, onMiss } = latest.current;
      if (pressed.current?.down === start) onChoose(pressed.current.target);
      else onMiss?.();
    };
    canvas.addEventListener("pointermove", enter);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointerdown", record);
    canvas.addEventListener("pointerup", release);
    return () => {
      canvas.removeEventListener("pointermove", enter);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointerdown", record);
      canvas.removeEventListener("pointerup", release);
    };
  }, [gl]);
  useFrame(({ camera }) => {
    if (!onHover || !inside.current) return;
    camera.updateMatrixWorld();
    events.update?.();
  });
  const hear = (shown: { target: Target; pointerId: number } | null) => {
    if (shown) reported.current = shown;
    const part = shown?.target.part ?? null;
    if (samePart(part, heard.current)) return;
    heard.current = part;
    onHover?.(part);
  };
  return (target: () => Target | undefined) => ({
    onPointerDown: (event: ThreeEvent<PointerEvent>) => {
      if (pressed.current?.down !== event.nativeEvent) {
        const chosen = target();
        if (!chosen) return;
        pressed.current = { target: chosen, down: event.nativeEvent };
      }
      event.stopPropagation();
    },
    ...(onHover && {
      onPointerMove: (event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        const chosen = target();
        hear(chosen ? { target: chosen, pointerId: event.pointerId } : null);
      },
      onPointerOut: () => hear(null),
    }),
  });
}

/** The matrix placing a unit shape along +y between `start` and `end`, `diameter` wide. */
function spanMatrix(start: THREE.Vector3, end: THREE.Vector3, diameter: number): THREE.Matrix4 {
  const axis = end.clone().sub(start);
  return new THREE.Matrix4().compose(
    start.clone().add(end).multiplyScalar(0.5),
    new THREE.Quaternion().setFromUnitVectors(UP, axis.clone().normalize()),
    new THREE.Vector3(diameter, axis.length(), diameter),
  );
}

/**
 * One matrix per tube placing a unit cylinder, of unit diameter along +y, between
 * its two `ends` (as `tubeEnds` gives them) at the tube's `diameter`, in the
 * simulation frame. None where the tubes carry no `diameter`.
 */
export function tubeMatrices(run: Run, ends: Float32Array): THREE.Matrix4[] {
  const diameters = optionalColumnValues<number>(run.topology.tubes, "diameter");
  if (!diameters) return [];
  return diameters.map((diameter, row) =>
    spanMatrix(
      new THREE.Vector3().fromArray(ends, row * 6),
      new THREE.Vector3().fromArray(ends, row * 6 + 3),
      diameter,
    ),
  );
}

/**
 * For each arrow of `ends`, its shaft from its start to its neck, flat as `ends`, and the
 * matrix placing a unit cone as its head from its neck to its end, `headLength` long or
 * half the arrow where that is shorter.
 */
export function arrowParts(
  ends: Float32Array,
  headLength: number,
): { shafts: Float32Array; heads: THREE.Matrix4[] } {
  const shafts = Float32Array.from(ends);
  const heads: THREE.Matrix4[] = [];
  for (let i = 0; i < ends.length; i += 6) {
    const start = new THREE.Vector3().fromArray(ends, i);
    const end = new THREE.Vector3().fromArray(ends, i + 3);
    const length = start.distanceTo(end);
    const head = Math.min(headLength, length / 2);
    const neck = start.clone().lerp(end, 1 - head / length);
    neck.toArray(shafts, i + 3);
    heads.push(spanMatrix(neck, end, head * HEAD_WIDTH));
  }
  return { shafts, heads };
}

/** The colour `share` (0 to 1) of the way along evenly spaced `stops`, as linear RGB. */
function along(stops: THREE.Color[], share: number): THREE.Color {
  const at = share * (stops.length - 1);
  const below = Math.min(Math.floor(at), stops.length - 2);
  return stops[below].clone().lerp(stops[below + 1], at - below);
}

/**
 * Flat `[r, g, b, ...]` for each segment's two ends: from `low` through the `tension`
 * colours to `high`, below zero through the `compression` colours down to `-high`,
 * saturated beyond, unloaded where unknown.
 */
export function lineColors(
  values: ArrayLike<number>,
  { low, high }: { low: number; high: number },
  colours: Pick<ForceColours, "compression" | "unloaded" | "tension">,
): Float32Array {
  const stops = (poles: string[]) =>
    [colours.unloaded, ...poles].map((hex) => new THREE.Color(hex));
  const tension = stops(colours.tension);
  const compression = stops(colours.compression);
  const clamp = (share: number) => Math.min(Math.max(share, 0), 1) || 0;
  const out = new Float32Array(values.length * 6);
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const color =
      value < 0
        ? along(compression, clamp(-value / high))
        : along(tension, clamp((value - low) / (high - low)));
    color.toArray(out, i * 6);
    color.toArray(out, i * 6 + 3);
  }
  return out;
}

/** Flat `[r, g, b, ...]` for each segment's two ends, in its role's color. */
function roleColors(
  roles: SegmentRole[],
  colours: Record<SegmentRole, string>,
): Float32Array {
  const out = new Float32Array(roles.length * 6);
  const color = new THREE.Color();
  roles.forEach((role, i) => {
    color.set(colours[role]).toArray(out, i * 6);
    color.toArray(out, i * 6 + 3);
  });
  return out;
}

/** Flat `[r, g, b, ...]` of `color` for each end of flat `ends`. */
function solidColors(ends: Float32Array, color: string): Float32Array {
  const { r, g, b } = new THREE.Color(color);
  return Float32Array.from({ length: ends.length }, (_, i) => [r, g, b][i % 3]);
}

/** The two ends of each segment in `rows`, out of `flat`, three values for every end. */
function segmentEnds(flat: Float32Array, rows: number[]): Float32Array {
  const out = new Float32Array(rows.length * 6);
  rows.forEach((row, i) => out.set(flat.subarray(row * 6, row * 6 + 6), i * 6));
  return out;
}

/** The part a click on point `index` selects: the winch it holds, else the point. */
function pointPart(run: Run, index: number): Part {
  const name = columnValues<string>(run.topology.points, "name")[index];
  const { winches } = run.topology;
  const winch = columnValues<string>(winches, "winch_point").indexOf(name);
  return winch < 0
    ? { kind: "point", name }
    : { kind: "winch", name: columnValues<string>(winches, "name")[winch] };
}

/** A geometry at flat `positions`, its bounds moving with them, with flat `colors` where given. */
function PositionsGeometry({ positions, colors }: { positions: Float32Array; colors?: Float32Array }) {
  const geometry = useRef<THREE.BufferGeometry>(null);
  const attribute = useMemo(() => new THREE.BufferAttribute(positions, 3), [positions]);
  const color = useMemo(() => colors && new THREE.BufferAttribute(colors, 3), [colors]);
  useLayoutEffect(() => geometry.current!.computeBoundingSphere(), [attribute]);
  return (
    <bufferGeometry ref={geometry}>
      <primitive attach="attributes-position" object={attribute} />
      {color && <primitive attach="attributes-color" object={color} />}
    </bufferGeometry>
  );
}

/** A solid's material in `color`, flat or lit as `theme` says. */
function SolidMaterial({ color, theme }: { color: string; theme: Theme }) {
  if (theme.scene.lighting === "flat") return <meshBasicMaterial color={color} />;
  return <meshStandardMaterial color={color} roughness={0.6} />;
}

/** What the pointer does to a drawn part. */
interface PointerHandlers {
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerMove?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: () => void;
}

/**
 * Segments `width` [px] wide between flat `ends`, each end in its colour of flat `colors`,
 * drawn after anything of a lower `renderOrder`.
 */
function WideSegments({ ends, colors, width, drawn, ...segments }: {
  ends: Float32Array;
  colors: Float32Array;
  width: number;
  renderOrder?: number;
  /** Set to the drawn lines, to cast a ray at. */
  drawn?: RefObject<LineSegments2 | null>;
} & PointerHandlers) {
  // three.js never draws more segments of a geometry than it held when first drawn.
  const geometry = useMemo(() => new LineSegmentsGeometry(), [ends.length]);
  const material = useMemo(() => new LineMaterial({ vertexColors: true }), []);
  const lines = useMemo(() => new LineSegments2(geometry, material), [geometry, material]);
  useLayoutEffect(() => {
    geometry.setPositions(ends);
    geometry.setColors(colors);
  }, [geometry, ends, colors]);
  useLayoutEffect(() => {
    material.linewidth = width;
  }, [material, width]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <primitive
      ref={drawn}
      object={lines}
      {...segments}
    />
  );
}

interface PointsViewProps extends PointLook, PointerHandlers {
  /** Flat `[x, y, z, ...]`. */
  positions: Float32Array;
  renderOrder?: number;
  /** Set to the drawn points, to cast a ray at. */
  drawn?: RefObject<THREE.Points | null>;
}

/** Round points at `positions`. */
function PointsView({
  positions,
  color,
  size,
  largest,
  hidden,
  drawn,
  ...points
}: PointsViewProps) {
  const material = useMemo(
    () => roundPoints({ color, size, largest, hidden }),
    [color, size, largest, hidden],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <points key={positions.length} ref={drawn} material={material} {...points}>
      <PositionsGeometry positions={positions} />
    </points>
  );
}

/** Triangles between flat `positions`, such as a canopy's, in one colour or that of each corner; nothing without one. */
function Canopy({ positions, color, theme, drawn, ...faces }: {
  positions: Float32Array;
  color: string | Float32Array;
  theme: Theme;
  /** Set to the drawn triangles, to cast a ray at. */
  drawn?: RefObject<THREE.Mesh | null>;
} & PointerHandlers) {
  if (positions.length === 0) return null;
  const opacity = theme.structure.canopy_opacity;
  return (
    <mesh key={positions.length} ref={drawn} {...faces}>
      <PositionsGeometry positions={positions} colors={typeof color === "string" ? undefined : color} />
      <meshBasicMaterial
        color={typeof color === "string" ? color : undefined}
        vertexColors={typeof color !== "string"}
        side={THREE.DoubleSide}
        transparent={opacity < 1}
        opacity={opacity}
        depthWrite={opacity === 1}
      />
    </mesh>
  );
}

/** One instance of the geometry and material in `children` per matrix. */
function Instances({ matrices, children }: { matrices: THREE.Matrix4[]; children: ReactNode }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    matrices.forEach((matrix, i) => mesh.current!.setMatrixAt(i, matrix));
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [matrices]);
  return (
    <instancedMesh
      key={matrices.length}
      ref={mesh}
      args={[undefined, undefined, matrices.length]}
    >
      {children}
    </instancedMesh>
  );
}

/** Tubes as cylinders at their diameter, or as lines where they carry none. */
function Tubes({ run, frame, theme }: { run: Run; frame: Frame; theme: Theme }) {
  const color = theme.structure.tube;
  const ends = useMemo(() => tubeEnds(run, frame), [run, frame]);
  const matrices = useMemo(() => tubeMatrices(run, ends), [run, ends]);

  if (matrices.length === 0) {
    return (
      <lineSegments>
        <PositionsGeometry positions={ends} />
        <lineBasicMaterial color={color} />
      </lineSegments>
    );
  }
  return (
    <Instances matrices={matrices}>
      <cylinderGeometry args={[0.5, 0.5, 1, 16]} />
      <SolidMaterial color={color} theme={theme} />
    </Instances>
  );
}

/** The arrows one force draws in a frame, and how they look. */
export interface ForceArrowsViewProps {
  /** Each arrow's start and end, as `arrowEnds` gives them. */
  ends: Float32Array;
  color: string;
  /** Width of the shafts [px]. */
  width: number;
  /** The span of the kite the arrows act on [m], which their heads follow. */
  span: number;
}

/** Arrows between `ends`, already rotated into three.js axes: line shafts and cone heads. */
export function ForceArrowsView({ ends, color, width, span }: ForceArrowsViewProps) {
  const { shafts, heads } = useMemo(() => arrowParts(ends, span * HEAD_LENGTH), [ends, span]);
  const colors = useMemo(() => solidColors(shafts, color), [shafts, color]);
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <WideSegments ends={shafts} colors={colors} width={width} />
      <Instances matrices={heads}>
        <coneGeometry args={[0.5, 1, 12]} />
        <meshBasicMaterial color={color} />
      </Instances>
    </group>
  );
}

/**
 * The structure, already rotated into three.js axes: segments colored by role or by
 * `segmentColors`, tubes, the canopy faces, points, a cone on each fixed point and a
 * marker at the origin of each wing without a canopy, with `selected` and `hovered` drawn
 * wider. Render it inside your own `Canvas` when you want custom chrome.
 */
export function Structure({
  run,
  frame,
  theme = DEFAULT_THEME,
  highlight,
  onPick,
  segmentColors,
  selected,
  hovered,
  onSelect,
  onHover,
  onMiss,
}: StructureProps) {
  const { centre, span } = framing(frame);
  const anchorHeight = span / MARKERS_PER_SPAN;
  const root = useRef<THREE.Group>(null);
  const get = useThree((state) => state.get);
  const raycaster = useThree((state) => state.raycaster);
  const picks = Boolean(onPick || onSelect);
  useEffect(() => {
    if (!picks) return;
    raycaster.params.Line2 = { threshold: segmentPickThreshold(theme.scene.line_width) };
  }, [raycaster, picks, theme.scene.line_width]);
  useFrame(({ camera, size }) => {
    if (!picks) return;
    const seen = root.current!.parent!.localToWorld(centre.clone());
    const farthest = camera.position.distanceTo(seen) + span;
    raycaster.params.Points.threshold = PICK_PIXELS * pixelSize(camera, farthest, size.height);
  });

  const colors = theme.structure;
  const { power, tether, pulley, bridle } = colors;
  const { point_size, highlight_width, line_width } = theme.scene;
  const largestPoint = useMemo(
    () => framing(run.frames[0], kitePoints(run)).span * LARGEST_POINT,
    [run],
  );
  const markedSize = Math.max(point_size, highlight_width) * 2;

  const segments = useMemo(() => segmentPositions(run, frame), [run, frame]);
  const roles = useMemo(() => segmentRoles(run.topology), [run]);
  const byRole = useMemo(
    () => roleColors(roles, { power, tether, pulley, bridle }),
    [roles, power, tether, pulley, bridle],
  );
  const drawnColors = segmentColors ?? byRole;
  const marked = [hovered, selected].filter((part) => part != null);
  const markedKey = marked.map(({ kind, name }) => `${kind} ${name}`).join();
  const markedSegments = useMemo(
    () => [...new Set(marked.flatMap((part) => partSegments(run, part)))],
    [run, markedKey],
  );
  const markedEnds = useMemo(
    () => segmentEnds(segments, markedSegments),
    [segments, markedSegments],
  );
  const markedColors = useMemo(
    () =>
      colors.selected
        ? solidColors(markedEnds, colors.selected)
        : segmentEnds(drawnColors, markedSegments),
    [markedEnds, colors.selected, drawnColors, markedSegments],
  );

  const { inflated } = colors;
  const wing = useMemo(
    () => (inflated ? inflatedWing(run, frame, colors, inflated) : null),
    [run, frame, colors, inflated],
  );
  /** The rows of the points and segments drawn: all but those an inflated wing is drawn over. */
  const shown = useMemo(() => partsBeside(run, inflated !== null), [run, inflated]);
  const points = useMemo(() => pointPositions(frame, shown.points), [frame, shown]);
  const markedPoints = useMemo(
    () => marked.flatMap((part) => partPoints(run, part)),
    [run, markedKey],
  );
  const markedPositions = useMemo(
    () => pointPositions(frame, markedPoints),
    [frame, markedPoints],
  );
  const grouped = useMemo(
    () => (highlight ? pointGroups(run, highlight.block).get(highlight.name) ?? [] : []),
    [run, highlight?.block, highlight?.name],
  );
  const groupedPositions = useMemo(() => pointPositions(frame, grouped), [frame, grouped]);

  const flat = useMemo(() => canopyPositions(run, frame), [run, frame]);
  const flatWings = useMemo(() => canopyWings(run), [run]);
  const canopy = wing?.canopy.positions ?? flat;
  const faceWings = wing?.wings ?? flatWings;
  const anchors = useMemo(() => anchorPoints(run.topology), [run]);
  const names = useMemo(
    () => ({
      points: columnValues<string>(run.topology.points, "name"),
      segments: columnValues<string>(run.topology.segments, "name"),
      wings: columnValues<string>(run.topology.wings, "name"),
    }),
    [run],
  );

  const pointsDrawn = useRef<THREE.Points>(null);
  const segmentsDrawn = useRef<LineSegments2>(null);
  const canopyDrawn = useRef<THREE.Mesh>(null);
  /** The part the pointer is on, with the row of the point where it is one. */
  const underPointer = (): Target | undefined => {
    const { camera, size } = get();
    const drawn = [pointsDrawn.current!, segmentsDrawn.current!];
    const hit = nearestHit(raycaster.intersectObjects(drawn, false), camera, size.height);
    if (hit?.index !== undefined) {
      const index = shown.points[hit.index];
      return { part: { kind: "point", name: names.points[index] }, index };
    }
    if (hit?.faceIndex != null) {
      return { part: { kind: "segment", name: names.segments[shown.segments[hit.faceIndex]] } };
    }
    const face = canopyDrawn.current && raycaster.intersectObject(canopyDrawn.current)[0];
    const name = face?.faceIndex != null ? faceWings[face.faceIndex] : undefined;
    return name !== undefined && names.wings.includes(name)
      ? { part: { kind: "wing", name } }
      : undefined;
  };
  const choose = ({ part, index }: Target) => {
    if (index !== undefined) onPick?.(pointPick(run, index));
    onSelect?.(part);
  };
  const pointer = usePointer({ onChoose: choose, onHover, onMiss, drawn: hovered });
  const pointed = picks
    ? pointer(() => {
        const under = underPointer();
        return under && (onSelect || under.index !== undefined) ? under : undefined;
      })
    : {};
  const solid = (part: Part) => (onSelect ? pointer(() => ({ part })) : {});

  const isMarked = (wing: string) =>
    marked.some(({ kind, name }) => kind === "wing" && name === wing);
  const markedCanopy = canopy.filter((_, i) => isMarked(faceWings[Math.floor(i / 9)]));

  return (
    <group ref={root} rotation={Z_UP_TO_Y_UP}>
      <WideSegments
        ends={useMemo(() => segmentEnds(segments, shown.segments), [segments, shown])}
        colors={useMemo(() => segmentEnds(drawnColors, shown.segments), [drawnColors, shown])}
        width={line_width}
        drawn={segmentsDrawn}
        {...pointed}
      />
      <WideSegments
        ends={markedEnds}
        colors={markedColors}
        width={highlight_width}
        renderOrder={1}
      />
      <Tubes run={run} frame={frame} theme={theme} />
      {wing && (
        <mesh>
          <PositionsGeometry positions={wing.tubes.positions} colors={wing.tubes.colors} />
          <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
        </mesh>
      )}
      <Canopy
        positions={canopy}
        color={wing?.canopy.colors ?? colors.canopy}
        theme={theme}
        drawn={canopyDrawn}
        {...pointed}
      />
      <Canopy positions={markedCanopy} color={colors.selected ?? colors.canopy} theme={theme} />
      <PointsView
        positions={points}
        color={colors.point}
        size={point_size}
        largest={largestPoint}
        drawn={pointsDrawn}
        {...pointed}
      />
      <PointsView
        positions={groupedPositions}
        color={colors.highlight}
        size={markedSize}
        hidden={false}
        renderOrder={1}
      />
      <PointsView
        positions={markedPositions}
        color={colors.selected ?? colors.point}
        size={markedSize}
        hidden={false}
        renderOrder={2}
      />
      {anchors.map((index) => (
        <mesh
          key={index}
          position={[frame.x[index], frame.y[index], frame.z[index] + anchorHeight / 2]}
          rotation={[Math.PI / 2, 0, 0]}
          {...solid(pointPart(run, index))}
        >
          <coneGeometry args={[anchorHeight / 2, anchorHeight, 24]} />
          <SolidMaterial
            color={markedPoints.includes(index) ? colors.selected ?? colors.point : colors.anchor}
            theme={theme}
          />
        </mesh>
      ))}
      {names.wings.slice(0, frame.wings.length / 3).map(
        (name, wing) =>
          !faceWings.includes(name) && (
            <mesh
              key={name}
              position={new THREE.Vector3().fromArray(frame.wings, wing * 3)}
              {...solid({ kind: "wing", name })}
            >
              <octahedronGeometry args={[largestPoint]} />
              <SolidMaterial
                color={isMarked(name) ? colors.selected ?? colors.point : colors.canopy}
                theme={theme}
              />
            </mesh>
          ),
      )}
    </group>
  );
}

/** The box around a pose's `points` where given, else around every point, in three.js axes. */
export function frameBox(frame: Frame, points?: number[]): THREE.Box3 {
  const indices = points?.length ? points : Array.from(frame.x.keys());
  const box = new THREE.Box3();
  for (const i of indices) {
    box.expandByPoint(new THREE.Vector3(frame.x[i], frame.z[i], -frame.y[i]));
  }
  return box;
}

/** Camera centre [three.js axes] and scale [m] of `box`: its centre and its longest side. */
export function boxFraming(box: THREE.Box3): { centre: THREE.Vector3; span: number } {
  const { x, y, z } = box.getSize(new THREE.Vector3());
  return { centre: box.getCenter(new THREE.Vector3()), span: Math.max(x, y, z, 1) };
}

/**
 * Camera centre and scale of a pose, in three.js axes, so any run fills the view without
 * the caller knowing the geometry: of its `points` where given, else of every point.
 */
export function framing(frame: Frame, points?: number[]): { centre: THREE.Vector3; span: number } {
  return boxFraming(frameBox(frame, points));
}
