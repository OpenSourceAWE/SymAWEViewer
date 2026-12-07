import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Canvas } from "@react-three/fiber";
import { ForceControls, NO_FORCES_SHOWN, type ForcesShown } from "./ForceControls";
import {
  ForceArrowsView,
  forceColors,
  framing,
  resolvePalette,
  Structure,
  type Palette,
} from "./Structure";
import { boxOverScene, CHROME, monospace, type BoxColours } from "./chrome";
import { Inspector, INSPECTOR_WIDTH } from "./Inspector";
import {
  buttonStyle,
  panelsOfRun,
  plainSelect,
  RunPanels,
  type PanelChoice,
  type PanelsMode,
} from "./TimePanel";
import { FlightReadout } from "./Readout";
import {
  CameraRig,
  Ground,
  pathPoint,
  resolveScene,
  sceneDepth,
  Trail,
  type SceneTheme,
} from "./Scene";
import {
  prefersReducedMotion,
  SPEEDS,
  trailStart,
  usePlayback,
  useSpaceToggle,
} from "./playback";
import {
  arrowEnds,
  arrowScale,
  partQuantities,
  runForces,
  runQuantities,
  runTimes,
} from "./quantities";
import {
  anchorPoints,
  kitePath,
  nextGroup,
  ROLE_LABELS,
  segmentRoles,
  type Part,
  type PointGroup,
  type PointPick,
  type SegmentRole,
} from "./parts";
import { decodeRun, isRecord, loadRun, type Run, type RunProvenance } from "./topology";

export interface SymAWEViewerProps {
  /** URL of an exported `.arrow` run. Ignored when `data` is given. */
  src?: string;
  /** Already-fetched run bytes, for hosts that authenticate the request. */
  data?: ArrayBuffer | Uint8Array;
  /** Passed to `fetch`, e.g. `{ credentials: "include" }`. */
  fetchOptions?: RequestInit;
  /** Moves the time cursor to this index into the run's frames. */
  frame?: number;
  /** Called with the frame the time cursor moved to, by playback, the scrubber or a panel. */
  onFrameChange?: (frame: number) => void;
  /** The colour behind the scene, and of its fog. */
  background?: string;
  palette?: Partial<Palette>;
  /** Ground, grid, fog, trail, lighting and text of the scene. */
  theme?: Partial<SceneTheme>;
  /** Whether a run's 2D panels show, start collapsed, or are left out. */
  panels?: PanelsMode;
  /** Name, counts, connectivity hash and a legend, drawn over the top-left corner. */
  showOverlay?: boolean;
  className?: string;
  style?: CSSProperties;
  onLoad?: (run: Run) => void;
  onError?: (error: Error) => void;
  /** Extra chrome drawn above the canvas. */
  children?: ReactNode;
}

const fill: CSSProperties = { position: "relative", width: "100%", height: "100%" };

const column: CSSProperties = { ...fill, display: "flex", flexDirection: "column" };

const sceneStyle: CSSProperties = { position: "relative", flex: "1 1 0", minHeight: 0 };

const centred: CSSProperties = {
  ...fill,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  font: monospace(13, 1.6),
};

const overlayStyle: CSSProperties = {
  position: "absolute",
  top: "1.5rem",
  left: "1.5rem",
  pointerEvents: "none",
  font: monospace(12, 1.7),
};

const infoStyle: CSSProperties = {
  ...overlayStyle,
  left: "auto",
  right: "1.5rem",
  maxWidth: "min(24rem, calc(100% - 3rem))",
  maxHeight: "calc(100% - 3rem)",
  overflowY: "auto",
  textAlign: "right",
  pointerEvents: "auto",
};

const infoBesideInspectorStyle: CSSProperties = {
  ...infoStyle,
  right: `calc(${INSPECTOR_WIDTH} + 1.5rem)`,
  maxWidth: `min(24rem, calc(100% - ${INSPECTOR_WIDTH} - 3rem))`,
};

const infoButtonStyle: CSSProperties = {
  display: "inline-block",
  width: "1.5em",
  lineHeight: "1.5em",
  textAlign: "center",
  borderRadius: "50%",
  cursor: "pointer",
};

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

/** Name, counts, connectivity hash and a legend of `run`, and what is highlighted. */
function RunOverlay({ run, palette, ink, muted, highlight, forceColoured, inspecting }: {
  run: Run;
  palette?: Partial<Palette>;
  ink: string;
  muted: string;
  highlight: PointGroup | null;
  /** Whether segments are coloured by force, which leaves their roles out of the legend. */
  forceColoured: boolean;
  /** Whether the inspector is open, whose width the overlay leaves free. */
  inspecting: boolean;
}) {
  const meta = run.topology.metadata;
  const colors = resolvePalette(palette);
  const roles = new Set(segmentRoles(run.topology));
  const tubeCount = run.topology.tubes.data.length;
  const faceCount = run.topology.canopy_faces.data.length;
  const anchorCount = anchorPoints(run.topology).length;
  const anchorLabel =
    anchorCount === 1
      ? "1 fixed point, the ground anchor"
      : `${anchorCount} fixed points, the ground anchors`;
  return (
    <div
      style={{
        ...overlayStyle,
        color: muted,
        maxWidth: inspecting ? `max(50%, calc(100% - ${INSPECTOR_WIDTH} - 3.5rem))` : undefined,
      }}
    >
      <p style={{ color: ink, margin: 0 }}>{meta.name}</p>
      <p style={{ margin: 0 }}>{meta.note}</p>
      <p style={{ margin: "0.6rem 0 0" }}>
        {run.topology.points.data.length} points
        · {run.topology.segments.data.length} segments
        · {run.topology.tethers.data.length} line runs
      </p>
      <p style={{ margin: 0 }}>
        {run.frames.length} frame{run.frames.length === 1 ? "" : "s"} · sha{" "}
        {meta.connectivity_sha.slice(0, 12)}
      </p>
      <div style={{ margin: "0.6rem 0 0" }}>
        {(Object.keys(ROLE_LABELS) as SegmentRole[])
          .filter((role) => roles.has(role) && !forceColoured)
          .map((role) => (
            <Swatch key={role} color={colors[role]} label={ROLE_LABELS[role]} />
          ))}
        {tubeCount > 0 && (
          <Swatch color={colors.tube} label={`${tubeCount} tubes between bodies`} />
        )}
        {faceCount > 0 && (
          <Swatch color={colors.canopy} glyph="▬" label={`${faceCount} canopy faces`} />
        )}
        {anchorCount > 0 && <Swatch color={colors.anchor} glyph="▲" label={anchorLabel} />}
      </div>
      <p style={{ margin: "0.6rem 0 0", color: colors.highlight }}>
        {highlight
          ? `${highlight.block === "bodies" ? "body" : "station"} ${highlight.name}`
          : "click a point, segment, anchor or wing to inspect it"}
      </p>
    </div>
  );
}

/** Play or pause, the playback speed, and whether the camera follows the kite. */
function Transport({ playing, onPlaying, speed, onSpeed, follow, onFollow, ink }: {
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  /** Whether the camera follows the kite, or undefined for a run with no kite. */
  follow?: boolean;
  onFollow: (follow: boolean) => void;
  ink: string;
}) {
  return (
    <>
      <button
        type="button"
        aria-label={playing ? "pause" : "play"}
        onClick={() => onPlaying(!playing)}
        style={{ ...buttonStyle, color: ink, width: "1.5em" }}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <select
        aria-label="speed"
        value={speed}
        onChange={(event) => onSpeed(Number(event.target.value))}
        style={plainSelect}
      >
        {SPEEDS.map((choice) => (
          <option key={choice} value={choice}>
            {choice}×
          </option>
        ))}
      </select>
      {follow !== undefined && (
        <button
          type="button"
          aria-pressed={follow}
          onClick={() => onFollow(!follow)}
          style={{ ...buttonStyle, color: follow ? ink : "inherit" }}
        >
          {follow ? "◉" : "○"} follow kite
        </button>
      )}
    </>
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
 * An info button over the scene's top-right corner, or left of the inspector open there,
 * opening what produced the run: its kind, its other plain entries, and a titled group
 * for each object, such as its parameters.
 */
export function RunInfo({ provenance, besideInspector = false, colours = CHROME }: {
  provenance: RunProvenance;
  besideInspector?: boolean;
  /** The colours of the button, the box and its text. */
  colours?: BoxColours;
}) {
  const { ink, muted } = colours;
  const { kind, ...entries } = provenance;
  const plain = Object.entries(entries).filter(([, value]) => !isRecord(value));
  const groups = Object.entries(entries).flatMap(([title, value]) =>
    isRecord(value) ? [{ title, settings: value }] : [],
  );
  return (
    <details style={{ ...(besideInspector ? infoBesideInspectorStyle : infoStyle), color: muted }}>
      <summary
        aria-label="how this run was made"
        style={{ ...infoButtonStyle, border: `1px solid ${muted}`, color: ink }}
      >
        i
      </summary>
      <div style={{ ...boxOverScene(colours, 0.85), marginTop: "0.4rem" }}>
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

/** What drawing `run` needs that stays the same over its frames. */
function fixedOf(run: Run) {
  const forces = runForces(run);
  const { centre, span } = framing(run.frames[0]);
  return {
    forces,
    centre,
    span,
    metresPerNewton: arrowScale(forces, span),
    quantities: runQuantities(run),
    times: runTimes(run),
    path: kitePath(run),
  };
}

type LoadedRunProps = Pick<
  SymAWEViewerProps,
  "frame" | "onFrameChange" | "palette" | "theme" | "panels" | "showOverlay" | "children"
> & { run: Run; background: string };

/** The scene, overlays and panels of a loaded `run`, playing from `frame` on load. */
function LoadedRun({
  run,
  frame = 0,
  onFrameChange,
  background,
  palette,
  theme,
  panels: panelsMode = "open",
  showOverlay = true,
  children,
}: LoadedRunProps) {
  const scene = resolveScene(theme);
  const boxColours = { background, ink: scene.ink, muted: scene.muted };
  const { forces, centre, span, metresPerNewton, quantities, times, path } = useMemo(
    () => fixedOf(run),
    [run],
  );
  const lastFrame = run.frames.length - 1;

  const [highlight, setHighlight] = useState<PointGroup | null>(null);
  const [selected, setSelected] = useState<Part | null>(null);
  const [shownForces, setShownForces] = useState<ForcesShown>(NO_FORCES_SHOWN);
  const [panelChoice, setPanelChoice] = useState<PanelChoice | null>(null);
  const [cursor, setCursor] = useState(frame);
  const [cleared, setCleared] = useState(frame);
  const [playing, setPlaying] = useState(() => lastFrame > 0 && !prefersReducedMotion());
  const [speed, setSpeed] = useState(1);
  const [follow, setFollow] = useState(false);
  const [orbit] = useState(finePointer);
  useEffect(() => setCursor(frame), [frame]);

  const current = Math.min(cursor, lastFrame);
  const moveTo = (next: number, clear: boolean) => {
    setCursor(next);
    if (clear) setCleared(next);
    onFrameChange?.(next);
  };
  usePlayback({ times, frame: current, playing, speed, onFrame: moveTo });
  useSpaceToggle(() => setPlaying((was) => !was && lastFrame > 0));

  const panels = panelsOfRun(panelChoice, run, quantities);
  const setPanels = (next: string[][]) => setPanelChoice({ run, panels: next });
  const selectedQuantities = useMemo(
    () => (selected ? partQuantities(run, selected) : []),
    [run, selected],
  );
  const colors = resolvePalette(palette);
  const { compression, unloaded, tension } = colors;
  const spring = shownForces.spring ? forces.spring : undefined;
  const segmentColors = useMemo(
    () =>
      spring &&
      forceColors(spring.rows[current], spring.limit, { compression, unloaded, tension }),
    [spring, current, compression, unloaded, tension],
  );
  const arrows = useMemo(
    () =>
      forces.arrows
        .filter(({ key }) => shownForces[key])
        .map((force) => ({ key: force.key, ends: arrowEnds(force, current, metresPerNewton) })),
    [forces, shownForces, current, metresPerNewton],
  );

  const kite = path.length > 0;
  const followed = useMemo(
    () => (follow && kite ? pathPoint(path, current) : null),
    [follow, kite, path, current],
  );

  return (
    <>
      <div style={sceneStyle}>
        <Canvas
          camera={{
            position: [centre.x + span, centre.y + span * 0.4, centre.z + span],
            fov: 45,
            near: 0.1,
            far: sceneDepth(scene, span),
          }}
          style={orbit ? undefined : { touchAction: "pan-y" }}
          onPointerMissed={() => {
            setHighlight(null);
            setSelected(null);
          }}
        >
          <color attach="background" args={[background]} />
          {scene.fog && <fog attach="fog" args={[background, ...scene.fog]} />}
          <ambientLight intensity={0.9} />
          <directionalLight position={[1, 2, 1]} intensity={1.5} />
          <Structure
            run={run}
            frame={run.frames[current]}
            palette={palette}
            highlight={highlight}
            unlit={scene.unlit}
            onPick={(pick: PointPick) => setHighlight((group) => nextGroup(pick, group))}
            segmentColors={segmentColors}
            selected={selected}
            onSelect={setSelected}
          />
          {arrows.map(({ key, ends }) => (
            <ForceArrowsView key={key} ends={ends} color={colors[key]} span={span} />
          ))}
          {kite && (
            <Trail
              path={path}
              from={trailStart(times, cleared, current)}
              to={current}
              color={scene.trail}
            />
          )}
          <Ground theme={scene} span={span} />
          <CameraRig centre={centre} follow={followed} orbit={orbit} />
        </Canvas>
        {showOverlay && (
          <RunOverlay
            run={run}
            palette={palette}
            ink={scene.ink}
            muted={scene.muted}
            highlight={highlight}
            forceColoured={Boolean(spring)}
            inspecting={selected !== null}
          />
        )}
        <ForceControls
          forces={forces}
          shown={shownForces}
          palette={colors}
          colours={boxColours}
          onChange={setShownForces}
        />
        {selected && (
          <Inspector
            run={run}
            part={selected}
            quantities={selectedQuantities}
            frame={current}
            pinned={new Set(panels.flat())}
            onPin={lastFrame > 0 ? (id) => setPanels([...panels, [id]]) : undefined}
            onSelect={setSelected}
            onClose={() => setSelected(null)}
            colours={boxColours}
          />
        )}
        {run.provenance && (
          <RunInfo
            provenance={run.provenance}
            besideInspector={selected !== null}
            colours={boxColours}
          />
        )}
        {lastFrame > 0 && (
          <FlightReadout
            quantities={quantities}
            times={times}
            timed={Boolean(run.table.getChild("time"))}
            frame={current}
            ink={scene.ink}
            muted={scene.muted}
          />
        )}
        {children}
      </div>
      <RunPanels
        run={run}
        quantities={quantities}
        frame={current}
        onSeek={(next) => moveTo(next, true)}
        panels={panels}
        onPanelsChange={setPanels}
        mode={panelsMode}
        theme={scene}
        controls={
          <Transport
            playing={playing}
            onPlaying={setPlaying}
            speed={speed}
            onSpeed={setSpeed}
            follow={kite ? follow : undefined}
            onFollow={setFollow}
            ink={scene.ink}
          />
        }
      />
    </>
  );
}

/**
 * Drop-in run viewer: give it a `src` or `data` and size its parent. It brings
 * its own canvas, camera framing and styling, and depends on no CSS framework.
 * A run of more than one frame plays on load, looping at real time.
 */
export function SymAWEViewer({
  src,
  data,
  fetchOptions,
  background = CHROME.background,
  theme,
  className,
  style,
  onLoad,
  onError,
  ...view
}: SymAWEViewerProps) {
  const [loaded, setLoaded] = useState<{ run: Run; id: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ink, muted } = resolveScene(theme);

  const latest = useRef({ fetchOptions, onLoad, onError });
  latest.current = { fetchOptions, onLoad, onError };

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
    let live = true;
    const fail = (err: unknown) => {
      if (!live) return;
      const wrapped = err instanceof Error ? err : new Error(String(err));
      setError(wrapped.message);
      latest.current.onError?.(wrapped);
    };
    const succeed = (run: Run) => {
      if (!live) return;
      setLoaded((last) => ({ run, id: (last?.id ?? 0) + 1 }));
      latest.current.onLoad?.(run);
    };

    setLoaded(null);
    setError(null);

    if (data) {
      try {
        succeed(decodeRun(data));
      } catch (err) {
        fail(err);
      }
    } else if (src) {
      loadRun(src, latest.current.fetchOptions).then(succeed, fail);
    } else {
      fail(new Error("SymAWEViewer needs either a src or data prop"));
    }

    return () => {
      live = false;
    };
  }, [src, data]);

  if (error) {
    return (
      <div ref={box} className={className} style={{ ...centred, ...style }}>
        <div style={{ maxWidth: "36rem", padding: "2rem" }}>
          <p style={{ color: CHROME.warning, margin: 0 }}>failed to load run</p>
          <p style={{ color: ink, marginTop: "0.75rem" }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div ref={box} className={className} style={{ ...centred, ...style }}>
        <p style={{ color: muted, margin: 0 }}>loading…</p>
      </div>
    );
  }

  return (
    <div ref={box} className={className} style={{ ...column, background, ...style }}>
      <LoadedRun
        key={loaded.id}
        run={loaded.run}
        background={background}
        theme={theme}
        {...view}
      />
    </div>
  );
}
