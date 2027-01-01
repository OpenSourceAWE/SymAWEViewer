import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import type { ForcesShown } from "./ForceControls";
import { useStillOffScreen } from "./onScreen";
import { eightBehind, reversedLoops, type Loop } from "./eights";
import type { TrailFade } from "./materials";
import { trailStart } from "./playback";
import { useDrawnFrame, type Playhead } from "./playhead";
import { kitePoints } from "./parts";
import { arrowEnds, arrowScale, LONGEST_ARROW_SHARE, timeAt, type ForceArrows } from "./quantities";
import { ReferenceGhost } from "./ReferenceView";
import { Ground, Lights, sceneDepth, Trail } from "./Scene";
import type { Controls, Theme } from "./settings";
import { ForceArrowsView, framing, pixelSize, Structure, type StructureMarks } from "./Structure";
import type { ColouredReference } from "./TimePanel";
import { poseAt, type Run } from "./run";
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
  /** The time of each frame so far. */
  times: Float64Array;
  /** The kite's position in each frame so far; none without a kite. */
  path?: Float64Array;
  /** The loops the kite has flown so far, two to an eight. */
  loops: Loop[];
}

/** What every view of a run draws, and how. */
export interface RunPicture {
  now: DrawnRun;
  theme: Theme;
  /** Whether the kite's trail is drawn. */
  trail: boolean;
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

/** The least length on screen of the longest arrow of a force [px], however far the camera is. */
const LEAST_ARROW = 70;

/** How far the arrows' length may be from the one wanted before it changes, as a share. */
const ARROW_SLACK = 0.03;

/** The arrows of `force` at `frame`, to the scale of a kite of `span` [m], or longer where they would be too small to see. */
export function RunArrows({ run, force, frame, span, theme }: {
  run: Run;
  force: ForceArrows;
  frame: number;
  span: number;
  theme: Theme;
}) {
  const group = useRef<THREE.Group>(null);
  const [stretch, setStretch] = useState(1);
  const kite = useMemo(() => framing(poseAt(run, frame), kitePoints(run)).centre, [run, frame]);
  useFrame(({ camera, size }) => {
    const distance = camera.position.distanceTo(group.current!.localToWorld(kite.clone()));
    const least = LEAST_ARROW * pixelSize(camera, distance, size.height);
    const wanted = Math.max(1, least / (span * LONGEST_ARROW_SHARE));
    if (Math.abs(wanted / stretch - 1) > ARROW_SLACK) setStretch(wanted);
  });
  return (
    <group ref={group}>
      <ForceArrowsView
        ends={arrowEnds(run, force, frame, arrowScale(force, span) * stretch)}
        color={theme.forces[force.key]}
        width={theme.forces.arrow_width}
        span={span * stretch}
      />
    </group>
  );
}

/**
 * How the trail of a kite at `frame` fades: full strength over the last eight, or the one
 * ahead playing `backwards`, then over half as much again down to `faded` of it.
 */
function trailFade(
  { loops, times }: DrawnRun,
  frame: number,
  backwards: boolean,
  faded: number,
): TrailFade {
  const full = backwards
    ? eightBehind(reversedLoops(loops), 1 - times.length, -frame)
    : eightBehind(loops, 0, frame);
  return { full, faint: 1.5 * full + 1, faded };
}

/** The `Canvas` props drawing `picture` in `projection`: its lens, and a stencil for the trail. */
export function canvasProps({ theme, now }: RunPicture, projection: Controls["projection"]) {
  const depth = sceneDepth(theme.scene, now.span);
  const orthographic = projection === "orthographic";
  return {
    gl: { stencil: true },
    orthographic,
    camera: orthographic
      ? { near: -depth, far: depth }
      : { fov: FIELD_OF_VIEW, near: 0.1, far: depth },
  };
}

/**
 * What a canvas holds to draw a run at `frame`, which may lie between two, moved by `place`
 * where given: sky, ground, structure, force arrows, trail and references.
 */
export function RunScene({ picture, frame, place }: {
  picture: RunPicture;
  frame: number;
  place?: Place;
}) {
  const { now, theme, trail, cleared, backwards, marks, shownForces, references } = picture;
  const { scene } = theme;
  const { run, span, kiteSpan, times, path } = now;
  const { seconds } = scene.trail;
  const [before, after] = [Math.floor(frame), Math.ceil(frame)];
  const [passed, next, end] = backwards ? [after, before, 0] : [before, after, times.length - 1];
  const trailFrom = trailStart(times, cleared, passed, seconds, backwards);
  const pose = useMemo(() => poseAt(run, frame), [run, frame]);
  return (
    <>
      <color attach="background" args={[scene.sky]} />
      {scene.fog && <fog attach="fog" args={[scene.sky, scene.fog.near, scene.fog.far]} />}
      <Lights scene={scene} />
      <Placed place={place}>
        <Structure run={run} frame={pose} theme={theme} {...marks} />
        {now.arrows
          .filter(({ key }) => shownForces[key])
          .map((force) => (
            <RunArrows key={force.key} run={run} force={force} frame={frame} span={kiteSpan} theme={theme} />
          ))}
        {trail && path && (
          <Trail
            path={path}
            from={trailFrom}
            until={seconds === null ? end : next}
            to={frame}
            fade={trailFade(now, frame, backwards, scene.trail.faded)}
            color={scene.trail.colour}
            width={scene.trail.width}
          />
        )}
        {references.map(({ reference, colour }) => (
          <ReferenceGhost
            key={reference.name}
            reference={reference}
            colour={colour}
            time={timeAt(times, frame)}
            theme={theme}
            kiteSpan={kiteSpan}
          />
        ))}
        <Ground scene={scene} span={span} />
      </Placed>
    </>
  );
}

/**
 * The 3D picture of a run where `playhead` stands, moved by what `places` gives for that frame.
 * `children` give what stays unmoved, such as the camera's controls. It is drawn when it
 * changes, and stands still while it is off the screen.
 */
export function RunCanvas({ picture, playhead, places, projection = "perspective", onDoubleClick, children }: {
  picture: RunPicture;
  playhead: Playhead;
  places?: (frame: number) => Place;
  projection?: Controls["projection"];
  /** Called on a double-click; none to ignore it. */
  onDoubleClick?: () => void;
  children: (frame: number) => ReactNode;
}) {
  const frame = useDrawnFrame(playhead);
  const place = useMemo(() => places?.(frame), [places, frame]);
  const [canvas, still] = useStillOffScreen<HTMLCanvasElement>();
  return still(
    <Canvas
      key={projection}
      ref={canvas}
      flat
      frameloop="demand"
      {...canvasProps(picture, projection)}
      onDoubleClick={onDoubleClick}
    >
      <RunScene picture={picture} frame={frame} place={place} />
      {children(frame)}
    </Canvas>,
  );
}
