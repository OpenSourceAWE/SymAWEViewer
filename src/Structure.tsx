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
import {
  anchorPoints,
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
import { DEFAULT_THEME, type ForceColours, type Theme } from "./settings";
import {
  canopyPositions,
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
  /** The part drawn in the highlight color. */
  selected?: Part | null;
  /** Called with the point, segment, wing or winch under a click. */
  onSelect?: (part: Part) => void;
  /** Called on a click that picks no part. */
  onMiss?: () => void;
  /** Height of an anchor cone [m], a wing marker a third of it; by default from the span. */
  markerHeight?: number;
}

const UP = new THREE.Vector3(0, 1, 0);

/** How many anchor cone heights a structure spans, where its caller sets no height. */
export const MARKERS_PER_SPAN = 40;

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

/**
 * `press(pick)` makes a part's pointer-down handler, where `pick` gives what a click there
 * does, or undefined to leave the press to what lies behind. A click on the canvas then
 * does that, even where a playing flight has moved the part away by the release, or
 * `onMiss` where it pressed no part. A click moves at most `CLICK_SLOP`.
 */
function usePress(onMiss?: () => void) {
  const gl = useThree((state) => state.gl);
  const down = useRef<PointerEvent | null>(null);
  const pressed = useRef<{ act: () => void; down: Event } | null>(null);
  const miss = useRef(onMiss);
  miss.current = onMiss;
  useEffect(() => {
    const canvas = gl.domElement;
    const record = (event: PointerEvent) => (down.current = event);
    const release = (event: PointerEvent) => {
      const start = down.current;
      if (!start) return;
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > CLICK_SLOP)
        return;
      if (pressed.current?.down === start) pressed.current.act();
      else miss.current?.();
    };
    canvas.addEventListener("pointerdown", record);
    canvas.addEventListener("pointerup", release);
    return () => {
      canvas.removeEventListener("pointerdown", record);
      canvas.removeEventListener("pointerup", release);
    };
  }, [gl]);
  return (pick: () => (() => void) | undefined) => (event: ThreeEvent<PointerEvent>) => {
    const act = pick();
    if (!act) return;
    event.stopPropagation();
    pressed.current = { act, down: event.nativeEvent };
  };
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

/** The ends of the segments in `rows`, out of the flat `ends` of every segment. */
function segmentEnds(ends: Float32Array, rows: number[]): Float32Array {
  const out = new Float32Array(rows.length * 6);
  rows.forEach((row, i) => out.set(ends.subarray(row * 6, row * 6 + 6), i * 6));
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

/** A geometry at flat `positions`, its bounds moving with them. */
function PositionsGeometry({ positions }: { positions: Float32Array }) {
  const geometry = useRef<THREE.BufferGeometry>(null);
  const attribute = useMemo(() => new THREE.BufferAttribute(positions, 3), [positions]);
  useLayoutEffect(() => geometry.current!.computeBoundingSphere(), [attribute]);
  return (
    <bufferGeometry ref={geometry}>
      <primitive attach="attributes-position" object={attribute} />
    </bufferGeometry>
  );
}

/** A solid's material in `color`, flat or lit as `theme` says. */
function SolidMaterial({ color, theme }: { color: string; theme: Theme }) {
  if (theme.scene.lighting === "flat") return <meshBasicMaterial color={color} />;
  return <meshStandardMaterial color={color} roughness={0.6} />;
}

/**
 * Segments `width` [px] wide between flat `ends`, each end in its colour of flat `colors`,
 * drawn after anything of a lower `renderOrder`.
 */
function WideSegments({ ends, colors, width, renderOrder, drawn, onPointerDown }: {
  ends: Float32Array;
  colors: Float32Array;
  width: number;
  renderOrder?: number;
  /** Set to the drawn lines, to cast a ray at. */
  drawn?: RefObject<LineSegments2 | null>;
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void;
}) {
  const lines = useMemo(
    () =>
      new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ vertexColors: true })),
    [],
  );
  useLayoutEffect(() => {
    lines.geometry.setPositions(ends);
    lines.geometry.setColors(colors);
  }, [lines, ends, colors]);
  useLayoutEffect(() => {
    lines.material.linewidth = width;
  }, [lines, width]);
  useEffect(
    () => () => {
      lines.geometry.dispose();
      lines.material.dispose();
    },
    [lines],
  );
  return (
    <primitive
      ref={drawn}
      object={lines}
      renderOrder={renderOrder}
      onPointerDown={onPointerDown}
    />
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
 * marker on each wing origin, with `selected` in the highlight color. Render it
 * inside your own `Canvas` when you want custom chrome.
 */
export function Structure({
  run,
  frame,
  theme = DEFAULT_THEME,
  highlight,
  onPick,
  segmentColors,
  selected,
  onSelect,
  onMiss,
  markerHeight,
}: StructureProps) {
  const { centre, span } = framing(frame);
  const anchorHeight = markerHeight ?? span / MARKERS_PER_SPAN;
  const get = useThree((state) => state.get);
  const raycaster = useThree((state) => state.raycaster);
  const picks = Boolean(onPick || onSelect);
  useEffect(() => {
    if (!picks) return;
    raycaster.params.Line2 = { threshold: segmentPickThreshold(theme.scene.line_width) };
  }, [raycaster, picks, theme.scene.line_width]);
  useFrame(({ camera, size }) => {
    if (!picks) return;
    const farthest = camera.position.distanceTo(centre) + span;
    raycaster.params.Points.threshold = PICK_PIXELS * pixelSize(camera, farthest, size.height);
  });
  const press = usePress(onMiss);

  const colors = theme.structure;
  const { power, tether, pulley, bridle, highlight: highlightColor } = colors;

  const segments = useMemo(() => segmentPositions(run, frame), [run, frame]);
  const roles = useMemo(() => segmentRoles(run.topology), [run]);
  const byRole = useMemo(
    () => roleColors(roles, { power, tether, pulley, bridle }),
    [roles, power, tether, pulley, bridle],
  );
  const selectedSegments = useMemo(
    () => (selected ? partSegments(run, selected) : []),
    [run, selected?.kind, selected?.name],
  );
  const selectedEnds = useMemo(
    () => segmentEnds(segments, selectedSegments),
    [segments, selectedSegments],
  );
  const selectedColors = useMemo(
    () => solidColors(selectedEnds, highlightColor),
    [selectedEnds, highlightColor],
  );

  const points = useMemo(() => pointPositions(frame), [frame]);
  const selectedPoints = useMemo(
    () => (selected ? partPoints(run, selected) : []),
    [run, selected?.kind, selected?.name],
  );
  const lit = useMemo(
    () => [
      ...(highlight ? pointGroups(run, highlight.block).get(highlight.name) ?? [] : []),
      ...selectedPoints,
    ],
    [run, highlight?.block, highlight?.name, selectedPoints],
  );
  const litPoints = useMemo(() => pointPositions(frame, lit), [frame, lit]);

  const canopy = useMemo(() => canopyPositions(run, frame), [run, frame]);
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
  const pickNearest = picks ? press(() => {
    const { camera, size } = get();
    const drawn = [pointsDrawn.current!, segmentsDrawn.current!];
    const hit = nearestHit(raycaster.intersectObjects(drawn, false), camera, size.height);
    if (hit?.index !== undefined) {
      const { index } = hit;
      return () => {
        onPick?.(pointPick(run, index));
        onSelect?.({ kind: "point", name: names.points[index] });
      };
    }
    const row = hit?.faceIndex;
    if (row == null || !onSelect) return undefined;
    return () => onSelect({ kind: "segment", name: names.segments[row] });
  }) : undefined;
  const pick = (part: Part) => onSelect && press(() => () => onSelect(part));

  const isSelected = (kind: Part["kind"], name: string) =>
    selected?.kind === kind && selected.name === name;

  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <WideSegments
        ends={segments}
        colors={segmentColors ?? byRole}
        width={theme.scene.line_width}
        drawn={segmentsDrawn}
        onPointerDown={pickNearest}
      />
      <WideSegments
        ends={selectedEnds}
        colors={selectedColors}
        width={theme.scene.highlight_width}
        renderOrder={1}
      />
      <Tubes run={run} frame={frame} theme={theme} />
      {canopy.length > 0 && (
        <mesh key={canopy.length}>
          <PositionsGeometry positions={canopy} />
          <meshBasicMaterial
            color={colors.canopy}
            side={THREE.DoubleSide}
            transparent
            opacity={colors.canopy_opacity}
            depthWrite={false}
          />
        </mesh>
      )}
      <points ref={pointsDrawn} onPointerDown={pickNearest}>
        <PositionsGeometry positions={points} />
        <pointsMaterial
          color={colors.point}
          size={theme.scene.point_size}
          sizeAttenuation={false}
          visible={theme.scene.point_size > 0}
        />
      </points>
      <points key={litPoints.length} renderOrder={1}>
        <PositionsGeometry positions={litPoints} />
        <pointsMaterial
          color={highlightColor}
          size={Math.max(theme.scene.point_size, theme.scene.highlight_width) * 2}
          sizeAttenuation={false}
          depthTest={false}
        />
      </points>
      {anchors.map((index) => (
        <mesh
          key={index}
          position={[frame.x[index], frame.y[index], frame.z[index] + anchorHeight / 2]}
          rotation={[Math.PI / 2, 0, 0]}
          onPointerDown={pick(pointPart(run, index))}
        >
          <coneGeometry args={[anchorHeight / 2, anchorHeight, 24]} />
          <SolidMaterial
            color={selectedPoints.includes(index) ? highlightColor : colors.anchor}
            theme={theme}
          />
        </mesh>
      ))}
      {names.wings.slice(0, frame.wings.length / 3).map((name, wing) => (
        <mesh
          key={name}
          position={new THREE.Vector3().fromArray(frame.wings, wing * 3)}
          onPointerDown={pick({ kind: "wing", name })}
        >
          <octahedronGeometry args={[anchorHeight / 3]} />
          <SolidMaterial
            color={isSelected("wing", name) ? highlightColor : colors.canopy}
            theme={theme}
          />
        </mesh>
      ))}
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
