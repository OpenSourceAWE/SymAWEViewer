import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ButtonGroup, compactStyle, type GroupedButton } from "./ButtonGroup";
import { boxStyle, buttonStyle, labelStyle, selectStyle } from "./chrome";
import { Film, type FilmScene, type Take } from "./Film";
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
import { Overlay, type FilmPanel } from "./overlay";
import { nearestFrame, type ForceArrows } from "./quantities";
import { readoutLines, type ReadoutSource } from "./Readout";
import type { RunPicture } from "./RunCanvas";
import type { Theme } from "./settings";

/** The longer side of a video as it is shown in the dialog [px]. */
const SHOWN = 300;

const dialogStyle: CSSProperties = {
  boxSizing: "border-box",
  width: "fit-content",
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

/** The picture beside what is chosen for it, or over it where there is no room. */
const besideStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  alignItems: "center",
  gap: "0.8rem 1.2rem",
};

const choicesStyle: CSSProperties = { ...stackStyle, width: SHOWN, maxWidth: "100%" };

const rowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  alignItems: "center",
  gap: "0.5rem",
};

/** Whether the browser can hand `file` to another app. */
const canShare = (file: File) => navigator.canShare?.({ files: [file] }) ?? false;

/** What a video shows of a flight beside the kite. */
export interface Look {
  trail: boolean;
  /** The arrows of each force. */
  aero: boolean;
  drag: boolean;
  /** The lines coloured by what they carry rather than by their role. */
  lines: boolean;
  /** The flight's numbers, such as speed and height. */
  numbers: boolean;
  caption: boolean;
}

/** A flight as it stood when it was to be shared, and how the scene showed it. */
export interface SharedFlight extends Omit<FilmScene, "pictureAt">, ReadoutSource {
  /** What is drawn at `frame` in `look`. */
  pictureAt: (frame: number, look: Look) => RunPicture;
  /** What the video shows until something else is chosen. */
  look: Look;
  /** The force arrows there are to show. */
  arrows: ForceArrows[];
  /** The kite's path, whose trail there is to show; none without a kite. */
  path?: Float64Array;
  /** Whether there is something to colour the lines by. */
  gradable: boolean;
  /** The 2D panels there are to show. */
  panels: FilmPanel[];
  /** Times marked on every panel. */
  marks: number[];
  /** The line written at the top; null for none. */
  caption: string | null;
  /** What the file is called, without its extension. */
  name: string;
}

/** The address of a run, or what makes one when it is asked for, given the video if one was made; null where none came of it. */
export type RunLink = string | ((video: File | null) => string | null | Promise<string | null>);

export interface ShareDialogProps {
  /** The flight to make a video of; null for a run at rest. */
  flight: SharedFlight | null;
  /** The time at the cursor, where the video starts if enough of the flight is left. */
  time: number;
  /** The shape chosen at first. */
  opensOn: VideoShape;
  /** The address of the run; left out where it has none. */
  link?: RunLink;
  theme: Theme;
  onClose: () => void;
}

/** Each part of the look `flight` has something to show for, with what it is called. */
function offeredLooks(flight: SharedFlight): [keyof Look, string][] {
  const offered: [boolean, keyof Look, string][] = [
    [flight.path !== undefined, "trail", "trail"],
    ...flight.arrows.map(({ key, label }): [boolean, keyof Look, string] => [true, key, label]),
    [flight.gradable, "lines", "line colours"],
    [readoutLines(flight, 0).length > 0, "numbers", "flight numbers"],
    [flight.caption !== null, "caption", "caption"],
  ];
  return offered.flatMap(([there, key, label]) => (there ? [[key, label]] : []));
}

/** Buttons switched on and off each on its own, under their `label`. */
function Toggles({ label, toggles, theme }: {
  label: string;
  toggles: Pick<GroupedButton, "label" | "pressed" | "onClick">[];
  theme: Theme;
}) {
  return (
    <div role="group" aria-label={label} style={{ ...rowStyle, gap: "0.35rem" }}>
      <span style={{ flexBasis: "100%", textAlign: "center" }}>{label}</span>
      {toggles.map(({ label, pressed, onClick }, index) => (
        <button
          key={index}
          type="button"
          aria-pressed={pressed}
          onClick={onClick}
          style={{ ...buttonStyle(theme, pressed), ...compactStyle }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The address of the run to copy, asked of the page with `video` first where `link` makes one. */
function LinkRow({ link, video, theme, onProblem }: {
  link: RunLink;
  video: File | null;
  theme: Theme;
  onProblem: (problem: string | null) => void;
}) {
  const [made, setMade] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = typeof link === "string" ? link : made;
  const ask = async () => {
    if (typeof link === "string") return;
    onProblem(null);
    setAsking(true);
    try {
      setMade(await link(video));
    } catch (error) {
      onProblem(`There is no link: ${(error as Error).message}`);
    } finally {
      setAsking(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url!);
      setCopied(true);
    } catch {
      onProblem("The browser did not let this page copy the link. Select it and copy it yourself.");
    }
  };
  if (url === null) {
    return (
      <button type="button" disabled={asking} onClick={ask} style={buttonStyle(theme, false, !asking)}>
        get a link to this run
      </button>
    );
  }
  return (
    <div style={{ ...rowStyle, flexWrap: "nowrap", alignSelf: "stretch" }}>
      <input
        readOnly
        aria-label="link to this run"
        value={url}
        onFocus={(event) => event.target.select()}
        style={{ ...selectStyle(theme), flex: 1, minWidth: 0, cursor: "text" }}
      />
      <button type="button" onClick={copy} style={buttonStyle(theme)}>
        {copied ? "copied" : "copy link"}
      </button>
    </div>
  );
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

interface VideoMakerProps extends Pick<ShareDialogProps, "time" | "opensOn" | "theme"> {
  flight: SharedFlight;
  /** The video made last; null while there is none. */
  video: FlightVideo | null;
  onVideo: (video: FlightVideo | null) => void;
  onMaking: (making: boolean) => void;
  onProblem: (problem: string | null) => void;
}

/**
 * Makes a video of `flight`, with what it shows, its shape and which part of the flight chosen as
 * they are seen, and then shows the `video`.
 */
function VideoMaker({ flight, time, opensOn, theme, video, onVideo, onMaking, onProblem }: VideoMakerProps) {
  const { times } = flight;
  const start = times[0];
  const duration = times[times.length - 1] - start;
  const parts = useMemo(() => flightParts(duration), [duration]);
  const looks = useMemo(() => offeredLooks(flight), [flight]);
  const [look, setLook] = useState(flight.look);
  const [panels, setPanels] = useState<FilmPanel[]>([]);
  const [shape, setShape] = useState(opensOn);
  const [part, setPart] = useState(parts[0]);
  const [asked, setAsked] = useState(time);
  const from = Math.min(asked, start + duration - part.seconds);
  const size = VIDEO_SHAPES[shape];
  const scale = SHOWN / Math.max(size.width, size.height);

  const frame = nearestFrame(times, from);
  const last = nearestFrame(times, from + part.seconds);
  const scene = useMemo<FilmScene>(
    () => ({ ...flight, pictureAt: (at) => flight.pictureAt(at, look) }),
    [flight, look],
  );
  const overlay = useMemo(() => {
    const caption = look.caption ? flight.caption : null;
    const shown = flight.panels.filter((panel) => panels.includes(panel));
    return new Overlay(
      { ...flight, theme, caption, numbers: look.numbers, panels: shown, frames: [frame, last] },
      size,
    );
  }, [flight, theme, look.caption, look.numbers, panels, frame, last, size]);
  const still = useMemo<Take>(() => ({ frame }), [frame]);
  const [making, setMaking] = useState<{ take: Take; share: number } | null>(null);
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  const make = async () => {
    onProblem(null);
    onMaking(true);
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
          picture.drawImage(canvas, 0, 0, overlay.scene.width, overlay.scene.height);
          overlay.draw(picture, shot.frame);
          resolve();
        };
        setMaking({ take: { frame: shot.frame, onDrawn }, share: taken++ / shots.length });
      });
    try {
      onVideo(await encodeVideo({ name: flight.name, size, shots, draw, signal: stopping.signal }));
    } catch (error) {
      if (!stopping.signal.aborted) onProblem((error as Error).message);
    } finally {
      setMaking(null);
      onMaking(false);
    }
  };

  const at = (seconds: number) => clock(seconds - start, duration);
  const speed = spedUp(part.speed);
  const lasts = Math.round(part.seconds / part.speed);
  if (video) {
    return <Finished video={video} theme={theme} onAgain={() => onVideo(null)} onProblem={onProblem} />;
  }
  return (
    <div style={besideStyle}>
      <Film scene={scene} overlay={overlay} take={making?.take ?? still} scale={scale} />
      {making ? (
        <label style={rowStyle}>
          making the video, {Math.floor(making.share * 100)} %
          <progress value={making.share} style={{ accentColor: theme.text.accent }} />
        </label>
      ) : (
        <div style={choicesStyle}>
          <Toggles
            label="show"
            theme={theme}
            toggles={looks.map(([key, label]) => ({
              label,
              pressed: look[key],
              onClick: () => setLook({ ...look, [key]: !look[key] }),
            }))}
          />
          {flight.panels.length > 0 && (
            <Toggles
              label="panels"
              theme={theme}
              toggles={flight.panels.map((panel) => ({
                label: panel.label,
                pressed: panels.includes(panel),
                onClick: () =>
                  setPanels(
                    panels.includes(panel)
                      ? panels.filter((other) => other !== panel)
                      : [...panels, panel],
                  ),
              }))}
            />
          )}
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
              style={{ width: "100%", accentColor: theme.text.accent }}
            />
          )}
          <div>
            {at(from)} to {at(from + part.seconds)} of the flight
            {speed && `, ${speed} speed in ${lasts} s`}
          </div>
          <button type="button" onClick={make} style={buttonStyle(theme, true)}>
            make video
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A dialog sharing a run: a video of its `flight`, if it has one, and its `link`. A flight that
 * goes on growing leaves it as it was when it opened.
 */
export function ShareDialog({ onClose, theme, link, ...given }: ShareDialogProps) {
  const [{ flight, time, opensOn }] = useState(given);
  const [making, setMaking] = useState(false);
  const [video, setVideo] = useState<FlightVideo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      aria-label="share this run"
      onClose={onClose}
      onKeyDown={(event) => event.stopPropagation()}
      style={{ ...boxStyle(theme), background: theme.surface.fill, ...dialogStyle }}
    >
      <div style={stackStyle}>
        <div style={{ ...rowStyle, alignSelf: "stretch", justifyContent: "space-between" }}>
          <div style={labelStyle(theme)}>share this run</div>
          <button type="button" onClick={onClose} style={buttonStyle(theme)}>
            {making ? "cancel" : "close"}
          </button>
        </div>
        {flight && (
          <VideoMaker
            flight={flight}
            time={time}
            opensOn={opensOn}
            theme={theme}
            video={video}
            onVideo={setVideo}
            onMaking={setMaking}
            onProblem={setProblem}
          />
        )}
        {link && !making && (
          <LinkRow link={link} video={video?.file ?? null} theme={theme} onProblem={setProblem} />
        )}
        {problem && <div role="alert" style={{ color: theme.text.warning }}>{problem}</div>}
      </div>
    </dialog>
  );
}
