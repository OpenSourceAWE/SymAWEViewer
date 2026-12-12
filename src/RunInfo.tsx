import type { CSSProperties } from "react";
import { boxStyle, roundButtonStyle } from "./chrome";
import { anchorPoints } from "./parts";
import type { Run } from "./run";
import { DEFAULT_THEME, type Theme } from "./settings";
import { isRecord } from "./topology";

const boxPlace: CSSProperties = {
  position: "absolute",
  bottom: "calc(100% + 0.4rem)",
  left: 0,
  width: "max-content",
  maxWidth: "min(26rem, 75vw)",
  maxHeight: "50vh",
  overflowY: "auto",
};

const paragraphStyle: CSSProperties = { margin: "0 0 0.6rem" };

const nameCellStyle: CSSProperties = {
  fontWeight: 400,
  padding: "0 0.75rem 0 1ch",
  overflowWrap: "anywhere",
  verticalAlign: "top",
};

const listStyle: CSSProperties = { margin: 0, padding: 0, listStyle: "none" };

/** `count` of what `name` names. */
const counted = (count: number, name: string) => `${count} ${name}${count === 1 ? "" : "s"}`;

/** The name of `run`, how much it holds and the hash of its connectivity. */
export function RunCounts({ run, theme }: { run: Run; theme: Theme }) {
  const { metadata, points, segments, tethers, tubes, canopy_faces } = run.topology;
  const parts = [
    counted(points.data.length, "point"),
    counted(segments.data.length, "segment"),
    counted(tethers.data.length, "tether"),
    counted(tubes.data.length, "tube"),
    counted(canopy_faces.data.length, "canopy face"),
    counted(anchorPoints(run.topology).length, "fixed point"),
  ];
  const growth = run.error ? " before it broke off" : run.complete ? "" : " so far";
  return (
    <div style={paragraphStyle}>
      <div style={{ color: theme.text.ink }}>{metadata.name}</div>
      <div>{parts.filter((part) => !part.startsWith("0 ")).join(" · ")}</div>
      <div>
        {counted(run.length, "frame")}
        {growth} · sha {metadata.connectivity_sha.slice(0, 12)}
      </div>
    </div>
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
 * A round button opening a box over it: `run`'s name, size and note, what produced it, its
 * kind, its other plain entries and a titled group for each object, and the lines of `help`.
 */
export function RunInfo({ run, help = [], theme = DEFAULT_THEME }: {
  run: Run;
  /** How to move the view and play the run, a line each. */
  help?: string[];
  /** The default theme where not given. */
  theme?: Theme;
}) {
  const { ink } = theme.text;
  const { note } = run.topology.metadata;
  const { kind, ...entries } = run.provenance ?? {};
  const plain = Object.entries(entries).filter(([, value]) => !isRecord(value));
  const groups = Object.entries(entries).flatMap(([title, value]) =>
    isRecord(value) ? [{ title, settings: value }] : [],
  );
  return (
    <details style={{ position: "relative" }}>
      <summary
        aria-label="about this run"
        style={{
          ...roundButtonStyle(theme, "1.8rem"),
          listStyle: "none",
          fontStyle: "italic",
          fontWeight: 700,
          textTransform: "none",
        }}
      >
        i
      </summary>
      <div style={{ ...boxStyle(theme), ...boxPlace }}>
        <RunCounts run={run} theme={theme} />
        {note && <p style={paragraphStyle}>{note}</p>}
        {kind && <p style={{ color: ink, margin: 0 }}>{kind}</p>}
        {run.provenance && (
          <table style={{ borderCollapse: "collapse", marginBottom: "0.6rem" }}>
            <SettingsRows settings={Object.fromEntries(plain)} ink={ink} />
            {groups.map(({ title, settings }) => (
              <SettingsRows key={title} title={title} settings={settings} ink={ink} />
            ))}
          </table>
        )}
        <ul style={listStyle}>
          {help.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
