import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ButtonGroup } from "./ButtonGroup";
import { boxStyle, buttonStyle, labelStyle } from "./chrome";
import { drawCaption, Film, type FilmScene, type Take } from "./Film";
import {
  encodeVideo,
  flightParts,
  flightShots,
  spedUp,
  VIDEO_SHAPES,
  type FlightVideo,
  type Shot,
  type VideoShape,
} from "./flightVideo";
import { clock } from "./format";
import { nearestFrame } from "./quantities";
import type { Theme } from "./settings";

/** The longer side of a video as it is shown in the dialog [px]. */
const SHOWN = 300;

const dialogStyle: CSSProperties = {
  boxSizing: "border-box",
  width: `calc(${SHOWN}px + 3rem)`,
  maxWidth: "calc(100vw - 1rem)",
  maxHeight: "calc(100dvh - 1rem)",
  padding: "1rem",
  overflow: "auto",
};

const stackStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "0.8rem",
};

const rowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  alignItems: "center",
  gap: "0.5rem",
};

/** Whether the browser can hand `file` to another app. */
const canShare = (file: File) => navigator.canShare?.({ files: [file] }) ?? false;

/** What a dialog making a video needs, as it stood when the dialog was opened. */
export interface VideoDialogProps {
  scene: FilmScene;
  /** The time of each frame. */
  times: Float64Array;
  /** The time at the cursor, where the video starts if enough of the flight is left. */
  time: number;
  /** What the file is called, without its extension. */
  name: string;
  /** The shape chosen at first. */
  opensOn: VideoShape;
  theme: Theme;
  onClose: () => void;
}

/** The finished `video`, with what it can be done with; `onAgain` makes another. */
function Finished({ video, theme, onAgain, onProblem }: {
  video: FlightVideo;
  theme: Theme;
  onAgain: () => void;
  onProblem: (problem: string) => void;
}) {
  const { file, isH264 } = video;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  const share = () =>
    navigator.share({ files: [file] }).catch((error: Error) => {
      if (error.name !== "AbortError") onProblem(`Sharing did not work: ${error.message}`);
    });
  return (
    <>
      <video src={url} controls loop playsInline style={{ maxWidth: SHOWN, maxHeight: SHOWN }} />
      {!isH264 && (
        <div>This browser cannot make H.264 video, the kind every app takes. Some apps may refuse this one.</div>
      )}
      <div style={rowStyle}>
        {canShare(file) && (
          <button type="button" onClick={share} style={buttonStyle(theme, true)}>
            share
          </button>
        )}
        <a href={url} download={file.name} style={{ ...buttonStyle(theme), textDecoration: "none" }}>
          save
        </a>
        <button type="button" onClick={onAgain} style={buttonStyle(theme)}>
          make another
        </button>
      </div>
    </>
  );
}

/**
 * A dialog making a video of a flight: its shape and which part of the flight it shows, seen as
 * they are chosen, then the video itself to share or save. A flight that goes on growing leaves
 * it as it was when it opened.
 */
export function VideoDialog({ onClose, theme, ...given }: VideoDialogProps) {
  const [{ scene, times, time, name, opensOn }] = useState(given);
  const start = times[0];
  const duration = times[times.length - 1] - start;
  const parts = useMemo(() => flightParts(duration), [duration]);
  const [shape, setShape] = useState(opensOn);
  const [part, setPart] = useState(parts[0]);
  const [asked, setAsked] = useState(time);
  const from = Math.min(asked, start + duration - part.seconds);
  const size = VIDEO_SHAPES[shape];
  const scale = SHOWN / Math.max(size.width, size.height);

  const frame = nearestFrame(times, from);
  const still = useMemo<Take>(() => ({ frame }), [frame]);
  const [making, setMaking] = useState<{ take: Take; share: number } | null>(null);
  const [video, setVideo] = useState<FlightVideo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  const make = async () => {
    setProblem(null);
    setMaking({ take: still, share: 0 });
    const stopping = new AbortController();
    stop.current = () => stopping.abort();
    const shots = flightShots(times, from, part);
    let taken = 0;
    const draw = (shot: Shot, picture: CanvasRenderingContext2D) =>
      new Promise<void>((resolve, reject) => {
        stop.current = () => {
          stopping.abort();
          reject(stopping.signal.reason);
        };
        const onDrawn = (canvas: HTMLCanvasElement) => {
          if (canvas.getContext("webgl2")?.isContextLost()) {
            return reject(new Error("The browser dropped the 3D picture. Close other tabs and try again."));
          }
          picture.drawImage(canvas, 0, 0, size.width, size.height);
          if (scene.caption) drawCaption(picture, scene.caption, size, theme);
          resolve();
        };
        setMaking({ take: { frame: shot.frame, onDrawn }, share: taken++ / shots.length });
      });
    try {
      setVideo(await encodeVideo({ name, size, shots, draw, signal: stopping.signal }));
    } catch (error) {
      if (!stopping.signal.aborted) setProblem((error as Error).message);
    } finally {
      setMaking(null);
    }
  };

  const at = (seconds: number) => clock(seconds - start, duration);
  const speed = spedUp(part.speed);
  const lasts = Math.round(part.seconds / part.speed);
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      aria-label="video of the flight"
      onClose={onClose}
      onKeyDown={(event) => event.stopPropagation()}
      style={{ ...boxStyle(theme), background: theme.surface.fill, ...dialogStyle }}
    >
      <div style={stackStyle}>
        <div style={{ ...rowStyle, alignSelf: "stretch", justifyContent: "space-between" }}>
          <div style={labelStyle(theme)}>video</div>
          <button type="button" onClick={onClose} style={buttonStyle(theme)}>
            {making ? "cancel" : "close"}
          </button>
        </div>
        {video ? (
          <Finished video={video} theme={theme} onAgain={() => setVideo(null)} onProblem={setProblem} />
        ) : (
          <>
            <Film scene={scene} take={making?.take ?? still} size={size} scale={scale} />
            {making ? (
              <label style={rowStyle}>
                making the video, {Math.floor(making.share * 100)} %
                <progress value={making.share} style={{ accentColor: theme.text.accent }} />
              </label>
            ) : (
              <>
                <ButtonGroup
                  label="shape"
                  theme={theme}
                  compact
                  buttons={(Object.keys(VIDEO_SHAPES) as VideoShape[]).map((label) => ({
                    label,
                    pressed: label === shape,
                    onClick: () => setShape(label),
                  }))}
                />
                {parts.length > 1 && (
                  <ButtonGroup
                    label="length"
                    theme={theme}
                    compact
                    buttons={parts.map((each) => ({
                      label: each.label,
                      pressed: each === part,
                      onClick: () => setPart(each),
                    }))}
                  />
                )}
                {part.seconds < duration && (
                  <input
                    type="range"
                    aria-label="start of the video"
                    min={start}
                    max={start + duration - part.seconds}
                    step="any"
                    value={from}
                    onChange={(event) => setAsked(Number(event.target.value))}
                    style={{ width: SHOWN, accentColor: theme.text.accent }}
                  />
                )}
                <div>
                  {at(from)} to {at(from + part.seconds)} of the flight
                  {speed && `, ${speed} speed in ${lasts} s`}
                </div>
                <button type="button" onClick={make} style={buttonStyle(theme, true)}>
                  make video
                </button>
              </>
            )}
          </>
        )}
        {problem && <div role="alert" style={{ color: theme.text.warning }}>{problem}</div>}
      </div>
    </dialog>
  );
}
