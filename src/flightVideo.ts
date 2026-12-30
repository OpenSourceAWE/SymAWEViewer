import type { VideoCodec } from "mediabunny";
import { nearestFrame } from "./quantities";

/** The pictures a video shows a second [Hz]: a flight logged at 20, 30 or 60 Hz plays evenly. */
export const FRAME_RATE = 60;

/** The longest a video lasts [s]. */
export const LONGEST_VIDEO = 60;

/** The lengths [s] of a flight offered beside the whole of it. */
const LENGTHS = [15, 30, LONGEST_VIDEO];

/** The size of a video [px]. */
export interface VideoSize {
  width: number;
  height: number;
}

/** The shapes a video comes in. */
export const VIDEO_SHAPES = {
  wide: { width: 1920, height: 1080 },
  square: { width: 1080, height: 1080 },
  upright: { width: 1080, height: 1920 },
} satisfies Record<string, VideoSize>;

export type VideoShape = keyof typeof VIDEO_SHAPES;

/** A length of flight a video can show. */
export interface FlightPart {
  label: string;
  /** How much of the flight it shows [s]. */
  seconds: number;
  /** How fast it plays, as a multiple of real time. */
  speed: number;
}

/** The lengths a flight of `duration` [s] offers; the whole of it is sped up to fit the longest video. */
export function flightParts(duration: number): FlightPart[] {
  return [
    ...LENGTHS.filter((seconds) => seconds < duration).map((seconds) => ({
      label: `${seconds} s`,
      seconds,
      speed: 1,
    })),
    { label: "whole flight", seconds: duration, speed: Math.max(1, duration / LONGEST_VIDEO) },
  ];
}

/** How a video says it plays at `speed`; null where that reads as real time. */
export function spedUp(speed: number): string | null {
  const shown = speed.toFixed(1);
  return shown === "1.0" ? null : `${shown}×`;
}

/** A frame of a run, and how many pictures in a row show it. */
export interface Shot {
  frame: number;
  pictures: number;
}

/** What a video of `part`, from time `from` on, shows of a run logged at `times`. */
export function flightShots(times: Float64Array, from: number, { seconds, speed }: FlightPart): Shot[] {
  const count = Math.max(1, Math.round((seconds / speed) * FRAME_RATE));
  const shots: Shot[] = [];
  for (let picture = 0; picture < count; picture++) {
    const frame = nearestFrame(times, from + (picture * speed) / FRAME_RATE);
    const last = shots.at(-1);
    if (last?.frame === frame) last.pictures++;
    else shots.push({ frame, pictures: 1 });
  }
  return shots;
}

/** What videos are encoded in, best first: every app plays H.264, not all play the others. */
const CODECS: VideoCodec[] = ["avc", "vp9", "av1"];

/** A finished video. */
export interface FlightVideo {
  file: File;
  /** Whether it is in H.264, which every app takes. */
  isH264: boolean;
}

/**
 * An MP4 called `name`.mp4 of `size`, showing each of `shots` as `draw` puts it on the canvas
 * it is given. Rejects once `signal` aborts, or where the browser cannot encode video.
 */
export async function encodeVideo({ name, size, shots, draw, signal }: {
  name: string;
  size: VideoSize;
  shots: Shot[];
  draw: (shot: Shot, picture: CanvasRenderingContext2D) => Promise<void>;
  signal: AbortSignal;
}): Promise<FlightVideo> {
  const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, Quality } =
    await import("mediabunny");
  const quality = new Quality("high");
  const codec = await getFirstEncodableVideoCodec(CODECS, { ...size, quality });
  if (!codec) {
    throw new Error(
      isSecureContext
        ? "This browser cannot make videos. A recent Chrome, Edge or Safari can."
        : "Browsers make videos only on a page served over HTTPS, and this one is not.",
    );
  }
  const canvas = Object.assign(document.createElement("canvas"), size);
  const picture = canvas.getContext("2d", { alpha: false })!;
  const source = new CanvasSource(canvas, { codec, quality });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  output.addVideoTrack(source, { frameRate: FRAME_RATE });
  try {
    await output.start();
    let pictures = 0;
    for (const shot of shots) {
      signal.throwIfAborted();
      await draw(shot, picture);
      for (const end = pictures + shot.pictures; pictures < end; pictures++) {
        signal.throwIfAborted();
        await source.add(pictures / FRAME_RATE, 1 / FRAME_RATE);
      }
    }
    await output.finalize();
  } catch (error) {
    await output.cancel();
    throw error;
  }
  const file = new File([target.buffer!], `${name}.mp4`, { type: "video/mp4" });
  return { file, isH264: codec === "avc" };
}
