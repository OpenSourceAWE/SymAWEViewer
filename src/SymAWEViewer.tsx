import {
  Children,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { BodyView, bodyPlaces } from "./BodyView";
import { ButtonGroup, type GroupedButton } from "./ButtonGroup";
import { ForceControls } from "./ForceControls";
import { framing, lineColors, type StructureMarks } from "./Structure";
import { LineGrades, type LineGrade, type LineGradeId } from "./lines";
import { buttonStyle, cardStyle, labelStyle, themeFont } from "./chrome";
import { Loops } from "./eights";
import { Guides, type Guide } from "./guides";
import { Inspector } from "./Inspector";
import { Legend } from "./Legend";
import { useStillOffScreen } from "./onScreen";
import { RunCanvas, type DrawnRun, type RunPicture } from "./RunCanvas";
import { RunInfo } from "./RunInfo";
import { SHORTCUTS, useKeys, type KeyActions } from "./shortcuts";
import { PlayButton, SpeedButtons } from "./Transport";
import { panelReferences, RunPanels, useWidth } from "./TimePanel";
import { ShareDialog, type Look, type RunLink } from "./ShareDialog";
import { referenceColour } from "./ReferenceView";
import { useReferences, type LoadedReference, type Reference } from "./references";
import { FlightReadout } from "./Readout";
import { CameraRig } from "./Scene";
import {
  nextSpeed,
  stepFrame,
  usePlayback,
} from "./playback";
import {
  candidateQuantities,
  informativeQuantities,
  pumpingPower,
  findQuantity,
  nearestFrame,
  partPanels,
  partQuantities,
  quantityLabel,
  runForces,
  runTimes,
  type Quantity,
} from "./quantities";
import {
  groundStation,
  kitePath,
  kitePoints,
  nextGroup,
  type Part,
  type PointGroup,
  type PointPick,
} from "./parts";
import {
  builtInSettings,
  DEFAULT_SETTINGS,
  isSettingsUrl,
  loadSettings,
  resolveSettings,
  type SettingsSource,
  type Controls,
  type Theme,
  type ViewerSettings,
} from "./settings";
import { decodeRun, streamRun, type Run } from "./run";
import {
  kiteAt,
  letGo,
  openingCamera,
  openingView,
  resolveView,
  threePoint,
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
  /** Lines drawn in the world view, such as the path a kite is to fly. */
  guides?: Guide[];
  /**
   * The address of the run, which the share dialog gives beside its video. Where the run has none
   * before the host saves it, a function that saves it, given the video if one was made, and
   * returns its address, or null where the visitor thought better of it.
   */
  link?: RunLink;
  className?: string;
  style?: CSSProperties;
  /** Called with each run as it opens, which with `src` or `run` may still be growing. */
  onLoad?: (run: Run) => void;
  /** Called with why the settings, the run or a reference could not be shown whole. */
  onError?: (error: Error) => void;
}

const NO_REFERENCES: Reference[] = [];
const NO_GUIDES: Guide[] = [];

/**
 * Below this viewer width [px] actions show icons alone, the legend moves under the scene,
 * the force box folds to a button and the body view stands under the scene only on request.
 */
const NARROW = 720;

const fill: CSSProperties = {
  position: "relative",
  boxSizing: "border-box",
  width: "100%",
  height: "100%",
};

/** The views and panels of a run under each other. */
const columnStyle: CSSProperties = { ...fill, display: "flex", flexDirection: "column" };

/**
 * Where the host sets the viewer's height, the views take what the panels leave of it, and
 * give way before they do. Else they are as tall as its `--symawe-views-height`, and the viewer
 * grows to hold the panels.
 */
const viewsStyle: CSSProperties = {
  display: "flex",
  flex: "1 1000 var(--symawe-views-height, clamp(320px, 60vh, 640px))",
};

/** The least share of the viewer's height its views take, where it is not narrow. */
const VIEWS_SHARE = "69%";

const sceneStyle: CSSProperties = {
  position: "relative",
  flex: "3 1 0",
  minWidth: 0,
  minHeight: 0,
  overflow: "hidden",
};

/** Holds the place of the views while there is no run to show. */
const centred: CSSProperties = { ...viewsStyle, alignItems: "center", justifyContent: "center" };

const headStyle: CSSProperties = {
  position: "absolute",
  top: "0.8rem",
  left: "1rem",
  right: "1rem",
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "flex-end",
  alignItems: "flex-start",
  gap: "0.5rem",
  pointerEvents: "none",
};

/**
 * Where the viewer is not narrow the title and the inspector under it float left and the
 * controls right, so an inspector too wide to stand beside the controls drops below them.
 */
const floatingHeadStyle: CSSProperties = { ...headStyle, display: "block", bottom: "0.8rem" };

const headControlsStyle: CSSProperties = {
  float: "right",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "0.5rem",
};

/** Leaves what it holds to wrap among its neighbours, where the viewer is narrow. */
const spreadStyle: CSSProperties = { display: "contents" };

const toolbarStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "flex-end",
  gap: "0.5rem",
  pointerEvents: "auto",
};

const infoPlace: CSSProperties = { position: "absolute", left: "1rem", bottom: "0.8rem" };

/** `theme` with half its gap. */
function halfGap(theme: Theme): Theme {
  return { ...theme, surface: { ...theme.surface, gap: theme.surface.gap / 2 } };
}

/** An arrow out of a tray. */
const SHARE_ICON =
  "M12 2 7 7l1.4 1.4L11 5.8V16h2V5.8l2.6 2.6L17 7zM5 11h3v2H6v7h12v-7h-2v-2h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z";

/**
 * An `action` as a button: its icon alone where `narrow`, else with its label. A `main` one always
 * has its label, and stands out by the theme's accent.
 */
function ActionButton({ action, theme, narrow, main = false, onPress }: {
  action: Pick<ViewerAction, "label" | "icon">;
  theme: Theme;
  narrow: boolean;
  main?: boolean;
  onPress: () => void;
}) {
  const { label, icon } = action;
  const { accent } = theme.text;
  const standingOut: CSSProperties = { borderColor: accent, boxShadow: `inset 0 0 0 1px ${accent}`, fontWeight: 600 };
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onPress}
      style={{
        ...buttonStyle(theme),
        ...(main && standingOut),
        display: "inline-flex",
        alignItems: "center",
        gap: "0.4em",
      }}
    >
      {icon && (
        <svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden fill={main ? accent : "currentColor"}>
          <path d={icon} />
        </svg>
      )}
      {(main || !icon || !narrow) && label}
    </button>
  );
}

/** Whether the primary pointer is a mouse or pen, which hovers and comes with a keyboard. */
function finePointer(): boolean {
  return typeof matchMedia !== "function" || matchMedia("(pointer: fine)").matches;
}

/** The host's `actions` before `children`, the viewer's own buttons; nothing without either. */
export function Toolbar({ actions, press, theme, narrow, children }: {
  actions: ViewerAction[];
  /** Called with the action pressed. */
  press: (action: ViewerAction) => void;
  theme: Theme;
  /** Whether the viewer is narrow, as on a phone, where an action shows its icon alone. */
  narrow: boolean;
  children?: ReactNode;
}) {
  if (actions.length === 0 && Children.toArray(children).length === 0) return null;
  return (
    <div role="toolbar" style={{ ...toolbarStyle, ...(narrow ? spreadStyle : {}) }}>
      {actions.map((action) => (
        <ActionButton
          key={action.label}
          action={action}
          theme={theme}
          narrow={narrow}
          onPress={() => press(action)}
        />
      ))}
      {children}
    </div>
  );
}

/** What the pointer and the keys do in a viewer with `controls`, a line each. */
function helpLines(controls: Controls, fine: boolean, seekable: boolean): string[] {
  const offered: [boolean, string][] = [
    [fine, "drag to orbit, right-drag to pan"],
    [fine, "scroll to zoom at the pointer"],
    [fine && controls.reset_view, "double-click to reset the view"],
    [!fine, "drag sideways to orbit, pinch to zoom, drag two fingers to pan"],
    [!fine, "swipe up or down to scroll the page"],
    [controls.inspector, `${fine ? "click" : "tap"} a line, point, anchor or wing to inspect it`],
    [seekable && fine && controls.play, "space to play or pause"],
    [seekable && fine, "left and right arrows step 1 s"],
    [seekable && fine && controls.speed, "shift with an arrow plays slower or faster"],
  ];
  return offered.flatMap(([shown, line]) => (shown ? [line] : []));
}

/**
 * What drawing `run` needs, made once per run and again once it is whole: the sizes of its
 * first frame, and what is derived from its frames, which extends as they arrive.
 */
function derivedOf(run: Run) {
  const path = kitePath(run);
  return {
    run,
    complete: run.complete,
    span: framing(run.frames[0]).span,
    kiteSpan: framing(run.frames[0], kitePoints(run)).span,
    forces: runForces(run),
    lines: new LineGrades(run),
    candidates: candidateQuantities(run),
    times: runTimes(run),
    path,
    loops: path && new Loops(path, groundStation(run)),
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
interface RunNow extends DrawnRun {
  /** Whether the run is whole. */
  complete: boolean;
  /** What the lines can be coloured by so far. */
  grades: LineGradeId[];
  /** The quantities worth a panel so far. */
  quantities: Quantity[];
  /** Where each complete pumping cycle begins and the last ends [s], once the run is whole. */
  cycleMarks: number[];
  /** The names of the references the host gives. */
  references: string[];
  /** How the camera looks at the whole flight. */
  wholeFlight: Controls["whole_flight"];
}

/**
 * What drawing `derived`'s run needs now under `controls`, showing `quantities` beside
 * `references` and offering the line colours of the controls the run has so far.
 */
function runNow(
  derived: ReturnType<typeof derivedOf>,
  quantities: Quantity[],
  references: string[],
  controls: Controls,
): RunNow {
  const arrows = derived.forces.filter(({ largest }) => largest > 0);
  return {
    ...derived,
    arrows,
    grades: derived.lines.offered.filter((id) => controls.line_colours.includes(id)),
    quantities,
    references,
    times: derived.times.values,
    path: derived.path?.values,
    loops: derived.loops?.all ?? [],
    wholeFlight: controls.whole_flight,
  };
}

/**
 * What a video shows of `picture`'s run at each frame and in each look: nothing selected or under
 * the pointer, the lines coloured by `lines` on its scale so far where the look colours them, and
 * the trail as long as the theme sets it.
 */
function filmPicture(picture: RunPicture, lines: LineGrade | null) {
  const { low = 0, high = 0 } = lines ?? {};
  const newest = picture.now.run.length - 1;
  return (frame: number, look: Look): RunPicture => ({
    ...picture,
    frame,
    trail: look.trail,
    cleared: 0,
    backwards: false,
    shownForces: { aero: look.aero, drag: look.drag },
    marks: {
      segmentColors: lines && look.lines
        ? lineColors(lines.row(frame, newest), { low, high }, picture.theme.forces)
        : undefined,
    },
  });
}

type LoadedRunProps = Pick<
  SymAWEViewerProps,
  "view" | "initialView" | "onViewChange" | "actions" | "link"
> & {
  guides: Guide[];
  run: Run;
  settings: ViewerSettings;
  /** The viewer's box, where a press or focus gives it the keys. */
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
  link,
  guides,
  settings,
  box,
  referenceNames,
  references,
}: LoadedRunProps) {
  const { controls } = settings;
  const [viewsBox, viewsWidth] = useWidth();
  const narrow = viewsWidth < NARROW;
  const theme = useMemo(
    () => (narrow ? halfGap(settings.theme) : settings.theme),
    [narrow, settings.theme],
  );
  const { gap } = theme.surface;
  const derived = useMemo(() => derivedOf(run), [run, run.complete]);
  const informative = informativeQuantities(derived.candidates, controls.open_panels);
  const quantities = useMemo(() => informative, [derived, quantityIds(informative)]);
  const now = runNow(derived, quantities, referenceNames, controls);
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
  const seekable = moving && controls.timeline;
  const view: ViewerView = {
    ...asked,
    ...(controls.timeline ? {} : { time: times[times.length - 1], playing: false, speed: 1 }),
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
  const [hovered, setHovered] = useState<Part | null>(null);
  const current = nearestFrame(times, view.time);
  const [cleared, setCleared] = useState(current);
  const moveTo = (next: number, clear: boolean) => {
    if (clear) setCleared(next);
    change({ time: times[next] });
  };
  const [sharing, setSharing] = useState(false);
  const backwards = view.speed < 0;
  useEffect(() => setCleared(current), [backwards]);
  usePlayback({
    times,
    complete: run.complete,
    frame: current,
    playing: view.playing && moving,
    still: sharing,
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
  const [fine] = useState(finePointer);
  const body = useMemo(
    () => (controls.body_view ? bodyPlaces(run) : undefined),
    [run, controls.body_view],
  );
  const [bodyAsked, setBodyAsked] = useState(false);
  const bodyDrawn = !narrow || bodyAsked || !controls.body_button;
  const [bodyReset, setBodyReset] = useState(0);
  const resetBody = controls.reset_view ? () => setBodyReset((count) => count + 1) : undefined;

  const { panels } = view;
  const setPanels = (next: string[][]) => change({ panels: next });
  const selected = controls.inspector ? view.selection : null;
  const setSelected = (selection: Part | null) => change({ selection });
  /** Selects `part` alone, none of the groups of a point clicked before. */
  const selectAlone = (part: Part | null) => {
    setHighlight(null);
    if (controls.inspector) setSelected(part);
  };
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
  const legend = (band: boolean) =>
    controls.legend && (
      <Legend
        run={run}
        theme={theme}
        highlight={highlight}
        graded={lines !== null}
        band={band}
        references={references}
        hiddenReferences={view.hiddenReferences}
        onToggleReference={toggleReference}
      />
    );
  const cycleLines = () => {
    const choices = [null, ...grades];
    change({ lines: choices[(choices.indexOf(latest.current.lines) + 1) % choices.length] });
  };
  const toggleForce = (key: keyof ViewerView["forces"]) => {
    const { forces } = latest.current;
    change({ forces: { ...forces, [key]: !forces[key] } });
  };
  const keys = controls.shortcuts && fine;
  const forceControls = controls.forces && (
    <ForceControls
      grades={grades}
      lines={lines}
      arrows={arrows}
      shown={view.forces}
      theme={theme}
      folded={narrow}
      keys={keys}
      onLines={(grade) => change({ lines: grade })}
      onChange={(shown) => change({ forces: shown })}
    />
  );
  const marks: StructureMarks = {
    highlight,
    onPick: (pick: PointPick) => setHighlight(nextGroup(pick, highlight)),
    segmentColors,
    selected,
    hovered,
    onSelect: controls.inspector
      ? (part) => (part.kind === "point" ? setSelected : selectAlone)(part)
      : undefined,
    onHover: controls.inspector && fine ? setHovered : undefined,
    onMiss: () => selectAlone(null),
  };
  const picture: RunPicture = {
    now,
    theme,
    frame: current,
    trail: true,
    cleared,
    backwards,
    marks,
    shownForces: view.forces,
    references: shownReferences,
  };
  const following = view.camera.mode === "follow";
  const followKite = () =>
    change({
      camera: following ? letGo(view.camera, kiteAt(path!, current)) : openingCamera(now, "follow"),
    });
  // Where the host says from where a run is seen at first, the whole of it is seen from there.
  const stands = initialCamera.mode === "free" && opensOn?.camera?.position !== undefined;
  const showWhole = () => change({ camera: stands ? initialCamera : openingCamera(now, "free") });
  const canFollow = controls.follow && path !== undefined && moving;
  const playbackKeys: KeyActions = seekable
    ? {
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        ...(controls.play && { Space: toggle, "Shift+Space": toggle }),
        ...(controls.speed && {
          "Shift+ArrowLeft": () => faster(-1),
          "Shift+ArrowRight": () => faster(1),
        }),
      }
    : {};
  const letterKeys: KeyActions = {
    ...(canFollow && { [SHORTCUTS.follow]: followKite, [SHORTCUTS.whole]: showWhole }),
    ...(controls.reset_view && { [SHORTCUTS.reset]: resetCamera }),
    ...(body && bodyDrawn && { [SHORTCUTS.resetBody]: resetBody }),
    ...(controls.forces && {
      ...(grades.length > 0 && { [SHORTCUTS.lines]: cycleLines }),
      ...Object.fromEntries(arrows.map(({ key }) => [SHORTCUTS[key], () => toggleForce(key)])),
    }),
  };
  useKeys(box, { ...playbackKeys, ...(controls.shortcuts && letterKeys) });
  const cameraButtons: GroupedButton[] = [
    ...(canFollow
      ? [
          {
            label: "follow kite",
            pressed: following,
            shortcut: keys ? SHORTCUTS.follow : undefined,
            onClick: followKite,
          },
          {
            label: "whole flight",
            pressed: !following,
            shortcut: keys ? SHORTCUTS.whole : undefined,
            onClick: showWhole,
          },
        ]
      : []),
    ...(controls.reset_view
      ? [
          {
            label: "reset view",
            disabled: !moved,
            shortcut: keys ? SHORTCUTS.reset : undefined,
            onClick: resetCamera,
          },
        ]
      : []),
  ];
  const inspector = selected && (
    <Inspector
      run={run}
      part={selected}
      quantities={selectedQuantities}
      frame={current}
      pinned={new Set(panels.flat())}
      onPin={controls.pin && !single ? (id) => setPanels([...panels, [id]]) : undefined}
      onSelect={selectAlone}
      onClose={() => selectAlone(null)}
      band={narrow}
      theme={theme}
    />
  );
  const card = { ...cardStyle(theme), cursor: hovered ? "pointer" : undefined };
  const views: CSSProperties = {
    ...viewsStyle,
    gap,
    flexDirection: narrow ? "column" : "row",
    minHeight: narrow ? 0 : VIEWS_SHARE,
  };

  const [column, still] = useStillOffScreen<HTMLDivElement>(sharing);
  const drawnRun = still(
    <div ref={column} style={{ ...columnStyle, gap }}>
      <div ref={viewsBox} style={views}>
        <div style={{ ...sceneStyle, ...card }}>
          <RunCanvas
            picture={picture}
            projection={controls.projection}
            onDoubleClick={controls.reset_view ? resetCamera : undefined}
          >
            <CameraRig
              camera={view.camera}
              kite={path ? threePoint(kiteAt(path, current)) : null}
              onCamera={(camera) => change({ camera })}
            />
            <Guides guides={guides} />
          </RunCanvas>
          {!narrow && !body && legend(false)}
          <div style={narrow ? headStyle : floatingHeadStyle}>
            <div style={{ float: "left", marginRight: "auto" }}>
              <div style={labelStyle(theme)}>world frame</div>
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
            <div style={narrow ? spreadStyle : headControlsStyle}>
              <Toolbar
                actions={actions}
                press={(action) => action.onClick(latest.current, run)}
                theme={theme}
                narrow={narrow}
              >
                {controls.video && (moving || link) && (
                  <ActionButton
                    action={{ label: moving ? "share video" : "share link", icon: SHARE_ICON }}
                    main
                    theme={theme}
                    narrow={narrow}
                    onPress={() => setSharing(true)}
                  />
                )}
                {narrow && forceControls}
                {cameraButtons.length > 0 && (
                  <ButtonGroup
                    label="camera"
                    buttons={cameraButtons}
                    theme={theme}
                    compact={narrow}
                  />
                )}
              </Toolbar>
              {!narrow && forceControls}
            </div>
            {!narrow && inspector}
          </div>
          {controls.info && (
            <div style={infoPlace}>
              <RunInfo run={run} help={helpLines(controls, fine, seekable)} theme={theme} />
            </div>
          )}
        </div>
        {body && bodyDrawn && (
          <BodyView
            picture={picture}
            places={body}
            card={card}
            reset={bodyReset}
            onReset={resetBody}
            keys={keys}
          >
            {!narrow && legend(false)}
          </BodyView>
        )}
      </div>
      {narrow && legend(true)}
      <RunPanels
        run={run}
        quantities={quantities}
        references={shownReferences}
        marks={now.cycleMarks}
        frame={current}
        backwards={backwards}
        onSeek={(next) => moveTo(next, true)}
        panels={panels}
        partPanels={selectedPanels}
        onPanelsChange={setPanels}
        open={view.panelsOpen}
        onOpenChange={(panelsOpen) => change({ panelsOpen })}
        controls={controls}
        theme={theme}
        transport={
          controls.play && (
            <PlayButton
              playing={view.playing}
              onPlaying={(playing) => change({ playing })}
              theme={theme}
            />
          )
        }
        afterScrubber={
          <>
            {controls.speed && controls.timeline && (
              <SpeedButtons
                speed={view.speed}
                onSpeed={(speed) => change({ speed })}
                theme={theme}
                compact={narrow}
              />
            )}
            {body && narrow && controls.body_button && (
              <button
                type="button"
                aria-pressed={bodyAsked}
                onClick={() => setBodyAsked(!bodyAsked)}
                style={buttonStyle(theme, bodyAsked)}
              >
                body frame
              </button>
            )}
          </>
        }
      >
        {narrow && inspector}
      </RunPanels>
    </div>,
  );
  return (
    <>
      {drawnRun}
      {sharing && (
        <ShareDialog
          flight={moving ? {
            pictureAt: filmPicture(picture, lines ?? (grades.length > 0 ? derived.lines.get(grades[0])! : null)),
            look: {
              trail: path !== undefined,
              ...view.forces,
              lines: lines !== null,
              numbers: controls.readout,
              caption: controls.video_caption !== null,
            },
            arrows,
            path,
            gradable: grades.length > 0,
            camera: view.camera,
            projection: controls.projection,
            guides,
            quantities,
            times,
            timed,
            marks: now.cycleMarks,
            panels: panels.flatMap((panel) => {
              const found = panel.flatMap((id) => findQuantity(run, quantities, id) ?? []);
              if (found.length === 0) return [];
              const label = found.map(quantityLabel).join(", ");
              return [{ label, quantities: found, references: panelReferences(panel, shownReferences) }];
            }),
            caption: controls.video_caption,
            name: run.topology.metadata.name,
          } : null}
          time={times[current]}
          opensOn={narrow ? "upright" : "wide"}
          link={link}
          theme={theme}
          onClose={() => setSharing(false)}
        />
      )}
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
 * Drop-in run viewer: give it a `src`, `data` or `run`. It fills a parent that has a height
 * and is as tall as its content in one that has none. Everything inside its box is its own:
 * the scene, the panels, the controls and how they look, which `settings` choose. A run of
 * more than one frame plays on load, looping at real time once it is whole and following its
 * newest frames while it grows.
 */
export function SymAWEViewer({
  src,
  data,
  run: given,
  fetchOptions,
  settings: source,
  references = NO_REFERENCES,
  guides = NO_GUIDES,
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
    background: theme.surface.strip,
    color: theme.text.muted,
    font: themeFont(theme, 1, 1.6),
  };
  const runFailure = runError ?? (run?.length === 0 ? broken?.message : undefined);
  const failure = settingsError
    ? { what: "settings", message: settingsError.message }
    : runFailure && { what: "run", message: runFailure };

  if (failure) {
    return (
      <div ref={box} className={className} style={{ ...columnStyle, ...outer, ...style }}>
        <div style={centred}>
          <div style={{ maxWidth: "36rem", padding: "2rem" }}>
            <p style={{ color: theme.text.warning, margin: 0 }}>failed to load {failure.what}</p>
            <p style={{ color: theme.text.ink, marginTop: "0.75rem" }}>{failure.message}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!loaded || !settings || loaded.run.length === 0) {
    return (
      <div ref={box} className={className} style={{ ...columnStyle, ...outer, ...style }}>
        <div style={centred}>
          <p style={{ margin: 0 }}>loading…</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={box} className={className} style={{ ...fill, ...outer, ...style }}>
      <LoadedRun
        key={loaded.id}
        run={loaded.run}
        settings={settings}
        box={box}
        referenceNames={references.map(({ name }) => name)}
        references={loadedReferences}
        guides={guides}
        {...view}
      />
    </div>
  );
}
