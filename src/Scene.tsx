import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef } from "react";
import { useThree } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { framePieces } from "./series";
import type { SceneTheme } from "./settings";
import { Z_UP_TO_Y_UP } from "./Structure";
import { fieldOfView, threePoint, viewPoint, type CameraView } from "./view";

/** How far the scene reaches from the camera [m], for a system of size `span` [m]. */
export function sceneDepth(scene: SceneTheme, span: number): number {
  return Math.max(span * 40, (scene.fog?.far ?? 0) * 2);
}

/** How far the grid reaches from the origin [m]: to the fog, or a few spans without one. */
export function gridReach(scene: SceneTheme, span: number): number {
  return scene.fog?.far ?? span * 3;
}

/**
 * Flat `[x, y, z, ...]` ends of the grid's lines on the ground, in three.js axes, out to
 * `reach` [m] from the origin: the fine lines every `cell_size` and the bold lines every
 * `section_size` apart, each cut into `section_size` long pieces so fog reaches along it.
 */
export function gridLines(
  scene: SceneTheme,
  reach: number,
): { cells: Float32Array; sections: Float32Array } {
  const { cell_size, section_size } = scene.grid;
  const end = Math.ceil(reach / section_size) * section_size;
  const cells: number[] = [];
  const sections: number[] = [];
  for (let i = -Math.round(end / cell_size); i * cell_size <= end; i++) {
    const at = i * cell_size;
    const bold = Math.abs(at / section_size - Math.round(at / section_size)) < 1e-6;
    const lines = bold ? sections : cells;
    for (let from = -end; from < end; from += section_size) {
      const to = from + section_size;
      lines.push(at, 0, from, at, 0, to, from, 0, at, to, 0, at);
    }
  }
  return { cells: Float32Array.from(cells), sections: Float32Array.from(sections) };
}

/** Lines between each pair of points in flat `ends`, in `color` at `opacity`. */
function GridLines({ ends, color, opacity }: {
  ends: Float32Array;
  color: string;
  opacity: number;
}) {
  return (
    <lineSegments>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[ends, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={color} transparent={opacity < 1} opacity={opacity} />
    </lineSegments>
  );
}

/** Ground and grid at zero height, `span` the size of the system [m]. */
export function Ground({ scene, span }: { scene: SceneTheme; span: number }) {
  const reach = gridReach(scene, span);
  const { cells, sections } = useMemo(() => gridLines(scene, reach), [scene, reach]);
  const { grid } = scene;
  return (
    <>
      {scene.ground && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -span * 1e-3, 0]}>
          <circleGeometry args={[sceneDepth(scene, span) / 2, 64]} />
          <meshBasicMaterial color={scene.ground} />
        </mesh>
      )}
      <GridLines ends={cells} color={grid.cell_colour} opacity={1} />
      <GridLines ends={sections} color={grid.section_colour} opacity={grid.section_opacity} />
    </>
  );
}

/** The lights of a `lit` scene; a `flat` one draws every solid in its own colour. */
export function Lights({ scene }: { scene: SceneTheme }) {
  if (scene.lighting === "flat") return null;
  return (
    <>
      <ambientLight intensity={0.9} />
      <directionalLight position={[1, 2, 1]} intensity={1.5} />
    </>
  );
}

/** Flat `[x, y, z, ...]` of a flat path's frames from `from` to `until`, in that order. */
function framesBetween(path: Float64Array, from: number, until: number): number[] {
  const step = until < from ? -1 : 1;
  const points: number[] = [];
  for (let frame = from; frame !== until + step; frame += step) {
    points.push(...path.subarray(frame * 3, frame * 3 + 3));
  }
  return points;
}

interface TrailProps {
  /** Flat path in the simulation frame. */
  path: Float64Array;
  from: number;
  to: number;
  /** `to` where left out. */
  until?: number;
  color: string;
  /** [px] */
  width: number;
}

/** One line of `path` built from frame `from` to frame `until`, and drawn only to `to`. */
function TrailPiece({ path, from, to, until, color, width }: Required<TrailProps>) {
  const line = useRef<ComponentRef<typeof Line>>(null);
  // A path that grows is a longer view of the same buffer, whose frames so far stay the same.
  const points = useMemo(
    () => framesBetween(path, from, until),
    [path.buffer, path.byteOffset, from, until],
  );
  const segments = Math.abs(to - from);
  useLayoutEffect(() => {
    if (line.current) line.current.geometry.instanceCount = segments;
  }, [points, segments]);
  if (segments < 1) return null;
  return <Line ref={line} points={points} color={color} lineWidth={width} />;
}

/**
 * The kite's path from frame `from` to frame `to`, in either order. Its line is built in
 * pieces from `from` as far as `until`: where those stay put as `to` moves each piece is
 * built once, and where `until` grows only the last is built again.
 */
export function Trail({ from, to, until = to, ...line }: TrailProps) {
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      {framePieces(from, until).map(([start, end], piece) => (
        <TrailPiece
          key={piece}
          {...line}
          from={start}
          to={THREE.MathUtils.clamp(to, Math.min(start, end), Math.max(start, end))}
          until={end}
        />
      ))}
    </group>
  );
}

/** Three.js's orbit controls, as far as the camera rig uses them. */
interface Orbit extends THREE.EventDispatcher<{ change: object }> {
  target: THREE.Vector3;
  update: () => boolean;
}

/** How far the camera may orbit down from above its target [rad], short of straight under. */
const LOWEST_ORBIT = Math.PI * 0.95;

/**
 * The camera standing where `camera` says, with orbit controls where `orbit` allows them,
 * zooming towards the pointer. Following, it is carried along with the kite at `kite`
 * [three.js axes], so it stays at the offset the user orbited or panned to; every move of
 * the user's goes to `onCamera`. A `camera` equal to the one last reported or applied
 * leaves the camera where it is.
 */
export function CameraRig({ camera, kite, orbit, onCamera }: {
  camera: CameraView;
  kite: THREE.Vector3 | null;
  orbit: boolean;
  onCamera: (camera: CameraView) => void;
}) {
  const lens = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const aspect = useThree((state) => state.size.width / state.size.height);
  const controls = useThree((state) => state.controls) as unknown as Orbit | null;
  const ownTarget = useRef(new THREE.Vector3());
  const shown = useRef<{ key: string; controls: Orbit | null } | null>(null);
  const followed = useRef<THREE.Vector3 | null>(null);
  const latest = useRef({ camera, kite, onCamera });
  latest.current = { camera, kite, onCamera };
  const key = JSON.stringify(camera);

  useEffect(() => {
    lens.fov = fieldOfView(aspect);
    lens.updateProjectionMatrix();
  }, [aspect, lens]);

  useEffect(() => {
    if (shown.current?.key === key && shown.current.controls === controls) return;
    shown.current = { key, controls };
    const origin = camera.mode === "follow" && kite ? kite : new THREE.Vector3();
    const target = controls?.target ?? ownTarget.current;
    lens.position.copy(threePoint(camera.position).add(origin));
    target.copy(threePoint(camera.target).add(origin));
    lens.lookAt(target);
    followed.current = camera.mode === "follow" ? kite : null;
    controls?.update();
  }, [key, controls, lens]);

  useEffect(() => {
    const last = followed.current;
    if (latest.current.camera.mode !== "follow" || !kite || !last) return;
    const shift = kite.clone().sub(last);
    lens.position.add(shift);
    (controls?.target ?? ownTarget.current).add(shift);
    followed.current = kite;
  }, [kite?.x, kite?.y, kite?.z, controls, lens]);

  useEffect(() => {
    if (!controls) return;
    const report = () => {
      const { camera: given, kite: at, onCamera: tell } = latest.current;
      const origin = given.mode === "follow" && at ? at : new THREE.Vector3();
      const moved: CameraView = {
        mode: given.mode,
        position: viewPoint(lens.position.clone().sub(origin)),
        target: viewPoint(controls.target.clone().sub(origin)),
      };
      const movedKey = JSON.stringify(moved);
      if (movedKey === shown.current?.key) return;
      shown.current = { key: movedKey, controls };
      tell(moved);
    };
    controls.addEventListener("change", report);
    return () => controls.removeEventListener("change", report);
  }, [controls, lens]);

  return orbit ? <OrbitControls makeDefault zoomToCursor maxPolarAngle={LOWEST_ORBIT} /> : null;
}
