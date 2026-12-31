import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { buttonStyle, labelStyle } from "./chrome";
import { kitePoints } from "./parts";
import type { Playhead } from "./playhead";
import { quaternionAt } from "./quantities";
import { RunCanvas, type Place, type RunPicture } from "./RunCanvas";
import { KeyCap, SHORTCUTS, useShortcuts } from "./shortcuts";
import { standAt, ViewControls, type Controls } from "./Scene";
import { boxFraming } from "./Structure";
import { poseAt, type Run } from "./run";
import { threePoint } from "./view";

/**
 * Where `run` is drawn at a frame, which may lie between two, in its first wing's KA frame,
 * where the run logs that wing's pose: origin at the wing's origin, x from the leading edge
 * back, y along the span, z up.
 */
export function bodyPlaces(run: Run): ((frame: number) => Place) | undefined {
  const orientation = quaternionAt(run);
  if (!orientation || run.frames[0].wings.length === 0) return undefined;
  const turnedBack = (frame: number) => {
    const [w, x, y, z] = orientation(frame);
    const axis = threePoint([x, y, z]);
    return new THREE.Quaternion(axis.x, axis.y, axis.z, w).normalize().conjugate();
  };
  return (frame) => {
    const whole = Math.floor(frame);
    const quaternion = turnedBack(whole);
    if (whole < frame) quaternion.slerp(turnedBack(whole + 1), frame - whole);
    const [east, north, up] = poseAt(run, frame).wings;
    const position = threePoint([east, north, up]).applyQuaternion(quaternion).negate();
    return { position, quaternion };
  };
}

/** How far ahead of the kite the camera stands, in kite spans, in a view as wide as tall. */
const SPANS_AHEAD = 2;

/** How far the camera stands from where it opened once moved, in kite spans. */
const MOVED_SHARE = 1e-3;

/** How far from the wing's origin a point is framed with the kite, in kite spans. */
const BRIDLE_REACH = 1.5;

/** Camera centre and scale of the kite and its bridle in the first frame, moved by `place`. */
function kiteAndBridle(run: Run, { position, quaternion }: Place) {
  const { x, y, z } = run.frames[0];
  const points = Array.from(x, (_, i) =>
    threePoint([x[i], y[i], z[i]]).applyQuaternion(quaternion).add(position),
  );
  const around = (near: THREE.Vector3[]) =>
    boxFraming(new THREE.Box3().setFromPoints(near.length > 0 ? near : points));
  const { span } = around(kitePoints(run).map((i) => points[i]));
  return around(points.filter((point) => point.length() < BRIDLE_REACH * span));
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

/** What the body view draws, and what a click on it does. */
export interface BodyViewProps {
  /** What the world view draws. */
  picture: RunPicture;
  playhead: Playhead;
  /** Where each frame is drawn, as `bodyPlaces` gives it. */
  places: (frame: number) => Place;
  /** How the view's card is drawn. */
  card: CSSProperties;
  /** Whether a button and a double-click put the camera back where it started. */
  resettable: boolean;
  /** Whether a key does the same. */
  shortcuts: boolean;
  /** Whether that key is printed on the button. */
  keys: boolean;
  /** Drawn over the view, such as a legend. */
  children?: ReactNode;
}

/** The world view's `picture` with the kite held still in its own frame, seen from ahead. */
export function BodyView({
  picture,
  playhead,
  places,
  card,
  resettable,
  shortcuts,
  keys,
  children,
}: BodyViewProps) {
  const { now, theme } = picture;
  const { run } = now;
  const [reset, setReset] = useState(0);
  const [moved, setMoved] = useState(false);
  const resetView = () => setReset(reset + 1);
  useShortcuts(shortcuts && resettable, { [SHORTCUTS.resetBody]: resetView });
  const { centre, span } = useMemo(() => kiteAndBridle(run, places(0)), [run, places]);
  return (
    <div style={{ ...placeStyle, ...card }}>
      <RunCanvas
        picture={picture}
        playhead={playhead}
        places={places}
        onDoubleClick={resettable ? resetView : undefined}
      >
        {() => <FrontCamera centre={centre} span={span} reset={reset} onMoved={setMoved} />}
      </RunCanvas>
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
          <KeyCap name={keys ? SHORTCUTS.resetBody : undefined} />
        </button>
      )}
    </div>
  );
}
