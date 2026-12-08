import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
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
  type Frame,
  type Run,
} from "./topology";

/** The simulation frame is z-up; three.js is y-up. */
export const Z_UP_TO_Y_UP: [number, number, number] = [-Math.PI / 2, 0, 0];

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
}

const UP = new THREE.Vector3(0, 1, 0);

/** The width of an arrow's head as a share of its length. */
const HEAD_WIDTH = 0.6;

/** How far from a point a click still picks it, as a share of the run's span. */
const PICK_REACH = 1 / 250;

/** How far beside a segment a click still picks it [px]. */
const PICK_PIXELS = 4;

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
  return pairMatrices(ends, diameters.map((_, i) => i), (i) => diameters[i]);
}

/** A matrix per pair `rows` of flat `ends` placing a unit cylinder `diameter` wide between them. */
function pairMatrices(
  ends: Float32Array,
  rows: number[],
  diameter: (row: number) => number,
): THREE.Matrix4[] {
  return rows.map((row) =>
    spanMatrix(
      new THREE.Vector3().fromArray(ends, row * 6),
      new THREE.Vector3().fromArray(ends, row * 6 + 3),
      diameter(row),
    ),
  );
}

/**
 * For each arrow of `ends`, the matrices placing a unit cylinder as its shaft and a unit
 * cone as its head, which is `headLength` long or half the arrow where that is shorter.
 */
export function arrowMatrices(
  ends: Float32Array,
  shaftDiameter: number,
  headLength: number,
): { shafts: THREE.Matrix4[]; heads: THREE.Matrix4[] } {
  const shafts: THREE.Matrix4[] = [];
  const heads: THREE.Matrix4[] = [];
  for (let i = 0; i < ends.length; i += 6) {
    const start = new THREE.Vector3().fromArray(ends, i);
    const end = new THREE.Vector3().fromArray(ends, i + 3);
    const length = start.distanceTo(end);
    const head = Math.min(headLength, length / 2);
    const neck = start.clone().lerp(end, 1 - head / length);
    shafts.push(spanMatrix(start, neck, shaftDiameter));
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
 * Flat `[r, g, b, ...]` for each segment's two ends, on the scale of `colours` from
 * `-limit` through zero to `+limit` [N]: saturated beyond it, unloaded where unknown.
 */
export function forceColors(
  forces: ArrayLike<number>,
  limit: number,
  colours: Pick<ForceColours, "compression" | "unloaded" | "tension">,
): Float32Array {
  const stops = (poles: string[]) =>
    [colours.unloaded, ...poles].map((hex) => new THREE.Color(hex));
  const tension = stops(colours.tension);
  const compression = stops(colours.compression);
  const out = new Float32Array(forces.length * 6);
  for (let i = 0; i < forces.length; i++) {
    const share = Number.isFinite(forces[i]) ? Math.min(Math.abs(forces[i]) / limit, 1) : 0;
    const color = along(forces[i] < 0 ? compression : tension, share);
    color.toArray(out, i * 6);
    color.toArray(out, i * 6 + 3);
  }
  return out;
}

/** Flat `[r, g, b, ...]` for each segment's two ends, in its role's color. */
function roleColors(
  roles: SegmentRole[],
  palette: Record<SegmentRole, string>,
): Float32Array {
  const out = new Float32Array(roles.length * 6);
  const color = new THREE.Color();
  roles.forEach((role, i) => {
    color.set(palette[role]).toArray(out, i * 6);
    color.toArray(out, i * 6 + 3);
  });
  return out;
}

/** Flat segment `colors` with the two ends of each segment in `rows` in `color` instead. */
function withColor(colors: Float32Array, rows: number[], color: string): Float32Array {
  if (rows.length === 0) return colors;
  const out = colors.slice();
  const linear = new THREE.Color(color);
  for (const row of rows) {
    linear.toArray(out, row * 6);
    linear.toArray(out, row * 6 + 3);
  }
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

function useBufferAttribute(values: Float32Array) {
  return useMemo(() => new THREE.BufferAttribute(values, 3), [values]);
}

/** A solid's material in `color`, flat or lit as `theme` says. */
function SolidMaterial({ color, theme }: { color: string; theme: Theme }) {
  if (theme.scene.lighting === "flat") return <meshBasicMaterial color={color} />;
  return <meshStandardMaterial color={color} roughness={0.6} />;
}

/** Segments `width` [px] wide between flat `ends`, each end in its colour of flat `colors`. */
function WideSegments({ ends, colors, width, onClick }: {
  ends: Float32Array;
  colors: Float32Array;
  width: number;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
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
  return <primitive object={lines} onClick={onClick} />;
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
  const axes = useBufferAttribute(ends);

  if (matrices.length === 0) {
    return (
      <lineSegments>
        <bufferGeometry>
          <primitive attach="attributes-position" object={axes} />
        </bufferGeometry>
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
  /** The scale of the run [m], which the arrows' thickness follows. */
  span: number;
}

/** Arrows between `ends`, already rotated into three.js axes. */
export function ForceArrowsView({ ends, color, span }: ForceArrowsViewProps) {
  const { shafts, heads } = useMemo(
    () => arrowMatrices(ends, span / 600, span / 100),
    [ends, span],
  );
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <Instances matrices={shafts}>
        <cylinderGeometry args={[0.5, 0.5, 1, 8]} />
        <meshBasicMaterial color={color} />
      </Instances>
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
}: StructureProps) {
  const { span } = framing(frame);
  const anchorHeight = span / 40;
  const raycaster = useThree((state) => state.raycaster);
  useEffect(() => {
    raycaster.params.Points.threshold = span * PICK_REACH;
    raycaster.params.Line2 = { threshold: PICK_PIXELS };
  }, [raycaster, span]);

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
  const lineColors = useMemo(
    () => withColor(segmentColors ?? byRole, selectedSegments, highlightColor),
    [segmentColors, byRole, selectedSegments, highlightColor],
  );

  const points = useBufferAttribute(useMemo(() => pointPositions(frame), [frame]));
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
  const litPoints = useBufferAttribute(
    useMemo(() => pointPositions(frame, lit), [frame, lit]),
  );

  const canopy = useBufferAttribute(
    useMemo(() => canopyPositions(run, frame), [run, frame]),
  );
  const anchors = useMemo(() => anchorPoints(run.topology), [run]);
  const names = useMemo(
    () => ({
      points: columnValues<string>(run.topology.points, "name"),
      segments: columnValues<string>(run.topology.segments, "name"),
      wings: columnValues<string>(run.topology.wings, "name"),
    }),
    [run],
  );

  function pickPoint(event: ThreeEvent<MouseEvent>) {
    if (event.index === undefined) return;
    event.stopPropagation();
    onPick?.(pointPick(run, event.index));
    onSelect?.({ kind: "point", name: names.points[event.index] });
  }

  function pickSegment(event: ThreeEvent<MouseEvent>) {
    if (!onSelect || event.faceIndex == null) return;
    event.stopPropagation();
    onSelect({ kind: "segment", name: names.segments[event.faceIndex] });
  }

  const isSelected = (kind: Part["kind"], name: string) =>
    selected?.kind === kind && selected.name === name;

  function pick(part: Part) {
    return (event: ThreeEvent<MouseEvent>) => {
      if (!onSelect) return;
      event.stopPropagation();
      onSelect(part);
    };
  }

  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <WideSegments
        ends={segments}
        colors={lineColors}
        width={theme.scene.line_width}
        onClick={pickSegment}
      />
      <Tubes run={run} frame={frame} theme={theme} />
      {canopy.count > 0 && (
        <mesh key={canopy.count}>
          <bufferGeometry>
            <primitive attach="attributes-position" object={canopy} />
          </bufferGeometry>
          <meshBasicMaterial
            color={colors.canopy}
            side={THREE.DoubleSide}
            transparent
            opacity={colors.canopy_opacity}
            depthWrite={false}
          />
        </mesh>
      )}
      <points onClick={pickPoint}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={points} />
        </bufferGeometry>
        <pointsMaterial
          color={colors.point}
          size={theme.scene.point_size}
          sizeAttenuation={false}
          visible={theme.scene.point_size > 0}
        />
      </points>
      <points key={litPoints.count} renderOrder={1}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={litPoints} />
        </bufferGeometry>
        <pointsMaterial
          color={highlightColor}
          size={Math.max(theme.scene.point_size, theme.scene.line_width) * 2}
          sizeAttenuation={false}
          depthTest={false}
        />
      </points>
      {anchors.map((index) => (
        <mesh
          key={index}
          position={[frame.x[index], frame.y[index], frame.z[index] + anchorHeight / 2]}
          rotation={[Math.PI / 2, 0, 0]}
          onClick={pick(pointPart(run, index))}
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
          onClick={pick({ kind: "wing", name })}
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

/**
 * Camera centre and scale for a pose, in three.js axes, so any run fills the
 * view without the caller knowing the geometry.
 */
export function framing(frame: Frame): { centre: THREE.Vector3; span: number } {
  const max = (v: Float32Array) => v.reduce((a, b) => Math.max(a, b), -Infinity);
  const min = (v: Float32Array) => v.reduce((a, b) => Math.min(a, b), Infinity);
  const centre = new THREE.Vector3(
    (min(frame.x) + max(frame.x)) / 2,
    (min(frame.z) + max(frame.z)) / 2,
    -(min(frame.y) + max(frame.y)) / 2,
  );
  const span = Math.max(
    max(frame.x) - min(frame.x),
    max(frame.y) - min(frame.y),
    max(frame.z) - min(frame.z),
    1,
  );
  return { centre, span };
}
