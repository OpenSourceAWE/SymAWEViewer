import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Guides, type GuideSource } from "./guides";
import type { Overlay } from "./overlay";
import { canvasProps, RunScene, type RunPicture } from "./RunCanvas";
import { CameraRig } from "./Scene";
import type { Controls } from "./settings";
import { kiteAt, threePoint, type CameraView } from "./view";

/** How many pixels of a video a pixel of the theme takes. */
const PIXEL_RATIO = 2;

/** A drawing asked of the film: each asks for one of its own. */
export interface Take {
  frame: number;
  /** Called with the canvas once `frame` is drawn on it; none for a drawing only looked at. */
  onDrawn?: (canvas: HTMLCanvasElement) => void;
}

/** How a film shows a run, at any frame. */
export interface FilmScene {
  /** What is drawn at `frame`. */
  pictureAt: (frame: number) => RunPicture;
  camera: CameraView;
  projection: Controls["projection"];
  guides: GuideSource;
}

/** The `overlay` as it stands over a film at `frame`. */
function OverlayView({ overlay, frame }: { overlay: Overlay; frame: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { size } = overlay;
  useLayoutEffect(() => {
    const picture = canvas.current!.getContext("2d");
    if (!picture) return;
    picture.clearRect(0, 0, size.width, size.height);
    overlay.draw(picture, frame);
  }, [overlay, size, frame]);
  return <canvas ref={canvas} {...size} style={{ position: "absolute", inset: 0, width: "100%" }} />;
}

/** Draws what stands before it as soon as it is committed, and hands it to `take`. */
function Taken({ take }: { take: Take }) {
  const { gl, advance } = useThree();
  useLayoutEffect(() => {
    if (!take.onDrawn) return;
    advance(performance.now());
    take.onDrawn(gl.domElement);
  }, [take, gl, advance]);
  return null;
}

/**
 * The picture a video is made of, the 3D `scene` under its `overlay`, scaled to `scale` of its
 * size on the page and drawn whether or not it is on the screen.
 */
export const Film = memo(function Film({ scene, overlay, take, scale }: {
  scene: FilmScene;
  overlay: Overlay;
  take: Take;
  scale: number;
}) {
  const { pictureAt, camera, projection, guides } = scene;
  const { size } = overlay;
  const picture = pictureAt(take.frame);
  const { path, times } = picture.now;
  const laidOut: CSSProperties = {
    position: "relative",
    width: size.width / PIXEL_RATIO,
    height: size.height / PIXEL_RATIO,
    transform: `scale(${scale * PIXEL_RATIO})`,
    transformOrigin: "0 0",
    pointerEvents: "none",
  };
  return (
    <div style={{ width: size.width * scale, height: size.height * scale }}>
      <div style={laidOut}>
        <Canvas
          flat
          style={{ height: overlay.scene.height / PIXEL_RATIO }}
          frameloop={take.onDrawn ? "never" : "demand"}
          dpr={PIXEL_RATIO}
          resize={{ offsetSize: true }}
          {...canvasProps(picture, projection)}
        >
          <RunScene picture={picture} frame={take.frame} />
          <CameraRig
            camera={camera}
            kite={path ? threePoint(kiteAt(path, take.frame)) : null}
            onCamera={() => {}}
          />
          <Guides guides={guides} time={times[take.frame]} />
          <Taken take={take} />
        </Canvas>
        <OverlayView overlay={overlay} frame={take.frame} />
      </div>
    </div>
  );
});
