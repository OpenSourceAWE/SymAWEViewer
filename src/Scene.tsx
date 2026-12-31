import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type ComponentRef,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { fadingLines, TrailMaterial, type TrailFade } from "./materials";
import { framePieces } from "./series";
import type { SceneTheme } from "./settings";
import { Z_UP_TO_Y_UP } from "./Structure";
import { fieldOfView, orthographicZoom, threePoint, viewPoint, type CameraView } from "./view";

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

/** The most pieces a grid line is cut into. */
const MOST_PIECES = 64;

/**
 * Flat `[x, y, z, ...]` ends of the grid's lines on the ground, in three.js axes, out to
 * `reach` [m] from the origin or `MOST_LINES` lines: the fine lines every `cell_size` and the
 * bold lines every `section_size` apart, each cut into pieces a section or more long.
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
  const pieces = Math.min(2 * sectionsOut, MOST_PIECES);
  // A software renderer drops a line that runs on behind the camera, so each is cut up.
  const cuts = Array.from({ length: pieces + 1 }, (_, i) => end * ((2 * i) / pieces - 1));
  const cells: number[] = [];
  const sections: number[] = [];
  for (let i = -count; i <= count; i++) {
    const at = i * cell_size;
    const lines = i % cellsPerSection === 0 ? sections : cells;
    for (let piece = 0; piece < pieces; piece++) {
      const [from, to] = [cuts[piece], cuts[piece + 1]];
      lines.push(at, 0, from, at, 0, to, from, 0, at, to, 0, at);
    }
  }
  return { cells: Float32Array.from(cells), sections: Float32Array.from(sections) };
}

/** How many tiles the grid is cut into along each side. */
const TILES = 8;

/** Lines of the grid that lie together: their flat ends, and the sphere around them. */
export interface GridTile {
  ends: Float32Array;
  bounds: THREE.Sphere;
}

/** The lines between each pair of points in flat `ends`, in tiles, each line in one. */
export function gridTiles(ends: Float32Array): GridTile[] {
  const reach = ends.reduce((most, along) => Math.max(most, Math.abs(along)), 0);
  const tileAt = (along: number) =>
    Math.min(Math.floor(((along / reach + 1) / 2) * TILES), TILES - 1);
  const tiles = new Map<number, number[]>();
  for (let i = 0; i < ends.length; i += 6) {
    const line = ends.subarray(i, i + 6);
    const [x, z] = [(line[0] + line[3]) / 2, (line[2] + line[5]) / 2];
    const tile = tileAt(x) * TILES + tileAt(z);
    if (!tiles.has(tile)) tiles.set(tile, []);
    tiles.get(tile)!.push(...line);
  }
  return [...tiles.values()].map((lines) => {
    const box = new THREE.Box3().setFromArray(lines);
    return { ends: Float32Array.from(lines), bounds: box.getBoundingSphere(new THREE.Sphere()) };
  });
}

/** Those of `tiles`, moved by `place`, in the view of `camera` and nearer to it than `fade` [m]. */
export function tilesInView(
  tiles: GridTile[],
  place: THREE.Matrix4,
  camera: THREE.Camera,
  fade: number | null,
): GridTile[] {
  const { projectionMatrix, matrixWorldInverse, matrixWorld } = camera;
  const view = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(projectionMatrix, matrixWorldInverse),
  );
  const eye = new THREE.Vector3().setFromMatrixPosition(matrixWorld);
  return tiles.filter((tile) => {
    const bounds = tile.bounds.clone().applyMatrix4(place);
    return view.intersectsSphere(bounds) && (fade === null || bounds.distanceToPoint(eye) < fade);
  });
}

/**
 * Lines between each pair of points in flat `ends`, faded out `fade` m from the camera, of
 * which only the tiles it sees are drawn, before anything see-through.
 */
function GridLines({ ends, color, opacity, fade }: {
  ends: Float32Array;
  color: string;
  opacity: number;
  fade: number | null;
}) {
  const material = useMemo(() => fadingLines(color, opacity, fade), [color, opacity, fade]);
  useEffect(() => () => material.dispose(), [material]);
  const tiles = useMemo(() => gridTiles(ends), [ends]);
  const seen = useMemo(() => new THREE.BufferAttribute(new Float32Array(ends.length), 3), [ends]);
  const lines = useRef<THREE.LineSegments>(null);
  const held = useRef<GridTile[]>(null);
  useFrame(({ camera }) => {
    camera.updateMatrixWorld();
    const { geometry, matrixWorld } = lines.current!;
    const inView = tilesInView(tiles, matrixWorld, camera, fade);
    const { current } = held;
    if (current?.length === inView.length && inView.every((tile, i) => tile === current[i])) return;
    held.current = inView;
    let filled = 0;
    for (const tile of inView) {
      seen.array.set(tile.ends, filled);
      filled += tile.ends.length;
    }
    seen.addUpdateRange(0, filled);
    seen.needsUpdate = true;
    geometry.setDrawRange(0, filled / 3);
  });
  return (
    <lineSegments ref={lines} material={material} frustumCulled={false} renderOrder={-1}>
      <bufferGeometry>
        <primitive attach="attributes-position" object={seen} />
      </bufferGeometry>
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
      <GridLines ends={cells} color={grid.cell_colour} opacity={1} fade={grid.fade} />
      <GridLines
        ends={sections}
        color={grid.section_colour}
        opacity={grid.section_opacity}
        fade={grid.fade}
      />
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
  /** The frame it starts in. */
  from: number;
  /** The frame the kite is in. */
  to: number;
  /** The frame the line is built as far as. */
  until: number;
  fade: TrailFade;
  color: string;
  /** [px] */
  width: number;
}

/** One line of `path` built from frame `from` to frame `until`, and drawn only to `to`. */
function TrailPiece({ path, from, to, until, fade, color, width, renderOrder }: TrailProps & {
  renderOrder: number;
}) {
  // A path that grows is a longer view of the same buffer, whose frames so far stay the same.
  const geometry = useMemo(
    () => new LineGeometry().setPositions(framesBetween(path, until, from)),
    [path.buffer, path.byteOffset, from, until],
  );
  const material = useMemo(() => new TrailMaterial({ color, linewidth: width }), [color, width]);
  const line = useMemo(() => new Line2(geometry, material), [geometry, material]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  const behind = until < from ? until - to : to - until;
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    material.place(behind, fade);
    invalidate();
  }, [material, behind, fade, invalidate]);
  const reached = until < from ? to < from : to > from;
  return <primitive object={line} visible={reached} renderOrder={renderOrder} />;
}

/**
 * The path of the kite in frame `to` from frame `from` on, in either order, faded as `fade`
 * says. Its line is built in pieces from `from` as far as `until`: where those stay put as
 * `to` moves each piece is built once, and where `until` grows only the last is built again.
 */
export function Trail({ from, until, ...line }: TrailProps) {
  const pieces = framePieces(from, until);
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      {pieces.map(([start, end], piece) => (
        <TrailPiece
          key={piece}
          {...line}
          from={start}
          until={end}
          // The newest first, between the grid and the rest of what is see-through.
          renderOrder={-1 / (pieces.length - piece + 1)}
        />
      ))}
    </group>
  );
}

/** The whole of a flat `path` in the simulation frame, `width` px wide. */
export function PathLine({ path, color, width }: {
  path: Float64Array;
  color: string;
  width: number;
}) {
  const points = useMemo(() => Array.from(path), [path]);
  return (
    <group rotation={Z_UP_TO_Y_UP}>
      {points.length > 3 && <Line points={points} color={color} lineWidth={width} />}
    </group>
  );
}

/** How far the camera may orbit down from above its target [rad], short of straight under. */
const LOWEST_ORBIT = Math.PI * 0.95;

/** The controls `ViewControls` mounts, as its `ref` holds them. */
export type Controls = ComponentRef<typeof OrbitControls>;

/** Stands the camera of `controls` at `position`, looking at `target`, and ends its glide. */
export function standAt(controls: Controls, position: THREE.Vector3, target: THREE.Vector3) {
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
  controls.object.position.copy(position);
  controls.target.copy(target);
  controls.update();
}

/**
 * Orbit controls zooming towards the pointer. On a touch screen a sideways drag turns the
 * view and a pinch zooms it, while a vertical swipe scrolls the page and leaves the view be.
 */
export function ViewControls(props: ComponentProps<typeof OrbitControls>) {
  const surface = useThree(({ events, gl }) => (events.connected || gl.domElement) as HTMLElement);
  const controls = useThree((state) => state.controls) as Controls | null;
  useEffect(() => {
    if (!controls) return;
    // Connecting, the controls have just claimed every touch with "none".
    surface.style.touchAction = "pan-y";
    const pressedFrom = new THREE.Vector3();
    const press = ({ isPrimary }: PointerEvent) => {
      if (isPrimary) pressedFrom.copy(controls.object.position).sub(controls.target);
    };
    // The browser cancels a touch it scrolls the page with, after its first moves.
    const giveBack = () => {
      const target = controls.target.clone();
      standAt(controls, pressedFrom.clone().add(target), target);
    };
    surface.addEventListener("pointerdown", press);
    surface.addEventListener("pointercancel", giveBack);
    return () => {
      surface.removeEventListener("pointerdown", press);
      surface.removeEventListener("pointercancel", giveBack);
    };
  }, [controls, surface]);
  return <OrbitControls makeDefault zoomToCursor domElement={surface} {...props} />;
}

/** Where the rig has put the lens, and by what. */
interface Placement {
  /** The camera last asked for, as JSON. */
  asked: string;
  mode: CameraView["mode"];
  /** What the camera is measured from: the kite it has been carried to, or the origin. */
  origin: THREE.Vector3;
}

/**
 * The camera standing where `camera` says, with the controls that move it. Following, it is
 * carried to the kite at `kite` [three.js axes] in the commit that draws the kite there, so
 * it stays at the offset the user orbited or panned to. Every move of the user's goes to
 * `onCamera`, and a `camera` that is one of those coming back leaves the lens where it has
 * since got to.
 */
export function CameraRig({ camera, kite, onCamera }: {
  camera: CameraView;
  kite: THREE.Vector3 | null;
  onCamera: (camera: CameraView) => void;
}) {
  const lens = useThree((state) => state.camera) as THREE.PerspectiveCamera | THREE.OrthographicCamera;
  const { width, height } = useThree((state) => state.size);
  const aspect = width / height;
  const controls = useRef<Controls>(null);
  /** None while the lens is on its way to a new place, whose steps are not reported. */
  const placed = useRef<Placement | null>(null);
  /** The cameras reported that have not come back, as JSON, oldest first. */
  const reported = useRef<string[]>([]);
  const tell = useRef(onCamera);
  tell.current = onCamera;
  const asked = JSON.stringify(camera);

  /** The size of the view the lens was last fitted to. */
  const fitted = useRef({ width, height });

  useLayoutEffect(() => {
    if (lens instanceof THREE.PerspectiveCamera) lens.fov = fieldOfView(aspect);
    else {
      const { width: before, height: high } = fitted.current;
      lens.zoom *= Math.min(width, height) / Math.min(before, high);
    }
    fitted.current = { width, height };
    lens.updateProjectionMatrix();
  }, [width, height, lens]);

  useLayoutEffect(() => {
    const { mode } = camera;
    const origin = mode === "follow" && kite ? kite : new THREE.Vector3();
    const orbiting = controls.current!;
    const { target } = orbiting;
    const last = placed.current;
    const returned = reported.current.indexOf(asked) + 1;
    if (last && (asked === last.asked || returned > 0)) {
      reported.current.splice(0, returned);
      const shift = origin.clone().sub(last.origin);
      lens.position.add(shift);
      target.add(shift);
      placed.current = { asked, mode, origin };
    } else {
      placed.current = null;
      reported.current = [];
      if (lens instanceof THREE.OrthographicCamera) {
        const distance = threePoint(camera.position).distanceTo(threePoint(camera.target));
        lens.zoom = orthographicZoom({ width, height }, distance);
        lens.updateProjectionMatrix();
      }
      standAt(
        orbiting,
        threePoint(camera.position).add(origin),
        threePoint(camera.target).add(origin),
      );
      placed.current = { asked, mode, origin };
    }
    lens.updateMatrixWorld();
  }, [asked, kite?.x, kite?.y, kite?.z, lens]);

  useEffect(() => {
    const orbiting = controls.current!;
    const report = () => {
      if (!placed.current) return;
      const { asked, mode, origin } = placed.current;
      const from = lens.position.clone().sub(orbiting.target);
      // An orthographic lens zooms where it stands; its view stands where a perspective one would.
      if (lens instanceof THREE.OrthographicCamera)
        from.setLength(orthographicZoom(fitted.current, 1) / lens.zoom);
      const moved: CameraView = {
        mode,
        position: viewPoint(from.add(orbiting.target).sub(origin)),
        target: viewPoint(orbiting.target.clone().sub(origin)),
      };
      const standing = JSON.stringify(moved);
      if (standing === (reported.current.at(-1) ?? asked)) return;
      reported.current.push(standing);
      tell.current(moved);
    };
    orbiting.addEventListener("change", report);
    return () => orbiting.removeEventListener("change", report);
  }, [lens]);

  return <ViewControls ref={controls} maxPolarAngle={LOWEST_ORBIT} />;
}
