import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { buttonStyle, labelStyle } from "./chrome";
import { kitePoints } from "./parts";
import { quaternionAt, type Quaternion } from "./quantities";
import { Lights, standAt, ViewControls, type Controls } from "./Scene";
import type { Theme } from "./settings";
import { framing, MARKERS_PER_SPAN, Structure, type StructureMarks } from "./Structure";
import type { Frame, Run } from "./run";
import { threePoint } from "./view";

/**
 * `frame` in the frame of its first wing, whose KA to ENU orientation is `quaternion`:
 * origin at the wing's origin, x from the leading edge back, y along the span, z up.
 */
export function bodyFrame(frame: Frame, quaternion: Quaternion): Frame {
  const [w, x, y, z] = quaternion;
  // Rows are the KA axes in ENU, so each turns an ENU offset into KA.
  const axes = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
    [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
    [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
  ];
  const [ox, oy, oz] = frame.wings;
  const toBody = (px: number, py: number, pz: number) =>
    axes.map(([ax, ay, az]) => ax * (px - ox) + ay * (py - oy) + az * (pz - oz));
  const count = frame.x.length;
  const body: Frame = {
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    wings: new Float32Array(frame.wings.length),
  };
  for (let i = 0; i < count; i++) {
    [body.x[i], body.y[i], body.z[i]] = toBody(frame.x[i], frame.y[i], frame.z[i]);
  }
  for (let i = 0; i < frame.wings.length; i += 3) {
    body.wings.set(toBody(frame.wings[i], frame.wings[i + 1], frame.wings[i + 2]), i);
  }
  return body;
}

/** Each frame of `run` in its first wing's frame, where the run logs that wing's pose. */
export function bodyFrames(run: Run): ((frame: number) => Frame) | undefined {
  const quaternion = quaternionAt(run);
  if (!quaternion || run.frames[0].wings.length === 0) return undefined;
  return (frame) => bodyFrame(run.frames[frame], quaternion(frame));
}

/** How far ahead of the kite the camera stands, in kite spans, in a view as wide as tall. */
const SPANS_AHEAD = 2;

/** How far the camera stands from where it opened once moved, in kite spans. */
const MOVED_SHARE = 1e-3;

/** How far from the wing's origin a point is framed with the kite, in kite spans. */
const BRIDLE_REACH = 1.5;

/** The points of body `frame` within `BRIDLE_REACH` of the wing's origin: kite and bridle. */
function kiteAndBridle(run: Run, frame: Frame): number[] {
  const span = framing(frame, kitePoints(run)).span;
  return Array.from(frame.x.keys()).filter(
    (i) => Math.hypot(frame.x[i], frame.y[i], frame.z[i]) < BRIDLE_REACH * span,
  );
}

const placeStyle: CSSProperties = {
  position: "relative",
  flex: "2 1 0",
  minWidth: 0,
  minHeight: 0,
  overflow: "hidden",
};

const titleStyle: CSSProperties = {
  position: "absolute",
  top: "0.8rem",
  left: "1rem",
  pointerEvents: "none",
};

const resetStyle: CSSProperties = { position: "absolute", top: "0.8rem", right: "1rem" };

/**
 * The camera ahead of the kite looking back at it, z up, placed again on each `reset`, with
 * the controls that move it; `onMoved` hears whether it stands anywhere else.
 */
function FrontCamera({ centre, span, reset, onMoved }: {
  centre: THREE.Vector3;
  span: number;
  reset: number;
  onMoved: (moved: boolean) => void;
}) {
  const controls = useRef<Controls>(null);
  const aspect = useThree((state) => state.size.width / state.size.height);
  const ahead = useMemo(() => {
    const narrow = Math.max(1, 1 / aspect);
    return threePoint([-SPANS_AHEAD * span * narrow, 0, 0]).add(centre);
  }, [aspect, centre, span]);
  const start = useRef(ahead);
  useLayoutEffect(() => {
    start.current = ahead;
    standAt(controls.current!, ahead, centre);
  }, [reset, ahead, centre]);
  const tellMoved = () =>
    onMoved(controls.current!.object.position.distanceTo(start.current) > span * MOVED_SHARE);
  return <ViewControls ref={controls} onChange={tellMoved} />;
}

/** What the body view draws of `run` at `frame`, and what a click on it does. */
export interface BodyViewProps {
  run: Run;
  /** The run's frames in its first wing's frame, as `bodyFrames` gives them. */
  frames: (frame: number) => Frame;
  frame: number;
  theme: Theme;
  marks: StructureMarks;
  /** How the view's card is drawn. */
  card: CSSProperties;
  /** Whether a button and a double-click put the camera back where it started. */
  resettable: boolean;
  /** Drawn over the view, such as a legend. */
  children?: ReactNode;
}

/** The kite at `frame` in its own frame, seen from ahead, where only its deformation moves. */
export function BodyView({
  run,
  frames,
  frame,
  theme,
  marks,
  card,
  resettable,
  children,
}: BodyViewProps) {
  const [reset, setReset] = useState(0);
  const [moved, setMoved] = useState(false);
  const resetView = () => setReset(reset + 1);
  const { centre, span } = useMemo(() => {
    const first = frames(0);
    return framing(first, kiteAndBridle(run, first));
  }, [run, frames]);
  const shown = useMemo(() => frames(frame), [frames, frame]);
  return (
    <div style={{ ...placeStyle, ...card }}>
      <Canvas
        flat
        camera={{ fov: 45, near: span / 100, far: span * 1000 }}
        onDoubleClick={resettable ? resetView : undefined}
      >
        <color attach="background" args={[theme.scene.sky]} />
        <Lights scene={theme.scene} />
        <Structure
          run={run}
          frame={shown}
          theme={theme}
          markerHeight={span / MARKERS_PER_SPAN}
          {...marks}
        />
        <FrontCamera centre={centre} span={span} reset={reset} onMoved={setMoved} />
      </Canvas>
      <div style={{ ...labelStyle(theme), ...titleStyle }}>body frame</div>
      {children}
      {resettable && (
        <button
          type="button"
          aria-label="reset body view"
          disabled={!moved}
          style={{ ...buttonStyle(theme, false, moved), ...resetStyle }}
          onClick={resetView}
        >
          reset view
        </button>
      )}
    </div>
  );
}
