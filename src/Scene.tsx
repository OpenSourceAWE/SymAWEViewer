import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { SceneTheme } from "./settings";
import { Z_UP_TO_Y_UP } from "./Structure";
import { threePoint, viewPoint, type CameraView } from "./view";

/** How far the scene reaches from the camera [m], for a system of size `span` [m]. */
export function sceneDepth(scene: SceneTheme, span: number): number {
  return Math.max(span * 40, (scene.fog?.far ?? 0) * 2);
}

/** How far the grid reaches from the origin [m]: to the fog, or a few spans without one. */
export function gridReach(scene: SceneTheme, span: number): number {
  return scene.fog?.far ?? span * 3;
}

/** The most grid lines drawn either side of the origin, each way. */
const MOST_LINES = 5000;

/**
 * Flat `[x, y, z, ...]` ends of the grid's lines on the ground, in three.js axes, out to
 * `reach` [m] from the origin or `MOST_LINES` lines: the fine lines every `cell_size` and the
 * bold lines every `section_size` apart.
 */
export function gridLines(
  scene: SceneTheme,
  reach: number,
): { cells: Float32Array; sections: Float32Array } {
  const { cell_size, section_size } = scene.grid;
  const cellsPerSection = Math.round(section_size / cell_size);
  const sectionsOut = Math.ceil(Math.min(reach / section_size, MOST_LINES / cellsPerSection));
  const count = sectionsOut * cellsPerSection;
  const end = sectionsOut * section_size;
  const cells: number[] = [];
  const sections: number[] = [];
  for (let i = -count; i <= count; i++) {
    const at = i * cell_size;
    const lines = i % cellsPerSection === 0 ? sections : cells;
    lines.push(at, 0, -end, at, 0, end, -end, 0, at, end, 0, at);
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

/**
 * The kite's path between frames `from` and `to`, in either order, of a flat path in the
 * simulation frame.
 */
export function Trail({ path, from, to, color, width }: {
  path: Float64Array;
  from: number;
  to: number;
  color: string;
  /** [px] */
  width: number;
}) {
  const [first, last] = from <= to ? [from, to] : [to, from];
  const points = useMemo(
    () => Array.from(path.subarray(first * 3, (last + 1) * 3)),
    [path, first, last],
  );
  if (last - first < 1) return null;
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <Line points={points} color={color} lineWidth={width} />
    </group>
  );
}

/** Three.js's orbit controls, as far as the camera rig uses them. */
interface Orbit extends THREE.EventDispatcher<{ change: object }> {
  target: THREE.Vector3;
  update: () => boolean;
}

/**
 * The camera standing where `camera` says, with orbit controls where `orbit` allows them.
 * Following, it is carried along with the kite at `kite` [three.js axes], so it stays at
 * the offset the user orbited or panned to; every move of the user's goes to `onCamera`.
 * A `camera` equal to the one last reported or applied leaves the camera where it is.
 */
export function CameraRig({ camera, kite, orbit, onCamera }: {
  camera: CameraView;
  kite: THREE.Vector3 | null;
  orbit: boolean;
  onCamera: (camera: CameraView) => void;
}) {
  const lens = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as unknown as Orbit | null;
  const ownTarget = useRef(new THREE.Vector3());
  const shown = useRef<{ key: string; controls: Orbit | null } | null>(null);
  const followed = useRef<THREE.Vector3 | null>(null);
  const latest = useRef({ camera, kite, onCamera });
  latest.current = { camera, kite, onCamera };
  const key = JSON.stringify(camera);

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

  return orbit ? <OrbitControls makeDefault /> : null;
}
