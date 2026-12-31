import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type { VideoSize } from "./flightVideo";
import { Guides, type GuideSource } from "./guides";
import { canvasProps, RunScene, type RunPicture } from "./RunCanvas";
import { CameraRig } from "./Scene";
import type { Controls, Theme } from "./settings";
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
  /** The line at the top; null for none. */
  caption: string | null;
}

/** Where a caption stands and the most room it takes, over a video's width and height, and its size over the shorter. */
const CAPTION = { left: 0.05, down: 0.1, widest: 0.9, size: 0.036 };

/** Writes `caption` at the top left of a picture of `size`, in the theme's font. */
export function drawCaption(
  picture: CanvasRenderingContext2D,
  caption: string,
  { width, height }: VideoSize,
  { font, text }: Theme,
) {
  picture.font = `600 ${Math.min(width, height) * CAPTION.size}px ${font.family}`;
  picture.fillStyle = text.ink;
  picture.fillText(caption, width * CAPTION.left, height * CAPTION.down, width * CAPTION.widest);
}

/** The caption as it stands over a film of `size`. */
function Caption({ text, size, theme }: { text: string; size: VideoSize; theme: Theme }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const picture = canvas.current!.getContext("2d");
    if (!picture) return;
    picture.clearRect(0, 0, size.width, size.height);
    drawCaption(picture, text, size, theme);
  }, [text, size, theme]);
  return <canvas ref={canvas} {...size} aria-label={text} style={{ position: "absolute", inset: 0, width: "100%" }} />;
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
 * The 3D picture a video of `size` is made of, scaled to `scale` of it on the page and drawn
 * whether or not it is on the screen.
 */
export const Film = memo(function Film({ scene, take, size, scale }: {
  scene: FilmScene;
  take: Take;
  size: VideoSize;
  scale: number;
}) {
  const { pictureAt, camera, projection, guides, caption } = scene;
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
        {caption && <Caption text={caption} size={size} theme={picture.theme} />}
      </div>
    </div>
  );
});
