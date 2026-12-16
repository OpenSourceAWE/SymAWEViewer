import type { CSSProperties } from "react";
import { themeFont } from "./chrome";
import { ROLE_LABELS, segmentRoles, type PointGroup, type SegmentRole } from "./parts";
import { ReferenceLegend } from "./ReferenceView";
import type { LoadedReference } from "./references";
import type { Run } from "./run";
import type { Theme } from "./settings";

const cornerStyle: CSSProperties = {
  position: "absolute",
  right: "1rem",
  bottom: "0.8rem",
  pointerEvents: "none",
};

const bandStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "0 1rem" };

/** A line of `color` before the `label` it stands for. */
function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <p style={{ margin: 0 }}>
      <span
        style={{
          display: "inline-block",
          width: "1.4rem",
          height: 3,
          marginRight: "0.5rem",
          verticalAlign: "middle",
          background: color,
        }}
      />
      {label}
    </p>
  );
}

/** What the lines of the structure and the references stand for, and the group highlighted. */
export interface LegendProps {
  run: Run;
  theme: Theme;
  highlight: PointGroup | null;
  /** Whether segments are coloured by a line grade, which leaves their roles out. */
  graded: boolean;
  /** Whether it is a band to place under the scene rather than in a view's corner. */
  band: boolean;
  /** The references, each a switch. */
  references: LoadedReference[];
  /** The names of the references hidden. */
  hiddenReferences: string[];
  onToggleReference: (name: string) => void;
}

/** A legend of `run`'s line colours, in a view's bottom-right corner or as a band. */
export function Legend({
  run,
  theme,
  highlight,
  graded,
  band,
  references,
  hiddenReferences,
  onToggleReference,
}: LegendProps) {
  const colors = theme.structure;
  const roles = new Set(segmentRoles(run.topology));
  const shown = (Object.keys(ROLE_LABELS) as SegmentRole[]).filter(
    (role) => roles.has(role) && !graded,
  );
  return (
    <div
      style={{
        ...(band ? bandStyle : cornerStyle),
        color: theme.text.ink,
        font: themeFont(theme, 0.92),
      }}
    >
      {highlight && (
        <Swatch
          color={colors.highlight}
          label={`${highlight.block === "bodies" ? "body" : "station"} ${highlight.name}`}
        />
      )}
      {shown.map((role) => (
        <Swatch key={role} color={colors[role]} label={ROLE_LABELS[role]} />
      ))}
      {run.topology.tubes.data.length > 0 && <Swatch color={colors.tube} label="wing tube" />}
      {references.length > 0 && (
        <ReferenceLegend
          references={references}
          hidden={hiddenReferences}
          theme={theme}
          onToggle={onToggleReference}
        />
      )}
    </div>
  );
}
