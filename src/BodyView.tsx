import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";
import { buttonStyle, labelStyle } from "./chrome";
import { kitePoints } from "./parts";
import { quaternionAt } from "./quantities";
import { RunCanvas, type Place, type RunPicture } from "./RunCanvas";
import { KeyCap, SHORTCUTS } from "./shortcuts";
import { CameraRig } from "./Scene";
import { boxFraming } from "./Structure";
import type { Run } from "./run";
import { threePoint, viewPoint, type CameraView } from "./view";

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

/** How far ahead of the kite the camera stands, in kite spans. */
const SPANS_AHEAD = 2;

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

/** The camera ahead of the kite as `place` moves its first frame, looking back at it, z up. */
function cameraAhead(run: Run, place: Place): CameraView {
  const { centre, span } = kiteAndBridle(run, place);
  const ahead = threePoint([-SPANS_AHEAD * span, 0, 0]).add(centre);
  return { mode: "free", position: viewPoint(ahead), target: viewPoint(centre) };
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
 * The world view's camera, standing at `opening` and back there on each new `reset`;
 * `onMoved` hears whether it stands anywhere else.
 */
function BodyCamera({ opening, reset, onMoved }: {
  opening: CameraView;
  reset: number;
  onMoved: (moved: boolean) => void;
}) {
  const [camera, setCamera] = useState(opening);
  const moved = JSON.stringify(camera) !== JSON.stringify(opening);
  useEffect(() => setCamera(opening), [reset]);
  useEffect(() => onMoved(moved), [moved]);
  return <CameraRig camera={camera} kite={null} onCamera={setCamera} />;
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
  const opening = useMemo(() => cameraAhead(run, places(0)), [run, places]);
  const [moved, setMoved] = useState(false);
  const place = useMemo(() => places(frame), [places, frame]);
  return (
    <div style={{ ...placeStyle, ...card }}>
      <RunCanvas
        picture={picture}
        place={place}
        onDoubleClick={onReset}
      >
        <BodyCamera opening={opening} reset={reset} onMoved={setMoved} />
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
