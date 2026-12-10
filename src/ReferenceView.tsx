import { useMemo } from "react";
import * as THREE from "three";
import { plainButton } from "./chrome";
import { frameAt, type LoadedReference } from "./references";
import { Trail } from "./Scene";
import type { StructureColours, Theme } from "./settings";
import { Structure, Z_UP_TO_Y_UP } from "./Structure";
import { kiteAt } from "./view";

/** The radius of the marker at a bare path's kite, as a share of the run's kite span. */
const MARKER_SHARE = 1 / 15;

/** The colour of the reference at `index` among those loaded. */
export function referenceColour(theme: Theme, index: number): string {
  const { colours } = theme.references;
  return colours[index % colours.length];
}

/** `theme` with every part of the structure in `colour` blended towards the sky by its fade. */
export function ghostTheme(theme: Theme, colour: string): Theme {
  const faded = `#${new THREE.Color(colour)
    .lerp(new THREE.Color(theme.scene.sky), theme.references.fade)
    .getHexString()}`;
  const structure = Object.fromEntries(
    Object.entries(theme.structure).map(([part, value]) => [
      part,
      typeof value === "string" ? faded : value,
    ]),
  ) as unknown as StructureColours;
  return { ...theme, structure };
}

/**
 * `reference` in the scene: its whole kite path in `colour` and, while `time` [s] lies
 * within its times, its structure faded or, for a bare path, a marker at its kite.
 */
export function ReferenceGhost({ reference, colour, time, theme, kiteSpan }: {
  reference: LoadedReference;
  colour: string;
  time: number;
  theme: Theme;
  /** The span of the run's kite [m], which sizes the marker. */
  kiteSpan: number;
}) {
  const { run, path, times } = reference;
  const frame = frameAt(times, time);
  const drawStructure = run !== undefined && theme.references.structure;
  const ghost = useMemo(() => ghostTheme(theme, colour), [theme, colour]);
  return (
    <>
      <Trail
        path={path}
        from={0}
        to={times.length - 1}
        color={colour}
        width={theme.references.width}
      />
      {frame !== undefined && drawStructure && (
        <Structure run={run} frame={run.frames[frame]} theme={ghost} />
      )}
      {frame !== undefined && !drawStructure && (
        <group rotation={Z_UP_TO_Y_UP}>
          <mesh position={kiteAt(path, frame)}>
            <sphereGeometry args={[kiteSpan * MARKER_SHARE, 16, 12]} />
            <meshBasicMaterial color={colour} />
          </mesh>
        </group>
      )}
    </>
  );
}

/**
 * A line per reference in its colour, each a switch showing or hiding it; those in
 * `hidden` are dimmed.
 */
export function ReferenceLegend({ references, hidden, theme, onToggle }: {
  references: LoadedReference[];
  hidden: string[];
  theme: Theme;
  onToggle: (name: string) => void;
}) {
  return (
    <div style={{ margin: "0.6rem 0 0" }}>
      {references.map(({ name }, index) => {
        const shown = !hidden.includes(name);
        return (
          <p key={name} style={{ margin: 0 }}>
            <button
              type="button"
              aria-pressed={shown}
              title={shown ? `hide ${name}` : `show ${name}`}
              onClick={() => onToggle(name)}
              style={{ ...plainButton, pointerEvents: "auto", opacity: shown ? 1 : 0.45 }}
            >
              <span style={{ color: referenceColour(theme, index) }}>━━</span>{" "}
              <span style={{ color: theme.text.ink }}>{name}</span>
            </button>
          </p>
        );
      })}
    </div>
  );
}
