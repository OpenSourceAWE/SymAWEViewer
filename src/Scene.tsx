import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { SceneTheme } from "./settings";
import { Z_UP_TO_Y_UP } from "./Structure";

/** The point at `frame` of a flat `[x, y, z, ...]` simulation-frame path, in three.js axes. */
export function pathPoint(path: Float32Array, frame: number): THREE.Vector3 {
  return new THREE.Vector3(path[frame * 3], path[frame * 3 + 2], -path[frame * 3 + 1]);
}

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

/** The kite's path from frame `from` to frame `to`, of a flat path in the simulation frame. */
export function Trail({ path, from, to, color, width }: {
  path: Float32Array;
  from: number;
  to: number;
  color: string;
  /** [px] */
  width: number;
}) {
  const points = useMemo(() => Array.from(path.subarray(from * 3, (to + 1) * 3)), [path, from, to]);
  if (to - from < 1) return null;
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      <Line points={points} color={color} lineWidth={width} />
    </group>
  );
}

/**
 * How far to move the camera and its target as the followed kite moves from `last` to
 * `kite`: by the kite's own step, or onto the kite where following has just started.
 */
export function followShift(
  target: THREE.Vector3,
  kite: THREE.Vector3,
  last: THREE.Vector3 | null,
): THREE.Vector3 {
  return kite.clone().sub(last ?? target);
}

/**
 * Orbit controls round `centre`, where `orbit` allows them, and, given `follow`, the
 * camera and its target carried along with the kite at that point, so it stays in view
 * at the offset the user orbited or panned to.
 */
export function CameraRig({ centre, follow, orbit }: {
  centre: THREE.Vector3;
  follow: THREE.Vector3 | null;
  orbit: boolean;
}) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as { target: THREE.Vector3 } | null;
  const target = useRef(centre.clone());
  const followed = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    const aim = controls?.target ?? target.current;
    if (follow) {
      const shift = followShift(aim, follow, followed.current);
      camera.position.add(shift);
      aim.add(shift);
    }
    followed.current = follow;
    camera.lookAt(aim);
  }, [follow?.x, follow?.y, follow?.z, camera, controls]);

  return orbit ? <OrbitControls target={centre} makeDefault /> : null;
}
