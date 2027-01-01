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
import { quaternionAt } from "./quantities";
import { RunCanvas, type Place, type RunPicture } from "./RunCanvas";
import { KeyCap, SHORTCUTS } from "./shortcuts";
import { standAt, ViewControls, type Controls } from "./Scene";
import { boxFraming } from "./Structure";
import type { Run } from "./run";
import { threePoint } from "./view";

/**
 * Where each frame of `run` is drawn in its first wing's KA frame, where the run logs that
 * wing's pose: origin at the wing's origin, x from the leading edge back, y along the span,
 * z up.
 */
export function bodyPlaces(run: Run): ((frame: number) => Place) | undefined {
  const orientation = quaternionAt(run);
  if (!orientation || run.frames[0].wings.length === 0) return undefined;
  return (frame) => {
    const [w, x, y, z] = orientation(frame);
    const axis = threePoint([x, y, z]);
    const quaternion = new THREE.Quaternion(axis.x, axis.y, axis.z, w).normalize().conjugate();
    const [east, north, up] = run.frames[frame].wings;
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
  /** Where each frame is drawn, as `bodyPlaces` gives it. */
  places: (frame: number) => Place;
  /** How the view's card is drawn. */
  card: CSSProperties;
  /** Counts the times the camera was put back where it started; each new count does so. */
  reset: number;
  /** Called by a button and a double-click to put the camera back; neither without it. */
  onReset?: () => void;
  /** Whether the key that does the same is printed on the button. */
  keys: boolean;
  /** Drawn over the view, such as a legend. */
  children?: ReactNode;
}

/** The world view's `picture` with the kite held still in its own frame, seen from ahead. */
export function BodyView({ picture, places, card, reset, onReset, keys, children }: BodyViewProps) {
  const { now, theme, frame } = picture;
  const { run } = now;
  const [moved, setMoved] = useState(false);
  const { centre, span } = useMemo(() => kiteAndBridle(run, places(0)), [run, places]);
  const place = useMemo(() => places(frame), [places, frame]);
  return (
    <div style={{ ...placeStyle, ...card }}>
      <RunCanvas
        picture={picture}
        place={place}
        onDoubleClick={onReset}
      >
        <FrontCamera centre={centre} span={span} reset={reset} onMoved={setMoved} />
      </RunCanvas>
      <div style={{ ...labelStyle(theme), ...titleStyle }}>body frame</div>
      {children}
      {onReset && (
        <button
          type="button"
          aria-label="reset body view"
          disabled={!moved}
          style={{ ...buttonStyle(theme, false, moved), ...resetStyle }}
          onClick={onReset}
        >
          reset view
          <KeyCap name={keys ? SHORTCUTS.resetBody : undefined} />
        </button>
      )}
    </div>
  );
}
