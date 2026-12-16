import type { CSSProperties } from "react";
import { partFacts, type Part } from "./parts";
import { inDisplayUnits, type Quantity } from "./quantities";
import { boxStyle, labelStyle, plainButton, themeBorder } from "./chrome";
import { DEFAULT_THEME, type Theme } from "./settings";
import { INSPECTOR_FIGURES, valueFormat } from "./format";
import type { Run } from "./run";

/** The part to show, its quantities, the frame they are read at, and what pinning reports. */
export interface InspectorProps {
  run: Run;
  part: Part;
  /** The quantities of `part`, as `partQuantities` gives them. */
  quantities: Quantity[];
  frame: number;
  /** The ids of the quantities a panel already shows. */
  pinned: Set<string>;
  /** Adds the quantity with `id` as a panel; without it, nothing is offered for pinning. */
  onPin?: (id: string) => void;
  /** Called with a part the document names beside this one, when it is clicked. */
  onSelect: (part: Part) => void;
  onClose: () => void;
  /** Whether it is a band to place under the scene rather than a box floating in its corner. */
  band?: boolean;
  /** The default theme where not given. */
  theme?: Theme;
}

const cornerStyle: CSSProperties = {
  float: "left",
  clear: "left",
  boxSizing: "border-box",
  width: "17.5rem",
  maxWidth: "100%",
  maxHeight: "calc(100% - 9rem)",
  marginTop: "0.6rem",
  overflowY: "auto",
  pointerEvents: "auto",
};

const headStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "1rem",
  marginBottom: "0.3rem",
  paddingBottom: "0.2rem",
};

const tableStyle: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontVariantNumeric: "tabular-nums",
};

const linkStyle: CSSProperties = {
  ...plainButton,
  marginLeft: "0.6rem",
  textDecoration: "underline",
};

const factStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "1rem",
};

/** A part's name and role from the structure document, and its state at `frame` with units. */
export function Inspector({
  run,
  part,
  quantities,
  frame,
  pinned,
  onPin,
  onSelect,
  onClose,
  band = false,
  theme = DEFAULT_THEME,
}: InspectorProps) {
  const { ink } = theme.text;
  const shown = quantities.flatMap((quantity) => inDisplayUnits([quantity]));
  const cell = { padding: 0, color: ink, textAlign: "right" } as const;
  return (
    <div
      style={{ ...boxStyle(theme), ...(band ? {} : cornerStyle) }}
      data-inspector={`${part.kind} ${part.name}`}
    >
      <div style={{ ...labelStyle(theme), ...headStyle, borderBottom: themeBorder(theme) }}>
        <span>
          {part.kind} {part.name}
        </span>
        <button type="button" aria-label="close" onClick={onClose} style={plainButton}>
          ×
        </button>
      </div>
      {partFacts(run, part).map(({ label, value, parts }) => (
        <div key={label} style={factStyle}>
          <span>{label}</span>
          <span style={cell}>
            {value ?? null}
            {parts?.map((other) => (
              <button
                key={other.name}
                type="button"
                onClick={() => onSelect(other)}
                style={{ ...linkStyle, color: ink }}
              >
                {other.name}
              </button>
            ))}
          </span>
        </div>
      ))}
      <table style={tableStyle}>
        <tbody>
          {shown.map(({ id, label, unit, values, range }) => (
            <tr key={id}>
              <td style={{ padding: 0 }}>{label}</td>
              <td style={cell}>
                {valueFormat(range, INSPECTOR_FIGURES).write(values[frame])}
              </td>
              <td style={{ padding: "0 0 0 0.4rem" }}>{unit}</td>
              {onPin && (
                <td style={cell}>
                  <button
                    type="button"
                    aria-label={`pin ${part.kind} ${part.name} ${label}`}
                    disabled={pinned.has(id)}
                    onClick={() => onPin(id)}
                    style={{ ...plainButton, opacity: pinned.has(id) ? 0.4 : 1 }}
                  >
                    pin
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
