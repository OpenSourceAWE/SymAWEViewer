import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react";
import { Canvas } from "@react-three/fiber";
import { BodyView, bodyFrames } from "./BodyView";
import { ForceControls, type ForcesShown } from "./ForceControls";
import {
  ForceArrowsView,
  framing,
  lineColors,
  Structure,
  type StructureMarks,
} from "./Structure";
import { LineGrades, type LineGradeId } from "./lines";
import { boxStyle, buttonStyle, selectStyle, themeFont } from "./chrome";
import { Inspector, INSPECTOR_WIDTH } from "./Inspector";
import { RunPanels, stripStyle, useWidth, type ColouredReference } from "./TimePanel";
import { ReferenceGhost, ReferenceLegend, referenceColour } from "./ReferenceView";
import { useReferences, type LoadedReference, type Reference } from "./references";
import { FlightReadout } from "./Readout";
import { CameraRig, Ground, Lights, sceneDepth, Trail } from "./Scene";
import {
  nextSpeed,
  SPEEDS,
  stepFrame,
  trailStart,
  usePlayback,
  useTransportKeys,
} from "./playback";
import {
  arrowEnds,
  arrowScale,
  candidateQuantities,
  informativeQuantities,
  pumpingPower,
  nearestFrame,
  partPanels,
  partQuantities,
  runForces,
  runTimes,
  type ForceArrows,
  type Quantity,
} from "./quantities";
import {
  anchorPoints,
  kitePath,
  kitePoints,
  nextGroup,
  ROLE_LABELS,
  segmentRoles,
  type Part,
  type PointGroup,
  type PointPick,
  type SegmentRole,
} from "./parts";
import {
  builtInSettings,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  isSettingsUrl,
  loadSettings,
  resolveSettings,
  type SettingsSource,
  type Theme,
  type ViewerSettings,
} from "./settings";
import { decodeRun, streamRun, type Run, type RunProvenance } from "./run";
import { isRecord } from "./topology";
import {
  FIELD_OF_VIEW,
  kiteAt,
  letGo,
  openingCamera,
  openingView,
  resolveView,
  threePoint,
  type CameraView,
  type PartialView,
  type ViewerView,
} from "./view";

/** A button of the host's, drawn in the viewer's toolbar in the viewer's theme. */
export interface ViewerAction {
  label: string;
  /** SVG path data in a 24 × 24 box, drawn in ink; on a narrow viewer it stands for the label. */
  icon?: string;
  /** Called with what the viewer shows and the run it shows. */
  onClick: (view: ViewerView, run: Run) => void;
}

export interface SymAWEViewerProps {
  /** URL of an exported `.arrow` run, shown as it downloads. Ignored beside `data` or `run`. */
  src?: string;
  /** Already-fetched run bytes, for hosts that authenticate the request. Ignored beside `run`. */
  data?: ArrayBuffer | Uint8Array;
  /** A run the host holds, which may still be growing: the viewer follows its frames. */
  run?: Run;
  /** Passed to `fetch`, e.g. `{ credentials: "include" }`. */
  fetchOptions?: RequestInit;
  /**
   * What the viewer shows, set by the host: fields left out take the run's opening view,
   * and fields the run cannot show are dropped with a warning. Changes go to `onViewChange`.
   */
  view?: PartialView;
  /** The view each run opens on, where `view` is not given; the viewer keeps it after. */
  initialView?: PartialView;
  /** Called with the whole view at every change: playback, a seek, the camera or a control. */
  onViewChange?: (view: ViewerView) => void;
  /**
   * How the viewer looks and which of its controls show: the name of a built-in, the URL
   * of a YAML or JSON settings file, or the settings. Fields left out take the default's.
   */
  settings?: SettingsSource;
  /** The host's own buttons, drawn in the viewer's toolbar. */
  actions?: ViewerAction[];
  /**
   * Runs and kite paths to compare against, drawn faded on the same time cursor where
   * their times overlap, each in the legend and switched there.
   */
  references?: Reference[];
  className?: string;
  style?: CSSProperties;
  /** Called with each run as it opens, which with `src` or `run` may still be growing. */
  onLoad?: (run: Run) => void;
  /** Called with why the settings, the run or a reference could not be shown whole. */
  onError?: (error: Error) => void;
}

const NO_REFERENCES: Reference[] = [];

/**
 * Below this viewer width [px] actions show icons alone, the legend moves under the scene,
 * the force box folds to a button and the body view stands under the scene only on request.
 */
const NARROW = 720;

const fill: CSSProperties = { position: "relative", width: "100%", height: "100%" };

const column: CSSProperties = { ...fill, display: "flex", flexDirection: "column" };

const viewsStyle: CSSProperties = { display: "flex", flex: "1 1 0", minHeight: 0 };

const sceneStyle: CSSProperties = {
  position: "relative",
  flex: "3 1 0",
  minWidth: 0,
  minHeight: 0,
};

const centred: CSSProperties = {
  ...fill,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const overlayStyle: CSSProperties = {
  position: "absolute",
  top: "1rem",
  left: "1rem",
  pointerEvents: "none",
};

const toolbarStyle: CSSProperties = {
  position: "absolute",
  top: "0.75rem",
  right: "0.75rem",
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "0.4rem",
  maxWidth: "calc(100% - 1.5rem)",
};

const besideInspectorStyle: CSSProperties = {
  right: `calc(${INSPECTOR_WIDTH} + 1.5rem)`,
  maxWidth: `calc(100% - ${INSPECTOR_WIDTH} - 2.25rem)`,
};

const infoBoxStyle: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 0.4rem)",
  right: 0,
  width: "max-content",
  maxWidth: "min(24rem, 80vw)",
  maxHeight: "60vh",
  overflowY: "auto",
  textAlign: "right",
};

const noteStyle: CSSProperties = { margin: "0 0 0.6rem", textAlign: "left" };

const nameCellStyle: CSSProperties = {
  fontWeight: 400,
  padding: "0 0.75rem 0 1ch",
  overflowWrap: "anywhere",
  verticalAlign: "top",
};

const infoTableStyle: CSSProperties = {
  marginLeft: "auto",
  textAlign: "left",
  borderCollapse: "collapse",
};

interface SwatchProps {
  color: string;
  glyph?: string;
  label: string;
}

function Swatch({ color, glyph = "━━", label }: SwatchProps) {
  return (
    <p style={{ margin: 0 }}>
      <span style={{ color }}>{glyph}</span> {label}
    </p>
  );
}

/** How many points, segments, line runs and frames a run holds, and its connectivity hash. */
function RunCounts({ run }: { run: Run }) {
  const meta = run.topology.metadata;
  return (
    <>
      <p style={{ margin: 0 }}>
        {run.topology.points.data.length} points
        · {run.topology.segments.data.length} segments
        · {run.topology.tethers.data.length} line runs
      </p>
      <p style={{ margin: 0 }}>
        {run.length} frame{run.length === 1 ? "" : "s"}
        {run.error ? " before it broke off" : run.complete ? "" : " so far"} · sha{" "}
        {meta.connectivity_sha.slice(0, 12)}
      </p>
    </>
  );
}

const bandRowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0 1rem",
};

const nameLineStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "1rem",
  margin: 0,
  whiteSpace: "nowrap",
};

/**
 * Name, counts, connectivity hash and a legend of `run`, and what is highlighted, over the
 * scene; on a narrow viewer only the name, the legend and a highlight, in a band to place
 * under the scene.
 */
export function RunOverlay({
  run,
  theme,
  highlight,
  forceColoured,
  inspecting,
  inspectable = true,
  narrow,
  references = [],
  hiddenReferences = [],
  onToggleReference,
}: {
  run: Run;
  theme: Theme;
  highlight: PointGroup | null;
  /** Whether segments are coloured by a line grade, which leaves their roles out of the legend. */
  forceColoured: boolean;
  /** Whether the inspector is open, whose width the overlay leaves free. */
  inspecting: boolean;
  /** Whether a click inspects a part, which the overlay then says. */
  inspectable?: boolean;
  /** Whether the viewer is narrow, as on a phone, where the overlay is a band. */
  narrow: boolean;
  /** References listed under the colours, each a switch. */
  references?: LoadedReference[];
  /** The names of the references hidden. */
  hiddenReferences?: string[];
  onToggleReference?: (name: string) => void;
}) {
  const meta = run.topology.metadata;
  const { ink, muted } = theme.text;
  const colors = theme.structure;
  const roles = new Set(segmentRoles(run.topology));
  const tubeCount = run.topology.tubes.data.length;
  const faceCount = run.topology.canopy_faces.data.length;
  const anchorCount = anchorPoints(run.topology).length;
  const anchorLabel =
    anchorCount === 1
      ? "1 fixed point, the ground anchor"
      : `${anchorCount} fixed points, the ground anchors`;
  const highlighted =
    highlight && `${highlight.block === "bodies" ? "body" : "station"} ${highlight.name}`;
  const legend = (
    <div style={narrow ? bandRowStyle : { margin: "0.6rem 0 0" }}>
      {(Object.keys(ROLE_LABELS) as SegmentRole[])
        .filter((role) => roles.has(role) && !forceColoured)
        .map((role) => (
          <Swatch key={role} color={colors[role]} label={ROLE_LABELS[role]} />
        ))}
      {tubeCount > 0 && <Swatch color={colors.tube} label={`${tubeCount} tubes between bodies`} />}
      {faceCount > 0 && (
        <Swatch color={colors.canopy} glyph="▬" label={`${faceCount} canopy faces`} />
      )}
      {anchorCount > 0 && <Swatch color={colors.anchor} glyph="▲" label={anchorLabel} />}
    </div>
  );
  const referenceLegend = references.length > 0 && onToggleReference && (
    <ReferenceLegend
      references={references}
      hidden={hiddenReferences}
      theme={theme}
      onToggle={onToggleReference}
    />
  );
  if (narrow) {
    return (
      <div style={{ ...stripStyle(theme), paddingBottom: 0 }}>
        <p style={nameLineStyle}>
          <span style={{ color: ink }}>{meta.name}</span>
          <span style={{ color: colors.highlight }}>{highlighted}</span>
        </p>
        {legend}
        {referenceLegend}
      </div>
    );
  }
  return (
    <div
      style={{
        ...overlayStyle,
        color: muted,
        maxWidth: inspecting ? `max(50%, calc(100% - ${INSPECTOR_WIDTH} - 3.5rem))` : undefined,
      }}
    >
      <p style={{ color: ink, margin: 0 }}>{meta.name}</p>
      <RunCounts run={run} />
      {legend}
      {referenceLegend}
      <p style={{ margin: "0.6rem 0 0", color: colors.highlight }}>
        {highlighted ?? (inspectable && "click a point, segment, anchor or wing to inspect it")}
      </p>
    </div>
  );
}

/** `speed` as the speed list shows it, marked ◀ where it plays backwards. */
const speedLabel = (speed: number) => `${speed < 0 ? "◀ " : ""}${Math.abs(speed)}×`;

/**
 * Play or pause, the playback speed, following the kite or showing the whole flight,
 * resetting the camera, and showing the body view, those `settings` show.
 */
function Transport({
  playing,
  onPlaying,
  speed,
  onSpeed,
  follow,
  onFollow,
  onWholeFlight,
  moved,
  onReset,
  bodyShown,
  onBodyShown,
  settings,
}: {
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  /** Whether the camera follows the kite, or undefined for a run with no kite. */
  follow?: boolean;
  onFollow: () => void;
  onWholeFlight: () => void;
  /** Whether the camera stands anywhere but where it started. */
  moved: boolean;
  onReset: () => void;
  /** Whether the body view is shown, or undefined where it is not for the user to choose. */
  bodyShown?: boolean;
  onBodyShown: (shown: boolean) => void;
  settings: ViewerSettings;
}) {
  const { theme, controls } = settings;
  return (
    <>
      {controls.play && (
        <button
          type="button"
          aria-label={playing ? "pause" : "play"}
          onClick={() => onPlaying(!playing)}
          style={{ ...buttonStyle(theme, true), minWidth: "2.5em" }}
        >
          {playing ? "❚❚" : "▶"}
        </button>
      )}
      {controls.speed && (
        <select
          aria-label="speed"
          value={speed}
          onChange={(event) => onSpeed(Number(event.target.value))}
          style={selectStyle(theme)}
        >
          {SPEEDS.map((choice) => (
            <option key={choice} value={choice}>
              {speedLabel(choice)}
            </option>
          ))}
        </select>
      )}
      {controls.follow && follow !== undefined && (
        <button
          type="button"
          aria-pressed={follow}
          onClick={onFollow}
          style={buttonStyle(theme, follow)}
        >
          follow kite
        </button>
      )}
      {controls.follow && follow !== undefined && (
        <button
          type="button"
          aria-pressed={!follow}
          onClick={onWholeFlight}
          style={buttonStyle(theme, !follow)}
        >
          whole flight
        </button>
      )}
      {controls.reset_view && (
        <button
          type="button"
          disabled={!moved}
          onClick={onReset}
          style={buttonStyle(theme, false, moved)}
        >
          reset view
        </button>
      )}
      {bodyShown !== undefined && (
        <button
          type="button"
          aria-pressed={bodyShown}
          onClick={() => onBodyShown(!bodyShown)}
          style={buttonStyle(theme, bodyShown)}
        >
          body frame
        </button>
      )}
    </>
  );
}

/** One of the host's `action`s as a button: its icon alone where `narrow`, else with its label. */
function ActionButton({ action, theme, narrow, onPress }: {
  action: ViewerAction;
  theme: Theme;
  narrow: boolean;
  onPress: () => void;
}) {
  const { label, icon } = action;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onPress}
      style={{ ...buttonStyle(theme), display: "inline-flex", alignItems: "center", gap: "0.4em" }}
    >
      {icon && (
        <svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden fill="currentColor">
          <path d={icon} />
        </svg>
      )}
      {(!icon || !narrow) && label}
    </button>
  );
}

/** Whether the primary pointer is a mouse or pen, which may orbit the camera. */
function finePointer(): boolean {
  return typeof matchMedia !== "function" || matchMedia("(pointer: fine)").matches;
}

/** A value as written: a string as it is, anything else as JSON. */
function formatSetting(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The entries of `settings` with a nested object's entries named by their path in it. */
function flatEntries(settings: Record<string, unknown>, prefix = ""): [string, unknown][] {
  return Object.entries(settings).flatMap(([name, value]): [string, unknown][] =>
    isRecord(value) ? flatEntries(value, `${prefix}${name}/`) : [[`${prefix}${name}`, value]],
  );
}

/** A group of name–value rows under `title`, if given; nothing where `settings` is empty. */
function SettingsRows({ title, settings, ink }: {
  title?: string;
  settings: Record<string, unknown>;
  ink: string;
}) {
  const rows = flatEntries(settings);
  if (rows.length === 0) return null;
  return (
    <tbody>
      {title && (
        <tr>
          <th colSpan={2} scope="colgroup" style={{ fontWeight: 400, paddingTop: "0.6rem" }}>
            {title}
          </th>
        </tr>
      )}
      {rows.map(([name, value]) => (
        <tr key={name}>
          <th scope="row" style={nameCellStyle}>{name}</th>
          <td style={{ color: ink, verticalAlign: "top" }}>{formatSetting(value)}</td>
        </tr>
      ))}
    </tbody>
  );
}

/**
 * An info button opening a box under it: the run's `note`, then what produced it, its kind,
 * its other plain entries and a titled group for each object, such as its parameters.
 */
export function RunInfo({ note, provenance = {}, theme = DEFAULT_THEME }: {
  /** The run's description, from its structure document. */
  note?: string;
  /** What produced the run, from its `run` metadata key. */
  provenance?: RunProvenance;
  /** The default theme where not given. */
  theme?: Theme;
}) {
  const { ink } = theme.text;
  const { kind, ...entries } = provenance;
  const plain = Object.entries(entries).filter(([, value]) => !isRecord(value));
  const groups = Object.entries(entries).flatMap(([title, value]) =>
    isRecord(value) ? [{ title, settings: value }] : [],
  );
  return (
    <details>
      <summary
        aria-label="about this run"
        style={{ ...buttonStyle(theme), listStyle: "none", fontStyle: "italic" }}
      >
        i
      </summary>
      <div style={{ ...boxStyle(theme), ...infoBoxStyle }}>
        {note && <p style={noteStyle}>{note}</p>}
        {kind && <p style={{ color: ink, margin: 0 }}>{kind}</p>}
        <table style={infoTableStyle}>
          <SettingsRows settings={Object.fromEntries(plain)} ink={ink} />
          {groups.map(({ title, settings }) => (
            <SettingsRows key={title} title={title} settings={settings} ink={ink} />
          ))}
        </table>
      </div>
    </details>
  );
}

/**
 * The host's `actions` and the run's info button, over the scene's top-right corner or
 * left of the inspector open there.
 */
export function Toolbar({ actions, press, note, provenance, theme, narrow, besideInspector }: {
  actions: ViewerAction[];
  /** Called with the action pressed. */
  press: (action: ViewerAction) => void;
  /** The run's description; with no `note` and no `provenance`, no info button. */
  note?: string;
  /** What produced the run. */
  provenance?: RunProvenance;
  theme: Theme;
  /** Whether the viewer is narrow, as on a phone, where an action shows its icon alone. */
  narrow: boolean;
  besideInspector: boolean;
}) {
  const info = Boolean(note) || provenance !== undefined;
  if (actions.length === 0 && !info) return null;
  return (
    <div
      role="toolbar"
      style={{
        ...toolbarStyle,
        ...(besideInspector ? besideInspectorStyle : {}),
        font: themeFont(theme),
      }}
    >
      {actions.map((action) => (
        <ActionButton
          key={action.label}
          action={action}
          theme={theme}
          narrow={narrow}
          onPress={() => press(action)}
        />
      ))}
      {info && <RunInfo note={note} provenance={provenance} theme={theme} />}
    </div>
  );
}

/**
 * What drawing `run` needs, made once per run and again once it is whole: the sizes of its
 * first frame, and what is derived from its frames, which extends as they arrive.
 */
function derivedOf(run: Run) {
  return {
    run,
    complete: run.complete,
    span: framing(run.frames[0]).span,
    kiteSpan: framing(run.frames[0], kitePoints(run)).span,
    forces: runForces(run),
    lines: new LineGrades(run),
    candidates: candidateQuantities(run),
    times: runTimes(run),
    path: kitePath(run),
    cycleMarks: run.complete ? cycleMarks(run) : [],
  };
}

/** The time where each complete pumping cycle of `run` begins, and where the last ends [s]. */
function cycleMarks(run: Run): number[] {
  const cycles = pumpingPower(run)?.cycles ?? [];
  if (cycles.length === 0) return [];
  const times = runTimes(run).values;
  return [...cycles.map(({ start }) => times[start]), times[cycles[cycles.length - 1].end]];
}

/** What drawing a run needs at one moment of its growth. */
interface RunNow {
  run: Run;
  /** Whether the run is whole. */
  complete: boolean;
  span: number;
  kiteSpan: number;
  /** The forces drawn as arrows of which one so far is not zero. */
  arrows: ForceArrows[];
  /** What the lines can be coloured by so far. */
  grades: LineGradeId[];
  metresPerNewton: number;
  /** The quantities worth a panel so far. */
  quantities: Quantity[];
  /** The time of each frame so far. */
  times: Float64Array;
  /** The kite's position in each frame so far; none without a kite. */
  path?: Float64Array;
  /** Where each complete pumping cycle begins and the last ends [s], once the run is whole. */
  cycleMarks: number[];
  /** The names of the references the host gives. */
  references: string[];
}

/**
 * What drawing `derived`'s run needs now, showing `quantities` beside `references` and
 * offering the line colours of `lineColours` the run has so far.
 */
function runNow(
  derived: ReturnType<typeof derivedOf>,
  quantities: Quantity[],
  references: string[],
  lineColours: LineGradeId[],
): RunNow {
  const arrows = derived.forces.filter(({ largest }) => largest > 0);
  return {
    ...derived,
    arrows,
    grades: derived.lines.offered.filter((id) => lineColours.includes(id)),
    quantities,
    references,
    times: derived.times.values,
    path: derived.path?.values,
    metresPerNewton: arrowScale(arrows, derived.kiteSpan),
  };
}

/** What a run's scene draws at `frame` beside the structure, and how. */
interface RunSceneProps {
  now: RunNow;
  theme: Theme;
  frame: number;
  /** The frame the trail was last cleared at, by a seek. */
  cleared: number;
  /** Whether the run plays backwards, so the trail lies ahead of the cursor in time. */
  backwards: boolean;
  camera: CameraView;
  onCamera: (camera: CameraView) => void;
  /** Called on a double-click; none to ignore it. */
  onDoubleClick?: () => void;
  /** What the structure highlights and colours, and what a click on it does. */
  marks: StructureMarks;
  shownForces: ForcesShown;
  /** The references drawn beside the run. */
  references: ColouredReference[];
  /** Whether the camera may be orbited. */
  orbit: boolean;
}

/** The 3D scene of `run` at `frame`: sky, ground, structure, force arrows, trail and camera. */
function RunScene({
  now,
  theme,
  frame,
  cleared,
  backwards,
  camera,
  onCamera,
  onDoubleClick,
  marks,
  shownForces,
  references,
  orbit,
}: RunSceneProps) {
  const { scene } = theme;
  const { run, span, kiteSpan, metresPerNewton, times, path } = now;
  const drawn = now.arrows.filter(({ key }) => shownForces[key]);
  const arrows = drawn.map((force) => ({
    key: force.key,
    ends: arrowEnds(run, force, frame, metresPerNewton),
  }));
  const kiteNow = path && threePoint(kiteAt(path, frame));
  const { seconds } = scene.trail;
  const trailFrom = trailStart(times, cleared, frame, seconds, backwards);
  const trailUntil = seconds === null ? (backwards ? 0 : times.length - 1) : frame;
  return (
    <Canvas
      flat
      camera={{
        fov: FIELD_OF_VIEW,
        near: 0.1,
        far: sceneDepth(scene, span),
      }}
      style={orbit ? undefined : { touchAction: "pan-y" }}
      onDoubleClick={onDoubleClick}
    >
      <color attach="background" args={[scene.sky]} />
      {scene.fog && <fog attach="fog" args={[scene.sky, scene.fog.near, scene.fog.far]} />}
      <Lights scene={scene} />
      <Structure run={run} frame={run.frames[frame]} theme={theme} {...marks} />
      {arrows.map(({ key, ends }) => (
        <ForceArrowsView
          key={key}
          ends={ends}
          color={theme.forces[key]}
          width={theme.forces.arrow_width}
          span={kiteSpan}
        />
      ))}
      {path && (
        <Trail
          path={path}
          from={trailFrom}
          until={trailUntil}
          to={frame}
          color={scene.trail.colour}
          width={scene.trail.width}
        />
      )}
      {references.map(({ reference, colour }) => (
        <ReferenceGhost
          key={reference.name}
          reference={reference}
          colour={colour}
          time={times[frame]}
          theme={theme}
          kiteSpan={kiteSpan}
        />
      ))}
      <Ground scene={scene} span={span} />
      <CameraRig camera={camera} kite={kiteNow ?? null} orbit={orbit} onCamera={onCamera} />
    </Canvas>
  );
}

type LoadedRunProps = Pick<
  SymAWEViewerProps,
  "view" | "initialView" | "onViewChange" | "actions"
> & {
  run: Run;
  settings: ViewerSettings;
  /** The viewer's box, where a press or focus gives it the playback keys. */
  box: RefObject<HTMLDivElement | null>;
  /** The names of the references the host gives, which a view may hide. */
  referenceNames: string[];
  /** Those references loaded so far. */
  references: LoadedReference[];
};

/**
 * The scene, overlays and panels of a loaded `run`, showing `view` where the host sets it,
 * else its own view, opening on `initialView`.
 */
function LoadedRun({
  run,
  view: given,
  initialView,
  onViewChange,
  actions = [],
  settings,
  box,
  referenceNames,
  references,
}: LoadedRunProps) {
  const { theme, controls } = settings;
  const derived = useMemo(() => derivedOf(run), [run, run.complete]);
  const informative = informativeQuantities(derived.candidates, controls.open_panels);
  const quantities = useMemo(() => informative, [derived, quantityIds(informative)]);
  const now = runNow(derived, quantities, referenceNames, controls.line_colours);
  const { arrows, grades, times, path } = now;
  const [openedOn] = useState(now);
  const opening = useMemo(() => openingView(openedOn, controls), [openedOn, controls]);
  const { single } = run;
  const moving = !single;

  const [opensOn] = useState(initialView);
  const [changed, setChanged] = useState<Partial<ViewerView>>({});
  // Any camera the view leaves open frames the flight as far as it had come on opening.
  const context = { ...now, path: openedOn.path };
  const initial = resolveView(opensOn, context, opening);
  const resolved = given === undefined ? initial : resolveView(given, context, opening);
  const asked = given === undefined ? { ...initial.view, ...changed } : resolved.view;
  const view: ViewerView = {
    ...asked,
    selection: useSame(asked.selection),
    panels: useSame(asked.panels),
    hiddenReferences: useSame(asked.hiddenReferences),
  };
  const dropped = resolved.dropped.join(", ");
  useEffect(() => {
    if (!dropped) return;
    const yet = run.complete ? "" : " yet";
    console.warn(`SymAWEViewer dropped from the view what this run cannot show${yet}: ${dropped}`);
  }, [dropped, run.complete]);

  const latest = useRef(view);
  latest.current = view;
  const change = (patch: Partial<ViewerView>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    if (given === undefined) setChanged((before) => ({ ...before, ...patch }));
    onViewChange?.(next);
  };

  const [highlight, setHighlight] = useState<PointGroup | null>(null);
  const current = nearestFrame(times, view.time);
  const [cleared, setCleared] = useState(current);
  const moveTo = (next: number, clear: boolean) => {
    if (clear) setCleared(next);
    change({ time: times[next] });
  };
  const backwards = view.speed < 0;
  useEffect(() => setCleared(current), [backwards]);
  usePlayback({
    times,
    complete: run.complete,
    frame: current,
    playing: view.playing && moving,
    speed: view.speed,
    onFrame: moveTo,
  });
  const step = (direction: 1 | -1) => {
    moveTo(stepFrame(times, nearestFrame(times, latest.current.time), direction), true);
  };
  const faster = (direction: 1 | -1) => {
    change({ speed: nextSpeed(latest.current.speed, direction) });
  };
  const toggle = () => change({ playing: !latest.current.playing });
  useTransportKeys({
    toggle: controls.play && moving ? toggle : undefined,
    step: moving ? step : undefined,
    speed: controls.speed && moving ? faster : undefined,
  }, box);
  const [viewsBox, viewsWidth] = useWidth();
  const narrow = viewsWidth < NARROW;
  const [orbit] = useState(finePointer);
  const body = useMemo(
    () => (controls.body_view ? bodyFrames(run) : undefined),
    [run, controls.body_view],
  );
  const [bodyAsked, setBodyAsked] = useState(false);
  const bodyDrawn = !narrow || bodyAsked;

  const { panels } = view;
  const setPanels = (next: string[][]) => change({ panels: next });
  const selected = controls.inspector ? view.selection : null;
  const setSelected = (selection: Part | null) => change({ selection });
  const selectedQuantities = useMemo(
    () => (selected ? partQuantities(run, selected) : []),
    [run, selected],
  );
  const selectedPanels = useMemo(
    () => (selected ? partPanels(selected, selectedQuantities) : []),
    [selected, selectedQuantities],
  );
  const lines = view.lines ? derived.lines.get(view.lines)! : null;
  const { low = 0, high = 0 } = lines ?? {};
  const segmentColors = useMemo(
    () => (lines ? lineColors(lines.row(current), { low, high }, theme.forces) : undefined),
    [lines, current, low, high, theme.forces, run.length],
  );
  const timed = Boolean(run.column("time"));
  const initialCamera = useSame(initial.view.camera);
  const startingCamera = useMemo(
    () =>
      initialCamera.mode === view.camera.mode
        ? initialCamera
        : openingCamera(now, view.camera.mode),
    [initialCamera, derived, run.length, view.camera.mode],
  );
  const moved = JSON.stringify(view.camera) !== JSON.stringify(startingCamera);
  const resetCamera = () => change({ camera: startingCamera });
  const shownReferences = useMemo(
    () =>
      references.flatMap((reference, index) =>
        view.hiddenReferences.includes(reference.name)
          ? []
          : [{ reference, colour: referenceColour(theme, index) }],
      ),
    [references, view.hiddenReferences, theme],
  );
  const toggleReference = (name: string) => {
    const hidden = latest.current.hiddenReferences;
    change({
      hiddenReferences: hidden.includes(name)
        ? hidden.filter((other) => other !== name)
        : [...hidden, name],
    });
  };
  const legend = controls.legend && (
    <RunOverlay
      run={run}
      theme={theme}
      highlight={highlight}
      forceColoured={lines !== null}
      inspecting={selected !== null}
      inspectable={controls.inspector}
      narrow={narrow}
      references={references}
      hiddenReferences={view.hiddenReferences}
      onToggleReference={toggleReference}
    />
  );
  const marks: StructureMarks = {
    highlight,
    onPick: (pick: PointPick) => setHighlight(nextGroup(pick, highlight)),
    segmentColors,
    selected,
    onSelect: controls.inspector ? setSelected : undefined,
    onMiss: () => {
      setHighlight(null);
      if (controls.inspector) setSelected(null);
    },
  };

  return (
    <>
      <div ref={viewsBox} style={{ ...viewsStyle, flexDirection: narrow ? "column" : "row" }}>
        <div style={sceneStyle}>
          <RunScene
            now={now}
            theme={theme}
            frame={current}
            cleared={cleared}
            backwards={backwards}
            camera={view.camera}
            onCamera={(camera) => change({ camera })}
            onDoubleClick={controls.reset_view ? resetCamera : undefined}
            marks={marks}
            shownForces={view.forces}
            references={shownReferences}
            orbit={orbit}
          />
          {!narrow && legend}
          {controls.forces && (
            <ForceControls
              grades={grades}
              lines={lines}
              arrows={arrows}
              shown={view.forces}
              theme={theme}
              folded={narrow}
              onLines={(grade) => change({ lines: grade })}
              onChange={(shown) => change({ forces: shown })}
            />
          )}
          {selected && (
            <Inspector
              run={run}
              part={selected}
              quantities={selectedQuantities}
              frame={current}
              pinned={new Set(panels.flat())}
              onPin={
                controls.pin && !single ? (id) => setPanels([...panels, [id]]) : undefined
              }
              onSelect={setSelected}
              onClose={() => setSelected(null)}
              theme={theme}
            />
          )}
          <Toolbar
            actions={actions}
            press={(action) => action.onClick(view, run)}
            note={controls.info ? run.topology.metadata.note : undefined}
            provenance={controls.info ? run.provenance : undefined}
            theme={theme}
            narrow={narrow}
            besideInspector={selected !== null}
          />
          {controls.readout && !single && (
            <FlightReadout
              quantities={quantities}
              times={times}
              timed={timed}
              backwards={backwards}
              frame={current}
              theme={theme}
            />
          )}
        </div>
        {body && bodyDrawn && (
          <BodyView
            run={run}
            frames={body}
            frame={current}
            theme={theme}
            orbit={orbit}
            marks={marks}
          />
        )}
      </div>
      {narrow && legend}
      <RunPanels
        run={run}
        quantities={quantities}
        references={shownReferences}
        marks={now.cycleMarks}
        frame={current}
        onSeek={(next) => moveTo(next, true)}
        panels={panels}
        partPanels={selectedPanels}
        onPanelsChange={setPanels}
        open={view.panelsOpen}
        onOpenChange={(panelsOpen) => change({ panelsOpen })}
        controls={controls}
        theme={theme}
        transport={
          <Transport
            playing={view.playing}
            onPlaying={(playing) => change({ playing })}
            speed={view.speed}
            onSpeed={(speed) => change({ speed })}
            follow={path ? view.camera.mode === "follow" : undefined}
            onFollow={() =>
              change({
                camera:
                  view.camera.mode === "follow"
                    ? letGo(view.camera, kiteAt(path!, current))
                    : openingCamera(now, "follow"),
              })
            }
            onWholeFlight={() => change({ camera: openingCamera(now, "free") })}
            moved={moved}
            onReset={resetCamera}
            bodyShown={body && narrow ? bodyAsked : undefined}
            onBodyShown={setBodyAsked}
            settings={settings}
          />
        }
      />
    </>
  );
}

/** Settings once resolved, or why they were refused; neither while they are fetched. */
interface LoadedSettings {
  settings?: ViewerSettings;
  error?: Error;
}

/**
 * The settings `source` gives, resolved at once where it is a built-in or the settings
 * themselves and fetched where it is a URL, those given before until then, or why they
 * were refused.
 */
function useSettings(source?: SettingsSource): LoadedSettings {
  const key = typeof source === "string" ? source : JSON.stringify(source ?? {});
  const url = typeof source === "string" && isSettingsUrl(source) ? source : null;
  const now = useMemo(() => {
    if (url) return {};
    try {
      const settings =
        typeof source === "string" ? builtInSettings(source) : resolveSettings(source ?? {});
      return { settings };
    } catch (error) {
      return { error: error as Error };
    }
  }, [key]);
  const [fetched, setFetched] = useState<{ url: string } & LoadedSettings>();
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadSettings(url).then(
      (settings) => live && setFetched({ url, settings }),
      (error: Error) => live && setFetched({ url, error }),
    );
    return () => {
      live = false;
    };
  }, [url]);
  const shown = useRef<LoadedSettings>({});
  if (!url) shown.current = now;
  else if (fetched?.url === url) shown.current = fetched;
  return shown.current;
}

/** `value`, as the same object while it holds the same JSON. */
function useSame<T>(value: T): T {
  const kept = useRef(value);
  if (JSON.stringify(kept.current) !== JSON.stringify(value)) kept.current = value;
  return kept.current;
}

const quantityIds = (quantities: Quantity[]) => quantities.map(({ id }) => id).join();

/** Renders again each time `run` grows or ends. */
function useGrowth(run?: Run) {
  const subscribe = useCallback(
    (change: () => void) => run?.subscribe(change) ?? (() => {}),
    [run],
  );
  useSyncExternalStore(subscribe, () => (run ? `${run.length} ${run.complete}` : ""));
}

/**
 * Drop-in run viewer: give it a `src`, `data` or `run` and size its parent. Everything inside
 * its box is its own: the scene, the panels, the controls and how they look, which
 * `settings` choose. A run of more than one frame plays on load, looping at real time once
 * it is whole and following its newest frames while it grows.
 */
export function SymAWEViewer({
  src,
  data,
  run: given,
  fetchOptions,
  settings: source,
  references = NO_REFERENCES,
  className,
  style,
  onLoad,
  onError,
  ...view
}: SymAWEViewerProps) {
  const [loaded, setLoaded] = useState<{ run: Run; id: number } | null>(null);
  const loads = useRef(0);
  const [runError, setRunError] = useState<string | null>(null);
  const { settings, error: settingsError } = useSettings(source);
  const theme = (settings ?? DEFAULT_SETTINGS).theme;

  const latest = useRef({ fetchOptions, onLoad, onError });
  latest.current = { fetchOptions, onLoad, onError };
  const loadedReferences = useReferences(references, fetchOptions, (error) =>
    latest.current.onError?.(error),
  );

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current && box.current.clientHeight === 0) {
      console.warn(
        "SymAWEViewer rendered into a zero-height box. It fills its parent, " +
          "so give the parent a height — a className on the viewer itself " +
          "cannot override its inline height.",
      );
    }
  });

  useEffect(() => {
    if (settingsError) latest.current.onError?.(settingsError);
  }, [settingsError]);

  useEffect(() => {
    let live = true;
    const download = new AbortController();
    const fail = (err: unknown) => {
      if (!live) return;
      const wrapped = err instanceof Error ? err : new Error(String(err));
      setRunError(wrapped.message);
      latest.current.onError?.(wrapped);
    };
    const succeed = (run: Run) => {
      if (!live) return;
      loads.current += 1;
      setLoaded({ run, id: loads.current });
      latest.current.onLoad?.(run);
    };

    setLoaded(null);
    setRunError(null);

    if (given) {
      succeed(given);
    } else if (data) {
      try {
        succeed(decodeRun(data));
      } catch (err) {
        fail(err);
      }
    } else if (src) {
      const options = latest.current.fetchOptions;
      const signal = options?.signal
        ? AbortSignal.any([options.signal, download.signal])
        : download.signal;
      streamRun(src, { ...options, signal }).then(succeed, fail);
    } else {
      fail(new Error("SymAWEViewer needs a src, data or run prop"));
    }

    return () => {
      live = false;
      download.abort();
    };
  }, [src, data, given]);

  const run = loaded?.run;
  useGrowth(run);
  const broken = run?.error;
  useEffect(() => {
    if (broken) latest.current.onError?.(broken);
  }, [broken]);

  const outer: CSSProperties = {
    background: theme.scene.sky,
    color: theme.text.muted,
    font: themeFont(theme, 1, 1.6),
  };
  const runFailure = runError ?? (run?.length === 0 ? broken?.message : undefined);
  const failure = settingsError
    ? { what: "settings", message: settingsError.message }
    : runFailure && { what: "run", message: runFailure };

  if (failure) {
    return (
      <div ref={box} className={className} style={{ ...centred, ...outer, ...style }}>
        <div style={{ maxWidth: "36rem", padding: "2rem" }}>
          <p style={{ color: theme.text.warning, margin: 0 }}>failed to load {failure.what}</p>
          <p style={{ color: theme.text.ink, marginTop: "0.75rem" }}>{failure.message}</p>
        </div>
      </div>
    );
  }

  if (!loaded || !settings || loaded.run.length === 0) {
    return (
      <div ref={box} className={className} style={{ ...centred, ...outer, ...style }}>
        <p style={{ margin: 0 }}>loading…</p>
      </div>
    );
  }

  return (
    <div ref={box} className={className} style={{ ...column, ...outer, ...style }}>
      <LoadedRun
        key={loaded.id}
        run={loaded.run}
        settings={settings}
        box={box}
        referenceNames={references.map(({ name }) => name)}
        references={loadedReferences}
        {...view}
      />
    </div>
  );
}
