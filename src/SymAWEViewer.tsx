import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls } from "@react-three/drei";
import { ForceControls, NO_FORCES_SHOWN, type ForcesShown } from "./ForceControls";
import {
  ForceArrowsView,
  forceColors,
  framing,
  resolvePalette,
  Structure,
  type Palette,
} from "./Structure";
import { CHROME, monospace } from "./chrome";
import { Inspector, INSPECTOR_WIDTH } from "./Inspector";
import { panelsOfRun, RunPanels, type PanelChoice } from "./TimePanel";
import {
  anchorPoints,
  nextGroup,
  ROLE_LABELS,
  segmentRoles,
  type Part,
  type PointGroup,
  type PointPick,
  type SegmentRole,
} from "./parts";
import {
  arrowEnds,
  arrowScale,
  partQuantities,
  runForces,
  runQuantities,
} from "./quantities";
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
  /** Called with the frame the time cursor moved to, by the scrubber or a panel. */
  onFrameChange?: (frame: number) => void;
  background?: string;
  palette?: Partial<Palette>;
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
  maxWidth: `calc(100% - ${INSPECTOR_WIDTH} - 3.5rem)`,
  pointerEvents: "none",
  color: CHROME.muted,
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

const infoContentStyle: CSSProperties = {
  marginTop: "0.4rem",
  padding: "0.4rem 0.6rem",
  background: CHROME.backdrop,
};

const infoButtonStyle: CSSProperties = {
  display: "inline-block",
  width: "1.5em",
  lineHeight: "1.5em",
  textAlign: "center",
  border: `1px solid ${CHROME.muted}`,
  borderRadius: "50%",
  color: CHROME.ink,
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
function SettingsRows({ title, settings }: {
  title?: string;
  settings: Record<string, unknown>;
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
          <td style={{ color: CHROME.ink, verticalAlign: "top" }}>{formatSetting(value)}</td>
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
export function RunInfo({ provenance, besideInspector = false }: {
  provenance: RunProvenance;
  besideInspector?: boolean;
}) {
  const { kind, ...entries } = provenance;
  const plain = Object.entries(entries).filter(([, value]) => !isRecord(value));
  const groups = Object.entries(entries).flatMap(([title, value]) =>
    isRecord(value) ? [{ title, settings: value }] : [],
  );
  return (
    <details style={besideInspector ? infoBesideInspectorStyle : infoStyle}>
      <summary aria-label="how this run was made" style={infoButtonStyle}>
        i
      </summary>
      <div style={infoContentStyle}>
        {kind && <p style={{ color: CHROME.ink, margin: 0 }}>{kind}</p>}
        <table style={infoTableStyle}>
          <SettingsRows settings={Object.fromEntries(plain)} />
          {groups.map(({ title, settings }) => (
            <SettingsRows key={title} title={title} settings={settings} />
          ))}
        </table>
      </div>
    </details>
  );
}

/** What drawing `run` needs that stays the same over its frames. */
function sceneOf(run: Run) {
  const forces = runForces(run);
  const { centre, span } = framing(run.frames[0]);
  return {
    forces,
    centre,
    span,
    metresPerNewton: arrowScale(forces, span),
    quantities: runQuantities(run),
  };
}

/**
 * Drop-in run viewer: give it a `src` or `data` and size its parent. It brings
 * its own canvas, camera framing and styling, and depends on no CSS framework.
 */
export function SymAWEViewer({
  src,
  data,
  fetchOptions,
  frame = 0,
  onFrameChange,
  background = CHROME.background,
  palette,
  showOverlay = true,
  className,
  style,
  onLoad,
  onError,
  children,
}: SymAWEViewerProps) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<PointGroup | null>(null);
  const [cursor, setCursor] = useState(frame);
  useEffect(() => setCursor(frame), [frame]);
  const [shownForces, setShownForces] = useState<ForcesShown>(NO_FORCES_SHOWN);
  const [selected, setSelected] = useState<Part | null>(null);
  const [panelChoice, setPanelChoice] = useState<PanelChoice | null>(null);
  const scene = useMemo(() => run && sceneOf(run), [run]);
  const selectedQuantities = useMemo(
    () => (run && selected ? partQuantities(run, selected) : []),
    [run, selected],
  );
  const lastFrame = run ? run.frames.length - 1 : 0;
  const current = Math.min(cursor, lastFrame);
  const colors = resolvePalette(palette);
  const { compression, unloaded, tension } = colors;
  const spring = shownForces.spring ? scene?.forces.spring : undefined;
  const segmentColors = useMemo(
    () =>
      spring &&
      forceColors(spring.rows[current], spring.limit, { compression, unloaded, tension }),
    [spring, current, compression, unloaded, tension],
  );
  const arrows = useMemo(
    () =>
      scene?.forces.arrows
        .filter(({ key }) => shownForces[key])
        .map((force) => ({
          key: force.key,
          ends: arrowEnds(force, current, scene.metresPerNewton),
        })) ?? [],
    [scene, shownForces, current],
  );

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
    const succeed = (loaded: Run) => {
      if (!live) return;
      setRun(loaded);
      latest.current.onLoad?.(loaded);
    };

    setRun(null);
    setError(null);
    setHighlight(null);
    setSelected(null);
    setCursor(frame);
    setShownForces(NO_FORCES_SHOWN);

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
          <p style={{ color: CHROME.ink, marginTop: "0.75rem" }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!run || !scene) {
    return (
      <div ref={box} className={className} style={{ ...centred, ...style }}>
        <p style={{ color: CHROME.muted, margin: 0 }}>loading…</p>
      </div>
    );
  }

  const { forces, centre, span, quantities } = scene;
  const panels = panelsOfRun(panelChoice, run, quantities);
  const setPanels = (next: string[][]) => setPanelChoice({ run, panels: next });
  const meta = run.topology.metadata;
  const roles = new Set(segmentRoles(run.topology));
  const tubeCount = run.topology.tubes.data.length;
  const faceCount = run.topology.canopy_faces.data.length;
  const anchorCount = anchorPoints(run.topology).length;
  const anchorLabel =
    anchorCount === 1
      ? "1 fixed point, the ground anchor"
      : `${anchorCount} fixed points, the ground anchors`;
  const pickNext = (pick: PointPick) =>
    setHighlight((group) => nextGroup(pick, group));
  const seek = (next: number) => {
    setCursor(next);
    onFrameChange?.(next);
  };

  return (
    <div ref={box} className={className} style={{ ...column, background, ...style }}>
      <div style={sceneStyle}>
        <Canvas
          camera={{
            position: [centre.x + span, centre.y + span * 0.4, centre.z + span],
            fov: 45,
            near: 0.1,
            far: span * 40,
          }}
          onPointerMissed={() => {
            setHighlight(null);
            setSelected(null);
          }}
        >
          <color attach="background" args={[background]} />
          <ambientLight intensity={0.9} />
          <directionalLight position={[1, 2, 1]} intensity={1.5} />
          <Structure
            run={run}
            frame={run.frames[current]}
            palette={palette}
            highlight={highlight}
            onPick={pickNext}
            segmentColors={segmentColors}
            selected={selected}
            onSelect={setSelected}
          />
          {arrows.map(({ key, ends }) => (
            <ForceArrowsView key={key} ends={ends} color={colors[key]} span={span} />
          ))}
          <Grid
            args={[span * 4, span * 4]}
            cellSize={10}
            sectionSize={50}
            cellColor={CHROME.grid}
            sectionColor={CHROME.gridSection}
            fadeDistance={span * 6}
            infiniteGrid
          />
          <OrbitControls target={centre} makeDefault />
        </Canvas>

        {showOverlay && (
          <div style={overlayStyle}>
            <p style={{ color: CHROME.ink, margin: 0 }}>{meta.name}</p>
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
                .filter((role) => roles.has(role) && !spring)
                .map((role) => (
                  <Swatch key={role} color={colors[role]} label={ROLE_LABELS[role]} />
                ))}
              {tubeCount > 0 && (
                <Swatch color={colors.tube} label={`${tubeCount} tubes between bodies`} />
              )}
              {faceCount > 0 && (
                <Swatch
                  color={colors.canopy}
                  glyph="▬"
                  label={`${faceCount} canopy faces`}
                />
              )}
              {anchorCount > 0 && (
                <Swatch
                  color={colors.anchor}
                  glyph="▲"
                  label={anchorLabel}
                />
              )}
            </div>
            <p style={{ margin: "0.6rem 0 0", color: colors.highlight }}>
              {highlight
                ? `${highlight.block === "bodies" ? "body" : "station"} ${highlight.name}`
                : "click a point, segment, anchor or wing to inspect it"}
            </p>
          </div>
        )}
        <ForceControls
          forces={forces}
          shown={shownForces}
          palette={colors}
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
          />
        )}
        {run.provenance && (
          <RunInfo provenance={run.provenance} besideInspector={selected !== null} />
        )}
        {children}
      </div>
      <RunPanels
        run={run}
        quantities={quantities}
        frame={current}
        onSeek={seek}
        panels={panels}
        onPanelsChange={setPanels}
      />
    </div>
  );
}
