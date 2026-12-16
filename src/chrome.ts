import type { CSSProperties } from "react";
import type { Theme } from "./settings";

/** The theme's font at `scale` times its size and `lineHeight`, as a CSS `font`. */
export function themeFont(theme: Theme, scale = 1, lineHeight = 1.5): string {
  return `${theme.font.size * scale}px/${lineHeight} ${theme.font.family}`;
}

/** The share of a label's letter spacing a button takes. */
const BUTTON_SPACING = 0.6;

/** The theme's lettering of labels, spaced at `share` of its letter spacing. */
function lettering({ font }: Theme, share = 1): CSSProperties {
  return {
    letterSpacing: `${font.label_spacing * share}em`,
    textTransform: font.label_case === "upper" ? "uppercase" : "none",
  };
}

/** The title of a view, a panel or a box, in the theme's lettering. */
export function labelStyle(theme: Theme): CSSProperties {
  return {
    ...lettering(theme),
    color: theme.text.ink,
    font: themeFont(theme),
    whiteSpace: "nowrap",
  };
}

/** The theme's outline of boxes, buttons and panels, as a CSS `border`. */
export function themeBorder(theme: Theme): string {
  return `${theme.surface.border_width}px solid ${theme.surface.border}`;
}

/** The outline and corners of a view or a panel's card. */
export function cardStyle(theme: Theme): CSSProperties {
  return { border: themeBorder(theme), borderRadius: theme.surface.card_radius };
}

/** A box over the scene: the theme's fill, outline and corners, around its muted text. */
export function boxStyle(theme: Theme): CSSProperties {
  const { fill, opacity, radius } = theme.surface;
  return {
    padding: "0.4rem 0.6rem",
    borderRadius: radius,
    border: themeBorder(theme),
    background: `color-mix(in srgb, ${fill} ${opacity * 100}%, transparent)`,
    color: theme.text.muted,
    font: themeFont(theme),
  };
}

/**
 * A button in the theme's outline: filled in ink while `on`, else in the box fill; greyed
 * out unless `enabled`.
 */
export function buttonStyle(theme: Theme, on = false, enabled = true): CSSProperties {
  const { ink } = theme.text;
  const { fill, radius } = theme.surface;
  return {
    background: on ? ink : fill,
    color: on ? fill : ink,
    border: themeBorder(theme),
    borderRadius: radius,
    padding: "0.3rem 0.7rem",
    cursor: enabled ? "pointer" : "default",
    opacity: enabled ? 1 : 0.5,
    ...lettering(theme, BUTTON_SPACING),
    font: themeFont(theme, 1, 1.4),
    whiteSpace: "nowrap",
  };
}

/** A round button `size` across in the theme's outline, filled in ink while `on`. */
export function roundButtonStyle(theme: Theme, size: string, on = false): CSSProperties {
  return {
    ...buttonStyle(theme, on),
    display: "grid",
    placeItems: "center",
    flex: "none",
    boxSizing: "border-box",
    width: size,
    height: size,
    padding: 0,
    borderRadius: "50%",
  };
}

/** A drop-down list outlined as a button, its choices as they are written. */
export function selectStyle(theme: Theme): CSSProperties {
  return {
    ...buttonStyle(theme),
    padding: "0.3rem 0.4rem",
    letterSpacing: 0,
    textTransform: "none",
  };
}

/** A borderless button in the text colour around it, such as a close × or a link. */
export const plainButton: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
};
