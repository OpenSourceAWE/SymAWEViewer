import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import type { ForcesShown } from "./ForceControls";
import { useStillOffScreen } from "./onScreen";
import { trailStart } from "./playback";
import { arrowEnds, type ForceArrows } from "./quantities";
import { ReferenceGhost } from "./ReferenceView";
import { Ground, Lights, sceneDepth, Trail } from "./Scene";
import type { Theme } from "./settings";
import { ForceArrowsView, Structure, type StructureMarks } from "./Structure";
import type { ColouredReference } from "./TimePanel";
import type { Run } from "./run";
import { FIELD_OF_VIEW } from "./view";

/** A run and what drawing it takes. */
export interface DrawnRun {
  run: Run;
  /** The size of the whole system [m]. */
  span: number;
  /** The span of the kite [m]. */
  kiteSpan: number;
  /** The forces drawn as arrows of which one so far is not zero. */
  arrows: ForceArrows[];
  metresPerNewton: number;
  /** The time of each frame so far. */
  times: Float64Array;
  /** The kite's position in each frame so far; none without a kite. */
  path?: Float64Array;
}

/** What every view of a run draws at `frame`, and how. */
export interface RunPicture {
  now: DrawnRun;
  theme: Theme;
  frame: number;
  /** The frame the trail was last cleared at, by a seek. */
  cleared: number;
  /** Whether the run plays backwards, so the trail lies ahead of the cursor in time. */
  backwards: boolean;
  /** What the structure highlights and colours, and what a click on it does. */
  marks: StructureMarks;
  shownForces: ForcesShown;
  /** The references drawn beside the run. */
  references: ColouredReference[];
}

/** The rigid move [three.js axes] from the world into the frame a view is drawn in. */
export interface Place {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/**
 * `children` moved by `place`. Asks for a drawing after each commit and once a lost graphics
 * context is restored; the pointer finds the parts where the last commit put them, drawn or not.
 */
function Placed({ place, children }: { place?: Place; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    group.current!.updateMatrixWorld();
    invalidate();
  });
  useEffect(() => {
    const redraw = () => invalidate();
    canvas.addEventListener("webglcontextrestored", redraw);
    return () => canvas.removeEventListener("webglcontextrestored", redraw);
  }, [canvas, invalidate]);
  return (
    <group ref={group} {...place}>
      {children}
    </group>
  );
}

/**
 * The 3D picture of a run at one frame, moved by `place` where given: sky, ground, structure,
 * force arrows, trail and references. `children` stay unmoved, such as the camera's controls.
 * It is drawn when it changes, and stands still while it is off the screen.
 */
export function RunCanvas({ picture, place, onDoubleClick, children }: {
  picture: RunPicture;
  place?: Place;
  /** Called on a double-click; none to ignore it. */
  onDoubleClick?: () => void;
  children: ReactNode;
}) {
  const { now, theme, frame, cleared, backwards, marks, shownForces, references } = picture;
  const { scene } = theme;
  const { run, span, kiteSpan, metresPerNewton, times, path } = now;
  const { seconds } = scene.trail;
  const trailFrom = trailStart(times, cleared, frame, seconds, backwards);
  const trailUntil = seconds === null ? (backwards ? 0 : times.length - 1) : frame;
  const [canvas, still] = useStillOffScreen<HTMLCanvasElement>();
  return still(
    <Canvas
      ref={canvas}
      flat
      frameloop="demand"
      camera={{ fov: FIELD_OF_VIEW, near: 0.1, far: sceneDepth(scene, span) }}
      onDoubleClick={onDoubleClick}
    >
      <color attach="background" args={[scene.sky]} />
      {scene.fog && <fog attach="fog" args={[scene.sky, scene.fog.near, scene.fog.far]} />}
      <Lights scene={scene} />
      <Placed place={place}>
        <Structure run={run} frame={run.frames[frame]} theme={theme} {...marks} />
        {now.arrows
          .filter(({ key }) => shownForces[key])
          .map((force) => (
            <ForceArrowsView
              key={force.key}
              ends={arrowEnds(run, force, frame, metresPerNewton)}
              color={theme.forces[force.key]}
              width={theme.forces.arrow_width}
              span={kiteSpan}
            />
          ))}
        {path && (
          <Trail
            path={path}
            from={trailFrom}
            until={trailUntil}
            to={frame}
            color={scene.trail.colour}
            width={scene.trail.width}
          />
        )}
        {references.map(({ reference, colour }) => (
          <ReferenceGhost
            key={reference.name}
            reference={reference}
            colour={colour}
            time={times[frame]}
            theme={theme}
            kiteSpan={kiteSpan}
          />
        ))}
        <Ground scene={scene} span={span} />
      </Placed>
      {children}
    </Canvas>,
  );
}
